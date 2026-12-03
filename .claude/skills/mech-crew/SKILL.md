---
name: mech-crew
description: Map of the Mech Crew browser game (docs/tools/mech-crew.html, the three-player co-op giant robot in 3D). Use for ANY request about it, however loosely worded — "the robot game", "the mech / tank game", "the co-op game", treads, torso, arms, cannon, punch, tipping / toppling / righting, the balance or mass diagram, centre of mass, wobble / sway / suspension, braking, top speed, the tuning sliders, torso twist, the arena / sandbox / race maps, the racetrack, laps, speed bumps, blocks, enemies, cameras, the walker / legged robot, or bugs in any of these.
---

# Mech Crew — agent guide

A browser-only, one-screen co-op game: up to three players share one giant robot. The 3D arena fills the top of
the screen; the bottom is split into three seat panels — **P1 Treads** (joystick), **P2 Torso** (hull-relative dial)
and **P3 Arms** (raise/aim pad, CANNON, PUNCH, ARM GUN). Multi-touch on one device or keyboard on desktop. The
physics is a lightweight but physically motivated rigid-body model, tuned so careless play tips the robot and the
crew has to cooperate to keep it upright and to right it. Vanilla JS in one IIFE, no build; three.js r128 (global
build) from cdnjs and the Chakra Petch Google Font are the only dependencies. Deployed with the rest of the site
from `docs/` on `deploy-main` (see the root `CLAUDE.md`). The game is the user's own design; keep new content original.

## Files

| File | What it is |
|---|---|
| `docs/tools/mech-crew.html` | Page: CSS, the two canvases (`#gl` WebGL arena, `#ui` full-screen 2D HUD + seat panels + input), the tuning panel markup (`#tune`), the ← Back link (hidden while playing). Simple.css is deliberately omitted. |
| `docs/js/mech-crew.js` | Everything else, one IIFE: physics, maps, enemies, 3D scene, HUD, panels, input, tuning panel. |
| `docs/index.html` | Webtools list entry. |
| `.claude/skills/mech-crew/smoke-test.js` | Headless regression check (see Testing). |

## Screen and input

- All input goes through the `#ui` canvas with pointer events; `hit(x,y)` maps a point to a control (`drive`,
  `torso`, `pad`, `pl`/`pr`/`fire` buttons, `cam`, `menu`, `tune`, menu pills `ovl_*`) and `ptr` remembers which
  control each pointer owns, so three people can play on one touch screen at once.
- Keyboard: WASD treads · ←/→ torso · I/K raise, J/L aim · U cannon · O punch · P arm gun · C camera · T tuning ·
  Esc menu · on the menu 1/2/3 pick the map, Enter deploys.
- Cameras (`CAMS`): Chase, Gunner (over the torso), Arena (3/4 overview), Top.
- Layout is recomputed in `layout()` on resize; panels take the bottom third, the HUD bar the top 40 px.

## Vocabulary → code

| User might say | Means | Where |
|---|---|---|
| robot, mech, tank | `R`, built by `newRobot(type)`; `type` `'tank'` (the only one on the menu) or `'biped'` | `newRobot` |
| driver, treads, tracks | skid-steer with per-track force, power limit, grip and load transfer | `stepTank`, `trackF` |
| torso, turret, twist | torque-limited slew motor holding an angle **relative to the hull** (`input.psiT`); its reaction torque turns the hull | `step` (torso block), `r.twist`, TWIST bar in `drawPanels` |
| arm, punch, arm gun | right arm: raise `r.e`, aim `r.aim`, punch extension `pe`, small gun (`input.fire`) | `arms()` index 1, weapons block in `step` |
| cannon, kickback, recoil | left shoulder cannon (`arms()` index 0, `cannon:true`); a shot calls `recoil()` | `input.cannonQ`, `recoil` |
| centre of mass, weights | computed from part masses and heights | `comHeight`, `r.cOff`, `P.mCh/mTorso/mCan/mArm`, `P.zCh/zTorso/zCan` |
| wobble, sway, suspension | soft, lightly damped spring between treads and upper body; shifts the CoM; kicked by hull pitch/roll acceleration (bumps) | `r.swR/swP`, `P.bumpKick` |
| tipping, lifting a track | per axis (roll, pitch) rigid body pivoting on its support edge | `tiltC`, `r.roll/pitch`, `r.critR/critP` |
| fallen, toppled, righting | ground-contact limit from body points; no auto get-up | `contactPts`, `phiLimit`, `r.fallen`, `hints()` |
| balance / mass diagram | rear + side cut-away with part discs, CoM, load line, base | `drawMassPanel`, `drawMassView` |
| tuning sliders | `TUNE` (saved in localStorage) → `applyTune()` writes `P` | `SLIDERS`, `buildTune`, `tuneInfo` |
| maps, modes | `game.sel`: `arena` (enemy waves), `sandbox` (dummies), `race` | `setMap`, `pickMode`, `buildMap` |
| racetrack, laps, bumps, blocks | `TRACK` (closed spline resampled every metre), `groundH`, `blocks` | `buildTrack` IIFE, `updateRace`, `buildRaceMap` |
| walker, legged robot | inverted-pendulum biped (on hold, not on the menu) | `stepBiped`, `BP`, `renderBiped` |

## Physics model (tank)

All SI units; fixed step `DT = 1/120` in `frame()`.

- **Tracks (`stepTank`)**: each track's force tracks its target speed (`P.Kt`), capped by motor force, by power
  (`P.Pmax / speed` while driving) and by grip `muLong × N`; braking is capped by `P.Fbrake`. Normal loads shift
  sideways with the inertial load (`NL`/`NR`); a lifted track has no load. Sideways friction and track scrub
  resist sliding and yaw. When a track is well off the ground (or fallen) the hull can't drive or yaw.
- **Torso (`step`)**: time-optimal slew toward `input.psiT` relative to the hull, torque `≤ P.tauT`; `-tm - tb`
  (motor + bearing friction) is applied to the hull's yaw. Torso inertia includes the cannon and arm masses.
- **Inertial load**: `r.aL` = −(hull acceleration) − Σ (part mass share × part acceleration relative to the hull,
  by finite differences of `arms()` positions). Slopes add `-G × slope` (`r.slF`, `r.slS`); terrain pitch/roll
  acceleration adds `P.baseLoad`. `r.cOff` is the parts' horizontal CoM offset; sway adds `2.8 × r.swP/swR`.
- **Tipping (`tiltC`)**: at rest, lift-off starts when `a·h > G·(half − c)`; once lifted, the body rotates about
  the edge with inertia `(d² + h²) × P.tiltI`. `phiLimit` stops it where a body point (track corners, hull, torso
  hex, shoulders, fist, cannon) meets the ground; a limb driven into the ground pushes it back (`push`), at most
  what a punch's momentum allows (`st.k` × lever). Past `0.62` rad roll / `0.7` pitch the robot is `fallen` until
  both angles return to 0. The torso stalls instead of sweeping an arm through the ground (`jam`).
- **Recoil (`recoil`)**: an impulse at height `z` shoves the robot and queues roll/pitch kicks (`r.kickR/kickP`).
  Cannon 54 000 N·s at `P.zCan`; arm gun 32 000 N·s.
- **Terrain (race only)**: `groundH(x,y)` = undulation + gaussian hills + speed bumps; each side of the hull rests
  on its highest sample, giving `r.gz`, slopes and the hull's terrain attitude (`r.tpC/trC`). Off the asphalt,
  sand drag applies. `groundH(x,y,1)` omits bumps (used to build meshes so bumps don't poke through the road).

## Tuning

Defaults live in `TUNE_DEF` (hull+treads 11 t, torso 11 t, cannon 4 t, arm 4 t, 36 km/h, 300 kW, brakes
6.3 m/s², torso motor 230 kN·m) and in `P` (geometry, grip, heights — `zTorso 4.6` makes it top-heavy on
purpose). The defaults were calibrated so that: full speed + hard turn with arms down never tips; full reverse from
top speed topples with the arm raised but only nods with arms down; a cannon shot sideways rocks the hull ~15°;
the crew can right a fallen tank in ~5 s but no single seat can. Re-run the smoke test after changing any of them.
Saved slider values: `localStorage` key `mechcrew3d_tune` (also `mechcrew3d_mode`, `mechcrew3d_best`,
`mechcrew3d_lap`). If you change the shape of `TUNE`, rename the key so old saves are ignored.

## Recipes

- **New tuning slider:** default in `TUNE_DEF`, a row in `SLIDERS`, apply it to `P` in `applyTune`, and mention its
  effect in `tuneInfo` if it changes a limit.
- **New body part / mass:** add mass + height to `P`, include it in `comHeight`, `It` (torso inertia) if it rides the
  torso, the finite-difference load and `r.cOff` in `stepTank`, `contactPts` if it can touch the ground, the disc
  list in `drawMassView`, and a mesh in `buildRobot`.
- **New weapon:** input flag + button/key, a block in the weapons section of `step` calling `recoil()`, shot type in
  `addShot`/`updateShots`.
- **New map:** a branch in `setMap` (world size, pillars, blocks), a builder like `buildRaceMap` called from
  `buildMap`, a menu pill in `drawOverlay`, and any per-map rules in `updateEnemies`/`updateRace`.

## Testing

```sh
node .claude/skills/mech-crew/smoke-test.js
# sandboxed session without access to cdnjs:
THREE_JS=/path/to/three.min.js node .claude/skills/mech-crew/smoke-test.js   # three@0.128.0 build/three.min.js
```

Runs the page in headless Chromium (Playwright, preinstalled in Claude cloud sessions) with software WebGL. It
exposes the IIFE's internals by rewriting the script on load, so keep the file ending in `})();`. Checks: no page
errors; every map deploys; the tipping, braking, righting, cannon and torso-twist behaviours above; the race track
is well formed and an autopilot laps it; the tuning panel changes the physics. Run it after any physics change.

The script also honours `window.__headless` (set before it loads): it then skips three.js and rendering entirely,
which allows quick physics-only experiments in Node with stubbed `document`/`window`.

## Known gaps

- The walker is on hold: still in the code (`type:'biped'`) but not reachable from the menu, and its righting /
  cannon / tuning integration is unfinished.
- Recoil kicks and the punch lever are tuned, not derived; arm/cannon contact with the ground is approximated by
  spheres in the roll and pitch planes separately.
- Frame rate on low-end phones on the race map is unmeasured; the terrain mesh (200 × 150) is the first thing to cut.
