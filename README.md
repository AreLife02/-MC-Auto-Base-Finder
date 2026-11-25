# MC Auto Base Finder

A free, local-first Windows desktop application for managing Minecraft Java account profiles and inspecting only world data that a connected client is legitimately sent.

> **Current status:** Phase 1 desktop foundation is present in the repository: Electron shell, React/TypeScript interface, navigation, dashboard, and local server-profile storage. The Minecraft connection adapter, live bot controls, discovery scanner, and target registry are not implemented yet. The Windows CI workflow is being added; do not treat source presence as proof that an installer has been tested.

## Goals

- Windows 11 desktop app with a focused dark interface
- Local account profiles (never commit credentials, authentication caches, or webhook URLs)
- Mineflayer connection adapter, starting with one bot
- Discovery limited to chunks and block data actually sent to the client
- Target registry with coordinate de-duplication and local history
- Notifications and recovery with explicit server-rule compliance
- Lightweight operation suitable for modest hardware

## Technology

- Electron + React + TypeScript + Vite
- Node.js main process and a narrowly-scoped preload bridge
- Mineflayer (planned connection adapter; protocol compatibility must be verified before enabling)
- SQLite (planned persistence for discoveries and history)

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

See [TODO.md](TODO.md) for implementation status. A successful CI build is not the same as a locally tested Windows installer or a verified connection to a real server.
