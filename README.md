# Sawah Pulang — the rice-terrace maze

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Hasanrdp/best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Hasanrdp/best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

Five flooded rice fields stand between you and home. Walk the dry bund
paths between the plots, gather the three golden seed sacks hidden in
every field, and the harvest gate opens. Crows patrol the far corners
and hunt anyone who strays close — caught means back to the gate and
ten seconds on the clock. Your parchment map fills in only where your
feet have actually been, so every shortcut is one you earned.

## How to play

- **WASD / arrow keys** walk, **Shift** hurries.
- **Click any path tile** and the farmer strolls there along the bunds.
- **P** pauses, **R** restarts the field, **M** toggles sound.
- The gold arrow at the screen edge points at the nearest seed sack,
  then at the gate once all three are carried.
- Each field is timed against a par; finishing under par pays a bonus.
  Time, steps and score are counted in the sidebar all run long.

Fields grow from First Light to Harvest Dusk: bigger mazes, more crows,
warmer light. Every field is grown from a fixed seed, so the run is the
same fair maze for everyone who plays it.

## Run it

Open `game/index.html` in a desktop browser — no build step, no network,
no dependencies. Sound is synthesized live with WebAudio; all art is
drawn on canvas at runtime.

To produce the make.fun hand-in bundle (game, screenshots, dossier):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed; see `LICENSE`.
