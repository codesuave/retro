# Private writing and column reveals

The board keeps its established retro layout, classic themes, participant controls, timers, reactions, stamps and note-card styling. Private writing adds privacy behavior to the two reflection columns without introducing a replacement meeting UI.

Participants add private notes under `What went well` and `What needs improvement`. Only the author can fetch draft contents. Authors see their own readable submissions; only other participants’ cards appear as blurred, generic shapes with a count that show activity without revealing text or identity. Admins and the board facilitator get an animated reveal switch beside the card count in each reflection column header. Both switches default off. Switching one on reveals its pending submissions and makes later submitted cards public immediately. Unfinished autosaves stay private. The switches are independent: opening one column does not expose the other. Switching off keeps already revealed cards public and makes future submissions private.

The server selects a stable batch of non-empty drafts, persists the revealed notes and clears the activity count in a single transaction. Only after the transaction commits does the outbox publish its metadata event. The rest of the board then renders revealed notes through the original card component. Reveal replaces the private submission with exactly one public card. Each successful submission automatically creates an empty input for the next card, while incomplete drafts remain private.

Action cards are still shared immediately and keep their existing owner/status controls. This initial private workflow covers the two reflection columns requested by the product. Theme changes do not change privacy state.

The room provider and database state remain server-authoritative. Clients use authenticated, room-scoped realtime access and reconcile from the authorized snapshot after reconnects or revision gaps. With Ably unavailable, accepted room changes remain persisted; synchronization can recover through HTTP reconciliation and outbox retry.

See [journey-storage.md](./journey-storage.md) for table, endpoint, migration and test details.

The supplied self-contained Lottie asset lives at `public/animations/loading.json`. Creation and joining use the shared `LoadingAnimation` component with accessible status text, a static reduced-motion frame, paused playback in hidden tabs, and cleanup when pending work settles. The renderer is imported only while needed.
