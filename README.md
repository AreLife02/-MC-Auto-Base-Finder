# MC Auto Base Finder

> **Current implementation status:** The Electron/React desktop application, Microsoft device-code authentication, independent Mineflayer sessions, loaded-world target discovery, persistent target registry, region scoring, coordinate maps, Base Finder, continuous RTP discovery, activity history, optional encrypted Discord webhooks, bounded A* exploration, and in-process multi-bot coordination are implemented in source. Recent hardening adds malformed-record-safe backup recovery, cancellable single-flight exploration startup, stale bot-session event guards, stale discovery-generation checks, atomic target novelty detection across concurrent bot scans, cancellation-aware target persistence that discards stale scan generations before committing, trusted main-frame and UUID-validated IPC plus redirect-safe renderer navigation, protection against duplicate quit events bypassing graceful shutdown, flushing queued account-profile writes before exit, preventing a delayed stop completion from overwriting the status of a replacement bot session, and locking a profile against new bot starts while its removal is in progress. The region analyzer uses deterministic, bounded spatial clustering rather than fixed grid cells. Current branch source passes 158 local Vitest tests, TypeScript/Electron checks, and the renderer build; a Windows x64 NSIS installer was built locally as `MC Auto Base Finder Setup 0.1.0.exe`. GitHub Actions runs on this branch have failed before runner assignment and have no executed steps or logs, so they do not represent source-test results (the job annotation states that recent account payments failed or the spending limit must be increased; the repository is private, so this is a GitHub billing setting); no GitHub artifact is available. The installer has not passed clean Windows 11 installation testing. No live Minecraft server session has been performed. The Windows installer uses a bundled 16–256 px `.ico` for the app, installer, and uninstaller. CI runs TypeScript, Vitest, and the renderer build on Ubuntu before a dependent Windows-only NSIS packaging job. It is not code-signed; Windows SmartScreen may show an unknown-publisher warning until a production signing certificate is configured.

## Current capabilities

- Manage multiple saved Minecraft Java profiles and independent bot sessions.
- Shut down active bot sessions gracefully with a bounded wait for disconnect events when the application closes.
- Connect using Mineflayer with either **offline accounts** (player name only, no Microsoft sign-in or token; the server must run with `online-mode=false`) or Microsoft device-code authentication. Offline names can be added in bulk (comma/newline separated, up to 30 at once); the Bot Manager labels and filters both types, starts groups per type (offline: up to 10 per click, 4.5 s apart; Microsoft: 3, 5 s apart) and applies one shared 30-session cap. Discovery, exploration, coordinate saving and Base Finder are keyed by profile, so they work for either type.
- Send and receive chat per connected account.
- Inspect spawners, chests, trapped chests, barrels, and shulker boxes within the configured scan radius, using only the connected client's loaded world.
- Store and deduplicate discovered targets by server, dimension, and coordinates.
- Search recorded targets and analyze nearby targets with bounded spatial clustering and explainable heuristic scores with visible point-by-point reasons.
- Share server-scoped discovery results across bot profiles and paginate the target table to keep large result sets manageable.
- View recorded targets, region markers, bot position, and the current exploration route on an X/Z coordinate map from both Discovery and the standalone Map page.
- Review ranked, explainable suspicious regions in the Base Finder page, and see live target/region counts plus recent activity on the dashboard.
- Configure a server-specific RTP slash command per saved profile. Continuous RTP discovery sends one command at a time, confirms a real position/dimension change, waits for the new area to load, scans it, and repeats after a 30-second dwell interval. The loop can be cancelled and stops on timeout, death, disconnect, or scan failure.
- Review persistent local notifications and activity history for bot status changes, newly discovered targets, high-priority regions, discovery failures, exploration stops, and RTP outcomes.
- Pause discovery and movement when a bot dies, then optionally resume discovery after the server respawns it if scanning was active before death. Sensitive-looking values are redacted before events are saved.
- Optionally send those events to a per-profile Discord webhook. Webhook URLs are encrypted with Electron safeStorage on supported Windows installations, are not exposed to the renderer, and outgoing Discord mentions are disabled.
- Optionally start bounded exploration. The planner treats unknown/unloaded blocks as unsafe, checks footing and body clearance, rejects known hazards, validates transitions, limits travel from the starting point, and stops when it cannot find a safe route.
- Share active exploration reservations and completed cells between bot sessions inside one running application. Reservations expire after 60 seconds.

## Known limitations

- Discovery cannot reveal hidden server data or inspect unloaded chunks.
- Region scores indicate areas worth reviewing; they do not prove a player base exists. Clusters use a bounded horizontal neighborhood and may still split very large or irregular bases into multiple candidates.
- The path planner is deliberately lightweight and conservative. Complex terrain, doors, fluids, entities, and server-side movement restrictions can still prevent progress.
- Exploration movement has not been validated on a live Minecraft server. Use it only where server rules explicitly permit bots, movement, and discovery.
- Multi-bot coordination is in-process only. Separate application instances do not share live reservations.
- The project does not claim that 10–30 bots will run reliably on the target PC. Resource usage must be measured before raising concurrency limits.
- RTP depends on the exact command and behavior supported by each server; a timeout is reported instead of retrying unsupported commands.
- The Windows installer must still be installed and accepted on a clean Windows 11 environment.

## Technology

- Electron + React + TypeScript + Vite
- Node.js main process with context isolation, sandboxing, and a scoped preload bridge
- IPC handlers restricted to the active renderer's trusted main frame and expected origin; profile-scoped IPC actions also require a generated UUID identifier
- Mineflayer for Minecraft Java sessions
- Local JSON persistence for profiles, discovered targets, and exploration progress
- Configurable per-profile RTP commands with bounded teleport confirmation
- Discovery validates every returned block position against the bot's actual scan radius and rejects malformed or duplicate region evidence
- Region analysis uses server/dimension-isolated spatial clusters, bounded cluster extent, coordinate deduplication, and explainable score reasons
- Mineflayer connection events from stopped, replaced, kicked, or failed sessions cannot revive stale UI or bot state
- RTP listener registration and cleanup are failure-safe, and cancelled loops can restart after the active hop settles
- Bounded local event history with serialized writes, filtering, and sensitive-value redaction
- Serialized account-profile updates with atomic writes and recovery from a valid local backup

## Development

Requirements: Node.js 22 LTS or newer and npm.

```powershell
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

### Verify without GitHub Actions minutes

`npm run verify` (or `npm run verify -- --dist`) runs install, type-check, tests, renderer build and optionally the installer locally and writes `verify-report.txt`. See `docs/VERIFICATION.md` for the free alternatives (including a manual self-hosted-runner workflow) and what they cannot prove.

### Build a Windows installer without GitHub Actions

GitHub Actions is optional for local packaging. On a Windows 10/11 x64 computer:

1. Install **Node.js 22 LTS or newer** from [nodejs.org](https://nodejs.org/en/download). Keep the npm option enabled.
2. Download the project ZIP from the `feature/prioritized-discovery-scan` branch and extract the entire folder.
3. Double-click `build-windows.bat`.
4. The script installs the locked dependencies, runs the test suite, performs the type-check and renderer build, then creates the Windows x64 NSIS installer.
5. When successful, the script opens the `release` folder. The installer is saved there.

An internet connection is required for the initial dependency installation and Electron build downloads. The script does not change GitHub billing settings, require a payment method, or use GitHub Actions. If a step fails, the window stays open so the error can be read.

For manual development, the commands are:

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run dev
```

To package manually on Windows, run `npm run dist:win`.

## Safety and server rules

The application must not bypass anti-cheat, access hidden/unloaded chunks, or automate actions prohibited by a server. Discovery and exploration must only be used where the server permits bot connections, alternate accounts (if used), scanning, and movement. The application must stop rather than guess when world data is unavailable or a route is unsafe.

## Privacy

Offline profiles store only the player name and server details; they create no token cache. Account profiles contain user-defined labels, server host/port, and Minecraft version. Microsoft device-flow tokens are cached locally in a separate per-profile application-data directory and are encrypted with Electron safeStorage (Windows DPAPI, bound to your Windows user account) through an encrypted prismarine-auth cache (`electron/token-vault.cjs`). Plaintext cache files from older versions are encrypted in place the first time a profile starts, so existing profiles stay signed in, and the plaintext copies are overwritten and removed. If Windows secure storage is unavailable, tokens are kept in memory only and never written unencrypted. The footer shows the active mode; if the installed authentication library did not support the encrypted cache, it falls back to the old plaintext cache and says so. DPAPI protects against other Windows users and copied files, not against malware running as you. This has been unit-tested with a simulated safeStorage; it has not yet been verified with a real Microsoft sign-in on Windows. Discord webhook URLs are encrypted with Electron safeStorage when supported. Credentials, tokens, webhook URLs, and private logs must never be committed or shared.

## Project status

See [TODO.md](TODO.md) for source implementation and acceptance-test status. Passing CI is not equivalent to a verified connection to a real server or a successful Windows 11 acceptance test.
