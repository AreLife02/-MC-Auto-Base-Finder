# Architecture and technical decisions

## Desktop boundary

The Electron main process owns local persistence and future network clients. The renderer is a React UI and receives only narrow, validated operations through `electron/preload.cjs`. Context isolation is enabled, Node integration is disabled, and the renderer is sandboxed.

## Current data

Account profiles are stored under Electron's per-user application data directory in `accounts.json`. They contain a display name, server host, port, selected Java version, local status, and creation timestamp. They do not contain credentials, Microsoft refresh tokens, or webhook secrets.

The add/list/remove operations are real local persistence. A single Mineflayer session can connect, report lifecycle events, receive/send chat, and shut down. Transient disconnects trigger at most five automatic retries with exponential backoff (2, 4, 8, 16, and 30 seconds); an explicit server kick pauses retries. The exact target server and proxy still require integration testing.

## Minecraft protocol

Mineflayer is selected because it exposes entity and block data from the connected client and has a maintained Prismarine ecosystem. Upstream Mineflayer release notes record Minecraft 1.21.11 support in the 4.35.0 line; the project currently depends on the compatible 4.37.1 range. This must still be verified by a local integration test against the exact target server and proxy.

## Viewer decision

Prismarine Viewer is the first candidate for the Map module because it can render a Mineflayer bot's client-side world without building a second Minecraft renderer. Its documented compatibility list names 1.21.4 as the latest 1.21 minor explicitly, and says other versions of the same major use the closest supported textures/models. Therefore it is a promising rendering candidate, not yet a verified exact 1.21.11 visual match. Before adding it, measure memory/CPU on the target PC and test an isolated viewer window/embedded local endpoint.

## Discovery invariant

Only inspect blocks/chunks already delivered to the bot by the server and currently present in the client's loaded world. Never query hidden server state, force-load remote chunks, evade anti-cheat, or automate movement to scan a server that disallows it. The first discovery integration test must use a local test world or a server that explicitly permits this behaviour.

## Scale plan

Do not launch many clients by default. Measure one bot first, then 2, 5, and 10, recording process memory, CPU, reconnect rate, and server policy. A 30-account data model is not evidence that 30 live connections are safe or performant.


## Discovery scanner (first implementation)

The first scanner uses Mineflayer's `bot.findBlocks` against the bot's current client-side world representation and verifies each returned position with `bot.blockAt`. It does not move the bot, request chunks, or inspect server-side state. It checks a 48-block radius every 8 seconds for mob spawners, chests, trapped chests, barrels, and colored shulker boxes. Results are de-duplicated by server, dimension, and coordinates and stored in the app's local `discovered-targets.json` file (up to 10,000 records). Discovery automatically stops when the bot disconnects or is stopped. This is a block-target finder, not yet a complete base-classification algorithm; local test-world and target-server integration tests remain required.
