// Builds story.json for the landing page: every number and every smoke line there comes from the engine.
// Run again after changing core.js or presets.js:  node tools/story.js
const fs = require('fs'), dir = __dirname + '/../', J = f => JSON.parse(fs.readFileSync(dir + f));
require('../core.js'); require('../presets.js'); require('../report.js'); const C = globalThis.Core, { CONFIGS } = globalThis.Presets; C.setGP(J('gp.json')); C.setLib(J('library.json'));
const clone = o => JSON.parse(JSON.stringify(o)), r1 = (v, d = 1) => +v.toFixed(d);
const skin = s => { const a = C.build(s); return a.bodies.reduce((t, b) => t + b.wet * 1.3, 0) + a.surfs.reduce((t, q) => t + q.area * 2, 0); };
const balance = s => { s.flight.xb = Math.round(C.balance(s, s.tail.type === 'none' ? 10 : 13)); };
const start = k => { const s = clone(CONFIGS[k][2]); s.config = k; s.name = CONFIGS[k][0]; C.setMission(s, 'Surveillance'); s.foil = C.rank(s)[0].code; balance(s); return s; };
const out = { platforms: [], foils: [], spans: [], curve: [], lines: [] };
for (const k of ['fixed', 'wing', 'boom', 'canard', 'hybrid']) { const s = start(k), r = C.analyse(s); out.platforms.push({ k, name: CONFIGS[k][0], note: CONFIGS[k][1], min: r1(r.min, 0), s }); }
const S = start('fixed'), top = C.rank(S), best = top[0].code;
for (const code of ['0012', '2412', best]) { const o = C.rank(S, code).find(q => q.code === code); out.foils.push({ code, min: r1(o.min, 0), stab: r1(o.stab, 0), vs: r1(o.vs), pts: null }); }
const SPAN = [1500, 2100]; for (let i = 0; i <= 12; i++) { const s = clone(S), a = skin(s); s.wing.span = SPAN[0] + (SPAN[1] - SPAN[0]) * i / 12; s.flight.struct *= skin(s) / a; balance(s); const r = C.analyse(s); out.spans.push({ span: s.wing.span, min: r1(r.min, 0), ar: r1(r.ac.AR), area: r1(r.ac.S * 100), mass: r1(r.mass, 2), ld: r1(r.cr.LD) }); if (i === 12) out.final = s; }
const F = out.final, R = C.analyse(F); let peak = null;
for (let v = 9; v <= 22.01; v += .5) { const s = clone(F); s.flight.v = v; const r = C.analyse(s), m = r.ok ? r1(r.min) : null; out.curve.push([v, m]); if (m && (!peak || m > peak[1])) peak = [v, m]; }
out.at = { v: F.flight.v, min: r1(R.min), km: r1(R.km, 0), P: r1(R.cr.P, 0), ld: r1(R.cr.LD), peak };
const fl = C.flow3d(F, { a: r1(R.cr.al), b: 0, rake: 'around', n: 64, h: 14 }); out.alpha = r1(R.cr.al);
for (const l of fl.lines) { const P = []; for (let i = 0, n = l.length / 5; i < n; i += 2) P.push(r1(l[i * 5], 3), r1(l[i * 5 + 1], 3), r1(l[i * 5 + 2], 3), r1(l[i * 5 + 3], 2), r1(l[i * 5 + 4], 3)); out.lines.push(P); }
fs.writeFileSync(dir + 'story.json', JSON.stringify(out));
if (process.argv[2]) { const { lines, platforms, final, ...x } = out; console.log(JSON.stringify(x)); console.log(platforms.map(p => p.name + ' ' + p.min)); console.log(lines.length, fs.statSync(dir + 'story.json').size); for (const [h, L] of globalThis.Report.steps(F, R)) { console.log('#', h); for (const q of L) console.log('  ', q.slice(0, 6).join(' | ').slice(0, 200)); } }
