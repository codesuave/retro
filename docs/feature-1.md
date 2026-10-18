# Feature 1: Live cursors with an admin toggle

Status: Planned. Implementation is paused while another feature and UX upgrade are discussed.

## Requested behavior

Add live cursors using Ably Spaces. Board admins can enable or disable the feature during a retro to assess whether it helps the experience.

- Default to off for existing and new boards.
- Save the choice per board.
- Put a "Live cursors" switch under Session tools → Board controls.
- Apply changes to everyone in the board without a refresh.
- Disabling clears displayed cursors and stops cursor sharing.
- Show named, colored pointers with correct positioning across scrolling and different screen sizes.
- Throttle movement updates and hide idle cursors.
- Reuse the existing Ably connection. Cursor movement does not write to the database.
- Cursor errors do not interrupt cards or the timer.

Expected attendance is at most 30 users per retro. Retro currently defaults to 50 distinct participants per board. Ably's Free allowance of 200 concurrent connections is shared across the account, rather than reserved for each board.

## Task breakdown and effort estimate

These are preliminary engineering estimates, not measured implementation times. Allow roughly 4–6 hours including testing. The individual ranges total 4–6 hours.

| Task | Scope | Estimate |
| --- | --- | --- |
| Board setting | Persist `liveCursorsEnabled`, default off, and enforce board admin permissions | 30–45 min |
| Admin toggle | Add the switch and synchronize changes to all board participants | 30–45 min |
| Ably Spaces integration | Reuse the connection, scope authentication to the board, and handle joining and cleanup | 60–90 min |
| Cursor display | Named, colored pointers, scroll positioning, movement throttling, and idle expiry | 60–90 min |
| Verification | Multiple browsers, permissions, persistence, repeated toggling, disconnects, and a 30-client check | 60–90 min |

Deployment is a separate step after implementation and verification.

## Integration findings

- Add an admin-only `cursors.set` command through the existing room command path. Include it in the realtime event allowlist so other clients receive toggle changes immediately.
- Preserve the setting through snapshot normalization, exports, and `sort.set`. Those paths currently reconstruct settings containing only `sortByVotes`.
- Keep cursor updates in a separate component so movement does not rerender the whole board.
- Keep the persistent board connection independent of the cursor toggle.
- Scope Spaces permissions to dedicated board and epoch channels. Do not grant browser publish access to the authoritative board event channel.
- Installed Spaces SDK 0.5.2 uses `::$space` and `::$cursors` channel suffixes. Check the installed SDK when implementing authentication because documentation examples use different names.
- Cleanup must remove listeners, timers, membership, and auxiliary channel attachments, including when asynchronous entry completes after disabling.
- Prefer coordinates anchored to shared public board elements. Avoid transmitting private writing content or private draft identifiers.
- Verify the update interval and message usage for 30 clients. The connection allowance alone does not establish cursor capacity.

## Current state

The repository has been inspected and `@ably/spaces` has been installed locally. No cursor feature code has been implemented or deployed.

## References

- [Ably Spaces live cursors](https://ably.com/docs/spaces/cursors)
- [Ably Spaces authentication](https://ably.com/docs/spaces/authentication)
- [Ably platform limits](https://ably.com/docs/platform/pricing/limits)
- [Ably message counting](https://ably.com/docs/platform/pricing/message-counting)
