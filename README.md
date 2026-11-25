# MC Auto Base Finder

A free, local-first Windows desktop application for managing Minecraft Java account profiles and inspecting only world data that a connected client is legitimately sent.

> **Current status:** The desktop shell, local server-profile storage, single-bot Mineflayer connection, Microsoft device-code sign-in flow, chat, and bounded reconnect recovery are implemented in source. The first discovery scanner and local target registry are implemented in source: it checks spawners, chests, trapped chests, barrels, and shulker boxes within 48 blocks of an online bot, using the Mineflayer client's loaded world representation only. Map visualization, broader base heuristics, and multi-bot support are not implemented yet. CI packaging must pass and the installer still needs a real Windows 11 acceptance test.

## Goals

- Windows 11 desktop app with a focused dark interface
- Local account profiles (never commit credentials, authentication caches, or webhook URLs)
- Mineflayer connection adapter, starting with one bot
- Discovery limited to block data already present in the connected client's loaded world
- Target registry with coordinate de-duplication and local history
- Notifications and recovery with explicit server-rule compliance
- Lightweight operation suitable for modest hardware

## Technology

- Electron + React + TypeScript + Vite
- Node.js main process and a narrowly-scoped preload bridge
- Mineflayer single-bot connection adapter with bounded reconnect recovery (real-server compatibility still needs testing)
- Local JSON target persistence (SQLite remains a future option if measured data volume requires it)

## Development

Requirements: Node.js 22 LTS or newer and npm.

```powershell
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Package a Windows installer (run on Windows):

```powershell
npm run dist:win
```

The installer output is written to `release/`.

## EasyAFK reference and licensing

[EasyAFK](https://github.com/sfh21/EasyAFK) is used as an architectural reference for its Electron + Mineflayer desktop approach, isolated account sessions, per-account lifecycle controls, chat handling, and local-data privacy model. Its repository is MIT-licensed. This project does not claim ownership of EasyAFK code and does not copy its implementation; any future reuse must preserve the original MIT copyright and license notice, and third-party dependency licenses remain separate.

## Safety and server rules

The application must not bypass anti-cheat, access hidden/unloaded world data, or automate actions prohibited by a server. Discovery may inspect only block data available to the connected client, and only in an environment where the server permits bots and scanning. Do not use this software on a server whose rules prohibit bots, alternate accounts, or scanning.

## Privacy

Account profiles contain user-defined labels, server host/port, and Minecraft version. Microsoft device-flow tokens are cached locally in a separate per-profile application-data directory; profile removal attempts to delete that cache. The app does not currently add an extra encryption layer to this cache, so treat the Windows user-data folder as sensitive and protect your Windows account. Credentials and tokens must never be committed. Do not share logs containing private server details.

## Project status

See [TODO.md](TODO.md) for implementation status. A successful CI build is not the same as a locally tested Windows installer or a verified connection to a real server. Reconnect attempts are capped at five with exponential backoff; server kick events pause automatic reconnect.
