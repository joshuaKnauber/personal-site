// Space (altitude ~1650 up to the top of the page): stars and a constellation
// that links up on hover, a crescent moon, a ringed planet, a space station
// with a tethered astronaut, a drifting astronaut, satellites, a UFO and the
// odd shooting star. Objects are placed by fractions of the visible width and
// of the space band, so they stay framed on any screen and content length.
import { CREAM, INK, WORLD_W, clamp, cream, lerp, mixRgb, parallax, rand, type View } from './shared';

const FLOOR = 1650; // where space begins

type Star = { x: number; alt: number; size: number; depth: number; phase: number; speed: number };
type Shooter = { x: number; alt: number; vx: number; va: number; life: number };

// a loose "kite" shaped constellation, in units relative to its centre
const CONSTELLATION: [number, number][] = [[-70, 20], [-38, 34], [-8, 18], [22, 30], [48, 2], [30, -30], [70, -18]];
const LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6]];

export class Space {
	t = 0;
	stars: Star[] = [];
	shooter: Shooter | null = null;
	shooterTimer = rand(3, 7);
	linked = 0; // constellation reveal 0..1
	ufo = { x: 0.3, alt: 0.5, tx: 0.3, talt: 0.5, timer: 0 };
	sats = [
		{ x: -100, f: 0.32, speed: 22 },
		{ x: WORLD_W + 300, f: 0.82, speed: -15 },
	];

	constructor() {
		// stars thicken with altitude; small ones are far away and drift slowest
		for (let i = 0; i < 2600; i++) {
			const alt = rand(1350, 9000);
			if (Math.random() > clamp((alt - 1350) / 900, 0, 1)) continue;
			const r = Math.random();
			const size = 0.5 + r * r * r * 1.6;
			this.stars.push({ x: rand(-40, WORLD_W + 40), alt, size, depth: 0.12 + (size / 2.1) * 0.3, phase: rand(0, 6.28), speed: rand(0.6, 2.2) });
		}
	}

	update(dt: number, view: View) {
		this.t += dt;
		const span = Math.max(600, view.ceiling - FLOOR);

		// shooting stars only where space is actually on screen
		this.shooterTimer -= dt;
		if (this.shooterTimer <= 0 && !this.shooter && view.top > FLOOR + 200) {
			this.shooterTimer = rand(6, 14);
			const alt = rand(Math.max(FLOOR + 150, view.bottom + 100), view.top - 20);
			this.shooter = { x: rand(view.left + 100, view.right), alt, vx: rand(-420, -280), va: -rand(70, 130), life: 0 };
		}
		if (this.shooter) {
			const s = this.shooter;
			s.life += dt;
			s.x += s.vx * dt;
			s.alt += s.va * dt;
			if (s.life > 0.8) this.shooter = null;
		}

		// constellation links up while the pointer is near it
		const c = this.constellationCentre(view, span);
		const near = view.pointer && Math.hypot(view.pointer.x - c.x, view.pointer.alt - c.alt) < 150;
		this.linked = clamp(this.linked + (near ? dt * 1.5 : -dt * 0.8), 0, 1);

		// UFO: hover, then dart to a new spot
		const u = this.ufo;
		u.timer -= dt;
		if (u.timer <= 0) {
			u.timer = rand(4, 9);
			u.tx = Math.random() < 0.5 ? rand(0.05, 0.25) : rand(0.75, 0.95);
			u.talt = rand(0.2, 0.85);
		}
		const k = Math.min(1, dt * 1.2);
		u.x += (u.tx - u.x) * k;
		u.alt += (u.talt - u.alt) * k;

		for (const s of this.sats) {
			s.x += s.speed * dt;
			if (s.speed > 0 && s.x > WORLD_W + 400) s.x = -400;
			if (s.speed < 0 && s.x < -400) s.x = WORLD_W + 400;
		}
	}

	/** fx: 0..1 across the visible width; fa: 0..1 up the space band */
	private at(view: View, span: number, fx: number, fa: number) {
		return { x: lerp(view.left, view.right, fx), alt: FLOOR + span * fa };
	}

	private constellationCentre(view: View, span: number) {
		const p = this.at(view, span, 0.16, 0.86);
		// same parallax as when it's drawn (depth 0.6)
		return { x: p.x, alt: p.alt + (view.cam - view.camTop) * 0.4 };
	}

	draw(ctx: CanvasRenderingContext2D, view: View) {
		const t = this.t;
		const span = Math.max(600, view.ceiling - FLOOR);

		// ---- stars ----
		for (const s of this.stars) {
			// apparent altitude after parallax (stars follow you down a little)
			const a = s.alt + (view.cam - view.camTop) * (1 - s.depth);
			if (a > view.top + 5 || a < view.bottom - 5) continue;
			const fade = clamp((a - 1350) / 500, 0, 1);
			if (fade <= 0) continue;
			const tw = 0.55 + 0.45 * Math.sin(t * s.speed + s.phase);
			ctx.fillStyle = cream(fade * tw * (0.35 + s.size * 0.35));
			ctx.fillRect(s.x - s.size / 2, -a - s.size / 2, s.size, s.size);
			if (s.size > 1.75) {
				// sparkle on the brightest stars
				ctx.strokeStyle = cream(fade * tw * 0.35);
				ctx.lineWidth = 0.5;
				ctx.beginPath();
				ctx.moveTo(s.x - 4, -a);
				ctx.lineTo(s.x + 4, -a);
				ctx.moveTo(s.x, -a - 4);
				ctx.lineTo(s.x, -a + 4);
				ctx.stroke();
			}
		}

		// ---- far things: planet, moon, constellation ----
		// They lag behind the scroll, so fade them out as they sink towards
		// the atmosphere instead of letting them follow you into the clouds.
		const far = (fx: number, fa: number, depth: number, draw: (x: number, y: number) => void) => {
			const p = this.at(view, span, fx, fa);
			const shift = parallax(view, view.camTop, depth);
			const fade = clamp((p.alt - shift - 1550) / 250, 0, 1);
			if (fade <= 0) return;
			ctx.save();
			ctx.globalAlpha = fade;
			ctx.translate(0, shift);
			draw(p.x, -p.alt);
			ctx.restore();
		};
		far(0.09, 0.42, 0.6, (x, y) => this.drawPlanet(ctx, x, y));
		far(0.16, 0.86, 0.6, (x, y) => this.drawConstellation(ctx, x, y));
		far(0.88, 0.9, 0.7, (x, y) => this.drawMoon(ctx, x, y));

		// ---- shooting star ----
		if (this.shooter) {
			const s = this.shooter;
			const a = Math.sin((s.life / 0.8) * Math.PI);
			const x0 = s.x;
			const y0 = -s.alt;
			const x1 = s.x - s.vx * 0.14;
			const y1 = -(s.alt - s.va * 0.14);
			const g = ctx.createLinearGradient(x0, y0, x1, y1);
			g.addColorStop(0, cream(a));
			g.addColorStop(1, cream(0));
			ctx.strokeStyle = g;
			ctx.lineWidth = 1.3;
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.stroke();
		}

		// ---- near things ----
		for (const s of this.sats) this.drawSatellite(ctx, s.x, -(FLOOR + span * s.f), s.speed > 0 ? 0 : 2.4);

		const st = this.at(view, span, 0.86, 0.5);
		this.drawStation(ctx, st.x, -st.alt);

		// on a narrow screen the text runs edge to edge, so the drifter keeps to
		// the empty sky between the intro and the projects instead
		const narrow = view.right - view.left < 900;
		const fl = narrow ? this.at(view, span, 0.3, 0.42) : this.at(view, span, 0.12, 0.66);
		this.drawAstronaut(ctx, fl.x + Math.sin(t * 0.07) * 25, -(fl.alt + Math.sin(t * 0.05) * 20), t * 0.14, 0.5, Math.sin(t * 0.9));

		const u = this.at(view, span, this.ufo.x, this.ufo.alt);
		this.drawUfo(ctx, u.x, -u.alt + Math.sin(t * 1.6) * 2.5);
	}

	drawPlanet(ctx: CanvasRenderingContext2D, x: number, y: number) {
		const r = 15;
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(-0.35);
		ctx.strokeStyle = mixRgb(0.55);
		ctx.lineWidth = 2;
		ctx.beginPath(); // back half of the ring
		ctx.ellipse(0, 0, 30, 7, 0, Math.PI, Math.PI * 2);
		ctx.stroke();
		ctx.fillStyle = mixRgb(0.6);
		ctx.beginPath();
		ctx.arc(0, 0, r, 0, Math.PI * 2);
		ctx.fill();
		ctx.save(); // night side
		ctx.clip();
		ctx.fillStyle = 'rgba(15,15,15,0.45)';
		ctx.beginPath();
		ctx.arc(7, 4, r, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
		ctx.beginPath(); // front half of the ring
		ctx.ellipse(0, 0, 30, 7, 0, 0, Math.PI);
		ctx.stroke();
		ctx.restore();
	}

	drawMoon(ctx: CanvasRenderingContext2D, x: number, y: number) {
		// a plain crescent; the dark side hides the stars behind it
		const r = 26;
		ctx.fillStyle = CREAM;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = INK;
		ctx.beginPath();
		ctx.arc(x - 10, y - 5, r - 1, 0, Math.PI * 2);
		ctx.fill();
	}

	drawConstellation(ctx: CanvasRenderingContext2D, x: number, y: number) {
		const k = this.linked;
		if (k > 0) {
			ctx.strokeStyle = cream(0.35 * k);
			ctx.lineWidth = 0.7;
			ctx.beginPath();
			for (const [i, [a, b]] of LINKS.entries()) {
				// lines draw themselves in, one after another
				const u = clamp(k * LINKS.length - i, 0, 1);
				const [ax, ay] = CONSTELLATION[a];
				const [bx, by] = CONSTELLATION[b];
				ctx.moveTo(x + ax, y + ay);
				ctx.lineTo(x + lerp(ax, bx, u), y + lerp(ay, by, u));
			}
			ctx.stroke();
		}
		ctx.fillStyle = CREAM;
		const base = ctx.globalAlpha; // respects the caller's fade
		CONSTELLATION.forEach(([dx, dy], i) => {
			const tw = 0.75 + 0.25 * Math.sin(this.t * 1.3 + i * 2);
			const s = 1.6 + (i % 3) * 0.4 + k * 0.6;
			ctx.globalAlpha = base * tw;
			ctx.fillRect(x + dx - s / 2, y + dy - s / 2, s, s);
		});
		ctx.globalAlpha = base;
	}

	drawStation(ctx: CanvasRenderingContext2D, x: number, y: number) {
		// flat silhouette: truss, four pairs of panels, a cross of modules
		const t = this.t;
		ctx.save();
		ctx.translate(x, y + Math.sin(t * 0.2) * 3);
		ctx.rotate(Math.sin(t * 0.06) * 0.05 - 0.04);
		ctx.fillStyle = mixRgb(0.45);
		for (const px of [-50, -35, 35, 50]) {
			ctx.fillRect(px - 5, -25, 10, 22);
			ctx.fillRect(px - 5, 3, 10, 22);
		}
		ctx.fillStyle = CREAM;
		ctx.fillRect(-60, -1, 120, 2);
		ctx.beginPath();
		ctx.roundRect(-17, -4, 34, 8, 4);
		ctx.roundRect(-4, -15, 8, 30, 4);
		ctx.fill();
		ctx.fillStyle = cream(Math.sin(t * 3) > 0.7 ? 1 : 0.2); // beacon
		ctx.beginPath();
		ctx.arc(61, 0, 1.4, 0, Math.PI * 2);
		ctx.fill();

		// tethered astronaut on a spacewalk
		const ax = 20 + Math.sin(t * 0.3) * 6;
		const ay = 38 + Math.cos(t * 0.23) * 4;
		ctx.strokeStyle = mixRgb(0.5);
		ctx.lineWidth = 0.5;
		ctx.beginPath();
		ctx.moveTo(-1, 15);
		ctx.quadraticCurveTo(ax - 18, ay - 2 + Math.sin(t * 0.5) * 5, ax - 3, ay - 3);
		ctx.stroke();
		this.drawAstronaut(ctx, ax, ay, 0.35 * Math.sin(t * 0.25) - 0.4, 0.42, Math.sin(t * 1.6));
		ctx.restore();
	}

	/** Silhouette with a dark visor. wave: -1..1 swings one arm */
	drawAstronaut(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, scale: number, wave: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		ctx.scale(scale, scale);
		ctx.fillStyle = CREAM;
		ctx.strokeStyle = CREAM;
		ctx.lineCap = 'round';
		ctx.lineWidth = 5;
		ctx.beginPath(); // legs
		ctx.moveTo(-2.5, 9);
		ctx.lineTo(-3.5, 20);
		ctx.moveTo(2.5, 9);
		ctx.lineTo(6, 19);
		ctx.stroke();
		ctx.lineWidth = 4.4;
		ctx.beginPath(); // arms
		ctx.moveTo(-5, -3);
		ctx.lineTo(-9, 8);
		ctx.moveTo(5, -3);
		ctx.lineTo(12 + wave * 1.5, -9 - wave * 2.5);
		ctx.stroke();
		ctx.beginPath(); // torso + backpack + helmet
		ctx.roundRect(-9, -7, 16, 18, 5);
		ctx.arc(0, -12, 7.5, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = INK;
		ctx.beginPath(); // visor
		ctx.ellipse(2, -12, 4.6, 3.4, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	drawSatellite(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number) {
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot + Math.sin(this.t * 0.3) * 0.2);
		ctx.fillStyle = mixRgb(0.5);
		ctx.fillRect(-16, -2.5, 10, 5);
		ctx.fillRect(6, -2.5, 10, 5);
		ctx.fillStyle = CREAM;
		ctx.fillRect(-4, -4, 8, 8);
		ctx.strokeStyle = CREAM;
		ctx.lineWidth = 0.6;
		ctx.beginPath();
		ctx.moveTo(0, -4);
		ctx.lineTo(0, -9);
		ctx.stroke();
		ctx.fillStyle = cream(Math.sin(this.t * 4 + x) > 0.85 ? 1 : 0.2);
		ctx.beginPath();
		ctx.arc(0, -10, 1.2, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	drawUfo(ctx: CanvasRenderingContext2D, x: number, y: number) {
		ctx.fillStyle = mixRgb(0.55); // dome
		ctx.beginPath();
		ctx.ellipse(x, y - 3, 7.5, 7, 0, Math.PI, 0);
		ctx.fill();
		ctx.fillStyle = CREAM; // saucer
		ctx.beginPath();
		ctx.ellipse(x, y, 19, 4.5, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = INK; // running lights
		for (let i = 0; i < 5; i++) {
			const on = Math.floor(this.t * 6) % 5 === i;
			ctx.globalAlpha = on ? 1 : 0.35;
			ctx.beginPath();
			ctx.arc(x - 12 + i * 6, y + 0.5, 1.2, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
	}
}
