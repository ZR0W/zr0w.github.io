// Mech Crew smoke test (headless Chromium via Playwright, which is preinstalled in Claude cloud sessions).
//   node .claude/skills/mech-crew/smoke-test.js
// If cdnjs is unreachable (sandboxed sessions), point THREE_JS at a local three.min.js r128 and it is served instead:
//   THREE_JS=/path/to/three.min.js node .claude/skills/mech-crew/smoke-test.js
// Checks: no page errors; all three maps deploy; normal driving never tips; hard braking from top speed with the arm
// raised topples while arms-down only nods; a fallen tank stays down alone but the crew (torso to the ground +
// cannon + punch) rights it; the cannon's kick rocks the hull; a torso swing twists a parked hull the other way;
// the race track is well formed and an autopilot completes a lap; the tuning sliders change the physics.
// Exits non-zero on any failure. It is a dev tool only — nothing in docs/ depends on it.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const page_ = 'file://' + path.resolve(__dirname, '../../../docs/tools/mech-crew.html');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); if (!ok) failed++; };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.THREE_JS) await page.route('**/three.min.js', r => r.fulfill({ path: process.env.THREE_JS, contentType: 'text/javascript' }));
  await page.route('**fonts.googleapis.com**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  // The game script is one IIFE; expose its internals for testing only.
  await page.route('**/mech-crew.js', async route => {
    let body = fs.readFileSync(path.resolve(__dirname, '../../../docs/js/mech-crew.js'), 'utf8');
    body = body.replace(/\}\)\(\);\s*$/, 'window.__MC={step,startGame,hints,arms,game,input,keys,P,TRACK,TUNE_DEF,applyTune,pickMode,updateEnemies,updateShots,' +
      'get R(){return R},get TUNE(){return TUNE},set TUNE(v){TUNE=v},get pillars(){return pillars},set joy(v){joy=v}};\n})();\n');
    await route.fulfill({ status: 200, contentType: 'application/javascript', body });
  });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
  await page.goto(page_);
  await page.waitForFunction(() => window.__MC && window.__MC.R, null, { timeout: 20000 });
  check('page loads (three.js + game script)', true);

  // every map deploys from the menu and renders a few frames
  for (const [key, sel] of [['Digit1', 'arena'], ['Digit2', 'sandbox'], ['Digit3', 'race']]) {
    await page.keyboard.press(key); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    const st = await page.evaluate(() => ({ mode: window.__MC.game.mode, sel: window.__MC.game.sel }));
    check(`${sel} map deploys`, st.mode === 'play' && st.sel === sel, JSON.stringify(st));
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  }

  const phys = await page.evaluate(() => {
    const S = window.__MC, out = {};
    const start = (sel, tune) => { S.TUNE = Object.assign({}, S.TUNE_DEF, tune || {}); S.applyTune(); S.game.robot = 'tank'; S.game.sel = sel || 'sandbox';
      S.startGame(); for (const k in S.keys) S.keys[k] = false; S.joy = { x: 0, y: 0 }; S.input.raiseT = 0; S.input.psiT = 0; S.game.toSpawn = 0; S.game.breakT = 1e9; return S.R; };
    const away = () => { for (const p of S.pillars) { p.x = -100; p.y = -100 } };
    const keep = R => { if (R.x < 8 || R.x > 40 || R.y < 8 || R.y > 32) { R.x = 24; R.y = 20 } };
    const run = (secs, fn, R) => { for (let i = 0; i < secs * 120; i++) { fn && fn(i / 120); S.step(1 / 120); keep(R) } };
    // normal driving
    let R = start(); away(); run(8, t => { S.keys.KeyW = true; S.keys.KeyD = t > 2 }, R); out.normal = S.game.topples;
    // braking from top speed (full reverse), arm raised vs arms down
    for (const [k, raise] of [['brakeRaised', 1], ['brakeDown', 0]]) {
      R = start(); away(); S.input.raiseT = raise; R.e = raise; run(9, () => { S.keys.KeyW = true }, R); out[k + 'V'] = Math.hypot(R.vx, R.vy);
      S.keys.KeyW = false; S.keys.KeyS = true; let mp = 0; run(4, () => { mp = Math.max(mp, R.pitch) }, R); out[k] = { fallen: R.fallen, maxPitch: mp } }
    // fallen on its side: alone it stays down; the crew rights it
    const knock = () => { const R = start(); away(); R.roll = 0.7; R.rollV = 0.5; run(2, null, R); return R };
    R = knock(); out.fellOver = R.fallen; run(10, null, R); out.aloneStillDown = R.fallen;
    R = knock(); let tUp = null;
    for (let i = 0; i < 15 * 120 && R.fallen; i++) { const hn = S.hints(); if (hn) { S.input.psiT = hn.relUp; S.input.raiseT = 1;
      if ((hn.arms.includes('PUNCH') || hn.arms.includes('CANNON')) && i % 70 === 0) S.input.punchQ = [true, true] } S.step(1 / 120); keep(R); tUp = i / 120 }
    out.crewRights = !R.fallen; out.crewTime = tUp;
    // cannon fired sideways rocks the hull
    R = start(); away(); S.input.psiT = Math.PI / 2; run(2.5, null, R); S.input.punchQ = [true, false]; let mr = 0; run(3, () => { mr = Math.max(mr, Math.abs(R.roll)) }, R);
    out.cannonRock = mr * 57.3;
    // torso swing twists a parked hull the other way
    R = start(); away(); const th0 = R.th; run(1.5, () => { S.input.psiT = 2.8 }, R); out.twist = (R.th - th0) * 57.3;
    // race track: separate sections stay apart, and an autopilot laps it
    const T = S.TRACK; let minD = 1e9;
    for (let i = 0; i < T.N; i += 3) for (let j = i + 45; j < T.N; j += 3) { if (T.N - (j - i) < 45) continue; minD = Math.min(minD, Math.hypot(T.P[i].x - T.P[j].x, T.P[i].y - T.P[j].y)) }
    out.trackGap = minD;
    R = start('race'); const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a };
    for (let i = 0; i < 160 * 120 && S.game.lap < 1; i++) { const ti = R.ti || 0, q = T.P[(ti + 12) % T.N], q2 = T.P[(ti + 25) % T.N];
      const curve = Math.abs(wrapA(Math.atan2(q2.ty, q2.tx) - Math.atan2(T.P[ti].ty, T.P[ti].tx)));
      S.joy = { x: Math.max(-1, Math.min(1, wrapA(Math.atan2(q.y - R.y, q.x - R.x) - R.th) * 2.2)), y: curve > 0.9 ? -0.35 : curve > 0.5 ? -0.6 : -1 }; S.step(1 / 120) }
    out.lap = S.game.lap; out.lapTime = S.game.last; out.raceTopples = S.game.topples;
    S.TUNE = Object.assign({}, S.TUNE_DEF); S.applyTune(); S.game.mode = 'title';
    return out;
  });
  check('normal driving (full speed + hard turn, arms down) never tips', phys.normal === 0);
  check('reaches top speed (~36 km/h)', phys.brakeRaisedV > 9.4, (phys.brakeRaisedV * 3.6).toFixed(0) + ' km/h');
  check('hard braking from top speed with the arm raised topples', phys.brakeRaised.fallen, JSON.stringify(phys.brakeRaised));
  check('hard braking with arms down only nods', !phys.brakeDown.fallen && phys.brakeDown.maxPitch > 0.02, JSON.stringify(phys.brakeDown));
  check('a fallen tank stays down on its own', phys.fellOver && phys.aloneStillDown);
  check('the crew rights it (torso to ground + cannon + punch)', phys.crewRights, phys.crewTime != null ? phys.crewTime.toFixed(1) + ' s' : '');
  check('cannon fired sideways rocks the hull > 5°', phys.cannonRock > 5, phys.cannonRock.toFixed(1) + '°');
  check('torso swing twists a parked hull the other way', phys.twist < -1, phys.twist.toFixed(1) + '°');
  check('race track sections never come closer than 24 m', phys.trackGap > 24, phys.trackGap.toFixed(1) + ' m');
  check('autopilot completes a race lap without toppling', phys.lap >= 1 && phys.raceTopples === 0, `lap ${phys.lapTime.toFixed(1)} s, topples ${phys.raceTopples}`);

  // tuning panel: slider → physics, Defaults → back
  await page.keyboard.press('Digit3'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  await page.keyboard.press('KeyT'); await page.waitForTimeout(300);
  check('tuning panel opens on the race map', await page.isVisible('#tune'));
  await page.evaluate(() => { const i = document.getElementById('t_mTorso'); i.value = 20; i.dispatchEvent(new Event('input')); });
  const m1 = await page.evaluate(() => window.__MC.P.M);
  await page.click('#tReset'); const m2 = await page.evaluate(() => window.__MC.P.M);
  check('mass slider changes total mass, Defaults restores it', m1 === 39000 && m2 === 30000, `${m1} → ${m2}`);
  check('tuning readout shows limits', (await page.textContent('#tInfo')).includes('Nose-over limit'));
  check('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
