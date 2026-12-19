---
name: squad-command
description: Map of the Squad Command browser game (docs/tools/squad-command.html, the co-op RTS / first-person shooter prototype in 3D). Use for ANY request about it, however loosely worded — "the RTS game", "the CoH game", "the squad / war / WW2 game", "the commander game", command mode, field / FPS mode, the officer, squads, riflemen, HMG, mortar, jeep, driving, orders, shift-queue, waypoints, retreat, reinforce, manpower, sectors, territory, victory points, tickets, fog of war, cover, tall grass, sandbags, tank traps, suppression, the enemy AI, the minimap, the paper map, graphics / smoke / explosions, multiplayer plans, or bugs in any of these.
---

# Squad Command — agent guide

A single-player browser prototype of a **co-op RTS / FPS**: Company of Heroes 3 is the baseline. One player is the
**commander** (top-down RTS: build squads, give orders, hold sectors); the eventual multiplayer version adds 2+
players who fight in first person **inside** those squads. In the prototype the one player switches between both
roles. Vanilla JS in one IIFE, no build; three.js r128 (global build) from cdnjs and the Chakra Petch Google Font are
the only dependencies. Deployed with the rest of the site from `docs/` on `deploy-main` (see the root `CLAUDE.md`).
The game is the user's own design; keep new content original (no CoH names, units, art or logos).

**Read `DESIGN.md` in this folder before adding features.** It holds the vision, the decisions already made and why,
the multiplayer plan and the backlog. This file is the code map.

## Files

| File | What it is |
|---|---|
| `docs/tools/squad-command.html` | Page: CSS, `#gl` WebGL canvas, DOM HUDs (`#rts` command HUD, `#fps` field HUD), `#labels` (point labels), `#ovl` overlay (title / pause / game over), `#toast`. Simple.css deliberately omitted. |
| `docs/js/squad-command.js` | Everything else, one IIFE (~1500 lines): data, geometry, path finding, scene, units, effects, simulation, AI, player, input, HUD, loop. Ends with the `window.__sc` test hook. |
| `docs/index.html`, `README.md` | Webtools list entries. |
| `.claude/skills/squad-command/smoke-test.js` | Headless regression check (see Testing). |
| `.claude/skills/squad-command/DESIGN.md` | Design + handoff notes (vision, rules, roadmap). |

## Controls

- **Command (RTS):** left-click / drag-box select (Shift adds), right-click **move** (on a visible enemy: **attack**
  that squad), `A` attack-move, `M` move, `S` stop, `R` retreat, `F` reinforce (in HQ), `1`–`4` build
  Riflemen / HMG / Mortar / Jeep, **Shift + any order = queue it** (with `A`/`M` armed, Shift keeps the command armed
  for a chain of clicks; it disarms on Shift-up). WASD / arrows / screen edges / middle-drag pan, wheel zoom, Space
  centres on the selection, minimap click pans, minimap right-click moves. Clicking a selected squad's card centres
  the camera. `Tab` → field (as the officer, at HQ).
- **Field (FPS):** WASD, Shift sprint, mouse look (pointer lock; falls back to unlocked mouse-look if refused),
  click fire, right-click aim (or set up / pack up the HMG and mortar), `E` join the nearest friendly squad within
  ~4.5 m (Jeep: drive it) / `E` again leave, `R` reload, `Q` rifle ↔ SMG (riflemen), hold `M` paper map, `Tab`
  back to command **only inside the HQ ring**, `Esc` pause. Driving: W/S throttle, A/D steer, Space brake, mouse
  looks around; the jeep's AI gunner keeps firing.

## Code map (in file order)

| Section | Key names | Notes |
|---|---|---|
| definitions | `TEAMS`, `HQ`, `TYPES`, `WEAP`, consts `SIGHT CAP_R POP MOVE_SUPP JEEP_COVER REPAIR_AFTER REPAIR_RATE`, `POINTS`, `BUILDINGS`, `GRASS`, `OBS`, `HEDGES`, `WIRE`, `FIRES`, `CRATERS0` | All balance numbers live here (plus economy consts below). `BUILDINGS` rows are `[x,z,w,d,h]`; `h < 2.5` = **low wall** (blocks movement, not sight; gives cover). `HEDGES` are appended to `OBS` as 1.1 m low obstacles. `WIRE`/`FIRES`/`CRATERS0` are scenery only. |
| geometry | `segBox`, `los`, `clearPath`, `inGrass`, `nearLow`, `nearJeep`, `cover(x,z,team)`, `pushOut` | 2D (x,z) world. `los` ignores low obstacles; `clearPath` inflates all obstacles 0.8 m. `cover` → `'grass' \| 'wall' \| 'jeep' \| null`. |
| path finding | `blk` grid (2 m cells, obstacles inflated 0.9 m), `findPath` | A* with a binary heap, 8-neighbour, no corner cutting, then string-pulled with `clearPath`. Straight line if clear. Built once at load — **obstacles are static**. |
| renderer & scene | `renderer` (shadows, ACES tone mapping), `WIND`, `srnd/srr` (seeded RNG for scenery), `SKY`, `fpsFog`/`rtsFog`, `rtsCam`, `fpsCam`, `sun` | `srnd` makes props identical every load; gameplay uses `Math.random`. |
| ground | `gcv` canvas (5 px/m) → `groundTex`; `terr` overlay canvas (1 px/m) | Ground painted once (dust, roads, grass, craters, scorch). `drawTerritory()` repaints sector ownership (Voronoi `sectorOf` around points + HQs) — command view only. |
| decor | `clothGeo`/`waveCloth` (flags), decor IIFE (grass with wind shader, sandbag walls, hedgehogs, houses, treeline, props, barbed wire, watchtowers, hills), `clouds`, `pointVis` | Everything static and instanced where possible. Half the houses are drawn damaged (`bIdx % 2`). |
| unit meshes | `GEO`, `MAT`, `makeMan`, `makeJeep`, `setGun` | Low-poly figures (legs swing, arms, pack). `setGun` swaps the carried weapon (tripod HMG, mortar tube). |
| effects | `tracer`, `dust`, `flash`, `fireball`, `addFire`/`updateFires`, `marker`, waypoint lines `drawWaypoints` | Pools / arrays updated in `syncMeshes`. A tracer/flash carries `vis` so the command view hides fire from unseen enemies. |
| sound | `audioInit`, `snd(kind,x,z)` | Noise-burst WebAudio synth, distance-attenuated from `listener()`. |
| game state | `G` (per game), `mode`, `paused`, `cam`, `P` (the player), `newGame`, `mkSoldier`, `spawnSquad`, `order`/`startOrder`/`nextOrder` | See State model below. |
| combat | `damage`, `kill`, `findTarget`, `aiFire`, `fireShell`, `explode` | Hit chance formula in `aiFire`. |
| simulation | `updateSquad`, `updateSoldierAI`, `computeVis`, `updatePoints`, `updateEconomy`, `queueBuild`, `reinforce`, `aiBrain` | Economy consts here: `income()`, `AI_BONUS`. |
| player | `refill`, `playerDied`, `respawnOfficer`, `nearSquadMan`, `joinSquad`, `leaveSquad`, `rayBox`, `rayMan`, `mortarAim`, `playerFire`, `updateDrive`, `updateFPS` | Hitscan from the camera; the mortar fires a real shell. |
| viewmodels | `vm`, `vmModels`, `aimRing`, `updateVM` | Gun boxes attached to `fpsCam`, `depthTest:false`. |
| modes | `lock`, `looking`, `setMode`, `toField`, `toCommand` | |
| input | `groundAt`, `toScreen`, `manAt`, `issue`, mouse/key listeners, `cmd`, `build`, `setHint` | |
| HUD | `toast`, `drawMini`, `drawPaperMap`, `squadStatus`, `updateRTSUI` (cached `setHTML`), `updateFPSUI` | DOM + 2D canvases. |
| overlays | `showOverlay(kind)`, `ovlAction`, `gameOver` | Title text = the in-game help: keep it in sync with controls. |
| per-frame | `syncMeshes` (positions, fog-of-war visibility, animations, effects), `drawWaypoints`, `updateShells`, `updateRTSCam` | |
| loop | `step(dt)` (fixed 1/60 substeps from `frame`), `frame` | `step` order: vehicles list + jeep repair → visibility (every 0.25 s) → squads → soldier AI → HQ heal → shells → points → economy → enemy AI (every 1.5 s) → player. |

## State model

- **Soldier** (`mkSoldier`): `{ team, sq, w (weapon key), hp, maxhp, x, z, yaw, cd, ammo, rel, tgt, alive, isPlayer,
  inactive, vehicle, lastCombat, tyaw (jeep turret), mesh, ring, legs }`. `G.soldiers` holds all (dead ones for 20 s).
  The officer (`P.officer`) is a soldier with `sq: null`, `officer: true`.
- **Squad** (`spawnSquad`): `{ team, type, men[], cx, cz (centre the order moves), px, pz (centroid of the living),
  face, order {k: idle|move|amove|attack|retreat, x, z, sq}, queue[], path[], setupT, supp, player, mortarCd, mtgt }`.
- **How a squad moves:** there is **no leader soldier**. The order moves the invisible centre `cx,cz` along `path`
  at the squad speed; each man walks to a formation slot around it (line abreast, 2.3 m apart, alternate men 1.6 m
  back; the crew weapon in front) at 1.5× speed and is pushed out of obstacles. When the player joins, the centre
  *is* the player and the others take a staggered V behind. Vehicles turn toward their slot and drive forward.
- **Orders** (`order(sq,k,x,z,tsq,queued)`): plain = replace current + clear queue; queued = append (or start if
  idle); `stop`/`retreat` always clear. A move/amove ends when the path ends → `nextOrder`. Attack ends when the
  target squad dies. Amove halts while any man has a target (mortar: while `mtgt`).
- **Player** `P`: `ent` (the soldier being controlled: officer, a squad man, or a jeep), `wpn`, `ammo{}`, `yaw/pitch`,
  `set/setting/setDir` (HMG/mortar set-up), `drive/vel/look/steer` (jeep), `dead/respawn`. When `ent.isPlayer`, the
  AI skips that soldier (except a jeep's gunner, which keeps shooting).
- **Game** `G`: `teams[2] {mp, queue[], prodT, tickets, aiT, hqCd}`, `squads`, `soldiers`, `points[] {own -1|0|1,
  prog −100..100, contested}`, `vis[2]` (sets of enemy soldiers each team can see), `sel`, `pending`, `over`.

## Rules in numbers (change them in the definitions)

- **Economy:** start 400 MP, cap 1500; income `180 + 45 × sectors held` per minute (enemy ×`AI_BONUS` 1.2); queue
  ≤ 5; ≤ `POP` 8 squads + queue; reinforce 30 MP per man inside HQ. Tickets 300; each second the side with fewer of
  the 3 ★ VPs loses `0.5 × difference`.
- **Units** (`TYPES`): Riflemen 240 MP / 12 s / 5 men / 100 hp / 4.3 m/s; HMG 280 / 15 / 3 / 85 / 3.5 (set-up 2.2 s);
  Mortar 300 / 17 / 3 / 85 / 3.5 (set-up 2 s, 14–75 m, 95 dmg, 5.5 m radius); Jeep 250 / 14 / 1 / 260 hp / 9 m/s,
  mounted MG fires on the move, takes ×0.35 from small arms, can't capture, repairs 14 hp/s after 8 s out of combat.
- **Hit chance** (`aiFire`): `acc × (1 − 0.45 d/range)` × 0.6 target in cover × 0.85 target moving × 0.5 shooter
  suppressed × 0.7 player target × 1.25 vehicle target × 0.75 moving jeep shooter. Damage ±20 %.
- **Suppression:** each shot adds `WEAP.supp` to the target squad (HMG 0.13), cap 2.5, decays 0.4/s;
  `> MOVE_SUPP (1)` halves speed and accuracy. Mortar hits add 1.
- **Capture:** squad centroid within `CAP_R` 9 m, not retreating, not a vehicle; 7 %/s per squad (max 2); contested
  = frozen. Owning needs ±100; dropping through 0 neutralises.
- **Fog of war (command view):** an enemy is drawn if within `SIGHT` 38 m of any friendly soldier or inside your HQ
  (no line-of-sight test). Mortars may only target enemies their team sees. The field view shows everything the
  camera sees; the field HUD has **no minimap or radar by design**.
- **Retreat:** path to HQ at ×1.35 speed, takes ×0.5 damage, doesn't fire or capture; clears the queue.
- **HQ:** ring radius 16 m; heals 8 hp/s and clears suppression; an HQ gun hits enemies within 22 m (28 dmg, 75 %).
- **Player:** officer pistol 100 hp, respawns at HQ after 6 s; FOV 85° (ADS 45° rifle / 60°); eye 1.62 m, set-up HMG
  1.45 m (low walls are 1.15 m — keep eye > wall), mortar 1.25 m; HMG traverse ±0.9 rad from the set-up direction.
  Jeep: top 17 m/s, accel 8, brake 16, reverse 5, steer 1.5 rad/s.

## Recipes

- **New squad type:** add to `TYPES` (and a `WEAP` entry if it has a new weapon; `heavy` = the crew weapon one man
  carries), a mesh branch in `setGun` (or a `make*` like `makeJeep` for vehicles), a build button in the HTML
  `#build .row` + key in the keydown handler + `c_<type>` cost label, the AI's `want` choice in `aiBrain`, the title
  help text, and a smoke-test check.
- **New order:** handle `k` in `startOrder`, its movement/halt rule in `updateSquad`, a button in `#cmds` (+ key),
  a colour in `WP_COL` for its waypoint line.
- **New terrain / cover kind:** data list + a test in `cover()`; paint it in the ground IIFE; if it blocks movement
  add it to `OBS` **before** the path grid is built (that's why `HEDGES` are pushed right after `OBS`).
- **New map:** the map is implicit in `POINTS`, `BUILDINGS`, `GRASS`, `HEDGES`, `WIRE`, `FIRES`, `HQ`, `MW/MH`.
  Multiple maps would need these wrapped in a map object and the static builders (path grid, ground canvas,
  sectors, decor) turned into functions — see the backlog in `DESIGN.md`.
- **Balance change:** edit the numbers above, run the smoke test, then play a match or two against the AI.

## Testing

```sh
node .claude/skills/squad-command/smoke-test.js
# sandboxed session without access to cdnjs (Claude cloud sessions usually can't reach it):
npm i --prefix /tmp/three three@0.128.0
THREE_JS=/tmp/three/node_modules/three/build/three.min.js node .claude/skills/squad-command/smoke-test.js
# add SHOTS=/tmp/shots to save command.png and field.png for a visual check
```

Headless Chromium (Playwright, preinstalled in Claude cloud sessions) with SwiftShader WebGL; it steps the
simulation by hand through `window.__sc`, so it takes ~1–2 minutes regardless of frame rate. 22 checks: path
finding, shift-queue, capture + income, jeep can't capture, building + caps, combat, cover kinds, jeep armour and
repair, join/leave + weapon hand-over, HMG eye height, driving, HQ-only command switch, VP ticket drain + victory, a
20-minute AI match running cleanly, no page errors. Fights use `Math.random`; if a check flips, rerun before debugging. **Keep `window.__sc` in sync** when renaming the functions it exposes. In headless runs pointer lock may
engage and inject a mouse spike: set `P.pitch` explicitly before taking field screenshots.

## Publishing as a claude.ai artifact

The user also has a private claude.ai artifact "Squad Command". It is the same game as one self-contained file:
inline `docs/js/squad-command.js` into the page, drop the ← Back link, retitle to `Squad Command`:

```sh
python3 - <<'EOF'
h = open('docs/tools/squad-command.html').read(); js = open('docs/js/squad-command.js').read()
h = h.replace('<script src="../js/squad-command.js"></script>', '<script>\n' + js + '\n</script>')
h = h.replace('<a class="back" href="../index.html">← Back</a>\n', '').replace('<title>Squad Command – Webtools</title>', '<title>Squad Command</title>')
open('/tmp/squad-command-artifact.html', 'w').write(h)
EOF
```

The artifact runs in a sandboxed frame where pointer lock can be refused; the game handles that (`noLock`).

## Known gaps (details and priorities in DESIGN.md)

- Single player only; no networking. The simulation runs in fixed 1/60 s steps but uses `Math.random`, so it is not
  seeded or deterministic.
- One fixed map; obstacles are static (no destruction), and props like wire, crates and watchtowers have no collision.
- Formations ignore cover; men can snag on corners (movement is slot-seeking, not per-man path finding).
- The enemy AI is simple (nearest-point scoring, retreat at one man, no flanking or focus fire).
- No sound for the jeep engine, no music; no settings menu (sensitivity, volume, key binds).
- Frame rate on low-end machines is unmeasured. The biggest costs are shadows (2048 map), ~1 000 sandbag
  instances, grass instances and 10 smoke columns.
