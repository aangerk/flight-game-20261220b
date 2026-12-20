# Cinderline Skimmer — Hold the Canyon

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/aangerk/flight-game-20261220b/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/aangerk/flight-game-20261220b/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

An original flight game. Last light over Vermilion Canyon, and eight fires
are climbing the red-rock walls. Take the twin-float Skimmer off mesa-top
Runway 09, skim the river to fill her belly tank, drop on each glowing
target ring, ride the fire thermals back up — then bring her home before
the fire line jumps the river.

See the bounty: https://make.fun/bounty/best-flight-game-20261220-1200

## Play

Open `game/index.html` in a desktop browser (or `node serve.ts` and open
http://localhost:8080). No network request, no build step, no image or
sound files: the canyon is a deterministic heightfield with banded strata,
the aircraft and its lit instrument panel are painted in code, and the
engines, wind, scoop spray and drop whoosh are synthesised with WebAudio.

- **Mouse:** steer — move to bank and pitch toward the pointer; click to drop.
- **Keyboard:** `←` `→` bank, `↑` `↓` pitch, `W`/`S` throttle, `A`/`D`
  rudder, `Space` drop water, `Shift` boost, `B` airbrake, `C`
  chase/cockpit camera, `P` pause, `M` mute, `R` restart, `Enter` take
  off from the menu.
- **The run:** take off east, skim the river low and flat until the tank
  reads full, climb to the cyan target ring over the next fire and drop —
  centred drops pay up to ~740 and can kill a fire in one pass. Eight
  fires, alternating canyon walls, then land aligned, slow and shallow on
  Runway 09.
- **Watch the panel:** airspeed, horizon, altimeter, heading gyro, tank
  and RPM gauges are all live, with compass, speed and altitude tapes,
  scoop/drop/stall/fire lamps and a canyon-saved meter that drains while
  fires burn. Thermals over a hotspot shove you upward; stall too slow
  and the nose drops.
- **Three alarms:** Ember (calm air, wide drops), Blaze (canyon gusts),
  Inferno (hard wind, tight drops, faster fire spread).

## Hand in

`node main.ts` (Node 22) copies `game/` and `screenshots/` to `/output`
(or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with `buildDossier`
from the vendored `vendor/makefun-game.ts`, byte-for-byte as the gate
rebuilds it. Screenshots are real renders of the game itself, staged from
seeded states via `?shot=title|flight|runway|win`.

MIT licensed. All names, places, art and sounds are original to this entry.
