// Space (altitude ~1650 up to the top of the page): stars and a constellation
// that links up on hover, a crescent moon, a ringed planet, a space station
// with a tethered astronaut, a drifting astronaut, satellites, a UFO and the
// odd shooting star. Objects are placed by fractions of the visible width and
// of the space band, so they stay framed on any screen and content length.
//
// Most things answer a click: the drifter gets nudged away, the UFO panics,
// panels flash and send out signals, a cow jumps over the moon, the
// constellation spells itself out, the planet's ring wobbles, and empty sky
// (and the lower sky, once it's dark) gets a shooting star.
import { CREAM, INK, WORLD_W, clamp, cream, lerp, look, mixRgb, parallax, rand, type Poke, type View } from './shared';

const FLOOR = 1650; // where space begins

type Star = { x: number; alt: number; size: number; depth: number; phase: number; speed: number };
type Shooter = { x: number; alt: number; vx: number; va: number; life: number; dur: number; spark: boolean };
type Puff = { x: number; alt: number; vx: number; va: number; life: number };

// a loose "kite" shaped constellation, in units relative to its centre
const CONSTELLATION: [number, number][] = [[-70, 20], [-38, 34], [-8, 18], [22, 30], [48, 2], [30, -30], [70, -18]];
const LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6]];
const KITE_NAME = 'The Kite';

// click effect timings, in seconds
const KITE = { step: 0.2, draw: 0.28, label: 1.1, hold: 5.2, out: 1.2 };
const COW = 1.7; // crouch, leap over the moon, land
const PANIC = { startle: 0.45, end: 1.7 };
const IDLE = 99; // an effect's age when it isn't running

/** a flash: up in 60ms, held a moment, then a soft fade */
const flash = (age: number) => (age < 0 ? 0 : age < 0.06 ? age / 0.06 : age < 0.3 ? 1 : Math.exp(-(age - 0.3) * 2.4));
const easeOut = (u: number) => 1 - (1 - u) * (1 - u);

/** (px, py) in the frame of something at (cx, cy) turned by rot (y down) */
const local = (px: number, py: number, cx: number, cy: number, rot: number) => {
	const dx = px - cx;
	const dy = py - cy;
	const c = Math.cos(rot);
	const s = Math.sin(rot);
	return { x: dx * c + dy * s, y: -dx * s + dy * c };
};

export class Space {
	t = 0;
	stars: Star[] = [];
	shooters: Shooter[] = [];
	shooterTimer = rand(3, 7);
	linked = 0; // constellation reveal on hover 0..1
	kiteAge = IDLE; // constellation spelled out by a click
	ufo = { x: 0.3, alt: 0.5, tx: 0.3, talt: 0.5, timer: 0, tilt: 0, panic: IDLE };
	sats = [
		{ x: -100, f: 0.32, speed: 22, age: IDLE },
		{ x: WORLD_W + 300, f: 0.82, speed: -15, age: IDLE },
	];
	stationAge = IDLE;
	tetherAge = IDLE;
	// the drifter's nudge: offset and velocity on a slow spring, plus extra tumble
	drift = { ox: 0, oa: 0, vx: 0, va: 0, spin: 0, rot: 0 };
	puffs: Puff[] = [];
	cowAge = IDLE;
	ringAge = IDLE;
	ringSpin = 0;
	private font = '';
	private labelSize = 12; // world units; kept legible when a phone zooms out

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

		// shooting stars only where space is actually on screen
		this.shooterTimer -= dt;
		if (this.shooterTimer <= 0 && !this.shooters.length && view.top > FLOOR + 200) {
			this.shooterTimer = rand(6, 14);
			const alt = rand(Math.max(FLOOR + 150, view.bottom + 100), view.top - 20);
			this.shooters.push({ x: rand(view.left + 100, view.right), alt, vx: rand(-420, -280), va: -rand(70, 130), life: 0, dur: 0.8, spark: false });
		}
		for (const s of this.shooters) {
			s.life += dt;
			s.x += s.vx * dt;
			s.alt += s.va * dt;
		}
		this.shooters = this.shooters.filter((s) => s.life < s.dur);

		// constellation links up while the pointer is near it
		const c = this.far(view, 0.16, 0.86, 0.6);
		const near = view.pointer && Math.hypot(view.pointer.x - c.x, view.pointer.alt - c.alt) < 150;
		this.linked = clamp(this.linked + (near ? dt * 1.5 : -dt * 0.8), 0, 1);
		this.kiteAge += dt;

		// UFO: hover, then dart to a new spot; when poked it startles, then zips
		// off somewhere far away
		const u = this.ufo;
		const before = u.x;
		const panicking = u.panic < PANIC.end;
		if (panicking && u.panic < PANIC.startle && u.panic + dt >= PANIC.startle) {
			u.tx = u.x < 0.5 ? rand(0.7, 0.95) : rand(0.05, 0.3);
			u.talt = u.alt < 0.5 ? rand(0.6, 0.85) : rand(0.2, 0.4);
			u.timer = rand(6, 10);
		}
		u.panic += dt;
		u.timer -= dt;
		if (u.timer <= 0 && !panicking) {
			u.timer = rand(4, 9);
			u.tx = Math.random() < 0.5 ? rand(0.05, 0.25) : rand(0.75, 0.95);
			u.talt = rand(0.2, 0.85);
		}
		if (!panicking || u.panic > PANIC.startle) {
			const k = Math.min(1, dt * (panicking ? 4.5 : 1.2));
			u.x += (u.tx - u.x) * k;
			u.alt += (u.talt - u.alt) * k;
		}
		// lean into the direction of travel
		const vx = ((u.x - before) * (view.right - view.left)) / Math.max(dt, 1e-3);
		u.tilt += (clamp(vx / 900, -0.35, 0.35) - u.tilt) * Math.min(1, dt * 6);

		for (const s of this.sats) {
			s.x += s.speed * dt;
			s.age += dt;
			if (s.speed > 0 && s.x > WORLD_W + 400) s.x = -400;
			if (s.speed < 0 && s.x < -400) s.x = WORLD_W + 400;
		}
		this.stationAge += dt;
		this.tetherAge += dt;

		// the drifter springs slowly back to where it was floating
		const d = this.drift;
		const stiff = 0.5;
		const damp = 2 * Math.sqrt(stiff) * 0.85; // a touch under critical: a gentle overshoot
		d.vx += (-stiff * d.ox - damp * d.vx) * dt;
		d.va += (-stiff * d.oa - damp * d.va) * dt;
		d.ox += d.vx * dt;
		d.oa += d.va * dt;
		d.spin *= Math.exp(-dt * 0.45);
		d.rot += d.spin * dt;
		for (const p of this.puffs) {
			p.life += dt;
			p.x += p.vx * dt;
			p.alt += p.va * dt;
			p.vx *= Math.exp(-dt * 2.5);
			p.va *= Math.exp(-dt * 2.5);
		}
		this.puffs = this.puffs.filter((p) => p.life < 1);

		this.cowAge += dt;
		this.ringAge += dt;
		this.ringSpin += dt * (0.3 + 7 * Math.exp(-this.ringAge * 1.1));
	}

	/** a shooting star that sets off from (x, alt) */
	shoot(x: number, alt: number) {
		// head away from the nearer side, mostly, and always a little downhill
		const dir = (x > WORLD_W / 2 ? -1 : 1) * (Math.random() < 0.2 ? -1 : 1);
		this.shooters.push({ x, alt, vx: dir * rand(280, 400), va: -rand(60, 140), life: 0, dur: 0.9, spark: true });
		if (this.shooters.length > 8) this.shooters.shift();
	}

	/** what a click at (x, alt), in world units, does here; see Poke in shared.ts */
	hit(x: number, alt: number, view: View, pad: number): Poke {
		const near = view.top > 1300; // space.draw is culled below this
		const y = -alt;
		if (near) {
			// ---- UFO ----
			const u = this.ufoPos(view);
			if (Math.abs(x - u.x) < 20 + pad && Math.abs(alt - u.alt - 1) < 8 + pad) {
				return () => {
					if (this.ufo.panic >= PANIC.end) this.ufo.panic = 0;
				};
			}

			// ---- drifting astronaut ----
			const fl = this.drifterPos(view);
			if (Math.hypot(x - fl.x, alt - fl.alt) < 12 + pad) return () => this.nudge(fl.x, fl.alt, x, alt);

			// ---- station and its tethered astronaut ----
			const st = this.stationPos(view);
			const p = local(x, y, st.x, -st.alt, st.rot);
			const a = this.tetherPos();
			if (Math.hypot(p.x - a.x, p.y - a.y) < 9 + pad) {
				return () => {
					if (this.tetherAge > 2.6) this.tetherAge = 0;
				};
			}
			if (Math.abs(p.x) < 62 + pad && Math.abs(p.y) < 25 + pad) {
				return () => {
					if (this.stationAge > 0.9) this.stationAge = 0;
				};
			}

			// ---- satellites ----
			const span = this.span(view);
			for (const s of this.sats) {
				const q = local(x, y, s.x, -(FLOOR + span * s.f), this.satRot(s));
				if (Math.abs(q.x) < 16 + pad && q.y > -11 - pad && q.y < 4 + pad) {
					return () => {
						if (s.age > 0.9) s.age = 0;
					};
				}
			}
		}

		// ---- far things: moon, planet, constellation ----
		const moon = this.far(view, 0.88, 0.9, 0.7);
		if (moon.fade > 0.3 && Math.hypot(x - moon.x, alt - moon.alt) < 26 + pad) {
			return () => {
				if (this.cowAge > COW) this.cowAge = 0;
			};
		}
		const planet = this.far(view, 0.09, 0.42, 0.6);
		if (planet.fade > 0.3 && Math.abs(x - planet.x) < 30 + pad && Math.abs(alt - planet.alt) < 16 + pad) {
			return () => {
				if (this.ringAge > 1.8) this.ringAge = 0;
			};
		}
		const kite = this.far(view, 0.16, 0.86, 0.6);
		if (kite.fade > 0.3 && Math.abs(x - kite.x) < 74 + pad && alt - kite.alt < 34 + pad && kite.alt - alt < 38 + pad) {
			return () => {
				const drawn = KITE.step * (LINKS.length - 1) + KITE.draw;
				const end = KITE.hold + KITE.out;
				if (this.kiteAge >= end) this.kiteAge = 0;
				else if (this.kiteAge > drawn) this.kiteAge = Math.min(this.kiteAge, KITE.label + 0.4);
			};
		}

		return null;
	}

	/**
	 * A click on empty sky: a shooting star, in space or once the stars are out.
	 * Tried after everything else, and only on click (it doesn't show a pointer).
	 */
	sky(x: number, alt: number, view: View): Poke {
		if ((view.top > 1300 && alt > FLOOR) || ((look.stars ?? 0) > 0.4 && alt > 450)) return () => this.shoot(x, alt);
		return null;
	}

	/** push the drifter away from a click at (cx, calt) */
	private nudge(ax: number, aalt: number, cx: number, calt: number) {
		let dx = ax - cx;
		let da = aalt - calt;
		const len = Math.hypot(dx, da);
		if (len < 0.5) {
			const r = rand(0, Math.PI * 2);
			dx = Math.cos(r);
			da = Math.sin(r);
		} else {
			dx /= len;
			da /= len;
		}
		const d = this.drift;
		d.vx = dx * 105;
		d.va = da * 105;
		d.spin = (dx >= 0 ? -1 : 1) * rand(1.6, 2.4);
		// a puff from the jetpack, back towards the finger
		for (let i = 0; i < 7; i++) {
			const sp = rand(25, 60);
			const j = rand(-0.5, 0.5);
			const c = Math.cos(j);
			const s = Math.sin(j);
			this.puffs.push({ x: ax - dx * 6, alt: aalt - da * 6, vx: -(dx * c - da * s) * sp, va: -(dx * s + da * c) * sp, life: rand(0, 0.15) });
		}
		if (this.puffs.length > 30) this.puffs.splice(0, this.puffs.length - 30);
	}

	private span(view: View) {
		return Math.max(600, view.ceiling - FLOOR);
	}

	/** fx: 0..1 across the visible width; fa: 0..1 up the space band */
	private at(view: View, span: number, fx: number, fa: number) {
		return { x: lerp(view.left, view.right, fx), alt: FLOOR + span * fa };
	}

	/**
	 * Where a far (parallax) thing appears: its altitude after the parallax
	 * shift, and how faded it is. They lag behind the scroll, so they fade out
	 * as they sink towards the atmosphere instead of following you into the
	 * clouds.
	 */
	private far(view: View, fx: number, fa: number, depth: number) {
		const p = this.at(view, this.span(view), fx, fa);
		const alt = p.alt - parallax(view, view.camTop, depth);
		return { x: p.x, alt, fade: clamp((alt - 1550) / 250, 0, 1) };
	}

	private drifterPos(view: View) {
		// on a narrow screen the text runs edge to edge, so the drifter keeps to
		// the empty sky between the intro and the projects instead
		const span = this.span(view);
		const narrow = view.right - view.left < 900;
		const fl = narrow ? this.at(view, span, 0.3, 0.42) : this.at(view, span, 0.12, 0.66);
		const t = this.t;
		return { x: fl.x + Math.sin(t * 0.07) * 25 + this.drift.ox, alt: fl.alt + Math.sin(t * 0.05) * 20 + this.drift.oa };
	}

	private stationPos(view: View) {
		const st = this.at(view, this.span(view), 0.86, 0.5);
		const t = this.t;
		return { x: st.x, alt: st.alt - Math.sin(t * 0.2) * 3, rot: Math.sin(t * 0.06) * 0.05 - 0.04 };
	}

	/** the tethered astronaut, in the station's frame; it bobs out along the tether when poked */
	private tetherPos() {
		const t = this.t;
		const a = this.tetherAge;
		const out = a < 6 ? 15 * Math.exp(-a * 0.75) * Math.sin(a * 2.4) : 0;
		return { x: 20 + Math.sin(t * 0.3) * 6 + out * 0.6, y: 38 + Math.cos(t * 0.23) * 4 + out * 0.8, out };
	}

	private satRot(s: { speed: number }) {
		return (s.speed > 0 ? 0 : 2.4) + Math.sin(this.t * 0.3) * 0.2;
	}

	private ufoPos(view: View) {
		const u = this.ufo;
		const p = this.at(view, this.span(view), u.x, u.alt);
		const t = this.t;
		// jitter while it panics: a shiver, then a zigzag as it dashes off
		let jx = 0;
		let ja = 0;
		if (u.panic < PANIC.startle) {
			jx = Math.sin(t * 53) * 1.6;
			ja = Math.cos(t * 47) * 1.2;
		} else if (u.panic < PANIC.end) {
			const p = u.panic - PANIC.startle;
			const k = 1 - p / (PANIC.end - PANIC.startle);
			jx = Math.sin(p * 26) * 7 * k;
			ja = Math.sin(p * 19) * 4 * k;
		}
		return { x: p.x + jx, alt: p.alt - Math.sin(t * 1.6) * 2.5 + ja };
	}

	draw(ctx: CanvasRenderingContext2D, view: View) {
		const t = this.t;
		const span = this.span(view);
		this.labelSize = Math.max(12, (9 * (view.right - view.left)) / window.innerWidth);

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
		const far = (fx: number, fa: number, depth: number, draw: (x: number, y: number) => void) => {
			const p = this.far(view, fx, fa, depth);
			if (p.fade <= 0) return;
			ctx.save();
			ctx.globalAlpha = p.fade;
			draw(p.x, -p.alt);
			ctx.restore();
		};
		far(0.09, 0.42, 0.6, (x, y) => this.drawPlanet(ctx, x, y));
		far(0.16, 0.86, 0.6, (x, y) => this.drawConstellation(ctx, x, y));
		far(0.88, 0.9, 0.7, (x, y) => this.drawMoon(ctx, x, y));

		// ---- near things ----
		for (const s of this.sats) this.drawSatellite(ctx, s.x, -(FLOOR + span * s.f), this.satRot(s), s.age);

		const st = this.stationPos(view);
		this.drawStation(ctx, st.x, -st.alt, st.rot);

		for (const p of this.puffs) {
			const u = clamp(p.life, 0, 1);
			ctx.fillStyle = cream(0.55 * (1 - u) * (1 - u));
			ctx.beginPath();
			ctx.arc(p.x, -p.alt, 1.2 + u * 4, 0, Math.PI * 2);
			ctx.fill();
		}
		const fl = this.drifterPos(view);
		this.drawAstronaut(ctx, fl.x, -fl.alt, t * 0.14 + this.drift.rot, 0.5, Math.sin(t * 0.9));

		const u = this.ufoPos(view);
		this.drawUfo(ctx, u.x, -u.alt, this.ufo.tilt, this.ufo.panic);
	}

	/** shooting stars; drawn apart from the rest so they also show in the lower night sky */
	drawShooters(ctx: CanvasRenderingContext2D) {
		for (const s of this.shooters) {
			// one you click into being starts bright; the others swell and fade
			const u = s.life / s.dur;
			const a = s.spark ? Math.min(1, 0.6 + u * 3) * clamp((1 - u) / 0.45, 0, 1) : Math.sin(u * Math.PI);
			const x0 = s.x;
			const y0 = -s.alt;
			// the tail grows out of the start point, then trails at full length
			const tail = Math.min(s.life, 0.15);
			const x1 = s.x - s.vx * tail;
			const y1 = -(s.alt - s.va * tail);
			const g = ctx.createLinearGradient(x0, y0, x1, y1);
			g.addColorStop(0, cream(a));
			g.addColorStop(1, cream(0));
			ctx.strokeStyle = g;
			ctx.lineWidth = 1.3;
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.stroke();
			if (s.spark && s.life < 0.45) {
				// a twinkle where it was clicked into being
				const k = 1 - s.life / 0.45;
				const sx = s.x - s.vx * s.life;
				const sy = -(s.alt - s.va * s.life);
				const r = 2 + (1 - k) * 5;
				ctx.strokeStyle = cream(0.8 * k);
				ctx.lineWidth = 0.8;
				ctx.beginPath();
				ctx.moveTo(sx - r, sy);
				ctx.lineTo(sx + r, sy);
				ctx.moveTo(sx, sy - r);
				ctx.lineTo(sx, sy + r);
				ctx.stroke();
			}
		}
	}

	drawPlanet(ctx: CanvasRenderingContext2D, x: number, y: number) {
		const r = 15;
		// a poke sets the ring wobbling, then it settles
		const a = this.ringAge;
		const w = a < 6 ? Math.exp(-a * 1.3) : 0;
		const tilt = -0.35 + 0.32 * w * Math.sin(a * 8.5);
		const ry = 7 + 3.5 * w * Math.sin(a * 8.5 + 1.2);
		// a few bits of ice in the ring show it turning
		const bits = [0, 2.1, 4.3].map((o) => this.ringSpin + o);
		const bit = (b: number) => {
			ctx.fillRect(Math.cos(b) * 30 - 1.2, Math.sin(b) * ry - 1.2, 2.4, 2.4);
		};
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(tilt);
		ctx.strokeStyle = mixRgb(0.55);
		ctx.lineWidth = 2;
		ctx.beginPath(); // back half of the ring
		ctx.ellipse(0, 0, 30, ry, 0, Math.PI, Math.PI * 2);
		ctx.stroke();
		ctx.fillStyle = mixRgb(0.85);
		for (const b of bits) if (Math.sin(b) < 0) bit(b);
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
		ctx.ellipse(0, 0, 30, ry, 0, 0, Math.PI);
		ctx.stroke();
		ctx.fillStyle = mixRgb(0.85);
		for (const b of bits) if (Math.sin(b) >= 0) bit(b);
		ctx.restore();
	}

	drawMoon(ctx: CanvasRenderingContext2D, x: number, y: number) {
		// a plain crescent; the dark side, in the colour of the sky up here,
		// hides the stars behind it
		const r = 26;
		ctx.fillStyle = CREAM;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = look.sky ? look.sky[0][1] : INK;
		ctx.beginPath();
		ctx.arc(x - 10, y - 5, r - 1, 0, Math.PI * 2);
		ctx.fill();
		if (this.cowAge < COW) this.drawCow(ctx, x, y, this.cowAge);
	}

	/** and the cow jumped over the moon */
	private drawCow(ctx: CanvasRenderingContext2D, mx: number, my: number, age: number) {
		const crouch = 0.25;
		const land = 0.2;
		const air = COW - crouch - land;
		const u = clamp((age - crouch) / air, 0, 1);
		const x = mx + lerp(-44, 44, u);
		const hop = Math.sin(Math.PI * u);
		const y = my + 20 - hop * 70;
		// squash before take-off and on landing, stretch in the air
		const squash = age < crouch ? Math.sin((age / crouch) * Math.PI) * 0.25 : age > crouch + air ? Math.sin(((age - crouch - air) / land) * Math.PI) * 0.25 : 0;
		const fadeIn = clamp(age / 0.15, 0, 1);
		const fadeOut = clamp((COW - age) / 0.15, 0, 1);
		const inAir = u > 0 && u < 1 ? 1 : 0;
		const stretch = inAir * Math.sin(Math.PI * u);

		ctx.save();
		ctx.globalAlpha *= fadeIn * fadeOut;
		ctx.translate(x, y);
		ctx.rotate(Math.cos(Math.PI * u) * -0.45 * inAir); // nose up, then nose down
		ctx.scale(1 + squash * 0.5, 1 - squash);
		ctx.fillStyle = CREAM;
		ctx.strokeStyle = CREAM;
		ctx.lineCap = 'round';
		// legs: tucked under when standing, flung fore and aft mid-leap
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		const reach = stretch * 3.5;
		for (const [lx, dir] of [[-4, -1], [-2.4, -1], [3, 1], [4.6, 1]] as const) {
			ctx.moveTo(lx, 2);
			ctx.lineTo(lx + dir * reach, 6 - stretch * 1.2);
		}
		ctx.moveTo(-6, -1); // tail
		ctx.quadraticCurveTo(-8.5, -2 + stretch * 2, -8.5, 2 + stretch * 0.5);
		ctx.stroke();
		ctx.beginPath(); // body and head
		ctx.roundRect(-6.5, -2.8, 12, 5.6, 2.6);
		ctx.roundRect(4.2, -5.2, 4.6, 3.8, 1.6);
		ctx.fill();
		ctx.lineWidth = 1;
		ctx.beginPath(); // horns
		ctx.moveTo(5.2, -5);
		ctx.lineTo(4.6, -6.6);
		ctx.stroke();
		// patches, which also keep the cow readable against the moon
		ctx.fillStyle = INK;
		ctx.beginPath();
		ctx.ellipse(-2.5, -0.6, 2, 1.4, 0.3, 0, Math.PI * 2);
		ctx.ellipse(1.8, 0.8, 1.4, 1, -0.2, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillRect(7.2, -4.2, 0.9, 0.9); // eye
		ctx.restore();
	}

	drawConstellation(ctx: CanvasRenderingContext2D, x: number, y: number) {
		const hover = this.linked;
		// a click spells it out line by line, names it, then lets it go
		const a = this.kiteAge;
		const end = KITE.hold + KITE.out;
		const clicked = a < end ? clamp((end - a) / KITE.out, 0, 1) : 0;
		const line = (i: number) => {
			const byHover = clamp(hover * LINKS.length - i, 0, 1);
			const byClick = clicked * easeOut(clamp((a - i * KITE.step) / KITE.draw, 0, 1));
			return Math.max(byHover, byClick);
		};
		const k = Math.max(hover, clicked);
		if (k > 0) {
			ctx.strokeStyle = cream(Math.min(0.5, 0.35 * hover + 0.5 * clicked));
			ctx.lineWidth = 0.7;
			ctx.beginPath();
			for (const [i, [ai, bi]] of LINKS.entries()) {
				// lines draw themselves in, one after another
				const u = line(i);
				if (u <= 0) continue;
				const [ax, ay] = CONSTELLATION[ai];
				const [bx, by] = CONSTELLATION[bi];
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
		if (clicked > 0 && a > KITE.label) {
			// its name, set small underneath
			if (!this.font) this.font = getComputedStyle(document.body).fontFamily || 'sans-serif';
			ctx.globalAlpha = base * 0.85 * clamp((a - KITE.label) / 0.6, 0, 1) * clicked;
			ctx.font = `500 ${this.labelSize}px ${this.font}`;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'top';
			ctx.letterSpacing = '1px';
			ctx.fillText(KITE_NAME, x, y + 48 + 3 * easeOut(clamp(1 - (a - KITE.label) / 0.6, 0, 1)));
			ctx.letterSpacing = '0px';
		}
		ctx.globalAlpha = base;
	}

	drawStation(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number) {
		// flat silhouette: truss, four pairs of panels, a cross of modules
		const t = this.t;
		const age = this.stationAge;
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		for (const px of [-50, -35, 35, 50]) {
			// the flash runs outwards from the core, panel by panel
			ctx.fillStyle = mixRgb(lerp(0.45, 1, flash(age - (Math.abs(px) - 35) * 0.008)));
			ctx.fillRect(px - 5, -25, 10, 22);
			ctx.fillRect(px - 5, 3, 10, 22);
		}
		ctx.fillStyle = CREAM;
		ctx.fillRect(-60, -1, 120, 2);
		ctx.beginPath();
		ctx.roundRect(-17, -4, 34, 8, 4);
		ctx.roundRect(-4, -15, 8, 30, 4);
		ctx.fill();
		ctx.fillStyle = cream(Math.sin(t * 3) > 0.7 || age < 1.4 ? 1 : 0.2); // beacon
		ctx.beginPath();
		ctx.arc(61, 0, 1.4, 0, Math.PI * 2);
		ctx.fill();
		this.drawSignal(ctx, 61, 0, 0, age - 0.15);

		// tethered astronaut on a spacewalk
		const { x: ax, y: ay, out } = this.tetherPos();
		ctx.strokeStyle = mixRgb(0.5);
		ctx.lineWidth = 0.5;
		ctx.beginPath();
		ctx.moveTo(-1, 15);
		// the tether pulls taut as the astronaut bobs out
		const slack = 1 - clamp(out / 12, 0, 1);
		ctx.quadraticCurveTo(lerp((ax - 4) / 2, ax - 18, slack), lerp((ay + 12) / 2, ay - 2 + Math.sin(t * 0.5) * 5, slack), ax - 3, ay - 3);
		ctx.stroke();
		this.drawAstronaut(ctx, ax, ay, 0.35 * Math.sin(t * 0.25) - 0.4 + out * 0.04, 0.42, Math.sin(t * 1.6));
		ctx.restore();
	}

	/** a couple of thin arcs pulsing out from (x, y) towards angle dir */
	private drawSignal(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number, age: number) {
		if (age < 0 || age > 1.8) return;
		ctx.lineWidth = 0.7;
		for (let i = 0; i < 3; i++) {
			const a = age - i * 0.22;
			if (a < 0 || a > 1.1) continue;
			const u = a / 1.1;
			ctx.strokeStyle = cream(0.85 * (1 - u) * Math.min(1, a * 10));
			ctx.beginPath();
			ctx.arc(x, y, 3 + easeOut(u) * 22, dir - 0.55, dir + 0.55);
			ctx.stroke();
		}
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

	drawSatellite(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, age = IDLE) {
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		ctx.fillStyle = mixRgb(lerp(0.5, 1, flash(age)));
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
		ctx.fillStyle = cream(Math.sin(this.t * 4 + x) > 0.85 || age < 1.4 ? 1 : 0.2);
		ctx.beginPath();
		ctx.arc(0, -10, 1.2, 0, Math.PI * 2);
		ctx.fill();
		this.drawSignal(ctx, 0, -10, -Math.PI / 2, age - 0.15);
		ctx.restore();
	}

	/** panic: seconds since it was poked; it flashes its beam, then dashes off */
	drawUfo(ctx: CanvasRenderingContext2D, x: number, y: number, tilt = 0, panic = IDLE) {
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(tilt);
		if (panic < PANIC.startle + 0.1) {
			// the beam stutters on and off, and a ring of light pops around it
			const on = Math.sin(panic * 70) > -0.2 ? 1 : 0.25;
			const fade = 1 - clamp((panic - PANIC.startle + 0.1) / 0.2, 0, 1);
			const g = ctx.createLinearGradient(0, 2, 0, 46);
			g.addColorStop(0, cream(0.55 * on * fade));
			g.addColorStop(1, cream(0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.moveTo(-6, 2);
			ctx.lineTo(6, 2);
			ctx.lineTo(17, 46);
			ctx.lineTo(-17, 46);
			ctx.closePath();
			ctx.fill();
			const u = clamp(panic / 0.35, 0, 1);
			if (u < 1) {
				ctx.strokeStyle = cream(0.8 * (1 - u));
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.ellipse(0, -1, 20 + u * 16, 8 + u * 9, 0, 0, Math.PI * 2);
				ctx.stroke();
			}
		}
		ctx.fillStyle = mixRgb(0.55); // dome
		ctx.beginPath();
		ctx.ellipse(0, -3, 7.5, 7, 0, Math.PI, 0);
		ctx.fill();
		ctx.fillStyle = CREAM; // saucer
		ctx.beginPath();
		ctx.ellipse(0, 0, 19, 4.5, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = INK; // running lights, racing while it panics
		const speed = panic < PANIC.end ? 22 : 6;
		for (let i = 0; i < 5; i++) {
			const on = Math.floor(this.t * speed) % 5 === i;
			ctx.globalAlpha = on ? 1 : 0.35;
			ctx.beginPath();
			ctx.arc(-12 + i * 6, 0.5, 1.2, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.restore();
	}
}
