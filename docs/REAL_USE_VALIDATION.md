# Real-use validation: offline accounts, build and performance plan

Status legend: **DONE** = actually executed; **READY** = script/plan written, not executed; **BLOCKED** = could not be run in the development sandbox.

## 1. Evidence so far
| Item | Status | Notes |
|---|---|---|
| minecraft-protocol accepts `auth: 'offline'` + `username` | DONE (docs only) | Documentation of minecraft-protocol 1.66.2 states "Set `auth` to `offline` if the server is in offline mode" and that `username` is the name to join as. The installed version's source was not read (no registry access). |
| Real offline connection | READY | `scripts/offline-smoke.mjs`, needs a server (section 3). |
| `npm ci`, `npm test` (real Vitest), `tsc`, `vite build` | BLOCKED in sandbox | Package installs are refused there. Run `npm run verify` on Windows 11 (section 2). |
| Installer | READY | `npm run verify -- --dist`. |
| UI check in the real app | READY | Checklist in section 4. |

## 2. Dependency and build verification (Windows 11, PowerShell)
```
node -v          # Node 20 or 22 LTS
git fetch; git checkout feature/prioritized-discovery-scan
npm run verify   # npm ci, typecheck, vitest, vite build; writes verify-report.txt
```
Expected first-run risks (not yet seen, because it has never run for real): the TypeScript check may report errors my approximate stub-based check could not see; real Vitest may differ from my local runner for fake timers and matchers; `electron/main-offline.test.mjs` and `token-vault.test.mjs` use fakes. Paste `verify-report.txt` plus any failing output and fixes follow.

## 3. Offline server connection test
1. Run a local server with `online-mode=false` in `server.properties` (Paper 1.21.11 or vanilla). Without it, offline names are rejected by design (the server asks for Microsoft authentication). Keep `max-players` above the bot count, and `connection-throttle` in `bukkit.yml` at its default first to observe real throttling.
2. `node scripts/offline-smoke.mjs --host 127.0.0.1 --bots 3 --hold 30 --duplicate --reconnect`
3. Expected: 3 x `spawned`; the duplicate-name attempt is kicked or refused by the server (record the exact message; the app's `explainConnectionFailure` text should be compared with it); the re-join after `end()` spawns again. A "failed" duplicate result is the desired behaviour.
4. Then in the app: add offline profiles, Start from Bot Manager, check chat, stop and start again.

## 4. UI checklist (real app, `npm run dev`)
- Add account -> Offline tab: one name, then `A_1, A_2, A_3`; invalid name (`ab`, `bad name`) shows an error; duplicate name on same server reports a per-name failure while others are added.
- Accounts list and Bot Manager show OFFLINE/MICROSOFT badges; filter works; counts match.
- Offline Start shows no Microsoft code window; Microsoft Start still shows it.
- Group start: offline up to 10, 4.5 s apart; Stop group cancels the queue.
- Layout at the default window size (textarea and badges are unstyled-guess CSS, never rendered yet).

## 5. Disconnect, reconnect, name collision (what the code claims, to be confirmed by section 3)
- Dropped connection (`end`): the main process schedules a controlled reconnect with backoff (`reconnectAttempts`/`reconnectTimers` in `main.cjs`).
- Server kick: reconnect is paused and the status explains why (offline names kicked for duplicate login get an explanation).
- Same offline name twice on one server: blocked when adding; a second client with the same name still collides at the server, which is why the app refuses it.
Each needs a live observation; unit tests only prove the logic with fakes.

## 6. Performance plan (i5-10400F, 16 GB)
Run on a local offline server, bots idle first, then with exploration enabled. Record from Task Manager / `typeperf`, and `offline-smoke-report.json` samples (that script measures only its own process).

| Stage | Bots | Hold | Pass criteria (proposed, adjust after the 1-bot baseline) |
|---|---|---|---|
| A | 1 | 10 min | Baseline: app RSS and CPU %, no disconnects |
| B | 5 | 10 min | RSS growth roughly linear; no disconnects; UI responsive |
| C | 10 | 15 min | App + server fit comfortably in 16 GB; CPU < ~70% sustained |
| D | 30 | 20 min | Same; note chunk memory per bot, `view-distance` effect (lower it to 2–4 on the bot side/server first) |

Per stage record: time to connect all bots, RSS (main + renderer + helper), CPU %, dropped/kicked count, server TPS, and whether discovery/exploration keeps up. Increase only if the previous stage is clean. Likely hotspots to measure, not assume: per-bot chunk storage, A* planning bursts, renderer redraw with many bots, event-log growth. Run server and bots on the same PC only for smoke tests; the 30-bot stage will compete with the server for RAM.

## 7. Not done
Nothing in sections 2–6 has been executed yet. No result in this file is a pass.
