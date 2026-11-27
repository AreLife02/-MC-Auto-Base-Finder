# Phase 2–3 implementation notes — 2026-11-27

Branch: `feature/prioritized-discovery-scan`

## Implemented in source

### Phase 2 — chat and secret-storage foundation
- Preserved the existing pre-spawn chat phase handling and the regression coverage from `552d074`; this phase did not rewrite the chat lifecycle.
- Added `electron/profile-secret-store.cjs`, a per-character encrypted secret vault. It uses Electron `safeStorage` and fails closed when OS encryption is unavailable. It never writes a server password in plaintext.
- The vault is stored separately at `profile-secrets.json`; the regular account profile and character settings do not contain the server password.
- Added scoped IPC methods to set a server password and inspect whether one is configured. The renderer can never read the plaintext password.
- Manual `/login`, `/l`, `/log`, `/register`, and `/reg` commands are redacted in per-bot chat history and chat events; the actual command is still sent to the server.
- Deleting a character removes only that character's secret record and settings record.
- Microsoft password collection was not added; Microsoft continues to use the official device-code flow.

### Phase 3 — character settings and management
- Added versioned, validated per-character settings in `electron/profile-settings.cjs`, stored separately in `profile-settings.json` with atomic writes and a backup.
- Existing accounts without settings receive safe defaults. Automation, auto-login, AI chat, movement, and clicker preferences default off.
- Added six-tab character editor: General, Login & transfer, Automation, Connection, Notifications, Advanced.
- Added create, edit, copy, and delete actions to Bot Manager. Editing connection identity is refused while that character is running or reconnecting.
- Copy creates a new profile ID, copies that character's settings and encrypted server password, and chooses a different offline username when needed.
- Added main-process validation and renderer TypeScript declarations for the new IPC surface.

## Important not-yet-active settings

The editor currently persists preferences; it does not claim to execute features that belong to later phases:
- Automatic `/login` and `/register` sending is not wired to server-prompt matching yet.
- Server transfer command/GUI automation is not active.
- Anti-AFK, auto-eat, auto-clicker, auto-command, and AI chat are not active.
- Per-character reconnect settings are not yet connected to the existing session lifecycle.
- Per-character notification rules are not yet connected to live events.
- GUI menu slot selection is intentionally not automated.
- Verification/CAPTCHA is not bypassed.

## Tests added, not yet executed here

- `electron/profile-settings.test.mjs`: defaults, profile isolation, explicit copy/delete, validation, and ensuring secrets do not belong in settings.
- `electron/profile-secret-store.test.mjs`: encrypted persistence, per-profile isolation, copy/delete, plaintext absence, and fail-closed behavior without OS encryption.
- `electron/main-offline.test.mjs`: main-process IPC coverage for profile settings, secret vault status, duplicate, and isolated deletion.

## Verification limitation

This editing session has GitHub repository access but no access to the user's Windows terminal. Therefore no claim is made that tests, TypeScript, renderer build, Electron checks, or NSIS packaging have passed. The repository scripts confirmed in `package.json` are:
- `npm.cmd ci`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run dist:win`

Run these locally on Windows 11 before using the new build. No paid service or GitHub runner was used.


## Phase 4 automation status — 2026-11-27

The initial automation runtime is now connected to each Mineflayer session. Automatic login/register prompt matching can send the configured command with the encrypted per-character server password; duplicate prompts are rate-limited and secrets are not written to event details or chat history. Command-mode server transfer runs once after spawn when explicitly configured. Configured AFK commands, low-hunger food consumption, and an arm-swing-only clicker run only while the bot is spawned. Per-character reconnect enablement, delay, and retry limit are applied. Verification/CAPTCHA prompts pause automation and create a warning; they are never automated.

Still incomplete: physical movement-based anti-AFK, low-health/private-message/nearby-player/offline-duration notification rules, GUI transfer, and AI chat. The clicker only swings the arm; it does not simulate block-breaking or item-use clicks. AFK currently means scheduled configured commands, not movement. The new runtime tests are committed but have not been executed here. No live server acceptance test is claimed.
