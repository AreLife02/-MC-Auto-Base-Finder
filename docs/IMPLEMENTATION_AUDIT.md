# Implementation audit — 2026-11-27

## Repository baseline

- Repository: `AreLife02/-MC-Auto-Base-Finder`
- Working branch: `feature/prioritized-discovery-scan`
- Audited branch head: `552d07464902c1e55082048ab5b6f71a6e6a787d`
- The branch exists and is not the default branch. No changes were made to `main`.
- Application architecture is Electron + React + TypeScript + Vite, with Mineflayer sessions owned by the Electron main process and a scoped preload IPC bridge.
- `package.json` defines `typecheck`, `check:electron`, `test`, `build`, `dist:win`, `dist:dir`, and `verify`. The requested local scripts exist; `build` includes typecheck and `dist:win` builds then packages NSIS.

## Existing implementation confirmed in source

- Saved account profiles with Microsoft device-code auth and username-only offline auth.
- Independent Mineflayer sessions and per-profile chat history.
- Chat phase model: connecting, joined, login-required, ready.
- Bounded reconnect policy (five attempts, exponential delay), cancellation, stale-session event guards, and graceful shutdown.
- Microsoft auth token cache and Discord webhook values use Electron safeStorage when available; Microsoft cache has a memory-only fallback when secure storage is unavailable.
- Discovery reads only the connected client's loaded-world data, validates scan radius, and stores/deduplicates discovered targets.
- Region analysis, Base Finder ranked candidates, coordinate map, RTP discovery loop, bounded A* exploration, and in-process multi-bot exploration coordination.
- Persistent activity/notification history, sensitive-looking value redaction, atomic local stores with backup recovery.
- IPC sender/frame validation and restricted renderer navigation.

## Chat regression baseline

The requested commit `552d07464902c1e55082048ab5b6f71a6e6a787d` is the current branch HEAD. Its parent `6691f3157a53e6f0342039de40d3a60e855ba186` contains the main-process fix for an auth prompt arriving before Mineflayer's `login` event. The HEAD adds a regression test that:
1. rejects chat before the server has accepted the connection;
2. receives an early `/login` prompt and allows a manual `/login` command;
3. receives a later `login` event without downgrading the phase or disabling chat;
4. keeps the other profile's chat history empty.

This is a fake-Electron/fake-Mineflayer integration test. It is not evidence of a successful live server connection. Chat remains intentionally disabled during the raw handshake, before the server has accepted the play login.

## Gaps against the requested expansion

- Character profiles currently model account/server identity and a few existing per-profile fields (RTP command and optional Discord webhook). They do not yet provide the requested six-tab character editor or independent automation/notification/connection preference schema.
- There is no per-character encrypted server-password vault or automatic login/register command templating. The current auth-prompt detector only identifies prompts; it does not send credentials automatically.
- No GUI/menu server-transfer automation is implemented.
- No anti-AFK movement, conditional auto-eating, safe auto-clicker, or configurable per-profile AFK command runner is implemented.
- No AI chat integration is implemented. Do not add a paid API dependency or enable automatic replies by default.
- Existing notifications/history are general app events; the requested per-character notification rules (health, private message, nearby player, 60-second offline) are not implemented.
- Bot groups currently support controlled sequential starts by auth type. The main process enforces a hard 30-session software ceiling, but it is not a tested hardware capacity. Resource benchmarks at 1/5/10 bots remain outstanding.
- Settings, language preference, and centralized English/Turkish translations are not implemented. Several navigation destinations are explicitly rendered as Coming Soon.
- Existing account add/remove flows do not yet expose the requested edit/copy/duplicate character workflows.

## Security and behavior boundaries

- Do not store server passwords in the existing account JSON file. Add a dedicated per-profile secret store backed by Electron safeStorage, fail closed or keep secrets in memory if encryption is unavailable, and redact all secret-bearing command strings from logs and error events.
- Microsoft credentials must continue to use the official device-code flow. Do not collect Microsoft passwords in the app.
- Do not automate CAPTCHA, verification codes, anti-cheat, hidden chunks, or server access controls. Pause and notify on verification prompts.
- Keep bot automation opt-in, per-profile, cancellable, and disabled by default. Only run on servers that explicitly permit the relevant bot actions.
- Do not claim that 10–30 sessions are practical on the target PC until measured.

## Verification evidence and limitations

- The branch README records 158 local Vitest tests, TypeScript/Electron checks, a Vite build, and a local Windows x64 NSIS package from an earlier local run. This audit did not rerun those commands.
- GitHub Actions attempts recorded in the README/TODO failed before runner steps were assigned. They are not source-test failures and do not justify a paid plan.
- The current branch still needs a fresh local run of `npm.cmd ci`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run dist:win` on Windows 11.
- No live Minecraft 1.21.11 server acceptance test, real Microsoft sign-in/DPAPI acceptance test, clean Windows installer test, or 1/5/10-bot resource benchmark is verified by this audit.

## Recommended implementation order

1. Re-run the existing local verification on the current branch and preserve the chat regression behavior.
2. Add a versioned per-character settings schema and migration tests without changing existing account IDs or token-cache paths.
3. Add a dedicated safeStorage-backed per-profile secret vault and redaction tests.
4. Add character edit/copy/delete workflows and independent per-profile settings persistence.
5. Add opt-in, conservative automation modules with isolated lifecycle managers and fake-bot tests.
6. Add per-profile notification rules and safe pause/notify behavior for verification prompts.
7. Add centralized English/Turkish UI localization and persist the selected language.
8. Re-run the full local suite and NSIS build, then perform live acceptance tests only on an explicitly permitted test server.
