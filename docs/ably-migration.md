# Realtime migration and saved retro data

The application connects to Neon PostgreSQL through `DATABASE_URL`. Authentication, users, groups, board metadata, admin assignments and archive snapshots already live there. No account migration to Ably is needed.

Existing rooms use Liveblocks Storage. It persists notes, votes, reactions, action assignments, title, theme, permissions, timer/music and the crew list. The archive in Neon currently contains only notes, theme, sort settings and permissions. It is saved by browsers after a 900 ms debounce, so it can lag the room. Its timestamp is the last archive write, not proof of when a retro ended. Online presence is temporary.

There were no production credentials in this checkout during implementation. Yesterday's actual room contents have not been queried. The unused SQLite files in `data/` are old local artifacts and do not prove what Neon contains. Exporting a room now captures its current saved state, not automatically yesterday's end-of-session state.

## Setup

For a credential-free local preview, run `npm run dev:local` and open `http://localhost:3011`. Sign in as `demo@retro.local` with password `RetroLocal123!`, then open **Local Demo Retro** (`local-demo`). This uses a separate persistent database in ignored `.local/retro-postgres`, served only on loopback port 5544. It loads provider keys from `.env.local` but overrides `DATABASE_URL` with the local database, so it does not connect to Neon. Without an Ably key the seeded managed room saves changes through HTTP while provider delivery is offline. With `ABLY_API_KEY` configured, Ably delivery and online presence are enabled after restarting `npm run dev:local`. Offline browsers reconcile within 15 seconds. New unconfigured rooms still use the legacy provider, so use the seeded room for this offline preview. Stop and restart with the same command to retain local edits.

The embedded [PGlite socket server](https://pglite.dev/docs/pglite-socket) is for local functional testing; its connection multiplexer does not reproduce hosted PostgreSQL contention. These demo credentials are only seeded by the explicitly invoked local development script.

Copy `.env.example` to `.env.local` and set the existing Neon URL and Liveblocks secret plus an Ably server API key. Never put an Ably API key in a `NEXT_PUBLIC_*` variable. Browser clients receive scoped, short-lived tokens after the app checks their authenticated group membership.

The default target is 50 distinct participants, configurable with `RETRO_MAX_PARTICIPANTS`. Managed rooms use expiring server admission leases. Ably's package limits still count every connection, including additional tabs and other rooms.

New rooms use managed Ably when credentials are configured. Legacy rooms keep their existing provider until explicitly imported. For managed rooms, Neon stores the complete authoritative state and both providers carry only change notifications and presence. The server commits commands and updates archive summaries in one transaction. A missed notification is repaired by polling, focus or reconnect.

## Inspect and preserve yesterday's room

Use the board slug from its `/board/SLUG` URL. Run from the project directory with production credentials in your local environment. These commands read production data and write a private local export. They do not alter the room or the database.

```sh
npm run realtime -- inventory
npm run realtime -- audit --slug SLUG --out /tmp/retro-SLUG-export.json
npm run realtime -- import --file /tmp/retro-SLUG-export.json
```

The inventory flags rooms without matching database boards. Investigate those separately; the tool never deletes them. Audit includes the raw Liveblocks document, room metadata, archive snapshot, board ownership, admin records, export time and checksum. It reports active users, note counts and differences between the live room and archive. Files are created with owner-only permissions and will not overwrite an existing export.

The importer defaults to dry run. Liveblocks is the selected content source when a room exists. It preserves note IDs, actions, reactions, votes, crew and timer/music; it converts legacy `votes` into `voters` and ignores provider-specific timer ownership. It uses database creator/admin records for permissions and reports differences. Raw unknown/legacy fields remain in the export. It never merges stale archive notes into a live room, which could resurrect removed content.

Back up Neon independently before applying. Review permission discrepancies and malformed-data errors before cutover. Preserve the export somewhere durable and private; `/tmp` is only an example staging location.

## Cut over an existing room

Schedule a maintenance window. Have all participants finish syncing and close old tabs. Drain existing Liveblocks clients and writable tokens before making the final export. Denying new tokens alone cannot invalidate an already-issued writable token. The app cannot preserve edits that never reached the server.

Make a fresh audit export under that maintenance fence. Then review the dry run and explicitly apply:

```sh
npm run realtime -- import --file /tmp/retro-SLUG-export.json --provider ably --apply --acknowledge-maintenance
```

The tool verifies database ownership, current permissions, no active Liveblocks users and unchanged exported storage before inserting managed state. It refuses to overwrite an already managed room. The original Liveblocks room and raw export remain available as recovery evidence. Reload the board after import. The legacy auth and snapshot writers cannot write the managed board.

The active-user check is an additional guard, not proof that every old offline token was invalidated. `--acknowledge-maintenance` records the operator's responsibility to establish the fence. If that cannot be established, leave the room on Liveblocks until a safe maintenance window is possible.

## Manual room-wide fallback

Run a dry run, then switch the managed room's delivery provider:

```sh
npm run realtime -- switch --slug SLUG --provider liveblocks
npm run realtime -- switch --slug SLUG --provider liveblocks --apply
# Switch back after Ably is ready.
npm run realtime -- switch --slug SLUG --provider ably --apply
```

This changes the room binding and epoch, while keeping all saved edits in Neon. Connected clients discover it on the next 15-second reconciliation or reload. During transition, presence can be incomplete. Old-epoch commands are rejected so clients refetch before editing. The managed Liveblocks room uses a different physical ID from the original Storage room.

Liveblocks Free still allows only 10 simultaneous connections per room. Fallback preserves data and supports small-room operation; it cannot host all 50 participants on that plan. An Ably outage also leaves authenticated HTTP commands and periodic refresh available. A Neon or application API outage affects both providers. Rolling the application back to the old Storage-only implementation after managed writes is a separate data migration, not a supported transport rollback.

## Limits and future cursors

Ably currently documents 200 concurrent connections account-wide, 200 presence members per channel, 6 million monthly messages, 250,000 hourly messages and 500 published-plus-delivered messages per second on Free. A broadcast to 50 subscribers consumes roughly 51 messages. Multiple active rooms and tabs share the account allowance. [Free package](https://ably.com/docs/platform/pricing/free), [limits](https://ably.com/docs/platform/pricing/limits), [message counting](https://faqs.ably.com/how-does-ably-count-messages).

Managed timers publish start/pause/reset commands rather than one event every second. Small revision notifications avoid broadcasting a whole board through Ably's 64 KiB message limit. Ably history is short-term recovery, not a permanent retro database. [History](https://ably.com/docs/storage-history/history).

Later, Spaces can reuse the existing authenticated Ably client. Cursors belong on separate room-scoped channels, use board-relative coordinates, and need throttling and a quota test at the intended scale. Spaces recommends at most 20 simultaneously streaming cursors for user experience; that is distinct from the account's connection limit. A 50-person board does not imply that all 50 cursors should stream continuously. [Spaces authentication](https://ably.com/docs/spaces/authentication), [live cursors](https://ably.com/docs/spaces/cursors).

## Verification

Run `npm test`, `npm run lint` and `npm run build`. The live vendor test needs test users and real Ably credentials. Do not label a simulated 50-user test as 50 successful Ably connections. Exercise simultaneous votes/reactions, retries, reconnect, provider switching, archive reload and action carryover. Confirm old clients cannot write managed archives and cross-group users cannot read or mutate a room.

The seven automated tests use PGlite with serialized transactions and real server command code. They verify 50 queued actors, retained votes/reactions, retry idempotence, admission, authorization, timer projection, import preservation and malformed import rejection. They do not exercise real PostgreSQL row-lock contention. Test processes remove vendor credentials to prevent accidental publication.

With a local server running on 3011, `node tests/visual.mjs` checks the lobby. `node tests/board-visual.mjs` creates and removes a temporary fixture route, mounts the actual board, mocks HTTP responses and deliberately fails provider authentication. It checks vote/edit commits, theme visibility, mobile overflow, reduced motion and browser errors. Do not run the fixture test against a deployed app. Screenshots and reports are written to `/tmp/retro-visual`; these are temporary artifacts. `RETRO_VISUAL_URL` can override the loopback app URL.
