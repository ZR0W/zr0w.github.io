// Squad Command smoke test (headless Chromium via Playwright, which is preinstalled in Claude cloud sessions).
//   node .claude/skills/squad-command/smoke-test.js
// If cdnjs is unreachable (sandboxed sessions), point THREE_JS at a local three.min.js r128 and it is served instead:
//   THREE_JS=/path/to/three.min.js node .claude/skills/squad-command/smoke-test.js      (npm i three@0.128.0 → build/three.min.js)
// SHOTS=dir also saves a command-view and a first-person screenshot there for a quick visual check.
// Drives the game through window.__sc (the test hook at the bottom of docs/js/squad-command.js) with the render loop
// still running but the simulation stepped by hand, so every check is fast and does not depend on frame rate.
// Checks: no page errors; path finding avoids buildings; shift-queued orders run in order; a squad captures a point
// and the income rises; a jeep cannot capture; building and the squad cap; combat kills; cover is reported; the
// jeep shrugs off small arms, repairs only out of combat; join / leave a squad hands over the weapon; driving moves
// the jeep; the set-up HMG sees over a low wall; command mode only from the HQ zone; VP ticket drain and victory;
// a long AI-vs-scripted match runs cleanly.
// Exits non-zero on any failure. It is a dev tool only — nothing in docs/ depends on it.
const path = require('path');
const { chromium } = require('playwright');

const page_ = 'file://' + path.resolve(__dirname, '../../../docs/tools/squad-command.html');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); if (!ok) failed++; };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.THREE_JS) await page.route('**/three.min.js', r => r.fulfill({ path: process.env.THREE_JS, contentType: 'text/javascript' }));
  await page.route('**fonts.googleapis.com**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  await page.goto(page_);
  await page.waitForFunction(() => window.__sc && window.__sc.G, null, { timeout: 20000 });
  check('page loads (three.js + game script)', true);
  await page.evaluate(() => window.__sc.ovlAction()); // dismiss the title screen

  const r = await page.evaluate(() => {
    const S = window.__sc, out = {};
    const run = secs => { for (let i = 0; i < secs * 60; i++) S.step(1 / 60); };
    const fresh = () => { S.newGame(); S.ovlAction(); const G = S.G; for (const q of G.squads) if (q.team === 1) for (const m of q.men) S.kill(m); G.teams[1].mp = -1e9; return G; };
    let G = fresh();

    // path finding: a route through the crossroads buildings never clips an obstacle
    const pth = S.findPath(-20, -9, 20, 9); let ok = true, cur = { x: -20, z: -9 };
    for (const p of pth) { if (!S.clearPath(cur.x, cur.z, p.x, p.z)) ok = false; cur = p; }
    out.path = { ok, n: pth.length };

    // shift queue: three orders run in sequence; a plain order replaces the queue
    const q = G.squads.find(s => s.team === 0);
    S.order(q, 'move', -60, -20); S.order(q, 'amove', -52, -42, null, true); S.order(q, 'move', -40, -30, null, true);
    out.queued = q.queue.length; run(45);
    out.queueDone = { k: q.order.k, left: q.queue.length, d: Math.hypot(q.px + 40, q.pz + 30) };
    S.order(q, 'move', -50, -38, null, true); S.order(q, 'move', -70, 0); out.replaced = q.queue.length;

    // capture: the squad standing on Farm captures it; income goes up
    G = fresh(); const r1 = G.squads.find(s => s.team === 0), inc0 = S.income(0);
    S.order(r1, 'move', -52, -42); run(60);
    out.capture = { own: G.points[0].own, inc0, inc1: S.income(0) };

    // a jeep alone on a point cannot capture it
    G = fresh(); const j = S.spawnSquad(0, 'jeep', -52, 42); run(25); out.jeepCap = G.points[1].prog;

    // building: cost, build time, spawn; squad cap
    G = fresh(); G.teams[0].mp = 5000; const n0 = G.squads.filter(s => s.team === 0).length;
    S.queueBuild(0, 'hmg'); run(S.TYPES.hmg.build + 1); out.built = G.squads.filter(s => s.team === 0).length - n0;
    for (let i = 0; i < 12; i++) S.queueBuild(0, 'rifle');
    out.cap = G.squads.filter(s => s.alive && s.team === 0).length + G.teams[0].queue.length;

    // combat: two rifle squads 25 m apart in the open trade fire until someone dies
    G = fresh(); const a = S.spawnSquad(0, 'rifle', -10, 40), b = S.spawnSquad(1, 'rifle', 15, 40);
    run(30); out.combat = S.aliveMen(a).length + S.aliveMen(b).length;

    // cover classification
    out.cover = { grass: S.cover(-35, -18, 0), wall: S.cover(-28, 9.5, 0), open: S.cover(0, 12, 0) };

    // jeep: small arms barely hurt; repair waits for REPAIR_AFTER seconds without combat
    G = fresh(); const jq = S.spawnSquad(0, 'jeep', -60, 30), jm = jq.men[0];
    const hp0 = jm.hp; S.damage(jm, 100, null); out.jeepSmall = hp0 - jm.hp;
    jm.hp = 100; jm.lastCombat = G.t; run(S.CONST.REPAIR_AFTER - 2); const hpA = jm.hp; run(6); out.jeepRepair = { early: hpA, later: Math.round(jm.hp) };

    // field: join an HMG team, get its gun, set it up, eye height clears a low wall; leave hands it back
    G = fresh(); S.toField(); const P = S.P, h = S.spawnSquad(0, 'hmg', -70, 20); run(1);
    P.ent.x = h.men[0].x - 1; P.ent.z = h.men[0].z; S.joinSquad();
    out.join = { wpn: P.wpn, inSquad: h.player };
    P.setTo = true; P.setting = true; P.setDir = P.yaw; run(2);
    const lowH = Math.max(...S.OBS.filter(o => o.low && !o.hedge).map(o => o.h));
    out.hmgEye = { eye: S.fpsCam.position.y, wall: lowH };
    S.leaveSquad(); out.leave = { wpn: P.wpn, inSquad: h.player, officer: P.ent === P.officer };

    // driving: W for 2 s moves the jeep forward
    const jj = S.spawnSquad(0, 'jeep', -70, -20); run(1);
    P.ent.x = jj.men[0].x + 2; P.ent.z = jj.men[0].z; S.joinSquad(); out.drive0 = P.drive;
    const x0 = jj.men[0].x, z0 = jj.men[0].z; S.keys.KeyW = true; run(2); S.keys.KeyW = false;
    out.drove = Math.hypot(jj.men[0].x - x0, jj.men[0].z - z0); S.leaveSquad();

    // command only from inside the HQ ring
    P.ent.x = 0; P.ent.z = 0; S.toCommand(); out.cmdOutside = S.mode;
    P.ent.x = S.HQ[0].x + 2; P.ent.z = 0; S.toCommand(); out.cmdInside = S.mode;
    // tickets: holding one more VP than the enemy (2 vs 1) drains 0.5 tickets per second; at 0 the game ends
    G = fresh(); G.points.forEach(p => { if (p.vp) { p.own = 0; p.prog = 100; } }); G.points[4].own = 1; G.points[4].prog = -100;
    for (const q of G.squads) q.order = { k: 'retreat', x: 0, z: 0 }; // nobody recaptures
    const t0 = G.teams[1].tickets; run(10); out.bleed = Math.round(t0 - G.teams[1].tickets);
    G.teams[1].tickets = 0.2; run(1); out.endWin = G.over;
    return out;
  });
  check('path finding avoids buildings', r.path.ok && r.path.n > 1, JSON.stringify(r.path));
  check('shift-queued orders run in sequence', r.queued === 2 && r.queueDone.left === 0 && r.queueDone.k === 'idle' && r.queueDone.d < 3, JSON.stringify(r.queueDone));
  check('a plain order clears the queue', r.replaced === 0);
  check('a squad captures a point and income rises', r.capture.own === 0 && r.capture.inc1 > r.capture.inc0, JSON.stringify(r.capture));
  check('a jeep cannot capture', r.jeepCap === 0, `prog ${r.jeepCap}`);
  check('a queued squad is built and spawns', r.built === 1, `built ${r.built}`);
  check('the squad cap holds', r.cap <= 8, `squads+queue ${r.cap}`);
  check('infantry combat causes casualties', r.combat < 10, `alive ${r.combat}/10`);
  check('cover: grass, low wall, open ground', r.cover.grass === 'grass' && r.cover.wall === 'wall' && r.cover.open === null, JSON.stringify(r.cover));
  check('jeep takes reduced small-arms damage', r.jeepSmall > 30 && r.jeepSmall < 40, `100 dmg → ${r.jeepSmall}`);
  check('jeep repairs only after time out of combat', r.jeepRepair.early === 100 && r.jeepRepair.later > 110, JSON.stringify(r.jeepRepair));
  check('joining an HMG team hands over the HMG', r.join.wpn === 'hmg' && r.join.inSquad, JSON.stringify(r.join));
  check('set-up HMG eye height clears low walls', r.hmgEye.eye > r.hmgEye.wall + 0.2, JSON.stringify(r.hmgEye));
  check('leaving a squad returns the officer', r.leave.wpn === 'pistol' && !r.leave.inSquad && r.leave.officer, JSON.stringify(r.leave));
  check('driving the jeep moves it', r.drive0 && r.drove > 8, `moved ${r.drove && r.drove.toFixed(1)} m`);
  check('command mode only from the HQ zone', r.cmdOutside === 'fps' && r.cmdInside === 'rts', `${r.cmdOutside} / ${r.cmdInside}`);
  check('VP advantage drains enemy tickets', r.bleed >= 4 && r.bleed <= 6, `−${r.bleed} in 10 s`);
  check('enemy at 0 tickets = victory', r.endWin === 'win', String(r.endWin));

  // a long match: scripted player keeps sending squads at points; must run cleanly and move the tickets
  // (whether it ends within 20 min depends on random fights, so ending is reported, not required)
  const m = await page.evaluate(() => {
    const S = window.__sc; S.newGame(); S.ovlAction(); const G = S.G, P = [[-52, -42], [-52, 42], [0, 0], [0, -50], [0, 50]];
    for (let i = 0; i < 60 * 60 * 20 && !G.over; i++) {
      S.step(1 / 60);
      if (i % 300 === 0) { S.queueBuild(0, ['rifle', 'rifle', 'hmg', 'mortar', 'jeep'][(i / 300) % 5]);
        G.squads.filter(q => q.team === 0 && q.order.k === 'idle').forEach(q => { const p = P[Math.floor(Math.random() * P.length)]; S.order(q, 'amove', p[0], p[1]); }); }
    }
    return { over: G.over, min: Math.round(G.t / 6) / 10, tickets: G.teams.map(t => Math.round(t.tickets)) };
  });
  check('a 20-minute AI match runs and tickets move', !!m.over || Math.min(...m.tickets) < 300, JSON.stringify(m));

  if (process.env.SHOTS) {
    const fs = require('fs'); fs.mkdirSync(process.env.SHOTS, { recursive: true });
    await page.evaluate(() => { const S = window.__sc; S.newGame(); S.ovlAction(); for (let i = 0; i < 600; i++) S.step(1 / 60); });
    await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, 'command.png') });
    await page.evaluate(() => { const S = window.__sc; S.toField(); S.P.ent.x = -40; S.P.ent.z = 6; S.P.yaw = Math.PI / 2; S.P.pitch = 0; S.step(1 / 60); });
    await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, 'field.png') });
    console.log('screenshots in', process.env.SHOTS);
  }
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
