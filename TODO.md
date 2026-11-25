# Development roadmap

Status labels: `[x]` implemented in source, `[ ]` not implemented, `[~]` partial / needs verification. A source checkbox is not a claim that a feature has passed runtime testing.

## Phase 1 — Desktop foundation
- [x] MIT-licensed project structure
- [x] Electron main process with context isolation, sandbox, and preload bridge
- [x] React + TypeScript desktop UI and navigation
- [x] Dashboard with honest pending/ready states
- [x] Local account profile add/list/remove (no credentials or tokens)
- [~] CI dependency installation, typecheck, tests, and Windows package (latest run must be checked)
- [ ] Verify first installer on the user's Windows 11 PC

## Phase 2 — Account and bot management
- [~] Mineflayer connection adapter for one bot (implemented in source; exact-server integration test pending)
- [~] Connection lifecycle and safe shutdown (implemented in source; runtime verification pending)
- [~] Per-account chat and command input (implemented in source; runtime verification pending)
- [~] Microsoft device-code authentication with tokens cached under local app data; credentials stay out of renderer
- [x] Reconnect policy with bounded exponential backoff (5 attempts; server kicks pause retries)

## Phase 3 — Permitted discovery
- [ ] Confirm target server rules permit bot connections and block scanning before enabling
- [x] Inspect target blocks through the connected client's loaded-world representation (no movement or chunk requests)
- [~] Unit tests for target classification and loaded-world scan adapter (local test-world integration still pending)
- [~] Local JSON target store and coordinate de-duplication (SQLite migration only if justified)
- [x] Single-bot periodic discovery task; no movement/pathfinding (48-block radius, 8-second interval)

## Phase 4 — Visualization and notifications
- [ ] Evaluate Prismarine Viewer compatibility and resource cost
- [ ] Render only known client-side positions
- [ ] Target list, coordinates, distance, and filters
- [ ] In-app notifications and optional Discord webhook
- [ ] History and recovery events

## Phase 5 — Scale and release
- [ ] Measure 1, 2, 5, and 10 bot resource use before raising limits
- [ ] Add concurrency limits and per-bot resource monitoring
- [ ] Windows installer and signed/unsigned release notes
- [ ] User acceptance test on Windows 11 with modest hardware

## Safety invariants
- Never access hidden or unloaded chunks.
- Never bypass anti-cheat or server protections.
- Never enable scanning on a server that prohibits bots or scanning.
- Never commit credentials, auth caches, webhook URLs, or private logs.
