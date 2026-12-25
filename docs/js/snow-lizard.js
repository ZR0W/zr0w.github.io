/*
 * Home page snow toy: snow settles on top of the Happy Code Lizard's frame.
 * Drag through the snow to roll a ball, drop balls on each other to stack them;
 * three balls make a snowman.
 *
 * Everything that can move is a "pile": { x, y, vy, balls: [{ r, rot }], hop, mound }.
 * y is the bottom of the pile (canvas px, down is positive). A single snowball is
 * a pile of one, and a finished snowman is a pile of BALLS_PER_SNOWMAN.
 */
(() => {
    const canvas = document.getElementById('snow');
    const ctx = canvas.getContext('2d');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

    const BALLS_PER_SNOWMAN = 3;
    const COL = 4;               // width of one snow column, px
    const START_SNOW = 13;
    const MAX_SNOW = 18;
    const MIN_R = 7;
    const MAX_R = 28;
    const GROWTH = 0.6;          // how much rolled-up snow adds to r squared
    const GRAVITY = 1500;
    const OVERLAP = 0.82;        // stacked balls sink into each other a little
    const EDGE = 4;              // canvas px either side of the snow; it overhangs the frame by 2
    const DRAPE = 16;            // canvas px below the frame's top edge, for snow hanging over it
    const ADDED_R = [24, 21, 22.5]; // ball sizes used by the "Add a snowball" button

    // Cut-paper palette: flat shapes, no outlines.
    const SNOW = '#e9e9e9';
    const COAL = '#3c3c3c';
    const TWIG = '#4c4f50';
    const CARROT = '#cf7354';
    const SCARF = '#d8785b';
    const SCARF_TAIL = '#c66447';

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
        groundY = H - DRAPE;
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
        flakes = Array.from({ length: Math.round(W / 20) }, () => newFlake(Math.random() * H));
    }

    function newFlake(y) {
        return {
            x: Math.random() * W, y,
            r: 0.6 + Math.random() * 0.8,
            speed: 22 + Math.random() * 30,
            phase: Math.random() * 7,
        };
    }

    // ---------- snow ----------

    // The ends round off steeply, like a thick slab of snow.
    function snowDepth(i) {
        const x = i * COL;
        const fromEdge = Math.min(x, W - x) - EDGE;
        return fromEdge <= 0 ? 0 : snow[i] * Math.sqrt(1 - (1 - Math.min(1, fromEdge / 16)) ** 2);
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
        const pile = { x, y, vy: 0, balls: [{ r, rot: Math.random() * 6 }], hop: 0, mound: 0, resting: false };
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
        pile.mound = clamp(pile.mound + (pile.resting ? dt * 2.5 : -dt * 6), 0, 1);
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
                pile = { x: pile.x, y, vy: 0, balls: lifted, hop: 0, mound: 0, resting: false };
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
            const r = ADDED_R[base.balls.length];
            addPile(base.x, r * 2, r);
            return;
        }
        // Start a new one in the emptiest of a few random spots.
        const r = ADDED_R[0];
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

    // Seamless paper grain: soft grey blotches plus a few fibres on the snow colour.
    const paper = (() => {
        const size = 256;
        const tile = document.createElement('canvas');
        tile.width = tile.height = size;
        const t = tile.getContext('2d');
        t.fillStyle = SNOW;
        t.fillRect(0, 0, size, size);
        const blot = (x, y, r, colour) => {
            for (const ox of [-size, 0, size]) {
                for (const oy of [-size, 0, size]) {
                    const g = t.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
                    g.addColorStop(0, `rgba(${colour})`);
                    g.addColorStop(1, `rgba(${colour.replace(/[^,]+$/, '0')})`);
                    t.fillStyle = g;
                    t.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
                }
            }
        };
        const rnd = () => Math.random() * size;
        for (let i = 0; i < 40; i++) {
            blot(rnd(), rnd(), 12 + Math.random() * 28, i % 2 ? '255,255,255,0.22' : '150,150,150,0.09');
        }
        for (let i = 0; i < 500; i++) {
            t.fillStyle = i % 2 ? 'rgba(255,255,255,0.2)' : 'rgba(120,120,120,0.06)';
            t.fillRect(rnd(), rnd(), 1 + Math.random() * 2, 1);
        }
        return ctx.createPattern(tile, 'repeat');
    })();

    function polygon(points, colour) {
        ctx.beginPath();
        points.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.closePath();
        ctx.fillStyle = colour;
        ctx.fill();
    }

    // Snow drifts up around the foot of a resting pile, further on one side.
    function moundAt(x) {
        let m = 0;
        for (const p of piles) {
            if (!p.mound) continue;
            const r = baseR(p);
            const side = p.x < W / 2 ? 1 : -1;
            const d = (x - p.x - side * r * 0.5) / (r * 1.25);
            m = Math.max(m, p.mound * r * (isSnowman(p) ? 0.65 : 0.2) * Math.exp(-d * d));
        }
        return m;
    }

    function drawSnow() {
        const right = W - EDGE;
        ctx.beginPath();
        ctx.moveTo(EDGE, groundY + 8);
        for (let x = EDGE + 0.5; x < right; x += Math.min(x - EDGE, right - x) < 17 ? 0.5 : COL) {
            const t = Math.min(1, Math.min(x - EDGE, right - x) / 16);
            const round = Math.sqrt(1 - (1 - t) ** 2);
            const i = Math.floor(x / COL);
            const next = Math.min(i + 1, snow.length - 1);
            const depth = snow[i] + (snow[next] - snow[i]) * (x / COL - i);
            // Start the curve from the lower edge so the ends are one smooth bulge.
            ctx.lineTo(x, groundY + 8 - (depth + 8 + moundAt(x)) * round);
        }
        ctx.lineTo(right, groundY + 8);
        // Uneven lower edge hanging over the frame.
        for (let x = right; x >= EDGE; x -= 6) {
            const wave = 6 + 2.6 * Math.sin(x * 0.021 + 1) + 1.6 * Math.sin(x * 0.047);
            const end = Math.max(0, 1 - Math.min(x - EDGE, right - x) / 50);
            ctx.lineTo(x, groundY + wave + (9 - wave) * end);
        }
        ctx.closePath();
        ctx.fillStyle = paper;
        ctx.fill();
    }

    // A slightly lumpy disc whose lumps and grain turn with the ball.
    function drawBall(x, y, ball, shaded) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ball.rot);
        ctx.beginPath();
        for (let i = 0; i < 48; i++) {
            const a = i / 48 * Math.PI * 2;
            const r = ball.r * (1 + 0.03 * Math.sin(a * 2) + 0.018 * Math.sin(a * 3 + 1));
            ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = paper;
        ctx.fill();
        if (shaded) {
            // Faint thumbprint of shade, so rolling is visible.
            const g = ctx.createRadialGradient(ball.r * 0.4, 0, 0, ball.r * 0.4, 0, ball.r * 0.5);
            g.addColorStop(0, 'rgba(110,110,110,0.09)');
            g.addColorStop(1, 'rgba(110,110,110,0)');
            ctx.fillStyle = g;
            ctx.fill();
        }
        ctx.restore();
    }

    // Soft shade on a ball, just under the one resting on it.
    function drawContactShade(x, y, r) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 0.3);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.7);
        g.addColorStop(0, 'rgba(90,90,90,0.28)');
        g.addColorStop(1, 'rgba(90,90,90,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.restore();
    }

    function drawArms(x, y, r, wave) {
        ctx.lineWidth = Math.max(1, r * 0.05);
        ctx.strokeStyle = TWIG;
        for (const side of [-1, 1]) {
            const at = (dx, dy) => [x + side * r * dx, y + r * dy];
            const up = wave * side;
            ctx.beginPath();
            ctx.moveTo(...at(0.85, -0.3));
            ctx.lineTo(...at(1.22, -0.5 + up));
            ctx.lineTo(...at(1.38, -0.58 + up));
            ctx.moveTo(...at(1.22, -0.5 + up));
            ctx.lineTo(...at(1.2, -0.7 + up));
            ctx.stroke();
        }
    }

    function drawFaceAndScarf(x, y, r) {
        const at = (dx, dy) => [x + r * dx, y + r * dy];

        ctx.fillStyle = COAL;
        for (const dx of [-0.14, 0.51]) {
            ctx.beginPath();
            ctx.arc(...at(dx, -0.11), r * 0.085, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.beginPath();
        ctx.moveTo(...at(0.17, 0.1));
        ctx.quadraticCurveTo(...at(0.45, 0.11), ...at(0.7, 0.18));
        ctx.quadraticCurveTo(...at(0.76, 0.22), ...at(0.7, 0.24));
        ctx.quadraticCurveTo(...at(0.45, 0.3), ...at(0.17, 0.3));
        ctx.quadraticCurveTo(...at(0.0, 0.2), ...at(0.17, 0.1));
        ctx.fillStyle = CARROT;
        ctx.fill();

        polygon([at(0.13, 1.1), at(0.68, 1.1), at(0.87, 2.2), at(0.8, 2.27), at(0.36, 2.34), at(0.3, 2.28)], SCARF_TAIL);

        ctx.beginPath();
        ctx.moveTo(...at(-0.86, 0.7));
        ctx.quadraticCurveTo(...at(0, 0.92), ...at(0.8, 0.7));
        ctx.quadraticCurveTo(...at(0.9, 0.9), ...at(0.86, 1.12));
        ctx.quadraticCurveTo(...at(0, 1.52), ...at(-0.86, 1.17));
        ctx.quadraticCurveTo(...at(-0.97, 1.05), ...at(-0.86, 0.7));
        ctx.fillStyle = SCARF;
        ctx.fill();
    }

    function draw() {
        ctx.clearRect(0, 0, W, H);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (!reduceMotion.matches) {
            ctx.fillStyle = 'rgba(233,233,233,0.75)';
            for (const f of flakes) {
                ctx.beginPath();
                ctx.ellipse(f.x, f.y, f.r * 1.25, f.r, f.phase, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        for (const pile of piles) {
            const lift = reduceMotion.matches ? 0 : Math.abs(Math.sin(pile.hop * Math.PI * 2)) * pile.hop * 14;
            const c = centres(pile).map((y) => y - lift);
            const { x, balls } = pile;
            balls.forEach((ball, i) => {
                if (i) drawContactShade(x, c[i] + ball.r * 0.95, ball.r);
                drawBall(x, c[i], ball, !isSnowman(pile));
                if (i === 1 && isSnowman(pile)) {
                    drawArms(x, c[1], ball.r, reduceMotion.matches ? 0 : Math.sin(pile.hop * 18) * pile.hop * 0.3);
                }
            });
            if (isSnowman(pile)) drawFaceAndScarf(x, c[2], balls[2].r);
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
                    addSnow(f.x, f.r * 1.5);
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
