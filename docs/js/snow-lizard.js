/*
 * Home page snow toy: snow settles on top of the Happy Code Lizard's frame.
 * Drag through the snow to roll a ball, drop balls on each other to stack them;
 * three balls make a snowman.
 *
 * Everything that can move is a "pile": { x, y, vy, balls: [{ r, rot }], hop }.
 * y is the bottom of the pile (canvas px, down is positive). A single snowball is
 * a pile of one, and a finished snowman is a pile of BALLS_PER_SNOWMAN.
 */
(() => {
    const canvas = document.getElementById('snow');
    const ctx = canvas.getContext('2d');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const darkMode = matchMedia('(prefers-color-scheme: dark)');

    const BALLS_PER_SNOWMAN = 3;
    const COL = 4;               // width of one snow column, px
    const START_SNOW = 13;
    const MAX_SNOW = 18;
    const MIN_R = 7;
    const MAX_R = 28;
    const GROWTH = 0.6;          // how much rolled-up snow adds to r squared
    const GRAVITY = 1500;
    const OVERLAP = 0.82;        // stacked balls sink into each other a little
    const EDGE = 8;              // keeps snow off the frame's rounded corners
    const INK = '#1b1726';

    let W = 0, H = 0, groundY = 0;
    let snow = [];
    let flakes = [];
    let piles = [];
    let held = null;             // { pile, dx, dy, startX, startY, moved, pointerId }

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const isSnowman = (p) => p.balls.length === BALLS_PER_SNOWMAN;
    const baseR = (p) => p.balls[0].r;

    // ---------- layout ----------

    function resize() {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width) return;
        const dpr = window.devicePixelRatio || 1;
        const oldW = W;
        W = rect.width;
        H = rect.height;
        groundY = H - 2;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (W === oldW) return;

        const n = Math.ceil(W / COL) + 1;
        const old = snow;
        snow = Array.from({ length: n }, (_, i) => old.length
            ? old[Math.floor(i / n * old.length)]
            : START_SNOW + 2 * Math.sin(i * 0.13) + 1.5 * Math.sin(i * 0.31));
        for (const p of piles) p.x = clamp(p.x * W / oldW, baseR(p), W - baseR(p));
        flakes = Array.from({ length: Math.round(W / 12) }, () => newFlake(Math.random() * H));
    }

    function newFlake(y) {
        return {
            x: Math.random() * W, y,
            r: 1 + Math.random() * 2,
            speed: 22 + Math.random() * 30,
            phase: Math.random() * 7,
        };
    }

    // ---------- snow ----------

    // Snow thins out towards both ends so it looks heaped on the frame.
    function snowDepth(i) {
        const x = i * COL;
        const fromEdge = Math.min(x, W - x) - EDGE;
        return fromEdge <= 0 ? 0 : snow[i] * Math.min(1, Math.sqrt(fromEdge / 24));
    }

    function surfaceY(x) {
        return groundY - snowDepth(clamp(Math.round(x / COL), 0, snow.length - 1));
    }

    function addSnow(x, amount) {
        const mid = Math.round(x / COL);
        for (let i = mid - 2; i <= mid + 2; i++) {
            if (i >= 0 && i < snow.length) snow[i] = Math.min(MAX_SNOW, snow[i] + amount);
        }
    }

    function rollUpSnow(ball, x0, x1) {
        const reach = ball.r * 0.6;
        const from = Math.max(0, Math.floor((Math.min(x0, x1) - reach) / COL));
        const to = Math.min(snow.length - 1, Math.ceil((Math.max(x0, x1) + reach) / COL));
        for (let i = from; i <= to && ball.r < MAX_R; i++) {
            const taken = Math.max(0, snow[i] - 2) * 0.6;
            snow[i] -= taken;
            ball.r = Math.min(MAX_R, Math.sqrt(ball.r * ball.r + taken * COL * GROWTH));
        }
    }

    // ---------- piles ----------

    function centres(pile) {
        let y = pile.y - pile.balls[0].r;
        return pile.balls.map((b, i) => {
            if (i) y -= (pile.balls[i - 1].r + b.r) * OVERLAP;
            return y;
        });
    }

    function topY(pile) {
        const c = centres(pile);
        return c[c.length - 1] - pile.balls[pile.balls.length - 1].r;
    }

    // The resting pile this one would land on, if they can be stacked.
    function stackTarget(pile) {
        let best = null;
        let bestDist = Infinity;
        for (const p of piles) {
            if (p === pile || !p.resting) continue;
            if (p.balls.length + pile.balls.length > BALLS_PER_SNOWMAN) continue;
            const dist = Math.abs(p.x - pile.x);
            const topBall = p.balls[p.balls.length - 1];
            if (dist < (topBall.r + baseR(pile)) * 0.75 && dist < bestDist) {
                best = p;
                bestDist = dist;
            }
        }
        return best;
    }

    function addPile(x, y, r) {
        const pile = { x, y, vy: 0, balls: [{ r, rot: Math.random() * 6 }], hop: 0, resting: false };
        // Keep the frame from overcrowding: the oldest snowman makes room.
        if (piles.length >= Math.max(3, Math.floor(W / 85))) {
            const i = piles.findIndex(isSnowman);
            piles.splice(Math.max(0, i), 1);
        }
        piles.push(pile);
        return pile;
    }

    function updatePile(pile, dt) {
        pile.hop = Math.max(0, pile.hop - dt * 1.8);
        if (held && held.pile === pile) return;

        if (!pile.resting) {
            const target = stackTarget(pile);
            const floor = target
                ? topY(target) + (target.balls[target.balls.length - 1].r + baseR(pile)) * (1 - OVERLAP)
                : surfaceY(pile.x) + 3;
            pile.vy += GRAVITY * dt;
            pile.y += pile.vy * dt;
            if (pile.y < floor) return;
            pile.vy = 0;
            if (target) {
                target.balls.push(...pile.balls);
                target.hop = isSnowman(target) ? 1 : 0;
                piles.splice(piles.indexOf(pile), 1);
                return;
            }
            pile.resting = true;
        }
        pile.y = surfaceY(pile.x) + 3;
    }

    // Resting piles that overlap slide apart instead of standing inside each other.
    function separate(dt) {
        const rest = piles.filter((p) => p.resting);
        for (let i = 0; i < rest.length; i++) {
            for (let j = i + 1; j < rest.length; j++) {
                const a = rest[i], b = rest[j];
                const gap = baseR(a) + baseR(b) - Math.abs(a.x - b.x);
                if (gap <= 0) continue;
                const push = Math.min(gap / 2, 90 * dt) * (a.x <= b.x ? 1 : -1);
                a.x = clamp(a.x - push, baseR(a), W - baseR(a));
                b.x = clamp(b.x + push, baseR(b), W - baseR(b));
            }
        }
    }

    // ---------- pointer ----------

    function pointAt(e) {
        const rect = canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function hitPile(pt) {
        for (let i = piles.length - 1; i >= 0; i--) {
            const p = piles[i];
            const c = centres(p);
            for (let b = p.balls.length - 1; b >= 0; b--) {
                if (Math.hypot(pt.x - p.x, pt.y - c[b]) <= p.balls[b].r + 5) return { pile: p, ball: b };
            }
        }
        return null;
    }

    const hitSnow = (pt) => pt.y > surfaceY(pt.x) - 10 && pt.x > EDGE && pt.x < W - EDGE;

    function grab(e) {
        if (held || e.button) return;
        const pt = pointAt(e);
        const hit = hitPile(pt);
        let pile;
        if (hit) {
            pile = hit.pile;
            // An unfinished pile comes apart where you grab it; a snowman moves whole.
            if (!isSnowman(pile) && hit.ball > 0) {
                const y = centres(pile)[hit.ball] + pile.balls[hit.ball].r;
                const lifted = pile.balls.splice(hit.ball);
                pile = { x: pile.x, y, vy: 0, balls: lifted, hop: 0, resting: false };
                piles.push(pile);
            }
        } else if (hitSnow(pt)) {
            pile = addPile(pt.x, surfaceY(pt.x) + 3, MIN_R);
        } else {
            return;
        }
        pile.resting = false;
        pile.vy = 0;
        held = {
            pile, pointerId: e.pointerId, moved: false,
            dx: pile.x - pt.x, dy: pile.y - pt.y, startX: pt.x, startY: pt.y,
        };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
    }

    function drag(e) {
        const pt = pointAt(e);
        if (!held) {
            canvas.style.cursor = hitPile(pt) || hitSnow(pt) ? 'grab' : '';
            return;
        }
        if (e.pointerId !== held.pointerId) return;
        const pile = held.pile;
        if (Math.hypot(pt.x - held.startX, pt.y - held.startY) > 4) held.moved = true;
        if (!held.moved) return;

        const x0 = pile.x;
        const height = pile.y - topY(pile);
        pile.x = clamp(pt.x + held.dx, baseR(pile), W - baseR(pile));
        const floor = surfaceY(pile.x) + 3;
        pile.y = clamp(pt.y + held.dy, Math.min(height, floor), floor);

        const ball = pile.balls[0];
        if (pile.balls.length === 1 && pile.y > floor - 8) {
            ball.rot += (pile.x - x0) / ball.r;
            rollUpSnow(ball, x0, pile.x);
            pile.y = surfaceY(pile.x) + 3;
        }
    }

    function release(e) {
        if (!held || e.pointerId !== held.pointerId) return;
        if (!held.moved && isSnowman(held.pile)) held.pile.hop = 1;
        held = null;
        canvas.style.cursor = '';
    }

    canvas.addEventListener('pointerdown', grab);
    canvas.addEventListener('pointermove', drag);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    // Only block touch scrolling when the finger lands on something to play with.
    canvas.addEventListener('touchstart', (e) => {
        const pt = pointAt(e.changedTouches[0]);
        if (held || hitPile(pt) || hitSnow(pt)) e.preventDefault();
    }, { passive: false });

    // ---------- buttons (also the keyboard way to play) ----------

    document.getElementById('snow-add').addEventListener('click', () => {
        const base = piles.find((p) => p.resting && !isSnowman(p));
        if (base) {
            const r = Math.max(MIN_R, base.balls[base.balls.length - 1].r * 0.76);
            addPile(base.x, r * 2, r);
            return;
        }
        // Start a new one in the emptiest of a few random spots.
        const r = 24;
        const room = (x) => Math.min(...piles.map((p) => Math.abs(p.x - x)), W);
        const spots = Array.from({ length: 12 }, () => r + EDGE + Math.random() * (W - 2 * (r + EDGE)));
        addPile(spots.reduce((a, b) => (room(b) > room(a) ? b : a)), r * 2, r);
    });

    document.getElementById('snow-reset').addEventListener('click', () => {
        piles = [];
        held = null;
        snow = snow.map((s) => Math.max(s, START_SNOW));
    });

    // ---------- drawing ----------

    function stroke(width, colour, path) {
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.beginPath();
        path();
        ctx.stroke();
    }

    function drawSnow() {
        ctx.beginPath();
        ctx.moveTo(EDGE, groundY + 2);
        for (let i = 0; i < snow.length; i++) {
            const x = i * COL;
            if (x >= EDGE && x <= W - EDGE) ctx.lineTo(x, groundY - snowDepth(i));
        }
        ctx.lineTo(W - EDGE, groundY + 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
    }

    function drawBall(x, y, ball) {
        ctx.beginPath();
        ctx.arc(x, y, ball.r, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
    }

    // Little scratches that turn with the ball, so rolling reads as rolling.
    function drawScratches(x, y, ball) {
        for (let i = 0; i < 3; i++) {
            const a = ball.rot + i * 2.1;
            stroke(1.5, '#b4a7d6', () => ctx.arc(x, y, ball.r * 0.6, a, a + 0.8));
        }
    }

    function drawSnowman(pile, c) {
        const [, body, head] = pile.balls;
        const x = pile.x;
        const [, by, hy] = c;
        const r = head.r;
        const wave = Math.sin(pile.hop * 18) * pile.hop * 10;

        for (const side of [-1, 1]) {
            const sx = x + side * body.r * 0.85;
            const ex = sx + side * (body.r * 0.6 + 8);
            const ey = by - body.r * 0.7 - (side > 0 ? wave : -wave);
            stroke(2.5, '#7a5230', () => {
                ctx.moveTo(sx, by - 2);
                ctx.lineTo(ex, ey);
                ctx.moveTo(ex - side * 5, ey + 4);
                ctx.lineTo(ex - side * 3, ey - 4);
            });
        }

        ctx.fillStyle = INK;
        for (const k of [-0.1, 0.4]) {
            ctx.beginPath();
            ctx.arc(x, by + body.r * k, Math.max(1.5, body.r * 0.09), 0, Math.PI * 2);
            ctx.fill();
        }

        // Scarf
        const sy = hy + r * 0.82;
        const sw = Math.max(4, r * 0.32);
        stroke(sw, '#7e57c2', () => {
            ctx.moveTo(x - r * 0.75, sy);
            ctx.quadraticCurveTo(x, sy + r * 0.35, x + r * 0.75, sy);
            ctx.moveTo(x + r * 0.4, sy + 2);
            ctx.lineTo(x + r * 0.55, sy + r * 0.9);
        });

        // Same happy arched eyes as the lizard
        for (const side of [-1, 1]) {
            stroke(Math.max(2, r * 0.16), INK, () =>
                ctx.arc(x + side * r * 0.36, hy - r * 0.08, r * 0.16, Math.PI, 0));
        }
        stroke(1.5, INK, () => ctx.arc(x, hy + r * 0.12, r * 0.42, 0.35, Math.PI - 0.35));
        ctx.beginPath();
        ctx.moveTo(x, hy);
        ctx.lineTo(x + r * 0.75, hy + r * 0.14);
        ctx.lineTo(x, hy + r * 0.24);
        ctx.closePath();
        ctx.fillStyle = '#f28c28';
        ctx.fill();

        // Hat; a light edge keeps it visible on the dark theme
        const top = hy - r * 0.72 - pile.hop * 5;
        ctx.fillStyle = INK;
        ctx.strokeStyle = darkMode.matches ? '#b4a7d6' : INK;
        ctx.lineWidth = 1;
        for (const [w, h, up] of [[r * 1.1, r * 0.85, r * 0.85], [r * 1.9, r * 0.2, 0]]) {
            ctx.beginPath();
            ctx.rect(x - w / 2, top - up, w, h);
            ctx.fill();
            ctx.stroke();
        }
        ctx.fillStyle = '#b4a7d6';
        ctx.fillRect(x - r * 0.55, top - r * 0.25, r * 1.1, r * 0.2);
    }

    function draw() {
        ctx.clearRect(0, 0, W, H);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (!reduceMotion.matches) {
            ctx.fillStyle = darkMode.matches ? '#fff' : '#b4a7d6';
            for (const f of flakes) {
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        for (const pile of piles) {
            const lift = reduceMotion.matches ? 0 : Math.abs(Math.sin(pile.hop * Math.PI * 2)) * pile.hop * 14;
            const c = centres(pile).map((y) => y - lift);
            pile.balls.forEach((b, i) => {
                drawBall(pile.x, c[i], b);
                if (!isSnowman(pile)) drawScratches(pile.x, c[i], b);
            });
            if (isSnowman(pile)) drawSnowman(pile, c);
        }
        drawSnow();
    }

    // ---------- loop ----------

    function update(dt, now) {
        if (reduceMotion.matches) {
            for (let i = 0; i < snow.length; i++) snow[i] = Math.max(snow[i], Math.min(START_SNOW, snow[i] + dt));
        } else {
            for (const f of flakes) {
                f.y += f.speed * dt;
                f.x += Math.sin(now / 900 + f.phase) * 12 * dt;
                if (f.y >= surfaceY(f.x)) {
                    addSnow(f.x, f.r * 0.5);
                    Object.assign(f, newFlake(-4));
                }
            }
        }
        // Let sharp edges slump into soft drifts.
        for (let i = 1; i < snow.length - 1; i++) {
            snow[i] += ((snow[i - 1] + snow[i + 1]) / 2 - snow[i]) * Math.min(0.5, dt * 3);
        }
        for (const p of [...piles]) updatePile(p, dt);
        separate(dt);
    }

    let frame = 0;
    let last = 0;
    function tick(now) {
        const dt = Math.min(0.04, Math.max(0, (now - last) / 1000));
        last = now;
        update(dt, now);
        draw();
        frame = requestAnimationFrame(tick);
    }

    new ResizeObserver(resize).observe(canvas);
    resize();
    // No need to animate while scrolled out of view.
    new IntersectionObserver(([entry]) => {
        cancelAnimationFrame(frame);
        if (entry.isIntersecting) {
            last = performance.now();
            frame = requestAnimationFrame(tick);
        }
    }).observe(canvas);
})();
