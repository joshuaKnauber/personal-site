// The whole page is one tall world, from space at the top of the page down to
// the meadow at the bottom. A fixed, full-screen canvas draws only the slice
// the scroll position shows. Altitude 0 is the meadow floor; world y = -altitude.
//
// The world has a fixed height (CEILING + DEPTH units), so the scene looks the
// same however much content the page has; content is placed at altitudes
// with <At> (see src/components/At.astro).
//
//   space   1650 … CEILING              stars, moon, station, astronauts
//   upper   1100 … 1650                  aurora, airliner, weather balloon
//   planes   410 … 1100                  clouds, blimp, glider
//   ground     0 …  410                  mountains, meadow, cabin
//   meadow   -50 …    0                  plain meadow foreground at the bottom
import { GROUND_H, Ground } from './ground';
import { Planes } from './planes';
import { CEILING, DEPTH, WORLD_W, focusX, look, parallax, worldScale, type Poke, type View } from './shared';
import { Space } from './space';
import { Upper } from './upper';

// stars for the lower sky at night (space draws its own above)
const SKY_STARS = Array.from({ length: 420 }, () => ({
	x: Math.random() * WORLD_W,
	alt: 150 + Math.pow(Math.random(), 0.8) * 1600,
	s: Math.random() < 0.08 ? 2.2 : 1 + Math.random() * 0.6,
	b: 0.35 + Math.random() * 0.65,
	f: 1 + Math.random() * 2.5,
	p: Math.random() * 6.28,
}));

/** a crescent moon with a cool halo, and faint earthshine on its dark side */
function drawMoon(ctx: CanvasRenderingContext2D, m: { x: number; alt: number; r: number; alpha: number }) {
	const { x, r, alpha } = m;
	const y = -m.alt;
	ctx.save();
	ctx.globalAlpha = alpha;
	// halo: wide and faint, then a tighter ring of light
	for (const [radius, a] of [[r * 9, 0.18], [r * 3.2, 0.35]] as const) {
		const g = ctx.createRadialGradient(x, y, r * 0.8, x, y, radius);
		g.addColorStop(0, `rgba(214,228,255,${a})`);
		g.addColorStop(1, 'rgba(214,228,255,0)');
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(x, y, radius, 0, Math.PI * 2);
		ctx.fill();
	}
	// earthshine: the whole disc, barely there
	ctx.fillStyle = 'rgba(200,214,240,0.16)';
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
	// the lit crescent: the disc minus a disc offset away from the sun, which
	// has set below the horizon to the right, so the bright limb faces down-right
	ctx.beginPath();
	ctx.rect(x - r * 2, y - r * 2, r * 4, r * 4);
	ctx.arc(x - r * 0.45, y - r * 0.4, r * 0.95, 0, Math.PI * 2);
	ctx.clip('evenodd');
	ctx.fillStyle = '#f4f1e4';
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
}

const RANGE_DEPTH = [0.78, 0.88, 0.95]; // far, mid, cliffs

/** root: the world container; its top edge is the top of the world (CEILING) */
export function mountWorld(canvas: HTMLCanvasElement, root: HTMLElement) {
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	const ground = new Ground();
	const planes = new Planes();
	const upper = new Upper();
	const space = new Space();

	let scale = 1;
	let offsetX = 0;
	let dpr = 1;
	let floorDocY = 0; // page y of altitude 0
	let pointer: { cx: number; cy: number } | null = null;

	const layout = () => {
		const w = window.innerWidth;
		scale = worldScale(w);
		offsetX = w / 2 - focusX(w / scale) * scale;
		// on a narrow screen the sheep graze where they can be seen
		ground.fit(-offsetX / scale, (w - offsetX) / scale);
		dpr = window.devicePixelRatio || 1;
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(window.innerHeight * dpr);
		floorDocY = root.getBoundingClientRect().top + window.scrollY + CEILING * scale;
	};

	const view = (): View => {
		const h = window.innerHeight;
		const top = (floorDocY - window.scrollY) / scale;
		const bottom = top - h / scale;
		const ceiling = CEILING;
		const docBottom = -DEPTH;
		const left = -offsetX / scale;
		return {
			cam: (top + bottom) / 2,
			top,
			bottom,
			left,
			right: left + window.innerWidth / scale,
			ceiling,
			camTop: ceiling - h / scale / 2,
			camBottom: docBottom + h / scale / 2,
			pointer: pointer ? { x: (pointer.cx - offsetX) / scale, alt: top - pointer.cy / scale } : null,
		};
	};

	const render = () => {
		const v = view();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, v.top * scale * dpr);

		if (look.sky) {
			// the sky behind everything, graded by altitude
			const g = ctx.createLinearGradient(0, -look.sky[0][0], 0, -look.sky[look.sky.length - 1][0]);
			const span = look.sky[0][0] - look.sky[look.sky.length - 1][0];
			for (const [alt, c] of look.sky) g.addColorStop((look.sky[0][0] - alt) / span, c);
			ctx.fillStyle = g;
			ctx.fillRect(v.left - 20, -v.top - 2, v.right - v.left + 40, v.top - v.bottom + 4);
		}
		if (look.glow && v.bottom < look.glow.alt + look.glow.r) {
			const { x, alt, r, color, alpha } = look.glow;
			const g = ctx.createRadialGradient(x, -alt, 0, x, -alt, r);
			g.addColorStop(0, color);
			g.addColorStop(1, color + '00');
			ctx.globalAlpha = alpha;
			ctx.fillStyle = g;
			ctx.fillRect(x - r, -alt - r, r * 2, r * 2);
			ctx.globalAlpha = 1;
			const disc = look.glow.disc ?? 0;
			if (disc > 1) {
				// the sun or moon itself: a tight bright halo around a solid disc
				const core = look.glow.core ?? color;
				const h = ctx.createRadialGradient(x, -alt, disc * 0.9, x, -alt, disc * 3);
				h.addColorStop(0, core);
				h.addColorStop(1, core.slice(0, 7) + '00');
				ctx.fillStyle = h;
				ctx.globalAlpha = 0.6;
				ctx.beginPath();
				ctx.arc(x, -alt, disc * 3, 0, Math.PI * 2);
				ctx.fill();
				ctx.globalAlpha = 1;
				ctx.fillStyle = core;
				ctx.beginPath();
				ctx.arc(x, -alt, disc, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		if (look.moon && look.moon.alpha > 0.01) drawMoon(ctx, look.moon);
		if (look.stars && look.stars > 0.01) {
			// stars come out over the valley as the light goes; the fade keeps
			// them off the horizon glow
			const tw = performance.now() / 1000;
			ctx.fillStyle = '#ffffff';
			for (const st of SKY_STARS) {
				if (st.alt > v.top + 5 || st.alt < v.bottom - 5) continue;
				const low = Math.min(1, Math.max(0, (st.alt - 200) / 400));
				const a = look.stars * low * st.b * (0.75 + 0.25 * Math.sin(tw * st.f + st.p));
				if (a < 0.02) continue;
				ctx.globalAlpha = a;
				ctx.fillRect(st.x - st.s / 2, -st.alt - st.s / 2, st.s, st.s);
			}
			ctx.globalAlpha = 1;
		}

		// Parallax layers show up away from their nominal band, so only cull
		// where it's safe: space (stars fade out below 1350) and the ground.
		// The sky layers are cheap and always drawn, so nothing pops in or out.
		if (v.top > 1300) space.draw(ctx, v);
		space.drawShooters(ctx); // clicked into the lower night sky too
		upper.draw(ctx, v);
		planes.drawBack(ctx, v);
		if (v.bottom < 900) {
			ctx.save();
			ctx.translate(0, -GROUND_H);
			// distant ranges sit as authored when scrolled to the very bottom
			const anchor = (v.top - v.bottom) / 2 - DEPTH;
			ground.draw(ctx, (i) => parallax(v, anchor, RANGE_DEPTH[i]));
			ctx.restore();
		}
		planes.drawFront(ctx, v);
		if (v.bottom < -DEPTH) {
			// the meadow (drawn by the ground) ends at the page bottom; cover overscroll
			ctx.fillStyle = look.meadow[1];
			ctx.fillRect(-20, DEPTH - 1, WORLD_W + 40, -v.bottom - DEPTH + 2);
		}
	};

	const step = (dt: number) => {
		const v = view();
		ground.update(dt);
		planes.update(dt);
		upper.update(dt);
		space.update(dt, v);
	};

	layout();
	// settle the simulations so the first frame isn't empty (smoke, trails)
	for (let i = 0; i < 40; i++) step(1 / 20);
	render();

	new ResizeObserver(() => {
		layout();
		render();
	}).observe(document.documentElement);
	window.addEventListener('scroll', () => reduceMotion && render(), { passive: true });
	document.addEventListener('pointerleave', () => (pointer = null));

	// Things in the scene react to clicks. The canvas takes no pointer events
	// (the page sits on top of it), so hit-test from the document, front to
	// back: the ground, the clouds and aircraft, the upper sky, then space.
	const interactive = (t: EventTarget | null) => t instanceof Element && !!t.closest('a, button, input, textarea, select, label, [role="button"]');
	const pick = (cx: number, cy: number): Poke => {
		const v = view();
		const x = (cx - offsetX) / scale;
		const alt = v.top - cy / scale;
		// a target at least a fingertip wide, however small things are drawn
		const pad = Math.max(4, 12 / scale);
		const anchor = (v.top - v.bottom) / 2 - DEPTH;
		return (
			ground.hit(x, GROUND_H - alt, pad, (i) => parallax(v, anchor, RANGE_DEPTH[i])) ??
			planes.hit(x, alt, v, pad) ??
			upper.hit(x, alt, v, pad) ??
			space.hit(x, alt, v, pad)
		);
	};
	let hovering = false;
	window.addEventListener(
		'pointermove',
		(e) => {
			pointer = { cx: e.clientX, cy: e.clientY };
			const hit = !interactive(e.target) && !!pick(e.clientX, e.clientY);
			if (hit !== hovering) document.documentElement.style.cursor = (hovering = hit) ? 'pointer' : '';
		},
		{ passive: true },
	);
	const api = {
		render,
		/** called when the box sets off, to move the day on */
		onTravel: null as null | (() => void),
		travel() {
			if (ground.travel()) api.onTravel?.();
		},
	};
	ground.onTravel = () => api.onTravel?.();
	document.addEventListener('click', (e) => {
		if (interactive(e.target)) return;
		const v = view();
		(pick(e.clientX, e.clientY) ?? space.sky((e.clientX - offsetX) / scale, v.top - e.clientY / scale, v))?.();
	});
	if (reduceMotion) return api;
	let last = performance.now();
	const loop = (now: number) => {
		step(Math.min(1 / 30, (now - last) / 1000));
		last = now;
		render();
		requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);
	return api;
}
