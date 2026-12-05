// Birds at three depths, each with a life of its own:
//
//   far   now and then a murmuration drifts slowly across the far valley,
//         breathing and folding as it goes.
//   mid   a small flock that takes off from the firs on the crest (or comes
//         in from the side), falls into a loose skein as it crosses, and
//         either leaves the picture or glides down into another stand.
//         A hawk circles on a thermal, climbing, then glides away.
//   near  now and then a few swallows sweep close past the viewer, big and
//         quick, dipping towards the meadow and banking away.
//
// Birds keep to daylight: as it gets dark the flocks go to roost and nothing
// new sets off, so the night sky is empty.
import { WORLD_W, clamp, lerp, look, mixColor, rand, type Poke } from './shared';

export type BirdEnv = {
	/** treetops on the crest where the mid flocks roost */
	perches: { x: number; y: number }[];
};

type Bird = {
	x: number; y: number;
	phase: number; freq: number; glide: number; size: number;
	/** seconds before it joins in (staggered take-offs and landings) */
	delay: number;
	/** how quickly it follows its place in the flock, and its top speed */
	k: number; vmax: number;
	/** its place in the flock */
	a: number; r: number; w: number;
	/** where it roosts, for landing */
	px: number; py: number;
	seen: boolean;
	/** a startled bird's own momentum, on top of keeping its place; it fades */
	vx: number; vy: number;
};

type Murmur = {
	birds: Bird[];
	x: number; y: number; dir: number; speed: number;
	age: number; R: number; seed: number;
	/** 1 just after a fright, easing back to 0 as it gathers again */
	scare: number;
};

type Skein = {
	birds: Bird[];
	x: number; y: number; h: number; turn: number; speed: number;
	age: number; stateAge: number; state: 'fly' | 'land';
	waypoints: { x: number; y: number }[];
	/** the stand it will land in, if any */
	roost: { x: number; y: number }[] | null;
	/** the stand it took off from: the birds sit hidden there until their turn */
	from: { x: number; y: number }[] | null;
	/** 1 just after a fright, easing back to 0 as the V forms again */
	scare: number;
	/** flushed from a foreground tree: close by, so big, and drawn in front of the meadow */
	front?: boolean;
};

type Hawk = {
	x: number; y: number; cx: number; cy: number; th: number; R: number;
	state: 'in' | 'circle' | 'out' | 'stoop'; t: number; dir: number; phase: number; flap: number; size: number;
	/** the stoop: speed and heading of the dive, how far the wings are folded, and what it goes back to */
	sp: number; ang: number; fold: number; after: 'in' | 'out'; top: number;
};

type Swoop = {
	p0: [number, number]; p1: [number, number]; p2: [number, number];
	dur: number; age: number;
	birds: { lag: number; off: number; size: number; phase: number; freq: number; glide: number }[];
};

const TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (lo: number, hi: number, v: number) => {
	const u = clamp((v - lo) / (hi - lo), 0, 1);
	return u * u * (3 - 2 * u);
};
/** how busy the sky is: 1 by day, 0 once it's dark */
const activity = () => 1 - smooth(0.45, 0.8, look.stars ?? 0);

/** turn heading h towards (gx, gy) from (x, y), at most `turn` rad/s */
function steer(o: { x: number; y: number; h: number; turn: number }, gx: number, gy: number, dt: number, wobble = 0) {
	const d = wrap(Math.atan2(gy - o.y, gx - o.x) - o.h);
	o.h += clamp(d, -o.turn * dt, o.turn * dt) + wobble * dt;
}

/** ease a bird towards (tx, ty), no faster than its top speed */
function follow(b: Bird, tx: number, ty: number, dt: number, loose = 1) {
	const f = 1 - Math.exp(-b.k * loose * dt);
	let dx = (tx - b.x) * f;
	let dy = (ty - b.y) * f;
	const d = Math.hypot(dx, dy);
	const m = b.vmax * Math.max(1, loose) * dt;
	if (d > m) {
		dx *= m / d;
		dy *= m / d;
	}
	b.x += dx;
	b.y += dy;
	return d / Math.max(dt, 1e-4); // its speed, for flapping
}

/** a startled bird's momentum carries it, slowing as it gets its bearings */
function drift(b: Bird, dt: number, drag: number) {
	b.x += b.vx * dt;
	b.y += b.vy * dt;
	const f = Math.exp(-drag * dt);
	b.vx *= f;
	b.vy *= f;
}

/** push a bird away from (x, y): hardest close by, with a little scatter in the angle */
function startle(b: Bird, x: number, y: number, hard: number, soft: number, reach: number) {
	const d = Math.hypot(b.x - x, b.y - y);
	const a = (d > 0.5 ? Math.atan2(b.y - y, b.x - x) : rand(0, TAU)) + rand(-0.45, 0.45);
	const v = soft + hard * Math.exp(-d / reach);
	b.vx += Math.cos(a) * v * rand(0.75, 1.15);
	b.vy += Math.sin(a) * v * rand(0.75, 1.15);
	const m = Math.hypot(b.vx, b.vy);
	if (m > 220) {
		b.vx *= 220 / m;
		b.vy *= 220 / m;
	}
}

/** flap in bouts, gliding with wings held up in between */
function flap(b: { phase: number; freq: number; glide: number }, dt: number, rush = 1, glideRate = 0.25) {
	b.glide = Math.max(0, b.glide - dt);
	if (b.glide === 0 && Math.random() < dt * glideRate) b.glide = rand(0.5, 1.4);
	b.phase += dt * TAU * (b.glide > 0 ? 0 : b.freq * rush);
}
const wingOf = (b: { phase: number; glide: number }) => (b.glide > 0 ? 0.5 : Math.sin(b.phase));

export class Birds {
	far: Murmur[] = [];
	mid: Skein[] = [];
	hawk: Hawk | null = null;
	near: Swoop[] = [];
	timers = { far: 0, mid: 0, hawk: 0, near: rand(12, 25) };
	/** flocks that have landed and sit hidden in the trees, for flush() */
	roosting: { x: number; y: number; n: number }[] = [];

	constructor(private env: BirdEnv) {
		// something already in the air on first paint
		this.far.push(this.makeMurmur(true));
		this.mid.push(this.makeSkein(true));
		this.hawk = this.makeHawk(true);
	}

	// ---------- far: the murmuration ----------
	makeMurmur(initial = false): Murmur {
		const dir = Math.random() < 0.5 ? 1 : -1;
		const R = rand(42, 58);
		const m: Murmur = {
			birds: [],
			x: initial ? rand(300, 1100) : dir > 0 ? -R * 2 : WORLD_W + R * 2,
			y: rand(100, 165),
			dir, speed: rand(13, 18), age: 0, R, seed: rand(0, 100), scare: 0,
		};
		const n = Math.round(rand(45, 70));
		for (let i = 0; i < n; i++) {
			const b: Bird = {
				x: 0, y: 0,
				phase: rand(0, TAU), freq: rand(4.2, 5.6), glide: 0, size: rand(1.9, 2.6),
				delay: 0, k: rand(1.1, 2.4), vmax: rand(26, 34),
				a: rand(0, TAU), r: Math.sqrt(Math.random()), w: rand(0.25, 0.6) * (Math.random() < 0.5 ? -1 : 1),
				px: 0, py: 0, seen: true, vx: 0, vy: 0,
			};
			[b.x, b.y] = this.slot(m, b);
			m.birds.push(b);
		}
		return m;
	}

	/** a bird's place in the swarm: a breathing, folding blob, stretched sideways */
	slot(m: Murmur, b: Bird): [number, number] {
		const t = m.age + m.seed;
		const ang = b.a + b.w * t;
		const rx = m.R * (0.75 + 0.45 * Math.sin(t * 0.29));
		const ry = m.R * 0.4 * (0.75 + 0.5 * Math.sin(t * 0.37 + 1));
		let lx = b.r * rx * Math.cos(ang);
		let ly = b.r * ry * Math.sin(ang);
		// a slow wave runs through it, so it folds rather than just pulses
		ly += Math.sin(lx / m.R * 2.4 + t * 0.9) * m.R * 0.2;
		const rot = Math.sin(t * 0.13) * 0.3;
		const c = Math.cos(rot);
		const s = Math.sin(rot);
		return [m.x + lx * c - ly * s, m.y + lx * s + ly * c];
	}

	/** drift across the valley on a gently undulating line */
	updateMurmur(m: Murmur, dt: number) {
		m.age += dt;
		m.x += m.dir * m.speed * dt;
		m.y += Math.sin(m.age * 0.25 + m.seed) * 4 * dt;
		m.scare = Math.max(0, m.scare - dt / 3.5);
		for (const b of m.birds) {
			const [tx, ty] = this.slot(m, b);
			drift(b, dt, 1.7);
			// once the burst is spent they stream back in, quicker than they drift
			follow(b, tx, ty, dt, 1 + m.scare * 1.2);
			flap(b, dt, 1 + m.scare * 0.8, m.scare > 0.2 ? 0 : 0.12);
		}
	}

	// ---------- mid: a skein, and the hawk ----------
	stands() {
		// two stands of firs on the crest, split where there's a gap between them
		const p = [...this.env.perches].sort((a, b) => a.x - b.x);
		let cut = 1;
		for (let i = 1; i < p.length; i++) if (p[i].x - p[i - 1].x > p[cut].x - p[cut - 1].x) cut = i;
		return [p.slice(0, cut), p.slice(cut)];
	}

	makeSkein(initial = false): Skein {
		const stands = this.stands();
		const n = Math.round(rand(4, 8));
		const cruise = rand(150, 225);
		const leftEdge = { x: -90, y: cruise };
		const rightEdge = { x: WORLD_W + 90, y: cruise };
		// where it comes from and goes: the crest stands are on the right of
		// the picture, so a flock either takes off there and leaves, or comes
		// in and lands there, or just passes through
		const roll = initial ? 2 : Math.floor(rand(0, 3));
		let from: Skein['from'] = null;
		let roost: Skein['roost'] = null;
		let start: { x: number; y: number };
		let waypoints: { x: number; y: number }[];
		if (roll === 0) {
			from = stands[Math.floor(rand(0, 2))];
			start = { x: from[0].x, y: from[0].y + 6 };
			const exit = Math.random() < 0.7 ? leftEdge : rightEdge;
			waypoints = [{ x: lerp(start.x, exit.x, 0.25), y: cruise }, exit];
		} else if (roll === 1) {
			roost = stands[Math.floor(rand(0, 2))];
			start = Math.random() < 0.7 ? leftEdge : rightEdge;
			const c = roost.reduce((s, p) => s + p.x, 0) / roost.length;
			waypoints = [{ x: lerp(c, start.x, 0.3), y: cruise + 25 }, { x: c, y: roost[0].y - 30 }];
		} else {
			const ltr = Math.random() < 0.5;
			start = ltr ? leftEdge : rightEdge;
			if (initial) start = { x: rand(250, 700), y: cruise };
			waypoints = [ltr || initial ? rightEdge : leftEdge];
		}
		const first = waypoints[0];
		const s: Skein = {
			birds: [],
			x: start.x, y: start.y,
			h: from ? -Math.PI / 2 : Math.atan2(first.y - start.y, first.x - start.x),
			turn: 0.7, speed: rand(30, 38),
			age: 0, stateAge: 0, state: 'fly',
			waypoints, roost, from, scare: 0,
		};
		for (let i = 0; i < n; i++) {
			const perch = from ? from[i % from.length] : null;
			const b: Bird = {
				x: perch ? perch.x + rand(-6, 6) : start.x,
				y: perch ? perch.y + rand(4, 12) : start.y,
				phase: rand(0, TAU), freq: rand(2.6, 3.4), glide: 0, size: rand(4.2, 5.6),
				delay: from ? i * rand(0.3, 0.7) + rand(0, 0.4) : 0,
				k: rand(1.6, 2.6), vmax: rand(48, 60),
				a: 0, r: 0, w: 0,
				px: 0, py: 0, seen: false, vx: 0, vy: 0,
			};
			if (roost) {
				const p = roost[i % roost.length];
				b.px = p.x + rand(-7, 7);
				b.py = p.y + rand(2, 10);
			}
			if (!from) [b.x, b.y] = this.skeinSlot(s, i);
			s.birds.push(b);
		}
		return s;
	}

	/** a loose V seen from the side: each bird a step back and up or down */
	skeinSlot(s: Skein, i: number): [number, number] {
		const rank = Math.ceil(i / 2);
		const side = i % 2 ? 1 : -1;
		const along = -rank * 17;
		const across = side * rank * 6.5 + Math.sin(s.age * 0.6 + i * 1.7) * 2.2;
		const c = Math.cos(s.h);
		const sn = Math.sin(s.h);
		// the formation tilts only a little as it climbs or dives, so it stays a skein
		return [s.x + along * c - across * sn * 0.3, s.y + across + along * sn * 0.5];
	}

	updateSkein(s: Skein, dt: number) {
		s.age += dt;
		s.stateAge += dt;
		s.scare = Math.max(0, s.scare - dt / 3);
		const wp = s.waypoints[0];
		if (s.state === 'fly') {
			if (wp && Math.hypot(wp.x - s.x, wp.y - s.y) < 40 && s.waypoints.length > 1) s.waypoints.shift();
			if (s.roost && s.waypoints.length === 1 && Math.hypot(wp.x - s.x, wp.y - s.y) < 40) {
				s.state = 'land';
				s.stateAge = 0;
			}
			// at dusk, a passing flock heads for the trees instead
			if (!s.roost && !s.from && activity() < 0.6 && s.x > 0 && s.x < WORLD_W) {
				const stands = this.stands();
				s.roost = stands[s.x < 1100 ? 0 : 1];
				const c = s.roost.reduce((a, p) => a + p.x, 0) / s.roost.length;
				s.waypoints = [{ x: c, y: s.roost[0].y - 30 }];
				s.birds.forEach((b, i) => {
					const p = s.roost![i % s.roost!.length];
					b.px = p.x + rand(-7, 7);
					b.py = p.y + rand(2, 10);
				});
			}
			const g = s.waypoints[0];
			steer(s, g.x, g.y, dt, Math.sin(s.age * 0.5) * 0.05);
			const sp = s.from && s.age < 3 ? s.speed * 0.6 : s.speed;
			s.x += Math.cos(s.h) * sp * dt;
			s.y += Math.sin(s.h) * sp * dt;
		} else {
			s.x += Math.cos(s.h) * s.speed * 0.3 * dt;
		}
		s.birds.forEach((b, i) => {
			let tx: number;
			let ty: number;
			let rush = 1;
			if (s.from && s.age < b.delay) {
				[tx, ty] = [b.x, b.y];
			} else if (s.state === 'land' && s.stateAge > i * 0.35) {
				[tx, ty] = [b.px, b.py];
				b.vmax = 22;
				b.k = 1.4;
				// a flurry of wingbeats to brake, just before it drops in
				rush = Math.hypot(b.px - b.x, b.py - b.y) < 25 ? 1.8 : 0;
			} else {
				[tx, ty] = this.skeinSlot(s, i);
			}
			// a startled bird jinks about on its own before it finds its place again
			if (s.scare > 0) {
				b.vx += rand(-1, 1) * 140 * s.scare * dt;
				b.vy += rand(-1, 1) * 140 * s.scare * dt;
			}
			drift(b, dt, 1.4);
			const v = follow(b, tx, ty, dt, 1 - s.scare * 0.75);
			// lifting off is hard work: quick beats, no gliding
			if (s.from && s.age < b.delay + 2.5) rush = 1.5;
			if (s.scare > 0.05) rush = Math.max(rush, 1 + s.scare * 1.1);
			if (rush === 0) b.glide = Math.max(b.glide, 0.1); // gliding in
			flap(b, dt, rush, rush > 1 ? 0 : 0.25);
			if (v > 1 || Math.hypot(b.vx, b.vy) > 4) b.seen = true;
		});
	}

	skeinDone(s: Skein) {
		if (s.state === 'land') return s.birds.every((b) => Math.hypot(b.px - b.x, b.py - b.y) < 1.5);
		return s.x < -200 || s.x > WORLD_W + 200;
	}

	makeHawk(initial = false): Hawk {
		const dir = Math.random() < 0.5 ? 1 : -1;
		const cx = rand(380, 1060);
		const cy = rand(140, 200);
		return {
			x: initial ? cx : dir > 0 ? -60 : WORLD_W + 60,
			y: initial ? cy : cy + rand(-30, 10),
			cx, cy, th: rand(0, TAU), R: rand(38, 55),
			state: initial ? 'circle' : 'in', t: initial ? rand(0, 20) : 0, dir,
			phase: 0, flap: 0, size: 5.4,
			sp: 0, ang: 0, fold: 0, after: 'in', top: 0,
		};
	}

	updateHawk(k: Hawk, dt: number) {
		k.t += dt;
		const w = 0.42 * k.dir;
		if (k.state === 'in') {
			// glide in towards the thermal
			const dx = k.cx + k.R * Math.cos(k.th) - k.x;
			const dy = k.cy + k.R * 0.32 * Math.sin(k.th) - k.y;
			const d = Math.hypot(dx, dy);
			k.x += (dx / d) * 34 * dt;
			k.y += (dy / d) * 34 * dt;
			if (d < 8) {
				k.state = 'circle';
				k.t = 0;
			}
		} else if (k.state === 'circle') {
			// round and round on the rising air, climbing and drifting with it
			k.th += w * dt;
			k.cy -= 1.1 * dt;
			k.cx += 1.5 * dt;
			const nx = k.cx + k.R * Math.cos(k.th);
			const ny = k.cy + k.R * 0.32 * Math.sin(k.th);
			k.x = nx;
			k.y = ny;
			if (k.t > 45 || k.cy < 40 || activity() < 0.6) {
				k.state = 'out';
				k.dir = Math.random() < 0.5 ? 1 : -1;
			}
		} else if (k.state === 'stoop') {
			if (k.t < 1.2 && k.y < k.top + 90 && k.y < 300) {
				// wings tucked, it tips over and drops, faster and faster
				k.fold = Math.min(1, k.fold + dt * 4);
				k.ang += wrap(Math.PI / 2 - k.dir * 0.4 - k.ang) * Math.min(1, dt * 3);
				k.sp = Math.min(200, k.sp + 240 * dt);
			} else {
				// then opens up and swings out of the dive, trading speed for height
				k.fold = Math.max(0, k.fold - dt * 2.5);
				k.ang += clamp(wrap(-Math.PI / 2 + k.dir * 0.6 - k.ang), -2.4 * dt, 2.4 * dt);
				k.sp = Math.max(42, k.sp - 140 * dt);
				if (Math.sin(k.ang) < -0.4 && k.sp < 60) {
					// and labours back up to its thermal
					k.state = k.after;
					k.t = 0;
					k.flap = rand(1.8, 2.6);
				}
			}
			k.x += Math.cos(k.ang) * k.sp * dt;
			k.y += Math.sin(k.ang) * k.sp * dt;
		} else {
			k.x += k.dir * 40 * dt;
			k.y += 4 * dt;
		}
		// now and then a few lazy beats to keep up
		k.flap = Math.max(0, k.flap - dt);
		if (k.flap === 0 && Math.random() < dt * 0.08) k.flap = rand(0.8, 1.4);
		k.phase += dt * TAU * (k.flap > 0 ? 2.2 : 0);
		k.size = lerp(5.6, 4.4, clamp((200 - k.cy) / 160, 0, 1));
	}

	// ---------- near: swallows sweeping past ----------
	makeSwoop(): Swoop {
		const ltr = Math.random() < 0.5;
		const s = ltr ? 1 : -1;
		const x0 = ltr ? -80 : WORLD_W + 80;
		const low = rand(360, 395); // the bottom of the dip, low over the meadow
		const y0 = rand(-120, 120);
		const y2 = rand(-160, 60);
		const n = Math.random() < 0.3 ? 1 : Math.round(rand(2, 3));
		return {
			p0: [x0, y0],
			// the curve's lowest point is a quarter of the way to its control point
			p1: [rand(420, 1020), 2 * low - (y0 + y2) / 2],
			p2: [x0 + s * (WORLD_W + 160), y2],
			dur: rand(6, 8), age: 0,
			birds: Array.from({ length: n }, (_, i) => ({
				lag: i ? i * rand(0.18, 0.4) : 0, off: i ? rand(-24, 24) : 0,
				size: rand(20, 26) * (i ? rand(0.75, 0.9) : 1),
				phase: rand(0, TAU), freq: rand(5, 6.5), glide: 0,
			})),
		};
	}

	// ---------- clicks ----------
	/**
	 * What a click at (x, y), in the ground's units, does to the birds (see Poke
	 * in shared.ts). shift(i) is the parallax of distant range i, as in drawing.
	 */
	hit(x: number, y: number, pad: number, shift: (i: number) => number): Poke {
		// front to back: the hawk, the skeins, then the murmuration far behind
		const k = this.hawk;
		if (k && k.state !== 'stoop' && Math.hypot(k.x - x, k.y - y) < k.size * 1.6 + pad) return () => this.stoop(k);

		for (const s of this.mid) {
			const near = s.birds.some((b, i) => {
				if (!b.seen) return false;
				const bob = Math.sin(b.phase * 0.5 + i) * 1.2;
				return Math.hypot(b.x - x, b.y + bob - y) < b.size + 2 + pad;
			});
			if (near) return () => this.startleSkein(s, x, y);
		}

		// the murmuration is a cloud of specks: anywhere in or around it will do
		const fy = y - shift(0);
		for (const m of this.far) {
			let cx = 0;
			let cy = 0;
			for (const b of m.birds) {
				cx += b.x;
				cy += b.y;
			}
			cx /= m.birds.length;
			cy /= m.birds.length;
			const rx = m.R * 1.25 + pad;
			const ry = m.R * 0.75 + pad;
			const inside = ((x - cx) / rx) ** 2 + ((fy - cy) / ry) ** 2 < 1;
			if (inside || m.birds.some((b) => Math.hypot(b.x - x, b.y - fy) < b.size + 8 + pad)) {
				return () => this.scatter(m, x, fy);
			}
		}
		return null;
	}

	/** as if a falcon had struck at (x, y): the swarm bursts open, then flows back together */
	scatter(m: Murmur, x: number, y: number) {
		m.scare = 1;
		for (const b of m.birds) {
			startle(b, x, y, 150, 40, m.R * 0.9);
			b.glide = 0;
		}
	}

	/** the V breaks up, each bird jinking off on its own; it forms again as the fright wears off */
	startleSkein(s: Skein, x: number, y: number) {
		if (s.state === 'land' || (s.from && s.birds.some((b) => s.age < b.delay))) {
			this.takeOff(s);
			return;
		}
		s.scare = 1;
		for (const b of s.birds) {
			startle(b, x, y, 70, 30, 30);
			b.glide = 0;
		}
	}

	/** a flock landing in (or still sitting in) the trees thinks better of it and leaves */
	takeOff(s: Skein) {
		const cruise = rand(150, 210);
		const dir = s.x < WORLD_W * 0.55 ? (Math.random() < 0.75 ? -1 : 1) : Math.random() < 0.75 ? 1 : -1;
		s.state = 'fly';
		s.stateAge = 0;
		s.roost = null;
		s.from = null;
		s.scare = 0.7;
		s.h = -Math.PI / 2 + dir * 0.5;
		s.turn = 1.1;
		s.waypoints = [
			{ x: s.x + dir * rand(70, 130), y: Math.min(s.y - 50, cruise) },
			{ x: dir > 0 ? WORLD_W + 90 : -90, y: cruise },
		];
		for (const b of s.birds) {
			b.delay = 0;
			b.k = rand(1.6, 2.6);
			b.vmax = rand(48, 60);
			b.vx += rand(-35, 35) + dir * 15;
			b.vy -= rand(45, 80);
			b.glide = 0;
		}
	}

	/** something startled the birds roosting in the tree at (x, y): they burst out and fly off */
	flush(x: number, y: number, front = false) {
		// a flock sitting in, or settling into, this stand goes up
		const here = (p: { x: number; y: number }) => Math.abs(p.x - x) < 45 && Math.abs(p.y - y) < 70;
		let found = false;
		for (const s of front ? [] : this.mid) {
			const roosting =
				(s.state === 'land' && s.birds.some((b) => here({ x: b.px, y: b.py }))) ||
				(s.from && s.birds.some((b) => s.age < b.delay && here(b)));
			if (roosting) {
				this.takeOff(s);
				found = true;
			}
		}
		if (found) return;

		// otherwise whoever was hidden in there: the flock we saw land, or a few we didn't
		const a = activity();
		const i = front ? -1 : this.roosting.findIndex(here);
		let n = i >= 0 ? this.roosting.splice(i, 1)[0].n : Math.round(rand(3, 6));
		// in the dark most sleep through it; one or two flutter up and settle again close by
		const sleepy = a < 0.35;
		if (sleepy) n = Math.random() < 0.35 ? 0 : Math.min(n, Math.random() < 0.6 ? 1 : 2);
		else if (a < 1) n = Math.max(1, Math.round(n * (0.4 + 0.6 * a)));
		if (n > 0) this.mid.push(this.makeFlush(x, y, n, sleepy && !front, front));
	}

	/** n birds bursting up out of the tree at (x, y) */
	makeFlush(x: number, y: number, n: number, sleepy: boolean, front = false): Skein {
		const near = front ? 1.9 : 1; // a foreground tree's birds are that much closer
		const dir = x < WORLD_W * 0.55 ? (Math.random() < 0.7 ? -1 : 1) : Math.random() < 0.7 ? 1 : -1;
		const cruise = rand(150, 215);
		let roost: Skein['roost'] = null;
		let waypoints: { x: number; y: number }[];
		if (sleepy) {
			// just over to the nearest stand on the crest, and down again
			const stands = this.stands();
			const mid = (st: { x: number }[]) => st.reduce((t, p) => t + p.x, 0) / st.length;
			roost = Math.abs(mid(stands[0]) - x) < Math.abs(mid(stands[1]) - x) ? stands[0] : stands[1];
			const c = mid(roost);
			waypoints = [{ x: lerp(x, c, 0.5), y: Math.min(y, roost[0].y) - 45 }, { x: c, y: roost[0].y - 30 }];
		} else {
			waypoints = [
				{ x: x + dir * rand(70, 130), y: Math.min(y - 70, cruise) },
				{ x: dir > 0 ? WORLD_W + 90 : -90, y: cruise },
			];
		}
		const s: Skein = {
			birds: [],
			x, y,
			h: -Math.PI / 2 + dir * 0.3,
			turn: 1.1, speed: (sleepy ? rand(24, 28) : rand(34, 40)) * near,
			age: 0, stateAge: 0, state: 'fly',
			waypoints, roost, from: [{ x, y }], scare: sleepy ? 0.3 : 0.8, front,
		};
		for (let i = 0; i < n; i++) {
			const up = sleepy ? rand(25, 45) : rand(60, 110);
			const b: Bird = {
				x: x + rand(-8, 8), y: y + rand(-4, 10),
				phase: rand(0, TAU), freq: rand(2.6, 3.4), glide: 0, size: rand(4.2, 5.6) * near,
				delay: 0, k: rand(1.6, 2.6), vmax: rand(48, 60) * near,
				a: 0, r: 0, w: 0,
				px: 0, py: 0, seen: true,
				// out of the crown in all directions, but mostly up
				vx: rand(-55, 55) * near, vy: -up * near,
			};
			if (roost) {
				const p = roost[i % roost.length];
				b.px = p.x + rand(-7, 7);
				b.py = p.y + rand(2, 10);
			}
			s.birds.push(b);
		}
		return s;
	}

	/** the hawk folds its wings and stoops on something below, then climbs back */
	stoop(k: Hawk) {
		k.after = k.state === 'out' ? 'out' : 'in';
		k.state = 'stoop';
		k.t = 0;
		k.top = k.y;
		k.sp = 35;
		k.ang = k.dir > 0 ? 0.25 : Math.PI - 0.25;
		k.flap = 0;
	}

	// ---------- the director ----------
	update(dt: number) {
		const a = activity();
		const spawn = (key: keyof Birds['timers'], busy: boolean, wait: [number, number], make: () => void) => {
			if (busy) return;
			this.timers[key] -= dt;
			if (this.timers[key] > 0) return;
			this.timers[key] = rand(...wait);
			if (Math.random() < a) make();
		};
		spawn('far', this.far.length > 0, [10, 30], () => this.far.push(this.makeMurmur()));
		spawn('mid', this.mid.length > 1, [3, 9], () => this.mid.push(this.makeSkein()));
		spawn('hawk', this.hawk !== null, [15, 40], () => (this.hawk = this.makeHawk()));
		spawn('near', this.near.length > 0, [18, 45], () => this.near.push(this.makeSwoop()));

		for (const m of this.far) this.updateMurmur(m, dt);
		this.far = this.far.filter(
			(m) => (m.dir > 0 ? m.x < WORLD_W + m.R * 3 : m.x > -m.R * 3),
		);
		for (const s of this.mid) this.updateSkein(s, dt);
		this.mid = this.mid.filter((s) => {
			if (!this.skeinDone(s)) return true;
			if (s.state === 'land') {
				const n = s.birds.length;
				this.roosting.push({ x: s.birds.reduce((t, b) => t + b.px, 0) / n, y: s.birds.reduce((t, b) => t + b.py, 0) / n, n });
				if (this.roosting.length > 4) this.roosting.shift();
			}
			return false;
		});
		if (this.hawk) {
			this.updateHawk(this.hawk, dt);
			if (this.hawk.state === 'out' && (this.hawk.x < -80 || this.hawk.x > WORLD_W + 80)) this.hawk = null;
		}
		for (const s of this.near) {
			s.age += dt;
			for (const b of s.birds) flap(b, dt, 1, 0.6);
		}
		this.near = this.near.filter((s) => s.age < s.dur + 2);
	}

	// ---------- drawing ----------
	/** behind the mid range, so the murmuration can rise from and sink into it */
	drawFar(ctx: CanvasRenderingContext2D) {
		if (!this.far.length) return;
		// dark specks, softened by the air between
		ctx.strokeStyle = mixColor(look.figure, look.range(0, 0), 0.4);
		ctx.lineWidth = 1.1;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.beginPath();
		for (const m of this.far) {
			for (const b of m.birds) {
				const s = b.size;
				const wy = wingOf(b) * s * 0.6;
				ctx.moveTo(b.x - s, b.y - wy);
				ctx.lineTo(b.x, b.y + 0.3);
				ctx.lineTo(b.x + s, b.y - wy);
			}
		}
		ctx.stroke();
	}

	/** above the far valley, in front of the mountains but behind the crest */
	drawMid(ctx: CanvasRenderingContext2D) {
		this.strokeSkeins(ctx, false);
		const k = this.hawk;
		if (k) {
			// the hawk banks into its circle: wings tilted, held nearly flat
			let tilt = k.state === 'circle' ? Math.cos(k.th) * 0.28 * Math.sign(k.dir) : 0;
			let wing = k.flap > 0 ? Math.sin(k.phase) * 0.8 : 0.18;
			let size = k.size * 1.25;
			if (k.state === 'stoop') {
				// in the stoop: pitched along its path, wings drawn in to a narrow V
				tilt = clamp(Math.atan2(Math.sin(k.ang), Math.abs(Math.cos(k.ang))) * 0.7, -1, 1) * Math.sign(Math.cos(k.ang) || k.dir);
				wing = lerp(wing, 1, k.fold);
				size *= lerp(1, 0.8, k.fold);
			}
			ctx.strokeStyle = mixColor(look.figure, look.birds, 0.35);
			strokeBird(ctx, k.x, k.y, size, wing, k.dir, tilt, true);
		}
	}

	/** in front of everything */
	/** birds flushed from the foreground trees, in front of the meadow */
	drawFront(ctx: CanvasRenderingContext2D) {
		this.strokeSkeins(ctx, true);
	}

	private strokeSkeins(ctx: CanvasRenderingContext2D, front: boolean) {
		ctx.strokeStyle = look.birds;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		for (const s of this.mid) {
			if (!!s.front !== front) continue;
			s.birds.forEach((b, i) => {
				if (!b.seen) return;
				const bob = Math.sin(b.phase * 0.5 + i) * 1.2;
				strokeBird(ctx, b.x, b.y + bob, b.size, wingOf(b), Math.cos(s.h) < 0 ? -1 : 1, 0);
			});
		}
	}

	drawNear(ctx: CanvasRenderingContext2D) {
		if (!this.near.length) return;
		ctx.fillStyle = mixColor(look.figure, look.range(1, 0.1), 0.25);
		for (const s of this.near) {
			for (const b of s.birds) {
				const u = (s.age - b.lag) / s.dur;
				if (u < 0 || u > 1) continue;
				const [x, y, dx, dy] = bezier(s.p0, s.p1, s.p2, u);
				const len = Math.hypot(dx, dy);
				// a follower sits off to one side of the leader's line
				const ox = (-dy / len) * b.off;
				const oy = (dx / len) * b.off;
				// bank with the curve: tilted into the dive, then the climb
				const tilt = clamp(Math.atan2(dy, Math.abs(dx)) * 0.5, -0.5, 0.5) * Math.sign(dx);
				fillBird(ctx, x + ox, y + oy, b.size, wingOf(b), Math.sign(dx), tilt);
			}
		}
	}
}

function bezier(p0: [number, number], p1: [number, number], p2: [number, number], u: number) {
	const v = 1 - u;
	return [
		v * v * p0[0] + 2 * v * u * p1[0] + u * u * p2[0],
		v * v * p0[1] + 2 * v * u * p1[1] + u * u * p2[1],
		2 * v * (p1[0] - p0[0]) + 2 * u * (p2[0] - p1[0]),
		2 * v * (p1[1] - p0[1]) + 2 * u * (p2[1] - p1[1]),
	] as const;
}

/** an "m" stroke; wing goes from up (1) to down (-1), tilt rotates it */
function strokeBird(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, wing: number, dir: number, tilt: number, broad = false) {
	const tipY = -wing * s * 0.8;
	const elbowY = -wing * s * 0.35 - s * 0.15;
	const c = Math.cos(tilt);
	const sn = Math.sin(tilt);
	const p = (lx: number, ly: number) => [x + lx * c - ly * sn, y + lx * sn + ly * c] as const;
	ctx.lineWidth = Math.max(1, s * (broad ? 0.22 : 0.28));
	ctx.beginPath();
	// a broad-winged bird reads by its long, straight leading edge
	const span = broad ? 1.2 : 1;
	ctx.moveTo(...p(-s * span, tipY));
	ctx.quadraticCurveTo(...p(-s * 0.45, elbowY), ...p(dir * 0.4, 0.6));
	ctx.quadraticCurveTo(...p(s * 0.45, elbowY), ...p(s * span, tipY));
	ctx.stroke();
}

/** a close bird, filled: tapered swept wings, a small body and forked tail */
function fillBird(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, wing: number, dir: number, tilt: number) {
	const c = Math.cos(tilt);
	const sn = Math.sin(tilt);
	const p = (lx: number, ly: number) => [x + lx * c - ly * sn, y + lx * sn + ly * c] as const;
	ctx.beginPath();
	for (const k of [-1, 1]) {
		// swept back: the tips trail behind the direction of flight
		const sweep = -dir * s * 0.25;
		const tip = [k * s * 1.15 + sweep, -wing * s * 0.75] as const;
		const elbow = [k * s * 0.5, -wing * s * 0.3 - s * 0.18] as const;
		ctx.moveTo(...p(k * s * 0.08, -s * 0.05));
		ctx.quadraticCurveTo(...p(elbow[0], elbow[1]), ...p(tip[0], tip[1]));
		ctx.quadraticCurveTo(...p(elbow[0] + sweep * 0.4, elbow[1] + s * 0.2), ...p(k * s * 0.1, s * 0.15));
		ctx.closePath();
	}
	// body, head forward
	ctx.moveTo(...p(dir * s * 0.32, 0.05 * s));
	ctx.quadraticCurveTo(...p(0, -s * 0.12), ...p(-dir * s * 0.3, s * 0.06));
	// forked tail
	ctx.lineTo(...p(-dir * s * 0.55, -s * 0.04));
	ctx.lineTo(...p(-dir * s * 0.42, s * 0.08));
	ctx.lineTo(...p(-dir * s * 0.55, s * 0.2));
	ctx.lineTo(...p(-dir * s * 0.28, s * 0.14));
	ctx.quadraticCurveTo(...p(0, s * 0.2), ...p(dir * s * 0.32, 0.05 * s));
	ctx.fill();
}
