// Shared palette, world size and small helpers for the scene layers.

export const CREAM = '#ece7da';
export const INK = '#0f0f0f';

/** The world is 1440 units wide; heights are altitudes in the same units. */
export const WORLD_W = 1440;
/** Altitude of the top of the page; the world (and page) height is fixed. */
export const CEILING = 3400;
/** Plain meadow below altitude 0 that closes off the page. */
export const DEPTH = 50;
/**
 * How the world fits the screen. Wide screens show all 1440 units. Narrower
 * ones crop the sides, but never shrink the world below MAX_ZOOM, and a phone
 * is zoomed in until it shows PHONE_VIEW units across, so the scene and the
 * text stay a readable size. (World.astro mirrors this in CSS as --u.)
 */
export const PHONE_VIEW = 620;
export const MAX_ZOOM = 0.75;
export const worldScale = (w: number) => Math.max(w / WORLD_W, Math.min(MAX_ZOOM, w / PHONE_VIEW));
/**
 * The world x a cropped view centres on: the middle when little is cropped,
 * moving over to the cabin side of the valley as the view narrows, so the
 * cabin, its time machine and the people on the hill stay in the picture.
 */
const FOCUS_X = 930;
export const focusX = (visible: number) => {
	const k = Math.min(1, Math.max(0, (WORLD_W - visible) / (WORLD_W - PHONE_VIEW)));
	const f = WORLD_W / 2 + (FOCUS_X - WORLD_W / 2) * k;
	return Math.min(WORLD_W - visible / 2, Math.max(visible / 2, f));
};

export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Blend from the sky colour (0) to cream (1). */
export const mixRgb = (f: number) => {
	const m = (c: number, b: number) => Math.round(b + (c - b) * f);
	return `rgb(${m(236, 15)},${m(231, 15)},${m(218, 15)})`;
};
export const cream = (a: number) => `rgba(236,231,218,${a})`;

/** Where the camera is looking, all in world units. */
export type View = {
	/** altitude at the vertical centre of the screen */
	cam: number;
	/** visible altitude range */
	top: number;
	bottom: number;
	/** visible x range (narrow screens crop the sides) */
	left: number;
	right: number;
	/** altitude of the top of the page */
	ceiling: number;
	/** camera altitude when scrolled to the very top / bottom */
	camTop: number;
	camBottom: number;
	/** pointer position in world coords, if any */
	pointer: { x: number; alt: number } | null;
};

/**
 * Depth on scroll: a layer with depth p (1 = near, 0 = infinitely far)
 * scrolls at p times the page speed. `anchor` is the camera altitude at
 * which the layer sits exactly where it was authored.
 * Returns the y offset to translate by (world y = -altitude).
 */
export const parallax = (view: View, anchor: number, p: number) => -(view.cam - anchor) * (1 - p);

/**
 * What a click on something in the scene does, or null when nothing is there.
 * Each layer has a hit(...) that hit-tests its own objects, front to back, in
 * its own coordinates, and returns the action for the first one under the
 * pointer. The world uses the same test for the hover cursor, so hit() must
 * not change anything itself: only the returned action may.
 */
export type Poke = (() => void) | null;

export interface Layer {
	update(dt: number, view: View): void;
	draw(ctx: CanvasRenderingContext2D, view: View): void;
}

// ---------- looks ----------
// How the ground and the sky are painted at each time of day. The slider
// blends between them (see TIMES and setTime below).

type Hex = string;
const hex = (h: Hex) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** mix two hex colours, t in 0..1 */
export const mixHex = (a: Hex, b: Hex, t: number) => {
	const A = hex(a);
	const B = hex(b);
	const u = clamp(t, 0, 1);
	return `rgb(${A.map((c, i) => Math.round(c + (B[i] - c) * u)).join(',')})`;
};
/** piecewise colour ramp over [position, colour] stops */
export const ramp = (stops: [number, Hex][]) => (f: number) => {
	if (f <= stops[0][0]) return mixHex(stops[0][1], stops[0][1], 0);
	for (let i = 1; i < stops.length; i++) {
		const [p1, c1] = stops[i];
		if (f <= p1) {
			const [p0, c0] = stops[i - 1];
			return mixHex(c0, c1, (f - p0) / (p1 - p0 || 1));
		}
	}
	return mixHex(stops[stops.length - 1][1], stops[stops.length - 1][1], 0);
};

export type Tones = { shade: [number, number]; lit: [number, number]; cap: number };

export type Look = {
	name: string;
	label: string;
	/** sky colour by altitude, painted behind everything; null leaves the page background */
	sky: [number, Hex][] | null;
	/** a soft glow in the sky (sun or moon), behind the clouds */
	glow?: { x: number; alt: number; r: number; color: Hex; alpha: number; disc?: number; core?: Hex };
	/**
	 * the moon: a young crescent in the west, lit on the side facing the set
	 * sun. Its positions across the times lie on one line, so as the slider
	 * moves it sinks steadily towards the western horizon, fading in at dusk
	 * and out before dawn.
	 */
	moon?: { x: number; alt: number; r: number; alpha: number };
	/** where the light comes from, horizontally: -1 from the left … 1 from the right */
	light?: number;
	/** stars low in the sky (space has its own); 0 … 1 */
	stars?: number;
	/** fog banks lying in the valley between the ranges, and mist over the meadow */
	fog?: { color: Hex; alpha: number };
	/** foreground grass along the bottom of the page: [dark blades, light blades] */
	grass?: [Hex, Hex];
	/** distant range i (0 far … 2 cliffs); d lifts it towards the light (snow, ledges) */
	range: (i: number, d: number) => string;
	/** fill over the shadow faces of the ranges */
	shadow: string;
	/** valley mist that pools in front of each layer, for aerial perspective */
	haze: { color: Hex; alpha: [number, number, number] } | null;
	/** cloud colour ramp and the tones the three cloud layers use */
	cloud: (f: number) => string;
	tones: { far: Tones; mid: Tones; near: Tones };
	/** how far up the clouds the shaded underside reaches (0.2 = a thin base) */
	cloudShadow?: number;
	/** how wide the shadow rim on the lower right of every bump is (1 = default) */
	cloudRim?: number;
	/** long flat stratus bands drawn across the cumulus */
	stratus?: { color: Hex; alpha: number };
	/** thin mist bands and wisps */
	mist: string;
	mistAlpha: number;
	wisp: string;
	/** meadow, top of the crest → foreground */
	meadow: [Hex, Hex];
	trees: string;
	flowers: Hex[] | null;
	/** people, kite and birds */
	figure: string;
	birds: string;
	sheep: string;
	balloon: string;
	cabin: string;
	roof: string;
	window: string;
	smoke: string;
	/** small dark details: gores, cockpit, door */
	ink: string;
};

/** clouds lit like the reference: bright tops, soft shaded undersides */
const BRIGHT_TONES = {
	far: { shade: [0.42, 0.5], lit: [0.62, 0.74], cap: 0.82 },
	mid: { shade: [0.5, 0.58], lit: [0.72, 0.86], cap: 0.94 },
	near: { shade: [0.52, 0.62], lit: [0.78, 0.92], cap: 1 },
} satisfies Look['tones'];

/** a range colour function from a base colour per layer and a light colour */
const ranges = (base: [Hex, Hex, Hex], light: Hex) => (i: number, d: number) => mixHex(base[i], light, d * 1.5);

export const LOOKS: Look[] = [
	{
		// first light: the night's indigo still overhead, easing through
		// lavender and rose to a band of molten gold on the eastern horizon.
		// Clouds catch the sun from below in gold and pink over cool slate
		// shadows, the valleys are full of fog lit warm, the meadow still
		// blue with dew, the last stars fading
		name: 'sunrise',
		label: 'Sunrise',
		sky: [[1750, '#070a1e'], [1400, '#1a2460'], [1000, '#3e4a98'], [700, '#7a72b8'], [450, '#c48ab8'], [250, '#f4a0a0'], [110, '#ffc890'], [0, '#ffe2a0']],
		glow: { x: 0, alt: 0, r: 900, color: '#ffd28a', alpha: 0.7, disc: 26, core: '#fff4d0' },
		// the crescent, low in the west, fading as the sky brightens
		moon: { x: 1100, alt: 525, r: 22, alpha: 0.3 },
		light: -1,
		stars: 0.12,
		range: ranges(['#a08ec0', '#5a5a96', '#2e2e66'], '#ffd0a8'),
		shadow: 'rgba(20,20,70,0.3)',
		haze: { color: '#f0b8b0', alpha: [0.3, 0.45, 0.2] },
		cloud: ramp([[0, '#2a2e70'], [0.38, '#5a5ca0'], [0.54, '#9a86b8'], [0.68, '#f0a0a0'], [0.82, '#ffc488'], [0.93, '#ffe0a8'], [1, '#fff4d8']]),
		tones: {
			far: { shade: [0.34, 0.44], lit: [0.64, 0.8], cap: 0.9 },
			mid: { shade: [0.38, 0.48], lit: [0.72, 0.88], cap: 0.97 },
			near: { shade: [0.4, 0.5], lit: [0.76, 0.92], cap: 1 },
		},
		cloudShadow: 0.42,
		cloudRim: 2.2,
		fog: { color: '#ffd8c0', alpha: 0.85 },
		stratus: { color: '#e89aa0', alpha: 0.75 },
		mist: '#ffd0b8',
		mistAlpha: 0.4,
		wisp: '#ffb8a0',
		meadow: ['#5a7a8a', '#2e4660'],
		trees: '#2e4660',
		flowers: ['#7a96b0', '#a8b8d0', '#ffd8a0', '#f8b8c0'],
		figure: '#1e2a48',
		birds: '#2a2a58',
		sheep: '#ffe4d4',
		balloon: '#ff9a70',
		cabin: '#e8d4d0',
		roof: '#b8605a',
		window: '#ffc860',
		smoke: '#f0d4d8',
		ink: '#1e2440',
		grass: ['#22384e', '#a8b8c8'],
	},
	{
		// after the house on the island: a calm, hazy morning. Steel-teal sky
		// fading to a misty grey-blue horizon, cumulus lit apricot with dusty
		// mauve shadows, long flat mauve stratus across them, an olive meadow,
		// a white cabin with a terracotta roof
		name: 'morning',
		label: 'Morning',
		sky: [[1800, '#0f0f0f'], [1450, '#24475e'], [1050, '#4f88a2'], [650, '#78a6ba'], [300, '#a8c3ce'], [120, '#cfd5d6'], [0, '#e6d9d0']],
		glow: { x: 200, alt: 260, r: 820, color: '#ffe2c8', alpha: 0.38, disc: 0 },
		// the crescent has set by now; it keeps sinking as it fades
		moon: { x: 1130, alt: 470, r: 24, alpha: 0 },
		light: -1,
		range: ranges(['#b9b5c8', '#8494a3', '#606a80'], '#fbe4d4'),
		shadow: 'rgba(40,40,70,0.2)',
		haze: { color: '#dcd6d6', alpha: [0.34, 0.52, 0.24] },
		cloud: ramp([[0, '#5e5672'], [0.4, '#a092a8'], [0.58, '#cbb2bc'], [0.76, '#f5d6c6'], [0.9, '#fde7d8'], [1, '#fff6ee']]),
		tones: {
			far: { shade: [0.38, 0.46], lit: [0.66, 0.78], cap: 0.86 },
			mid: { shade: [0.4, 0.5], lit: [0.74, 0.88], cap: 0.95 },
			near: { shade: [0.42, 0.52], lit: [0.78, 0.92], cap: 1 },
		},
		cloudShadow: 0.34,
		cloudRim: 1.8,
		fog: { color: '#f6eeea', alpha: 0.8 },
		stratus: { color: '#a3879a', alpha: 0.88 },
		mist: '#f0e0d6',
		mistAlpha: 0.35,
		wisp: '#e8cfc4',
		meadow: ['#b9c47c', '#86a060'],
		trees: '#647f56',
		flowers: ['#fbf3e6', '#f0dc94', '#ecbcc0', '#ffffff', '#c8d8f0'],
		figure: '#4a4a5c',
		birds: '#f4ead8',
		sheep: '#f4ede4',
		balloon: '#e8957a',
		cabin: '#efe6dc',
		roof: '#d98d6a',
		window: '#3a3a48',
		smoke: '#f4ede4',
		ink: '#3a3a48',
		grass: ['#6f8a52', '#d8dc9c'],
	},
	{
		// late, warm afternoon: azure overhead easing to a honeyed horizon, clouds
		// lit warm gold with lavender shadows, blue-lavender peaks, a meadow
		// glowing yellow-green in low sun
		name: 'afternoon',
		label: 'Afternoon',
		sky: [[1800, '#0f0f0f'], [1450, '#15407e'], [1050, '#2f78c0'], [600, '#6aa8d8'], [250, '#b8d4e0'], [60, '#f6e2b8'], [0, '#fbdca0']],
		glow: { x: 950, alt: 690, r: 820, color: '#ffe6a8', alpha: 0.6, disc: 30, core: '#fff8e0' },
		light: 0.4,
		range: ranges(['#aab0d4', '#5d7598', '#3b4a6e'], '#ffe8c8'),
		shadow: 'rgba(40,40,90,0.22)',
		haze: { color: '#f6e6c8', alpha: [0.3, 0.45, 0.2] },
		cloud: ramp([[0, '#4a4a80'], [0.38, '#8e8cb8'], [0.52, '#b8b2d0'], [0.64, '#e4d8e0'], [0.76, '#fdebd0'], [0.9, '#fff6e4'], [1, '#fffcf4']]),
		tones: BRIGHT_TONES,
		mist: '#fff4e0',
		mistAlpha: 0.45,
		wisp: '#fff6e4',
		meadow: ['#c8d860', '#6e9a3a'],
		trees: '#3f6a34',
		flowers: ['#fffaf0', '#ffd24a', '#ffae5a', '#f6a3b0'],
		figure: '#2a2a3a',
		birds: '#fff6e4',
		sheep: '#fff8ec',
		balloon: '#e86a4a',
		cabin: '#fff3e0',
		roof: '#c85c3a',
		window: '#2a2a3a',
		smoke: '#ffffff',
		ink: '#2a2a3a',
		grass: ['#4f7a2e', '#e8e890'],
	},
	{
		// after the painting: cerulean overhead falling through violet and
		// magenta to a peach horizon; towering clouds lit hot coral from below,
		// their shadow sides deep blue-violet; pink streaks of cirrus up high;
		// the land and the grass in indigo
		name: 'sunset',
		label: 'Sunset',
		sky: [[1750, '#0f0f0f'], [1400, '#123a78'], [1000, '#2a7ac0'], [720, '#3f6ad0'], [500, '#6a4fd0'], [320, '#b44ac8'], [170, '#f06aa8'], [70, '#ffa48c'], [0, '#ffc890']],
		glow: { x: 1250, alt: 70, r: 900, color: '#ffb88a', alpha: 0.6, disc: 0 },
		// already up, too faint to see against the bright sky
		moon: { x: 950, alt: 800, r: 20, alpha: 0 },
		light: 1,
		range: ranges(['#8a5ac8', '#4a3aa8', '#241c70'], '#ff9ab0'),
		shadow: 'rgba(20,10,80,0.32)',
		haze: { color: '#f08ab0', alpha: [0.25, 0.38, 0.16] },
		cloud: ramp([[0, '#1e2078'], [0.35, '#3a3cb0'], [0.5, '#5a46c4'], [0.66, '#d04a7a'], [0.8, '#f2606e'], [0.92, '#ff8a7a'], [1, '#ffb4a0']]),
		tones: {
			far: { shade: [0.3, 0.4], lit: [0.62, 0.78], cap: 0.9 },
			mid: { shade: [0.34, 0.46], lit: [0.7, 0.88], cap: 0.97 },
			near: { shade: [0.36, 0.5], lit: [0.74, 0.92], cap: 1 },
		},
		cloudShadow: 0.44,
		cloudRim: 2.4,
		stratus: { color: '#3a34a8', alpha: 0.9 },
		mist: '#ffa8b8',
		mistAlpha: 0.3,
		wisp: '#ff7f8a',
		meadow: ['#3a2a9a', '#1c1660'],
		trees: '#2a2080',
		flowers: ['#2e2488', '#4a3ab0', '#ffb070'],
		figure: '#1c1660',
		birds: '#1c1660',
		sheep: '#ffb8c4',
		balloon: '#ffd070',
		cabin: '#1c1660',
		roof: '#1c1660',
		window: '#ffb040',
		smoke: '#a07ad8',
		ink: '#140f4a',
		stars: 0.05,
		grass: ['#1a145a', '#7a6ad8'],
	},
	{
		// the sun just gone: electric ultramarine, a band of violet and coral
		// on the horizon, clouds glowing pink from below, the first stars
		name: 'bluehour',
		label: 'Blue hour',
		sky: [[1700, '#05061a'], [1150, '#0f1650'], [650, '#2a2e9a'], [300, '#7a4fb0'], [100, '#ff8a9a'], [0, '#ffb09a']],
		glow: { x: 1280, alt: -40, r: 760, color: '#ff8a8a', alpha: 0.5, disc: 0 },
		moon: { x: 1010, alt: 690, r: 20, alpha: 0.75 },
		light: 0.8,
		range: ranges(['#7a5ab8', '#2c2a8a', '#12124a'], '#ffb0b8'),
		shadow: 'rgba(5,5,40,0.35)',
		haze: { color: '#c070b0', alpha: [0.25, 0.4, 0.2] },
		cloud: ramp([[0, '#0f1650'], [0.45, '#4a46b8'], [0.78, '#ff8fa8'], [1, '#ffd6c8']]),
		tones: BRIGHT_TONES,
		cloudShadow: 0.42,
		cloudRim: 2.2,
		mist: '#ffb0c8',
		mistAlpha: 0.22,
		wisp: '#4a46b8',
		meadow: ['#141250', '#0a0830'],
		trees: '#141250',
		flowers: ['#1e1c6a', '#2a2680', '#ffc060'],
		figure: '#0d0b3a',
		birds: '#0d0b3a',
		sheep: '#d8c8f0',
		balloon: '#ffc060',
		cabin: '#0d0b3a',
		roof: '#0d0b3a',
		window: '#ffc060',
		smoke: '#6a5ab8',
		ink: '#0a0830',
		stars: 0.55,
		grass: ['#0a0830', '#3a36a0'],
	},
	{
		// a clear night under a full moon: deep navy, a wide halo, silver
		// clouds, snow glowing on the peaks, the sky thick with stars
		name: 'night',
		label: 'Night',
		sky: [[1700, '#02030a'], [1150, '#040b1e'], [650, '#091c42'], [280, '#153566'], [60, '#28507e'], [0, '#335c88']],
		moon: { x: 1070, alt: 580, r: 24, alpha: 1 },
		light: 0.7,
		range: ranges(['#33598a', '#0d2242', '#030916'], '#eaf3ff'),
		shadow: 'rgba(0,3,14,0.5)',
		haze: { color: '#4a78aa', alpha: [0.2, 0.3, 0.14] },
		cloud: ramp([[0, '#030a1c'], [0.4, '#16305c'], [0.62, '#46679e'], [0.82, '#b6cff4'], [1, '#f8fbff']]),
		tones: {
			far: { shade: [0.3, 0.4], lit: [0.6, 0.78], cap: 0.92 },
			mid: { shade: [0.32, 0.44], lit: [0.7, 0.9], cap: 1 },
			near: { shade: [0.34, 0.46], lit: [0.74, 0.94], cap: 1 },
		},
		cloudShadow: 0.4,
		cloudRim: 2,
		mist: '#cfe4ff',
		mistAlpha: 0.22,
		wisp: '#2a4a80',
		meadow: ['#081624', '#030a12'],
		trees: '#081624',
		flowers: ['#123048', '#183a58', '#d8ff80'],
		figure: '#030a12',
		birds: '#030a12',
		sheep: '#c8daf0',
		balloon: '#e8eef8',
		cabin: '#030a12',
		roof: '#030a12',
		window: '#ffd070',
		smoke: '#4a6a90',
		ink: '#03050f',
		stars: 1,
		grass: ['#02070e', '#1a3456'],
	},
];

/** the active look; reassigned by setLook (importers see the live binding) */
export let look: Look = LOOKS[1];
export const setLook = (l: Look) => {
	look = l;
};

// ---------- blending looks (time of day) ----------

const parse = (c: string): number[] => {
	if (c[0] === '#') return [...hex(c.slice(0, 7)), c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1];
	const m = c.match(/[\d.]+/g)!.map(Number);
	return [m[0], m[1], m[2], m[3] ?? 1];
};
/** mix any two css colours (#hex, rgb, rgba); opaque results come back as #hex */
export const mixColor = (a: string, b: string, t: number) => {
	const A = parse(a);
	const B = parse(b);
	const v = A.map((x, i) => x + (B[i] - x) * t);
	if (v[3] > 0.999) return '#' + v.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
	return `rgba(${v.slice(0, 3).map(Math.round).join(',')},${v[3].toFixed(3)})`;
};
/** a css colour with its alpha replaced */
export const withAlpha = (c: string, a: number) => {
	const v = parse(c);
	return `rgba(${Math.round(v[0])},${Math.round(v[1])},${Math.round(v[2])},${a})`;
};
const skyAt = (l: Look, alt: number) => (l.sky ? ramp([...l.sky].reverse())(alt) : INK);

export function blendLooks(a: Look, b: Look, t: number): Look {
	if (t <= 0) return a;
	if (t >= 1) return b;
	const m = (x: string, y: string) => mixColor(x, y, t);
	const n = (x: number, y: number) => x + (y - x) * t;
	const alts = [...new Set([...(a.sky ?? []), ...(b.sky ?? [])].map(([alt]) => alt))].sort((p, q) => q - p);
	const ga = a.glow ?? (b.glow && { ...b.glow, alpha: 0 });
	const gb = b.glow ?? (a.glow && { ...a.glow, alpha: 0 });
	const tone = (x: Tones, y: Tones): Tones => ({
		shade: [n(x.shade[0], y.shade[0]), n(x.shade[1], y.shade[1])],
		lit: [n(x.lit[0], y.lit[0]), n(x.lit[1], y.lit[1])],
		cap: n(x.cap, y.cap),
	});
	const fa = a.flowers ?? b.flowers;
	const fb = b.flowers ?? a.flowers;
	return {
		name: `${a.name}-${b.name}`,
		label: t < 0.5 ? a.label : b.label,
		sky: alts.map((alt) => [alt, m(skyAt(a, alt), skyAt(b, alt))]),
		glow:
			ga && gb
				? {
						x: n(ga.x, gb.x),
						alt: n(ga.alt, gb.alt),
						r: n(ga.r, gb.r),
						color: m(ga.color, gb.color),
						alpha: n(ga.alpha, gb.alpha),
						disc: n(ga.disc ?? 0, gb.disc ?? 0),
						core: m(ga.core ?? ga.color, gb.core ?? gb.color),
					}
				: undefined,
		// the moon stays where it is and fades in or out, rather than sliding
		// over from wherever the sun was
		moon: (() => {
			const ma = a.moon ?? (b.moon && { ...b.moon, alpha: 0 });
			const mb = b.moon ?? (a.moon && { ...a.moon, alpha: 0 });
			return ma && mb ? { x: n(ma.x, mb.x), alt: n(ma.alt, mb.alt), r: n(ma.r, mb.r), alpha: n(ma.alpha, mb.alpha) } : undefined;
		})(),
		light: n(a.light ?? -1, b.light ?? -1),
		stars: n(a.stars ?? 0, b.stars ?? 0),
		fog:
			a.fog || b.fog
				? { color: m((a.fog ?? b.fog)!.color, (b.fog ?? a.fog)!.color), alpha: n(a.fog?.alpha ?? 0, b.fog?.alpha ?? 0) }
				: undefined,
		grass: a.grass && b.grass ? [m(a.grass[0], b.grass[0]), m(a.grass[1], b.grass[1])] : t < 0.5 ? a.grass : b.grass,
		range: (i, d) => m(a.range(i, d), b.range(i, d)),
		shadow: m(a.shadow, b.shadow),
		haze: a.haze && b.haze ? { color: m(a.haze.color, b.haze.color), alpha: a.haze.alpha.map((v, i) => n(v, b.haze!.alpha[i])) as [number, number, number] } : t < 0.5 ? a.haze : b.haze,
		cloud: (f) => m(a.cloud(f), b.cloud(f)),
		tones: { far: tone(a.tones.far, b.tones.far), mid: tone(a.tones.mid, b.tones.mid), near: tone(a.tones.near, b.tones.near) },
		cloudShadow: n(a.cloudShadow ?? 0.2, b.cloudShadow ?? 0.2),
		cloudRim: n(a.cloudRim ?? 1, b.cloudRim ?? 1),
		stratus:
			a.stratus || b.stratus
				? {
						color: m((a.stratus ?? b.stratus)!.color, (b.stratus ?? a.stratus)!.color),
						alpha: n(a.stratus?.alpha ?? 0, b.stratus?.alpha ?? 0),
					}
				: undefined,
		mist: m(a.mist, b.mist),
		mistAlpha: n(a.mistAlpha, b.mistAlpha),
		wisp: m(a.wisp, b.wisp),
		meadow: [m(a.meadow[0], b.meadow[0]), m(a.meadow[1], b.meadow[1])],
		trees: m(a.trees, b.trees),
		flowers: fa && fb ? Array.from({ length: Math.max(fa.length, fb.length) }, (_, i) => m(fa[i % fa.length], fb[i % fb.length])) : null,
		figure: m(a.figure, b.figure),
		birds: m(a.birds, b.birds),
		sheep: m(a.sheep, b.sheep),
		balloon: m(a.balloon, b.balloon),
		cabin: m(a.cabin, b.cabin),
		roof: m(a.roof, b.roof),
		window: m(a.window, b.window),
		smoke: m(a.smoke, b.smoke),
		ink: m(a.ink, b.ink),
	};
}

/** the times of day the slider steps through, in order */
// sun: where it is on its daily arc at each time. 0 is sunrise (east, left),
// 0.5 noon, 1 sunset (west, right); 1 … 2 is the night, under the horizon
export const TIMES = [
	{ label: 'Sunrise', look: 'sunrise', sun: 0.06 },
	{ label: 'Morning', look: 'morning', sun: 0.18 },
	{ label: 'Afternoon', look: 'afternoon', sun: 0.68 },
	{ label: 'Sunset', look: 'sunset', sun: 0.95 },
	{ label: 'Blue hour', look: 'bluehour', sun: 1.03 },
	{ label: 'Night', look: 'night', sun: 1.5 },
].map((t) => ({ ...t, look: LOOKS.find((l) => l.name === t.look)! }));

/**
 * the sun's position for a phase on its arc: up from the left horizon, over
 * the valley and down on the right; at night it travels back under the
 * horizon, so it always rises on the left again
 */
export const sunAt = (phase: number) => {
	const p = ((phase % 2) + 2) % 2;
	const alt = 820 * Math.sin(Math.PI * p); // negative at night: below the horizon
	const x = p <= 1 ? lerp(-100, 1440, p) : lerp(1440, -100, p - 1);
	return { x, alt };
};

/**
 * time in notches: 0 = sunrise … TIMES.length - 1 = night, and TIMES.length is
 * sunrise again, so the day loops; fractions blend between neighbours
 */
export const setTime = (v: number) => {
	const N = TIMES.length;
	const w = ((v % N) + N) % N;
	const i = Math.min(Math.floor(w), N - 1);
	const t = w - i;
	const l = blendLooks(TIMES[i].look, TIMES[(i + 1) % N].look, t);
	// the sun follows its arc between the times instead of cutting straight
	// across; always forwards, so night → sunrise goes on round under the horizon
	const from = TIMES[i].sun;
	let to = TIMES[(i + 1) % N].sun;
	if (to < from) to += 2;
	setLook(l.glow ? { ...l, glow: { ...l.glow, ...sunAt(lerp(from, to, t)) } } : l);
};

/** the notch nearest the visitor's local clock */
export const timeFromClock = (h = new Date().getHours()) =>
	h >= 5 && h < 7 ? 0 : h >= 7 && h < 11 ? 1 : h >= 11 && h < 17 ? 2 : h >= 17 && h < 19 ? 3 : h >= 19 && h < 21 ? 4 : 5;
