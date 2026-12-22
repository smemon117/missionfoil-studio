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
C.polar = (code, Re) => {
  const re = Math.round(Math.max(C.RE[0], Math.min(C.RE[1], Re)) / 5000) * 5000, key = code + re;
  if (pcache.has(key)) return pcache.get(key);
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
C.cdAtCl = (p, cl) => C.at(p.aoa, p.cd, Math.max(-5, Math.min(p.stall, p.a0 + cl / p.slope)));
const kind = c => { const M = +c[0], t = +c.slice(2); return !M ? 'Symmetric' : t >= 18 ? 'Thick' : M >= 6 ? 'High camber' : t <= 9 ? 'Thin' : 'Cambered'; };
C.kind = kind;
C.MISSIONS = {
  Surveillance: { w: [.5, .25, .25], ok: c => +c[0] >= 1 && +c[0] <= 5 && +c.slice(2) >= 10 && +c.slice(2) <= 17, why: 'long flights, so lift-to-drag matters most' },
  Mapping: { w: [.4, .3, .3], ok: c => ['Cambered', 'Thin'].includes(kind(c)), why: 'slow, steady flight with a forgiving stall' },
  Cargo: { w: [.2, .6, .2], ok: c => !['Symmetric', 'Thin'].includes(kind(c)), why: 'heavy loads, so maximum lift matters most' },
  Racing: { w: [.6, .2, .2], ok: c => ['Symmetric', 'Thin'].includes(kind(c)), why: 'high speed, so low drag matters most' },
  'General use': { w: [.34, .33, .33], ok: () => true, why: 'an even balance of efficiency, lift and stall' }
};
C.rank = (mission, Re) => {
  const M = C.MISSIONS[mission], d = GP.rank.filter(M.ok).map(code => { const p = C.polar(code, Re); return { code, ld: p.ldmax, cl: p.clmax, st: p.stall }; });
  const n = k => { const v = d.map(a => a[k]), lo = Math.min(...v), hi = Math.max(...v); return x => hi === lo ? .5 : (x - lo) / (hi - lo); }, a = n('ld'), b = n('cl'), c = n('st');
  d.forEach(o => o.score = 100 * (M.w[0] * a(o.ld) + M.w[1] * b(o.cl) + M.w[2] * c(o.st)));
  return d.sort((p, q) => q.score - p.score);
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
function solve(A, B, n) {
  for (let k = 0; k < n; k++) {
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
  if (w.let > 0) W.push(mkSurf({ part: 'wing', name: 'Winglets', le: [tip.x, tip.y - .001, tip.z], cr: m(w.ct) * .95, ct: m(w.ct) * .5, dx: m(w.let) * .6, s: m(w.let), g: 82 * RAD, mirror: true, code: '0010', fin: 1 }));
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
  const M = s.motor, D = m(M.d), prop = (x, y, z, up, lift) => R.push({ x, y, z, D, up: !!up, lift: !!lift }), nac = (x, y, z, len, r) => B.push(pod('Motor pods', 'motor', x, y, z, len, r, .8));
  const zc = u => main.c(u);
  if (M.type === 'nose') prop(-.012, 0, zc(0));
  if (M.type === 'push' || M.type === 'lift') prop(main.L + .012, 0, zc(1));
  if (M.type === 'twin') { const y = Math.max(m(M.y), D * .3), st = atW(y); for (const k of [1, -1]) { nac((st.x - .3 * st.c) * 1000, k * y * 1000, st.z * 1000, st.c * 900, 17); prop(st.x - .3 * st.c - .008, k * y, st.z); } }
  if (M.type === 'lift') for (const k of [1, -1]) { const x1 = m(s.booms.x) + .03, x2 = m(s.booms.x + s.booms.len) - .03 - (s.tail.type === 'h' ? m(t.c) * 1.6 : 0); prop(x1, k * m(s.booms.y), boomZ + m(s.booms.d) / 2 + .02, 1, 1); prop(x2, k * m(s.booms.y), boomZ + m(s.booms.d) / 2 + .02, 1, 1); }
  if (M.type === 'quad') W.filter(q => q.main).forEach(q => { const e = s.xwing ? 1 : .62, st = station(q, e); for (const k of [1, -1]) { nac((st.x - .25 * st.c) * 1000, k * st.y * 1000, st.z * 1000, st.c * 1500, 20); prop(st.x - .25 * st.c - .008, k * st.y, st.z, 0, 1); } });
  if (M.type === 'twin' && s.sitter) R.forEach(r => r.lift = true);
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

/* ---------- vortex lattice ---------- */
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lattice(ac, ns, nc) {
  const P = [], strips = [];
  ac.surfs.forEach((S, si) => { const n = S.main ? ns : Math.max(3, ns * .5 | 0), k = S.main ? nc : Math.max(1, nc >> 1), len = S.s;
    for (const sd of S.mirror ? [1, -1] : [1]) for (let i = 0; i < n; i++) { const e0 = Math.sin(PI / 2 * i / n), e1 = Math.sin(PI / 2 * (i + 1) / n), A = station(S, e0), B = station(S, e1), M = station(S, (e0 + e1) / 2), st = { S, si, c: M.c, ds: (e1 - e0) * len, idx: [], main: S.main, sd, e: (e0 + e1) / 2, y: M.y * sd, z: M.z };
      for (let j = 0; j < k; j++) { const q = (j + .25) / k, v = (j + .75) / k, z0 = S.f.yc(q); let a = wingPoint(S, A, q, z0, sd), b = wingPoint(S, B, q, z0, sd); if (sd < 0) [a, b] = [b, a];
        const sl = Math.atan(S.f.dy(v)) - M.th, nn = [-Math.sin(sl), -sd * Math.sin(S.g) * Math.cos(sl), Math.cos(S.g) * Math.cos(sl)]; // tilt by camber slope less incidence
        st.idx.push(P.length); P.push({ a, b, cp: wingPoint(S, M, v, S.f.yc(v), sd), n: nn, l: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], st, core: M.c / k * .12 }); }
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
C.vlm = (ac, ns, nc) => {
  const { P, strips } = lattice(ac, ns, nc), n = P.length, A = new Float64Array(n * n), o = [0, 0, 0];
  for (let i = 0; i < n; i++) { const q = P[i]; for (let j = 0; j < n; j++) { shoe(P[j], q.cp[0], q.cp[1], q.cp[2], o, true, 1e-5); A[i * n + j] = o[0] * q.n[0] + o[1] * q.n[1] + o[2] * q.n[2]; } }
  const R = [0, 1, 2].map(k => Float64Array.from(P, p => -p.n[k])); solve(A, R, n);
  const N = strips.length, T = new Float64Array(N * N); // far-wake normal wash
  strips.forEach((s, i) => { const sg = Math.sin(s.S.g) * s.sd, cg = Math.cos(s.S.g); strips.forEach((t, j) => { const p = P[t.idx[0]], q = P[s.idx[0]], ym = (q.a[1] + q.b[1]) / 2, zm = (q.a[2] + q.b[2]) / 2, c2 = (Math.min(s.ds, t.ds) * .1) ** 2, f = (y, z) => { const dy = ym - y, dz = zm - z, r = dy * dy + dz * dz + (s.si === t.si ? 1e-12 : c2); return [dz / r, -dy / r]; }, a = f(p.a[1], p.a[2]), b = f(p.b[1], p.b[2]); T[i * N + j] = ((a[0] - b[0]) * -sg + (a[1] - b[1]) * cg) / (2 * PI); }); });
  // forces per unit dynamic pressure at angle a (deg) and sideslip b (deg)
  const at = (aD, bD = 0) => { const a = aD * RAD, b = bD * RAD, U = [Math.cos(a) * Math.cos(b), -Math.sin(b), Math.sin(a) * Math.cos(b)], G = new Float64Array(n); for (let i = 0; i < n; i++) G[i] = R[0][i] * U[0] + R[1][i] * U[1] + R[2][i] * U[2];
    let F = [0, 0, 0], My = 0; const cl = [], gs = [];
    strips.forEach(s => { let g = 0; for (const i of s.idx) { const f = cross(U, P[i].l), m = 2 * G[i]; F[0] += f[0] * m; F[1] += f[1] * m; F[2] += f[2] * m; My += -P[i].m[0] * f[2] * m + P[i].m[2] * f[0] * m; g += G[i]; } gs.push(g); cl.push(2 * g / s.c); });
    let Di = 0; strips.forEach((s, i) => { let w = 0; for (let j = 0; j < N; j++) w += T[i * N + j] * gs[j]; Di -= gs[i] * w * s.ds; });
    return { G, F, L: F[2] * Math.cos(a) - F[0] * Math.sin(a), Y: F[1], My, Di: Math.max(0, Di), cl, U }; };
  return { P, strips, at, n };
};

/* ---------- whole-aircraft numbers ---------- */
C.CHEM = { lipo: ['LiPo', 3.7, 165, 25, 80], lihv: ['LiPo high voltage', 3.85, 175, 20, 80], li18: ['Li-ion 18650', 3.6, 200, 5, 90], li21: ['Li-ion 21700', 3.6, 230, 3, 90], semi: ['Semi-solid Li-ion', 3.7, 320, 3, 90], lfp: ['LiFePO4', 3.2, 105, 10, 90] };
const cf = Re => .455 / Math.pow(Math.log10(Math.max(1e5, Re)), 2.58);
C.analyse = (s, ac = C.build(s)) => {
  const f = s.flight, ch = C.CHEM[f.chem], air = C.air(f.alt), volt = f.cells * ch[1], wh = volt * f.mah / 1000, mb = wh / ch[2], mass = f.struct + f.pay + mb, W = mass * 9.80665;
  let sm = 0, sx = 0; const add = (m, x) => { sm += m; sx += m * x; };
  ac.bodies.forEach(b => add(b.wet * 1.3, b.xc)); ac.surfs.forEach(q => { const st = station(q, .45); add(q.area * 2, st.x + st.c * .42); });
  const pm = .06 * sm / 1; ac.props.forEach(p => add(pm, p.x)); const xs = sx / sm, xb = f.xb / 1000, xp = f.xp / 1000, xcg = (f.struct * xs + f.pay * xp + mb * xb) / mass;
  const v = C.vlm(ac, 9, 2), A0 = v.at(0), A4 = v.at(4), S = ac.S, CL0 = A0.L / S, CLa = (A4.L - A0.L) / S / 4, dM = (A4.My - A0.My), dL = (A4.L - A0.L);
  let munk = 0; ac.bodies.forEach(b => munk += 2 * b.vol * (b.fine > 4 ? .85 : .6) * 4 * RAD); const xnp = -(dM + munk) / dL, SM = (xnp - xcg) / ac.mac * 100;
  // stall: first main-wing strip to reach the section limit
  const clA = (r, i) => r.cl[i]; const stallAt = Re => { const cm = C.polar(s.foil, Re).clmax; let best = 40; v.strips.forEach((t, i) => { if (!t.main || t.e > .96) return; const a = clA(A0, i), k = (clA(A4, i) - a) / 4; if (k > 0) best = Math.min(best, (cm - a) / k); }); return best; };
  let Vs = 10, aS = 12, CLm = 1; for (let i = 0; i < 6; i++) { aS = stallAt(air.rho * Vs * ac.mac / air.mu); CLm = Math.max(.2, CL0 + CLa * aS); Vs = Math.sqrt(2 * W / (air.rho * S * CLm)); }
  const ind = [0, 1].map(() => 0), di = a => v.at(a).Di / S / .92, vtol = ac.props.some(p => p.lift);
  const aero = (V, ang) => { const q = .5 * air.rho * V * V, past = ang === undefined ? 0 : Math.max(0, ang - aS), CL = ang === undefined ? W / q / S : past ? CLm - .04 * past : CL0 + CLa * ang, al = ang === undefined ? (CL - CL0) / CLa : ang, Re = air.rho * V * ac.mac / air.mu; let prof = 0; ac.surfs.forEach(t => { const r = air.rho * V * t.mac / air.mu, p = C.polar(t.code, r), lo = r < C.RE[0] ? Math.pow(C.RE[0] / Math.max(4e4, r), .35) : 1; prof += t.area / S * lo * C.cdAtCl(p, t.main ? Math.min(CL, p.clmax) : 0); });
    let par = 0; ac.bodies.forEach(b => { const F = Math.max(2.5, b.fine); par += b.wet * cf(air.rho * V * b.L / air.mu) * (1 + 60 / F ** 3 + F / 400); }); par = 1.1 * (par + (.0012 + (ac.props.some(p => p.up) ? .003 : 0)) * Math.pow(mass / 2.5, 2 / 3)) / S;
    const CDi = di(Math.max(-12, Math.min(aS, al))), CD = prof + par + CDi + .012 * past, Dg = q * S * CD; return { V, q, CL, al, Re, prof, par, ind: CDi, CD, D: Dg, LD: CL / CD, P: Dg * V / (f.eta / 100) + f.over }; };
  const cr = aero(f.v), sw = []; const Vt = Math.max(f.v * 1.35, Vs * 2.4); for (let i = 0; i <= 26; i++) sw.push(aero(Vs * 1.05 + (Vt - Vs * 1.05) * i / 26));
  const usable = wh * f.soc / 100; let hover = null, Ec = usable; if (vtol) { let Ad = 0; ac.props.filter(p => p.lift).forEach(p => Ad += PI * p.D * p.D / 4); const Ph = Math.pow(W, 1.5) / Math.sqrt(2 * air.rho * Ad) / .6; hover = { P: Ph + f.over, min: usable * f.hover / 100 / (Ph + f.over) * 60 }; Ec *= 1 - f.hover / 100; }
  const min = P => Ec / P * 60, bE = sw.reduce((a, b) => b.P < a.P ? b : a), bR = sw.reduce((a, b) => b.P / b.V < a.P / a.V ? b : a);
  return { aero, v, munk, ac, air, volt, wh, mb, mass, W, xcg, xnp, SM, xs, Vs, aS, CLm, CL0, CLa, cr, sw, hover, vtol, min: min(cr.P), km: f.v * min(cr.P) * .06, bE: { V: bE.V, min: min(bE.P) }, bR: { V: bR.V, km: bR.V * min(bR.P) * .06 }, amp: cr.P / volt, crate: cr.P / volt / (f.mah / 1000), hc: hover ? hover.P / volt / (f.mah / 1000) : 0, cmax: ch[3], ok: f.v > Vs, wl: mass / S };
};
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
C._srcVel = srcVel; C._panels = panels;
C.flow3d = (s, opt) => {
  const key = JSON.stringify([s.body, s.wing, s.tail, s.canard, s.booms, s.motor, s.xwing, s.foil]);
  if (!fc || fc.key !== key) { const ac = C.build(s), det = s.xwing || ac.surfs.length > 3 ? { nb: 16, na: 12, ns: 6, nc: 7 } : { nb: 20, na: 14, ns: 8, nc: 8 }, { sk, Q } = panels(ac, det), act = Q.filter(q => !q.hid), n = act.length, M = new Float64Array(n * n), o = [0, 0, 0], v = C.vlm(ac, 9, 4), lat = v.P;
    for (let i = 0; i < n; i++) { const p = act[i]; for (let j = 0; j < n; j++) { if (i === j) { M[i * n + j] = .5; continue; } srcVel(act[j], p.o[0], p.o[1], p.o[2], o); M[i * n + j] = o[0] * p.n[0] + o[1] * p.n[1] + o[2] * p.n[2]; } }
    const B = [0, 1, 2].map(k => { const U = [0, 0, 0]; U[k] = 1; const a = k === 0 ? [0, 0] : k === 1 ? [0, -90] : [90, 0], G = v.at(a[0], a[1]).G, b = new Float64Array(n); for (let i = 0; i < n; i++) { const p = act[i]; let q = dot(U, p.n); for (let j = 0; j < lat.length; j++) if (G[j]) { shoe(lat[j], p.o[0], p.o[1], p.o[2], o, true, lat[j].st.c * .09); q += G[j] * (o[0] * p.n[0] + o[1] * p.n[1] + o[2] * p.n[2]); } b[i] = -q; } return b; });
    solve(M, B, n); fc = { key, ac, sk, Q, act, v, lat, B }; }
  const { ac, sk, Q, act, v, lat, B } = fc, r = v.at(opt.a, opt.b), U = r.U, n = act.length, sg = new Float64Array(n), o = [0, 0, 0]; for (let i = 0; i < n; i++) sg[i] = B[0][i] * U[0] + B[1][i] * U[1] + B[2][i] * U[2];
  const V = (x, y, z, out, skip = -1) => { let a = U[0], b = U[1], c = U[2]; for (let j = 0; j < lat.length; j++) { shoe(lat[j], x, y, z, o, true, lat[j].st.c * .09); a += r.G[j] * o[0]; b += r.G[j] * o[1]; c += r.G[j] * o[2]; } for (let j = 0; j < n; j++) { if (j === skip) continue; srcVel(act[j], x, y, z, o); a += sg[j] * o[0]; b += sg[j] * o[1]; c += sg[j] * o[2]; } out[0] = a; out[1] = b; out[2] = c; };
  const q = [0, 0, 0], cp = new Map(); act.forEach((p, i) => { V(p.o[0], p.o[1], p.o[2], q, i); const vn = dot(q, p.n), t = Math.max(0, dot(q, q) - vn * vn); cp.set(p, Math.max(-3.5, 1 - t)); });
  // pressure on the skin, averaged to vertices
  const pos = [], val = []; sk.forEach((pt, k) => { const R = pt.rows.length, K = pt.rows[0].length, sum = new Float32Array(R * K), cnt = new Float32Array(R * K), here = []; for (const p of Q) if (p.k === k && !p.hid) { const c = cp.get(p); for (const [i, j] of [[p.i - 1, p.j - 1], [p.i - 1, p.j], [p.i, p.j], [p.i, p.j - 1]]) { sum[i * K + j] += c * p.area; cnt[i * K + j] += p.area; } here.push(p); } if (pt.body) for (let i = 0; i < R; i++) { const a = i * K, b = a + K - 1; sum[a] += sum[b]; cnt[a] += cnt[b]; sum[b] = sum[a]; cnt[b] = cnt[a]; } for (const p of here) { const c = [[p.i - 1, p.j - 1], [p.i - 1, p.j], [p.i, p.j], [p.i, p.j - 1]]; for (const h of [0, 1, 2, 0, 2, 3]) { const [i, j] = c[h], w = pt.rows[i][j]; pos.push(w[0], w[1], w[2]); val.push(sum[i * K + j] / (cnt[i * K + j] || 1)); } } });
  // smoke lines
  const len = Math.max(ac.main.L, ...ac.surfs.map(t => t.le[0] + t.dx + t.ct)), half = ac.span / 2, lines = [], xs = -.35 * len - .05, xe = len * 1.9 + .1, seeds = [];
  seeds.push(...C.seeds(ac, opt));
  const step = (xe - xs) / 150, v1 = [0, 0, 0], v2 = [0, 0, 0];
  for (const sd of seeds) { let x = xs, y = sd[0] - Math.tan(opt.b * RAD) * 0, z = sd[1] - Math.tan(opt.a * RAD) * (len * .45 - xs) * .85, t = 0; const L = [];
    for (let i = 0; i < 330 && x < xe; i++) { V(x, y, z, v1); const sp = Math.hypot(...v1); L.push(x, y, z, Math.min(2.5, sp), t); const near = x > -.06 * len && x < len * 1.05, h = step * (near ? .55 : 1.25) / Math.max(.35, sp); V(x + v1[0] * h / 2, y + v1[1] * h / 2, z + v1[2] * h / 2, v2); x += Math.max(.12 * step * .1, v2[0] * h); y += v2[1] * h; z += v2[2] * h; t += h;
      for (const b of ac.bodies) if (inBody(b, x, y, z, 1.03)) { const u = (x - b.x0) / b.L, Y = y - b.y0, Z = z - b.z0 - b.c(u), k = Math.pow(Math.abs(Y / b.a(u)) ** b.n + Math.abs(Z / b.b(u)) ** b.n, 1 / b.n) || .01, g = 1.02 / Math.max(.05, k); y = b.y0 + Y * g; z = b.z0 + b.c(u) + Z * g; }
      for (const S of ac.surfs) { let k = 0, sgn; while ((sgn = inSurf(S, x, y, z)) && k++ < 14) { const m = S.mac * .012 * sgn, sy = y >= 0 ? 1 : -1; y -= m * Math.sin(S.g) * (S.mirror ? sy : 1); z += m * Math.cos(S.g); } } }
    lines.push(new Float32Array(L)); }
  return { lines, pos: new Float32Array(pos), val: new Float32Array(val), L: r.L, Y: r.Y, Di: r.Di, cl: Math.max(...r.cl.filter((c, i) => v.strips[i].main && v.strips[i].e < .96)), n };
};

// aircraft curves over angle of attack at one speed; moment is taken about the balance point
C.sweep = (r, V) => { const o = { a: [], cl: [], cd: [], ld: [], cm: [] }; for (let a = -6; a <= Math.min(22, r.aS + 4); a += 1) { const q = r.aero(V, a), f = r.v.at(Math.min(a, r.aS)); o.a.push(a); o.cl.push(q.CL); o.cd.push(q.CD); o.ld.push(q.CL / q.CD); o.cm.push((f.My + r.munk * a / 4 + r.xcg * f.F[2]) / r.ac.S / r.ac.mac); } return o; };
// section lift along the right wing at angle a, with the section limit
C.loading = (r, a, code, Re) => { const f = r.v.at(a), y = [], cl = []; r.v.strips.forEach((s, i) => { if (s.main && s.sd > 0 && (s.S === r.ac.wing)) { y.push(s.y); cl.push(f.cl[i]); } }); return { y, cl, max: C.polar(code, Re).clmax }; };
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
C.polarTable = (code, Re) => { const p = C.polar(code, Re), sym = !+code[0], lo = -p.clmax * (sym ? 1 : .62), T = []; for (let i = 0; i < 64; i++) { const a = i - 24; let cl, cd; if (a < -5) { const u = p.slope * (a - p.a0); cl = Math.max(u, lo + Math.max(0, lo - u) * .25); cd = p.cd[0] + .0016 * (-5 - a) ** 1.5; } else if (a <= 20) { cl = p.cl[a + 5]; cd = p.cd[a + 5]; } else { const r = a * RAD, k = Math.min(1, (a - 20) / 10); cl = p.cl[25] * (1 - k) + 1.9 * Math.sin(r) * Math.cos(r) * k; cd = p.cd[25] * (1 - k) + 1.9 * Math.sin(r) ** 2 * k; } if (sym && a < 0) { const j = -a; cl = j <= 20 ? -p.cl[j + 5] : -1; cd = j <= 20 ? p.cd[j + 5] : .3; } T.push(cl, cd); } return T; };
C.actuators = (s, v, Re, wash) => {
  const ac = C.build(s), d = v.d, strips = [], codes = [], T = []; const { nx, ny, nz, x0, y0, z0 } = v;
  for (const S of ac.surfs) { let t = codes.indexOf(S.code + '|' + (S.mac / ac.mac).toFixed(1)); if (t < 0) { t = codes.length; codes.push(S.code + '|' + (S.mac / ac.mac).toFixed(1)); T.push(...C.polarTable(S.code, Re * S.mac / ac.mac)); }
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
if (typeof importScripts === 'function') onmessage = e => { if (e.data.vox) { try { const v = C.voxels(e.data.s, e.data.vox, e.data.full); postMessage({ vid: e.data.id, v }, [v.flag.buffer, v.links.buffer]); } catch (x) { postMessage({ vid: e.data.id, err: String(x) }); } return; } try { const t = Date.now(), r = C.flow3d(e.data.s, e.data.o); postMessage({ id: e.data.id, r, ms: Date.now() - t }, [r.pos.buffer, r.val.buffer, ...r.lines.map(l => l.buffer)]); } catch (x) { postMessage({ id: e.data.id, err: String(x) }); } };
})(typeof self !== 'undefined' ? self : globalThis);
