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

The score is an attention signal, not proof that a player base exists. A high
score can be caused by naturally generated structures or unrelated storage.
The current analyzer does not inspect surrounding block layouts, player activity,
or unloaded chunks. It does not infer or access hidden server data.

## Current discovery boundary

Mineflayer discovery currently inspects only blocks already present in the
connected client's loaded world. It does not move the bot, request chunks, or
automatically explore new terrain. Movement and route planning remain separate
future work and must respect the rules of the server being used.
