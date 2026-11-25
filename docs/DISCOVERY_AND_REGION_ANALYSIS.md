# Discovery data and region analysis

## Persistent target storage

Discovered targets are stored locally in the Electron user-data directory as
`discovered-targets.json`. The store normalizes records, deduplicates them by
server, dimension, and block coordinates, and serializes writes so concurrent bot
scans do not overwrite one another. Writes use a temporary file followed by an
atomic rename.

The current store keeps at most 10,000 targets. Search supports text, target type,
server, dimension, offset, and bounded page size.

## Region scoring

The first region analyzer groups recorded targets into 48-block horizontal grid
cells, separately for each server and dimension. It assigns a heuristic score
using the counts of spawners, shulker boxes, and containers, plus a small bonus
when multiple target categories occur together.

The score is an attention signal, not proof that a player base exists. The analyzer returns a reason list showing the points contributed by spawners, shulker boxes, containers, and category-diversity bonuses; it also explains when a raw score is capped at 100. A high
score can be caused by naturally generated structures or unrelated storage.
The current analyzer does not inspect surrounding block layouts, player activity,
or unloaded chunks. It does not infer or access hidden server data.

## Current discovery boundary

Mineflayer discovery currently inspects only blocks already present in the
connected client's loaded world. It does not move the bot, request chunks, or
automatically explore new terrain. Movement and route planning remain separate
future work and must respect the rules of the server being used.


## Bounded automatic exploration

The exploration controller is opt-in and starts only after the user presses its
control in the desktop app. It uses a small A* planner over blocks already
available through Mineflayer's client-side world view. A candidate standing
position is accepted only when the block below is solid, the two body spaces
are clear, and the location is not a known hazard. Unknown/unloaded blocks are
treated as unsafe rather than guessed.

Movement is limited to a configurable radius from the starting point (128
blocks by default), uses ordinary forward/jump controls, and disables sprint.
The controller watches distance-to-waypoint progress, stops controls when a
waypoint is reached, and attempts route recalculation after a stall. It stops
when no safe route is available, when the boundary is reached, when the bot
disconnects, or when the user stops it.

Completed 8-block grid cells are persisted in `exploration-progress.json`,
separately by server and dimension, so completed cells are not selected again
after an app restart. Failed or interrupted routes are not marked completed.

The controller is deliberately conservative, not a replacement for a mature
Minecraft pathfinding library. It does not mine, place blocks, open containers,
use commands, bypass server protections, or request hidden/unloaded chunk data.
Terrain such as complex stairs, doors, fluids, moving entities, and server-side
movement restrictions can still make a route fail; the controller should stop
rather than claim that a destination was reached.

## Coordinate map

The Discovery screen plots recorded targets and heuristic regions in X/Z space
relative to the selected bot's current position. Zoom controls change the map
scale. The map does not invent terrain or render unexplored chunks. Markers are
limited for renderer performance, while the full target list remains searchable.

## Multi-bot exploration coordination

Concurrent bot sessions share an in-process exploration coordinator. Active 8-block
cells are reserved by account and scoped to server plus dimension, so two bots in
the same running application do not intentionally select the same active cell.
Reservations are renewed while a bot is exploring and expire after 60 seconds if
a bot stops unexpectedly. Completed cells are shared immediately between active
bots and continue to be persisted by the existing exploration progress store.

This is a single-application coordination layer, not a distributed scheduler:
separate application instances do not share live reservations. The persistent
visited-cell store remains the cross-restart source of completed progress.

## Movement transition and boundary checks

The A* planner validates movement edges as well as standing positions. A
one-block ascent is rejected when the lower column has insufficient jump
headroom, while descending transitions continue to require a safe destination.
Initial and recalculated paths are constrained against the exact starting X/Z
position, with a small stopping margin before the configured exploration radius.

The movement controller rechecks the next transition against the live loaded
world immediately before applying controls. These checks reduce avoidable
collisions but do not replace a live Minecraft runtime test.
