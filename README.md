# MC Auto Base Finder

A free, local-first Windows desktop application for managing Minecraft Java accounts and inspecting world data that the connected client is legitimately sent.

> **Current status:** Phase 1 foundation. The desktop shell, navigation, local account profiles, and Windows CI build are being established. Minecraft network connections, discovery, and target scanning are not implemented yet.

## Goals

- Windows 11 desktop app with a dark, focused interface
- Account profiles stored locally (never commit account data or tokens)
- Mineflayer-based connection layer, starting with one bot
- Discovery limited to chunks and block data actually sent to the client
- Target registry with coordinate de-duplication and local history
- Notifications and recovery with explicit server-rule compliance
- Lightweight operation suitable for modest hardware

## Technology

- Electron + React + TypeScript + Vite
- Node.js main process and a narrowly-scoped preload bridge
- Mineflayer (planned connection adapter)
- SQLite (planned persistence for discoveries and history)

## Development

Requirements: Node.js 22 LTS or newer and npm.

```powershell
npm install
npm run dev
```

Build the renderer and type-check:

```powershell
npm run build
```

Package a Windows installer (run on Windows):

```powershell
npm run dist:win
```

## Safety and server rules

The application must not bypass anti-cheat, access hidden/unloaded world data, or automate actions prohibited by a server. Discovery will only inspect block data available to the connected client in an environment where the server permits this use. Do not use this software on a server whose rules prohibit bots, alternate accounts, or scanning.

## Privacy

Account profiles contain only user-defined labels, server host/port, and Minecraft version. Authentication tokens and credentials must remain in the operating system's local application data and must never be committed. Do not share logs containing private server details.

## Project status

See [TODO.md](TODO.md) for the implementation roadmap and verified status. The first milestone is a working Windows desktop shell; a successful CI build is not the same as a locally tested Windows installer.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
