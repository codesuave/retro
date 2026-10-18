# Feature 2: Dinosaur side mission

Status: Implemented locally. Production deployment is pending.

## Player experience

The board has a small Side mission button above the cards. It opens a panel on desktop and a full-screen sheet on phones. Opening the game preserves card column widths.

Players explicitly select Play to load the 3D dinosaur runner. Space, Arrow Up, and the Jump button trigger a jump. Runs continue until a collision or the 20,000-point cap. Five difficulty levels advance during the first minute. Beyond 6,700 points, an expert stretch further increases speed, shortens gaps, and enlarges obstacles. The HUD shows the current level or expert stretch. A three-minute simulation limit bounds replay validation. The highest score per player counts for this board. Equal scores share a rank.

The game uses a procedural Three.js scene with an animated dinosaur, sunset sky, foliage, mountains, shadows, and dust. The dinosaur has rounded forms, a tapered curved tail, expressive blinking eyes, a smiling snout, claws, and separate running and jumping poses. It has no external model or texture downloads and no sound. Reduced motion limits decorative motion. WebGL errors stay inside the game panel.

Closing the panel banks the current run. Switching to a hidden tab also ends and banks the run. Losing window focus pauses it. The 3D renderer is disposed when the run ends or the panel closes.

## Retro stages

Play is available while both reflection columns are hidden and the meeting is in its lobby or initial writing phase.

Revealing either reflection column closes play for everyone. Each active player's browser submits its current run, and the server scores only the part before the reveal cutoff. The panel closes and confirms saving only after the server accepts the result.

Hiding the column does not reopen play. A board admin can explicitly reopen the side mission while both columns are hidden and the meeting is back in its initial writing stage. The leaderboard remains available during discussion.

The collaborative closing game remains a later feature.

## Persistence and recovery

Game commands use the existing board authorization, SQL transaction, revision, and Ably notification paths. Each board stores one latest run and one personal best per player in managed room state. No database schema change is required. Scores are not included in the card snapshot export.

The server calculates scores by replaying bounded jump inputs through the same fixed-step simulation used in the browser. It checks identity, run ownership, elapsed time, and the server reveal cutoff. This validates score calculation and physics, but does not prove that inputs came from a human.

Pending scores are stored locally before submission. A failed submission can be retried. An obsolete unsaved run can be discarded without changing the saved personal best. Refresh and page exit retain a replay for later recovery when browser storage is available.

One participant can have one active run per board. An abandoned run expires for replacement after 185 seconds. Offline players cannot see a reveal until they reconnect, but the server rejects score progression beyond the recorded cutoff.

## Verification

Automated checks cover deterministic simulation, collisions, jump input validation, personal best preservation, ties, ownership, elapsed time, reveal cutoffs, reopening, and older boards. A real PGlite integration check starts and settles 30 players concurrently without losing scores. This is a storage correctness check, not a device graphics benchmark.

The local Chromium check uses two authenticated users and desktop and mobile viewports. It checks unchanged card widths, explicit game loading, focus restoration, touch controls, cross-client reveal closure, saved scores, persistent discussion locking, cancelled asynchronous starts, and recovery from obsolete pending scores.

Run `npm test` for unit and SQL integration checks. With `npm run dev:local` running and local fixture users present, run `node tests/game-ui-browser.mjs` for browser checks. The browser check creates and deletes its own local board.

Screenshots and the verification receipt are in `.audit/game/`. Physical phone performance has not been measured.
