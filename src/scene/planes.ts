// Planes layer (altitude ~410–1100): towering Ghibli-style cumulus, a blimp and
// a paraglider riding thermals.
import { CREAM, INK, WORLD_W, clamp, lerp, look, mixColor, mixRgb, parallax, rand, withAlpha, type Look, type Poke, type View } from './shared';

/** the sky's colour at an altitude, from the look's gradient */
function skyAt(alt: number) {
	const sky = look.sky;
	if (!sky?.length) return '#8fb0c8';
	for (let i = 1; i < sky.length; i++) {
		const [a0, c0] = sky[i - 1];
		const [a1, c1] = sky[i];
		if ((alt <= a0 && alt >= a1) || (alt >= a0 && alt <= a1)) return mixColor(c0, c1, (alt - a0) / (a1 - a0 || 1));
	}
	return Math.abs(alt - sky[0][0]) < Math.abs(alt - sky[sky.length - 1][0]) ? sky[0][1] : sky[sky.length - 1][1];
}

const ANCHOR = 760; // camera altitude at which this band sits as authored
const BOOST = 4.5; // seconds the zeppelin surges when poked
const LOOP = 2.6; // seconds the glider's loop-the-loop takes


// ---------- clouds ----------
// Ghibli-style cumulus as painted shapes, not stacks of circles. Each cloud is
// one outline: a hand-authored silhouette (smooth curve over a flat base)
// whose upper edges are pushed out into cauliflower bumps – rounded tops with
// sharp little valleys, big bumps carrying smaller ones. Inside, the cloud is
// painted as stacked masses lit from the sun or moon (see paintCloud), and
// each cloud is cached to its own canvas. The bumps drift very slowly, so it
// churns.
type Cumulus = {
	x: number;
	alt: number;
	w: number;
	h: number;
	/** resampled silhouette: position, outward normal, bump phase and size */
	edge: { x: number; y: number; nx: number; ny: number; ph: number; p: number; w: number }[];
	tones: keyof Look['tones'];
	speed: number;
	fixed: boolean;
	seed: number;
	/** how far a free-floating cloud's underside bulges down (0: a flat base, hidden behind something) */
	belly: number;
	/** the masses inside the cloud, top first: each a cluster of round blobs */
	lobes: { x: number; y: number; r: number; f: number; deep: number; blobs: [number, number, number][] }[];
	/** dry-brush specks along the edge: which edge sample, how far out, size, opacity */
	specks: { i: number; out: number; along: number; r: number; a: number }[];
	/** local bounds of everything drawn, with room for the glow */
	box: { x0: number; y0: number; x1: number; y1: number };
	/** the painted cloud, kept until the look changes or it's due a refresh */
	cache?: { canvas: HTMLCanvasElement; look: Look; res: number; t: number };
};
type CloudLayer = { depth: number; clouds: Cumulus[] };

// [at the base, at the top] – light grades up the cloud
const TONES = { far: 'far', mid: 'mid', near: 'near' } as const; // read from the live look when drawn

function seededRand(seed: number) {
	let s = seed;
	return (lo = 0, hi = 1) => lo + ((s = (s * 16807) % 2147483647) / 2147483647) * (hi - lo);
}

/**
 * pts: the silhouette's upper outline from left to right, [x, y] with y = 0 at
 * the flat base and negative upwards. bump: typical bump size along the edge.
 * belly: for a cloud floating free in the sky, how far its underside bulges
 * below the base, so it doesn't end in a ruled line.
 */
function makeCloud(x: number, alt: number, pts: [number, number][], bump: number, tones: Cumulus['tones'], seed: number, fixed = false, belly = 0): Cumulus {
	const r = seededRand(seed);
	// Catmull-Rom through the control points
	const curve: [number, number][] = [];
	for (let i = 0; i < pts.length - 1; i++) {
		const p0 = pts[Math.max(0, i - 1)];
		const p1 = pts[i];
		const p2 = pts[i + 1];
		const p3 = pts[Math.min(pts.length - 1, i + 2)];
		for (let k = 0; k < 16; k++) {
			const u = k / 16;
			const u2 = u * u;
			const u3 = u2 * u;
			const f = (a: number, b: number, c: number, d: number) =>
				0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
			curve.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
		}
	}
	curve.push(pts[pts.length - 1]);
	// a free-floating cloud gets a soft, slightly lumpy underside back to the start
	if (belly) {
		const xa = pts[pts.length - 1][0];
		const xb = pts[0][0];
		for (let k = 1; k <= 24; k++) {
			const u = k / 24;
			const sag = Math.pow(Math.sin(Math.PI * u), 0.6) * belly * (1 + 0.25 * Math.sin(u * 9 + seed));
			curve.push([lerp(xa, xb, u), sag]);
		}
	}
	// resample evenly, with outward normals and a bump phase that runs along
	// the edge at a slowly varying period (so bumps differ in size)
	const edge: Cumulus['edge'] = [];
	let acc = 0;
	let phase = r(0, 6.28);
	let carry = 0;
	const h = -Math.min(...pts.map((q) => q[1]));
	for (let i = 1; i < curve.length; i++) {
		const [x0, y0] = curve[i - 1];
		const [x1, y1] = curve[i];
		const len = Math.hypot(x1 - x0, y1 - y0);
		const tx = (x1 - x0) / (len || 1);
		const ty = (y1 - y0) / (len || 1);
		for (let d = carry; d < len; d += 2) {
			const u = d / len;
			const px = lerp(x0, x1, u);
			const py = lerp(y0, y1, u);
			const p = bump * (0.6 + 0.8 * (0.5 + 0.5 * Math.sin(acc * 0.013 + seed) * Math.sin(acc * 0.031 + seed * 2)));
			phase += (2 / p) * Math.PI * 0.5;
			// bumps only on edges facing up or sideways, fading out at the base;
			// a belly gets just a faint ripple
			edge.push({ x: px, y: py, nx: ty, ny: -tx, ph: phase, p, w: py > -0.5 && belly ? 0.12 : Math.max(0, Math.min(1, -py / (h * 0.12 + 8))) });
			acc += 2;
		}
		carry = (carry - len) % 2;
		if (carry < 0) carry += 2;
	}
	const xs = pts.map((q) => q[0]);
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);

	// masses: one along every stretch of the upper edge, sitting just inside it,
	// then bigger ones filling the body in loose rows
	const inside = (px: number, py: number) => {
		if (py >= 0) return false;
		let n = 0;
		for (let i = 0, j = curve.length - 1; i < curve.length; j = i++) {
			const [xi, yi] = curve[i];
			const [xj, yj] = curve[j];
			if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) n++;
		}
		return n % 2 === 1;
	};
	const blobs = (R: number): [number, number, number][] => [
		[0, 0, R],
		[r(-0.55, 0.55) * R, r(-0.15, 0.3) * R, r(0.55, 0.8) * R],
		[r(-0.7, 0.7) * R, r(0.05, 0.4) * R, r(0.5, 0.75) * R],
	];
	const lobes: Cumulus['lobes'] = [];
	const step = Math.max(6, Math.round((bump * 1.5) / 2));
	for (let i = Math.floor(r(0, step)); i < edge.length; i += step + Math.floor(r(-2, 3))) {
		const e = edge[i];
		if (e.w < 0.35) continue;
		const R = e.p * r(1.1, 1.6);
		lobes.push({ x: e.x - e.nx * R * 0.5, y: e.y - e.ny * R * 0.5, r: R, f: 0, deep: 0, blobs: blobs(R) });
	}
	const gap = bump * 2.7;
	for (let yy = -h + bump * 1.6; yy < -bump * 0.6; yy += gap * 0.75) {
		for (let xx = minX + r(0, gap); xx < maxX; xx += gap) {
			const px = xx + r(-0.3, 0.3) * gap;
			const py = yy + r(-0.25, 0.25) * gap;
			if (!inside(px, py)) continue;
			const R = bump * r(1.8, 2.8);
			lobes.push({ x: px, y: py, r: R, f: 0, deep: 1, blobs: blobs(R) });
		}
	}
	// how high each mass sits; inner masses are a little occluded
	for (const l of lobes) l.f = clamp(-l.y / h, 0, 1);
	lobes.sort((a, b) => a.y - b.y);

	const specks: Cumulus['specks'] = [];
	for (let i = 0; i < edge.length; i += 2) {
		if (edge[i].w < 0.3 || r() < 0.7) continue;
		const n = 1 + Math.floor(r(0, 2));
		for (let k = 0; k < n; k++) specks.push({ i, out: r(-2, 4), along: r(-3, 3), r: r(0.5, 1.8), a: r(0.25, 0.6) });
	}
	const m = bump * 0.8 + 30;
	const box = { x0: minX - m, y0: -h - m, x1: maxX + m, y1: 12 + belly * 1.5 + (belly ? m : 0) };
	return { x, alt, w: maxX - minX, h, edge, tones, speed: rand(0.6, 1.4), fixed, seed, belly, lobes, specks, box };
}

/** a dome per period: round top, sharp valleys either side */
function dome(phase: number) {
	const u = (((phase / Math.PI) % 1) + 1) % 1;
	return Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
}

/** the cloud outline, displaced into bumps, shifted by (dx, dy) */
function cloudPath(ctx: CanvasRenderingContext2D, c: Cumulus, t: number, dx = 0, dy = 0) {
	const bx = c.x + dx;
	const by = -c.alt + dy;
	const drift = t * 0.04;
	ctx.moveTo(bx + c.edge[0].x, by);
	for (const e of c.edge) {
		// rounded tops, sharp valleys: sqrt|sin|; a second, finer octave rides on top
		const big = dome(e.ph * 0.5 + drift) * e.p * 0.55;
		const small = dome(e.ph * 1.7 + drift * 1.6 + 1.3) * e.p * 0.14;
		const d = (big + small) * e.w;
		ctx.lineTo(bx + e.x + e.nx * d, by + (c.belly ? e.y + e.ny * d : Math.min(0, e.y + e.ny * d)));
	}
	if (!c.belly) ctx.lineTo(bx + c.edge[c.edge.length - 1].x, by);
	ctx.closePath();
}

// a tile of paper grain, laid over the painted clouds
let GRAIN: HTMLCanvasElement | null = null;
export function grain() {
	if (GRAIN) return GRAIN;
	const g = document.createElement('canvas');
	g.width = g.height = 160;
	const gx = g.getContext('2d')!;
	for (let i = 0; i < 2600; i++) {
		gx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.9)';
		const s = Math.random() < 0.85 ? 1 : 2;
		gx.fillRect(Math.random() * 160, Math.random() * 160, s, s);
	}
	return (GRAIN = g);
}

/**
 * Paint a cloud the way the reference paintings do: a shaded silhouette,
 * then its masses stacked top to bottom, each lit on the side facing the
 * light with a crescent of shade below, darker the lower and deeper they sit;
 * a soft shadow pooling in the base, a bright rim on the lit edge, dry-brush
 * specks breaking up the outline, a glow of light around it, and grain.
 * Drawn in the cloud's own coordinates (base centre at 0, 0).
 */
function paintCloud(ctx: CanvasRenderingContext2D, c: Cumulus, t: number) {
	const c0 = { ...c, x: 0, alt: 0 };
	const { shade, lit, cap } = look.tones[c.tones];
	const L = look.light ?? -1;
	const col = look.cloud;
	const path = (dx = 0, dy = 0) => {
		ctx.beginPath();
		cloudPath(ctx, c0, t, dx, dy);
	};
	const vertical = (lo: number, hi: number) => {
		const g = ctx.createLinearGradient(0, 0, 0, -c.h);
		g.addColorStop(0, col(lo));
		g.addColorStop(1, col(hi));
		return g;
	};
	const cluster = (l: Cumulus['lobes'][number], dx: number, dy: number, s: number) => {
		ctx.beginPath();
		for (const [bx, by, br] of l.blobs) {
			const x = l.x + bx + dx;
			const y = l.y + by + dy;
			ctx.moveTo(x + br * s, y);
			ctx.arc(x, y, br * s, 0, Math.PI * 2);
		}
	};

	// light spilling round the cloud
	ctx.save();
	path();
	ctx.shadowColor = withAlpha(col(cap), 0.55);
	ctx.shadowBlur = Math.max(10, c.h * 0.06) * ctx.getTransform().a;
	ctx.fillStyle = col(lit[1]);
	ctx.fill();
	ctx.restore();

	ctx.save();
	path();
	ctx.fillStyle = vertical(shade[0], shade[1]);
	ctx.fill();
	ctx.clip();

	// the masses, top first, so each lower one's lit crown overlaps the
	// shadowed underside of the one above
	const px = ctx.getTransform().a;
	for (const l of c.lobes) {
		const sh = lerp(shade[0], shade[1], l.f);
		const top = lerp(lit[0], lit[1], l.f);
		// lower masses fall into shade; inner ones are a little occluded
		const li = lerp(sh, top, (0.55 + 0.45 * Math.pow(l.f, 0.6)) * (l.deep ? 0.9 : 1));
		// the shaded side is a soft step down from the lit side, not full shadow
		const dark = lerp(li, sh, l.deep ? 0.45 : 0.6);
		const R = l.r;
		cluster(l, 0, 0, 1);
		ctx.fillStyle = col(dark);
		ctx.fill();
		// lit part: the mass shifted towards the light, its edge blurred so the
		// light turns softly into the shade below
		cluster(l, L * R * 0.2, -R * 0.26, 0.9);
		ctx.shadowColor = col(li);
		ctx.shadowBlur = R * 0.45 * px;
		ctx.fillStyle = col(li);
		ctx.fill();
		ctx.shadowBlur = 0;
		// a highlight on the crown, only on the higher, outer masses
		if (!l.deep && l.f > 0.25) {
			cluster(l, L * R * 0.34, -R * 0.42, 0.6);
			ctx.shadowColor = col(lerp(li, cap, 0.5));
			ctx.shadowBlur = R * 0.3 * px;
			ctx.fillStyle = col(lerp(li, cap, 0.5));
			ctx.fill();
			ctx.shadowBlur = 0;
		}
	}

	// shadow pooling in the base, deeper when the look asks for it
	const depth = look.cloudShadow ?? 0.2;
	const sg = ctx.createLinearGradient(0, 0, 0, -c.h * (0.25 + depth * 1.4));
	sg.addColorStop(0, withAlpha(col(shade[0]), 0.9));
	sg.addColorStop(0.45, withAlpha(col(shade[0]), 0.45));
	sg.addColorStop(1, withAlpha(col(shade[0]), 0));
	ctx.fillStyle = sg;
	ctx.fillRect(c.box.x0, -c.h * 2, c.box.x1 - c.box.x0, c.h * 2 + 20);

	// bright rim along the lit edge: the outline minus itself shifted away from the light
	const k = Math.max(3, c.h * 0.02) * (look.cloudRim ?? 1);
	ctx.save();
	ctx.beginPath();
	ctx.rect(c.box.x0, c.box.y0, c.box.x1 - c.box.x0, c.box.y1 - c.box.y0);
	cloudPath(ctx, c0, t, -L * k * 0.6, k * 0.8);
	ctx.clip('evenodd');
	path();
	ctx.fillStyle = withAlpha(col(cap), 0.85);
	ctx.fill();
	ctx.restore();

	// paper grain over the body
	ctx.globalCompositeOperation = 'source-atop';
	ctx.globalAlpha = 0.045;
	const pat = ctx.createPattern(grain(), 'repeat')!;
	pat.setTransform(new DOMMatrix().scale(1 / ctx.getTransform().a));
	ctx.fillStyle = pat;
	ctx.fillRect(c.box.x0, c.box.y0, c.box.x1 - c.box.x0, c.box.y1 - c.box.y0);
	ctx.restore();

	// dry-brush specks breaking up the outline
	const drift = t * 0.04;
	for (const sp of c.specks) {
		const e = c.edge[sp.i];
		const big = dome(e.ph * 0.5 + drift) * e.p * 0.55;
		const small = dome(e.ph * 1.7 + drift * 1.6 + 1.3) * e.p * 0.14;
		const d = (big + small) * e.w + sp.out;
		const x = e.x + e.nx * d - e.ny * sp.along;
		const y = Math.min(-1, e.y + e.ny * d + e.nx * sp.along);
		const f = clamp(-y / c.h, 0, 1);
		// lit side of the cloud gets bright specks, the far side softer ones
		const facing = clamp(0.5 + 0.5 * (e.nx * L - e.ny), 0, 1);
		if (facing < 0.45) continue;
		ctx.globalAlpha = sp.a * facing;
		ctx.fillStyle = col(lerp(lerp(shade[0], shade[1], f), lerp(lit[0], cap, f), facing));
		ctx.beginPath();
		ctx.arc(x, y, sp.r, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.globalAlpha = 1;
}

// while the time of day is changing (the slider being dragged), every cloud
// repaints each frame, so paint them at a lower resolution until it settles
let seenLook: Look | null = null;
let lookChangedAt = -Infinity;

/** blit the cloud from its cache, repainting it when the look changes or now and then (for the churn) */
function drawCloud(ctx: CanvasRenderingContext2D, c: Cumulus, t: number) {
	if (look !== seenLook) {
		seenLook = look;
		lookChangedAt = t;
	}
	const full = Math.min(1.5, ctx.getTransform().a);
	const busy = t - lookChangedAt < 0.25;
	const res = busy ? Math.min(full, 0.45) : full;
	const { x0, y0, x1, y1 } = c.box;
	const stale =
		!c.cache ||
		c.cache.look !== look ||
		(!busy && Math.abs(c.cache.res - full) > 0.01) ||
		t - c.cache.t > 2 + (c.seed % 7) * 0.15;
	if (stale) {
		const canvas = c.cache?.canvas ?? document.createElement('canvas');
		canvas.width = Math.ceil((x1 - x0) * res);
		canvas.height = Math.ceil((y1 - y0) * res);
		const cx = canvas.getContext('2d')!;
		cx.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
		paintCloud(cx, c, t);
		c.cache = { canvas, look, res, t };
	}
	ctx.drawImage(c.cache!.canvas, c.x + x0, -c.alt + y0, x1 - x0, y1 - y0);
}

function wispPath(ctx: CanvasRenderingContext2D, x: number, alt: number, w: number) {
	ctx.roundRect(x - w / 2, -alt - 1.6, w, 3.2, 1.6);
	ctx.roundRect(x - w * 0.15, -alt + 4, w * 0.55, 2.4, 1.2);
}

/**
 * Is the point (lx, ly), in the cloud's own coordinates (base centre at 0, 0),
 * on the cloud? Inside its outline, or within `pad` plus the bumps of its edge.
 * `strict` drops the margin, for "is this cloud in front of that?".
 */
function onCloud(c: Cumulus, lx: number, ly: number, pad: number, strict = false) {
	const { x0, y0, x1, y1 } = c.box;
	if (lx < x0 - pad || lx > x1 + pad || ly < y0 - pad || ly > y1 + pad) return false;
	const e = c.edge;
	// the outline (closed along the flat base when there's no belly)
	let n = 0;
	for (let i = 0, j = e.length - 1; i < e.length; j = i++) {
		const yi = c.belly ? e[i].y : Math.min(0, e[i].y);
		const yj = c.belly ? e[j].y : Math.min(0, e[j].y);
		if (yi > ly !== yj > ly && lx < ((e[j].x - e[i].x) * (ly - yi)) / (yj - yi) + e[i].x) n++;
	}
	if (n % 2 === 1) return true;
	if (strict) return false;
	for (const p of e) {
		const m = pad + p.p * 0.5 * p.w;
		if ((p.x - lx) ** 2 + (p.y - ly) ** 2 < m * m) return true;
	}
	return false;
}

const easeInOut = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u, 0, 1));

/** what fell out of the improbable cloud: a sperm whale, and a bowl of petunias */
type Faller = { kind: 'whale' | 'petunias'; x: number; alt: number; vx: number; va: number; age: number };
const FALL_FADE: [number, number] = [470, 400]; // altitudes over which they fade, as they near the mountains

/** a sperm whale side-on, facing +x, about 44 long, centred on the origin */
function paintWhale(ctx: CanvasRenderingContext2D, dark: number, air: string) {
	const tone = (c: string, night: string) => mixColor(mixColor(c, night, dark * 0.55), air, 0.12);
	const body = new Path2D();
	body.moveTo(17, -6);
	body.quadraticCurveTo(21, -6, 21, -2);
	body.lineTo(21, 2);
	body.quadraticCurveTo(21, 5.5, 16, 5.6);
	body.quadraticCurveTo(6, 7, -4, 5.6);
	body.quadraticCurveTo(-12, 4.4, -18, 1.4);
	// the flukes, a fork at the end of the tail stock
	body.lineTo(-22.5, 4.6);
	body.quadraticCurveTo(-24.5, 5.2, -24.5, 3.6);
	body.lineTo(-21.6, 0);
	body.lineTo(-24.5, -3.6);
	body.quadraticCurveTo(-24.5, -5.2, -22.5, -4.6);
	body.lineTo(-18, -1.4);
	body.quadraticCurveTo(-10, -5, -1, -6.4);
	body.quadraticCurveTo(8, -7, 17, -6);
	body.closePath();
	ctx.fillStyle = tone('#6d8197', '#2c3550');
	ctx.fill(body);
	ctx.save();
	ctx.clip(body);
	// pale belly and throat
	ctx.fillStyle = tone('#c9d4dc', '#5d6782');
	ctx.beginPath();
	ctx.moveTo(22, 3);
	ctx.quadraticCurveTo(4, 2.6, -16, 4.6);
	ctx.lineTo(-16, 9);
	ctx.lineTo(22, 9);
	ctx.closePath();
	ctx.fill();
	// a band of light along the back
	ctx.fillStyle = tone('#8fa2b6', '#3c4766');
	ctx.beginPath();
	ctx.moveTo(-14, -5);
	ctx.quadraticCurveTo(4, -8.6, 19, -7);
	ctx.lineTo(19, -4.6);
	ctx.quadraticCurveTo(4, -6, -14, -2.6);
	ctx.closePath();
	ctx.fill();
	ctx.restore();
	// jaw line and flipper
	ctx.strokeStyle = tone('#4b5b70', '#1e2540');
	ctx.lineWidth = 0.6;
	ctx.lineCap = 'round';
	ctx.beginPath();
	ctx.moveTo(19.5, 3.4);
	ctx.quadraticCurveTo(13, 4.4, 7, 4);
	ctx.stroke();
	ctx.fillStyle = tone('#5a6c82', '#243048');
	ctx.beginPath();
	ctx.ellipse(5, 6.2, 3.4, 1.2, 0.5, 0, Math.PI * 2);
	ctx.fill();
	// a small, very surprised eye, eyebrow raised
	ctx.fillStyle = '#f4efe4';
	ctx.beginPath();
	ctx.arc(13, -0.6, 1.35, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = INK;
	ctx.beginPath();
	ctx.arc(13.3, -0.7, 0.6, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.arc(13, -0.6, 2.6, -2.3, -1.1);
	ctx.stroke();
}

/** how much bigger than drawn the whale falls: it should dwarf the pot */
const WHALE_SCALE = 2.1;

/**
 * A thought bubble, flat: a cream rounded pill with the words
 * in italic ink, and two small dots trailing down to (x, y)'s left, where the
 * thinker is. (x, y) is the bubble's bottom left corner.
 */
function drawThought(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, dark: number) {
	const paper = mixColor(CREAM, '#c9cfe0', dark * 0.5);
	const ink = mixColor('#3a3430', '#1d2238', dark);
	ctx.font = 'italic 500 10px Satoshi, system-ui, sans-serif';
	ctx.textBaseline = 'middle';
	const w = ctx.measureText(text).width + 18;
	const h = 18;
	ctx.fillStyle = paper;
	ctx.beginPath();
	ctx.roundRect(x, y - h, w, h, h / 2);
	// thinking dots, getting smaller towards the pot
	ctx.moveTo(x + 4 + 2.4, y + 3.2);
	ctx.arc(x + 4, y + 3.2, 2.4, 0, Math.PI * 2);
	ctx.moveTo(x - 0.5 + 1.4, y + 8);
	ctx.arc(x - 0.5, y + 8, 1.4, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = ink;
	ctx.fillText(text, x + 9, y - h / 2 + 0.5);
}

/** a bowl of petunias in a little terracotta pot, about 14 wide, standing on the origin */
function paintPetunias(ctx: CanvasRenderingContext2D, dark: number, air: string) {
	const tone = (c: string, night: string) => mixColor(mixColor(c, night, dark * 0.5), air, 0.1);
	// leaves
	ctx.fillStyle = tone('#5d8a4a', '#24402e');
	for (const [x, y, rx, ry, a] of [[-5, -11, 4, 2, -0.5], [5, -11, 4, 2, 0.5], [0, -13, 3.6, 2.4, 0], [-2.5, -15, 2.6, 1.8, -0.3], [3, -15.5, 2.6, 1.8, 0.4]]) {
		ctx.beginPath();
		ctx.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
		ctx.fill();
	}
	// flowers: a few round blooms with pale hearts
	for (const [x, y, c] of [[-4.5, -14, '#e58bb6'], [1, -17, '#9c6fc6'], [5, -13.5, '#d8609e'], [-1, -12, '#b57fd4']] as const) {
		ctx.fillStyle = tone(c, '#4a3a66');
		ctx.beginPath();
		ctx.arc(x, y, 1.9, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = tone('#f6e6c8', '#6a6070');
		ctx.beginPath();
		ctx.arc(x, y, 0.55, 0, Math.PI * 2);
		ctx.fill();
	}
	// the pot, its shaded side, and a rim
	ctx.fillStyle = tone('#c4683f', '#4a2e30');
	ctx.beginPath();
	ctx.moveTo(-6, -9);
	ctx.lineTo(6, -9);
	ctx.lineTo(4.6, 0);
	ctx.lineTo(-4.6, 0);
	ctx.closePath();
	ctx.fill();
	ctx.fillStyle = tone('#a2522f', '#3a2228');
	ctx.beginPath();
	ctx.moveTo(2.6, -9);
	ctx.lineTo(6, -9);
	ctx.lineTo(4.6, 0);
	ctx.lineTo(1.8, 0);
	ctx.closePath();
	ctx.fill();
	ctx.fillStyle = tone('#d67e52', '#5a3836');
	ctx.beginPath();
	ctx.roundRect(-7, -10.6, 14, 2.6, 0.8);
	ctx.fill();
}

export class Planes {
	t = 0;
	// back to front: a low distant bank in the valley; then, in front of the
	// cliffs, two towering cumulus whose bases hide the cliff tops
	// a big distant tower rising behind the massif, low banks beside it
	far: CloudLayer = {
		depth: 0.72,
		clouds: [
			makeCloud(760, 300, [[-240, 0], [-215, -110], [-160, -205], [-95, -300], [-30, -375], [35, -360], [100, -290], [160, -205], [205, -110], [245, 0]], 38, TONES.far, 5, true),
			makeCloud(860, 300, [[-120, 0], [-80, -110], [-20, -170], [40, -150], [90, -90], [120, 0]], 32, TONES.far, 6, true),
			makeCloud(400, 330, [[-170, 0], [-130, -30], [-70, -52], [0, -62], [60, -50], [125, -32], [180, 0]], 30, TONES.far, 7),
			makeCloud(1110, 345, [[-160, 0], [-115, -34], [-50, -56], [15, -60], [80, -44], [150, 0]], 30, TONES.far, 9),
		],
	};
	// two big towers behind the cliffs, whose peaks stand dark against them,
	// and a small cloudlet drifting high up
	mid: CloudLayer = {
		depth: 0.9,
		clouds: [
			// left: a tall leaning tower, a shoulder mass stepping out in front of it
			makeCloud(170, 250, [[-215, 0], [-205, -90], [-180, -170], [-152, -230], [-140, -290], [-115, -335], [-96, -385], [-78, -425], [-48, -470], [-8, -496], [32, -488], [60, -458], [76, -410], [96, -360], [120, -300], [132, -250], [152, -190], [175, -110], [195, 0]], 46, TONES.near, 21, true),
			makeCloud(250, 250, [[-60, 0], [-40, -110], [10, -200], [70, -260], [140, -240], [200, -170], [250, -90], [300, 0]], 40, TONES.near, 22, true),
			// right: mirrored, the shoulder on the inner side
			makeCloud(1270, 260, [[-185, 0], [-170, -110], [-150, -190], [-128, -250], [-110, -300], [-90, -345], [-70, -395], [-40, -440], [0, -462], [38, -450], [62, -415], [80, -365], [102, -320], [118, -270], [140, -215], [165, -150], [185, -80], [205, 0]], 44, TONES.near, 33, true),
			makeCloud(1180, 260, [[-280, 0], [-235, -95], [-180, -175], [-115, -235], [-50, -245], [10, -190], [40, -110], [60, 0]], 40, TONES.near, 34, true),
			makeCloud(980, 790, [[-62, 0], [-50, -22], [-22, -40], [10, -47], [40, -32], [66, 0]], 22, TONES.mid, 13, false, 9),
		],
	};
	near: CloudLayer = { depth: 1, clouds: [] };
	// long flat stratus bands across the cumulus (only drawn when the look has them)
	stratus = [
		[560, 470, 440, 20, 1],
		[1190, 520, 580, 24, 2],
		[260, 400, 380, 15, 3],
		[860, 330, 540, 14, 4],
	].map(([x, alt, w, h, seed]) => ({ x, alt, w, h, seed }));
	wisps = [[520, 980, 150], [940, 900, 110], [300, 1060, 90], [1180, 1030, 130]].map(([x, alt, w]) => ({ x, alt, w }));

	blimp = { x: 200, alt: 1010, prop: 0, boost: -1 };
	glider = { a: 0, cx: 330, base: 700, loop: -1, dir: 1 };
	/** the small cloudlet high up, from which improbable things fall */
	cloudlet = this.mid.clouds[4];
	fallers: Faller[] = [];

	update(dt: number) {
		this.t += dt;
		// the big towers stay put to frame the valley; the rest drift
		for (const layer of [this.far, this.mid]) {
			for (const c of layer.clouds) {
				if (c.fixed) continue;
				c.x += c.speed * layer.depth * dt;
				if (c.x - c.w / 2 > WORLD_W + 40) c.x = -40 - c.w / 2;
			}
		}
		for (const b of this.stratus) {
			b.x += 2.5 * dt;
			if (b.x - b.w / 2 > WORLD_W + 40) b.x = -40 - b.w / 2;
		}
		for (const w of this.wisps) {
			w.x += 5 * dt;
			if (w.x - w.w / 2 > WORLD_W + 20) w.x = -20 - w.w / 2;
		}

		// the zeppelin cruises; poked, its engine spins up and it surges ahead for a few seconds
		const b = this.blimp;
		if (b.boost >= 0) {
			b.boost += dt;
			if (b.boost > BOOST) b.boost = -1;
		}
		const surge = this.surge();
		b.x += (9 + 34 * surge) * dt;
		b.prop += (9 + 26 * surge) * dt;
		if (b.x > WORLD_W + 120) b.x = -120;

		const g = this.glider;
		g.a += dt * 0.22;
		if (g.loop >= 0) {
			g.loop += dt;
			if (g.loop > LOOP) g.loop = -1;
		}

		// the whale and the petunias fall, faster and faster, out of the sky
		for (const f of this.fallers) {
			f.age += dt;
			f.va -= 46 * dt;
			f.x += f.vx * dt;
			f.alt += f.va * dt;
		}
		this.fallers = this.fallers.filter((f) => f.alt > FALL_FADE[1] - 20);
	}

	/** how hard the zeppelin is surging, 0 … 1: eases in, holds, eases off */
	private surge() {
		const u = this.blimp.boost;
		if (u < 0) return 0;
		return easeInOut(u / 0.8) * (1 - easeInOut((u - (BOOST - 1.8)) / 1.8));
	}

	/** where the zeppelin is drawn (before its layer's shift) */
	private blimpAt() {
		return { x: this.blimp.x, y: -this.blimp.alt + Math.sin(this.t * 0.3) * 3 };
	}

	/** where the glider is, its tilt and how wide its canopy shows; a loop-the-loop rides on its thermal circling */
	private gliderAt() {
		const g = this.glider;
		let x = g.cx + Math.cos(g.a) * 95;
		let alt = g.base + Math.sin(g.a) * 10 + Math.sin(g.a * 0.13) * 40;
		let rot = -Math.sin(g.a) * 0.18;
		let half = 5 + 15 * Math.abs(Math.cos(g.a)); // wide towards/away from us, narrow side-on
		if (g.loop >= 0) {
			const u = g.loop / LOOP;
			const th = Math.PI * 2 * easeInOut(u);
			const R = 26;
			x += g.dir * R * Math.sin(th);
			alt += R * (1 - Math.cos(th));
			// the canopy points into the loop all the way round
			rot -= g.dir * th;
			half = lerp(half, 6, Math.sin(Math.PI * u));
		}
		return { x, alt, rot, half };
	}

	/** what a click at (x, alt), in world units, does here; see Poke in shared.ts */
	hit(x: number, alt: number, view: View, pad: number): Poke {
		const midS = this.shift(view, this.mid.depth);
		// a point in a cloud's own coordinates (drawn at c.x, -c.alt, shifted by its layer)
		const on = (c: Cumulus, s: number, strict = false) => onCloud(c, x - c.x, c.alt - alt - s, pad, strict);
		const hidden = (...layers: CloudLayer[]) =>
			layers.some((l) => {
				const s = this.shift(view, l.depth);
				return l.clouds.some((c) => on(c, s, true));
			});

		// the cloudlet up high comes first: something improbable lives there
		const cl = this.cloudlet;
		if (!this.fallers.length && on(cl, midS)) return () => this.dropWhale();

		// the glider, unless a cloud in front hides it
		const g = this.gliderAt();
		const gx = g.x + Math.sin(g.rot) * 12;
		const gy = -g.alt + midS - Math.cos(g.rot) * 12; // the middle of the canopy
		if (Math.hypot(x - gx, -alt - gy) < 15 + pad && !hidden(this.mid)) {
			return () => {
				if (this.glider.loop >= 0) return;
				this.glider.loop = 0;
				// loop the way it's flying
				this.glider.dir = -Math.sin(this.glider.a) >= 0 ? 1 : -1;
			};
		}

		// the zeppelin, behind both cloud layers
		const b = this.blimpAt();
		const bx = x - b.x;
		const by = -alt - (b.y + this.shift(view, 0.8));
		if (bx > -62 - pad && bx < 52 + pad && by > -13 - pad && by < 18 + pad && !hidden(this.mid, this.far)) {
			return () => {
				const bl = this.blimp;
				bl.boost = bl.boost < 0 ? 0 : Math.min(bl.boost, 0.8); // poked again: keep it going
			};
		}
		return null;
	}

	/** "Oh no, not again." */
	private dropWhale() {
		const c = this.cloudlet;
		const cx = c.x + (c.box.x0 + c.box.x1) / 2;
		const alt = c.alt - c.belly - 8;
		this.fallers.push(
			{ kind: 'whale', x: cx - 22, alt: alt - 14, vx: 1.5, va: 0, age: 0 },
			{ kind: 'petunias', x: cx + 42, alt: alt + 2, vx: 3, va: 3, age: 0 },
		);
	}

	private shift(view: View, depth: number) {
		return parallax(view, ANCHOR, depth);
	}

	private clouds(ctx: CanvasRenderingContext2D, view: View, layer: CloudLayer) {
		ctx.save();
		ctx.translate(0, this.shift(view, layer.depth));
		for (const c of layer.clouds) drawCloud(ctx, c, this.t);
		ctx.restore();
	}

	/** the whale and the petunias on their way down, fading as they reach the mountains */
	private drawFallers(ctx: CanvasRenderingContext2D) {
		if (!this.fallers.length) return;
		const dark = look.stars ?? 0;
		for (const f of this.fallers) {
			const air = skyAt(f.alt);
			const fade = clamp((f.alt - FALL_FADE[1]) / (FALL_FADE[0] - FALL_FADE[1]), 0, 1);
			const pop = clamp(f.age / 0.35, 0, 1);
			ctx.save();
			ctx.globalAlpha = fade * pop;
			ctx.translate(f.x, -f.alt);
			ctx.scale(0.75 + 0.25 * pop, 0.75 + 0.25 * pop);
			if (f.kind === 'whale') {
				// tumbling, a little bewildered
				ctx.rotate(-0.15 + 0.32 * f.age + 0.22 * Math.sin(f.age * 1.7));
				ctx.scale(WHALE_SCALE, WHALE_SCALE);
				paintWhale(ctx, dark, air);
			} else {
				ctx.rotate(0.13 * Math.sin(f.age * 2.4));
				paintPetunias(ctx, dark, air);
				ctx.restore();
				// a thought, briefly, in a little bubble above the pot
				const q = clamp((f.age - 0.9) / 0.35, 0, 1) * clamp((4 - f.age) / 0.8, 0, 1);
				if (q <= 0) continue;
				ctx.save();
				ctx.globalAlpha = q * fade;
				drawThought(ctx, f.x + 4, -f.alt - 24 - 3 * easeInOut(q), 'Oh no, not again.', dark);
			}
			ctx.restore();
		}
	}

	/** behind the mountains: wisps, blimp, distant clouds, glider */
	drawBack(ctx: CanvasRenderingContext2D, view: View) {
		ctx.save();
		ctx.translate(0, this.shift(view, 0.8));
		ctx.fillStyle = look.wisp;
		ctx.beginPath();
		for (const w of this.wisps) wispPath(ctx, w.x, w.alt, w.w);
		ctx.fill();
		this.drawBlimp(ctx);
		ctx.restore();
		// falling from the cloudlet, behind everything else, so the mountains take them
		ctx.save();
		ctx.translate(0, this.shift(view, this.mid.depth));
		this.drawFallers(ctx);
		ctx.restore();
		this.clouds(ctx, view, this.far);
		ctx.save();
		ctx.translate(0, this.shift(view, 0.9));
		this.drawGlider(ctx);
		ctx.restore();
		this.clouds(ctx, view, this.mid);
		this.drawStratus(ctx, view);
	}

	/** in front of the cliffs: the framing clouds */
	drawFront(ctx: CanvasRenderingContext2D, view: View) {
		this.clouds(ctx, view, this.near);
	}

	drawStratus(ctx: CanvasRenderingContext2D, view: View) {
		const st = look.stratus;
		if (!st || st.alpha < 0.01) return;
		ctx.save();
		ctx.translate(0, this.shift(view, 0.9));
		ctx.globalAlpha = st.alpha;
		ctx.fillStyle = st.color;
		ctx.beginPath();
		for (const b of this.stratus) {
			// a long lens: a lumpy top, a nearly flat underside, tapering ends
			const y = -b.alt;
			const steps = 60;
			for (let i = 0; i <= steps; i++) {
				const u = i / steps;
				const body = Math.pow(Math.sin(Math.PI * u), 0.55);
				const lump = 1 + 0.25 * Math.sin(u * 17 + b.seed * 3 + this.t * 0.05) + 0.15 * Math.sin(u * 41 + b.seed);
				const x = b.x - b.w / 2 + b.w * u;
				const top = y - b.h * body * lump;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, top);
			}
			for (let i = steps; i >= 0; i--) {
				const u = i / steps;
				ctx.lineTo(b.x - b.w / 2 + b.w * u, y + b.h * 0.25 * Math.pow(Math.sin(Math.PI * u), 0.8));
			}
			ctx.closePath();
		}
		ctx.fill();
		ctx.restore();
	}

	/**
	 * A zeppelin, painted flat: a long canvas envelope with a round nose and a
	 * tapering tail, a hard-edged band of shade along its underside and a strip
	 * of light along the top, faint ribs, cross-shaped tail fins with a band of
	 * colour, a gondola slung underneath (lit at night) and an engine with a
	 * turning propeller. Softened towards the sky around it, as it's far off.
	 */
	drawBlimp(ctx: CanvasRenderingContext2D) {
		const { alt } = this.blimp;
		const { x, y } = this.blimpAt();
		const t = this.t;
		const surge = this.surge();
		const dark = look.stars ?? 0;
		const air = skyAt(alt);
		const far = (c: string, k = 0.18) => mixColor(c, air, k);
		const canvas = far(mixColor('#e8dcc2', '#6d6f86', dark * 0.6));
		const shade = far(mixColor('#a99f95', '#2a2c48', dark * 0.6));
		const lit = far(mixColor('#fbf3df', '#9aa0c0', dark * 0.6), 0.2);
		const trim = far(mixColor(look.balloon, '#3a3550', dark * 0.5));
		const metal = far(mixColor('#5d5a66', '#1e2036', dark * 0.5));
		const H = 11; // half the envelope's height
		const NOSE = 50;
		const TAIL = 58;
		/** half-height of the envelope at dx along it */
		const r = (dx: number) =>
			dx >= 0 ? H * Math.sqrt(Math.max(0, 1 - (dx / NOSE) ** 2)) : Math.max(1.2, H * Math.pow(Math.max(0, 1 - (-dx / TAIL) ** 2.2), 0.7));
		const xs: number[] = [];
		for (let i = 0; i <= 48; i++) xs.push(-TAIL + ((NOSE + TAIL) * (1 - Math.cos((Math.PI * i) / 48))) / 2);

		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(Math.sin(t * 0.3 + 1) * 0.015 - surge * 0.03);

		// tail fins, one up and one down: swept back, a rounded tip, and a band of colour
		for (const dir of [-1, 1]) {
			const f = new Path2D();
			f.moveTo(-TAIL + 20, dir * (r(-TAIL + 20) - 1));
			f.lineTo(-TAIL + 6, dir * 10);
			f.quadraticCurveTo(-TAIL + 2.5, dir * 11.5, -TAIL, dir * 10);
			f.lineTo(-TAIL - 0.5, 0);
			f.closePath();
			ctx.fillStyle = dir < 0 ? canvas : shade;
			ctx.fill(f);
			ctx.save();
			ctx.clip(f);
			ctx.fillStyle = trim;
			ctx.fillRect(-TAIL + 3.5, -14, 3, 28);
			ctx.restore();
		}

		// envelope
		const body = new Path2D();
		xs.forEach((dx, i) => (i ? body.lineTo(dx, -r(dx)) : body.moveTo(dx, -r(dx))));
		for (let i = xs.length - 1; i >= 0; i--) body.lineTo(xs[i], r(xs[i]));
		body.closePath();
		ctx.fillStyle = canvas;
		ctx.fill(body);
		ctx.save();
		ctx.clip(body);
		// underside in shade: a flat band whose top edge follows the envelope's curve
		ctx.fillStyle = shade;
		ctx.beginPath();
		xs.forEach((dx, i) => (i ? ctx.lineTo(dx, r(dx) * 0.3) : ctx.moveTo(dx, r(dx) * 0.3)));
		ctx.lineTo(NOSE + 2, H + 2);
		ctx.lineTo(-TAIL - 2, H + 2);
		ctx.closePath();
		ctx.fill();
		// light along the top
		ctx.fillStyle = lit;
		ctx.beginPath();
		const span = xs.filter((dx) => dx > -TAIL * 0.7 && dx < NOSE * 0.85);
		span.forEach((dx, i) => (i ? ctx.lineTo(dx, -r(dx) * 0.98) : ctx.moveTo(dx, -r(dx) * 0.98)));
		// tapering to nothing at both ends
		for (let i = span.length - 1; i >= 0; i--) ctx.lineTo(span[i], -r(span[i]) * (0.98 - 0.36 * Math.sin((Math.PI * i) / (span.length - 1))));
		ctx.closePath();
		ctx.fill();
		// ribs round the hull, and a seam along it
		ctx.strokeStyle = withAlpha(shade, 0.55);
		ctx.lineWidth = 0.4;
		ctx.beginPath();
		for (let dx = -TAIL + 10; dx < NOSE - 4; dx += 9) {
			const rr = r(dx);
			ctx.moveTo(dx, -rr);
			ctx.quadraticCurveTo(dx + 2.5, 0, dx, rr);
		}
		xs.forEach((dx, i) => (i ? ctx.lineTo(dx, -r(dx) * 0.08) : ctx.moveTo(dx, -r(dx) * 0.08)));
		ctx.stroke();
		ctx.restore();
		// a darker cap on the nose
		ctx.fillStyle = shade;
		ctx.beginPath();
		ctx.ellipse(NOSE - 1.2, 0, 1.6, r(NOSE - 1.6), 0, -Math.PI / 2, Math.PI / 2);
		ctx.fill();

		// the gondola, on two struts
		ctx.strokeStyle = metal;
		ctx.lineWidth = 0.5;
		ctx.beginPath();
		ctx.moveTo(-2, H - 0.6);
		ctx.lineTo(-1, H + 1.6);
		ctx.moveTo(10, H - 1.2);
		ctx.lineTo(9, H + 1.6);
		ctx.stroke();
		ctx.fillStyle = shade;
		ctx.beginPath();
		ctx.moveTo(-6, H + 1.5);
		ctx.lineTo(13, H + 1.5);
		ctx.quadraticCurveTo(15.5, H + 1.5, 14.5, H + 3.8);
		ctx.quadraticCurveTo(13.5, H + 5.4, 11, H + 5.4);
		ctx.lineTo(-4, H + 5.4);
		ctx.quadraticCurveTo(-6.5, H + 5.4, -6, H + 1.5);
		ctx.fill();
		const win = dark > 0.3 ? look.window : far('#dfe6ea', 0.15);
		ctx.fillStyle = win;
		let i = 0;
		for (let wx = -4; wx < 12; wx += 2.6, i++) {
			// surging, the windows blink in a ripple along the gondola
			const blink = surge > 0.05 && Math.sin(t * 9 - i * 1.3) > 0.2 ? 1 - surge * 0.75 : 1;
			ctx.globalAlpha = (dark > 0.3 ? 0.9 : 0.8) * blink;
			ctx.fillRect(wx, H + 2.4, 1.5, 1.4);
		}
		ctx.globalAlpha = 1;

		// an engine pod behind the gondola, its propeller a turning blur
		ctx.fillStyle = metal;
		ctx.beginPath();
		ctx.ellipse(-18, H * 0.9 + 1, 3.2, 1.3, 0, 0, Math.PI * 2);
		ctx.fill();
		// spun up, the blur grows into a disc
		ctx.fillStyle = withAlpha(metal, 0.45 - surge * 0.2);
		ctx.beginPath();
		ctx.ellipse(-21.6, H * 0.9 + 1, 0.5 + surge * 0.5, lerp(2.6 * Math.abs(Math.sin(this.blimp.prop)) + 0.6, 5.6, surge), 0, 0, Math.PI * 2);
		ctx.fill();
		if (surge > 0.05) {
			ctx.strokeStyle = withAlpha(metal, 0.5 * surge);
			ctx.lineWidth = 0.5;
			ctx.beginPath();
			const b = Math.sin(this.blimp.prop * 1.7) * 3.6;
			ctx.moveTo(-21.6, H * 0.9 + 1 - b);
			ctx.lineTo(-21.6, H * 0.9 + 1 + b);
			ctx.stroke();
		}
		ctx.restore();
	}

	drawGlider(ctx: CanvasRenderingContext2D) {
		// circling in a thermal: flat ellipse, slowly gaining height
		const { x, alt, rot, half } = this.gliderAt();
		ctx.save();
		ctx.translate(x, -alt);
		ctx.rotate(rot);
		ctx.fillStyle = mixRgb(0.7);
		ctx.strokeStyle = mixRgb(0.7);
		// canopy: a thick arc, wide when seen from the front, narrow side-on
		ctx.beginPath();
		ctx.moveTo(-half, -17);
		ctx.quadraticCurveTo(0, -27, half, -17);
		ctx.quadraticCurveTo(0, -23.5, -half, -17);
		ctx.fill();
		ctx.lineWidth = 0.4;
		ctx.beginPath();
		ctx.moveTo(-half, -17);
		ctx.lineTo(0, -3);
		ctx.lineTo(half, -17);
		ctx.stroke();
		ctx.beginPath(); // pilot in harness
		ctx.ellipse(0, -1.5, 1.8, 2.6, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}
}
