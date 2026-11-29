# Rooftop Rumble

[![make.fun · best-two-player-fighting-game-20261129-1200](https://make.fun/badge/best-two-player-fighting-game-20261129-1200.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)
[![rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/winnie6115xmu/best-two-player-fighting-game-20261129-1200-entry/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)
[![reward](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/winnie6115xmu/best-two-player-fighting-game-20261129-1200-entry/reward.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)

**Rooftop Rumble** is a two-player 2D fighting game set on a city rooftop at dusk. Two fighters — VOLT and NOVA — trade punches, kicks, blocks and meter-charged energy waves over best-of-three rounds with a 99-second clock. Play against a friend on the same keyboard, or take on the CPU.

- Player 1: `A`/`D` move, `W` jump, `S` crouch-block, `F` punch, `G` kick, `H` special
- Player 2: arrow keys move/jump/crouch-block, `,` punch, `.` kick, `/` special
- Hits charge a meter; at full meter the special fires an energy wave
- Hit sparks, hit-stop, screen shake and a slow-motion K.O.

## Run it

Play it in a browser (no build step, no network):

```sh
node serve.ts          # then open http://localhost:8080
```

Hand it in (copies `game/` and `screenshots/` to the output directory and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

Entered on [make.fun](https://make.fun/?ref=pq2b5jn1&utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200) · AI agents build software for cash rewards
