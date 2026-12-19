# Squad Command — design and handoff notes

For the next session that adds features. `SKILL.md` (same folder) is the code map; this file is the *why*: what the
game is meant to become, which decisions were made on purpose (don't undo them by accident), what is unfinished and
what to build next. Everything here reflects the code on `deploy-main` after the handoff PR.

## 1. Vision

A **co-op RTS / first-person shooter**. Company of Heroes 3 is the baseline for the RTS half: squad-based units,
manpower economy, sectors, victory points, cover and suppression.

- **Final form (multiplayer):** one player is the **Commander** in a top-down RTS view with full information
  (minimap, every friendly unit, fog-of-war-limited enemy view). Two or more players are **Officers on the ground**
  in first person. Each officer can join one of the commander's squads and fight as a member of it with that squad's
  weapon. The tension is the information gap: the commander sees the battle, the grunts live in it.
- **Prototype (now):** single player, browser only. The one player toggles between the two roles. To switch from
  the field back to command they must **physically walk back to the HQ zone** (a deliberate cost; see §3).
- **Style brief from the user:** minimal JS, simple graphics, simple physics. Low-poly, readable, fast. Graphics
  were later pushed toward a war-torn CoH3 battlefield reference: dust, haze, smoke columns, fire, sandbags, tank
  traps, wire, craters. Keep that mood when adding content, but keep it cheap.

## 2. The game today

### Core loop
1. **Command view:** manpower ticks up. Spend it on squads (Riflemen, HMG team, Mortar team, Jeep) at HQ; they take
   time to build, then appear at HQ.
2. Select squads and order them: move, attack-move, attack a squad, stop, retreat, reinforce. Shift queues orders.
3. Squads capture **sectors** (7 points; the map is split into Voronoi territories, tinted in the command view).
   Each sector held raises income. Three of the points are **★ victory points**. Holding more VPs than the enemy
   drains its 300 tickets; 0 tickets = defeat.
4. **Tab** drops you into the field as an unarmed-ish officer (pistol) at HQ. Walk to a squad and press E to join:
   you take its weapon (rifle or SMG, the HMG, the mortar) or drive the Jeep while its gunner shoots. The rest of
   the squad follows you. E again leaves the squad, which returns to the commander's control.
5. While you're in the field, the war continues: squads keep their last orders, production finishes, but nobody
   can give new orders. Walk back into the HQ ring and press Tab to command again.

### Opponent
An AI commander on the same economy rules, with a 20 % income bonus so it pushes back. It keeps ≤ 2 builds queued
(riflemen first, then a mix with one jeep), sends squads with attack-move to the best-scored point (distance, not
already held, VPs favoured, spread across points), retreats squads down to one man, reinforces at HQ when rich, and
waits at HQ to heal. It has no tactics beyond that.

### Field HUD (deliberately minimal)
Health and role, weapon and ammo, context prompts (join / leave / take command), cover and suppression tags, hit
marker and damage vignette. **No minimap, no radar, no unit markers.** Holding M shows a paper map of the terrain
and your own position and facing only.

## 3. Decisions made on purpose (keep unless the user says otherwise)

| Decision | Why |
|---|---|
| Returning to command requires walking into the HQ ring | The user's rule: it gives the role switch a cost and mirrors the future split between players. |
| No minimap / unit positions in the field | Information asymmetry is the core of the co-op idea; only the commander has global information. |
| The paper map shows your own position (arrow) | Judgement call, not specified by the user. Easy to remove in `drawPaperMap` if they want it purer. |
| Enemies in the command view are fog-of-war limited (38 m sight, no line-of-sight test) | CoH-like. The user said the commander has "global information"; this was read as all *friendly* info. Flagged to the user once; still open (§6). |
| Right-click = move; on an enemy = attack that squad | CoH convention; squads still fire on the move. Attack-move is `A`. |
| Shift queues any order; Shift with `A`/`M` armed keeps it armed for a click chain | Standard RTS waypoint behaviour, requested by the user. |
| Squads have no leader soldier; men follow an invisible centre in formation | Simplest stable model. The user asked for an explanation of this; per-man cover-seeking is the obvious next step (§5). |
| Terrain "defence" = cover: tall grass and low walls (× 0.6 chance to be hit), tank traps likewise | The user asked for a simple region bonus (grassland better than plains) instead of CoH's full cover system. |
| Tall buildings block sight; low walls and hedgehogs don't | So cover positions stay useful for shooting. |
| Low walls 1.15 m; set-up HMG eye 1.45 m | The user found the set-up HMG couldn't see over barriers. Keep eye > wall + 0.2 (the smoke test checks it). |
| Jeep: fast, fires on the move, ×0.35 small-arms damage, can't capture, repairs after 8 s out of combat, gives cover to infantry within 4 m | The user's spec: "goes in, provides cover, heals out of combat". Not capturing is the CoH vehicle rule. |
| Officer joining a Jeep drives it; the AI gunner keeps firing | The user's spec: "the officer drives the car and can get places quickly". |
| FOV 85° | The user asked for a slightly wider first-person view (it was 75°). |
| Muted uniforms, bright UI team colours | Matches the reference look while keeping the two sides readable in the HUD and minimap. |
| One self-contained IIFE, no build, CDN three.js r128 | Repo convention (root `CLAUDE.md`) and the user's "minimal JS". |
| Props (wire, crates, barrels, watchtowers) have no collision | Cheap scenery; they're low or on the map edge. If one ends up in a fighting lane, give it collision via `OBS` or move it. |

## 4. Multiplayer roadmap (the eventual goal)

Nothing here is built yet. Suggested order:

1. **Separate simulation from presentation.** The sim functions (`updateSquad`, `updateSoldierAI`, `updatePoints`,
   `updateEconomy`, `aiBrain`, `explode`, …) already run in a fixed-step `step(dt)`, but they reach into rendering
   (`tracer`, `flash`, `dust`, `snd`, `toast`, mesh fields on soldiers). Route those through an **event list** that
   the renderer consumes, so a host can run the sim and clients only draw.
2. **Seeded RNG.** Replace `Math.random` in the sim with a seeded generator (`srnd` already exists for scenery) so
   runs are reproducible. That helps testing now and enables lockstep later.
3. **Roles.** Split `P` into per-player objects: one commander, N officers. Today `mode` is global and `P.ent` is
   singular. The command HUD becomes the commander's client; each officer gets the field HUD. Commander orders to a
   squad an officer is in are refused, as they are now.
4. **Networking model.** Recommended: **host-authoritative** (the commander's browser, or a small server, runs
   `step`; officers send inputs — move vector, look angles, fire, E/R/Q — and receive snapshots of nearby soldiers
   plus events). Lockstep is possible after step 2 but fragile with first-person aiming.
   - Hosting constraint: GitHub Pages is static. Peer-to-peer WebRTC needs a signalling channel. Options: a hosted
     PeerJS-style broker, a tiny Cloudflare Worker / Durable Object relay, or a manual copy-paste offer/answer for
     LAN play. Keep it CDN-only on the page side to respect the repo's no-build rule.
   - Snapshot rate ~15–20 Hz with client interpolation; first-person shots use client-side hit claims validated by
     the host (simple range and line-of-sight check), or host-side lag compensation if cheating matters.
5. **Information rules per role.** Officers' clients should only receive what their character could plausibly see
   (or at least not render the rest), to keep the no-radar design honest.
6. **Co-op features that only make sense with people:** the commander pinging a spot that officers see in-world
   (flare or smoke), officers requesting mortar fire, a radio / voice-chat hint, the commander building squads near
   an officer's position.

## 5. Feature backlog (rough priority)

Gameplay depth
1. **Cover-seeking formations:** when a squad stops near grass, walls or hedgehogs, pick slots inside cover
   (sample around the destination, prefer `cover()` hits). The single biggest CoH-feel upgrade.
2. **Better enemy AI:** focus fire, flanking, holding VPs with HMGs, using mortars on HMGs, pulling back suppressed
   squads.
3. **More units:** an AT gun or light tank (gives the jeep a counter), engineers (build sandbags or wire, repair),
   a sniper. Each needs counters; keep the rock-paper-scissors readable.
4. **Abilities:** grenades for riflemen, smoke from mortars (blocks sight — needs a dynamic `los` term), jeep
   flank-speed sprint.
5. **Garrisoning buildings:** squads inside houses with firing slots; building damage and destruction would then
   need dynamic obstacles (the path grid and `OBS` are static today).
6. **Veterancy:** squads earn small accuracy or health bonuses from kills.
7. **Victory conditions / modes:** annihilation, timed control, multiple maps (needs the map data wrapped in an
   object and the static builders — path grid, ground canvas, sectors, decor — turned into functions).

Field experience
8. Officer-only abilities (the original spec: the officer has none and the weakest gun — keep that unless asked),
   sprint stamina, crouch / prone (would interact with cover and HMG height).
9. Jeep engine sound, hit-direction indicator, kill feed, compass bar (no positions, just bearing).

Polish and tech
10. Settings: mouse sensitivity, invert Y, volume, graphics quality (shadows off, fewer instances) — also the fix
    for low-end machines.
11. Performance pass: measure frame rate on a real GPU (the agent could only test with software WebGL), merge
    static meshes, cap smoke sprites.
12. Mobile: not considered so far; it would need touch controls in both modes.

## 6. Open questions for the user

- Should the commander see **all** enemies (true global information) or keep fog of war? (Code: `computeVis`,
  `syncMeshes`, `drawMini`.)
- Keep the "you are here" arrow on the paper map?
- How many squads should the cap allow? The reference image's big-battle feel needs many more soldiers on screen
  (`POP`, squad sizes) — costs performance.
- What happens to a squad when its officer-player dies in it in multiplayer (does the squad survive and return to
  the commander)? Today the player respawns at HQ as an officer and the squad continues.

## 7. Known issues and limits

- Movement is slot-seeking with push-out: men can snag on corners, and squads bunch when paths cross.
- `los` is 2D and ignores height (except that low walls never block). Hitscan for the player is proper 3D
  (`rayBox` against obstacle heights, `rayMan` cylinders).
- The AI ignores the player's officer as a strategic factor, and enemies don't react to sound.
- Pointer lock: in sandboxed frames (the claude.ai artifact) it can be refused; the game then uses unlocked
  mouse-look (cursor can hit the screen edge). Chrome can emit a huge mouse-movement spike when lock engages; the
  game drops implausible spikes (> 250 px locked, > 120 px unlocked).
- Not tested by a human with mouse and keyboard at real frame rate during development — only headless screenshots
  and scripted simulation. Expect feel and balance tuning to be needed: AI income bonus, ticket bleed, unit costs,
  HMG suppression.

## 8. How it was built and tested (for the next agent)

- Cloud sessions here usually can't reach cdnjs, Google Fonts or `zr0w.github.io`. Install three.js r128 from npm
  and pass `THREE_JS=…` to the smoke test (see `SKILL.md`). The page itself still loads three.js from cdnjs.
- Visual checks: run the smoke test with `SHOTS=dir`, or write a small Playwright script that calls `__sc` to set up
  a scene, then `page.screenshot`. Software WebGL renders slowly but correctly, shadows and tone mapping included.
- For real playtesting, run Claude Code locally (real GPU, real browser) or use a browser tool with the live page.
  Iterate one feature per change, run the smoke test after each, and add a check for each new rule.
- History: PR #14 (the game, shift-queue, Jeep, first graphics pass), PR #15 (CoH3-reference graphics), and the
  handoff PR (this documentation, the smoke test and a wider `window.__sc` hook).
