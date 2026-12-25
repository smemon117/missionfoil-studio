// MissionFoil Studio core: aircraft geometry, aerofoil predictor, vortex lattice and panel airflow.
// Axes: x aft, y right, z up. Design state is in millimetres; everything computed here is in metres.
(function (root) {
'use strict';
const PI = Math.PI, RAD = PI / 180, C = {};

/* ---------- air ---------- */
C.air = alt => {
  const T = 288.15 - 0.0065 * Math.min(alt, 11000);
  return { rho: 1.225 * Math.pow(T / 288.15, 4.2559), mu: 1.458e-6 * Math.pow(T, 1.5) / (T + 110.4) };
};

/* ---------- aerofoil polars: Gaussian-process predictor from MissionFoil ---------- */
let GP = null; const pcache = new Map();
C.setGP = g => { GP = g; pcache.clear(); };
C.hasGP = () => !!GP;
C.rankSet = () => GP.rank;
// the 128 sections the model learned from, read back from its own training points
let known = null; C.trained = () => { if (known) return known; const m = GP.targets.slope, s = new Set(); for (let i = 0; i < m.alpha.length; i++) { const q = [0, 1, 2].map(k => Math.round(m.X[i * 4 + k] * m.sd[k] + m.mu[k])); s.add('' + q[0] + q[1] + String(q[2]).padStart(2, '0')); } return known = s; };

/* ---------- aerofoil polars: verified XFOIL library from MissionFoil ---------- */
// LIB[code][Re in thousands] = { a, cl, cd, m: [Cl/Cd max, Cl max, stall], legacy }. Points where XFOIL stopped converging repeat
// the last value; they are trimmed here. Curves are then sampled every degree from -5 to 20 like the predictor's, with a plain
// continuation outside the data; from and to give the range that XFOIL really covers.
let LIB = null;
C.setLib = d => { LIB = {}; pcache.clear(); for (const code in d) LIB[code] = Object.keys(d[code]).map(k => { const { a, cl, cd, m, legacy } = d[code][k]; let i = 0, j = a.length - 1; while (i < j - 4 && cl[i] === cl[i + 1]) i++; while (j > i + 4 && cl[j] === cl[j - 1]) j--;
  const X = a.slice(i, j + 1), L = cl.slice(i, j + 1), D = cd.slice(i, j + 1), G = [], H = [], n = X.length - 1, s = Math.max(.05, Math.min(.13, (L[3] - L[0]) / (X[3] - X[0])));
  for (let q = -5; q <= 20; q++) { const lo = X[0] - q, hi = q - X[n]; G.push(lo > 0 ? L[0] - s * lo : hi > 0 ? L[n] - .05 * hi : C.at(X, L, q)); H.push(lo > 0 ? D[0] + .0016 * lo ** 1.5 : hi > 0 ? D[n] + .012 * hi : C.at(X, D, q)); }
  return { re: k * 1000, cl: G, cd: H, ld: m[0], cm: m[1], st: m[2], from: X[0], to: X[n], legacy: !!legacy, open: L[n] === Math.max(...L) }; }).sort((p, q) => p.re - q.re); };
C.hasLib = code => !!LIB && (code === undefined || !!LIB[code]);
C.libSet = () => LIB ? Object.keys(LIB) : [];
function libPolar(code, re) {
  const v = LIB[code]; let i = 0; while (i < v.length - 2 && re > v[i + 1].re) i++; const p = v[i], q = v[Math.min(i + 1, v.length - 1)], t = p === q ? 0 : Math.max(0, Math.min(1, (re - p.re) / (q.re - p.re))), mix = (a, b) => a + (b - a) * t, mk = k => p[k].map((x, j) => mix(x, q[k][j]));
  const used = t === 0 ? [p] : t === 1 ? [q] : [p, q], aoa = p.cl.map((_, j) => j - 5), cl = mk('cl'), cd = mk('cd'), ld = cl.map((x, j) => x / cd[j]), stall = mix(p.st, q.st);
  let n = 0, sx = 0, sy = 0, xx = 0, xy = 0; aoa.forEach((x, j) => { if (x < Math.max(-2, used[0].from) || x > 6) return; n++; sx += x; sy += cl[j]; xx += x * x; xy += x * cl[j]; }); const slope = (n * xy - sx * sy) / (n * xx - sx * sx);
  return { code, re, aoa, cl, cd, clmax: mix(p.cm, q.cm), cdmin: Math.min(...cd), ldmax: mix(p.ld, q.ld), stall, opt: aoa[ld.indexOf(Math.max(...ld))], slope, a0: (sx - sy / slope) / n, lib: used.map(u => u.re), from: Math.max(...used.map(u => u.from)), to: Math.min(...used.map(u => u.to)), legacy: used.some(u => u.legacy), open: used.some(u => u.open) };
}
function gpEval(m, x) {
  const n = m.alpha.length, X = m.X, xs = [0, 1, 2, 3].map(k => (x[k] - m.mu[k]) / m.sd[k]); let sum = 0;
  for (let i = 0; i < n; i++) {
    let d = 0; for (let k = 0; k < 4; k++) { const z = (xs[k] - X[i * 4 + k]) / m.ell[k]; d += z * z; }
    const s = Math.sqrt(5 * d); sum += m.c * (1 + s + s * s / 3) * Math.exp(-s) * m.alpha[i];
  }
  const v = sum * m.ys + m.ym; return m.lg ? Math.exp(v) : v;
}
function spline(xs, ys) {
  const n = xs.length, h = [], a = [], b = [], c = new Array(n).fill(0), d = [], mu = [0], z = [0];
  for (let i = 0; i < n - 1; i++) h.push(xs[i + 1] - xs[i]);
  for (let i = 1; i < n - 1; i++) a[i] = 3 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1]);
  for (let i = 1; i < n - 1; i++) { const l = 2 * (xs[i + 1] - xs[i - 1]) - h[i - 1] * mu[i - 1]; mu[i] = h[i] / l; z[i] = (a[i] - h[i - 1] * z[i - 1]) / l; }
  for (let j = n - 2; j >= 0; j--) { c[j] = (z[j] || 0) - mu[j] * c[j + 1]; b[j] = (ys[j + 1] - ys[j]) / h[j] - h[j] * (c[j + 1] + 2 * c[j]) / 3; d[j] = (c[j + 1] - c[j]) / (3 * h[j]); }
  return x => {
    if (x <= xs[0]) return ys[0] + b[0] * (x - xs[0]);
    if (x >= xs[n - 1]) { const j = n - 2, t = h[j]; return ys[n - 1] + (b[j] + 2 * c[j] * t + 3 * d[j] * t * t) * (x - xs[n - 1]); }
    let j = 0; while (j < n - 2 && x > xs[j + 1]) j++; const t = x - xs[j]; return ys[j] + t * (b[j] + t * (c[j] + t * d[j]));
  };
}
C.RE = [200000, 600000];
// src 'lib' uses the XFOIL library where it has the section, otherwise the predictor
C.polar = (code, Re, src) => {
  const re = Math.round(Math.max(C.RE[0], Math.min(C.RE[1], Re)) / 5000) * 5000, lib = src === 'lib' && C.hasLib(code), key = code + re + lib;
  if (pcache.has(key)) return pcache.get(key);
  if (lib) { const r = libPolar(code, re); pcache.set(key, r); return r; }
  const x = [+code[0], +code[1], +code.slice(2), re / 1e5], p = {};
  for (const k in GP.targets) p[k] = gpEval(GP.targets[k], x);
  const kn = Object.keys(GP.anchors).map(Number).sort((a, b) => a - b);
  const f = spline(kn, kn.map(a => Math.log(Math.max(1e-5, gpEval(GP.anchors[a], x)))));
  const aoa = [], cl = [], cd = [], B = GP.beta;
  for (let a = -5; a <= 20; a++) {
    let c = -Math.log(Math.exp(-B * p.slope * (a - p.alpha0)) + Math.exp(-B * p.clmax)) / B;
    if (a > p.stall_ref) c -= 0.05 * (a - p.stall_ref);
    aoa.push(a); cl.push(c); cd.push(Math.max(p.cdmin, Math.exp(f(a))));
  }
  const r = { code, re, aoa, cl, cd, clmax: p.clmax, cdmin: p.cdmin, ldmax: p.ldmax, stall: p.stall_ref, opt: p.opt_ref, slope: p.slope, a0: p.alpha0 };
  pcache.set(key, r); if (pcache.size > 600) pcache.delete(pcache.keys().next().value); return r;
};
C.at = (xs, ys, x) => { const n = xs.length; if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1]; let i = 0; while (x > xs[i + 1]) i++; return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]); };
// angle for a lift coefficient: XFOIL curves are read back directly, predictor curves use their fitted slope
C.aAtCl = (p, cl) => { if (p.lib) { const n = Math.min(24, Math.ceil(p.stall) + 4); if (cl <= p.cl[0]) return -5; for (let i = 0; i < n; i++) if (cl <= p.cl[i + 1]) return i - 5 + (cl - p.cl[i]) / (p.cl[i + 1] - p.cl[i]); } return Math.max(-5, Math.min(p.stall, p.lib ? p.stall : p.a0 + cl / p.slope)); };
C.cdAtCl = (p, cl) => C.at(p.aoa, p.cd, C.aAtCl(p, cl));
const kind = c => { const M = +c[0], t = +c.slice(2); return !M ? 'Symmetric' : t >= 18 ? 'Thick' : M >= 6 ? 'High camber' : t <= 9 ? 'Thin' : 'Cambered'; };
C.kind = kind;
// w: ranking weights for endurance, stability and low stall speed; t: least thickness, % chord, for a spar that can be built
// motor setup. type holds the older single choice (nose, push, twin, quad, lift); push and vt extend it to pushers on the wing and lift props with any cruise setup
C.drive = s => { const M = s.motor, n = M.type === 'twin' ? 2 : M.type === 'quad' ? 4 : 1; return { n, push: n === 1 ? M.type !== 'nose' : !!M.push, lift: s.booms.on && (M.type === 'lift' || !!M.vt) }; };
// changing the number of props keeps the total disc area (unless lift props share the diameter), and moves wing props clear of the fuselage and booms
C.setDrive = (s, o) => { const a = C.drive(s), d = { ...a, ...o }, M = s.motor; if (d.n !== a.n && !d.lift) M.d = Math.max(80, Math.min(900, Math.round(M.d * Math.sqrt(a.n / d.n) / 5) * 5)); const up = a.n === 1 && !!M.dz; if (d.n !== a.n || d.push !== a.push) M.dx = M.dz = M.y2 = 0; if (!d.lift) M.l1 = M.l2 = 0; M.type = d.n === 4 ? 'quad' : d.n === 2 ? 'twin' : d.push ? 'push' : 'nose'; M.push = d.push; M.vt = d.lift && s.booms.on; if (up && d.n === 1 && d.push !== a.push) C.pylon(s);
  if (d.n > 1) { const gap = M.d / 2 + 10, body = Math.max(...s.body.w) / 2 + gap; M.y = Math.max(M.y, body); if (s.booms.on && Math.abs(M.y - s.booms.y) < gap + s.booms.d / 2) { const out = s.booms.y + gap + s.booms.d / 2; M.y = out; } M.y = Math.round(Math.min(M.y, s.wing.span / 2) / 5) * 5; } };
// a single prop on a pylon over the wing, high enough to clear the fuselage and the wing
C.pylon = s => { const M = s.motor; M.dx = M.dz = 0; const ac = C.build(s), p = ac.props.find(q => !q.up), b = ac.main, w = ac.wing; let top = w.le[2]; for (let i = 0; i <= 20; i++) top = Math.max(top, b.c(i / 20) + b.b(i / 20)); M.dx = Math.round((w.le[0] + w.cr * (C.drive(s).push ? .75 : .1) - p.x) * 1000); M.dz = Math.round((top + p.D / 2 + .02 - p.z) * 1000); };
C.MISSIONS = {
  Surveillance: { w: [.5, .35, .15], t: 10, why: 'long flights with a steady camera' },
  Mapping: { w: [.4, .45, .15], t: 9, why: 'slow, level flight that holds its attitude' },
  Cargo: { w: [.35, .25, .4], t: 12, why: 'heavy loads, so a low stall speed matters most' },
  Racing: { w: [.75, .15, .1], t: 6, why: 'high speed, so low drag matters most' },
  'General use': { w: [.4, .4, .2], t: 9, why: 'an even balance of efficiency and stability' }
};
C.setMission = (s, m) => { s.mission = m; s.rankW = [...C.MISSIONS[m].w]; s.goal.thick = C.MISSIONS[m].t; };
// section pitching moment about the quarter chord, thin aerofoil theory
C.cm0 = code => { const f = C.naca(code), N = 200; let a = 0, b = 0; for (let i = 0; i < N; i++) { const h = PI * (i + .5) / N, d = f.dy((1 - Math.cos(h)) / 2); a += d * Math.cos(h); b += d * Math.cos(2 * h); } return -PI / 4 * (a - b) * 2 / N; };
// share of peak lift lost 2 degrees past the stall, from XFOIL whichever source is chosen: the predictor gives every section the same stall shape. NaN when unknown
C.stallDrop = (code, Re) => { if (!C.hasLib(code)) return NaN; const p = C.polar(code, Re, 'lib'), k = p.cl.reduce((b, v, i) => v > p.cl[b] ? i : b, 0), f = n => p.aoa[k] + n <= p.to ? (p.cl[k] - p.cl[k + n]) / p.cl[k] : NaN, d = f(2); return isFinite(d) ? d : f(1) * 2; };
// every section flown on this aircraft: trimmed endurance, stall speed, moment and angle left before the stall
const rcache = new Map();
const flown = (s, codes) => {
  const k = JSON.stringify([s.config, s.body, s.wing, s.tail, s.canard, s.booms, s.motor, s.flight, s.trim, s.xwing, s.foilSrc, codes.length, codes[codes.length - 1]]); if (rcache.has(k)) return rcache.get(k);
  const V = {}, tl = s.tail.type === 'none', hold = s.trim ? (tl ? 10 : 13) : null, L = codes.map(code => { const q = { ...s, foil: code }, ac = C.build(q), cam = +code[0] ? code.slice(0, 2) : '00', v = V[cam] || (V[cam] = C.vlm(ac, 9, 2)), r = C.analyse(q, ac, { v, hold, lite: true }), p = C.polar(code, r.cr.Re, s.foilSrc);
    const cm = C.cm0(code), drop = C.stallDrop(code, r.cr.Re), gap = r.aS - r.cr.al, u = v => Math.max(0, Math.min(1, v)), lim = r.trim.part === 'elevon' ? 15 : 10;
    return { code, thick: +code.slice(2), min: r.ok ? r.min : 0, km: r.ok ? r.km : 0, LD: r.cr.LD, vs: r.Vs, cm, gap, defl: r.trim.d, held: Math.abs(r.trim.d) <= lim, drop, stab: 100 * (.4 * u(1 - Math.abs(cm) / (tl && !s.canard.on ? .1 : .15)) + .35 * u((gap - 4) / 10) + .25 * (isFinite(drop) ? u(1 - drop / .2) : .5)), ld: p.ldmax, cl: p.clmax, st: p.stall, ok: r.ok }; });
  rcache.set(k, L); if (rcache.size > 12) rcache.delete(rcache.keys().next().value); return L;
};
// ranking. Endurance: 100 for the longest, 0 at half of it. Stability: 40 % small pitching moment, 35 % angle left before the stall at cruise, 25 % gentle stall. Stall speed: 100 for the lowest, 0 at 1.4 times it.
// Sections that meet the endurance, stall speed, thickness and trim limits always come first
C.rank = (s, extra) => {
  const codes = [...(s.foilSrc === 'lib' && LIB ? C.libSet() : GP.rank)]; if (extra && !codes.includes(extra)) codes.push(extra);
  const L = flown(s, codes).map(o => ({ ...o })), g = s.goal, W = s.rankW, pool = L.filter(o => o.ok && o.held && o.thick >= g.thick), of = pool.length ? pool : L, top = Math.max(1, ...of.map(o => o.min)), low = Math.min(...of.map(o => o.vs)), u = v => Math.max(0, Math.min(100, v));
  L.forEach(o => { o.top = top; o.low = low; o.eff = u(200 * o.min / top - 100); o.slow = u(100 * (1.4 - o.vs / low) / .4); o.score = W[0] * o.eff + W[1] * o.stab + W[2] * o.slow; o.why = !o.ok ? 'below stall' : o.thick < g.thick ? 'too thin' : !o.held ? 'cannot trim' : o.min < g.min ? 'endurance short' : o.vs > g.vs ? 'stalls too fast' : ''; o.meets = !o.why; o.tier = o.meets ? 0 : ['endurance short', 'stalls too fast'].includes(o.why) ? 1 : 2; });
  L.forEach(o => { o.front = o.tier < 2 && !L.some(q => q.tier <= o.tier && q !== o && q.min >= o.min && q.stab >= o.stab && (q.min > o.min || q.stab > o.stab)); });
  return L.sort((p, q) => p.tier - q.tier || q.score - p.score);
};

/* ---------- NACA 4-digit shape ---------- */
C.naca = code => { const m = +code[0] / 100, p = +code[1] / 10 || .4, t = +code.slice(2) / 100;
  return { m, p, t,
    yt: x => 5 * t * (.2969 * Math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4),
    yc: x => !m ? 0 : x < p ? m / p / p * (2 * p * x - x * x) : m / (1 - p) ** 2 * (1 - 2 * p + 2 * p * x - x * x),
    dy: x => !m ? 0 : x < p ? 2 * m / p / p * (p - x) : 2 * m / (1 - p) ** 2 * (p - x) }; };
// closed loop: trailing edge, over the top to the nose, back along the bottom
C.foil = (code, n) => { const f = C.naca(code), o = [];
  for (let i = 0; i <= 2 * n; i++) { const th = PI * i / n, x = .5 * (1 + Math.cos(th)), s = i < n ? 1 : -1, a = Math.atan(f.dy(x)), y = f.yt(x) * s; o.push([x - y * Math.sin(a), f.yc(x) + y * Math.cos(a)]); }
  return o; };

/* ---------- 2D airflow round an aerofoil: Hess-Smith source and vortex panels ---------- */
C.flow2d = (code, aDeg) => {
  const pts = C.foil(code, 40).reverse(), N = pts.length - 1, P = []; // reversed: TE, bottom, nose, top (clockwise)
  for (let i = 0; i < N; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], L = Math.hypot(x2 - x1, y2 - y1); P.push({ x1, y1, L, c: (x2 - x1) / L, s: (y2 - y1) / L, x: (x1 + x2) / 2, y: (y1 + y2) / 2 }); }
  const vel = (p, x, y, self) => { // unit source and unit vortex velocities
    const dx = x - p.x1, dy = y - p.y1, X = dx * p.c + dy * p.s, Y = -dx * p.s + dy * p.c, lg = Math.log((X * X + Y * Y + 1e-12) / ((X - p.L) ** 2 + Y * Y + 1e-12)) / (4 * PI);
    const th = self ? .5 : (Math.atan2(Y, X - p.L) - Math.atan2(Y, X)) / (2 * PI);
    return [lg * p.c - th * p.s, lg * p.s + th * p.c, th * p.c + lg * p.s, th * p.s - lg * p.c]; };
  const n = N + 1, A = new Float64Array(n * n), b = new Float64Array(n), a = aDeg * RAD, U = Math.cos(a), W = Math.sin(a), last = N * n;
  for (let i = 0; i < N; i++) { const q = P[i], nx = -q.s, ny = q.c; b[i] = -(U * nx + W * ny);
    for (let j = 0; j < N; j++) { const v = vel(P[j], q.x, q.y, i === j); A[i * n + j] = v[0] * nx + v[1] * ny; A[i * n + N] += v[2] * nx + v[3] * ny;
      if (!i || i === N - 1) { A[last + j] += v[0] * q.c + v[1] * q.s; A[last + N] += v[2] * q.c + v[3] * q.s; } }
    if (!i || i === N - 1) b[N] -= U * q.c + W * q.s; }
  const x = solve(A, [b], n)[0], g = x[N];
  const V = (px, py) => { let u = U, w = W; for (let j = 0; j < N; j++) { const v = vel(P[j], px, py); u += x[j] * v[0] + g * v[2]; w += x[j] * v[1] + g * v[3]; } return [u, w]; };
  const cp = P.map((q, i) => { let u = U, w = W; for (let j = 0; j < N; j++) { const v = vel(P[j], q.x, q.y, i === j); u += x[j] * v[0] + g * v[2]; w += x[j] * v[1] + g * v[3]; } const t = u * q.c + w * q.s; return { x: q.x, y: q.y, cp: 1 - t * t }; });
  let perim = 0; P.forEach(q => perim += q.L);
  const f = C.naca(code), inside = (X, Y) => X > 0 && X < 1 && Math.abs(Y - f.yc(X)) < f.yt(X) * .98, lines = [];
  for (let k = 0; k < 25; k++) { let X = -.75, Y = -.62 + 1.24 * k / 24 - .5 * Math.tan(a); const L = [];
    for (let i = 0; i < 210 && X < 1.95; i++) { const v = V(X, Y), s = Math.hypot(v[0], v[1]); L.push([X, Y, s]); const h = (X > -.15 && X < 1.15 ? .012 : .028) / Math.max(.2, s), m = V(X + v[0] * h / 2, Y + v[1] * h / 2); X += m[0] * h; Y += m[1] * h; if (inside(X, Y)) Y = f.yc(X) + (Y > f.yc(X) ? 1 : -1) * f.yt(X) * 1.03; }
    lines.push(L); }
  return { cp, lines, cl: 2 * g * perim };
};
// dense LU with partial pivoting, several right-hand sides
function solve(A, B, n, tick) {
  for (let k = 0; k < n; k++) { if (tick && !(k & 15)) tick(1 - (1 - k / n) ** 3);
    let p = k, m = Math.abs(A[k * n + k]); for (let i = k + 1; i < n; i++) { const v = Math.abs(A[i * n + k]); if (v > m) { m = v; p = i; } }
    if (p !== k) { for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; } for (const b of B) { const t = b[k]; b[k] = b[p]; b[p] = t; } }
    const d = 1 / (A[k * n + k] || 1e-12), K = k * n;
    for (let i = k + 1; i < n; i++) { const I = i * n, f = A[I + k] * d; if (!f) continue; for (let j = k + 1; j < n; j++) A[I + j] -= f * A[K + j]; for (const b of B) b[i] -= f * b[k]; }
  }
  for (const b of B) for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j]; b[i] = s / (A[i * n + i] || 1e-12); }
  return B;
}

/* ---------- bodies ---------- */
C.BX = [0, .08, .25, .45, .65, .85, 1];
function pchip(X, Y) {
  const n = X.length, h = [], d = [], m = [];
  for (let i = 0; i < n - 1; i++) { h.push(X[i + 1] - X[i]); d.push((Y[i + 1] - Y[i]) / h[i]); }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
  return x => { x = Math.max(X[0], Math.min(X[n - 1], x)); let i = 0; while (i < n - 2 && x > X[i + 1]) i++; const t = (x - X[i]) / h[i], u = 1 - t; return Y[i] * (1 + 2 * t) * u * u + m[i] * h[i] * t * u * u + Y[i + 1] * t * t * (3 - 2 * t) - m[i + 1] * h[i] * t * t * u; };
}
// full widths and heights in mm at the seven stations; squares are interpolated so a zero end is round
function mkBody(o) {
  const W = pchip(C.BX, o.w.map(v => (v / 2000) ** 2)), H = pchip(C.BX, o.h.map(v => (v / 2000) ** 2)), Z = pchip(C.BX, o.z.map(v => v / 1000)), L = o.len / 1000;
  const b = { name: o.name, part: o.part, x0: o.x / 1000, y0: (o.y || 0) / 1000, z0: (o.zc || 0) / 1000, L, n: o.sq || 2, a: u => Math.sqrt(Math.max(1e-10, W(u))), b: u => Math.sqrt(Math.max(1e-10, H(u))), c: u => Z(u) };
  let wet = 0, vol = 0, mx = 0, A = 0, pw = 0; const K = 48;
  for (let i = 0; i <= K; i++) { const u = (1 - Math.cos(PI * i / K)) / 2, a = b.a(u), h = b.b(u), k = Math.min(1, .785 + (b.n - 2) * .055), area = 4 * k * a * h, per = PI * (3 * (a + h) - Math.sqrt((3 * a + h) * (a + 3 * h))) * (1 + (b.n - 2) * .06);
    if (i) { const du = (u - pw) * L; wet += (per + b._p) / 2 * du; vol += (area + b._a) / 2 * du; mx += (area + b._a) / 2 * du * (b.x0 + (u + pw) / 2 * L); } b._p = per; b._a = area; pw = u; A = Math.max(A, area); }
  b.wet = wet; b.vol = vol; b.am = 0; b.bm = 0; for (let i = 0; i <= K; i++) { const u = i / K; b.am = Math.max(b.am, b.a(u)); b.bm = Math.max(b.bm, b.b(u) + Math.abs(b.c(u))); } b.xc = mx / vol; b.fine = L / Math.sqrt(4 * A / PI); return b;
}
C.bodyPoint = (b, u, th) => { const c = Math.cos(th), s = Math.sin(th), e = 2 / b.n; return [b.x0 + u * b.L, b.y0 + b.a(u) * Math.sign(c) * Math.abs(c) ** e, b.z0 + b.c(u) + b.b(u) * Math.sign(s) * Math.abs(s) ** e]; };
const inBody = (b, x, y, z, k) => { const u = (x - b.x0) / b.L; if (u <= 0 || u >= 1) return false; return Math.abs((y - b.y0) / b.a(u)) ** b.n + Math.abs((z - b.z0 - b.c(u)) / b.b(u)) ** b.n < k; };
const pod = (name, part, x, y, z, len, r, tail) => mkBody({ name, part, x, y, zc: z, len, sq: 2, w: [0, 1.5, 2, 2, 1.8, 1.2, tail || 0].map(v => v * r), h: [0, 1.5, 2, 2, 1.8, 1.2, tail || 0].map(v => v * r), z: [0, 0, 0, 0, 0, 0, 0] });

/* ---------- lifting surfaces ---------- */
// s: semi-length along the surface, g: angle from horizontal, dx: leading-edge offset at the tip
const mkSurf = o => { const S = { inc: 0, tw: 0, mirror: false, code: '0010', blend: 0, rb: 0, round: .05, ...o }; S.area = S.s * (S.cr + S.ct) / 2 * (S.mirror ? 2 : 1); const l = S.ct / S.cr; S.mac = 2 / 3 * S.cr * (1 + l + l * l) / (1 + l); S.f = C.naca(S.code); return S; };
function station(S, e, skin) { // e = 0 root to 1 tip
  let c = S.cr + (S.ct - S.cr) * e, x = S.le[0] + S.dx * e, tk = 1; const d = S.s * e;
  if (skin && S.blend > 0) { const u = Math.max(0, Math.min(1, (d - S.rb) / S.blend)), k = (1 - u) ** 2.6; const f = Math.min(S.blend, S.cr * .9) * .8 * k; x -= f; c += f * 1.55; tk = 1 + .35 * k; }
  if (skin && e > 1 - S.round) { const q = (e - 1 + S.round) / S.round, k = Math.sqrt(Math.max(0, 1 - q * q)), n = c * (.55 + .45 * k); x += (c - n) * .6; c = n; tk = Math.max(.12, k); }
  return { x, y: S.le[1] + d * Math.cos(S.g), z: S.le[2] + d * Math.sin(S.g), c, th: (S.inc + S.tw * e) * RAD, tk };
}
function wingPoint(S, st, X, Z, side) { // aerofoil-frame point to space
  const c = st.c, ct = Math.cos(st.th), sn = Math.sin(st.th), x = st.x + .25 * c + (X - .25) * c * ct + Z * c * sn, h = -(X - .25) * c * sn + Z * c * ct;
  return [x, side * (st.y - h * Math.sin(S.g)), st.z + h * Math.cos(S.g)];
}
const inSurf = (S, x, y, z) => { for (const sd of S.mirror ? [1, -1] : [1]) { const Y = y * sd - S.le[1], Z = z - S.le[2], d = Y * Math.cos(S.g) + Z * Math.sin(S.g), h = -Y * Math.sin(S.g) + Z * Math.cos(S.g), e = d / S.s; if (e < 0 || e > 1) continue; const st = station(S, e, true), X = (x - st.x) / st.c; if (X <= 0 || X >= 1) continue; const zz = (h + (X - .25) * st.c * Math.sin(st.th)) / st.c; if (Math.abs(zz - S.f.yc(X)) < S.f.yt(X) * st.tk) return Math.sign(zz - S.f.yc(X)) || 1; } return 0; };

/* ---------- design state to aircraft ---------- */
C.build = s => {
  const m = v => v / 1000, B = [], W = [], R = [], b = s.body, w = s.wing, t = s.tail, code = s.foil;
  const main = mkBody({ name: 'Body', part: 'body', x: 0, zc: 0, len: b.len, sq: b.sq, w: b.w, h: b.h, z: b.z }); B.push(main);
  const cw = m(w.cr), cm = m((w.cr + w.ct) / 2), hs = m(w.span) / 2, dx = Math.tan(w.sweep * RAD) * hs + (cw - m(w.ct)) / 4;
  const uw = (m(w.x) + cw * .4) / main.L, rb = uw > 0 && uw < 1 ? main.a(uw) : 0, zb = uw > 0 && uw < 1 ? main.c(uw) : 0;
  const zw = m(w.z) + zb, base = { part: 'wing', le: [m(w.x), 0, zw], cr: cw, ct: m(w.ct), dx, inc: w.inc, tw: -w.wash, code, mirror: true, blend: m(w.blend), rb };
  if (s.xwing) { const g = 45 * RAD, sl = hs; W.push(mkSurf({ ...base, name: 'Upper wings', s: sl, g, main: 1, rb: rb * .8 }), mkSurf({ ...base, name: 'Lower wings', s: sl, g: -g, main: 1, rb: rb * .8 })); }
  else W.push(mkSurf({ ...base, name: 'Wing', s: hs / Math.cos(w.dih * RAD), g: w.dih * RAD, main: 1 }));
  const wl = W[0], tip = station(wl, 1);
  if (w.let > 0) W.push(mkSurf({ part: 'wing', name: 'Winglets', le: [tip.x, tip.y, tip.z], cr: m(w.ct) * .95, ct: m(w.ct) * .5, dx: m(w.let) * .6, s: m(w.let), g: 82 * RAD, mirror: true, code: '0010', fin: 1 }));
  const atW = y => { const e = Math.min(1, y / (wl.s * Math.cos(wl.g))); return station(wl, e); };
  if (s.booms.on) { const y = s.booms.y, st = atW(m(y)); for (const k of [1, -1]) B.push(pod('Booms', 'booms', s.booms.x, k * y, st.z * 1000, s.booms.len, s.booms.d / 2, 1)); }
  const boomZ = s.booms.on ? atW(m(s.booms.y)).z : 0;
  if (s.tail.type !== 'none') { const tx = m(t.x), ut = Math.min(.97, (tx + m(t.c) * .4) / main.L), zt = s.booms.on ? boomZ : main.c(Math.max(0, ut)), c = m(t.c), ct = c * t.taper, sp = m(t.span) / 2, fh = m(t.fin), fc = c * 1.1, ddx = (c - ct) * .6, T = { part: 'tail', code: '0010', inc: t.inc };
    if (t.type === 'conv') { W.push(mkSurf({ ...T, name: 'Tailplane', le: [tx, 0, zt], cr: c, ct, dx: ddx, s: sp, g: 0, mirror: true })); W.push(mkSurf({ part: 'tail', name: 'Fin', le: [tx - fc * .15, 0, zt], cr: fc, ct: fc * .55, dx: fh * .45, s: fh, g: PI / 2, fin: 1 })); }
    if (t.type === 't') { W.push(mkSurf({ part: 'tail', name: 'Fin', le: [tx - fh * .5, 0, zt], cr: fc * 1.15, ct: fc * .85, dx: fh * .5, s: fh, g: PI / 2, fin: 1 })); W.push(mkSurf({ ...T, name: 'Tailplane', le: [tx, 0, zt + fh], cr: c, ct, dx: ddx, s: sp, g: 0, mirror: true })); }
    if (t.type === 'v') W.push(mkSurf({ ...T, name: 'V-tail', le: [tx, 0, zt], cr: c, ct, dx: ddx, s: Math.hypot(sp, fh), g: Math.atan2(fh, sp), mirror: true }));
    if (t.type === 'h') { const y = s.booms.on ? m(s.booms.y) : sp; W.push(mkSurf({ ...T, name: 'Tailplane', le: [tx, 0, zt], cr: c, ct: c, dx: 0, s: y, g: 0, mirror: true, round: 0.001 })); W.push(mkSurf({ part: 'tail', name: 'Fins', le: [tx - fc * .1, y, zt], cr: fc, ct: fc * .6, dx: fh * .4, s: fh, g: PI / 2, mirror: true, fin: 1 })); }
  }
  if (s.canard.on) W.push(mkSurf({ part: 'canard', name: 'Canard', le: [m(s.canard.x), 0, m(s.canard.z)], cr: m(s.canard.c), ct: m(s.canard.c) * .7, dx: m(s.canard.c) * .2, s: m(s.canard.span) / 2, g: 0, mirror: true, inc: s.canard.inc, code: '2410' }));
  // cruise props: one on the centre line, or two or four on the wing, each pulling or pushing. blow is the wing area in a puller's slipstream, body the part behind it
  const M = s.motor, D = m(M.d), dr = C.drive(s), prop = (x, y, z, o) => R.push({ x, y, z, D, up: false, lift: !!s.sitter, push: dr.push, blow: 0, body: null, ...o }), nac = (x, y, z, len, r) => { const b = pod('Motor pods', 'motor', x, y, z, len, r, .8); B.push(b); return b; };
  // ox and oz move the prop from its standard place, forward or aft and up or down. The pod stretches to follow it and a strut joins it to the airframe
  const zc = u => main.c(u), ox = m(M.dx || 0), oz = s.xwing ? 0 : m(M.dz || 0);
  const strut = (x, y, z0, z1, c) => { if (Math.abs(z1 - z0) > .015) W.push(mkSurf({ part: 'motor', name: 'Motor struts', le: [x, y, z0], cr: c, ct: c * .8, dx: c * .1, s: Math.abs(z1 - z0), g: z1 > z0 ? PI / 2 : -PI / 2, mirror: y > 0, code: '0012', fin: 1 })); };
  const onWing = (st, y, len, r, back) => { const z = st.z + oz, len1 = Math.max(60, st.c * len + (dr.push ? ox : -ox) * 1000), x0 = dr.push ? st.x + .35 * st.c + (st.c * len / 1000 + ox) - len1 / 1000 : st.x - back * st.c + ox, c = Math.min(.3 * st.c, len1 / 1000); if (oz) strut(Math.max(x0, Math.min(x0 + len1 / 1000 - c, st.x + .25 * st.c)), y, st.z, z, c);
    for (const k of [1, -1]) { const b = nac(x0 * 1000, k * y * 1000, z * 1000, len1, r); prop(dr.push ? x0 + b.L + .008 : x0 - .008, k * y, z, { body: b, blow: 2 * Math.sqrt(Math.max(0, D * D / 4 - oz * oz)) * st.c, off: oz }); } };
  if (dr.n === 1 && !ox && !oz) dr.push ? prop(main.L + .012, 0, zc(1)) : prop(-.012, 0, zc(0), { body: main, blow: Math.max(0, D - 2 * main.am) * cw });
  else if (dr.n === 1) { // moved off the nose or tail: its own pod, on a strut unless the fuselage already carries it
    const x = (dr.push ? main.L + .012 : -.012) + ox, z = zc(dr.push ? 1 : 0) + oz, mid = x + (dr.push ? -.06 : .06), xa = Math.max(.08, Math.min(.92, mid / main.L)) * main.L, u = xa / main.L, f = dr.push ? Math.min(x - .118, xa - .03) : x + .008, e = dr.push ? x - .008 : Math.max(x + .118, xa + .03), h = z - zc(u), b = nac(f * 1000, 0, z * 1000, (e - f) * 1000, 17); if (Math.abs(h) > main.b(u)) strut(xa - .03, 0, zc(u) + Math.sign(h) * main.b(u) * .7, z, .06);
    const on = Math.abs(h) < D / 2 + main.b(u), reach = x < wl.le[0] + cw / 2 ? 2 * Math.sqrt(Math.max(0, D * D / 4 - (z - wl.le[2]) ** 2)) : 0; prop(x, 0, z, { body: on && x < main.L / 2 ? main : b, blow: Math.max(0, reach - (on ? 2 * main.am : 0)) * cw, off: oz }); }
  else if (s.xwing && dr.n === 4) W.filter(q => q.main).forEach(q => { const st = station(q, 1); onWing(st, st.y, 1500, 20, .25); });
  else { const y = Math.max(m(M.y), D * .3); onWing(atW(y), y, 900, 17, .3); if (dr.n === 4) { const y2 = Math.min(hs * .97, M.y2 ? m(M.y2) : y + 1.1 * D); onWing(atW(y2), y2, 900, 17, .3); } }
  if (dr.lift) for (const k of [1, -1]) { const x1 = m(s.booms.x + (M.l1 || 0)) + .03, x2 = m(s.booms.x + s.booms.len + (M.l2 || 0)) - .03 - (s.tail.type === 'h' ? m(t.c) * 1.6 : 0), z = boomZ + m(s.booms.d) / 2 + .02; for (const x of [x1, x2]) prop(x, k * m(s.booms.y), z, { up: true, lift: true, push: false }); }
  let S = 0, mac = 0; W.filter(q => q.main).forEach(q => { const a = q.area * Math.cos(q.g); S += a; mac += a * q.mac; }); mac /= S;
  const span = 2 * hs * (s.xwing ? Math.cos(45 * RAD) : 1);
  return { bodies: B, surfs: W, props: R, S, mac, span, AR: span * span / S, main, wing: wl };
};

/* ---------- skin: rows of points per part ---------- */
C.skin = (ac, nb, na, ns, nc) => {
  const out = [];
  for (const b of ac.bodies) { const big = b === ac.main, K = big ? nb : Math.max(6, nb * .5 | 0), Q = big ? na : Math.max(6, na * .5 | 0), rows = []; for (let i = 0; i <= K; i++) { const u = (1 - Math.cos(PI * i / K)) / 2, r = []; for (let j = 0; j <= Q; j++) r.push(C.bodyPoint(b, u, 2 * PI * j / Q)); rows.push(r); } out.push({ part: b.part, rows, body: b }); }
  for (const S of ac.surfs) { const L = [], n = S.main ? ns : Math.max(3, ns * .5 | 0), k = S.main ? nc : Math.max(5, nc * .75 | 0), F = C.foil(S.code, k); for (let i = 0; i < n; i++) L.push((1 - S.round) * i / n); if (S.main && S.blend > 0) { const r = S.rb / S.s, bl = S.blend / S.s, q = ns > 14 ? 9 : 4; for (let i = 0; i <= q; i++) L.push(Math.min(.9, r + bl * i / q)); } for (const q of ns > 14 ? [0, .35, .6, .8, .93, 1] : [0, .7, 1]) L.push(1 - S.round * (1 - q));
    L.sort((a, b) => a - b); const E = L.filter((v, i) => !i || v - L[i - 1] > (ns > 14 ? .001 : .012));
    for (const sd of S.mirror ? [1, -1] : [1]) { const rows = E.map(e => { const st = station(S, e, true); return F.map(p => wingPoint(S, st, p[0], S.f.yc(p[0]) + (p[1] - S.f.yc(p[0])) * st.tk, sd)); }); if (sd < 0) rows.forEach(r => r.reverse()); out.push({ part: S.part, rows, surf: S }); } }
  return out;
};

/* ---------- side view for the 2D tunnel ---------- */
// closed outlines [x, z] in metres on the centre plane: fuselage, wing root, tailplane, front wing. Fins, winglets, props and booms stand
// upright or off centre, so they are left out. thin is the least section thickness in metres, for coarse grids
C.sideView = (s, thin = 0, noBody) => {
  const ac = C.build(s), out = [], b = ac.main; if (!noBody) { const up = [], lo = []; for (let i = 0; i <= 44; i++) { const u = (1 - Math.cos(PI * i / 44)) / 2, x = b.x0 + u * b.L, z = b.z0 + b.c(u), h = Math.max(thin / 2 * Math.sin(PI * i / 44), b.b(u)); up.push([x, z + h]); lo.push([x, z - h]); } out.push(up.concat(lo.reverse())); }
  for (const S of ac.surfs) { if (S.fin) continue; const st = station(S, 0), t = Math.max(1, thin / st.c / (+S.code.slice(2) / 100)); if (out.some(o => o.S && o.S.part === S.part)) continue; const o = C.foil(S.code, 26).map(p => { const yc = S.f.yc(p[0]), q = wingPoint(S, st, p[0], yc + (p[1] - yc) * t, 1); return [q[0], q[2]]; }); o.S = S; out.push(o); }
  return out;
};

/* ---------- vortex lattice ---------- */
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// strips are cosine spaced with control points at the middle angle, which is exact for an elliptic loading
// curved puts the vortices on the camber line for drawing; otherwise they sit on the flat chord plane, so legs meet exactly at a winglet or wing joint
function lattice(ac, ns, nc, curved) {
  const P = [], strips = [];
  ac.surfs.forEach((S, si) => { const n = S.main ? ns : Math.max(3, ns * .5 | 0), k = S.main ? nc : Math.max(1, nc >> 1), len = S.s;
    for (const sd of S.mirror ? [1, -1] : [1]) for (let i = 0; i < n; i++) { const g = S.fin ? q => (1 - Math.cos(PI * q)) / 2 : q => Math.sin(PI / 2 * q), e0 = g(i / n), e1 = g((i + 1) / n), em = g((i + .5) / n), A = station(S, e0), B = station(S, e1), M = station(S, em), st = { S, si, c: M.c, ds: (e1 - e0) * len, idx: [], main: S.main, sd, e: em, f: (em - e0) / (e1 - e0), y: M.y * sd, z: M.z };
      for (let j = 0; j < k; j++) { const q = (j + .25) / k, v = (j + .75) / k, z0 = curved ? S.f.yc(q) : 0, lay = curved ? s => s : s => ({ ...s, th: 0 }); let a = wingPoint(S, lay(A), q, z0, sd), b = wingPoint(S, lay(B), q, z0, sd); if (sd < 0) [a, b] = [b, a];
        const sl = Math.atan(S.f.dy(v)) - M.th, nn = [-Math.sin(sl), -sd * Math.sin(S.g) * Math.cos(sl), Math.cos(S.g) * Math.cos(sl)]; // tilt by camber slope less incidence
        st.idx.push(P.length); P.push({ a, b, cp: wingPoint(S, lay(M), v, curved ? S.f.yc(v) : 0, sd), n: nn, l: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], st, core: M.c / k * .12 }); }
      strips.push(st); } });
  return { P, strips };
}
// velocity of a unit horseshoe with legs running aft; bound part optional
function shoe(p, x, y, z, o, bound, core) {
  const a = p.a, b = p.b, k = 1 / (4 * PI), c2 = core * core;
  const ax = x - a[0], ay = y - a[1], az = z - a[2], bx = x - b[0], by = y - b[1], bz = z - b[2], ra = Math.sqrt(ax * ax + ay * ay + az * az), rb = Math.sqrt(bx * bx + by * by + bz * bz);
  let u = 0, v = 0, w = 0;
  if (bound) { const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, cc = cx * cx + cy * cy + cz * cz, l = p.l, L2 = l[0] * l[0] + l[1] * l[1] + l[2] * l[2], f = ((l[0] * ax + l[1] * ay + l[2] * az) / (ra || 1e-9) - (l[0] * bx + l[1] * by + l[2] * bz) / (rb || 1e-9)) / (cc + c2 * L2 + 1e-14); u = f * cx; v = f * cy; w = f * cz; }
  const fa = (1 + ax / (ra || 1e-9)) / (ay * ay + az * az + c2 + 1e-14), fb = (1 + bx / (rb || 1e-9)) / (by * by + bz * bz + c2 + 1e-14);
  v += fa * az - fb * bz; w += -fa * ay + fb * by; // inbound leg at a, outbound leg at b
  o[0] = u * k; o[1] = v * k; o[2] = w * k;
}
// a real wake is a sheet, so legs from another part's wake are softened over a strip width: a tail level with the wing would otherwise see spikes
const soft = t => Math.max(t.ds * .5, t.S.s * .05);
C.vlm = (ac, ns, nc, curved) => {
  const { P, strips } = lattice(ac, ns, nc, curved), n = P.length, A = new Float64Array(n * n), o = [0, 0, 0];
  for (let i = 0; i < n; i++) { const q = P[i]; for (let j = 0; j < n; j++) { shoe(P[j], q.cp[0], q.cp[1], q.cp[2], o, true, P[j].st.S.part === q.st.S.part ? 1e-5 : soft(P[j].st)); A[i * n + j] = o[0] * q.n[0] + o[1] * q.n[1] + o[2] * q.n[2]; } }
  const R = [0, 1, 2].map(k => Float64Array.from(P, p => -p.n[k]));
  // fourth column: one degree of pitch control. The tail or front wing turns as a whole; without either, elevons on the rear outer wing
  const ctl = ac.surfs.some(q => q.part === 'tail' && !q.fin) ? 'tail' : ac.surfs.some(q => q.part === 'canard') ? 'canard' : 'elevon', turns = p => ctl === 'elevon' ? p.st.main && !p.st.S.fin && p.st.e > .4 && P[p.st.idx[p.st.idx.length - 1]] === p : p.st.S.part === ctl && !p.st.S.fin;
  R.push(Float64Array.from(P, p => turns(p) ? -Math.cos(p.st.S.g) * RAD : 0)); solve(A, R, n);
  const N = strips.length, T = new Float64Array(N * N); // far-wake normal wash
  strips.forEach((s, i) => { const sg = Math.sin(s.S.g) * s.sd, cg = Math.cos(s.S.g); strips.forEach((t, j) => { const p = P[t.idx[0]], q = P[s.idx[0]], h = s.sd < 0 ? 1 - s.f : s.f, ym = q.a[1] + (q.b[1] - q.a[1]) * h, zm = q.a[2] + (q.b[2] - q.a[2]) * h, c2 = s.S.part === t.S.part ? 1e-12 : soft(t) ** 2, f = (y, z) => { const dy = ym - y, dz = zm - z, r = dy * dy + dz * dz + c2; return [dz / r, -dy / r]; }, a = f(p.a[1], p.a[2]), b = f(p.b[1], p.b[2]); T[i * N + j] = ((a[0] - b[0]) * -sg + (a[1] - b[1]) * cg) / (2 * PI); }); });
  // forces per unit dynamic pressure at angle a, sideslip b and control deflection d (deg)
  const at = (aD, bD = 0, dD = 0) => { const a = aD * RAD, b = bD * RAD, U = [Math.cos(a) * Math.cos(b), -Math.sin(b), Math.sin(a) * Math.cos(b)], G = new Float64Array(n); for (let i = 0; i < n; i++) G[i] = R[0][i] * U[0] + R[1][i] * U[1] + R[2][i] * U[2] + R[3][i] * dD;
    let F = [0, 0, 0], My = 0; const cl = [], gs = [];
    strips.forEach(s => { let g = 0; for (const i of s.idx) { const f = cross(U, P[i].l), m = 2 * G[i]; F[0] += f[0] * m; F[1] += f[1] * m; F[2] += f[2] * m; My += -P[i].m[0] * f[2] * m + P[i].m[2] * f[0] * m; g += G[i]; } gs.push(g); cl.push(2 * g / s.c); });
    let Di = 0; strips.forEach((s, i) => { let w = 0; for (let j = 0; j < N; j++) w += T[i * N + j] * gs[j]; Di -= gs[i] * w * s.ds; });
    return { G, F, L: F[2] * Math.cos(a) - F[0] * Math.sin(a), Y: F[1], My, Di: Math.max(0, Di), cl, U }; };
  return { P, strips, at, n, ctl };
};

/* ---------- whole-aircraft numbers ---------- */
C.CHEM = { lipo: ['LiPo', 3.7, 165, 25, 80], lihv: ['LiPo high voltage', 3.85, 175, 20, 80], li18: ['Li-ion 18650', 3.6, 200, 5, 90], li21: ['Li-ion 21700', 3.6, 230, 3, 90], semi: ['Semi-solid Li-ion', 3.7, 320, 3, 90], lfp: ['LiFePO4', 3.2, 105, 10, 90] };
const cf = C.cf = Re => .455 / Math.pow(Math.log10(Math.max(1e5, Re)), 2.58);
// o.v reuses a lattice, o.hold places the battery for that static margin, o.lite skips the speed sweep (all for ranking)
const WAKE = .03; // assumed; textbooks give 2 to 5 %
C.analyse = (s, ac = C.build(s), o = {}) => {
  const f = s.flight, ch = C.CHEM[f.chem], air = C.air(f.alt), volt = f.cells * ch[1], wh = volt * f.mah / 1000, mb = wh / ch[2], mass = f.struct + f.pay + mb, W = mass * 9.80665;
  let sm = 0, sx = 0; const add = (m, x) => { sm += m; sx += m * x; };
  ac.bodies.forEach(b => add(b.wet * 1.3, b.xc)); ac.surfs.forEach(q => { const st = station(q, .45); add(q.area * 2, st.x + st.c * .42); });
  // motors: 6 % of the airframe for each one that lifts the aircraft, and 6 % shared between cruise-only motors, whose total power does not depend on their number
  const pm = .06 * sm, nc = ac.props.filter(p => !p.lift).length; ac.props.forEach(p => add(p.lift ? pm : pm / nc, p.x)); const xs = sx / sm, xp = f.xp / 1000; let xb = f.xb / 1000, xcg = (f.struct * xs + f.pay * xp + mb * xb) / mass;
  const v = o.v || C.vlm(ac, 9, 2), A0 = v.at(0), A4 = v.at(4), S = ac.S, CL0 = A0.L / S, CLa = (A4.L - A0.L) / S / 4, dM = (A4.My - A0.My), dL = (A4.L - A0.L);
  let munk = 0; ac.bodies.forEach(b => munk += 2 * b.vol * (b.fine > 4 ? .85 : .6) * 4 * RAD); const xnp = -(dM + munk) / dL; if (o.hold != null) { xb = Math.max(s.body.len * .05, Math.min(s.body.len * .92, ((xnp - o.hold / 100 * ac.mac) * mass - f.struct * xs - f.pay * xp) / mb * 1000)) / 1000; xcg = (f.struct * xs + f.pay * xp + mb * xb) / mass; } const SM = (xnp - xcg) / ac.mac * 100;
  // stall: first main-wing strip to reach the section limit
  const clA = (r, i) => r.cl[i]; const stallAt = Re => { const cm = C.polar(s.foil, Re, s.foilSrc).clmax; let best = 40; v.strips.forEach((t, i) => { if (!t.main || t.e > .96) return; const a = clA(A0, i), k = (clA(A4, i) - a) / 4; if (k > 0) best = Math.min(best, (cm - a) / k); }); return best; };
  let Vs = 10, aS = 12, CLm = 1; for (let i = 0; i < 6; i++) { aS = stallAt(air.rho * Vs * ac.mac / air.mu); CLm = Math.max(.2, CL0 + CLa * aS); Vs = Math.sqrt(2 * W / (air.rho * S * CLm)); }
  // trimmed flight: angle and control deflection that give the lift with no moment about the centre of gravity. Induced drag is then quadratic in CL
  const Ac = v.at(0, 0, 4), mom = (q, a) => (q.My + munk * a / 4 + xcg * q.F[2]) / S / ac.mac, m0 = mom(A0, 0), ma = (mom(A4, 4) - m0) / 4, md = (mom(Ac, 0) - m0) / 4, ld = (Ac.L - A0.L) / S / 4, det = CLa * md - ld * ma, bal = CL => { const x = CL - CL0; return [(x * md + ld * m0) / det, (-CLa * m0 - ma * x) / det]; };
  const Q = [.2, .7, 1.2].map(CL => { const [a, d] = bal(CL); return v.at(a, 0, d).Di / S / .92; }), q2 = (Q[2] - 2 * Q[1] + Q[0]) / .5, q1 = (Q[2] - Q[0]) - 1.4 * q2, dT = CL => Math.max(0, Q[1] + q1 * (CL - .7) + q2 * (CL * CL - .49));
  const di = a => v.at(a).Di / S / .92, vtol = ac.props.some(p => p.lift);
  const aero = (V, ang) => { const q = .5 * air.rho * V * V, past = ang === undefined ? 0 : Math.max(0, ang - aS), CL = ang === undefined ? W / q / S : past ? CLm - .04 * past : CL0 + CLa * ang, al = ang === undefined ? (CL - CL0) / CLa : ang, Re = air.rho * V * ac.mac / air.mu; let prof = 0; ac.surfs.forEach(t => { const r = air.rho * V * t.mac / air.mu, p = C.polar(t.code, r, s.foilSrc), lo = r < C.RE[0] ? Math.pow(C.RE[0] / Math.max(4e4, r), .35) : 1; prof += t.area / S * lo * C.cdAtCl(p, t.main ? Math.min(CL, p.clmax) : 0); });
    let par = 0; const fr = new Map(); ac.bodies.forEach(b => { const F = Math.max(2.5, b.fine), d = b.wet * cf(air.rho * V * b.L / air.mu) * (1 + 60 / F ** 3 + F / 400); par += d; fr.set(b, 1.1 * d / S); }); par = 1.1 * (par + (.0012 + (ac.props.some(p => p.up) ? .003 : 0)) * Math.pow(mass / 2.5, 2 / 3)) / S;
    // a puller's slipstream runs faster by thrust over disc area (momentum theory), so what it washes has more friction. A pusher works in the wake of the airframe and loses WAKE of its efficiency instead
    const pr = ac.props.filter(p => !p.up);
    const CDi = ang === undefined ? dT(Math.min(CL, CLm)) : di(Math.max(-12, Math.min(aS, al))), C0 = prof + par + CDi + .012 * past, area = prof / ac.surfs.reduce((a, t) => a + t.area / S, 0);
    let slip = 0; pr.forEach(p => { if (!p.push) slip += C0 * S / pr.length / (PI * p.D * p.D / 4) * ((fr.get(p.body) || 0) + area * p.blow / S); });
    const CD = C0 + slip, eta = f.eta / 100 * (1 - (pr.length ? WAKE * pr.filter(p => p.push).length / pr.length : 0)), Dg = q * S * CD; return { V, q, CL, al, Re, prof, par, ind: CDi, slip, CD, D: Dg, LD: CL / CD, eta, P: Dg * V / eta + f.over }; };
  const cr = aero(f.v), sw = []; const Vt = Math.max(f.v * 1.35, Vs * 2.4); if (o.lite) sw.push(cr); else for (let i = 0; i <= 26; i++) sw.push(aero(Vs * 1.05 + (Vt - Vs * 1.05) * i / 26));
  const usable = wh * f.soc / 100; let hover = null, Ec = usable; if (vtol) { let Ad = 0; ac.props.filter(p => p.lift).forEach(p => Ad += PI * p.D * p.D / 4); const Ph = Math.pow(W, 1.5) / Math.sqrt(2 * air.rho * Ad) / .6; hover = { P: Ph + f.over, min: usable * f.hover / 100 / (Ph + f.over) * 60 }; Ec *= 1 - f.hover / 100; }
  const min = P => Ec / P * 60, best = f => { let i = 0; sw.forEach((q, k) => { if (f(q) < f(sw[i])) i = k; }); if (!i || i === sw.length - 1) return sw[i]; const [a, b, c] = [f(sw[i - 1]), f(sw[i]), f(sw[i + 1])], q = aero(sw[i].V + (sw[1].V - sw[0].V) * (a - c) / (2 * (a - 2 * b + c))); return f(q) < b ? q : sw[i]; }, bE = best(q => q.P), bR = best(q => q.P / q.V);
  const cC = Math.min(cr.CL, CLm), pr = ac.props.filter(p => !p.up), cT = -cr.CD * pr.reduce((a, p) => a + (p.off || 0), 0) / (pr.length || 1) / ac.mac, // a prop moved up pushes the nose down; the offset is from its standard height
    trim = { cm: m0 + ma * (cC - CL0) / CLa + cT, d: bal(cC)[1] - CLa * cT / det, part: v.ctl, cT };
  return { src: s.foilSrc, aero, v, munk, trim, ac, air, volt, wh, mb, mass, W, xcg, xnp, SM, xs, Vs, aS, CLm, CL0, CLa, cr, sw, hover, vtol, min: min(cr.P), km: f.v * min(cr.P) * .06, bE: { V: bE.V, min: min(bE.P) }, bR: { V: bR.V, km: bR.V * min(bR.P) * .06 }, amp: cr.P / volt, crate: cr.P / volt / (f.mah / 1000), hc: hover ? hover.P / volt / (f.mah / 1000) : 0, cmax: ch[3], ok: f.v > Vs, wl: mass / S };
};
// design checks: [g pass | w caution | x fail, title, detail]
C.checks = (s, r) => { const f = s.flight, fmt = (v, d = 0) => isFinite(v) ? v.toFixed(d).replace(/^-0(\.0+)?$/, '0$1') : '–', K = [], add = (c, a, b) => K.push([c, a, b]), sm = r.SM, v = r.cr.al, c = Math.max(r.crate, r.hc);
  if (!r.ok) add('x', 'Level flight', `Not possible: cruise is ${f.v} m/s and stall is ${fmt(r.Vs, 1)} m/s.`); else add(f.v < r.Vs * 1.25 ? 'w' : 'g', 'Stall margin', `Cruise is ${fmt((f.v / r.Vs - 1) * 100)}% above stall. Keep 25% or more.`);
  add(sm < 0 ? 'x' : sm < 5 || sm > 25 ? 'w' : 'g', 'Pitch stability', `Static margin ${fmt(sm, 1)}%. ${sm < 0 ? 'Unstable: move the battery forward.' : sm < 5 ? 'Low: aim for 5 to 20%.' : sm > 25 ? 'Nose-heavy: move the battery back.' : 'Target is 5 to 20%.'}`);
  add(c > r.cmax ? 'x' : c > r.cmax * .7 ? 'w' : 'g', 'Battery current', `Peak ${fmt(c, 1)}C against a limit near ${r.cmax}C.`); if (r.ok) add(v < -2.5 || v > 6 ? 'w' : 'g', 'Cruise attitude', `Body sits at ${fmt(v, 1)}°.${v < -2.5 ? ' Lower the wing incidence or use less camber.' : v > 6 ? ' Raise the wing incidence or fly faster.' : ''}`);
  if (r.ok) { const { d, part } = r.trim, n = { tail: 'tail', canard: 'front wing', elevon: 'elevons' }[part], a = Math.abs(d), hi = part === 'elevon' ? 8 : 3, max = part === 'elevon' ? 15 : 10; add(a > max ? 'x' : a > hi ? 'w' : 'g', 'Cruise trim', `${part === 'elevon' ? `Elevons ${fmt(a, 1)}° ${d < 0 ? 'up' : 'down'}` : `The ${n} needs ${fmt(a, 1)}° ${d < 0 ? 'less' : 'more'} incidence or elevator`} at cruise.${a > max ? ' That is more than the control can hold: use less camber or move the battery.' : a > hi ? (part === 'elevon' ? ' More washout or less camber would reduce it.' : ' Reset the incidence to free the elevator.') : ''}`); }
  { const P = r.ac.props.filter(p => !p.up), M = r.ac.main, by = s.booms.y / 1000, b0 = s.booms.x / 1000, b1 = b0 + s.booms.len / 1000, hit = [];
    P.forEach((p, i) => { const u = (p.x - M.x0) / M.L, y = Math.abs(p.y); if (u > 0 && u < 1 && Math.hypot(p.y, p.z - M.z0 - M.c(u)) < p.D / 2 + (y > .001 ? M.a(u) : M.b(u))) hit.push('the fuselage');
      for (const q of r.ac.surfs) if (q.part !== 'motor') for (const k of q.mirror ? [1, -1] : [1]) for (let j = 0; j <= 24; j++) { const t = station(q, j / 24); if (p.x > t.x && p.x < t.x + t.c && Math.hypot(k * t.y - p.y, t.z - p.z) < p.D / 2) { hit.push({ wing: 'the wing', tail: 'the tail', canard: 'the front wing' }[q.part]); break; } }
       if (s.booms.on && p.x > b0 && p.x < b1 && Math.abs(y - by) < p.D / 2 + s.booms.d / 2000 && (y < by - .02 || y > by + .02 || p.push)) hit.push('a boom'); P.forEach((q, j) => { if (j > i && Math.abs(p.x - q.x) < p.D * .3 && Math.hypot(p.y - q.y, p.z - q.z) < p.D) hit.push('another propeller'); }); });
    add(hit.length ? 'x' : 'g', 'Propeller clearance', hit.length ? `A propeller hits ${[...new Set(hit)].join(' and ')}. Use a smaller diameter or move the propeller.` : 'Propellers clear the airframe and each other.'); }
  const R = r.cr.Re; add(R < 2e5 || R > 6e5 ? 'w' : 'g', 'Aerofoil data range', `Reynolds ${fmt(R / 1000)}k; the predictor covers 200k to 600k.${R < 2e5 ? ' Real lift will be lower and drag higher.' : ''}`); if (r.hover) add(r.hover.min < 1.5 ? 'w' : 'g', 'Hover reserve', `${fmt(r.hover.P)} W, ${fmt(r.hover.min, 1)} min from ${f.hover}% of the battery.`); return K; };
// battery position (mm) that gives a target static margin
C.balance = (s, target) => { const r = C.analyse(s), want = r.xnp - target / 100 * r.ac.mac; const x = (want * r.mass - s.flight.struct * r.xs - s.flight.pay * s.flight.xp / 1000) / r.mb * 1000; return x; };

/* ---------- 3D airflow: lattice plus source panels on the skin ---------- */
function panels(ac, det) {
  const Q = []; const sk = C.skin(ac, det.nb, det.na, det.ns, det.nc);
  sk.forEach((pt, k) => pt.rows.forEach((r, i) => { if (!i) return; const p = pt.rows[i - 1]; for (let j = 1; j < r.length; j++) { const c = [p[j - 1], p[j], r[j], r[j - 1]], d1 = [c[2][0] - c[0][0], c[2][1] - c[0][1], c[2][2] - c[0][2]], d2 = [c[3][0] - c[1][0], c[3][1] - c[1][1], c[3][2] - c[1][2]]; let n = cross(d1, d2); const l = Math.hypot(...n), area = l / 2; if (area < 1e-9) continue; n = n.map(v => v / l);
    const o = [0, 1, 2].map(q => (c[0][q] + c[1][q] + c[2][q] + c[3][q]) / 4); let hid = false; for (const b of ac.bodies) if (pt.body !== b && inBody(b, o[0], o[1], o[2], 1)) hid = true; if (!hid) for (const S of ac.surfs) if (pt.surf !== S && inSurf(S, o[0], o[1], o[2])) hid = true;
    if (pt.surf && pt.surf.mirror && Math.abs(o[1]) < 1e-4) hid = true;
    const l1 = Math.hypot(...d1), X = d1.map(v => v / l1), Y = cross(n, X), loc = c.map(v => { const e = [v[0] - o[0], v[1] - o[1], v[2] - o[2]]; return [dot(e, X), dot(e, Y)]; });
    Q.push({ k, i, j, o, n, X, Y, loc, area, r: Math.max(l1, Math.hypot(...d2)) / 2, hid }); } }));
  // outward normals: test one panel per part
  sk.forEach((pt, k) => { const q = Q.filter(p => p.k === k); let s = 0; const g = [0, 0, 0]; let A = 0; q.forEach(p => { A += p.area; for (let d = 0; d < 3; d++) g[d] += p.o[d] * p.area; }); g.forEach((v, d) => g[d] = v / A); q.forEach(p => s += ((p.o[0] - g[0]) * p.n[0] + (p.o[1] - g[1]) * p.n[1] + (p.o[2] - g[2]) * p.n[2]) * p.area); if (s < 0) q.forEach(p => { p.n = p.n.map(v => -v); p.Y = p.Y.map(v => -v); p.loc.forEach(c => c[1] = -c[1]); p.loc.reverse(); }); });
  return { sk, Q };
}
function srcVel(p, x, y, z, o) { // unit-strength source quad
  const dx = x - p.o[0], dy = y - p.o[1], dz = z - p.o[2], r2 = dx * dx + dy * dy + dz * dz;
  if (r2 > 9 * p.r * p.r) { const f = p.area / (4 * PI * r2 * Math.sqrt(r2)); o[0] = dx * f; o[1] = dy * f; o[2] = dz * f; return; }
  const a = dx * p.X[0] + dy * p.X[1] + dz * p.X[2], b = dx * p.Y[0] + dy * p.Y[1] + dz * p.Y[2], h = dx * p.n[0] + dy * p.n[1] + dz * p.n[2], L = p.loc; let u = 0, v = 0; const R = [];
  for (let k = 0; k < 4; k++) R.push(Math.sqrt((a - L[k][0]) ** 2 + (b - L[k][1]) ** 2 + h * h) + 1e-9);
  for (let k = 0; k < 4; k++) { const q = (k + 1) % 4, ex = L[q][0] - L[k][0], ey = L[q][1] - L[k][1], d = Math.sqrt(ex * ex + ey * ey); if (d < 1e-9) continue; const g = Math.log(Math.max(1e-6, (R[k] + R[q] - d) / (R[k] + R[q] + d))) / d; u -= ey * g; v += ex * g; }
  let om = 0; for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) { const A = [L[i][0] - a, L[i][1] - b], B = [L[j][0] - a, L[j][1] - b], D = [L[k][0] - a, L[k][1] - b], det = h * ((B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0])), den = R[i] * R[j] * R[k] + (A[0] * B[0] + A[1] * B[1] + h * h) * R[k] + (B[0] * D[0] + B[1] * D[1] + h * h) * R[i] + (A[0] * D[0] + A[1] * D[1] + h * h) * R[j]; om += 2 * Math.atan2(Math.abs(det), den); }
  const w = (h >= 0 ? 1 : -1) * om / (4 * PI), k = 1 / (4 * PI); u *= k; v *= k;
  o[0] = u * p.X[0] + v * p.Y[0] + w * p.n[0]; o[1] = u * p.X[1] + v * p.Y[1] + w * p.n[1]; o[2] = u * p.X[2] + v * p.Y[2] + w * p.n[2];
}
let fc = null;
// velocity ratio on a flat plane, along the chord or across the wake; NaN inside the aircraft. Same extents for both solvers
C.plane = (ac, o) => { const len = Math.max(ac.main.L, ...ac.surfs.map(t => t.le[0] + t.dx + t.ct)), p = o.at / 1000; return o.plane === 'wake' ? { u: [-.68 * ac.span, .68 * ac.span], v: [-.34 * ac.span, .34 * ac.span], pt: (a, b) => [p, a, b] } : { u: [-.35 * len, 1.9 * len], v: [-.56 * len, .56 * len], pt: (a, b) => [a, p, b] }; };
C.solidAt = (ac, x, y, z) => ac.bodies.some(b => inBody(b, x, y, z, 1)) || ac.surfs.some(S => inSurf(S, x, y, z));
function slice(ac, o, V, tick) { const F = C.plane(ac, o), w = 112, h = 56, d = new Float32Array(w * h * 3), q = [0, 0, 0]; for (let j = 0; j < h; j++) { tick(j / h); for (let i = 0; i < w; i++) { const p = F.pt(F.u[0] + (F.u[1] - F.u[0]) * i / (w - 1), F.v[0] + (F.v[1] - F.v[0]) * j / (h - 1)); if (C.solidAt(ac, ...p)) q.fill(NaN); else V(p[0], p[1], p[2], q); d.set(q, (i + j * w) * 3); } } return { w, h, d }; }
C._srcVel = srcVel; C._panels = panels;
// tick(0 to 1) reports real progress: the skin matrix and its solution when the shape is new, then pressures, the field and each smoke line
C.flow3d = (s, opt, tick = () => {}) => {
  const key = JSON.stringify([s.body, s.wing, s.tail, s.canard, s.booms, s.motor, s.xwing, s.foil]);
  const cold = !fc || fc.key !== key, from = cold ? .45 : 0, late = p => tick(from + (1 - from) * p);
  if (cold) { const ac = C.build(s), det = s.xwing || ac.surfs.length > 3 ? { nb: 16, na: 12, ns: 6, nc: 7 } : { nb: 20, na: 14, ns: 8, nc: 8 }, { sk, Q } = panels(ac, det), act = Q.filter(q => !q.hid), n = act.length, M = new Float64Array(n * n), o = [0, 0, 0], v = C.vlm(ac, 9, 4, true), lat = v.P;
    for (let i = 0; i < n; i++) { if (!(i & 15)) tick(.2 * i / n); const p = act[i]; for (let j = 0; j < n; j++) { if (i === j) { M[i * n + j] = .5; continue; } srcVel(act[j], p.o[0], p.o[1], p.o[2], o); M[i * n + j] = o[0] * p.n[0] + o[1] * p.n[1] + o[2] * p.n[2]; } }
    const B = [0, 1, 2].map(k => { const U = [0, 0, 0]; U[k] = 1; const a = k === 0 ? [0, 0] : k === 1 ? [0, -90] : [90, 0], G = v.at(a[0], a[1]).G, b = new Float64Array(n); for (let i = 0; i < n; i++) { const p = act[i]; let q = dot(U, p.n); for (let j = 0; j < lat.length; j++) if (G[j]) { shoe(lat[j], p.o[0], p.o[1], p.o[2], o, true, lat[j].st.c * .09); q += G[j] * (o[0] * p.n[0] + o[1] * p.n[1] + o[2] * p.n[2]); } b[i] = -q; } return b; });
    solve(M, B, n, p => tick(.25 + .2 * p)); fc = { key, ac, sk, Q, act, v, lat, B }; }
  const { ac, sk, Q, act, v, lat, B } = fc, r = v.at(opt.a, opt.b), U = r.U, n = act.length, sg = new Float64Array(n), o = [0, 0, 0]; for (let i = 0; i < n; i++) sg[i] = B[0][i] * U[0] + B[1][i] * U[1] + B[2][i] * U[2];
  const V = (x, y, z, out, skip = -1) => { let a = U[0], b = U[1], c = U[2]; for (let j = 0; j < lat.length; j++) { shoe(lat[j], x, y, z, o, true, lat[j].st.c * .09); a += r.G[j] * o[0]; b += r.G[j] * o[1]; c += r.G[j] * o[2]; } for (let j = 0; j < n; j++) { if (j === skip) continue; srcVel(act[j], x, y, z, o); a += sg[j] * o[0]; b += sg[j] * o[1]; c += sg[j] * o[2]; } out[0] = a; out[1] = b; out[2] = c; };
  const q = [0, 0, 0], cp = new Map(); act.forEach((p, i) => { if (!(i & 31)) late(.05 * i / n); V(p.o[0], p.o[1], p.o[2], q, i); const vn = dot(q, p.n), t = Math.max(0, dot(q, q) - vn * vn); cp.set(p, Math.max(-3.5, 1 - t)); });
  // pressure on the skin, averaged to vertices
  const pos = [], val = []; sk.forEach((pt, k) => { const R = pt.rows.length, K = pt.rows[0].length, sum = new Float32Array(R * K), cnt = new Float32Array(R * K), here = []; for (const p of Q) if (p.k === k && !p.hid) { const c = cp.get(p); for (const [i, j] of [[p.i - 1, p.j - 1], [p.i - 1, p.j], [p.i, p.j], [p.i, p.j - 1]]) { sum[i * K + j] += c * p.area; cnt[i * K + j] += p.area; } here.push(p); } if (pt.body) for (let i = 0; i < R; i++) { const a = i * K, b = a + K - 1; sum[a] += sum[b]; cnt[a] += cnt[b]; sum[b] = sum[a]; cnt[b] = cnt[a]; } for (const p of here) { const c = [[p.i - 1, p.j - 1], [p.i - 1, p.j], [p.i, p.j], [p.i, p.j - 1]]; for (const h of [0, 1, 2, 0, 2, 3]) { const [i, j] = c[h], w = pt.rows[i][j]; pos.push(w[0], w[1], w[2]); val.push(sum[i * K + j] / (cnt[i * K + j] || 1)); } } });
  // smoke lines
  const len = Math.max(ac.main.L, ...ac.surfs.map(t => t.le[0] + t.dx + t.ct)), half = ac.span / 2, lines = [], xs = -.35 * len - .05, xe = len * 1.9 + .1, seeds = [];
  if (!opt.nolines) seeds.push(...C.seeds(ac, opt));
  const step = (xe - xs) / 150, v1 = [0, 0, 0], v2 = [0, 0, 0];
  const field = opt.plane ? slice(ac, opt, V, p => late(.05 + (opt.nolines ? .95 : .2) * p)) : null, l0 = field ? .25 : .05;
  for (const sd of seeds) { late(l0 + (1 - l0) * lines.length / seeds.length); let x = xs, y = sd[0] + Math.tan(opt.b * RAD) * (len * .45 - xs) * .85, z = sd[1] - Math.tan(opt.a * RAD) * (len * .45 - xs) * .85, t = 0; const L = [];
    for (let i = 0; i < 330 && x < xe; i++) { V(x, y, z, v1); const sp = Math.hypot(...v1); L.push(x, y, z, Math.min(2.5, sp), t); const near = x > -.06 * len && x < len * 1.05, h = step * (near ? .55 : 1.25) / Math.max(.35, sp); V(x + v1[0] * h / 2, y + v1[1] * h / 2, z + v1[2] * h / 2, v2); x += Math.max(.12 * step * .1, v2[0] * h); y += v2[1] * h; z += v2[2] * h; t += h;
      for (const b of ac.bodies) if (inBody(b, x, y, z, 1.03)) { const u = (x - b.x0) / b.L, Y = y - b.y0, Z = z - b.z0 - b.c(u), k = Math.pow(Math.abs(Y / b.a(u)) ** b.n + Math.abs(Z / b.b(u)) ** b.n, 1 / b.n) || .01, g = 1.02 / Math.max(.05, k); y = b.y0 + Y * g; z = b.z0 + b.c(u) + Z * g; }
      for (const S of ac.surfs) { let k = 0, sgn; while ((sgn = inSurf(S, x, y, z)) && k++ < 14) { const m = S.mac * .012 * sgn, sy = y >= 0 ? 1 : -1; y -= m * Math.sin(S.g) * (S.mirror ? sy : 1); z += m * Math.cos(S.g); } } }
    lines.push(new Float32Array(L)); }
  tick(1); return { lines, field, pos: new Float32Array(pos), val: new Float32Array(val), L: r.L, Y: r.Y, Di: r.Di, cl: Math.max(...r.cl.filter((c, i) => v.strips[i].main && v.strips[i].e < .96)), n };
};

// aircraft curves over angle of attack at one speed; moment is taken about the balance point
C.sweep = (r, V) => { const o = { a: [], cl: [], cd: [], ld: [], cm: [] }; for (let a = -6; a <= Math.min(22, r.aS + 4); a += 1) { const q = r.aero(V, a), f = r.v.at(Math.min(a, r.aS)); o.a.push(a); o.cl.push(q.CL); o.cd.push(q.CD); o.ld.push(q.CL / q.CD); o.cm.push((f.My + r.munk * a / 4 + r.xcg * f.F[2]) / r.ac.S / r.ac.mac); } return o; };
// section lift along the right wing at angle a, with the section limit
C.loading = (r, a, code, Re) => { const f = r.v.at(a), y = [], cl = []; r.v.strips.forEach((s, i) => { if (s.main && s.sd > 0 && (s.S === r.ac.wing)) { y.push(s.y); cl.push(f.cl[i]); } }); return { y, cl, max: C.polar(code, Re, r.src).clmax }; };
// grid for the flow simulation: which cells are solid, and how far each link runs before it meets the skin
C.voxels = (s, cells, full) => {
  const ac = C.build(s), b = Math.max(ac.span, ac.main.L * .8), d = b / cells, thin = true, x1 = Math.max(ac.main.L, ...ac.surfs.map(t => t.le[0] + t.dx + t.ct)), x0 = -.35 * b, r = v => Math.ceil(v / 8) * 8;
  const zs = ac.surfs.map(t => t.le[2] + t.s * Math.sin(t.g)), zt = Math.max(.1, ...zs), zb = Math.min(-.1, ...zs), half = .74 * b, nx = r((x1 + .62 * b - x0) / d), ny = r((full ? 2 : 1) * half / d), z0 = Math.min(-.36 * b, zb - .22 * b), nz = r((Math.max(.36 * b, zt + .22 * b) - z0) / d), y0 = full ? -ny * d / 2 : 0, N = nx * ny * nz, flag = new Uint32Array(N), E = C.LAT;
  const parts = [...ac.bodies.map(q => ({ f: (x, y, z) => inBody(q, x, y, z, 1), lo: [q.x0, q.y0 - q.am, q.z0 - q.bm], hi: [q.x0 + q.L, q.y0 + q.am, q.z0 + q.bm] }))];
  if (!thin) for (const S of ac.surfs) for (const sd of S.mirror ? [1, -1] : [1]) { const P = [], one = { ...S, mirror: false }; for (const e of [0, .06, .12, .25, .5, 1]) { const st = station(S, e, true); for (const X of [0, .3, 1]) for (const t of [-.13, .16]) P.push(wingPoint(S, st, X, t, 1)); } const m = k => Math.min(...P.map(p => p[k])), M = k => Math.max(...P.map(p => p[k])), lo = [m(0), m(1), m(2)], hi = [M(0), M(1), M(2)]; parts.push({ f: sd > 0 ? (x, y, z) => inSurf(one, x, y, z) : (x, y, z) => inSurf(one, x, -y, z), lo: sd > 0 ? lo : [lo[0], -hi[1], lo[2]], hi: sd > 0 ? hi : [hi[0], -lo[1], hi[2]] }); }
  const X = i => x0 + (i + .5) * d, Y = j => y0 + (j + .5) * d, Z = k => z0 + (k + .5) * d, rg = (p, k, o, n, w) => [Math.max(1, Math.floor((p.lo[k] - o) / d) - w), Math.min(n - 2, Math.ceil((p.hi[k] - o) / d) + w)];
  const yl = full ? 1 : 0; for (const p of parts) { const [a, b1] = rg(p, 0, x0, nx, 1), [c, e] = rg(p, 1, y0, ny, 1), [g, h] = rg(p, 2, z0, nz, 1); for (let k = g; k <= h; k++) for (let j = Math.max(yl, c - 1); j <= e; j++) for (let i = a; i <= b1; i++) { const n = i + nx * (j + ny * k); if (!flag[n] && p.f(X(i), Y(j), Z(k))) flag[n] = 1; } }
  const map = new Map(), links = []; for (const p of parts) { const [a, b1] = rg(p, 0, x0, nx, 2), [c, e] = rg(p, 1, y0, ny, 2), [g, h] = rg(p, 2, z0, nz, 2); for (let k = g; k <= h; k++) for (let j = Math.max(yl, c - 1); j <= e; j++) for (let i = a; i <= b1; i++) { const n = i + nx * (j + ny * k); if (flag[n] === 1) continue; const x = X(i), y = Y(j), z = Z(k);
    for (let q = 1; q < 19; q++) { const [u, v, w] = E[q]; let hit = 0; for (let t = 1; t <= 4; t++) { const f = t / 4 * d; if (p.f(x + u * f, y + v * f, z + w * f)) { hit = t / 4; break; } } if (!hit) continue; let lo = hit - .25, hi = hit; for (let t = 0; t < 5; t++) { const m = (lo + hi) / 2; if (p.f(x + u * m * d, y + v * m * d, z + w * m * d)) hi = m; else lo = m; } const D = Math.max(1, Math.round((lo + hi) / 2 * 255)); let l = map.get(n); if (!l) { l = new Uint8Array(20); map.set(n, l); } if (!l[q] || D < l[q]) l[q] = D; } } }
  const L = new Uint8Array(Math.max(1, map.size) * 20); let q = 0; for (const [n, l] of map) { L.set(l, q * 20); flag[n] = q + 2; q++; }
  return { nx, ny, nz, d, x0, y0, z0, full, flag, links: new Uint32Array(L.buffer), nb: q, S: ac.S, mac: ac.mac };
};
// wing slices for the flow simulation: each samples the moving air and pushes back with the section's own lift and drag
C.polarTable = (code, Re, src) => { const p = C.polar(code, Re, src), sym = !+code[0], lo = -p.clmax * (sym ? 1 : .62), T = []; for (let i = 0; i < 64; i++) { const a = i - 24; let cl, cd; if (a < -5) { const u = p.slope * (a - p.a0); cl = Math.max(u, lo + Math.max(0, lo - u) * .25); cd = p.cd[0] + .0016 * (-5 - a) ** 1.5; } else if (a <= 20) { cl = p.cl[a + 5]; cd = p.cd[a + 5]; } else { const r = a * RAD, k = Math.min(1, (a - 20) / 10); cl = p.cl[25] * (1 - k) + 1.9 * Math.sin(r) * Math.cos(r) * k; cd = p.cd[25] * (1 - k) + 1.9 * Math.sin(r) ** 2 * k; } if (sym && a < 0) { const j = -a; cl = j <= 20 ? -p.cl[j + 5] : -1; cd = j <= 20 ? p.cd[j + 5] : .3; } T.push(cl, cd); } return T; };
C.actuators = (s, v, Re, wash) => {
  const ac = C.build(s), d = v.d, strips = [], codes = [], T = []; const { nx, ny, nz, x0, y0, z0 } = v;
  for (const S of ac.surfs) { let t = codes.indexOf(S.code + '|' + (S.mac / ac.mac).toFixed(1)); if (t < 0) { t = codes.length; codes.push(S.code + '|' + (S.mac / ac.mac).toFixed(1)); T.push(...C.polarTable(S.code, Re * S.mac / ac.mac, s.foilSrc)); }
    const n = Math.max(2, Math.round(S.s / d / 1.6)), centre = !S.mirror && Math.abs(S.le[1]) < d; for (const sd of S.mirror ? [1, -1] : [1]) { if (sd < 0 && !v.full) continue; const mine = [], base = strips.length; for (let i = 0; i < n; i++) { const e = (i + .5) / n, st = station(S, e), p = wingPoint(S, st, .25, 0, sd), a = wingPoint(S, st, 0, 0, sd), b = wingPoint(S, st, 1, 0, sd), xc = [0, 1, 2].map(k => (b[k] - a[k]) / st.c), up = [0, -Math.sin(S.g) * sd, Math.cos(S.g)], k = dot(up, xc), q = up.map((u, j) => u - k * xc[j]), l = Math.hypot(...q); const inside = ac.bodies.some(B => inBody(B, p[0], p[1], p[2], 1.35)); mine.push({ p, xc, n: q.map(u => u / l), c: st.c, ds: S.s / n, t, share: centre && !v.full ? .5 : 1, main: !!S.main, inside, from: -1, y: p[1], base, n1: n, eps: Math.max(1.6 * d, .2 * st.c) }); } mine.forEach((m, i) => { if (m.inside) { const o = mine.findIndex((q, j) => j > i && !q.inside); m.from = o < 0 ? -2 : strips.length + o; } }); strips.push(...mine); } }
  const cell = new Map(), put = (i, k, w) => { let l = cell.get(i); if (!l) cell.set(i, l = []); l.push(k, w); };
  strips.forEach((q, k) => { if (q.inside) return; const eps = Math.max(1.6 * d, .2 * q.c), R = Math.ceil(2.6 * eps / d), c = [(q.p[0] - x0) / d - .5, (q.p[1] - y0) / d - .5, (q.p[2] - z0) / d - .5].map(Math.round), L = []; let sum = 0; for (let z = -R; z <= R; z++) for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { let I = c[0] + x, J = c[1] + y, K = c[2] + z; const X = x0 + (I + .5) * d - q.p[0], Y = y0 + (J + .5) * d - q.p[1], Z = z0 + (K + .5) * d - q.p[2], w = Math.exp(-(X * X + Y * Y + Z * Z) / eps / eps); if (w < .001) continue; if (J < 0 && !v.full) J = -1 - J; if (I < 1 || K < 1 || J < (v.full ? 1 : 0) || I >= nx - 1 || J >= ny - 1 || K >= nz - 1) continue; const i = I + nx * (J + ny * K); if (v.flag[i] === 1) continue; L.push(i, w); sum += w; } for (let j = 0; j < L.length; j += 2) put(L[j], k, L[j + 1] / sum); });
  const ns = strips.length, props = wash ? ac.props.filter(p => !p.up && (v.full || p.y > -.001)) : [], half = p => !v.full && Math.abs(p.y) < .001 ? .5 : 1;
  props.forEach((p, m) => { const r = p.D / 2, L = []; let sum = 0; const I = Math.round((p.x - x0) / d - .5); for (let k = 1; k < nz - 1; k++) for (let j = v.full ? 1 : 0; j < ny - 1; j++) { const Y = y0 + (j + .5) * d - p.y, Z = z0 + (k + .5) * d - p.z, q = Math.hypot(Y, Z) / r; if (q > 1.05) continue; const w = Math.max(.15, Math.sin(Math.PI * Math.min(1, q) ** 1.1)); for (const [o, f] of [[-1, .25], [0, .5], [1, .25]]) { const i = I + o + nx * (j + ny * k); if (v.flag[i] === 1) continue; L.push(i, w * f); sum += w * f; } } for (let j = 0; j < L.length; j += 2) put(L[j], ns + m, L[j + 1] / sum); });
  const idx = new Uint32Array(nx * ny * nz), start = [0], ids = [], ws = []; let q = 0; for (const [i, l] of cell) { idx[i] = ++q; for (let j = 0; j < l.length; j += 2) { ids.push(l[j]); ws.push(l[j + 1]); } start.push(ids.length); }
  const D = new Float32Array(ns * 20); strips.forEach((m, i) => D.set([(m.p[0] - x0) / d - .5, (m.p[1] - y0) / d - .5, (m.p[2] - z0) / d - .5, m.c / d, ...m.xc, m.ds / d, ...m.n, m.t, m.share, m.main ? 1 : 0, m.from, m.inside ? 1 : 0, m.base, m.n1, m.eps / d, 0], i * 20));
  return { ns, np: props.length, propShare: props.map(half), data: D, tables: new Float32Array(T), idx, start: new Uint32Array(start), ids: new Uint32Array(ids), ws: new Float32Array(ws), nc: q, info: strips.map(m => ({ y: m.y, c: m.c, main: m.main, inside: m.inside })) };
};
C.LAT = [[0,0,0],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,1,0],[-1,-1,0],[1,-1,0],[-1,1,0],[1,0,1],[-1,0,-1],[1,0,-1],[-1,0,1],[0,1,1],[0,-1,-1],[0,1,-1],[0,-1,1]];
// keeps smoke outside the skin; boxes are found once per aircraft
C.pusher = ac => { const box = ac.surfs.map(S => { const y1 = S.le[1] + S.s * Math.abs(Math.cos(S.g)), za = S.le[2], zb = S.le[2] + S.s * Math.sin(S.g), m = S.cr * .22; return [S.le[0] - S.cr * .8, S.le[0] + S.dx + S.cr * 1.3, S.le[1] - m, y1 + m, Math.min(za, zb) - m, Math.max(za, zb) + m]; }); return p => { for (const b of ac.bodies) { const u = (p[0] - b.x0) / b.L; if (u <= 0 || u >= 1 || Math.abs(p[1] - b.y0) > b.am * 1.05 || Math.abs(p[2] - b.z0) > b.bm * 1.05) continue; if (inBody(b, p[0], p[1], p[2], 1.03)) { const Y = p[1] - b.y0, Z = p[2] - b.z0 - b.c(u), k = Math.pow(Math.abs(Y / b.a(u)) ** b.n + Math.abs(Z / b.b(u)) ** b.n, 1 / b.n) || .01, g = 1.02 / Math.max(.05, k); p[1] = b.y0 + Y * g; p[2] = b.z0 + b.c(u) + Z * g; } } for (let i = 0; i < box.length; i++) { const b = box[i], S = ac.surfs[i], y = S.mirror ? Math.abs(p[1]) : p[1]; if (p[0] < b[0] || p[0] > b[1] || y < b[2] || y > b[3] || p[2] < b[4] || p[2] > b[5]) continue; let k = 0, q; while ((q = inSurf(S, p[0], p[1], p[2])) && k++ < 14) { const m = S.mac * .012 * q; p[1] -= m * Math.sin(S.g) * (S.mirror && p[1] < 0 ? -1 : 1); p[2] += m * Math.cos(S.g); } } }; };
// where smoke is released, as (y, z) in metres ahead of the nose
C.seeds = (ac, o) => { const half = ac.span / 2, zr = ac.wing.le[2], h = o.h / 1000, n = o.n, L = [], b = ac.main; let top = -1e9, low = 1e9, wd = 0; for (let i = 2; i <= 18; i++) { const u = i / 20; top = Math.max(top, b.z0 + b.c(u) + b.b(u)); low = Math.min(low, b.z0 + b.c(u) - b.b(u)); wd = Math.max(wd, b.a(u)); }
  const sheet = (m, z) => { for (let i = 0; i < m; i++) L.push([-1.06 * half + 2.12 * half * i / (m - 1), z]); };
  if (o.rake === 'around') { const m = Math.max(8, Math.round(n * .55)), k = n - m, zm = (top + low) / 2, hh = (top - low) / 2; sheet(m, zr + h); for (let i = 0; i < k; i++) { const inner = i < Math.ceil(k * .45), c = inner ? Math.ceil(k * .45) : k - Math.ceil(k * .45), t = 2 * Math.PI * ((inner ? i : i - Math.ceil(k * .45)) + .5) / c, q = inner ? .55 : 1.12; L.push([b.y0 + Math.cos(t) * wd * q, zm + Math.sin(t) * hh * q]); } }
  else if (o.rake === 'under') sheet(n, low - .012 - Math.abs(h));
  else if (o.rake === 'slice') for (let i = 0; i < n; i++) L.push([h, zr + (-.5 + i / (n - 1)) * .7 * Math.max(.3, half * .7)]);
  else if (o.rake === 'grid') { const K = Math.max(3, Math.round(n / 14)), J = Math.round(n / K); for (let k = 0; k < K; k++) for (let i = 0; i < J; i++) L.push([-1.05 * half + 2.1 * half * (i + (k % 2) * .5) / (J - .5), zr + h + (k - (K - 1) / 2) * .07 * half]); }
  else sheet(n, zr + h); return L; };
C.surfPoint = (S, e, X, top, sd) => { const st = station(S, e, true); return wingPoint(S, st, X, S.f.yc(X) + (top ? 1 : -1) * S.f.yt(X) * st.tk * 1.012, sd); };

root.Core = C;
if (typeof importScripts === 'function') onmessage = e => { if (e.data.vox) { try { const v = C.voxels(e.data.s, e.data.vox, e.data.full); postMessage({ vid: e.data.id, v }, [v.flag.buffer, v.links.buffer]); } catch (x) { postMessage({ vid: e.data.id, err: String(x) }); } return; } try { const t = Date.now(); let at = 0; const r = C.flow3d(e.data.s, e.data.o, p => { const k = Math.max(1, Math.min(100, Math.round(p * 100))); if (k > at) postMessage({ id: e.data.id, p: at = k }); }); postMessage({ id: e.data.id, r, ms: Date.now() - t }, [r.pos.buffer, r.val.buffer, ...r.lines.map(l => l.buffer)]); } catch (x) { postMessage({ id: e.data.id, err: String(x) }); } };
})(typeof self !== 'undefined' ? self : globalThis);
