# Development roadmap

Status labels: `[x]` implemented in source, `[~]` implemented but still needs integration/runtime verification or further hardening, `[ ]` not implemented.

A source checkbox is not a claim that a feature has passed live Minecraft or end-user acceptance testing.

## Phase 1 — Desktop foundation
- [x] Persistent local notification and history feed for bot status, new targets, high-priority regions, and RTP outcomes
- [x] Event text redaction and bounded event-history storage
- [x] Event history and exploration progress use atomic writes, serialized updates, and recovery from valid backups
- [~] Optional per-profile Discord webhook delivery with Windows safeStorage encryption (live delivery and Windows secure-storage acceptance remain unverified)
- [x] Electron main process with context isolation, sandbox, and scoped preload bridge
- [x] React + TypeScript desktop UI and navigation
- [x] Dashboard with live target/region counts and recent event feed
- [x] Local account profile management
- [x] Local persistence for account profiles
- [x] Serialized account-profile updates with atomic writes and valid-backup recovery
- [x] Account-profile store exposes a flush barrier and is included in graceful shutdown
- [~] CI dependency installation, typecheck, automated tests, renderer build, and Windows NSIS packaging (local validation passes 158 tests, typecheck, renderer build, and x64 NSIS packaging; recent GitHub Actions attempts failed before runner steps (the job annotation reads: "recent account payments have failed or your spending limit needs to be increased" — the repository is private, so this is an account billing/spending-limit setting, not a code or runner-label problem; fix it under GitHub Settings → Billing and plans, then re-run the workflow) were assigned)
- [ ] Install and verify the Windows installer on a clean Windows 11 environment
- [ ] Configure a production code-signing certificate and sign the Windows installer before public distribution
- [x] Add a branded Windows `.ico` and configure it for the installer, executable, and uninstaller.

## Phase 2 — Account and bot management
- [~] Multiple saved profiles and independent Mineflayer session lifecycle
- [~] Offline (username-only) accounts: add/bulk-add, type badges and filter in Bot Manager, per-type group start, duplicate-name guard per server, no Microsoft code path or token cache for offline profiles; unit/integration-tested with fake mineflayer only — real offline server connection, `auth: 'offline'` with installed minecraft-protocol, connection-throttle spacing and 10–30 bot load unverified
- [~] Microsoft device-code authentication with per-profile token cache encrypted via safeStorage/DPAPI, with automatic migration of legacy plaintext caches (unit-tested with a fake safeStorage; real DPAPI and real sign-in unverified; `npm test` includes a probe against the installed prismarine-auth)
- [~] Per-account chat and command input
- [x] Bounded reconnect policy with exponential backoff (maximum five attempts; server kicks pause retries)
- [~] Death/respawn recovery pauses movement and discovery, then resumes discovery only if it was active before death (live server respawn behavior remains unverified)
- [x] Shutdown gate prevents pending or reconnecting bot startups from registering after application close begins
- [x] Single-flight per-account bot startup prevents duplicate sessions and supports cancellation while preparation is pending
- [x] Ignore login, spawn, auth-code, chat, kick, error, and end events from replaced bot sessions
- [x] Bounded stop waits remove bot disconnect listeners after either an end event or timeout
- [x] A delayed stop completion cannot publish `offline` over a replacement session or a pending replacement startup; regression tests cover both cases.
- [x] Profile removal is single-flight and blocks new bot starts until profile deletion and auth-cache cleanup finish; regression tests cover concurrent removal and lock release after errors.
- [~] Safe shutdown and cleanup across disconnect, stop, and app close, including bounded waiting for bot end events (runtime soak testing remains)

## Phase 3 — Permitted discovery and data
- [x] Per-profile configurable RTP command with a continuous 30-second RTP → teleport confirmation → loaded-area wait → discovery scan loop; loop is single-flight per bot, handles death/disconnect/kick/connection errors, cleans listeners, and supports cancellation (live server command compatibility remains unverified)
- [x] Inspect only blocks already present in the connected client's loaded-world representation
- [x] Detect spawners, chests, trapped chests, barrels, and shulker boxes
- [x] Periodic discovery scan with a bounded radius
- [x] Local target registry with coordinate deduplication, first/last-seen tracking, atomic writes, and recovery from a valid backup
- [x] Search and filter recorded targets
- [x] Share server-scoped discoveries across bot profiles and paginate the target list
- [~] Automated coverage for classification, loaded-world scanning, storage, deduplication, and repeated RTP scheduling/cancellation (local test-world integration remains outstanding)

## Phase 4 — Region analysis and map
- [x] Group nearby targets into server- and dimension-scoped bounded spatial clusters, including evidence across former fixed-cell boundaries
- [x] Explainable heuristic region scores, category counts, and visible score reasons
- [x] Bound cluster extent to prevent long chains of nearby targets from merging an unbounded area; keep deterministic ordering and coordinate deduplication
- [x] Dedicated Base Finder ranked-region page
- [x] Standalone server- and dimension-filtered coordinate map with live bot position and route
- [x] Coordinate map for recorded targets, regions, bot position, and current route
- [~] Large-world map performance and visual usability under realistic data volumes
- [x] Canonical server identity across DNS hostname case variants and legacy discovery records

## Phase 5 — Bounded automatic exploration
- [x] Opt-in exploration control
- [x] A* route planning over loaded blocks only
- [x] Safe footing, body clearance, known hazard, fluid, and unloaded-block checks
- [x] Player-trap and portal avoidance: pressure plates, tripwires, sculk sensors/shriekers, cobwebs, nether/end portals are never stood on or walked through
- [x] A* uses a binary heap and a consistent heuristic, and all candidate searches for one planning step share a node budget (limits main-process stalls when a bot is walled in)
- [x] Transition validation and live recheck before movement controls
- [x] Configurable bounded radius and safe stop conditions
- [x] Stuck detection and route recalculation
- [x] Persist completed exploration cells by server and dimension
- [~] Movement compatibility on real server terrain and under actual server movement rules
- [~] Long-duration stability and safe-stop behavior under disconnects and dimension changes

## Phase 6 — Multi-bot coordination
- [x] Multiple bot sessions in one application
- [x] Enforce a hard ceiling of 30 active sessions in the main process; the Bot Manager displays active/remaining capacity and prevents starts at the ceiling (this is not a hardware performance guarantee)
- [x] Add unit coverage for session-capacity boundary and invalid-count handling
- [x] Add controlled group startup: at most 3 queued profiles, one connection at a time, wait for each bot to reach online, pause on error/timeout, and allow cancelling queued starts
- [x] Shared in-process active-cell reservations
- [x] Reservation renewal and 60-second expiry
- [x] Share completed cells between active bot sessions
- [ ] Distributed coordination between separate application instances
- [ ] Reassign work after disconnects with a persistent cross-session scheduler
- [x] Simulated shared-cell reservation contention tests for 1, 2, 5, 10, and 30 bots
- [ ] Measure resource use at 1, 2, 5, and 10 real bot sessions before considering higher limits
- [ ] Validate whether 10–30 bots are feasible on target hardware; do not assume they are

## Phase 7 — Release and acceptance
- [~] Windows x64 NSIS installer workflow and artifact upload (local NSIS build succeeds; GitHub Actions artifact upload remains blocked by runner allocation failures)
- [ ] Verify installer startup, upgrade behavior, and persisted data on Windows 11
- [ ] Verify Minecraft 1.21.11 connection/authentication against an allowed test server
- [ ] Verify discovery and exploration only on a server that explicitly permits them
- [ ] Measure CPU and memory during extended single- and multi-bot sessions
- [ ] Document known limitations and release notes for the first user-tested build

## Additional lifecycle, recovery, and IPC hardening — awaiting CI verification

- [x] Malformed persisted account, target, event, and exploration records cannot throw during normalization and prevent recovery writes.
- [x] Added regression tests proving account, target, event, and exploration stores recover from malformed primary records, accept new writes, and retain the valid backup.
- [x] Added flush-barrier tests for account, target, event, and exploration persistence queues.
- [x] Account-profile persistence validates the required id, name, host, port, and version fields; it rejects a nonempty array with no valid profiles, recovers from the last valid backup, and does not overwrite that backup during recovery writes.
- [x] Expanded server identity tests for IPv4, IPv6 literals, hostname case, trailing DNS dots, and explicit ports.
- [x] Exploration startup is single-flight per account and supports cancellation during asynchronous preparation; owned discovery work is stopped if startup is cancelled or fails.
- [x] Added tests for duplicate exploration starts, cancellation, account isolation, retry cleanup, and bulk cancellation.
- [x] Discovery scans re-check session identity and generation after asynchronous reads so stale results do not emit events or stop a newer scan.
- [x] Newly discovered targets are identified inside the serialized target-store upsert so simultaneous bot scans cannot emit duplicate first-discovery alerts.
- [x] Cancelled or superseded discovery generations are checked inside the serialized target-store write queue and immediately before the atomic rename, so stale scan results are discarded rather than persisted.
- [x] Old bot sessions cannot update the current account state or cancel new session work through delayed lifecycle events.
- [x] IPC handlers validate the active BrowserWindow main frame and the expected packaged renderer URL or exact local development origin.
- [x] Renderer navigation and redirects are both restricted to the exact packaged application URL or the exact local Vite development origin; regression tests cover external and spoofed redirect URLs.
- [x] Profile-scoped IPC actions reject non-v4 or malformed account identifiers before reaching bot, RTP, discovery, or profile operations.
- [x] Added IPC sender validation tests for wrong windows, subframes, external origins, and spoofed development hostnames.
- [x] Repeated `before-quit` events are prevented from bypassing graceful shutdown; pending exploration starts are cancelled before shutdown.
- [x] Account, target, event, and exploration write queues are all flushed before the final application quit.
- [x] RTP discovery remains bound to the bot session that started it; RTP command changes cancel the active loop before the new command is persisted.
- [x] Added a regression test proving concurrent upserts report a shared new target only once.
- [x] RTP discovery dwell-timer cleanup tolerates timer-clear failures and zero-valued timer handles; regression coverage verifies cancellation still settles.
- [x] App-level bot-status subscription refreshes saved account states across page navigation; Bot Manager ignores stale chat-history responses after account selection changes.
- [x] Discovery recomputes region scores only when a scan reports newly added targets, avoiding repeated full-region analysis on unchanged scan results.
- [ ] Run the full automated test suite and Windows packaging on the current branch HEAD.
- [ ] Verify current-head account schema, UI, and lifecycle changes through the Ubuntu CI typecheck/test/build job; recent runs continue to fail before any job steps are assigned.
- [ ] Confirm the new split workflow executes its Ubuntu verification job and the dependent Windows packaging job on the current HEAD. Previous Windows-only runs (including `45698213789`) failed with an empty job step list and no artifact before runner assignment; retries also failed before steps started. This is not a source-code test result.

## Latest branch hardening — awaiting CI verification

- [~] Cancel repeated RTP discovery on bot death, explicit discovery stop, and RTP command changes; pause exploration movement before an RTP request to prevent walking from falsely confirming a teleport.
- [~] Restore authoritative RTP state when the Discovery page is reopened.
- [~] Normalize DNS hostname case and trailing root dots in UI filters; restrict high-priority Discord alerts to the profile's own server.
- [~] Keep the newest observation when canonical target identities collide; recover from a nonempty but wholly invalid primary target/event/exploration array without overwriting a valid backup.
- [~] Flush queued account, target, event-history, and exploration-progress writes before the application exits; bounded discovery-scan wait and repeated-quit protection are implemented.
- [ ] Verify the Ubuntu test/build job and Windows NSIS packaging job separately on the current branch head; no current-head artifact is verified.

## Safety invariants
- Never access hidden or unloaded chunks.
- Never bypass anti-cheat or server protections.
- Never scan or move bots on a server that prohibits those actions.
- Never mark an incomplete or interrupted exploration route as completed.
- Never commit credentials, auth caches, webhook URLs, or private logs.
- Treat heuristic region scores as leads, not proof of a player base.

## Discovery engine and RTP lifecycle hardening — 2026-11-26

- [x] Revalidate Mineflayer findBlocks results against the live bot position and configured 3D scan radius; ignore non-finite coordinates and cap adapter results to the requested per-category count.
- [x] Keep rare categories independent from container results so nearby chests cannot crowd out spawners or shulker boxes.
- [x] Deduplicate region evidence by normalized server, dimension, and integer block coordinates before scoring; keep the newest observation and ignore malformed target types/coordinates.
- [x] Add a terminal-session event guard so late login, spawn, death, respawn, chat, and authentication-code events cannot revive a replaced, stopped, kicked, or failed Mineflayer session.
- [x] Make RTP manager cleanup resilient to listener-removal errors and partial listener-registration failures; release only the task that owns the account slot.
- [x] Add regression coverage for discovery radius filtering, duplicate-safe region scoring, terminal Mineflayer event guards, RTP cleanup failures, and loop restart after cancellation.
- [ ] Execute the new and full automated test suites plus typecheck/build on the current HEAD. Latest rerun `45705040776` (attempt 2) on commit `b8a12d13...` still failed before any verification step was assigned; Windows packaging was skipped. The newer account-schema hardening commit is not covered by that run. This is a runner allocation failure, not a source test result.
- [ ] Verify current-HEAD Windows NSIS packaging and perform the eventual Minecraft server acceptance test after implementation is complete.

### Audit notes

- Discovery remains strictly limited to the client-loaded world; the new radius check is defensive validation, not a mechanism for loading or requesting chunks.
- Region scores remain heuristic leads, not proof of a player base. Fixed grid cells were replaced with deterministic horizontal spatial clustering: nearby targets can cross the former 48-block boundary, while a 96-block maximum cluster span prevents long transitive chains from becoming one unbounded candidate. Dedicated boundary, separation, dimension/server isolation, and bounded-chain regression fixtures were added; CI execution is still pending.
- RTP confirmation still depends on server-specific commands and a meaningful coordinate/dimension change. The loop does not issue a second RTP until the previous hop, load wait, and discovery scan have settled.

## Verification tooling
- [x] `npm run verify` / `verify -- --dist` local verification script and `docs/VERIFICATION.md` (free alternatives to hosted CI)
- [x] `check:electron` syntax-checks every main-process module; installer excludes test files; explicit Vitest config
- [ ] Run `npm run verify -- --dist` on a machine with registry access (not possible in the development sandbox) and record the result
- [ ] Optionally type-check main-process JavaScript (`checkJs`) — not enabled because it could not be validated without installed dependencies


## Phase 4 — first character automation integration — 2026-11-27

- [x] Add a per-session automation runtime owned by the matching bot session; timers are stopped on death, disconnect, kick, error, and manual stop.
- [x] Detect common English/Turkish login and registration prompts and send the configured character command using the encrypted server password; duplicate prompts are rate-limited and the password is redacted from chat history and omitted from event details.
- [x] Pause automation and notify when a verification/CAPTCHA prompt is detected; no verification is solved or bypassed.
- [x] Execute an explicitly configured command-mode server transfer once after spawn; GUI/menu selection remains inactive.
- [x] Run configured AFK commands at the per-character interval, use supported inventory food below the hunger threshold, and provide an arm-swing-only clicker that does not break blocks or use items.
- [x] Apply per-character automatic reconnect enablement, delay, and retry limit.
- [x] Add isolated runtime tests for command validation, login deduplication, verification pause, auto-eating, clicker shutdown, and command transfer.
- [ ] Execute the new tests, full Vitest suite, typecheck, renderer build, and Windows NSIS packaging on the updated branch head.
- [ ] Complete private-message, low-health, nearby-player, and offline-duration notification rules.
- [ ] Add safe physical movement-based anti-AFK only after server permission and movement safety behavior are explicitly defined; current AFK support is command-based.
- [ ] Verify Mineflayer eating, prompt matching, transfer commands, and reconnect behavior against an explicitly permitted Minecraft 1.21.11 test server.

The new runtime tests have been committed but have not been executed in this editing environment. GitHub Actions run 46056558235 on the updated branch commit failed before runner assignment: the Ubuntu job had an empty steps array and the Windows packaging job was skipped. This is an infrastructure/billing allocation failure, not a test result. No live server test or new installer build is claimed.


## Phase 4 — notification integration — 2026-11-27

- [x] Connect low-health alerts to each bot's health state.
- [x] Detect common private-message formats and create local notifications without copying message contents into event details.
- [x] Detect nearby player entities within 8 blocks and optionally stop that character's automatic exploration.
- [x] Notify when a character remains disconnected for 60 seconds when its per-character option is enabled.
- [x] Update Character Editor help text to reflect active reconnect and notification behavior.
- [ ] Run the expanded automation tests and full project verification. GitHub Actions attempts on this branch currently fail before steps are assigned; this is not a code test result.

- [x] Distinguish the authentication command being sent from server-confirmed login/registration success; detect common server success and invalid-password responses without logging credentials.
- [x] Allow the stop-on-nearby-player option to monitor proximity even when the separate nearby-player notification toggle is off.


## Product decisions — 2026-11-29

- Per-server persistent rules-consent gate and a separate consent for movement Anti-AFK were considered and **dropped by the project owner**; they will not be implemented. The existing one-time confirmation dialogs are unchanged.
- [x] Turkish step-by-step usage guide: `docs/KULLANIM.md` (not yet validated against a clean Windows 11 install).
- CI (GitHub Actions, run 46210869155 on `9c15580`): typecheck, tests, renderer build and Windows NSIS packaging passed. This does not verify installation on Windows 11 or any live-server behavior.


## Consolidated roadmap — 2026-11-29 (owner requests + research)

Research sources used for ideas only (no code copied): PathSeeker, StashHunter, MC AFK (Google Play). Krypton, Minecraft-Base-Finder, EasyAFK and Block ESP could not be opened in the research session and are NOT reflected here.

### Wave 1 — unattended use
- [~] Windows desktop notifications for found targets, region alerts and errors (`electron/desktop-notify.cjs`; unit-tested with a fake Notification; real Windows toast unverified)
- [ ] Search status panel (current RTP count, areas scanned, targets found, last error)
- [ ] Stall protection: stop search and notify after repeated RTP failures or long inactivity
- [ ] Search limits: maximum RTP count and maximum duration

### Wave 2 — target management
- [ ] Copy-coordinates button per target
- [ ] Target export (CSV/JSON) and delete (single/bulk)
- [ ] Notification test button (desktop + Discord)
- [ ] Mark targets as checked / empty / important; sort and filter by score
- [ ] Prevent RTP from revisiting already-scanned coordinates
- [ ] Verify one notification per target (no repeats)
- [ ] Data backup and restore (single file); diagnostics report export

### Wave 3 — detection quality (heuristic, adjustable, never claimed as certain)
- [ ] Natural-structure filter (dungeon, mineshaft, village, stronghold spawners/chests are not bases)
- [ ] Activated spawner / stacked minecart hints from entities already loaded by the client
- [ ] Entity clusters (item frames, armor stands, minecarts, mobs) as a score input
- [ ] Unnatural blocks (lone signs, broken portals, artificial light)
- [ ] New vs old chunk heuristic (needs live-server accuracy testing)

### Wave 4 — comfort
- [ ] Automatic SRV port lookup; plain-language disconnect reasons
- [ ] Verify what low-power mode actually does; stream chat only while the console is open
- [ ] Turkish/English language switch; first-run guide; resume after crash
