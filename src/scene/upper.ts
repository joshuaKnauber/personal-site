// Upper sky (altitude ~1100–1650): aurora curtains, a high airliner drawing a
// contrail, and a weather balloon that rises until it bursts.
import { CREAM, WORLD_W, clamp, cream, mixRgb, parallax, rand, type View } from './shared';

const ANCHOR = 1380;

type TrailPt = { x: number; alt: number; age: number };
type Shard = { x: number; alt: number; vx: number; va: number; rot: number };

export class Upper {
	t = 0;
	jet = { x: -60, alt: 1250, speed: 75, wait: 0 };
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
			j.x += j.speed * dt;
			this.trailTimer -= dt;
			if (this.trailTimer <= 0) {
				this.trailTimer = 0.12;
				this.trail.push({ x: j.x - 9, alt: j.alt, age: 0 });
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
		this.trail = this.trail.filter((p) => p.age < 9);

		const b = this.balloon;
		if (b.state === 'rise') {
			b.alt += 16 * dt;
			b.x += Math.sin(this.t * 0.5) * 4 * dt;
			b.r = 7 + (b.alt - 1080) * 0.012; // expands in the thin air
			if (b.alt > 1640) {
				b.state = 'burst';
				b.timer = 0;
				this.shards = Array.from({ length: 9 }, (_, i) => {
					const a = (i / 9) * Math.PI * 2 + rand(-0.2, 0.2);
					return { x: b.x, alt: b.alt, vx: Math.cos(a) * rand(18, 30), va: Math.sin(a) * rand(18, 30), rot: rand(0, 6) };
				});
				this.payload = { x: b.x, alt: b.alt - b.r - 14, vis: 1 };
			}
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
		for (const [base, amp, speed, alpha] of [
			[1470, 40, 0.12, 0.07],
			[1530, 28, -0.09, 0.05],
		] as const) {
			const top: [number, number][] = [];
			const bottom: [number, number][] = [];
			for (let x = -20; x <= WORLD_W + 20; x += 12) {
				const crest = base + Math.sin(x * 0.0042 + t * speed) * amp + Math.sin(x * 0.013 - t * speed * 2.3) * 12;
				const h = 70 + Math.sin(x * 0.009 + t * speed * 1.7) * 30;
				top.push([x, -(crest + h)]);
				bottom.push([x, -crest]);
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
			// faint vertical rays
			ctx.strokeStyle = cream(alpha * 0.7);
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (let i = 0; i < bottom.length; i += 2) {
				const flick = 0.5 + 0.5 * Math.sin(t * 0.8 + i * 1.7);
				ctx.moveTo(bottom[i][0], bottom[i][1]);
				ctx.lineTo(bottom[i][0], bottom[i][1] + (top[i][1] - bottom[i][1]) * (0.4 + 0.5 * flick));
			}
			ctx.stroke();
		}
	}

	drawJet(ctx: CanvasRenderingContext2D) {
		// contrail: two engine lines that widen and fade with age
		ctx.lineCap = 'round';
		for (let i = 1; i < this.trail.length; i++) {
			const a = this.trail[i - 1];
			const b = this.trail[i];
			const u = b.age / 9;
			ctx.strokeStyle = cream(0.32 * (1 - u));
			ctx.lineWidth = 0.8 + u * 3.5;
			ctx.beginPath();
			ctx.moveTo(a.x, -a.alt);
			ctx.lineTo(b.x, -b.alt);
			ctx.stroke();
		}
		const j = this.jet;
		if (j.wait > 0) return;
		const x = j.x;
		const y = -j.alt;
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
