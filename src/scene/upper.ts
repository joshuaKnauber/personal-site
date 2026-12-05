// Upper sky (altitude ~1100–1650): aurora curtains, a high airliner drawing a
// contrail, and a weather balloon that rises until it bursts.
import { CREAM, WORLD_W, clamp, cream, look, mixRgb, parallax, rand, type Poke, type View } from './shared';

const ANCHOR = 1380;

type TrailPt = { x: number; alt: number; age: number; life: number };
type Shard = { x: number; alt: number; vx: number; va: number; rot: number };

const TRAIL = 9; // seconds a contrail lasts
const HEART_TRAIL = 15; // a heart's contrail lingers a while longer

/**
 * A heart, as a polyline starting and ending at its bottom tip (0, 0), up the
 * right side first, so a jet flying right can fly it and carry on. Altitude up.
 * With each point, the distance along the path to it.
 */
const HEART = (() => {
	const S = 3.9;
	const pts: { x: number; alt: number; d: number }[] = [];
	const N = 240;
	for (let i = 0; i <= N; i++) {
		const t = Math.PI - (i / N) * Math.PI * 2;
		const x = 16 * Math.sin(t) ** 3;
		const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
		const p = { x: x * S, alt: (y + 17) * S, d: 0 };
		if (pts.length) {
			const q = pts[pts.length - 1];
			p.d = q.d + Math.hypot(p.x - q.x, p.alt - q.alt);
		}
		pts.push(p);
	}
	return pts;
})();
const HEART_LEN = HEART[HEART.length - 1].d;

/** a point d along the heart, and the heading there (radians, altitude up) */
function heartAt(d: number) {
	let i = 1;
	while (i < HEART.length - 1 && HEART[i].d < d) i++;
	const a = HEART[i - 1];
	const b = HEART[i];
	const u = clamp((d - a.d) / (b.d - a.d || 1), 0, 1);
	return { x: a.x + (b.x - a.x) * u, alt: a.alt + (b.alt - a.alt) * u, heading: Math.atan2(b.alt - a.alt, b.x - a.x) };
}

const FLARE = 2.8; // seconds the aurora flares when poked

export class Upper {
	t = 0;
	jet = { x: -60, alt: 1250, speed: 75, wait: 0, heading: 0, heart: null as null | { x: number; alt: number; d: number } };
	/** the aurora's flare: where it was poked, and how long ago (-1: none) */
	flare = { x: 0, t: -1 };
	trail: TrailPt[] = [];
	trailTimer = 0;
	balloon = { x: 1000, alt: 1080, r: 7, state: 'rise' as 'rise' | 'burst' | 'wait', timer: 0 };
	shards: Shard[] = [];
	payload = { x: 0, alt: 0, vis: 0 };

	update(dt: number) {
		this.t += dt;

		const j = this.jet;
		if (j.wait > 0) {
			j.wait -= dt;
		} else {
			if (j.heart) {
				// flying the heart: the jet follows the shape, so its contrail draws it
				const h = j.heart;
				h.d += j.speed * 0.9 * dt;
				const p = heartAt(Math.min(h.d, HEART_LEN));
				j.x = h.x + p.x;
				j.alt = h.alt + p.alt;
				j.heading = p.heading;
				if (h.d >= HEART_LEN) j.heart = null;
			} else {
				j.x += j.speed * dt;
				// level out after the heart
				j.heading *= Math.max(0, 1 - dt * 4);
			}
			this.trailTimer -= dt;
			if (this.trailTimer <= 0) {
				this.trailTimer = 0.12;
				const life = j.heart ? HEART_TRAIL : TRAIL;
				this.trail.push({ x: j.x - 9 * Math.cos(j.heading), alt: j.alt - 9 * Math.sin(j.heading), age: 0, life });
			}
			if (j.x > WORLD_W + 80) {
				j.x = -80;
				j.alt = rand(1180, 1320);
				j.wait = rand(4, 10);
			}
		}
		for (const p of this.trail) {
			p.age += dt;
			p.alt -= 0.6 * dt; // contrail slowly sinks and spreads
		}
		this.trail = this.trail.filter((p) => p.age < p.life);
		if (this.flare.t >= 0) {
			this.flare.t += dt;
			if (this.flare.t > FLARE) this.flare.t = -1;
		}

		const b = this.balloon;
		if (b.state === 'rise') {
			b.alt += 16 * dt;
			b.x += Math.sin(this.t * 0.5) * 4 * dt;
			b.r = 7 + (b.alt - 1080) * 0.012; // expands in the thin air
			if (b.alt > 1640) this.burst();
		} else if (b.state === 'burst') {
			b.timer += dt;
			for (const s of this.shards) {
				s.x += s.vx * dt;
				s.alt += s.va * dt;
				s.va -= 25 * dt;
				s.rot += dt * 3;
			}
			// payload drifts down under a tiny parachute
			this.payload.alt -= 9 * dt;
			this.payload.x += Math.sin(this.t) * 3 * dt;
			if (b.timer > 6) {
				b.state = 'wait';
				b.timer = rand(2, 5);
			}
		} else {
			b.timer -= dt;
			if (b.timer <= 0) {
				Object.assign(b, { x: rand(820, 1250), alt: 1080, r: 7, state: 'rise' });
			}
		}
	}

	private burst() {
		const b = this.balloon;
		b.state = 'burst';
		b.timer = 0;
		this.shards = Array.from({ length: 9 }, (_, i) => {
			const a = (i / 9) * Math.PI * 2 + rand(-0.2, 0.2);
			return { x: b.x, alt: b.alt, vx: Math.cos(a) * rand(18, 30), va: Math.sin(a) * rand(18, 30), rot: rand(0, 6) };
		});
		this.payload = { x: b.x, alt: b.alt - b.r - 14, vis: 1 };
	}

	/** how visible the aurora is: only once it's properly dark */
	private auroraVis() {
		return clamp(((look.stars ?? 0) - 0.4) / 0.4, 0, 1);
	}

	/** the aurora's two curtains: base altitude, sway, speed, opacity */
	private static CURTAINS = [
		[1470, 40, 0.12, 0.07],
		[1530, 28, -0.09, 0.05],
	] as const;

	/** where a curtain's hem and top are at x, and how much the flare lifts it there */
	private curtain(x: number, base: number, amp: number, speed: number) {
		const t = this.t;
		const boost = this.flareAt(x);
		const crest = base + Math.sin(x * 0.0042 + t * speed) * amp + Math.sin(x * 0.013 - t * speed * 2.3) * 12 + Math.sin(x * 0.05 - t * 6) * 6 * boost;
		const h = 70 + Math.sin(x * 0.009 + t * speed * 1.7) * 30 + 45 * boost;
		return { crest, h, boost };
	}

	/** the flare at x, 0 … 1: a swell that runs outwards from where it was poked, then dies down */
	private flareAt(x: number) {
		const f = this.flare;
		if (f.t < 0) return 0;
		const env = Math.min(1, f.t / 0.3) * clamp((FLARE - f.t) / 1.4, 0, 1);
		const ring = Math.exp(-(((Math.abs(x - f.x) - f.t * 340) / 110) ** 2));
		const glow = Math.exp(-(((x - f.x) / 260) ** 2)) * 0.5;
		return env * Math.min(1, ring + glow);
	}

	/** what a click at (x, alt), in world units, does here; see Poke in shared.ts */
	hit(x: number, alt: number, view: View, pad: number): Poke {
		// the weather balloon, while it's up: popped early
		const b = this.balloon;
		if (b.state === 'rise' && Math.hypot(x - b.x, alt - (b.alt - 6)) < b.r + 8 + pad) return () => this.balloon.state === 'rise' && this.burst();

		// the airliner, if it's in the sky and not already busy
		const j = this.jet;
		const ja = alt + parallax(view, ANCHOR, 0.85); // into the jet's layer
		if (j.wait <= 0 && Math.abs(x - j.x) < 12 + pad && Math.abs(ja - j.alt) < 5 + pad) {
			return () => {
				const jj = this.jet;
				if (jj.heart || jj.wait > 0) return;
				jj.heart = { x: jj.x, alt: jj.alt, d: 0 };
			};
		}

		// the aurora, only at night
		if (this.auroraVis() < 0.3) return null;
		const aa = alt + parallax(view, ANCHOR, 0.55);
		for (const [base, amp, speed] of Upper.CURTAINS) {
			const { crest, h } = this.curtain(x, base, amp, speed);
			if (aa > crest - pad && aa < crest + h * 0.8) {
				return () => {
					this.flare.x = x;
					this.flare.t = 0;
				};
			}
		}
		return null;
	}

	draw(ctx: CanvasRenderingContext2D, view: View) {
		ctx.save();
		ctx.translate(0, parallax(view, ANCHOR, 0.55));
		this.drawAurora(ctx);
		ctx.restore();

		ctx.save();
		ctx.translate(0, parallax(view, ANCHOR, 0.85));
		this.drawJet(ctx);
		ctx.restore();

		this.drawBalloon(ctx);
	}

	drawAurora(ctx: CanvasRenderingContext2D) {
		const t = this.t;
		const flaring = this.flare.t >= 0;
		const vis = this.auroraVis();
		for (const [base, amp, speed, alpha] of Upper.CURTAINS) {
			const top: [number, number][] = [];
			const bottom: [number, number][] = [];
			const boosts: number[] = [];
			for (let x = -20; x <= WORLD_W + 20; x += 12) {
				const { crest, h, boost } = this.curtain(x, base, amp, speed);
				top.push([x, -(crest + h)]);
				bottom.push([x, -crest]);
				boosts.push(boost);
			}
			// curtain: bright at the lower hem, fading upwards
			const g = ctx.createLinearGradient(0, -(base - amp - 10), 0, -(base + amp + 110));
			g.addColorStop(0, cream(alpha));
			g.addColorStop(1, cream(0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.moveTo(bottom[0][0], bottom[0][1]);
			for (const [x, y] of bottom) ctx.lineTo(x, y);
			for (let i = top.length - 1; i >= 0; i--) ctx.lineTo(top[i][0], top[i][1]);
			ctx.closePath();
			ctx.fill();
			if (flaring && vis > 0) {
				// the flare: the lower hem brightens where the swell has reached
				const hg = ctx.createLinearGradient(-20, 0, WORLD_W + 20, 0);
				boosts.forEach((k, i) => hg.addColorStop(i / (boosts.length - 1), cream(alpha * 3.2 * k * vis)));
				ctx.fillStyle = hg;
				ctx.beginPath();
				ctx.moveTo(bottom[0][0], bottom[0][1]);
				for (const [x, y] of bottom) ctx.lineTo(x, y);
				for (let i = top.length - 1; i >= 0; i--) ctx.lineTo(top[i][0], bottom[i][1] + (top[i][1] - bottom[i][1]) * 0.45);
				ctx.closePath();
				ctx.fill();
			}
			// faint vertical rays
			ctx.lineWidth = 1;
			ctx.strokeStyle = cream(alpha * 0.7);
			ctx.beginPath();
			for (let i = 0; i < bottom.length; i += 2) {
				const flick = 0.5 + 0.5 * Math.sin(t * 0.8 + i * 1.7);
				ctx.moveTo(bottom[i][0], bottom[i][1]);
				ctx.lineTo(bottom[i][0], bottom[i][1] + (top[i][1] - bottom[i][1]) * (0.4 + 0.5 * flick));
			}
			ctx.stroke();
			if (flaring && vis > 0) {
				// and its rays shoot up brighter
				for (let i = 0; i < bottom.length; i++) {
					const k = boosts[i];
					if (k < 0.05) continue;
					const flick = 0.5 + 0.5 * Math.sin(t * 3 + i * 1.7);
					ctx.strokeStyle = cream(alpha * 2.4 * k * vis);
					ctx.beginPath();
					ctx.moveTo(bottom[i][0], bottom[i][1]);
					ctx.lineTo(bottom[i][0], bottom[i][1] + (top[i][1] - bottom[i][1]) * (0.5 + 0.45 * flick));
					ctx.stroke();
				}
			}
		}
	}

	drawJet(ctx: CanvasRenderingContext2D) {
		// contrail: two engine lines that widen and fade with age
		ctx.lineCap = 'round';
		for (let i = 1; i < this.trail.length; i++) {
			const a = this.trail[i - 1];
			const b = this.trail[i];
			// a heart's trail outlives the one after it: don't bridge the gap
			if (Math.abs(a.age - b.age) > 0.5) continue;
			const u = b.age / b.life;
			ctx.strokeStyle = cream(0.32 * (1 - u));
			ctx.lineWidth = 0.8 + u * 3.5;
			ctx.beginPath();
			ctx.moveTo(a.x, -a.alt);
			ctx.lineTo(b.x, -b.alt);
			ctx.stroke();
		}
		const j = this.jet;
		if (j.wait > 0) return;
		ctx.save();
		ctx.translate(j.x, -j.alt);
		ctx.rotate(-j.heading);
		const x = 0;
		const y = 0;
		ctx.fillStyle = CREAM;
		ctx.beginPath(); // fuselage
		ctx.ellipse(x, y, 10, 1.4, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.beginPath(); // swept wing + tail
		ctx.moveTo(x + 1, y);
		ctx.lineTo(x - 4, y + 4);
		ctx.lineTo(x - 2, y + 4);
		ctx.lineTo(x + 4, y);
		ctx.moveTo(x - 7, y);
		ctx.lineTo(x - 10, y - 4);
		ctx.lineTo(x - 8.5, y - 4);
		ctx.lineTo(x - 5, y);
		ctx.fill();
		ctx.restore();
	}

	drawBalloon(ctx: CanvasRenderingContext2D) {
		const b = this.balloon;
		ctx.strokeStyle = CREAM;
		ctx.fillStyle = CREAM;
		if (b.state === 'rise') {
			const y = -b.alt;
			ctx.beginPath();
			ctx.arc(b.x, y, b.r, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath(); // neck
			ctx.moveTo(b.x - 2, y + b.r - 1);
			ctx.lineTo(b.x, y + b.r + 3);
			ctx.lineTo(b.x + 2, y + b.r - 1);
			ctx.fill();
			ctx.lineWidth = 0.5;
			ctx.beginPath();
			ctx.moveTo(b.x, y + b.r + 3);
			ctx.lineTo(b.x + Math.sin(this.t * 1.3), y + b.r + 15);
			ctx.stroke();
			ctx.fillRect(b.x - 2 + Math.sin(this.t * 1.3), y + b.r + 15, 4, 3.5); // instrument box
		} else if (b.state === 'burst') {
			const fade = clamp(1 - b.timer / 1.2, 0, 1);
			ctx.fillStyle = mixRgb(0.8);
			ctx.globalAlpha = fade;
			for (const s of this.shards) {
				ctx.save();
				ctx.translate(s.x, -s.alt);
				ctx.rotate(s.rot);
				ctx.fillRect(-2, -0.7, 4, 1.4);
				ctx.restore();
			}
			// little "pop" lines
			if (b.timer < 0.25) {
				ctx.lineWidth = 0.8;
				ctx.beginPath();
				for (let i = 0; i < 8; i++) {
					const a = (i / 8) * Math.PI * 2;
					const r0 = b.r + b.timer * 40;
					ctx.moveTo(b.x + Math.cos(a) * r0, -b.alt + Math.sin(a) * r0);
					ctx.lineTo(b.x + Math.cos(a) * (r0 + 5), -b.alt + Math.sin(a) * (r0 + 5));
				}
				ctx.stroke();
			}
			ctx.globalAlpha = clamp(1 - (b.timer - 4) / 2, 0, 1);
			const p = this.payload;
			const py = -p.alt;
			ctx.fillStyle = CREAM;
			ctx.beginPath(); // tiny chute
			ctx.ellipse(p.x, py - 9, 5, 2.5, 0, Math.PI, 0);
			ctx.fill();
			ctx.lineWidth = 0.4;
			ctx.beginPath();
			ctx.moveTo(p.x - 5, py - 9);
			ctx.lineTo(p.x, py);
			ctx.lineTo(p.x + 5, py - 9);
			ctx.stroke();
			ctx.fillRect(p.x - 2, py, 4, 3.5);
			ctx.globalAlpha = 1;
		}
	}
}
