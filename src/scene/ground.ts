// Ground layer: meadow, cabin, animals and the alpine ranges behind it.
// Drawn in its own coordinates: y = 0 is the top of the ground band,
// y = GROUND_H is the meadow floor (altitude 0).
import { Birds } from './birds';
import { grain } from './planes';
import { WORLD_W, clamp, lerp, look, mixColor, rand, withAlpha, type Poke } from './shared';


// World units: the ridge is 1440 wide and 140 tall, with SKY units of air above it.
export const GROUND_H = 410; // height of the ground scene in world units

const SKY = 270;
const WORLD_H = GROUND_H;
/** the meadow runs on below altitude 0 to the bottom of the page */
const MEADOW_BOTTOM = GROUND_H + 50;

const RIDGE_D =
	'L0 111.7 L24 112.5 L48 112.1 L75 110.7 L106 109.8 L134 108.9 L158 108.9 L193 107.7 L219 107.7 L256 105.9 L284 105.2 L307 104.2 L334 102.4 L358 102.6 L393 102.3 L424 102.4 L452 101.4 L475 99.8 L500 100.1 L529 99.0 L560 98.9 L587 98.0 L620 93.7 L652 90.3 L688 86.9 L714 86.0 L738 84.3 L772 80.8 L802 76.9 L835 74.9 L866 74.4 L893 73.4 L924 70.5 L954 68.5 L991 66.6 L1023 59.1 L1057 53.3 L1094 54.1 L1121 55.7 L1154 56.4 L1183 53.5 L1207 49.0 L1241 46.4 L1267 50.5 L1303 59.0 L1332 62.4 L1369 65.8 L1404 69.0 L1433 70.9 L1440 70.0';
const RIDGE = [...RIDGE_D.matchAll(/L([\d.]+) ([\d.]+)/g)].map((m) => [+m[1], +m[2] + SKY] as const);

const ridgeY = (x: number) => {
	for (let i = 1; i < RIDGE.length; i++) {
		if (x <= RIDGE[i][0]) {
			const [x0, y0] = RIDGE[i - 1];
			const [x1, y1] = RIDGE[i];
			return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
		}
	}
	return RIDGE[RIDGE.length - 1][1];
};

// ---------- static pieces ----------
// ---------- distant ranges ----------
// Layered like an alpine valley, back to front:
//   far  – wide massif filling the centre, snow caps on the high peaks
//   mid  – forested valley slopes falling from both sides into a V
//   near – sheer cliff walls framing the edges, rising out of frame
// Flat paper-cut style: one tone per layer, shadow faces as clean
// polygons (ridge on top, gully on the side), conifer teeth below the
// tree-line. Profiles are hand-authored (x, height) points.
type RangeDef = {
	seed: number; base: number; tone: number; crag: number; smooth: number;
	pts: [number, number][]; shade: number[];
	snow?: number; treeline?: number; mist?: boolean;
};
type Layer = RangeDef & { profile: [number, number][]; faces: [number, number][][]; snowLine: [number, number][]; tex: Texture };

const RANGE_DEFS: RangeDef[] = [
	{
		seed: 7, base: SKY + 80, tone: 0.15, crag: 1.1, smooth: 12, snow: 196, mist: true,
		shade: [330, 470, 720, 905, 1090],
		pts: [[-20, 120], [180, 150], [330, 212], [400, 186], [470, 278], [560, 228], [640, 250], [720, 268], [800, 240], [905, 262], [990, 222], [1090, 214], [1220, 172], [1460, 150]],
	},
	{
		seed: 21, base: SKY + 100, tone: 0.27, crag: 0.55, smooth: 22, treeline: 150,
		shade: [30, 1015],
		pts: [[-20, 265], [140, 248], [300, 200], [450, 128], [580, 58], [650, 22], [700, 28], [770, 92], [870, 172], [975, 212], [1015, 240], [1050, 214], [1150, 226], [1270, 208], [1460, 198]],
	},
	{
		seed: 33, base: SKY + 112, tone: 0.42, crag: 0.6, smooth: 6, treeline: 95,
		shade: [],
		pts: [[-20, 500], [30, 585], [62, 548], [96, 610], [128, 540], [160, 500], [188, 380], [198, 300], [214, 228], [240, 160], [262, 132], [300, 84], [360, 34], [430, -10], [1240, -10], [1290, 52], [1318, 120], [1330, 190], [1342, 300], [1352, 400], [1366, 500], [1392, 570], [1418, 532], [1440, 595], [1470, 520]],
	},
];

function seeded(seed: number) {
	let st = seed;
	return () => ((st = (st * 16807) % 2147483647) / 2147483647);
}
function valueNoise(rnd: () => number) {
	const table = Array.from({ length: 512 }, () => rnd() * 2 - 1);
	return (x: number) => {
		const i = Math.floor(x);
		const f = x - i;
		const u = f * f * (3 - 2 * f);
		return table[i & 511] * (1 - u) + table[(i + 1) & 511] * u;
	};
}

function makeRange(def: RangeDef): Layer {
	const rnd = seeded(def.seed);
	const noise = valueNoise(rnd);
	const maxH = Math.max(...def.pts.map((p) => p[1]));
	const linear = (x: number) => {
		const P = def.pts;
		for (let i = 1; i < P.length; i++) {
			if (x <= P[i][0]) return P[i - 1][1] + ((P[i][1] - P[i - 1][1]) * (x - P[i - 1][0])) / (P[i][0] - P[i - 1][0]);
		}
		return P[P.length - 1][1];
	};
	const heightAt = (x: number) => {
		let smooth = 0;
		for (let o = -2; o <= 2; o++) smooth += linear(x + (o * def.smooth) / 2);
		smooth /= 5;
		if (smooth <= 0) return smooth;
		// crags grow with altitude
		const alt = Math.pow(smooth / maxH, 0.8);
		const crag = (1 - Math.abs(noise(x / 60))) * 12 + (1 - Math.abs(noise(x / 21 + 40))) * 5 - 8.5;
		let h = smooth + crag * alt * def.crag;
		// conifer teeth below the tree-line
		if (def.treeline) {
			const w = Math.min(1, Math.max(0, (def.treeline - smooth) / 25));
			const period = 6.5 + noise(x / 30 + 200) * 1.5;
			const tri = 1 - Math.abs(((x / period) % 1) * 2 - 1);
			h += tri * (3.2 + noise(x / 4 + 300) * 1.4) * w;
		}
		return h;
	};
	const yAt = (x: number) => def.base - heightAt(x);
	const profile: [number, number][] = [];
	for (let x = -20; x <= WORLD_W + 20; x += 1.5) profile.push([x, yAt(x)]);

	// shadow faces: summit → along the ridge to the next col → down a
	// gully → back up a jagged spine to the summit
	const summits = def.shade.map((px) => {
		let sx = px, sy = Infinity;
		for (let x = px - 30; x <= px + 30; x += 1.5) if (yAt(x) < sy) { sy = yAt(x); sx = x; }
		return [sx, sy] as const;
	});
	const faces: [number, number][][] = [];
	summits.forEach(([sx, sy], i) => {
		const nx = summits[i + 1]?.[0] ?? WORLD_W + 40;
		let vx = nx, vy = -Infinity;
		for (let x = sx; x <= nx; x += 1.5) if (yAt(x) > vy) { vy = yAt(x); vx = x; }
		const bottom = def.base + 20;
		const depth = bottom - sy;
		const spineEnd = sx + depth * 0.32;
		const face: [number, number][] = [];
		for (let x = sx; x <= vx; x += 1.5) face.push([x, yAt(x)]);
		// gully from the col down towards the spine's foot
		const gullyEnd = Math.max(spineEnd + 8, vx - (bottom - vy) * 0.25);
		for (let j = 1; j <= 10; j++) {
			const u = j / 10;
			face.push([lerp(vx, gullyEnd, u) + (rnd() - 0.5) * 4, lerp(vy, bottom, u)]);
		}
		// spine back up, jagged
		for (let j = 10; j >= 0; j--) {
			const u = j / 10;
			face.push([lerp(sx, spineEnd, u) + (j > 0 && j < 10 ? (rnd() - 0.4) * 5 : 0), lerp(sy, bottom, u)]);
		}
		faces.push(face);
	});

	// snow: caps on the high ground, with long tongues down the gullies
	const snowLine: [number, number][] = [];
	if (def.snow) {
		const sn = valueNoise(seeded(def.seed + 5));
		for (let x = -20; x <= WORLD_W + 20; x += 2) {
			const tongue = Math.pow(Math.max(0, sn(x / 14)), 1.6) * 46 + Math.max(0, sn(x / 4.5 + 20)) * 5;
			snowLine.push([x, def.base - def.snow + tongue]);
		}
	}
	return { ...def, profile, faces, snowLine, tex: makeTexture(def, yAt, heightAt, rnd, noise, faces) };
}

/**
 * Texture that gives the ranges their size, after the way painted mountains
 * are built up: ridges run down from the crest and branch as they fall, each
 * with a wedge of shadow on the side away from the light and a lit edge on
 * the other; forest is stippled below the tree-line. All of it is static, so
 * it's built once as paths and only filled each frame.
 */
function makeTexture(
	def: RangeDef,
	yAt: (x: number) => number,
	heightAt: (x: number) => number,
	rnd: () => number,
	noise: (x: number) => number,
	faces: [number, number][][],
) {
	const near = def.seed === 33;
	const far = def.seed === 7;
	const foot = def.base + 30;
	// the cliffs rise far out of frame; nothing above this is ever seen
	const topAt = (x: number) => Math.max(yAt(x), -200);

	// [0] has its shadow on the left of each ridge and its lit edge on the right, [1] the reverse
	// every shadow on the range, the big faces included, as polygons; they're
	// merged into one shape below so overlaps don't darken twice
	const shadows: [number, number][][][] = [[...faces], [...faces]];
	const lit = [new Path2D(), new Path2D()];
	const ridge = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
		const pts: { x: number; y: number; u: number }[] = [];
		const seed = x * 0.37 + depth * 11;
		for (let j = 0, px = x, py = y; j <= 12; j++) {
			const u = j / 12;
			pts.push({ x: px, y: py, u });
			const a = ang + noise(seed + u * 2.5) * 0.35;
			px += (Math.sin(a) * len) / 12;
			py += (Math.cos(a) * len) / 12;
		}
		// the shadow spreads as the ridge falls, then closes in at its foot
		const spread = (u: number) => w * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(1, u * 0.75 + 0.05)));
		([-1, 1] as const).forEach((side, k) => {
			const sh: [number, number][] = pts.map((p) => [p.x, p.y]);
			for (let j = pts.length - 1; j > 0; j--) {
				const p = pts[j];
				sh.push([p.x + side * spread(p.u) * (1 + noise(seed + 40 + p.u * 4) * 0.25), p.y + spread(p.u) * 0.35]);
			}
			shadows[k].push(sh);
			// lit edge: a thin sliver along the other side, fading out down the ridge
			const lw = (u: number) => (0.6 + w * 0.09) * (1 - u * 0.85);
			const lt = lit[k];
			lt.moveTo(pts[0].x, pts[0].y);
			for (const p of pts.slice(0, 10)) lt.lineTo(p.x, p.y);
			for (let j = 9; j >= 0; j--) lt.lineTo(pts[j].x - side * lw(pts[j].u), pts[j].y);
			lt.closePath();
		});
		// branches peel off to either side, smaller each time
		if (depth < 1) {
			for (const [u, s] of [[0.28 + rnd() * 0.1, rnd() < 0.5 ? -1 : 1], [0.55 + rnd() * 0.1, 0]] as const) {
				const p = pts[Math.round(u * 12)];
				const dir = s || (rnd() < 0.5 ? -1 : 1);
				if (rnd() < 0.7) ridge(p.x, p.y, ang + dir * (0.3 + rnd() * 0.25), len * (0.4 + rnd() * 0.2), w * 0.55, depth + 1);
			}
		}
	};
	const [step, wid] = far ? [[55, 100], [18, 34]] : near ? [[80, 140], [36, 64]] : [[70, 120], [26, 48]];
	for (let x = -20 + rnd() * step[0]; x <= WORLD_W + 20; x += lerp(step[0], step[1], rnd())) {
		const h = heightAt(x);
		if (h < 40) continue;
		const m = (yAt(x + 6) - yAt(x - 6)) / 12; // > 0: the crest falls away to the right
		// down the fall line: straight down on a flat crest or a sheer wall,
		// leaning with the slope on the flanks
		const fall = Math.atan2(Math.sign(m), Math.abs(m) || 1e-6);
		const ang = fall * 0.4 * Math.min(1, Math.abs(m) * 1.6) + (rnd() - 0.5) * 0.25;
		const len = near ? 140 + rnd() * 200 : Math.min(foot - yAt(x), h * (0.45 + rnd() * 0.4));
		ridge(x, topAt(x) + 1, ang, len, lerp(wid[0], wid[1], rnd()), 0);
	}

	// forest below the tree-line: tiny conifers in stands, bigger towards the valley
	const forest = new Path2D();
	const forestLit = new Path2D();
	if (def.treeline) {
		const n = near ? 6000 : 11000;
		for (let j = 0; j < n; j++) {
			const x = rnd() * (WORLD_W + 40) - 20;
			const ty = topAt(x);
			const y = lerp(ty + 2, foot, Math.pow(rnd(), 0.8));
			if (def.base - y > def.treeline + 15 + noise(x / 40 + 9) * 30) continue;
			if (noise(x / 55 + y / 30 + 77) < -0.35) continue; // clearings
			const s = (near ? 4.6 : 3.1) * (0.7 + rnd() * 0.6) * (1 + (y - ty) / 260);
			forest.moveTo(x - s * 0.45, y);
			forest.lineTo(x, y - s * 1.6);
			forest.lineTo(x + s * 0.45, y);
			forest.closePath();
			if (rnd() < 0.4) {
				forestLit.moveTo(x - s * 0.4, y - s * 0.1);
				forestLit.lineTo(x - s * 0.05, y - s * 1.45);
				forestLit.lineTo(x - s * 0.05, y - s * 0.1);
				forestLit.closePath();
			}
		}
	}

	// one shape per light side: with every polygon wound the same way, the
	// nonzero fill takes their union, so overlapping shadows stay one even tone
	const shade = shadows.map((polys) => {
		const path = new Path2D();
		for (const poly of polys) {
			let area = 0;
			poly.forEach(([x0, y0], j) => {
				const [x1, y1] = poly[(j + 1) % poly.length];
				area += x0 * y1 - x1 * y0;
			});
			const pts = area < 0 ? [...poly].reverse() : poly;
			pts.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)));
			path.closePath();
		}
		return path;
	});

	// highest point of the range, for the light gradient over its body
	let minY = Infinity;
	for (let x = -20; x <= WORLD_W + 20; x += 6) minY = Math.min(minY, yAt(x));
	return { shade, lit, forest, forestLit, minY };
}
type Texture = ReturnType<typeof makeTexture>;
const RANGES = RANGE_DEFS.map(makeRange);


// ---------- fog ----------
// Soft banks lying in the valley: one set behind each nearer layer (so each
// range rises out of the fog in front of the one behind), then thin mist low
// over the meadow. Each bank is a long, soft ellipse; they drift with the wind.
const FOG_SETS = [
	{ y: 262, n: 9, w: [240, 460], h: [34, 60], a: 0.8 }, // across the foot of the massif
	{ y: 300, n: 9, w: [260, 480], h: [36, 62], a: 0.85 }, // over the forested slopes, pooled in the valley
	{ y: 360, n: 9, w: [280, 540], h: [30, 52], a: 0.7 }, // in front of the cliffs, behind the meadow
	{ y: 412, n: 10, w: [300, 560], h: [14, 26], a: 0.35 }, // ground mist over the meadow
].map((set, k) => {
	let st = 31 + k * 17;
	const rnd = () => ((st = (st * 16807) % 2147483647) / 2147483647);
	return Array.from({ length: set.n }, (_, i) => ({
		x: ((i + rnd() * 0.8) / set.n) * (WORLD_W + 400) - 200,
		y: set.y + (rnd() - 0.5) * 16,
		w: set.w[0] + rnd() * (set.w[1] - set.w[0]),
		h: set.h[0] + rnd() * (set.h[1] - set.h[0]),
		a: set.a * (0.6 + rnd() * 0.4),
		speed: 2 + rnd() * 3,
	}));
});

function drawFog(ctx: CanvasRenderingContext2D, k: number, t: number) {
	const fog = look.fog;
	if (!fog || fog.alpha < 0.01) return;
	const span = WORLD_W + 600;
	for (const b of FOG_SETS[k]) {
		const x = ((((b.x + t * b.speed + 300) % span) + span) % span) - 300;
		ctx.save();
		ctx.translate(x, b.y);
		ctx.scale(b.w / 2, b.h / 2);
		const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
		g.addColorStop(0, fog.color);
		g.addColorStop(0.55, fog.color + 'aa');
		g.addColorStop(1, fog.color + '00');
		ctx.globalAlpha = fog.alpha * b.a;
		ctx.fillStyle = g;
		ctx.fillRect(-1, -1, 2, 2);
		ctx.restore();
	}
	ctx.globalAlpha = 1;
}

function drawTexture(ctx: CanvasRenderingContext2D, r: Layer, i: number) {
	const tex = r.tex;
	// shadow falls on the side of each ridge away from the light
	const k = (look.light ?? -1) < 0 ? 1 : 0;
	// lit edges first, so where one runs into a neighbour's shadow it's covered
	ctx.fillStyle = look.range(i, 0.3);
	ctx.globalAlpha = 0.3;
	ctx.fill(tex.lit[k]);
	ctx.globalAlpha = 1;
	ctx.fillStyle = look.shadow;
	ctx.fill(tex.shade[k]);
	ctx.fill(tex.forest);
	ctx.fill(tex.forest);
	ctx.fillStyle = look.range(i, 0.12);
	ctx.globalAlpha = 0.6;
	ctx.fill(tex.forestLit);
	// grain, so the rock reads as a painted surface rather than flat colour
	const pat = ctx.createPattern(grain(), 'repeat')!;
	pat.setTransform(new DOMMatrix().scale(1 / ctx.getTransform().a));
	ctx.fillStyle = pat;
	ctx.globalAlpha = 0.05;
	ctx.fillRect(-20, tex.minY, WORLD_W + 40, r.base + 40 - tex.minY);
	ctx.globalAlpha = 1;
}

/**
 * afterLayer runs twice per range: first clipped to the range (for things
 * painted on its face), then unclipped (for things standing out from it)
 */
function drawRanges(ctx: CanvasRenderingContext2D, shift: (i: number) => number, afterLayer: (r: Layer, clipped: boolean) => void, t = 0) {
	RANGES.forEach((r, i) => {
		ctx.save();
		ctx.translate(0, shift(i));
		if (i > 0) drawFog(ctx, i - 1, t);
		// aerial perspective: mist pools in the valley in front of what's behind
		if (look.haze) {
			const g = ctx.createLinearGradient(0, r.base + 40, 0, r.base - 320);
			g.addColorStop(0, look.haze.color);
			g.addColorStop(1, look.haze.color + '00');
			ctx.globalAlpha = look.haze.alpha[i];
			ctx.fillStyle = g;
			ctx.fillRect(-20, r.base - 330, WORLD_W + 40, WORLD_H + 600);
			ctx.globalAlpha = 1;
		}
		ctx.beginPath();
		ctx.moveTo(-20, WORLD_H + 600);
		for (const [x, y] of r.profile) ctx.lineTo(x, y);
		ctx.lineTo(WORLD_W + 20, WORLD_H + 600);
		ctx.closePath();
		ctx.fillStyle = look.range(i, 0);
		ctx.fill();
		ctx.save();
		ctx.clip();
		const tex = r.tex;
		// light falls on the heights: the summits a touch brighter than the foot
		const body = ctx.createLinearGradient(0, tex.minY, 0, r.base + 30);
		body.addColorStop(0, withAlpha(look.range(i, 0.16), 0.5));
		body.addColorStop(1, withAlpha(look.range(i, 0.16), 0));
		ctx.fillStyle = body;
		ctx.fillRect(-20, tex.minY, WORLD_W + 40, r.base + 30 - tex.minY);

		if (r.snowLine.length) {
			ctx.fillStyle = look.range(i, 0.3);
			ctx.beginPath();
			ctx.moveTo(-20, -10);
			for (const [x, y] of r.snowLine) ctx.lineTo(x, y);
			ctx.lineTo(WORLD_W + 20, -10);
			ctx.closePath();
			ctx.fill();
		}

		// shadows (drawn with the texture) darken rock and snow alike
		drawTexture(ctx, r, i);
		afterLayer(r, true);
		ctx.restore();
		afterLayer(r, false);
		ctx.restore();
	});
}

// firs along the far crest of the meadow, in small stands
const TREES = [
	[1012, 40], [1034, 30], [1052, 35], [1070, 27], [1262, 42], [1282, 32], [1302, 37], [1322, 28], [912, 34], [1346, 30], [1366, 24],
] as const;

// A nearer, lower knoll (a small rounded hill) in the meadow, in front of the
// crest: it steps the ground down towards the viewer, and the trees on it are
// drawn bigger. A soft hump: its x range, and the x and height (y) of its top.
const KNOLLS = [
	{ x0: 760, x1: 1520, peak: 1240, top: 382 },
];
const knollY = (k: (typeof KNOLLS)[number], x: number) => {
	const u = x < k.peak ? (k.peak - x) / (k.peak - k.x0) : (x - k.peak) / (k.x1 - k.peak);
	if (u >= 1) return Infinity;
	const hump = Math.pow((Math.cos(Math.PI * u) + 1) / 2, 0.7);
	return MEADOW_BOTTOM + 10 - (MEADOW_BOTTOM + 10 - k.top) * hump + Math.sin(x * 0.02 + k.peak) * 1.5 * hump;
};
/** trees on the knoll: [knoll, x, height] */
const NEAR_TREES = [
	[0, 1066, 78], [0, 1094, 60], [0, 1370, 100], [0, 1404, 82], [0, 1430, 64],
] as const;
/** a broad, round-headed tree on the right knoll: [x, height] */
const OAK = [985, 66] as const;
// drawn in its own small units, then scaled up by s so it sits right next to
// the people (about 17 tall) and the trees
const CABIN = { x: 1150, w: 18, h: 8.5, roof: 7.5, s: 2 };
// a little blue police box, peeking out from behind the cabin's right end
const TARDIS = { x: 1172, w: 10, h: 22 };
/** how long it takes to leave, to be away, and to fade back in (seconds) */
const TRIP = { leave: 2.6, away: 0.9, arrive: 1.8 };

// flowers scattered over the meadow, denser and bigger towards the viewer
const FLOWERS = (() => {
	const rnd = (() => { let st = 99; return () => ((st = (st * 16807) % 2147483647) / 2147483647); })();
	// patches of one colour, plus a sparse scatter between them
	const out: { x: number; y: number; r: number; c: number }[] = [];
	for (let p = 0; p < 110; p++) {
		const cx = rnd() * WORLD_W;
		const near = Math.pow(rnd(), 0.7); // 0 at the crest, 1 at the page bottom
		const c = Math.floor(rnd() * 64);
		const n = 4 + Math.floor(rnd() * 10);
		for (let k = 0; k < n; k++) {
			const x = cx + (rnd() - 0.5) * (20 + near * 60);
			const u = Math.min(1, Math.max(0, near + (rnd() - 0.5) * 0.08));
			const top = ridgeY(x) + 3;
			out.push({ x, y: lerp(top, MEADOW_BOTTOM, u), r: 0.4 + u * 1.8 * (0.6 + rnd() * 0.6), c: rnd() < 0.85 ? c : Math.floor(rnd() * 64) });
		}
	}
	return out;
})();

// tufts of grass over the meadow, growing from specks on the crest to clumps
// near the viewer, so the ground reads as receding
const TUFTS = (() => {
	const rnd = (() => { let st = 777; return () => ((st = (st * 16807) % 2147483647) / 2147483647); })();
	const dark = new Path2D();
	const light = new Path2D();
	for (let i = 0; i < 2600; i++) {
		const x = rnd() * (WORLD_W + 20) - 10;
		const u = Math.pow(rnd(), 1.3);
		const y = lerp(ridgeY(x) + 3, MEADOW_BOTTOM, u);
		const h = 0.8 + u * 4.5 * (0.6 + rnd() * 0.6);
		const path = rnd() < 0.7 ? dark : light;
		// three blades fanning out from one root
		for (const lean of [-0.5, 0, 0.45]) {
			const w = h * 0.09 + 0.15;
			path.moveTo(x - w, y);
			path.lineTo(x + lean * h * 0.6, y - h * (lean ? 0.8 : 1));
			path.lineTo(x + w, y);
			path.closePath();
		}
	}
	return { dark, light };
})();

// tall grass along the very bottom of the page, framing the view
const GRASS = (() => {
	const rnd = (() => { let st = 4242; return () => ((st = (st * 16807) % 2147483647) / 2147483647); })();
	const noise = valueNoise(rnd);
	const out: { x: number; h: number; w: number; lean: number; ph: number; light: boolean }[] = [];
	for (let x = -10; x < WORLD_W + 10; x += 1.6 + rnd() * 2.2) {
		// clumps: tall where the noise is high, short stubble between
		const clump = Math.max(0, noise(x / 40) * 0.5 + 0.5);
		const h = 6 + Math.pow(clump, 1.4) * 52 * (0.5 + rnd() * 0.7);
		out.push({ x, h, w: 0.7 + rnd() * 0.8, lean: (rnd() - 0.35) * h * 0.5, ph: rnd() * 6.28, light: rnd() < 0.3 });
	}
	// light blades drawn first, so the dark ones stand in front
	return out.sort((a, b) => +b.light - +a.light);
})();

/** a gust: a ring of wind running outward from x along the grass, age in seconds */
type Gust = { x: number; age: number };
const GUST = { speed: 170, width: 34, life: 3.2 };
/** how far a gust pushes the grass at x: outward from where it started, fading as it spreads */
const gustPush = (gusts: Gust[], x: number) => {
	let push = 0;
	for (const g of gusts) {
		const d = x - g.x;
		const k = (Math.abs(d) - g.age * GUST.speed) / GUST.width;
		if (k <= -1 || k >= 1) continue;
		const c = Math.cos((k * Math.PI) / 2);
		push += Math.sign(d || 1) * c * c * Math.exp(-g.age * 0.9) * Math.exp(-Math.abs(d) / 600);
	}
	return push;
};

function drawGrass(ctx: CanvasRenderingContext2D, t: number, wind: number, gusts: Gust[] = []) {
	if (!look.grass) return;
	const base = MEADOW_BOTTOM + 2;
	for (const light of [true, false]) {
		ctx.fillStyle = look.grass[light ? 1 : 0];
		ctx.beginPath();
		for (const b of GRASS) {
			if (b.light !== light) continue;
			const gust = gusts.length ? gustPush(gusts, b.x) * 0.55 : 0;
			const sway = (Math.sin(t * 1.3 + b.x * 0.03 + b.ph * 0.3) * 0.6 + wind * 0.8 + gust) * b.h * 0.18 + gust * b.h * 0.12;
			const tipX = b.x + b.lean + sway;
			const tipY = base - b.h;
			const midX = b.x + (b.lean + sway) * 0.35;
			const midY = base - b.h * 0.55;
			ctx.moveTo(b.x - b.w, base);
			ctx.quadraticCurveTo(midX - b.w * 0.6, midY, tipX, tipY);
			ctx.quadraticCurveTo(midX + b.w * 0.6, midY, b.x + b.w, base);
		}
		ctx.fill();
	}
}

/**
 * the knolls: a flat, touch richer green than the meadow behind (nearer,
 * less air in front of them), a lit rim along the top, and a band of shade in the
 * meadow just behind, so each one stands clear of the ground beyond
 */
function drawKnolls(ctx: CanvasRenderingContext2D) {
	for (const k of KNOLLS) {
		const path = new Path2D();
		path.moveTo(k.x0, MEADOW_BOTTOM + 10);
		for (let x = k.x0; x <= k.x1; x += 4) path.lineTo(x, Math.min(MEADOW_BOTTOM + 10, knollY(k, x)));
		path.lineTo(k.x1, MEADOW_BOTTOM + 10);
		path.closePath();
		// shade cast back onto the meadow behind the top
		ctx.save();
		ctx.translate(0, -4);
		ctx.fillStyle = look.shadow;
		ctx.globalAlpha = 0.6;
		ctx.fill(path);
		ctx.restore();
		// one flat, slightly richer green: it's nearer, with less air in front
		ctx.fillStyle = mixColor(look.meadow[0], look.meadow[1], 0.75);
		ctx.fill(path);
		drawPatches(ctx, KNOLL_PATCHES, path);
		// lit rim along the top
		ctx.save();
		ctx.clip(path);
		ctx.strokeStyle = highlight();
		ctx.globalAlpha = 0.5 * (1 - darkness() * 0.6);
		ctx.lineWidth = 2.4;
		ctx.beginPath();
		for (let x = k.x0; x <= k.x1; x += 4) {
			const y = knollY(k, x);
			if (y < MEADOW_BOTTOM + 8) ctx.lineTo(x, y);
		}
		ctx.stroke();
		ctx.restore();
	}
}

/** the crest of the meadow catching the light */
function drawMeadowForm(ctx: CanvasRenderingContext2D) {
	const lit = 1 - darkness() * 0.6;
	ctx.save();
	ctx.beginPath();
	ctx.moveTo(0, MEADOW_BOTTOM + 4);
	for (const [x, y] of RIDGE) ctx.lineTo(x, y);
	ctx.lineTo(WORLD_W, MEADOW_BOTTOM + 4);
	ctx.closePath();
	ctx.clip();
	// a lit edge along the crest, so the meadow stands off the mountains
	ctx.strokeStyle = highlight();
	ctx.globalAlpha = 0.5 * lit;
	ctx.lineWidth = 2.6;
	ctx.beginPath();
	for (const [x, y] of RIDGE) ctx.lineTo(x, y);
	ctx.stroke();
	ctx.globalAlpha = 1;
	ctx.restore();
}

// Patches of warmer and cooler green, the way grass is painted: broad, soft-
// edged, irregular, and squashed flatter and smaller with distance.
type Patches = { light: Path2D; deep: Path2D };
function makePatches(seed: number, n: number, at: (rnd: () => number) => { x: number; y: number; u: number } | null): Patches {
	let st = seed;
	const rnd = () => (st = (st * 16807) % 2147483647) / 2147483647;
	const light = new Path2D();
	const deep = new Path2D();
	for (let i = 0; i < n; i++) {
		const p = at(rnd);
		if (!p) continue;
		const w = 14 + p.u * 110 * (0.5 + rnd());
		const hgt = w * (0.1 + p.u * 0.08);
		const path = rnd() < 0.5 ? light : deep;
		const ph = rnd() * (Math.PI * 2);
		const k = 24;
		for (let j = 0; j <= k; j++) {
			const a = (j / k) * (Math.PI * 2);
			// a wobbly outline, so no two patches are the same shape
			const r = 1 + 0.18 * Math.sin(a * 3 + ph) + 0.1 * Math.sin(a * 5 + ph * 2);
			const px = p.x + Math.cos(a) * w * r;
			const py = p.y + Math.sin(a) * hgt * r;
			if (j) path.lineTo(px, py);
			else path.moveTo(px, py);
		}
		path.closePath();
	}
	return { light, deep };
}
const MEADOW_PATCHES = makePatches(5150, 220, (rnd) => {
	const x = rnd() * (WORLD_W + 200) - 100;
	const u = Math.pow(rnd(), 1.2);
	return { x, y: lerp(ridgeY(x) + 4, MEADOW_BOTTOM, u), u };
});
const KNOLL_PATCHES = makePatches(8282, 90, (rnd) => {
	const k = KNOLLS[0];
	const x = lerp(k.x0, k.x1, rnd());
	const top = knollY(k, x);
	if (!isFinite(top)) return null;
	const u = 0.5 + rnd() * 0.5;
	return { x, y: lerp(top + 3, MEADOW_BOTTOM + 6, rnd()), u };
});
function drawPatches(ctx: CanvasRenderingContext2D, p: Patches, clip: Path2D) {
	ctx.save();
	ctx.clip(clip);
	ctx.globalAlpha = 0.22 * (1 - darkness() * 0.5);
	ctx.fillStyle = highlight();
	ctx.fill(p.light);
	ctx.globalAlpha = 0.35;
	ctx.fillStyle = look.shadow;
	ctx.fill(p.deep);
	ctx.restore();
}

let MEADOW_P: Path2D | null = null;
const MEADOW_PATH = () => {
	if (MEADOW_P) return MEADOW_P;
	const p = new Path2D();
	p.moveTo(0, MEADOW_BOTTOM + 4);
	for (const [x, y] of RIDGE) p.lineTo(x, y);
	p.lineTo(WORLD_W, MEADOW_BOTTOM + 4);
	p.closePath();
	return (MEADOW_P = p);
};

function drawRidge(ctx: CanvasRenderingContext2D) {
	const top = Math.min(...RIDGE.map((p) => p[1]));
	const g = ctx.createLinearGradient(0, top, 0, MEADOW_BOTTOM);
	g.addColorStop(0, look.meadow[0]);
	g.addColorStop(1, look.meadow[1]);
	ctx.fillStyle = g;
	ctx.beginPath();
	ctx.moveTo(0, MEADOW_BOTTOM + 4);
	for (const [x, y] of RIDGE) ctx.lineTo(x, y);
	ctx.lineTo(WORLD_W, MEADOW_BOTTOM + 4);
	ctx.closePath();
	ctx.fill();
	drawPatches(ctx, MEADOW_PATCHES, MEADOW_PATH());
	drawMeadowForm(ctx);
	drawKnolls(ctx);
	ctx.fillStyle = mixColor(look.meadow[1], look.ink, 0.2);
	ctx.globalAlpha = 0.35;
	ctx.fill(TUFTS.dark);
	ctx.fillStyle = highlight();
	ctx.globalAlpha = 0.35 * (1 - darkness() * 0.6);
	ctx.fill(TUFTS.light);
	ctx.globalAlpha = 1;

	if (look.flowers) {
		const fl = look.flowers;
		for (let k = 0; k < fl.length; k++) {
			ctx.fillStyle = fl[k];
			ctx.beginPath();
			for (const f of FLOWERS) {
				if (f.c % fl.length !== k) continue;
				ctx.moveTo(f.x + f.r, f.y);
				ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
			}
			ctx.fill();
		}
	}

}

// ---------- lighting for the small things on the meadow ----------
/** which side is away from the light: 1 = right, -1 = left */
const away = () => ((look.light ?? -1) < 0 ? 1 : -1);
/** how dark it is: 0 by day … 1 at night (the stars come out with it) */
const darkness = () => look.stars ?? 0;
/** a highlight colour for lit edges, from the light grass blades */
const highlight = () => (look.grass ? look.grass[1] : look.meadow[0]);

/** soft shadow cast on the grass, stretched away from the light */
function groundShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
	ctx.fillStyle = look.shadow;
	ctx.beginPath();
	ctx.ellipse(x + away() * w * 0.35, y + 0.4, w * 0.75, Math.max(0.8, w * 0.14), 0, 0, Math.PI * 2);
	ctx.fill();
}

// ---------- paint ----------
// Everything in the foreground is painted flat, the way a 2D background
// painting is: a base colour, a few hard-edged shapes of shade and light, and
// marks that belong to the thing itself (patches in the grass, curls in the
// wool, tiles on the roof) rather than a texture laid over the top.
const TAU = Math.PI * 2;
/** a steady pseudo-random number for (a, b), so painted marks don't jitter */
const hash = (a: number, b: number) => {
	const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
	return v - Math.floor(v);
};
/** the lighter tone a colour takes where the light catches it (by default the grass's light) */
const lightOf = (c: string, k = 0.3, tint = highlight()) => mixColor(c, tint, k * (1 - darkness() * 0.7));
/**
 * the deeper tone of a colour in shade: the scene's shadow laid over it,
 * k times as strongly, as a solid colour rather than a translucent wash
 */
const shadeOf = (c: string, k = 1) => {
	const m = look.shadow.match(/rgba?\(([^)]+)\)/);
	if (!m) return mixColor(c, look.shadow, 0.3 * k);
	const [r, g, b, a = 1] = m[1].split(',').map(Number);
	return mixColor(c, `rgb(${r},${g},${b})`, Math.min(0.9, a * k));
};

// ---------- trees, painted in brush dabs ----------
// Foliage is built the way a painter blocks in a tree: a dark mass, then
// short flat dabs of a mid tone (the halftone), then light dabs where the
// clumps turn to the sun, and a few brighter ones on the very tops. Each
// dab's tone comes from where it sits on the clump relative to the light, so
// the turn from shade to light is made of dabs rather than a gradient, and
// dabs sticking out past the silhouette break up its edge.
type Foliage = { base: Path2D; tones: [Path2D, Path2D, Path2D, Path2D] };
const FOLIAGE = new Map<string, Foliage>();

/**
 * one flat brush mark, `len` along `ang`: a needle tapers to a point at its
 * head (conifer branches), a leaf dab is a rounded, slightly ragged blob
 */
function dab(p: Path2D, x: number, y: number, len: number, wid: number, ang: number, rnd: () => number, needle = false) {
	const c = Math.cos(ang);
	const s = Math.sin(ang);
	const w = wid / 2;
	const pts = needle
		? [[-len / 2, -w * 0.8], [len * 0.1, -w], [len / 2, (rnd() - 0.5) * w * 0.4], [len * 0.1, w], [-len / 2, w * 0.7]]
		: [
				[-len / 2, -w * (0.3 + rnd() * 0.3)],
				[-len * 0.2, -w * (0.85 + rnd() * 0.3)],
				[len * 0.25, -w],
				[len / 2, -w * (0.1 + rnd() * 0.3)],
				[len * 0.35, w * (0.7 + rnd() * 0.3)],
				[-len * 0.25, w],
			];
	pts.forEach(([a, b], i) => (i ? p.lineTo(x + a * c - b * s, y + a * s + b * c) : p.moveTo(x + a * c - b * s, y + a * s + b * c)));
	p.closePath();
}

/** light falling on a surface facing (nx, ny, nz), from the side the light is on */
function lambert(nx: number, ny: number, nz: number, d: number) {
	const L = [-d * 0.55, -0.75, 0.38];
	const m = Math.hypot(L[0], L[1], L[2]);
	return (nx * L[0] + ny * L[1] + nz * L[2]) / m;
}
/** which of the four tones a dab takes */
const toneOf = (v: number) => (v < 0.12 ? 0 : v < 0.45 ? 1 : v < 0.72 ? 2 : 3);

/** paint the foliage, built once per tree (and per side the light is on), in the tree's own units */
function drawFoliage(ctx: CanvasRenderingContext2D, f: Foliage, x: number, base: number, h: number, sway: number) {
	ctx.save();
	ctx.translate(x, base);
	// lean with the wind: the top moves, the foot stays put
	ctx.transform(1, 0, -sway / h, 1, 0, 0);
	const g = look.trees;
	// light tones lean towards the sunlit meadow, so they stay rich and green
	const sun = look.meadow[0];
	const tones = [shadeOf(g, 2.2), g, lightOf(g, 0.55, sun), lightOf(sun, 0.35, mixColor(highlight(), '#f4eca0', 0.3))];
	ctx.fillStyle = tones[0];
	ctx.fill(f.base);
	f.tones.forEach((p, i) => {
		ctx.fillStyle = tones[i];
		ctx.fill(p);
	});
	ctx.restore();
}

const CONIFER_TIERS = 4;
function coniferTier(h: number, k: number) {
	const u0 = k / CONIFER_TIERS; // 0 at the bottom tier
	return { bottom: -h * (0.12 + u0 * 0.62), top: -h * (0.5 + u0 * 0.5) - h * 0.08, w: h * (0.36 - u0 * 0.2) };
}

function coniferFoliage(x: number, h: number, d: number): Foliage {
	const key = `c${x}|${h}|${d}`;
	const hit = FOLIAGE.get(key);
	if (hit) return hit;
	const rnd = seeded(Math.floor(x * 977 + h * 131) + 1);
	const base = new Path2D();
	const tones: Foliage['tones'] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
	for (let k = 0; k < CONIFER_TIERS; k++) {
		const { bottom, top, w } = coniferTier(h, k);
		// the dark mass: the tier with a drooping, toothed skirt
		base.moveTo(0, top);
		base.lineTo(-w * 0.95, bottom);
		for (let j = 0; j <= 8; j++) {
			const u = -0.95 + (1.9 * j) / 8;
			base.lineTo(u * w, bottom - (1 - u * u) * h * 0.03 + (j % 2 ? -h * 0.03 : 0));
		}
		base.closePath();
		// dabs: drooping branch strokes, angled out and down from the trunk
		const n = Math.round(((w * (bottom - top)) / Math.max(1.8, h * 0.04) ** 2) * 1.8);
		for (let i = 0; i < n; i++) {
			const v = Math.sqrt(rnd()); // 0 at the tip of the tier, 1 at its skirt
			const xn = (rnd() * 2 - 1) * 1.04;
			const px = xn * w * v;
			const py = top + v * (bottom - top) - (1 - xn * xn) * h * 0.02 * v;
			// lit on the side towards the light and on the upper faces of the
			// branches; dark tucked in under the tier above and near the trunk
			const light =
				0.16 + -d * xn * 0.35 + (v - 0.55) * 0.5 + (Math.abs(xn) - 0.4) * 0.2 + (k / CONIFER_TIERS) * 0.12 + (rnd() - 0.5) * 0.2;
			const len = Math.max(1.4, h * (0.045 + rnd() * 0.035));
			const ang = (xn >= 0 ? 0.5 : Math.PI - 0.5) + (rnd() - 0.5) * 0.5;
			dab(tones[toneOf(light)], px, py, len, len * (0.26 + rnd() * 0.12), ang, rnd, true);
		}
	}
	const f = { base, tones };
	FOLIAGE.set(key, f);
	return f;
}

const OAK_CLUMPS = [[-0.34, 0.1, 0.24], [0.32, 0.12, 0.25], [0, -0.12, 0.3], [-0.2, -0.24, 0.22], [0.22, -0.22, 0.22], [0, 0.16, 0.26], [-0.44, -0.04, 0.17], [0.46, -0.02, 0.17]];

function oakFoliage(x: number, h: number, d: number): Foliage {
	const key = `o${x}|${h}|${d}`;
	const hit = FOLIAGE.get(key);
	if (hit) return hit;
	const rnd = seeded(Math.floor(x * 613 + h * 71) + 1);
	const cy = -h * 0.7;
	const base = new Path2D();
	for (const [ox, oy, r] of OAK_CLUMPS) {
		base.moveTo(ox * h + r * h * 0.72, cy + oy * h);
		base.arc(ox * h, cy + oy * h, r * h * 0.72, 0, Math.PI * 2);
	}
	const tones: Foliage['tones'] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
	const weights = OAK_CLUMPS.map(([, , r]) => r * r);
	const total = weights.reduce((a, b) => a + b, 0);
	const n = Math.round(h * 7);
	for (let i = 0; i < n; i++) {
		// pick a clump, by size, and a spot on it
		let pick = rnd() * total;
		let c = 0;
		while (pick > weights[c]) pick -= weights[c++];
		const [ox, oy, r] = OAK_CLUMPS[c];
		const a = rnd() * Math.PI * 2;
		const rr = Math.sqrt(rnd()) * 1.06;
		const nx = Math.cos(a) * rr;
		const ny = Math.sin(a) * rr;
		const nz = Math.sqrt(Math.max(0, 1 - rr * rr));
		const px = ox * h + nx * r * h;
		const py = cy + oy * h + ny * r * h;
		// the clump's own turn to the light, plus the crown's: the top of the
		// tree is lit, the underside of the crown sits in its own shade
		const light = 0.75 * lambert(nx, ny, nz, d) + 0.06 - (oy + 0.05) * 1.0 + (rnd() - 0.5) * 0.18;
		const len = Math.max(1.6, h * (0.065 + rnd() * 0.045));
		// strokes follow round the clump, loosely
		const ang = a + Math.PI / 2 + (rnd() - 0.5) * 1.3;
		dab(tones[toneOf(light)], px, py, len, len * (0.4 + rnd() * 0.25), ang, rnd);
	}
	const f = { base, tones };
	FOLIAGE.set(key, f);
	return f;
}

/**
 * how far a shaken tree's top is thrown, as a fraction of its height: a
 * damped wobble, `age` seconds after it was shaken (Infinity: never)
 */
const shakeAt = (age: number) => (age < 3.5 ? Math.sin(age * 13) * Math.exp(-age * 1.7) * 0.14 : 0);

/** a conifer: a short trunk under tiers of drooping branches, painted in dabs */
function drawConifer(ctx: CanvasRenderingContext2D, x: number, base: number, h: number, t: number, wind: number, shake = 0) {
	groundShadow(ctx, x, base, h * 0.42);
	ctx.fillStyle = mixColor(look.trees, look.ink, 0.45);
	ctx.fillRect(x - h * 0.035, base - h * 0.2, h * 0.07, h * 0.22); // trunk
	const sway = (Math.sin(t * 1.2 + x * 0.1) * 0.6 + wind) * h * 0.03 + shake * h;
	drawFoliage(ctx, coniferFoliage(x, h, away()), x, base, h, sway);
}

/** a broad tree: a trunk and a round crown of clumps, painted in dabs */
function drawOak(ctx: CanvasRenderingContext2D, x: number, base: number, h: number, t: number, wind: number, shake = 0) {
	groundShadow(ctx, x, base, h * 0.6);
	const sway = (Math.sin(t * 0.9 + 2) * 0.5 + wind) * h * 0.015 + shake * h * 0.5;
	const bark = mixColor(look.trees, look.ink, 0.45);
	ctx.fillStyle = bark;
	ctx.beginPath(); // trunk, splitting into two limbs
	ctx.moveTo(x - 1.4, base);
	ctx.lineTo(x - 0.8, base - h * 0.42);
	ctx.lineTo(x - 3.5 + sway, base - h * 0.6);
	ctx.lineTo(x - 2.3 + sway, base - h * 0.62);
	ctx.lineTo(x + 0.2, base - h * 0.48);
	ctx.lineTo(x + 3 + sway, base - h * 0.64);
	ctx.lineTo(x + 3.8 + sway, base - h * 0.6);
	ctx.lineTo(x + 1, base - h * 0.4);
	ctx.lineTo(x + 1.6, base);
	ctx.closePath();
	ctx.fill();
	// the lit side of the trunk, a flat stripe
	ctx.fillStyle = lightOf(bark, 0.25, '#e8d8b0');
	const d = away();
	ctx.fillRect(x - d * 0.9 - 0.4, base - h * 0.42, 0.8, h * 0.42);
	drawFoliage(ctx, oakFoliage(x, h, d), x, base, h, sway * 2);
}

type Shake = (x: number) => number;
function drawTrees(ctx: CanvasRenderingContext2D, t: number, wind: number, shake: Shake) {
	for (const [x, h] of TREES) drawConifer(ctx, x, ridgeY(x) + 2, h, t, wind, shake(x));
}

/** the big trees standing on the knolls, in front of everything on the crest */
function drawNearTrees(ctx: CanvasRenderingContext2D, t: number, wind: number, shake: Shake) {
	drawOak(ctx, OAK[0], knollY(KNOLLS[0], OAK[0]) + 3, OAK[1], t, wind, shake(OAK[0]));
	for (const [k, x, h] of NEAR_TREES) drawConifer(ctx, x, knollY(KNOLLS[k], x) + 3, h, t, wind, shake(x));
}

/**
 * every tree that can be shaken, front to back: where it stands, how tall,
 * and how to tell if a point is on it
 */
type TreeSpot = { x: number; base: number; h: number; oak: boolean; near: boolean };
const TREE_SPOTS: TreeSpot[] = [
	...[...NEAR_TREES].reverse().map(([k, x, h]) => ({ x, base: knollY(KNOLLS[k], x) + 3, h, oak: false, near: true })),
	{ x: OAK[0], base: knollY(KNOLLS[0], OAK[0]) + 3, h: OAK[1], oak: true, near: true },
	...[...TREES].reverse().map(([x, h]) => ({ x, base: ridgeY(x) + 2, h, oak: false, near: false })),
];
const onTree = (s: TreeSpot, x: number, y: number, pad: number) => {
	const { h, base } = s;
	if (s.oak) {
		// the crown, a wide round head, or the trunk under it
		const dx = (x - s.x) / (h * 0.62 + pad);
		const dy = (y - (base - h * 0.72)) / (h * 0.42 + pad);
		return dx * dx + dy * dy < 1 || (Math.abs(x - s.x) < 2.5 + pad && y < base + pad / 2 && y > base - h * 0.5);
	}
	// a narrow spire: widest at the bottom tier, a point at the top
	const top = base - h * 1.08;
	if (y < top - pad || y > base + pad / 2) return false;
	const w = h * 0.36 * Math.min(1, (y - top) / (h * 0.85));
	return Math.abs(x - s.x) < w + pad;
};

/**
 * The police box behind the cabin, painted flat like everything else. When
 * set off it shudders, starts to spin, and lifts away faster and faster,
 * flickering out as it goes; a moment later it fades back in at home, the
 * way it always does: in pulses.
 * A spinning box is drawn as its two visible faces, each as wide as it is
 * turned towards us, the far one in shade.
 */
function drawTardis(ctx: CanvasRenderingContext2D, td: Ground['tardis'], t: number) {
	if (td.phase === 'away') return;
	const { x, w, h } = TARDIS;
	const base = ridgeY(x) + 1;
	const dark = darkness();
	const u = td.t;
	let spin = 0;
	let lift = 0;
	let alpha = 1;
	let shake = 0;
	if (td.phase === 'leave') {
		shake = u < 0.6 ? Math.sin(u * 60) * 0.4 : 0;
		spin = u > 0.3 ? 0.5 * 11 * (u - 0.3) ** 2 : 0;
		lift = u > 0.6 ? 80 * (u - 0.6) ** 2 : 0;
		// flickering out: pulses that fade
		const fade = Math.max(0, Math.min(1, (u - 1.6) / (TRIP.leave - 1.6)));
		alpha = (1 - fade) * (1 - fade * 0.6 * (0.5 + 0.5 * Math.sin(u * 16)));
	} else if (td.phase === 'arrive') {
		const k = u / TRIP.arrive;
		alpha = Math.min(1, k * 1.15) * (k > 0.9 ? 1 : 0.55 + 0.45 * Math.sin(u * 9 - Math.PI / 2));
	}
	if (alpha <= 0.01) return;
	if (td.phase === 'idle') groundShadow(ctx, x, base, w * 0.8);
	const blue = mixColor(mixColor('#22508e', look.range(1, 0.3), 0.12), look.figure, dark * 0.45);
	const deep = shadeOf(blue, 1.6);
	const pane = dark > 0.3 ? look.window : mixColor('#eef2f0', blue, 0.15);

	ctx.save();
	ctx.globalAlpha = alpha;
	ctx.translate(x + shake, base - lift);
	const c = Math.cos(spin);
	const sn = Math.sin(spin);
	const fa = Math.abs(c) * w; // the face towards us
	const fb = Math.abs(sn) * w; // the side turning into view
	const total = fa + fb;
	const left = -total / 2;
	// which face leads depends on the way it's turning
	const faces = sn * c >= 0 ? [[left, fa, false], [left + fa, fb, true]] : [[left, fb, true], [left + fb, fa, false]];
	const body = h - 3.2;
	for (const [fx, fw, shaded] of faces as [number, number, boolean][]) {
		if (fw < 0.2) continue;
		ctx.fillStyle = shaded ? deep : blue;
		ctx.fillRect(fx, -body, fw, body);
		// the sign band at the top, a dark strip with a pale panel
		ctx.fillStyle = shadeOf(blue, 2.4);
		ctx.fillRect(fx, -body, fw, 1.6);
		if (fw > 2) {
			ctx.fillStyle = withAlpha(pane, 0.7);
			ctx.fillRect(fx + fw * 0.2, -body + 0.45, fw * 0.6, 0.7);
		}
		// two doors of panels: windows in the top row, then recessed panels
		if (fw > 2.5) {
			const cols = 2;
			const pw = (fw - 1.6) / cols - 0.5;
			for (let i = 0; i < cols; i++) {
				const px = fx + 0.8 + i * (pw + 1);
				for (let r = 0; r < 4; r++) {
					const py = -body + 2.6 + r * ((body - 4) / 4);
					ctx.fillStyle = r === 0 ? (shaded ? shadeOf(pane, 1.2) : pane) : shadeOf(shaded ? deep : blue, 1.1);
					ctx.fillRect(px, py, pw, (body - 4) / 4 - 0.9);
				}
			}
		}
	}
	// the lit edge where the faces meet the light, and the corner posts
	ctx.fillStyle = shadeOf(blue, 1.2);
	ctx.fillRect(left - 0.4, -body, 0.8, body);
	ctx.fillRect(left + total - 0.4, -body, 0.8, body);
	// roof: a stepped cap, and the lamp on top
	ctx.fillStyle = blue;
	ctx.fillRect(left - 0.6, -body - 1.1, total + 1.2, 1.2);
	ctx.fillStyle = shadeOf(blue, 0.8);
	ctx.fillRect(left + total * 0.12, -body - 2.2, total * 0.76, 1.2);
	// the lamp flashes while it travels, and glows softly at night
	const flash = td.phase === 'idle' ? dark * 0.6 : 0.5 + 0.5 * Math.sin(t * 9);
	if (flash > 0.05) {
		const g = ctx.createRadialGradient(0, -body - 3, 0, 0, -body - 3, 6);
		g.addColorStop(0, `rgba(255,250,225,${0.55 * flash})`);
		g.addColorStop(1, 'rgba(255,250,225,0)');
		ctx.fillStyle = g;
		ctx.fillRect(-6, -body - 9, 12, 12);
	}
	ctx.fillStyle = mixColor('#dfe8f0', '#fff6d8', flash);
	ctx.fillRect(-0.8, -body - 3.8, 1.6, 1.7);
	ctx.fillStyle = shadeOf(blue, 1);
	ctx.fillRect(-1.1, -body - 4.2, 2.2, 0.5);
	ctx.restore();
}

// The cabin, drawn flat from the front like a storybook house: a long wall,
// a roof seen side-on, a chimney, a door, two shuttered windows, and a fence.
const cabinGeom = () => {
	const { x, w, h, roof, s } = CABIN;
	// in the cabin's own units, scaled about (x, base) when drawn
	const base = Math.max(ridgeY(x - (w / 2) * s), ridgeY(x + (w / 2) * s)) + 1;
	const eave = base - h;
	const ridge = eave - roof;
	return { x0: x - w / 2, x1: x + w / 2, base, eave, ridge };
};

// chimney top, where the smoke starts
const chimneyTop = () => {
	const { ridge, base } = cabinGeom();
	const { x, s } = CABIN;
	// the chimney sits at (x + 4.5, ridge - 2.5) in the cabin's own units
	return { x: x + 4.5 * s, y: base + (ridge - 2.5 - base) * s };
};

/** the cabin's two windows and its door, in the cabin's own units: [x, y, w, h] */
const cabinWins = () => {
	const { x0, x1, eave } = cabinGeom();
	return [[x0 + 2.6, eave + 2.6, 2.8, 2.8], [x1 - 5.4, eave + 2.6, 2.8, 2.8]] as const;
};
const cabinDoor = () => {
	const { base } = cabinGeom();
	return [CABIN.x - 2.5, base - 5.6, 3, 5.8] as const;
};
/** a rect in the cabin's units, out in the ground's: the cabin is drawn scaled by s about (x, base) */
const cabinRect = ([rx, ry, rw, rh]: readonly [number, number, number, number]) => {
	const { base } = cabinGeom();
	const { x, s } = CABIN;
	return { x: x + (rx - x) * s, y: base + (ry - base) * s, w: rw * s, h: rh * s };
};
const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number, pad: number) =>
	x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;

/** lights: how far each window is lit (0 … 1); door: how far the door stands open */
function drawCabin(ctx: CanvasRenderingContext2D, t: number, lights: number[] = [1, 1], door = 0) {
	const { x0, x1, base, eave, ridge } = cabinGeom();
	const glow = darkness();
	const { x: cx, s: S } = CABIN;
	const right = cx + (x1 + 2 - cx) * S;
	groundShadow(ctx, cx, base, (x1 - x0) * S * 0.6);

	// fence running off down the slope, behind the cabin
	ctx.strokeStyle = mixColor(look.cabin, look.ink, 0.45);
	ctx.lineWidth = 1;
	ctx.beginPath();
	for (let fx = right + 6; fx < right + 70; fx += 8) {
		const fy = ridgeY(fx) + 1.5;
		ctx.moveTo(fx, fy);
		ctx.lineTo(fx, fy - 7);
	}
	for (const lift of [2.8, 5.6]) {
		ctx.moveTo(right + 6, ridgeY(right + 6) + 1.5 - lift);
		for (let fx = right + 14; fx < right + 70; fx += 8) ctx.lineTo(fx, ridgeY(fx) + 1.5 - lift);
	}
	ctx.stroke();

	ctx.save();
	ctx.translate(cx, base);
	ctx.scale(S, S);
	ctx.translate(-cx, -base);

	// chimney, behind the roof
	const c = { x: cx + 4.5, y: ridge - 2.5 };
	ctx.fillStyle = mixColor(look.roof, look.ink, 0.25);
	ctx.fillRect(c.x - 1.2, c.y, 2.4, 6);
	ctx.fillStyle = mixColor(look.roof, look.ink, 0.5);
	ctx.fillRect(c.x - 1.5, c.y - 0.4, 3, 0.9);

	// wall, sunk a little into the slope
	const wall = new Path2D();
	wall.rect(x0, eave, x1 - x0, base + 3 - eave);
	ctx.fillStyle = look.cabin;
	ctx.fill(wall);
	// the shadow the eaves throw on the wall, a flat band
	ctx.fillStyle = shadeOf(look.cabin, 1.3);
	ctx.fillRect(x0, eave, x1 - x0, 1.5);
	// a stone plinth along the foot of the wall
	ctx.fillStyle = mixColor(look.range(1, 0.3), look.cabin, 0.6);
	ctx.fillRect(x0, base - 0.6, x1 - x0, 3.6);
	ctx.strokeStyle = shadeOf(look.cabin, 1.2);
	ctx.lineWidth = 0.25;
	ctx.beginPath();
	for (let k = 0; k < 7; k++) {
		const sx = x0 + 1.3 + k * 2.6 + (k % 2) * 0.6;
		ctx.moveTo(sx, base - 0.6);
		ctx.lineTo(sx, base + 0.6);
	}
	ctx.moveTo(x0, base - 0.6);
	ctx.lineTo(x1, base - 0.6);
	ctx.stroke();

	// roof: seen side-on, overhanging the wall at the eaves and the ends
	const roof = new Path2D();
	roof.moveTo(x0 - 2.2, eave + 0.8);
	roof.lineTo(x0 + 1.2, ridge);
	roof.lineTo(x1 - 1.2, ridge);
	roof.lineTo(x1 + 2.2, eave + 0.8);
	roof.closePath();
	ctx.fillStyle = look.roof;
	ctx.fill(roof);
	// rows of round-ended tiles, each row's scallops offset from the last
	ctx.save();
	ctx.clip(roof);
	ctx.strokeStyle = shadeOf(look.roof, 1.2);
	ctx.lineWidth = 0.3;
	ctx.beginPath();
	const rows = 5;
	for (let r = 1; r <= rows; r++) {
		const u = r / (rows + 0.3);
		const yy = lerp(ridge, eave + 0.8, u);
		const tile = 1.6;
		for (let tx = x0 - 3 + (r % 2) * tile * 0.5; tx < x1 + 3; tx += tile) {
			ctx.moveTo(tx, yy - 0.5);
			ctx.quadraticCurveTo(tx + tile / 2, yy + 0.5, tx + tile, yy - 0.5);
		}
	}
	ctx.stroke();
	ctx.restore();
	ctx.fillStyle = shadeOf(look.roof, 1.4);
	ctx.fillRect(x0 - 2.2, eave, x1 - x0 + 4.4, 0.8);
	ctx.fillStyle = lightOf(look.roof, 0.3, '#fff3dc');
	ctx.fillRect(x0 + 1.2, ridge, x1 - x0 - 2.4, 0.6);

	// windows: warm when it's dark, with light spilling out round them
	// Each window can be lit or dark. A lit one glows after dark and shows a
	// warm tint by day; a dark one is a deep pane at night
	const flicker = 0.9 + Math.sin(t * 7) * 0.05 + Math.sin(t * 13) * 0.05;
	const wins = cabinWins();
	const lamp = mixColor('#ffcf78', look.window, glow);
	const unlit = mixColor(look.window, mixColor(look.ink, look.cabin, 0.12), Math.min(1, glow * 2.5));
	wins.forEach(([wx, wy, ww, wh], i) => {
		const on = lights[i] ?? 1;
		const g0 = on * Math.max(glow, 0.12);
		if (g0 > 0.02) {
			const g = ctx.createRadialGradient(wx + ww / 2, wy + wh / 2, 0, wx + ww / 2, wy + wh / 2, 9);
			g.addColorStop(0, withAlpha(lamp, 0.35 * g0 * flicker));
			g.addColorStop(1, withAlpha(lamp, 0));
			ctx.fillStyle = g;
			ctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
		}
		ctx.fillStyle = unlit;
		ctx.fillRect(wx, wy, ww, wh);
		if (on > 0.01) {
			ctx.globalAlpha = on * flicker;
			ctx.fillStyle = lamp;
			ctx.fillRect(wx, wy, ww, wh);
			ctx.globalAlpha = 1;
		}
	});
	// glazing bars, and shutters either side in the roof's colour
	ctx.strokeStyle = mixColor(look.cabin, look.ink, 0.4);
	ctx.lineWidth = 0.35;
	ctx.beginPath();
	for (const [wx, wy, ww, wh] of wins) {
		ctx.moveTo(wx + ww / 2, wy);
		ctx.lineTo(wx + ww / 2, wy + wh);
		ctx.moveTo(wx, wy + wh / 2);
		ctx.lineTo(wx + ww, wy + wh / 2);
	}
	ctx.stroke();
	ctx.fillStyle = mixColor(look.roof, look.ink, 0.15);
	for (const [wx, wy, ww, wh] of wins) {
		ctx.fillRect(wx - 1.2, wy, 1, wh);
		ctx.fillRect(wx + ww + 0.2, wy, 1, wh);
	}
	// door, with a step. Opened, it swings in on its left hinge and shows the
	// room behind: dim by day, lamplit after dark
	const dx = cx - 1;
	const [ddx, ddy, ddw, ddh] = cabinDoor();
	if (door > 0.01) {
		ctx.fillStyle = mixColor(shadeOf(mixColor(look.cabin, look.roof, 0.4), 2.6), look.window, glow);
		ctx.fillRect(ddx, ddy, ddw, ddh);
		const leaf = ddw * Math.cos(door * 1.25);
		ctx.fillStyle = look.ink;
		ctx.fillRect(ddx, ddy, leaf, ddh);
		// the edge of the leaf, turned towards us
		ctx.fillStyle = mixColor(look.ink, look.cabin, 0.25);
		ctx.fillRect(ddx + leaf - 0.3, ddy, 0.3 + door * 0.25, ddh);
	} else {
		ctx.fillStyle = look.ink;
		ctx.fillRect(ddx, ddy, ddw, ddh);
	}
	ctx.fillStyle = mixColor(look.cabin, look.ink, 0.3);
	ctx.fillRect(dx - 2.4, base + 0.1, 4.8, 0.9);
	ctx.restore();
}

/**
 * The cabin's cat: a tiny flat silhouette that trots out of the door, has a
 * look round the meadow, sits a while with its tail curled, and goes back in.
 * Coloured the way the people are, going to silhouette as it gets dark.
 */
type Cat = { x: number; dir: number; walk: number; sit: number; step: number; look: number };
function drawCat(ctx: CanvasRenderingContext2D, c: Cat, t: number) {
	const dark = darkness();
	const ink = mixColor(look.figure, look.range(1, 0.1), 0.35);
	const col = (k: string) => mixColor(mixColor(k, look.range(1, 0.1), 0.3), ink, Math.min(1, dark * 0.85));
	const fur = col('#c98a4e');
	const deep = shadeOf(fur, 1.4);
	const g = ridgeY(c.x) + 1.2;
	const d = c.dir;
	const sit = c.sit * c.sit * (3 - 2 * c.sit);
	groundShadow(ctx, c.x, g, 2.6);
	ctx.save();
	ctx.translate(c.x, g);
	ctx.scale(d, 1);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	// legs: four quick strokes while it trots, tucked away once it sits
	const leg = Math.sin(c.step) * 0.7 * c.walk;
	ctx.strokeStyle = deep;
	ctx.lineWidth = 0.55;
	ctx.beginPath();
	if (sit < 0.9) {
		for (const [lx, s] of [[-1.5, 1], [-1, -1], [1.2, -1], [1.7, 1]] as const) {
			ctx.moveTo(lx * (1 - sit * 0.5), -1.6 + sit * 0.6);
			ctx.lineTo(lx * (1 - sit * 0.5) + leg * s, 0);
		}
	}
	ctx.stroke();
	// tail: up in a question mark while it walks, curled round the feet when it sits
	ctx.strokeStyle = fur;
	ctx.lineWidth = 0.6;
	ctx.beginPath();
	const wag = Math.sin(t * 3) * 0.4;
	ctx.moveTo(-2, -2.1 + sit * 1.4);
	ctx.quadraticCurveTo(lerp(-3.4, -2.2, sit), lerp(-3, 0.2, sit), lerp(-3 + wag, 0.6, sit), lerp(-4.4, -0.2, sit));
	ctx.stroke();
	// body: a long low bean, rising to an upright pear as it sits
	ctx.fillStyle = fur;
	ctx.beginPath();
	ctx.ellipse(lerp(0, -0.6, sit), lerp(-2.2, -1.9, sit), lerp(2.3, 1.3, sit), lerp(0.85, 1.55, sit), lerp(0, -0.4, sit), 0, TAU);
	ctx.fill();
	// head, with two pointed ears, turning to look about
	const hx = lerp(2.1, 0.5, sit) + c.look * 0.15;
	const hy = lerp(-3.2, -3.9, sit);
	ctx.beginPath();
	ctx.arc(hx, hy, 0.95, 0, TAU);
	ctx.moveTo(hx - 0.85, hy - 0.2);
	ctx.lineTo(hx - 0.6, hy - 1.6);
	ctx.lineTo(hx - 0.05, hy - 0.8);
	ctx.lineTo(hx + 0.35, hy - 1.6);
	ctx.lineTo(hx + 0.9, hy - 0.2);
	ctx.fill();
	// shade along the belly, away from the light
	ctx.fillStyle = deep;
	ctx.beginPath();
	ctx.ellipse(lerp(0, -0.6, sit), lerp(-1.65, -0.9, sit), lerp(1.8, 1, sit), 0.35, 0, 0, TAU);
	ctx.fill();
	ctx.restore();
}

// ---------- mountain railway ----------
// A line that keeps to the contour, like a real mountain railway: it comes
// round from behind the left cliff on a ledge cut into the slope, crosses the
// valley on a stone viaduct, and runs into a tunnel in the far slope.
/** range i's outline at x */
const profileY = (i: number, x: number) => {
	const P = RANGES[i].profile;
	const j = Math.max(1, Math.min(P.length - 1, Math.ceil((x - P[0][0]) / (P[1][0] - P[0][0]))));
	const [x0, y0] = P[j - 1];
	const [x1, y1] = P[j];
	return lerp(y0, y1, (x - x0) / (x1 - x0));
};
const midY = (x: number) => profileY(1, x);
const RAIL = (() => {
	const base = SKY + 100; // the mid range's base
	// a gentle, steady grade
	const trackY = (x: number) => base - lerp(96, 78, (x - 140) / 520);
	// the viaduct starts where the slope falls away beneath the track…
	let bridge0 = 400;
	while (midY(bridge0) < trackY(bridge0) - 1) bridge0 += 1;
	// …and the tunnel goes in once there's enough rock over it
	let tunnel = bridge0 + 60;
	while (midY(tunnel) > trackY(tunnel) - 14) tunnel += 1;
	let bridge1 = bridge0 + 20;
	while (midY(bridge1) > trackY(bridge1) - 1) bridge1 += 1;
	const pts: [number, number][] = [];
	for (let x = 140; x <= tunnel; x += 4) pts.push([x, trackY(x)]);
	pts.push([tunnel, trackY(tunnel)]);
	const lens = [0];
	for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
	return { pts, lens, total: lens[lens.length - 1], trackY, bridge0, bridge1, tunnel };
})();

/** position and heading at distance s along the rail (clamped to its ends) */
function railAt(s: number) {
	const { pts, lens } = RAIL;
	let i = 1;
	while (i < lens.length - 1 && lens[i] < s) i++;
	const u = Math.max(0, Math.min(1, (s - lens[i - 1]) / (lens[i] - lens[i - 1])));
	const [x0, y0] = pts[i - 1];
	const [x1, y1] = pts[i];
	return { x: lerp(x0, x1, u), y: lerp(y0, y1, u), a: Math.atan2(y1 - y0, x1 - x0) };
}

// ---------- moving pieces ----------
/** k: how big the puff grows (1 = the chimney's usual thread of smoke); rise: how fast it climbs */
type Puff = { x: number; y: number; r: number; life: number; max: number; k?: number; rise?: number; vx?: number };
/**
 * rest: 0 standing … 1 lying down asleep (at night). run: seconds left of a
 * startled scamper; awake: seconds it stays up after being woken; hop: seconds
 * left of a startled jump; alert: seconds of looking about, head up
 */
type Sheep = {
	x: number; dir: number; walk: number; state: 'walk' | 'graze'; timer: number; step: number; rest: number;
	run?: number; awake?: number; hop?: number; alert?: number;
};
const SHEEP_RUN = 2.6;
const SHEEP_HOP = 0.55;
/** a leaf or a needle shaken out of a tree, fluttering down */
type Leaf = { x: number; y: number; vx: number; vy: number; floor: number; life: number; ph: number; tone: number; size: number; needle: boolean };
/** a flower that pops up where the meadow was clicked */
type Bloom = { x: number; y: number; c: number; life: number; max: number; r: number };
/** a firefly, rising out of the grass at night */
type Fly = { x: number; y: number; vx: number; vy: number; life: number; max: number; ph: number };
const CAT_DOOR = 0.5; // seconds for the door to swing
const TRAIN_BOOST = 4;
const KITE_LOOP = 1.9;
const LEAF_LIFE = 4.5;
/** where the cat comes and goes, in front of the open door */
const CAT_HOME = () => CABIN.x - CABIN.s;

export class Ground {
	t = 0;
	wind = 0;
	puffs: Puff[] = [];
	puffTimer = 0;
	birds = new Birds({
		perches: TREES.map(([x, h]) => ({ x, y: ridgeY(x) - h * 0.55 })),
	});
	/** lift/vy: how far a burn has carried it above its bob; heat: seconds of extra burn; swing: the basket's sway */
	balloon = { x: 260, y: 75, burn: 0, next: 4, lift: 0, vy: 0, heat: 0, swing: 0, swingV: 0 };
	tardis = { phase: 'idle' as 'idle' | 'leave' | 'away' | 'arrive', t: 0 };
	/** boost: seconds left of a spurt of speed after a click */
	rail = { s: -40, wait: 0, boost: 0 }; // distance of the locomotive along the rail
	railSteam: { x: number; y: number; vx: number; vy: number; life: number; max: number; k?: number }[] = [];
	/** each window lit (true) or dark (false); null follows the time of day */
	lights: (boolean | null)[] = [null, null];
	/** how lit each window is right now, easing towards its setting */
	lightsOn = [0, 0];
	/** the cat's outing: door, then out, a sit, and back in */
	cat: (Cat & { phase: 'open' | 'out' | 'sit' | 'back' | 'close'; t: number; to: number; door: number }) | null = null;
	/** when each tree (by x) was last shaken, on this.t */
	shaken = new Map<number, number>();
	leaves: Leaf[] = [];
	gusts: Gust[] = [];
	blooms: Bloom[] = [];
	flies: Fly[] = [];
	/** the kite's loop: seconds into it, or -1 */
	kiteLoop = -1;
	railSteamTimer = 0;
	sheep: Sheep[] = [
		{ x: 420, dir: 1, walk: 0, state: 'graze', timer: 2, step: 0, rest: 0 },
		{ x: 470, dir: -1, walk: 0, state: 'walk', timer: 3, step: 0, rest: 0 },
		{ x: 540, dir: 1, walk: 0, state: 'graze', timer: 4, step: 0, rest: 0 },
	];

	constructor() {
		// prefill smoke so the chimney isn't bare on first paint
		for (let i = 0; i < 60; i++) this.update(1 / 10);
		this.t = 0;
	}

	update(dt: number) {
		this.t += dt;
		// mountain train: run the length of the rail, vanish into the tunnel, wait
		const r = this.rail;
		if (r.wait > 0) {
			r.wait -= dt;
			if (r.wait <= 0) r.s = -10;
		} else {
			// an easy pace with a gentle surge, like an engine labouring and easing;
			// a click opens the regulator for a few seconds
			r.boost = Math.max(0, r.boost - dt);
			const spurt = r.boost > 0 ? Math.min(1, (TRAIN_BOOST - r.boost) / 0.8) * Math.min(1, r.boost / 1.5) : 0;
			const speed = 11 + Math.sin(this.t * 0.6) * 1.8 + spurt * 16;
			r.s += speed * dt;
			if (r.s - 60 > RAIL.total) r.wait = rand(4, 9);
			// chuffs: one distinct puff per beat, the beat quickening with speed
			this.railSteamTimer -= dt;
			if (this.railSteamTimer <= 0 && r.s < RAIL.total) {
				this.railSteamTimer = 4.2 / speed;
				const p = railAt(r.s - 1.6); // the chimney
				this.railSteam.push({ x: p.x, y: p.y - 7.8, vx: rand(-1, 1), vy: -rand(6, 9), life: 0, max: rand(2.2, 3) });
			}
		}
		for (const p of this.railSteam) {
			// the puffs hang where they were let out (so the plume trails behind
			// the moving engine), rise, slow and drift off on the wind
			p.life += dt;
			p.x += (p.vx + 4 * this.wind) * dt;
			p.y += p.vy * dt;
			p.vy *= 1 - dt * 1.4;
		}
		this.railSteam = this.railSteam.filter((p) => p.life < p.max);
		const t = this.t;
		this.wind = 0.6 + Math.sin(t * 0.13) * 0.3 + Math.sin(t * 0.71) * 0.1;

		// chimney smoke: many small puffs that swell, then shrink away
		this.puffTimer -= dt;
		if (this.puffTimer <= 0) {
			this.puffTimer = rand(0.08, 0.14);
			const c = chimneyTop();
			this.puffs.push({ x: c.x, y: c.y, r: 0, life: 0, max: rand(2.6, 3.6) });
		}
		for (const p of this.puffs) {
			p.life += dt;
			const u = p.life / p.max;
			p.y -= (p.rise ?? 7) * dt;
			if (p.rise) p.rise = Math.max(7, p.rise * (1 - dt * 0.5));
			p.x += ((3 + 9 * this.wind) * Math.min(1, u * 2.5) + Math.sin(t * 2.3 + p.max * 9) * 2 + (p.vx ?? 0) * (1 - u)) * dt;
			p.r = (1.1 + 2.6 * u) * (p.k ?? 1) * (u > 0.7 ? (1 - u) / 0.3 : 1);
		}
		this.puffs = this.puffs.filter((p) => p.life < p.max);

		this.birds.update(dt);

		const td = this.tardis;
		if (td.phase !== 'idle') {
			td.t += dt;
			const next = { leave: 'away', away: 'arrive', arrive: 'idle' } as const;
			if (td.t >= TRIP[td.phase]) {
				td.t = 0;
				td.phase = next[td.phase];
			}
		}

		// balloon drifts with the wind and bobs
		const bl = this.balloon;
		bl.x += (4 + 6 * this.wind) * dt;
		// a burst on the burner lifts it: the heat pushes it up (less the higher
		// it's already gone), then it cools and settles back to its bob
		bl.heat = Math.max(0, bl.heat - dt);
		const thrust = bl.heat > 0 ? 38 * Math.max(0, 1 - bl.lift / 60) : 0;
		bl.vy += (thrust - 0.45 * bl.lift - 1.35 * bl.vy) * dt;
		bl.lift += bl.vy * dt;
		// the basket swings under the envelope, and slowly settles
		bl.swingV += (-4.8 * bl.swing - 0.7 * bl.swingV) * dt;
		bl.swing += bl.swingV * dt;
		bl.y = 75 + Math.sin(t * 0.4) * 10 + Math.sin(t * 0.17) * 6 - bl.lift;
		if (bl.x > WORLD_W + 60) bl.x = -60;
		// the burner roars now and then, in short bursts
		bl.burn = Math.max(0, bl.burn - dt);
		bl.next -= dt;
		if (bl.next <= 0) {
			bl.burn = rand(0.8, 1.6);
			bl.next = rand(6, 14);
		}

		for (const c of this.clouds) {
			c.x += c.speed * this.wind * dt;
			if (c.x - c.w > WORLD_W + 40) c.x = -c.w - 40;
		}

		// sheep wander and graze on the slope; at night they lie down and sleep,
		// one after another, and get up again when it grows light
		const night = darkness() > 0.75;
		this.sheep.forEach((s, i) => {
			const speed = 0.5 + i * 0.22; // each in its own time
			s.hop = Math.max(0, (s.hop ?? 0) - dt);
			s.awake = Math.max(0, (s.awake ?? 0) - dt);
			// woken: up on its feet at once, and it stays up a while before dozing off again
			if (s.awake > 0) s.rest = Math.max(0, s.rest - dt * 4);
			else s.rest = night ? Math.min(1, s.rest + dt * speed) : Math.max(0, s.rest - dt * speed * 1.5);
		});
		for (const s of this.sheep) {
			if (s.run) {
				// a startled scamper: quick and bouncy, doubling back on itself
				// twice, then it slows and goes back to the grass
				const before = 1 - s.run / SHEEP_RUN;
				s.run = Math.max(0, s.run - dt);
				const u = 1 - s.run / SHEEP_RUN;
				if (s.run > 0 && Math.floor(before * 3) !== Math.floor(u * 3)) s.dir *= -1;
				const pace = 24 * Math.min(1, u * 8) * Math.min(1, s.run / 0.5 + 0.15);
				s.x += s.dir * pace * dt;
				s.step += dt * (10 + pace);
				if (s.x < this.pasture[0]) s.dir = 1;
				if (s.x > this.pasture[1]) s.dir = -1;
				s.x = clamp(s.x, this.pasture[0] - 4, this.pasture[1] + 4);
				if (s.run <= 0) {
					s.state = 'graze';
					s.timer = rand(2, 4);
				}
				continue;
			}
			if ((s.alert ?? 0) > 0) {
				// standing, head up, looking one way and then the other
				const before = s.alert!;
				s.alert = Math.max(0, before - dt);
				if (Math.floor(before / 0.8) !== Math.floor(s.alert / 0.8)) s.dir *= -1;
				continue;
			}
			if (s.rest > 0) continue;
			s.timer -= dt;
			if (s.timer <= 0) {
				s.state = s.state === 'walk' ? 'graze' : 'walk';
				s.timer = s.state === 'walk' ? rand(1.5, 4) : rand(2, 6);
				if (s.state === 'walk' && Math.random() < 0.4) s.dir *= -1;
			}
			if (s.state === 'walk') {
				s.x += s.dir * 5 * dt;
				s.step += dt * 9;
				if (s.x < this.pasture[0]) s.dir = 1;
				if (s.x > this.pasture[1]) s.dir = -1;
			}
		}
		this.updateClicks(dt);
	}

	/** the things clicks set going: lights, the cat, shaken trees, gusts, flowers, fireflies, the kite */
	updateClicks(dt: number) {
		const dark = darkness();
		this.lights.forEach((on, i) => {
			const target = (on ?? dark > 0.02) ? 1 : 0;
			this.lightsOn[i] += (target - this.lightsOn[i]) * Math.min(1, dt * 10);
		});

		const c = this.cat;
		if (c) {
			c.t += dt;
			const home = CAT_HOME();
			const ease = (k: number) => Math.min(1, Math.max(0, k));
			if (c.phase === 'open') {
				c.door = ease(c.t / CAT_DOOR);
				if (c.t >= CAT_DOOR) Object.assign(c, { phase: 'out', t: 0 });
			} else if (c.phase === 'out' || c.phase === 'back') {
				const goal = c.phase === 'out' ? c.to : home;
				c.dir = Math.sign(goal - c.x) || c.dir;
				// it gets up first, then trots off
				c.sit = Math.max(0, c.sit - dt * 3);
				const pace = c.sit > 0 ? 0 : 9;
				c.walk = Math.min(1, c.walk + dt * 4) * (pace ? 1 : 0);
				c.x += c.dir * Math.min(pace * dt, Math.abs(goal - c.x));
				c.step += dt * 15;
				if (Math.abs(goal - c.x) < 0.01) {
					if (c.phase === 'out') Object.assign(c, { phase: 'sit', t: 0, walk: 0 });
					else Object.assign(c, { phase: 'close', t: 0, walk: 0 });
				}
			} else if (c.phase === 'sit') {
				c.sit = Math.min(1, c.sit + dt * 2.5);
				// a look round, out over the valley and back at the house
				c.look = Math.sin(c.t * 1.3) * 1.2;
				if (c.t > 1.4 && c.t < 1.5) c.dir = 1;
				if (c.t >= 3.2) Object.assign(c, { phase: 'back', t: 0, look: 0 });
			} else if (c.phase === 'close') {
				c.door = 1 - ease(c.t / CAT_DOOR);
				if (c.t >= CAT_DOOR) this.cat = null;
			}
		}

		for (const l of this.leaves) {
			l.life += dt;
			if (l.y < l.floor) {
				// fluttering: side to side, slowing as it swings
				l.vy += (6 - l.vy) * Math.min(1, dt * 2);
				l.vx += (0 - l.vx) * Math.min(1, dt * 1.5);
				l.x += (l.vx + Math.sin(l.life * 5 + l.ph) * 5 + this.wind * 3) * dt;
				l.y = Math.min(l.floor, l.y + l.vy * (0.6 + 0.4 * Math.abs(Math.cos(l.life * 5 + l.ph))) * dt);
			}
		}
		this.leaves = this.leaves.filter((l) => l.life < LEAF_LIFE);

		for (const g of this.gusts) g.age += dt;
		this.gusts = this.gusts.filter((g) => g.age < GUST.life);
		for (const b of this.blooms) b.life += dt;
		this.blooms = this.blooms.filter((b) => b.life < b.max);
		for (const f of this.flies) {
			f.life += dt;
			f.vx += (Math.sin(f.life * 1.7 + f.ph) * 6 - f.vx) * Math.min(1, dt * 1.5);
			f.x += (f.vx + this.wind * 1.5) * dt;
			f.y += f.vy * dt;
			f.vy *= 1 - dt * 0.25;
		}
		this.flies = this.flies.filter((f) => f.life < f.max);

		if (this.kiteLoop >= 0) {
			this.kiteLoop += dt;
			if (this.kiteLoop > KITE_LOOP + 1.6) this.kiteLoop = -1;
		}
	}

	/** where the sheep wander: left of the valley, or in view on a narrow screen */
	pasture: [number, number] = [360, 600];
	fit(left: number, right: number) {
		const p: [number, number] = left > 330 ? [left + 30, Math.min(840, left + 240)] : [360, 600];
		if (right - left < 200) return;
		const moved = p[0] !== this.pasture[0];
		this.pasture = p;
		// spread them out over the new pasture
		if (moved) this.sheep.forEach((s, i) => (s.x = lerp(p[0] + 10, p[1] - 10, (i + 0.5) / this.sheep.length)));
	}

	/** set the box off on a trip, if it's home; true if it went */
	travel() {
		if (this.tardis.phase !== 'idle') return false;
		this.tardis.phase = 'leave';
		this.tardis.t = 0;
		return true;
	}

	/** called when a click sets the box off (the world moves the day on) */
	onTravel: (() => void) | null = null;

	/**
	 * What a click at (x, y), in the ground's units, does. pad widens small
	 * targets to a fingertip; shift(i) is the same parallax draw() uses for
	 * distant range i. Front to back: the first thing hit wins.
	 */
	hit(x: number, y: number, pad: number, shift: (i: number) => number): Poke {
		// the right window and the chimney sit inside the box's fingertip margin,
		// so a click right on the cabin goes to it; everywhere else the box wins
		const onCabin = this.hitCabin(x, y, 1);
		if (onCabin) return onCabin;
		if (this.hitTardis(x, y, pad)) return () => this.travel() && this.onTravel?.();
		const near = TREE_SPOTS.find((s) => s.near && onTree(s, x, y, pad * 0.5));
		if (near) return () => this.shakeTree(near);
		// the sheep: the last drawn is in front
		for (let i = this.sheep.length - 1; i >= 0; i--) {
			const s = this.sheep[i];
			const g = ridgeY(s.x) + 1;
			if (Math.abs(x - s.x) < 7.5 + pad && y > g - 12 - pad && y < g + pad / 2) return () => this.pokeSheep(s);
		}
		const k = this.kitePos();
		if (Math.hypot(x - k.kx, y - k.ky) < 7 + pad) return () => this.loopKite();
		// the two of us on the hill
		for (const [px, h] of [[858, 15.2], [865, 17]]) {
			const g = ridgeY(px) + 0.5;
			if (Math.abs(x - px) < 3 + pad * 0.6 && y > g - h - pad * 0.6 && y < g + pad / 2)
				return () => void window.open('https://linacharara.com/card', '_blank', 'noopener');
		}
		const cabin = this.hitCabin(x, y, pad);
		if (cabin) return cabin;
		const tree = TREE_SPOTS.find((s) => !s.near && onTree(s, x, y, pad * 0.5));
		if (tree) return () => this.shakeTree(tree);
		if (this.hitBalloon(x, y, pad)) return () => this.burnBalloon();
		if (this.hitTrain(x, y, pad, shift)) return () => this.whistle();
		// the meadow along the bottom is the fallback, so birds near it still win
		const meadow: Poke = y > MEADOW_BOTTOM - 72 && y < MEADOW_BOTTOM + 10 ? () => this.gust(x, y) : null;
		return this.birds.hit(x, y, pad, shift) ?? meadow;
	}

	// ---------- what clicks do ----------
	/** a window, the door (a cat), or the chimney (a burst of smoke) */
	hitCabin(x: number, y: number, pad: number): Poke {
		const p = Math.min(pad, 4); // the targets sit close together
		const wins = cabinWins();
		for (let i = 0; i < wins.length; i++) {
			if (inRect(cabinRect(wins[i]), x, y, p)) {
				return () => {
					const on = this.lights[i] ?? darkness() > 0.02;
					this.lights[i] = !on;
				};
			}
		}
		if (inRect(cabinRect(cabinDoor()), x, y, p)) return () => this.letCatOut();
		if (inRect(this.chimneyRect(), x, y, p)) return () => this.chimneyBurst();
		return null;
	}

	/** the chimney, as much of it as shows above the roof */
	chimneyRect() {
		return cabinRect([CABIN.x + 3, cabinGeom().ridge - 2.9, 3, 3]);
	}

	letCatOut() {
		if (this.cat) return; // it's already out
		const home = CAT_HOME();
		this.cat = { phase: 'open', t: 0, door: 0, x: home, dir: -1, walk: 0, sit: 0, step: 0, look: 0, to: home - rand(18, 34) };
	}

	/** a puffy cluster of thick smoke, rising and widening */
	chimneyBurst() {
		if (this.puffs.filter((p) => p.k).length > 10) return; // the last one is still billowing
		const c = chimneyTop();
		for (let i = 0; i < 9; i++) {
			this.puffs.push({
				x: c.x + rand(-1.5, 1.5),
				y: c.y - rand(0, 3),
				r: 0,
				life: rand(0, 0.25),
				max: rand(3.4, 4.6),
				k: rand(1.6, 2.4),
				rise: rand(12, 20),
				vx: rand(-5, 5),
			});
		}
	}

	pokeSheep(s: Sheep) {
		if (s.rest > 0.5) {
			// asleep: a startled jump, a look round, and, if it's still night, back down
			s.hop = SHEEP_HOP;
			s.awake = 4.2;
			s.alert = 2.6;
			s.state = 'graze';
			s.run = 0;
			return;
		}
		s.run = SHEEP_RUN;
		s.awake = SHEEP_RUN + 2;
		s.alert = 0;
		s.state = 'walk';
		// off away from the nearer fence
		const mid = (this.pasture[0] + this.pasture[1]) / 2;
		s.dir = s.x < mid ? 1 : -1;
	}

	/** the kite's position and tilt now, including any loop */
	kitePos() {
		const t = this.t;
		const gy = ridgeY(858) + 0.5;
		let kx = 858 + 66 + this.wind * 30 + Math.sin(t * 1.3) * 6;
		let ky = gy - 85 - this.wind * 15 + Math.sin(t * 1.7) * 5;
		let tilt = Math.sin(t * 1.1) * 0.25 + 0.3;
		const a = this.kiteLoop;
		if (a >= 0) {
			// up, over to the left and round, nose first; then a wobble as it settles
			const u = Math.min(1, a / KITE_LOOP);
			const th = TAU * u * u * (3 - 2 * u);
			const R = 13;
			kx += -R * (1 - Math.cos(th));
			ky += -R * Math.sin(th);
			tilt -= th;
			const after = a - KITE_LOOP;
			if (after > 0) tilt += Math.sin(after * 9) * Math.exp(-after * 2.5) * 0.35;
		}
		return { kx, ky, tilt };
	}

	loopKite() {
		if (this.kiteLoop < 0 || this.kiteLoop > KITE_LOOP) this.kiteLoop = 0;
	}

	shakeTree(s: TreeSpot) {
		const last = this.shaken.get(s.x);
		// a fresh shake restarts the wobble; leaves only fall once it has calmed a little
		const shed = last === undefined || this.t - last > 0.8;
		this.shaken.set(s.x, this.t);
		this.birds.flush(s.x, s.base - s.h, s.near);
		if (!shed || this.leaves.length > 90) return;
		const n = s.near ? 14 : 8;
		for (let i = 0; i < n; i++) {
			const v = rand(0.15, 0.85); // how far down the crown
			const top = s.oak ? s.base - s.h * 1.05 : s.base - s.h * 1.05;
			const y = lerp(top, s.base - s.h * (s.oak ? 0.4 : 0.15), v);
			const w = s.oak ? s.h * 0.5 : s.h * 0.34 * v;
			this.leaves.push({
				x: s.x + rand(-w, w),
				y,
				vx: rand(-6, 6),
				vy: rand(-2, 2),
				floor: s.base + rand(-1, 2),
				life: rand(0, 0.3),
				ph: rand(0, TAU),
				tone: 2 + Math.floor(rand(0, 2)), // the lit tones, so they show against the crown
				size: (s.near ? 1.5 : 1.1) * rand(0.8, 1.2),
				needle: !s.oak,
			});
		}
	}

	hitBalloon(x: number, y: number, pad: number) {
		const bl = this.balloon;
		const dx = (x - bl.x) / (17 + pad);
		const dy = (y - (bl.y + 1)) / (19 + pad);
		return dx * dx + dy * dy < 1 || (Math.abs(x - bl.x) < 4.5 + pad && y > bl.y + 19 && y < bl.y + 32 + pad);
	}

	burnBalloon() {
		const bl = this.balloon;
		bl.burn = Math.max(bl.burn, 1.8);
		bl.heat = Math.max(bl.heat, 1.6);
		bl.next = Math.max(bl.next, 7);
		bl.swingV += 0.3 * (Math.sign(bl.swing) || 1);
	}

	/** is (x, y) on the train, while it's out of the tunnel? It runs on the mid range, so shift(1) moves it */
	hitTrain(x: number, y: number, pad: number, shift: (i: number) => number) {
		const r = this.rail;
		if (r.wait > 0 || r.s <= 0 || r.s - 47 > RAIL.total) return false;
		// out of sight behind the cliffs in front of it, the meadow, or in the tunnel
		if (y - shift(2) > profileY(2, x) || y > ridgeY(x) || x > RAIL.tunnel - 1.2 + pad * 0.5) return false;
		const ty = y - shift(1);
		for (let s = Math.max(0, r.s - 47); s <= Math.min(r.s, RAIL.total); s += 3) {
			const p = railAt(s);
			if (Math.abs(x - p.x) < 2.5 + pad && Math.abs(ty - (p.y - 4)) < 4.5 + pad) return true;
		}
		return false;
	}

	/** one big billowing cloud from the chimney, and a few seconds' spurt */
	whistle() {
		const r = this.rail;
		if (r.wait > 0) return;
		r.boost = TRAIN_BOOST;
		if (this.railSteam.filter((p) => p.k).length > 8) return;
		const p = railAt(r.s - 1.6);
		for (let i = 0; i < 22; i++) {
			const a = rand(-Math.PI, 0);
			const v = rand(4, 14);
			this.railSteam.push({
				x: p.x + rand(-1.5, 1.5),
				y: p.y - 7.8 - rand(0, 2),
				vx: Math.cos(a) * v,
				vy: Math.sin(a) * v - rand(3, 7),
				life: rand(0, 0.3),
				max: rand(3.4, 4.8),
				k: rand(1.8, 2.9),
			});
		}
	}

	/** wind running out across the grass from x; flowers by day, fireflies after dark */
	gust(x: number, y: number) {
		this.gusts.push({ x, age: 0 });
		if (this.gusts.length > 3) this.gusts.shift();
		const floor = (px: number) => Math.max(ridgeY(px) + 4, MEADOW_BOTTOM - 60);
		if (darkness() > 0.5) {
			for (let i = 0; i < 7; i++) {
				const fx = x + rand(-26, 26);
				this.flies.push({
					x: fx,
					y: clamp(y + rand(-6, 10), floor(fx), MEADOW_BOTTOM),
					vx: rand(-4, 4),
					vy: -rand(4, 9),
					life: rand(0, 0.5),
					max: rand(5, 8),
					ph: rand(0, TAU),
				});
			}
			if (this.flies.length > 35) this.flies.splice(0, this.flies.length - 35);
			return;
		}
		const n = 5 + Math.floor(rand(0, 3));
		for (let i = 0; i < n; i++) {
			const fx = x + rand(-24, 24);
			const fy = clamp(y + rand(-8, 8), floor(fx), MEADOW_BOTTOM - 2);
			// bigger nearer the viewer, like the meadow's own flowers
			const u = (fy - (MEADOW_BOTTOM - 60)) / 60;
			this.blooms.push({ x: fx, y: fy, c: Math.floor(rand(0, 64)), life: -i * 0.07, max: rand(6, 8), r: (1.1 + u * 1.2) * rand(0.85, 1.15) });
		}
		if (this.blooms.length > 40) this.blooms.splice(0, this.blooms.length - 40);
	}

	/** is (x, y), in the ground's units, on the box (while it's home)? pad widens the target */
	hitTardis(x: number, y: number, pad = 4) {
		if (this.tardis.phase !== 'idle') return false;
		const base = ridgeY(TARDIS.x) + 1;
		return Math.abs(x - TARDIS.x) < TARDIS.w * 0.5 + pad && y > base - TARDIS.h - pad - 2 && y < base + pad / 2;
	}

	/** shift(i) moves distant range i vertically, for depth on scroll */
	draw(ctx: CanvasRenderingContext2D, shift: (i: number) => number) {
		const t = this.t;

		drawRanges(
			ctx,
			shift,
			(r, clipped) => {
				if (clipped && r.mist) this.drawClouds(ctx);
				if (!clipped && r === RANGES[0]) this.birds.drawFar(ctx);
				if (!clipped && r === RANGES[1]) this.drawRailway(ctx);
			},
			t,
		);
		ctx.save();
		ctx.translate(0, shift(2));
		drawFog(ctx, 2, t);
		ctx.restore();
		this.drawBalloon(ctx, t);

		this.birds.drawMid(ctx);

		drawRidge(ctx);
		drawFog(ctx, 3, t);
		drawTardis(ctx, this.tardis, t);
		const cat = this.cat;
		drawCabin(ctx, t, this.lightsOn, cat?.door ?? 0);
		const shake = (x: number) => shakeAt(t - (this.shaken.get(x) ?? -99));
		drawTrees(ctx, t, this.wind, shake);
		if (cat && cat.phase !== 'open' && cat.phase !== 'close') drawCat(ctx, cat, t);

		// smoke as a single path, so the plume has one even tone; a burst
		// from a click is thicker, a second, denser tone over it
		for (const thick of [false, true]) {
			ctx.fillStyle = look.smoke;
			ctx.globalAlpha = thick ? 0.42 : 0.32;
			ctx.beginPath();
			for (const p of this.puffs) {
				if (!!p.k !== thick) continue;
				ctx.moveTo(p.x + p.r, p.y);
				ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
			}
			ctx.fill();
		}
		ctx.globalAlpha = 1;

		this.drawKite(ctx, t);

		this.sheep.forEach((s, i) => drawSheep(ctx, s, t, i));
		drawNearTrees(ctx, t, this.wind, shake);
		this.birds.drawFront(ctx);
		this.drawLeaves(ctx);
		drawGrass(ctx, t, this.wind, this.gusts);
		this.drawBlooms(ctx);
		this.drawFlies(ctx, t);
		this.birds.drawNear(ctx);
	}

	/** leaves and needles shaken out of the trees, in the trees' own tones */
	drawLeaves(ctx: CanvasRenderingContext2D) {
		if (!this.leaves.length) return;
		const g = look.trees;
		const sun = look.meadow[0];
		const tones = [shadeOf(g, 2.2), g, lightOf(g, 0.55, sun), lightOf(sun, 0.35, mixColor(highlight(), '#f4eca0', 0.3))];
		for (const l of this.leaves) {
			ctx.save();
			ctx.globalAlpha = Math.min(1, (LEAF_LIFE - l.life) / 0.8, l.life * 6);
			ctx.translate(l.x, l.y);
			// it tips back and forth as it swings down; flat once it lands
			ctx.rotate(l.y < l.floor ? Math.sin(l.life * 5 + l.ph) * 0.9 + (l.needle ? 0.6 : 0) : l.ph * 0.2);
			ctx.fillStyle = tones[l.tone];
			ctx.beginPath();
			if (l.needle) ctx.ellipse(0, 0, 1.2 * l.size, 0.36 * l.size, 0, 0, TAU);
			else ctx.ellipse(0, 0, 0.95 * l.size, 0.5 * l.size, 0, 0, TAU);
			ctx.fill();
			ctx.restore();
		}
		ctx.globalAlpha = 1;
	}

	/** flowers popping up in the meadow: a stem, five petals and an eye */
	drawBlooms(ctx: CanvasRenderingContext2D) {
		if (!this.blooms.length) return;
		const fl = look.flowers ?? ['#fffaf0'];
		const stem = mixColor(look.grass ? look.grass[0] : look.meadow[1], look.meadow[0], 0.25);
		for (const b of this.blooms) {
			if (b.life <= 0) continue;
			// a quick pop with a little overshoot, then it fades
			const u = Math.min(1, b.life / 0.4);
			const pop = 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
			const fade = Math.min(1, (b.max - b.life) / 1.4);
			const r = b.r * pop;
			const h = b.r * 3.2 * Math.min(1, b.life / 0.3);
			const cx = b.x + Math.sin(this.t * 1.6 + b.x) * 0.3 * (h / (b.r * 3.2));
			const cy = b.y - h;
			ctx.globalAlpha = fade;
			ctx.strokeStyle = stem;
			ctx.lineWidth = Math.max(0.35, b.r * 0.3);
			ctx.beginPath();
			ctx.moveTo(b.x, b.y);
			ctx.quadraticCurveTo(b.x, b.y - h * 0.5, cx, cy);
			ctx.stroke();
			if (r > 0.05) {
				ctx.fillStyle = fl[b.c % fl.length];
				ctx.beginPath();
				for (let k = 0; k < 5; k++) {
					const a = (k / 5) * TAU + b.x;
					const px = cx + Math.cos(a) * r * 0.62;
					const py = cy + Math.sin(a) * r * 0.62;
					ctx.moveTo(px + r * 0.5, py);
					ctx.arc(px, py, r * 0.5, 0, TAU);
				}
				ctx.fill();
				ctx.fillStyle = mixColor('#ffd860', fl[b.c % fl.length], 0.25);
				ctx.beginPath();
				ctx.arc(cx, cy, r * 0.38, 0, TAU);
				ctx.fill();
			}
		}
		ctx.globalAlpha = 1;
	}

	/** fireflies: a soft glow round a bright point, blinking slowly */
	drawFlies(ctx: CanvasRenderingContext2D, t: number) {
		if (!this.flies.length) return;
		const glow = (look.flowers && look.flowers[look.flowers.length - 1]) || '#d8ff80';
		for (const f of this.flies) {
			const blink = 0.55 + 0.45 * Math.sin(t * 3.1 + f.ph * 3);
			const a = Math.min(1, f.life * 2, (f.max - f.life) / 1.2) * blink;
			if (a <= 0.02) continue;
			const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 5);
			g.addColorStop(0, withAlpha(glow, 0.5 * a));
			g.addColorStop(1, withAlpha(glow, 0));
			ctx.fillStyle = g;
			ctx.fillRect(f.x - 5, f.y - 5, 10, 10);
			ctx.fillStyle = withAlpha(mixColor(glow, '#ffffff', 0.5), a);
			ctx.beginPath();
			ctx.arc(f.x, f.y, 0.7, 0, TAU);
			ctx.fill();
		}
	}

	/** the railway on the mid range: ledge, viaduct, rail, tunnel, and a small train */
	drawRailway(ctx: CanvasRenderingContext2D) {
		const { pts, trackY, bridge0, bridge1, tunnel } = RAIL;
		const stone = look.range(1, 0.14);
		const lit = 1 - darkness() * 0.6;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		// the ledge cut into the slope, up to the viaduct
		ctx.strokeStyle = look.range(1, 0.07);
		ctx.lineWidth = 3.4;
		ctx.beginPath();
		const onBridge = (x: number) => x > bridge0 + 2 && x < bridge1 - 2;
		pts.forEach(([x, y], i) => {
			if (onBridge(x)) return;
			if (i && !onBridge(pts[i - 1][0])) ctx.lineTo(x, y + 1.2);
			else ctx.moveTo(x, y + 1.2);
		});
		ctx.stroke();

		// the viaduct: an old stone bridge. Round arches on stout piers that
		// flare out towards the valley floor, a ring of arch stones over each
		// opening, a cornice under the deck and a low parapet along the top.
		const deck = 3.4;
		const span = bridge1 - bridge0;
		const n = Math.max(2, Math.round(span / 32));
		const pier = 5;
		const batter = 0.07; // how much the piers widen per unit of depth
		const viaduct = new Path2D();
		viaduct.moveTo(bridge0 - 3, trackY(bridge0 - 3) - 1.4);
		for (let x = bridge0; x <= bridge1 + 3; x += 2) viaduct.lineTo(x, trackY(x) - 1.4);
		for (let x = bridge1 + 3; x >= bridge0 - 3; x -= 2) viaduct.lineTo(x, Math.max(trackY(x), midY(x) + 3));
		viaduct.closePath();
		const arches = new Path2D();
		const rings: { cx: number; spring: number; r: number }[] = [];
		for (let k = 0; k < n; k++) {
			const ox0 = bridge0 + (span * k) / n + pier / 2;
			const ox1 = bridge0 + (span * (k + 1)) / n - pier / 2;
			const cx = (ox0 + ox1) / 2;
			const r = (ox1 - ox0) / 2;
			const spring = trackY(cx) + deck + 1.6 + r;
			if (midY(cx) < spring + 3) continue; // too little room under the deck
			// the opening narrows downwards as the piers flare
			const side = (y: number, s: number) => (s < 0 ? ox0 : ox1) - s * Math.max(0, y - spring) * batter;
			const floor = (x: number) => midY(x) + 3;
			arches.moveTo(side(floor(ox0), -1), floor(ox0));
			arches.lineTo(ox0, spring);
			arches.arc(cx, spring, r, Math.PI, 0);
			arches.lineTo(side(floor(ox1), 1), floor(ox1));
			for (let x = side(floor(ox1), 1); x >= side(floor(ox0), -1); x -= 2) arches.lineTo(x, floor(x));
			arches.closePath();
			rings.push({ cx, spring, r });
		}
		const body = new Path2D(viaduct);
		body.addPath(arches);
		ctx.fillStyle = stone;
		ctx.fill(body, 'evenodd');
		ctx.save();
		ctx.clip(body, 'evenodd');
		// courses of stone across the piers
		ctx.strokeStyle = look.shadow;
		ctx.lineWidth = 0.35;
		ctx.globalAlpha = 0.5;
		ctx.beginPath();
		for (let y = trackY(bridge0) + deck + 4; y < midY((bridge0 + bridge1) / 2) + 4; y += 3.2) {
			ctx.moveTo(bridge0 - 3, y);
			ctx.lineTo(bridge1 + 3, y);
		}
		ctx.stroke();
		ctx.globalAlpha = 1;
		// the side of each pier away from the light
		ctx.fillStyle = look.shadow;
		ctx.beginPath();
		const d = away();
		for (let k = 0; k <= n; k++) {
			const px = bridge0 + (span * k) / n;
			const top = trackY(px) + deck + 1.6;
			ctx.moveTo(px, top);
			ctx.lineTo(px + (d * pier) / 2, top);
			ctx.lineTo(px + d * (pier / 2 + 200 * batter), top + 200);
			ctx.lineTo(px, top + 200);
			ctx.closePath();
		}
		ctx.fill();
		// shade under the cornice
		ctx.globalAlpha = 0.8;
		ctx.beginPath();
		ctx.moveTo(bridge0 - 3, trackY(bridge0 - 3) + deck);
		ctx.lineTo(bridge1 + 3, trackY(bridge1 + 3) + deck);
		ctx.lineTo(bridge1 + 3, trackY(bridge1 + 3) + deck + 1.2);
		ctx.lineTo(bridge0 - 3, trackY(bridge0 - 3) + deck + 1.2);
		ctx.fill();
		ctx.globalAlpha = 1;
		ctx.restore();
		// arch rings: a band of lighter stones round each opening, with a keystone
		ctx.strokeStyle = look.range(1, 0.24);
		ctx.globalAlpha = 0.8 * lit + 0.2;
		ctx.lineWidth = 1.1;
		ctx.lineCap = 'butt';
		ctx.beginPath();
		for (const { cx, spring, r } of rings) {
			ctx.moveTo(cx - r - 0.55, spring);
			ctx.arc(cx, spring, r + 0.55, Math.PI, 0);
		}
		ctx.stroke();
		ctx.fillStyle = look.range(1, 0.24);
		for (const { cx, spring, r } of rings) ctx.fillRect(cx - 0.8, spring - r - 1.4, 1.6, 1.6);
		// the cornice and the parapet's coping catch the light
		ctx.strokeStyle = look.range(1, 0.4);
		ctx.globalAlpha = 0.45 * lit;
		ctx.lineWidth = 0.6;
		ctx.beginPath();
		for (const off of [-1.4, deck - 0.3]) {
			ctx.moveTo(bridge0 - 3, trackY(bridge0 - 3) + off);
			ctx.lineTo(bridge1 + 3, trackY(bridge1 + 3) + off);
		}
		ctx.stroke();
		ctx.globalAlpha = 1;
		ctx.lineCap = 'round';

		// the rail, end to end
		ctx.strokeStyle = look.range(1, 0.23);
		ctx.lineWidth = 0.7;
		ctx.beginPath();
		pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
		ctx.stroke();

		// tunnel portal where the rail ends: an arched opening in a stone face
		// set into the slope, its floor on the track
		const portal = { x: tunnel, floor: trackY(tunnel) + 1.6, hw: 4, side: 5 };
		const arch = (c: CanvasRenderingContext2D | Path2D, grow = 0) => {
			c.moveTo(portal.x - portal.hw - grow, portal.floor);
			c.lineTo(portal.x - portal.hw - grow, portal.floor - portal.side);
			c.arc(portal.x, portal.floor - portal.side, portal.hw + grow, Math.PI, 0);
			c.lineTo(portal.x + portal.hw + grow, portal.floor);
		};
		// the face: a square-cut stone wall with a coping along its top
		const faceTop = portal.floor - portal.side - portal.hw - 3.4;
		ctx.fillStyle = stone;
		ctx.beginPath();
		ctx.moveTo(portal.x - portal.hw - 4, portal.floor);
		ctx.lineTo(portal.x - portal.hw - 3.4, faceTop);
		ctx.lineTo(portal.x + portal.hw + 3.4, faceTop);
		ctx.lineTo(portal.x + portal.hw + 4, portal.floor);
		ctx.closePath();
		ctx.fill();
		ctx.fillStyle = look.range(1, 0.24);
		ctx.fillRect(portal.x - portal.hw - 4.2, faceTop - 1, (portal.hw + 4.2) * 2, 1.2);
		ctx.strokeStyle = look.range(1, 0.24);
		ctx.lineWidth = 1.2;
		ctx.beginPath();
		arch(ctx, 0.6);
		ctx.stroke();
		ctx.fillStyle = mixColor(look.ink, look.range(1, 0), 0.15);
		ctx.beginPath();
		arch(ctx);
		ctx.fill();

		ctx.save();
		// the train fades into the dark of the opening as it enters
		ctx.beginPath();
		ctx.rect(-50, -500, portal.x - portal.hw * 0.3 + 50, 2000);
		ctx.clip();
		this.drawTrain(ctx);
		ctx.restore();
	}

	/**
	 * a little steam train in the same painted style as the rest: an engine
	 * and tender with three carriages, lit on top and shaded beneath, its
	 * windows glowing after dark and a lamp on the front
	 */
	drawTrain(ctx: CanvasRenderingContext2D) {
		const t = this.t;
		const lit = 1 - darkness() * 0.6;
		const air = look.range(1, 0); // the train sits in the same air as the slope
		const paint = mixColor(look.roof, air, 0.5);
		const coach = mixColor(look.trees, air, 0.45);
		const shine = look.range(1, 0.4);
		const dark = mixColor(look.ink, air, 0.25);
		const roof = mixColor(dark, air, 0.2);
		const glass = mixColor(mixColor(look.cabin, air, 0.45), look.window, darkness());

		// steam: one soft plume, so the puffs merge like the cabin's smoke
		ctx.fillStyle = look.smoke;
		ctx.globalAlpha = 0.5;
		ctx.beginPath();
		for (const p of this.railSteam) {
			const u = p.life / p.max;
			const r = (0.9 + u * 3.6) * (p.k ?? 1) * (u > 0.75 ? (1 - u) / 0.25 : 1);
			ctx.moveTo(p.x + r, p.y);
			ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
		}
		ctx.fill();
		ctx.globalAlpha = 1;
		if (this.rail.wait > 0) return;

		// [distance behind the front, length, kind]
		const cars: [number, number, 'engine' | 'tender' | 'coach'][] = [
			[0, 11, 'engine'],
			[12.2, 5, 'tender'],
			[18.6, 8.5, 'coach'],
			[28.5, 8.5, 'coach'],
			[38.4, 8.5, 'coach'],
		];
		cars.forEach(([back, len, kind], i) => {
			// a little slack in the couplings: the carriages ease in and out
			const slack = i > 1 ? Math.sin(t * 1.3 - i * 0.6) * 0.25 * (i - 1) : 0;
			const s = this.rail.s - back - slack;
			if (s < 0 || s - len > RAIL.total + 4) return;
			const p = railAt(s - len / 2);
			const sway = Math.sin(t * 5 + i * 1.7) * 0.18; // a soft rock on the rail
			ctx.save();
			ctx.translate(p.x, p.y - 0.3 - Math.abs(sway) * 0.4);
			ctx.rotate(p.a + sway * 0.03);
			const L = len / 2;
			// running gear: a dark frame with wheels
			ctx.fillStyle = dark;
			ctx.fillRect(-L + 0.4, -1.7, len - 0.8, 1);
			ctx.beginPath();
			const wheels = kind === 'engine' ? [-3.2, -0.6, 2, 4] : kind === 'tender' ? [-1.4, 1.4] : [-L + 1.6, -L + 3, L - 3, L - 1.6];
			for (const wx of wheels) {
				const wr = kind === 'engine' && wx < 2.5 ? 1.15 : 0.8;
				ctx.moveTo(wx + wr, -wr);
				ctx.arc(wx, -wr, wr, 0, Math.PI * 2);
			}
			ctx.fill();
			if (kind === 'engine') {
				// boiler, smokebox, chimney and dome; the cab at the back
				ctx.fillStyle = paint;
				ctx.beginPath();
				ctx.roundRect(-1.6, -5, 6.9, 3.4, [0, 1.6, 1.2, 0]);
				ctx.fill();
				ctx.fillStyle = dark;
				ctx.fillRect(4.6, -4.9, 0.9, 3.3); // smokebox door
				ctx.beginPath(); // chimney with a flared top
				ctx.moveTo(3.1, -5);
				ctx.lineTo(3.3, -7);
				ctx.lineTo(2.9, -7.6);
				ctx.lineTo(4.7, -7.6);
				ctx.lineTo(4.3, -7);
				ctx.lineTo(4.5, -5);
				ctx.fill();
				ctx.fillStyle = paint;
				ctx.beginPath(); // dome
				ctx.arc(0.9, -5, 0.9, Math.PI, 0);
				ctx.fill();
				ctx.beginPath(); // cab
				ctx.rect(-L + 0.2, -7.2, 4.4, 5.6);
				ctx.fill();
				ctx.fillStyle = roof;
				ctx.fillRect(-L - 0.2, -7.9, 5.2, 0.9);
				ctx.fillStyle = glass;
				ctx.fillRect(-L + 1.2, -6.3, 1.8, 1.7);
			} else if (kind === 'tender') {
				ctx.fillStyle = paint;
				ctx.fillRect(-L + 0.3, -5.2, len - 0.6, 3.6);
				ctx.fillStyle = dark; // coal heaped on top
				ctx.beginPath();
				ctx.moveTo(-L + 0.6, -5.2);
				ctx.quadraticCurveTo(0, -6.6, L - 0.6, -5.2);
				ctx.fill();
			} else {
				ctx.fillStyle = coach;
				ctx.beginPath();
				ctx.roundRect(-L + 0.3, -6.2, len - 0.6, 4.6, 0.6);
				ctx.fill();
				ctx.fillStyle = roof; // a curved roof, overhanging a touch
				ctx.beginPath();
				ctx.moveTo(-L, -6);
				ctx.quadraticCurveTo(0, -7.6, L, -6);
				ctx.closePath();
				ctx.fill();
				ctx.fillStyle = glass;
				for (let w = 0; w < 3; w++) ctx.fillRect(-L + 1.2 + w * 2.3, -5.3, 1.5, 1.6);
			}
			// light along the top, shade along the bottom
			ctx.fillStyle = shine;
			ctx.globalAlpha = 0.45 * lit;
			ctx.fillRect(-L + 0.4, kind === 'coach' ? -6.6 : -5.3, len - 0.8, 0.5);
			ctx.globalAlpha = 1;
			ctx.fillStyle = look.shadow;
			ctx.fillRect(-L + 0.3, -2.6, len - 0.6, 1);
			// after dark the windows glow, and the engine carries a lamp
			if (darkness() > 0.05) {
				const g = darkness();
				ctx.fillStyle = withAlpha(look.window, 0.25 * g);
				if (kind === 'coach') ctx.fillRect(-L - 0.5, -6.8, len + 1, 6);
				if (kind === 'engine') {
					const lamp = ctx.createRadialGradient(L + 0.6, -3.4, 0, L + 0.6, -3.4, 7);
					lamp.addColorStop(0, withAlpha(look.window, 0.7 * g));
					lamp.addColorStop(1, withAlpha(look.window, 0));
					ctx.fillStyle = lamp;
					ctx.fillRect(L - 6, -10, 14, 14);
					ctx.fillStyle = look.window;
					ctx.fillRect(L - 0.2, -3.9, 0.9, 0.9);
				}
			}
			ctx.restore();
		});
	}

	// thin mist bands drifting across the massif, like a woodblock print
	clouds = Array.from({ length: 7 }, (_, i) => ({
		x: i * 230 + rand(-60, 60),
		y: rand(140, 235),
		w: rand(110, 240),
		speed: rand(3, 6),
		seed: rand(0, 100),
	}));

	drawClouds(ctx: CanvasRenderingContext2D) {
		ctx.fillStyle = look.mist;
		ctx.globalAlpha = look.mistAlpha;
		ctx.beginPath();
		for (const c of this.clouds) {
			// two or three stacked, offset bars
			const bars = 2 + (Math.floor(c.seed) % 2);
			for (let j = 0; j < bars; j++) {
				const w = c.w * (1 - j * 0.28);
				const x = c.x + Math.sin(c.seed + j * 2.1) * 30 - w / 2;
				const y = c.y + j * 6;
				const h = 3.2 - j * 0.6;
				ctx.roundRect(x, y - h / 2, w, h, h / 2);
			}
		}
		ctx.fill();
		ctx.globalAlpha = 1;
	}

	/**
	 * A hot air balloon, painted flat: a teardrop envelope of cream and
	 * coloured gores, a hard-edged crescent of shade on the side away from the
	 * light, and a wicker basket on its rigging. Now and then the burner fires
	 * and the envelope glows.
	 */
	drawBalloon(ctx: CanvasRenderingContext2D, t: number) {
		const { x, y, burn, swing } = this.balloon;
		const sway = Math.sin(t * 0.9) * 0.04;
		const air = look.range(1, 0.3);
		const body = mixColor(look.balloon, air, 0.12);
		const stripe = mixColor(mixColor(look.balloon, '#fbf3e4', 0.7), air, 0.12);
		const dark = darkness();
		// half-width of the envelope at height y: a round crown that tapers to the mouth
		const TOP = -17;
		const MOUTH = 19;
		const hw = (y: number) =>
			y <= 0 ? 16.5 * Math.sqrt(Math.max(0, 1 - (y / TOP) ** 2)) : 4 + 12.5 * Math.pow(Math.cos((Math.PI / 2) * (y / MOUTH)), 1.15);
		const ys: number[] = [];
		for (let i = 0; i <= 28; i++) ys.push(TOP + (MOUTH - TOP) * (1 - Math.cos((Math.PI * i) / 28)) / 2);

		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(sway);
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';

		// rigging: four lines from the mouth down to the basket, which swings
		// a little under the envelope about the mouth
		const pivot = MOUTH + 1.4;
		const sw = Math.max(-0.5, Math.min(0.5, swing));
		const hang = (bx: number, by: number) => [bx * Math.cos(sw) - (by - pivot) * Math.sin(sw), pivot + bx * Math.sin(sw) + (by - pivot) * Math.cos(sw)];
		ctx.strokeStyle = mixColor(look.ink, air, 0.45);
		ctx.lineWidth = 0.45;
		ctx.beginPath();
		for (const [a, b] of [[-4, -3.2], [-1.4, -1.2], [1.4, 1.2], [4, 3.2]]) {
			ctx.moveTo(a, pivot);
			const [hx, hy] = hang(b, 26.5);
			ctx.lineTo(hx, hy);
		}
		ctx.stroke();

		// envelope
		const outline = new Path2D();
		ys.forEach((yy, i) => (i ? outline.lineTo(hw(yy), yy) : outline.moveTo(hw(yy), yy)));
		for (let i = ys.length - 1; i >= 0; i--) outline.lineTo(-hw(ys[i]), ys[i]);
		outline.closePath();
		ctx.fillStyle = body;
		ctx.fill(outline);
		ctx.save();
		ctx.clip(outline);
		// gores: every other one cream
		const N = 12;
		const spin = 0.13;
		ctx.fillStyle = stripe;
		for (let k = 0; k < N; k += 2) {
			const p0 = spin + (k * Math.PI * 2) / N;
			const p1 = p0 + (Math.PI * 2) / N;
			if (Math.cos((p0 + p1) / 2) < -0.2) continue; // round the back
			const a0 = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, Math.atan2(Math.sin(p0), Math.max(0, Math.cos(p0)))));
			const a1 = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, Math.atan2(Math.sin(p1), Math.max(0, Math.cos(p1)))));
			ctx.beginPath();
			ys.forEach((yy, i) => (i ? ctx.lineTo(Math.sin(a0) * hw(yy), yy) : ctx.moveTo(Math.sin(a0) * hw(yy), yy)));
			for (let i = ys.length - 1; i >= 0; i--) ctx.lineTo(Math.sin(a1) * hw(ys[i]), ys[i]);
			ctx.closePath();
			ctx.fill();
		}
		// seams between the gores, faint
		ctx.strokeStyle = withAlpha(look.shadow, 0.35 * (1 - dark * 0.6));
		ctx.lineWidth = 0.35;
		ctx.beginPath();
		for (let k = 0; k < N; k++) {
			const p = spin + (k * Math.PI * 2) / N;
			if (Math.cos(p) <= 0) continue;
			ys.forEach((yy, i) => (i ? ctx.lineTo(Math.sin(p) * hw(yy), yy) : ctx.moveTo(Math.sin(p) * hw(yy), yy)));
		}
		ctx.stroke();
		// shade: everything outside the envelope's outline nudged towards the
		// light, a flat crescent down the far side
		const d = away();
		const shifted = new Path2D();
		shifted.rect(-30, TOP - 10, 60, MOUTH - TOP + 30);
		shifted.addPath(outline, new DOMMatrix().translate(-d * 4.5, -3.5));
		ctx.fillStyle = look.shadow;
		ctx.fill(shifted, 'evenodd');
		if (dark < 0.5) ctx.fill(shifted, 'evenodd'); // the night's shadow is deep enough once
		// and a small flat glint near the top on the lit side
		ctx.fillStyle = withAlpha('#fff8ea', 0.35 * (1 - dark * 0.7));
		ctx.beginPath();
		ctx.ellipse(-d * 7.5, -9, 1.6, 3.2, d * 0.5, 0, TAU);
		ctx.fill();
		// the burner's glow, lighting it from inside
		const glow = Math.min(1, burn * 3) * (0.35 + dark * 0.55);
		if (glow > 0.01) {
			const g = ctx.createRadialGradient(0, MOUTH, 1, 0, 6, 22);
			g.addColorStop(0, `rgba(255,190,110,${glow})`);
			g.addColorStop(1, 'rgba(255,170,90,0)');
			ctx.fillStyle = g;
			ctx.fillRect(-20, TOP - 2, 40, MOUTH - TOP + 4);
		}
		ctx.restore();
		// the skirt round the mouth
		ctx.fillStyle = mixColor(body, look.shadow, 0.45);
		ctx.beginPath();
		ctx.moveTo(-4.2, MOUTH - 0.5);
		ctx.lineTo(4.2, MOUTH - 0.5);
		ctx.lineTo(3.4, MOUTH + 1.6);
		ctx.lineTo(-3.4, MOUTH + 1.6);
		ctx.closePath();
		ctx.fill();

		// burner flame (longer in a big burst)
		if (burn > 0) {
			const f = (2.2 + Math.sin(t * 40) * 0.6 + Math.sin(t * 23) * 0.4) * (1 + Math.min(1, this.balloon.heat) * 0.6);
			ctx.fillStyle = 'rgba(255,214,140,0.9)';
			ctx.beginPath();
			ctx.moveTo(-1, MOUTH + 3.2);
			ctx.quadraticCurveTo(0, MOUTH + 1 - f, 1, MOUTH + 3.2);
			ctx.fill();
		}

		// basket: wicker, a darker rim, the weave, and its side in shadow
		ctx.translate(0, pivot);
		ctx.rotate(sw);
		ctx.translate(0, -pivot);
		const wicker = mixColor(mixColor('#a8754a', look.figure, 0.25 + dark * 0.5), air, 0.15);
		ctx.fillStyle = wicker;
		ctx.beginPath();
		ctx.moveTo(-3.6, 26.5);
		ctx.lineTo(3.6, 26.5);
		ctx.lineTo(3.1, 31.5);
		ctx.quadraticCurveTo(0, 32.1, -3.1, 31.5);
		ctx.closePath();
		ctx.fill();
		ctx.save();
		ctx.clip();
		ctx.fillStyle = withAlpha(look.shadow, 0.6);
		ctx.fillRect(d > 0 ? 0.8 : -4, 26, 3.2, 7);
		ctx.strokeStyle = withAlpha(look.shadow, 0.5);
		ctx.lineWidth = 0.3;
		ctx.beginPath();
		for (const wy of [28.2, 29.9]) {
			ctx.moveTo(-4, wy);
			ctx.lineTo(4, wy);
		}
		ctx.stroke();
		ctx.restore();
		ctx.fillStyle = mixColor(wicker, look.shadow, 0.5);
		ctx.fillRect(-3.9, 26, 7.8, 1.1);
		ctx.restore();
	}

	drawKite(ctx: CanvasRenderingContext2D, t: number) {
		// the two of us on the hill, seen from behind, looking out over the
		// valley: her on the left, him on the right with an arm round her
		// shoulders, flying the kite with the other hand
		const gx = 858; // her
		const gy = ridgeY(gx) + 0.5;
		const mx = 865; // him
		const my = ridgeY(mx) + 0.5;
		const tug = Math.sin(t * 1.7) * 0.4; // the string tugs his hand
		const kiteHand = { x: mx + 4.6, y: my - 14.2 + tug };
		groundShadow(ctx, (gx + mx) / 2, Math.max(gy, my), 7);
		// their own colours, but quiet: softened by the air between, and going
		// to silhouette as it gets dark, so they sit in the scene
		const dark = darkness();
		const ink = mixColor(look.figure, look.range(1, 0.1), 0.35);
		const col = (c: string) => mixColor(mixColor(c, look.range(1, 0.1), 0.3), ink, Math.min(1, dark * 0.85));
		const parka = col('#56653f');
		const collar = col('#a89e84');
		const trousers = col('#2f2824');
		const herHair = col('#2b1f1b');
		const jacket = col('#2c3753');
		const jeans = col('#323b52');
		const hisHair = col('#b89562');
		const skin = col('#d6a588');
		const side = away();
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		/** a flat sliver of shade down the side of a shape away from the light */
		const shadeSide = (c: string, x0: number, x1: number, y0: number, y1: number) => {
			ctx.fillStyle = shadeOf(c, 1.3);
			const w = (x1 - x0) * 0.28;
			ctx.fillRect(side > 0 ? x1 - w : x0, y0, w, y1 - y0);
		};

		// her: a parka to mid-thigh, dark trousers, shoulder-length dark hair
		const hH = 15.2;
		const hSh = gy - hH * 0.78; // shoulders
		const hHem = gy - hH * 0.33;
		ctx.fillStyle = trousers;
		ctx.fillRect(gx - 1.7, hHem - 0.5, 1.4, gy - hHem + 0.5);
		ctx.fillRect(gx + 0.3, hHem - 0.5, 1.4, gy - hHem + 0.5);
		ctx.fillStyle = parka;
		ctx.beginPath();
		ctx.moveTo(gx - 2.2, hSh + 0.9);
		ctx.quadraticCurveTo(gx - 2.3, hSh, gx - 1.2, hSh);
		ctx.lineTo(gx + 1.2, hSh);
		ctx.quadraticCurveTo(gx + 2.3, hSh, gx + 2.2, hSh + 0.9);
		ctx.lineTo(gx + 2.6, hHem);
		ctx.lineTo(gx - 2.6, hHem);
		ctx.closePath();
		ctx.fill();
		shadeSide(parka, gx - 2.6, gx + 2.6, hSh + 0.6, hHem);
		// her left arm hangs; the right one goes round his back
		ctx.strokeStyle = parka;
		ctx.lineWidth = 1.3;
		ctx.beginPath();
		ctx.moveTo(gx - 2, hSh + 1);
		ctx.lineTo(gx - 2.7, gy - hH * 0.42);
		ctx.stroke();
		// the hood's fleece collar
		ctx.fillStyle = collar;
		ctx.beginPath();
		ctx.ellipse(gx, hSh + 0.2, 1.7, 0.7, 0, 0, TAU);
		ctx.fill();
		// hair: a round head, falling to the shoulders, wavy, lifted by the wind
		const blow = Math.sin(t * 2.1) * 0.4 + this.wind * 0.6;
		const hr = hH * 0.125;
		const hy = gy - hH * 0.89;
		ctx.fillStyle = herHair;
		ctx.beginPath();
		ctx.arc(gx, hy, hr + 0.2, Math.PI, 0);
		ctx.quadraticCurveTo(gx + hr + 0.8 + blow * 0.4, hy + hr, gx + hr + 0.9 + blow, hSh + 0.9);
		ctx.quadraticCurveTo(gx + 0.6, hSh + 0.2, gx, hSh + 1.1);
		ctx.quadraticCurveTo(gx - 0.8, hSh + 0.3, gx - hr - 0.7 + blow * 0.3, hSh + 0.8);
		ctx.quadraticCurveTo(gx - hr - 0.6, hy + hr, gx - hr - 0.2, hy);
		ctx.fill();

		// him: taller, a navy jacket to the hips, jeans, short sandy hair
		const mH = 17;
		const mSh = my - mH * 0.78;
		const mHip = my - mH * 0.42;
		ctx.fillStyle = jeans;
		ctx.fillRect(mx - 1.9, mHip, 1.6, my - mHip);
		ctx.fillRect(mx + 0.3, mHip, 1.6, my - mHip);
		ctx.fillStyle = jacket;
		ctx.beginPath();
		ctx.moveTo(mx - 2.7, mSh + 1);
		ctx.quadraticCurveTo(mx - 2.8, mSh, mx - 1.5, mSh);
		ctx.lineTo(mx + 1.5, mSh);
		ctx.quadraticCurveTo(mx + 2.8, mSh, mx + 2.7, mSh + 1);
		ctx.lineTo(mx + 2.6, mHip + 1.3);
		ctx.lineTo(mx - 2.6, mHip + 1.3);
		ctx.closePath();
		ctx.fill();
		shadeSide(jacket, mx - 2.6, mx + 2.6, mSh + 0.6, mHip + 1.3);
		// his head: the back of it, mostly hair, a little neck below
		const mr = mH * 0.12;
		const my2 = my - mH * 0.89;
		ctx.fillStyle = skin;
		ctx.fillRect(mx - 0.7, my2 + mr - 0.6, 1.4, mSh - my2 - mr + 0.9);
		// ears either side, then the hair over the back of the head, tousled on top
		ctx.beginPath();
		ctx.ellipse(mx - mr, my2 + 0.2, 0.45, 0.7, 0, 0, TAU);
		ctx.ellipse(mx + mr, my2 + 0.2, 0.45, 0.7, 0, 0, TAU);
		ctx.fill();
		ctx.fillStyle = hisHair;
		ctx.beginPath();
		ctx.arc(mx, my2, mr, 0, TAU);
		for (const [ox, oy, r] of [[-0.45, -0.75, 0.55], [0.1, -0.95, 0.6], [0.6, -0.7, 0.5]]) {
			ctx.moveTo(mx + ox * mr + r * mr, my2 + oy * mr);
			ctx.arc(mx + ox * mr, my2 + oy * mr, r * mr, 0, TAU);
		}
		ctx.fill();
		// the nape, where the hair is cut short
		ctx.fillStyle = shadeOf(hisHair, 1.2);
		ctx.fillRect(mx - mr * 0.6, my2 + mr * 0.55, mr * 1.2, 0.5);
		ctx.fillStyle = jacket; // the jacket's raised collar
		ctx.fillRect(mx - 1.4, mSh - 0.5, 2.8, 1);
		// arms: one round her shoulders, the other up, flying the kite
		ctx.strokeStyle = jacket;
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(mx - 2.3, mSh + 0.9);
		ctx.quadraticCurveTo(gx + 1, hSh + 0.4, gx - 1.9, hSh + 0.6);
		ctx.moveTo(mx + 2.3, mSh + 0.9);
		ctx.lineTo(kiteHand.x, kiteHand.y + 0.6);
		ctx.stroke();
		ctx.fillStyle = skin;
		ctx.beginPath();
		ctx.arc(gx - 2.1, hSh + 0.8, 0.55, 0, TAU);
		ctx.moveTo(kiteHand.x + 0.6, kiteHand.y);
		ctx.arc(kiteHand.x, kiteHand.y, 0.6, 0, TAU);
		ctx.fill();
		ctx.fillStyle = ink;
		ctx.strokeStyle = ink;

		// kite rides the wind; the string is tied on at the bridle, so it stays
		// with the kite all the way round a loop
		const { kx, ky, tilt } = this.kitePos();
		ctx.lineWidth = 0.6;
		ctx.globalAlpha = 0.6;
		ctx.beginPath();
		ctx.moveTo(kiteHand.x, kiteHand.y);
		ctx.quadraticCurveTo(kiteHand.x + 36, kiteHand.y - 8, kx - Math.sin(tilt) * 5, ky + Math.cos(tilt) * 5);
		ctx.stroke();
		ctx.globalAlpha = 1;

		ctx.save();
		ctx.translate(kx, ky);
		ctx.rotate(tilt);
		ctx.beginPath();
		ctx.moveTo(0, -8);
		ctx.lineTo(5, 0);
		ctx.lineTo(0, 6);
		ctx.lineTo(-5, 0);
		ctx.closePath();
		ctx.fill();
		// tail with little bows, waving
		ctx.lineWidth = 0.7;
		ctx.beginPath();
		ctx.moveTo(0, 6);
		let tx = 0;
		let ty = 6;
		for (let i = 1; i <= 6; i++) {
			tx = Math.sin(t * 4 - i * 0.9) * 2.5 * (i / 6) - i * 1.2;
			ty = 6 + i * 4;
			ctx.lineTo(tx, ty);
		}
		ctx.stroke();
		for (const i of [2, 4]) {
			const bx = Math.sin(t * 4 - i * 0.9) * 2.5 * (i / 6) - i * 1.2;
			const by = 6 + i * 4;
			ctx.beginPath();
			ctx.moveTo(bx - 2, by - 1.5);
			ctx.lineTo(bx + 2, by + 1.5);
			ctx.lineTo(bx + 2, by - 1.5);
			ctx.lineTo(bx - 2, by + 1.5);
			ctx.closePath();
			ctx.fill();
		}
		ctx.restore();
	}
}

// a woolly sheep with a dark face and legs, shaded like the clouds. At
// night it lies down, head on the grass, breathing slowly, and dozes off.
function drawSheep(ctx: CanvasRenderingContext2D, s: Sheep, t: number, i: number) {
	const ground = ridgeY(s.x) + 1;
	// ease the lying down, so it settles rather than drops
	const r = s.rest * s.rest * (3 - 2 * s.rest);
	const breathe = Math.sin(t * 1.4 + i * 2) * 0.3 * r;
	// a bouncy run, or a startled jump straight up
	const running = (s.run ?? 0) > 0;
	const bounce = running ? Math.abs(Math.sin(s.step * 0.5)) * 1.8 : 0;
	const jump = s.hop ? Math.sin(Math.PI * (1 - s.hop / SHEEP_HOP)) * 4.5 : 0;
	const y = ground - lerp(6.5, 3.6, r) - breathe - bounce - jump; // body centre
	const leg = s.state === 'walk' && r === 0 ? Math.sin(s.step) * (running ? 1.7 : 0.9) : jump > 0.5 ? 0.8 : 0;
	const face = mixColor(look.figure, look.sheep, 0.2);
	groundShadow(ctx, s.x, ground, 6);
	// legs fold away under the body as it lies down
	if (r < 0.95) {
		ctx.strokeStyle = face;
		ctx.lineCap = 'round';
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (const [lx, dir] of [[-3.2, 1], [-1.8, -1], [2, 1], [3.4, -1]] as const) {
			ctx.moveTo(s.x + lx, y + 2);
			ctx.lineTo(s.x + lx + leg * dir, Math.min(ground, y + 2 + 4.5));
		}
		ctx.stroke();
	}
	// woolly body: one path of overlapping puffs, settling wider when lying
	const spread = 1 + r * 0.1;
	// painted flat: the fleece in its shade tone, then the lit wool over it,
	// shifted up towards the light, so a rim of shade is left underneath
	const puffs = [[-3.6, 0.4, 2.8], [-1.6, -1.6, 3], [1.4, -1.8, 3], [3.8, 0.2, 2.7], [0, 1, 3.1], [-0.2, -0.4, 3.2]] as const;
	const fleece = (shrink: number, dx: number, dy: number) => {
		const p = new Path2D();
		for (const [ox, oy, rr] of puffs) {
			p.moveTo(s.x + ox * spread + dx + rr * shrink, y + oy + dy);
			p.arc(s.x + ox * spread + dx, y + oy + dy, rr * shrink, 0, TAU);
		}
		return p;
	};
	const body = fleece(1, 0, 0);
	ctx.fillStyle = shadeOf(look.sheep, 1.2);
	ctx.fill(body);
	ctx.save();
	ctx.clip(body);
	ctx.fillStyle = look.sheep;
	ctx.fill(fleece(0.88, -away() * 0.5, -0.8));
	// curls in the wool: little arcs in the shade tone
	ctx.strokeStyle = shadeOf(look.sheep, 0.9);
	ctx.lineWidth = 0.35;
	ctx.beginPath();
	puffs.forEach(([ox, oy, rr], k) => {
		const px = s.x + ox * spread + (hash(k, i) - 0.5) * rr;
		const py = y + oy + (hash(i, k) - 0.3) * rr * 0.6;
		ctx.moveTo(px + 0.9, py);
		ctx.arc(px, py, 0.9, 0, Math.PI * 1.1);
	});
	ctx.stroke();
	ctx.restore();
	// head: up when walking, lowered to the grass when grazing, and when
	// asleep resting on the ground, tucked in beside the body
	const graze = s.state === 'graze' && !s.alert ? 1 - r : 0;
	const hx = s.x + s.dir * lerp(6.2 + graze * 0.6, 5.4, r);
	const hy = lerp(y - 1.5 + graze * (4 + Math.sin(s.timer * 3) * 0.5), ground - 1.9, r);
	const tilt = s.dir * lerp(0.35 + graze * 0.5, 0.12, r);
	ctx.fillStyle = face;
	ctx.beginPath();
	ctx.ellipse(hx, hy, 2.3, 1.5, tilt, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath(); // ears: sticking out sideways, drooping when asleep
	ctx.ellipse(hx - s.dir * 1.5, hy - 1.1 + r * 0.6, 1.3, 0.55, -s.dir * lerp(0.4, -0.3, r), 0, Math.PI * 2);
	ctx.fill();
	// a tuft of wool on the crown
	ctx.fillStyle = look.sheep;
	ctx.beginPath();
	ctx.arc(hx - s.dir * 0.9, hy - 1.2, 1.1, 0, Math.PI * 2);
	ctx.fill();

	// fast asleep: a little z drifts up now and then
	if (r > 0.95) {
		const period = 3.2;
		const u = ((t + i * 1.1) % period) / period;
		if (u < 0.75) {
			const k = u / 0.75;
			const zx = s.x + s.dir * 3 + Math.sin(k * 5 + i) * 1.2 + k * 3;
			const zy = y - 5 - k * 9;
			const z = 0.9 + k * 0.9;
			ctx.strokeStyle = look.sheep;
			ctx.globalAlpha = Math.sin(Math.PI * k) * 0.8;
			ctx.lineWidth = 0.5;
			ctx.lineJoin = 'round';
			ctx.beginPath();
			ctx.moveTo(zx - z, zy - z);
			ctx.lineTo(zx + z, zy - z);
			ctx.lineTo(zx - z, zy + z);
			ctx.lineTo(zx + z, zy + z);
			ctx.stroke();
			ctx.globalAlpha = 1;
		}
	}
}
