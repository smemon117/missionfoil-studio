/* Design report: every calculation with its formula, used by guide.js. No DOM */
(function (root) {
'use strict';
const C = root.Core, PI = Math.PI, RAD = PI / 180, G = 9.80665;
const n = (v, d = 0) => isFinite(v) ? v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1') : '–', esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sb = (a, b) => `${a}<sub>${b}</sub>`;
// sections of rows: name, formula, numbers put in, result, unit, decimals, the formula worked out again here (compared with the engine in tests)
function steps(S, r) {
  const c = r.cr, f = S.flight, ac = r.ac, ch = C.CHEM[f.chem], q = c.q, A = ac.S, rho = r.air.rho, V = f.v, T = 288.15 - .0065 * f.alt, D = C.drive(S), use = f.soc / 100 * (r.hover ? 1 - f.hover / 100 : 1), E = r.wh * use, cruise = ac.props.filter(p => !p.up), disc = cruise.length ? PI * cruise[0].D ** 2 / 4 : 0;
  const main = ac.main, ReL = rho * V * main.L / r.air.mu, F = Math.max(2.5, main.fine), ff = 1 + 60 / F ** 3 + F / 400, foil = C.rank(S, S.foil).find(o => o.code === S.foil), W = S.rankW, sw = r.sw, ld = sw.reduce((a, b) => b.LD > a.LD ? b : a), mis = C.MISSIONS[S.mission];
  const L = [
    ['Atmosphere', [
      ['Air temperature', 'T = 288.15 − 0.0065 h', `288.15 − 0.0065 × ${n(f.alt)}`, T, 'K', 2, T],
      ['Air density', `ρ = 1.225 (T / 288.15)<sup>4.256</sup>`, `1.225 × (${n(T, 2)} / 288.15)<sup>4.256</sup>`, rho, 'kg/m³', 4, 1.225 * (T / 288.15) ** 4.2559],
      ['Air viscosity', 'μ = 1.458×10<sup>−6</sup> T<sup>1.5</sup> / (T + 110.4)', `T = ${n(T, 2)} K`, r.air.mu * 1e6, '×10<sup>−6</sup> Pa s', 2, 1.458 * T ** 1.5 / (T + 110.4)]]],
    ['Mass and battery', [
      ['Pack voltage', `U = ${sb('N', 's')} ${sb('U', 'cell')}`, `${f.cells} × ${ch[1]}`, r.volt, 'V', 1, f.cells * ch[1]],
      ['Pack energy', `${sb('E', 'pack')} = U Q`, `${n(r.volt, 1)} × ${n(f.mah / 1000, 2)}`, r.wh, 'Wh', 1, r.volt * f.mah / 1000],
      ['Battery mass', `${sb('m', 'b')} = ${sb('E', 'pack')} / e`, `${n(r.wh, 1)} / ${ch[2]} (${ch[0]})`, r.mb, 'kg', 3, r.wh / ch[2]],
      ['Take-off mass', `m = ${sb('m', 's')} + ${sb('m', 'p')} + ${sb('m', 'b')}`, `${n(f.struct, 3)} + ${n(f.pay, 3)} + ${n(r.mb, 3)}`, r.mass, 'kg', 3, f.struct + f.pay + r.mb],
      ['Weight', 'W = m g', `${n(r.mass, 3)} × 9.807`, r.W, 'N', 2, r.mass * G]]],
    ['Wing geometry', [
      ['Wing area', `S = Σ c Δy`, 'strips along the span, projected flat', A, 'm²', 4, A],
      ['Aspect ratio', 'AR = b² / S', `${n(ac.span, 3)}² / ${n(A, 4)}`, ac.AR, '', 2, ac.span ** 2 / A],
      ['Mean aerodynamic chord', 'c̄ = (1/S) ∫ c² dy', 'same strips', ac.mac * 1000, 'mm', 0, ac.mac * 1000],
      ['Wing loading', 'W/S = m / S', `${n(r.mass, 3)} / ${n(A, 4)}`, r.wl, 'kg/m²', 2, r.mass / A]]],
    ['Lift at cruise', [
      ['Dynamic pressure', 'q = ½ ρ V²', `½ × ${n(rho, 4)} × ${n(V, 1)}²`, q, 'Pa', 1, .5 * rho * V * V],
      ['Lift coefficient', `${sb('C', 'L')} = W / (q S)`, `${n(r.W, 2)} / (${n(q, 1)} × ${n(A, 4)})`, c.CL, '', 3, r.W / q / A],
      ['Reynolds number', 'Re = ρ V c̄ / μ', `${n(rho, 4)} × ${n(V, 1)} × ${n(ac.mac, 4)} / ${n(r.air.mu * 1e6, 2)}×10<sup>−6</sup>`, c.Re / 1000, 'thousand', 0, rho * V * ac.mac / r.air.mu / 1000],
      ['Body angle', `α = (${sb('C', 'L')} − ${sb('C', 'L0')}) / ${sb('C', 'Lα')}`, `(${n(c.CL, 3)} − ${n(r.CL0, 3)}) / ${n(r.CLa, 4)}`, c.al, '°', 2, (c.CL - r.CL0) / r.CLa]]],
    ['Stall', [
      ['Stall angle', `first strip where ${sb('c', 'l')} = ${sb('c', 'l,max')}`, `vortex lattice, NACA ${S.foil}`, r.aS, '°', 1, r.aS],
      ['Maximum lift coefficient', `${sb('C', 'L,max')} = ${sb('C', 'L0')} + ${sb('C', 'Lα')} ${sb('α', 'stall')}`, `${n(r.CL0, 3)} + ${n(r.CLa, 4)} × ${n(r.aS, 2)}`, r.CLm, '', 3, Math.max(.2, r.CL0 + r.CLa * r.aS)],
      ['Stall speed', `${sb('V', 's')} = √(2 W / (ρ S ${sb('C', 'L,max')}))`, `√(2 × ${n(r.W, 2)} / (${n(rho, 4)} × ${n(A, 4)} × ${n(r.CLm, 3)}))`, r.Vs, 'm/s', 2, Math.sqrt(2 * r.W / (rho * A * r.CLm))],
      ['Speed margin over stall', `V / ${sb('V', 's')} − 1`, `${n(V, 1)} / ${n(r.Vs, 2)} − 1`, (V / r.Vs - 1) * 100, '%', 0, (V / r.Vs - 1) * 100]]],
    ['Drag at cruise', [
      ['Profile drag', `${sb('C', 'Dp')} = Σ (${sb('S', 'i')} / S) ${sb('c', 'd')}(${sb('c', 'l')}, Re)`, `${ac.surfs.length} surfaces, ${S.foilSrc === 'lib' && C.hasLib(S.foil) ? 'XFOIL library' : 'aerofoil predictor'}`, c.prof, '', 4, c.prof],
      ['Skin friction, fuselage', `${sb('C', 'f')} = 0.455 / (log<sub>10</sub> ${sb('Re', 'L')})<sup>2.58</sup>`, `${sb('Re', 'L')} = ${n(ReL / 1000)} thousand`, C.cf(ReL) * 1000, '×10<sup>−3</sup>', 2, 455 / Math.log10(Math.max(1e5, ReL)) ** 2.58],
      ['Form factor, fuselage', 'FF = 1 + 60 / F³ + F / 400', `F = length / diameter = ${n(F, 2)}`, ff, '', 3, 1 + 60 / F ** 3 + F / 400],
      ['Body and fittings drag', `${sb('C', 'D0')} = 1.1 (Σ ${sb('S', 'wet')} ${sb('C', 'f')} FF + ${ac.props.some(p => p.up) ? '0.0042' : '0.0012'} (m / 2.5)<sup>2/3</sup>) / S`, `${ac.bodies.length} ${ac.bodies.length === 1 ? 'body' : 'bodies'}`, c.par, '', 4, 1.1 * (ac.bodies.reduce((a, b) => { const k = Math.max(2.5, b.fine); return a + b.wet * C.cf(rho * V * b.L / r.air.mu) * (1 + 60 / k ** 3 + k / 400); }, 0) + (ac.props.some(p => p.up) ? .0042 : .0012) * (r.mass / 2.5) ** (2 / 3)) / A],
      ['Induced drag, trimmed', `${sb('C', 'Di')} = ${sb('D', 'i')} / (0.92 q S)`, 'vortex lattice; 0.92 allows for viscous losses', c.ind, '', 4, c.ind],
      ['Span efficiency', `e = ${sb('C', 'L')}² / (π AR ${sb('C', 'Di')})`, `${n(c.CL, 3)}² / (π × ${n(ac.AR, 2)} × ${n(c.ind, 4)})`, c.CL ** 2 / (PI * ac.AR * c.ind), '', 2, c.CL ** 2 / (PI * ac.AR * c.ind)],
      ...(c.slip ? [['Slipstream drag', `${sb('C', 'Ds')} = Σ (T / (q ${sb('A', 'disc')})) ${sb('C', 'D,washed')}`, `${cruise.length} × ${n(disc, 4)} m² disc, momentum theory`, c.slip, '', 4, c.slip]] : []),
      ['Total drag coefficient', `${sb('C', 'D')} = ${sb('C', 'Dp')} + ${sb('C', 'D0')} + ${sb('C', 'Di')}${c.slip ? ` + ${sb('C', 'Ds')}` : ''}`, `${n(c.prof, 4)} + ${n(c.par, 4)} + ${n(c.ind, 4)}${c.slip ? ` + ${n(c.slip, 4)}` : ''}`, c.CD, '', 4, c.prof + c.par + c.ind + c.slip],
      ['Drag, equal to thrust', `D = q S ${sb('C', 'D')}`, `${n(q, 1)} × ${n(A, 4)} × ${n(c.CD, 4)}`, c.D, 'N', 2, q * A * c.CD],
      ['Lift-to-drag', `L/D = ${sb('C', 'L')} / ${sb('C', 'D')}`, `${n(c.CL, 3)} / ${n(c.CD, 4)}`, c.LD, '', 1, c.CL / c.CD],
      ['Thrust-to-weight', 'T/W = D / W', `${n(c.D, 2)} / ${n(r.W, 2)}`, c.D / r.W, '', 3, c.D / r.W]]],
    ['Power, endurance and range', [
      ['Thrust power', `${sb('P', 'T')} = D V`, `${n(c.D, 2)} × ${n(V, 1)}`, c.D * V, 'W', 1, c.D * V],
      ['Drive efficiency', D.push ? 'η = entered value × (1 − 0.03)' : 'η = entered value', D.push ? `${n(f.eta / 100, 2)} × 0.97, propeller in the wake` : 'motor, controller and propeller', c.eta * 100, '%', 1, f.eta * (D.push ? .97 : 1)],
      ['Electrical power', `P = D V / η + ${sb('P', 'avionics')}`, `${n(c.D * V, 1)} / ${n(c.eta, 3)} + ${n(f.over)}`, c.P, 'W', 1, c.D * V / c.eta + f.over],
      ['Current', 'I = P / U', `${n(c.P, 1)} / ${n(r.volt, 1)}`, r.amp, 'A', 2, c.P / r.volt],
      ['Discharge rate', 'I / Q', `${n(r.amp, 2)} / ${n(f.mah / 1000, 2)}`, r.crate, 'C', 2, r.amp / (f.mah / 1000)],
      ['Usable energy', r.hover ? `E = ${sb('E', 'pack')} × usable × (1 − hover)` : `E = ${sb('E', 'pack')} × usable`, `${n(r.wh, 1)} × ${n(f.soc / 100, 2)}${r.hover ? ` × ${n(1 - f.hover / 100, 2)}` : ''}`, E, 'Wh', 1, r.wh * use],
      ['Endurance', 't = 60 E / P', `60 × ${n(E, 1)} / ${n(c.P, 1)}`, r.ok ? r.min : NaN, 'min', 1, r.ok ? 60 * E / c.P : NaN],
      ['Range, still air', 'R = 0.06 V t', `0.06 × ${n(V, 1)} × ${n(r.min, 1)}`, r.ok ? r.km : NaN, 'km', 1, r.ok ? .06 * V * r.min : NaN],
      ['Best endurance speed', 'V where P is least', 'speed sweep', r.bE.V, 'm/s', 1, r.bE.V],
      ['Best range speed', 'V where P / V is least', 'speed sweep', r.bR.V, 'm/s', 1, r.bR.V],
      ['Highest lift-to-drag', '(L/D)<sub>max</sub>', `at ${n(ld.V, 1)} m/s, speed sweep`, ld.LD, '', 1, ld.LD]]],
    ...(r.hover ? [['Hover', (() => { const Ad = ac.props.filter(p => p.lift).reduce((a, p) => a + PI * p.D ** 2 / 4, 0); return [
      ['Lift disc area', 'A = N π d² / 4', `${ac.props.filter(p => p.lift).length} × π × ${n(S.motor.d / 1000, 3)}² / 4`, Ad, 'm²', 4, Ad],
      ['Hover power', `${sb('P', 'h')} = W<sup>3/2</sup> / (0.6 √(2 ρ A)) + ${sb('P', 'avionics')}`, `${n(r.W, 2)}<sup>3/2</sup> / (0.6 × √(2 × ${n(rho, 4)} × ${n(Ad, 4)})) + ${n(f.over)}`, r.hover.P, 'W', 0, r.W ** 1.5 / (.6 * Math.sqrt(2 * rho * Ad)) + f.over],
      ['Hover time', `${sb('t', 'h')} = 60 ${sb('E', 'pack')} × usable × hover / ${sb('P', 'h')}`, `60 × ${n(r.wh, 1)} × ${n(f.soc / 100, 2)} × ${n(f.hover / 100, 2)} / ${n(r.hover.P)}`, r.hover.min, 'min', 1, 60 * r.wh * f.soc / 100 * f.hover / 100 / r.hover.P]]; })()]] : []),
    ['Balance and stability', [
      ['Centre of gravity', `${sb('x', 'cg')} = (${sb('m', 's')} ${sb('x', 's')} + ${sb('m', 'p')} ${sb('x', 'p')} + ${sb('m', 'b')} ${sb('x', 'b')}) / m`, `(${n(f.struct, 2)} × ${n(r.xs * 1000)} + ${n(f.pay, 2)} × ${n(f.xp)} + ${n(r.mb, 3)} × ${n(f.xb)}) / ${n(r.mass, 3)}`, r.xcg * 1000, 'mm', 0, (f.struct * r.xs * 1000 + f.pay * f.xp + r.mb * f.xb) / r.mass],
      ['Neutral point', `${sb('x', 'np')} = −(dM/dα) / (dL/dα)`, 'vortex lattice, plus the fuselage moment 2 q × volume', r.xnp * 1000, 'mm', 0, r.xnp * 1000],
      ['Static margin', `SM = (${sb('x', 'np')} − ${sb('x', 'cg')}) / c̄`, `(${n(r.xnp * 1000)} − ${n(r.xcg * 1000)}) / ${n(ac.mac * 1000)}`, r.SM, '%', 1, (r.xnp - r.xcg) / ac.mac * 100],
      ...(r.trim.cT ? [['Moment of the raised propeller', `${sb('C', 'm,T')} = −${sb('C', 'D')} ${sb('z', 'T')} / c`, 'thrust equals drag; height from the standard mount', r.trim.cT, '', 4, r.trim.cT]] : []),
      ['Trim deflection', `δ where ${sb('C', 'm')} = 0 and L = W`, { tail: 'tail incidence or elevator', canard: 'front wing', elevon: 'elevons' }[r.trim.part], r.trim.d, '°', 1, r.trim.d]]],
    ['Aerofoil score', [
      ['Section pitching moment', `${sb('C', 'm,c/4')} = (π/4)(${sb('A', '2')} − ${sb('A', '1')})`, `thin aerofoil theory, NACA ${S.foil}`, foil.cm, '', 3, C.cm0(S.foil)],
      ['Endurance score', `${sb('s', 'e')} = 200 t / ${sb('t', 'best')} − 100`, `200 × ${n(foil.min, 1)} / ${n(foil.top, 1)} − 100, kept within 0 to 100`, foil.eff, '', 0, Math.max(0, Math.min(100, 200 * foil.min / foil.top - 100))],
      ['Stability score', `${sb('s', 's')} = 40 moment + 35 stall margin + 25 gentle stall`, `${sb('C', 'm')} ${n(foil.cm, 3)}, ${n(foil.gap, 1)}° left, ${isFinite(foil.drop) ? n(Math.max(0, foil.drop * 100)) + '% lift lost' : 'stall shape unknown'}`, foil.stab, '', 0, foil.stab],
      ['Stall speed score', `${sb('s', 'v')} = 100 (1.4 − ${sb('V', 's')} / ${sb('V', 's,best')}) / 0.4`, `100 × (1.4 − ${n(foil.vs, 2)} / ${n(foil.low, 2)}) / 0.4, kept within 0 to 100`, foil.slow, '', 0, Math.max(0, Math.min(100, 250 * (1.4 - foil.vs / foil.low)))],
      ['Overall score', `s = ${sb('w', 'e')} ${sb('s', 'e')} + ${sb('w', 's')} ${sb('s', 's')} + ${sb('w', 'v')} ${sb('s', 'v')}`, `${W.map((w, i) => `${n(w, 2)} × ${n([foil.eff, foil.stab, foil.slow][i])}`).join(' + ')}`, foil.score, '', 0, W[0] * foil.eff + W[1] * foil.stab + W[2] * foil.slow]]]
  ];
  return L;
}
// static chart for print
function plot(title, xl, yl, pts, dot, o = {}) {
  pts = pts.filter(p => isFinite(p[0]) && isFinite(p[1])); if (pts.length < 2) return ''; const X = pts.map(p => p[0]), Y = pts.map(p => p[1]), st = v => { const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10); }, lim = (v, z) => { const a = z ? Math.min(0, ...v) : Math.min(...v), b = Math.max(...v), s = st((b - a || 1) / 4); return [Math.floor(a / s + 1e-9) * s, Math.ceil(b / s - 1e-9) * s, s]; };
  const [x0, x1, sx] = lim(X, 0), [y0, y1, sy] = lim(o.hl ? [...Y, o.hl[0]] : Y, !o.free), W = 360, H = 200, l = 40, b = 34, px = x => l + (x - x0) / (x1 - x0) * (W - l - 12), py = y => H - b - (y - y0) / (y1 - y0) * (H - b - 12), dg = s => Math.max(0, -Math.floor(Math.log10(s) + 1e-9)); let g = '';
  for (let v = y0; v <= y1 + sy / 100; v += sy) g += `<path d="M${l} ${py(v)}H${W - 12}" class="g"/><text x="${l - 5}" y="${py(v) + 3}" text-anchor="end">${n(v, dg(sy))}</text>`; for (let v = x0; v <= x1 + sx / 100; v += sx) g += `<text x="${px(v)}" y="${H - b + 13}" text-anchor="middle">${n(v, dg(sx))}</text>`;
  let t = ''; if (o.hl) { g += `<path class="r" d="M${l} ${py(o.hl[0])}H${W - 12}"/>`; t += `<text class="k" x="${l + 6}" y="${py(o.hl[0]) + (pts[0][1] > o.hl[0] ? 12 : -4)}">${o.hl[1]}</text>`; } if (o.vl && o.vl[0] >= x0 && o.vl[0] <= x1) { const e = px(o.vl[0]) > W - 100; g += `<path class="r" d="M${px(o.vl[0])} 12V${H - b}"/>`; t += `<text class="k" x="${px(o.vl[0]) + (e ? -5 : 5)}" y="${H - b - 6}" text-anchor="${e ? 'end' : 'start'}">${o.vl[1]}</text>`; }
  if (dot && dot.every(isFinite) && o.dt) { const e = px(dot[0]) > W - 100; t += `<text class="k v" x="${px(dot[0]) + (e ? -9 : 9)}" y="${Math.max(py(dot[1]) - 8, 20)}" text-anchor="${e ? 'end' : 'start'}">${o.dt}</text>`; }
  return `<figure><figcaption>${title}<span>${yl}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">${g}<text x="${W - 12}" y="${H - 5}" text-anchor="end">${xl}</text><path class="l" d="M${pts.map(p => px(p[0]).toFixed(1) + ' ' + py(p[1]).toFixed(1)).join('L')}"/>${dot && dot.every(isFinite) ? `<circle cx="${px(dot[0])}" cy="${py(dot[1])}" r="4.5"/>` : ''}${t}</svg></figure>`;
}
// S design, r its analysis, o: plan (svg), kind (platform name), date, tun (wind tunnel rows or null)
function html(S, r, o) {
  const L = steps(S, r), c = r.cr, f = S.flight, g = S.goal, D = C.drive(S), cruise = r.ac.props.find(q => !q.up), p = C.polar(S.foil, c.Re, S.foilSrc), al = C.aAtCl(p, Math.min(c.CL, p.clmax)), sw = r.sw.filter(q => q.V >= r.Vs), end = q => r.wh * f.soc / 100 * (r.hover ? 1 - f.hover / 100 : 1) / q.P * 60, one = p.aoa.map((a, i) => i).filter(i => p.aoa[i] <= Math.min(20, p.stall + 3) && p.cd[i] < .08);
  const tile = (l, v, u) => `<div><small>${l}</small><b>${v}</b><span>${u}</span></div>`, lim = [['Endurance', 'at least', g.min, r.ok ? r.min : 0, 'min', 0, 1], ['Stall speed', 'at most', g.vs, r.Vs, 'm/s', 1, -1], ['Take-off mass', 'at most', g.mass, r.mass, 'kg', 2, -1], ['Span', 'at most', g.span, r.ac.span * 1000, 'mm', 0, -1]], sh = [['Structure and electronics', f.struct, '#6b7890'], ['Payload', f.pay, '#b26a00'], ['Battery', r.mb, '#1d5fe0']];
  let k = 1; const h = t => `<h2>${k++}. ${t}</h2>`, two = R => `<table>${R.map(q => `<tr><td>${q[0]}</td><td>${q[1]}</td></tr>`).join('')}</table>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(S.name)} design report</title><style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:13px/1.45 B612,"Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#0f1d38;max-width:860px;margin:0 auto;padding:24px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #1d5fe0;padding-bottom:10px}h1{font-size:24px;line-height:1.2;margin:0}header p,.s{margin:2px 0 0;color:#51607b}h2{font-size:15px;margin:24px 0 6px;break-after:avoid}
table{width:100%;border-collapse:collapse}td,th{padding:5px 8px 5px 0;border-bottom:1px solid #d9dfe9;text-align:left;vertical-align:top}th{color:#51607b;font-weight:400;font-size:12px}td:last-child,th:last-child{text-align:right;padding-right:0;white-space:nowrap}tr{break-inside:avoid}.c td:nth-child(1){width:23%}.c td:nth-child(2){width:33%}.c td:nth-child(3){color:#51607b}.c td:last-child{font-weight:700}sub,sup{font-size:10px;line-height:0}
.t{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}.t div{border:1px solid #bcd0f7;border-radius:8px;padding:10px;text-align:center}.t small,.t span{display:block;color:#51607b;font-size:12px}.t b{display:block;font-size:22px;color:#174fbd;line-height:1.3}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}figure{margin:8px 0;break-inside:avoid}figcaption{display:flex;justify-content:space-between;font-weight:700}figcaption span{font-weight:400;color:#51607b}figure svg{width:100%;display:block}figure text{font-size:10px;fill:#51607b}.g{stroke:#d9dfe9}.l{fill:none;stroke:#1d5fe0;stroke-width:2}.r{fill:none;stroke:#51607b;stroke-width:1.5;stroke-dasharray:6 4}figure .k{paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round}figure .v{fill:#0f1d38;font-weight:700}figure circle{fill:#1d5fe0;stroke:#fff;stroke-width:2}
.p svg{width:100%;height:190px;fill:#8d9cb6;--acc:#1d5fe0;margin-top:12px}.m{display:flex;gap:2px;height:16px;margin:8px 0}.m i{border-radius:2px}.g{color:#17734a}.w{color:#8c5300}.x{color:#b3261e}td.g,td.w,td.x{stroke:none}ul{margin:4px 0;padding-left:18px}@media(max-width:600px){body{padding:16px}.t{grid-template-columns:1fr 1fr}.g2{grid-template-columns:1fr}.c td:nth-child(3),.c th:nth-child(3){display:none}}</style></head><body>
<header><div><h1>${esc(S.name)}</h1><p>Design report. ${o.kind}, NACA ${S.foil}, ${S.mission.toLowerCase()} mission</p></div><p>${o.date || ''}</p></header>
<div class="p">${o.plan || ''}</div><div class="t">${tile('Endurance', r.ok ? n(r.min) : 'None', 'min')}${tile('Range', r.ok ? n(r.km) : 'None', 'km')}${tile('Take-off mass', n(r.mass, 2), 'kg')}${tile('Lift-to-drag', n(c.LD, 1), 'at cruise')}</div>
${h('Requirements')}<table><tr><th>Requirement</th><th>Limit</th><th>Design</th><th>Result</th></tr>${lim.map(q => { const ok = (q[3] - q[2]) * q[6] >= -1e-6; return `<tr><td>${q[0]}</td><td>${q[1]} ${n(q[2], q[5])} ${q[4]}</td><td>${n(q[3], q[5])} ${q[4]}</td><td class="${ok ? 'g' : 'x'}">${ok ? 'Met' : 'Not met'}</td></tr>`; }).join('')}</table>
${h('Design inputs')}<div class="g2">${two([['Platform', o.kind], ['Cruise speed', n(f.v, 1) + ' m/s'], ['Altitude', n(f.alt) + ' m'], ['Span', n(r.ac.span * 1000) + ' mm'], ['Root and tip chord', `${n(S.wing.cr)} and ${n(S.wing.ct)} mm`], ['Sweep, dihedral, washout', `${n(S.wing.sweep, 1)}°, ${n(S.wing.dih, 1)}°, ${n(S.wing.wash, 1)}°`], ['Fuselage length', n(S.body.len) + ' mm']])}${two([['Battery', `${C.CHEM[f.chem][0]}, ${f.cells}S, ${n(f.mah)} mAh`], ['Usable charge', n(f.soc) + ' %'], ['Motors', `${{ 1: 'Single', 2: 'Twin', 4: 'Four' }[D.n]}, ${D.push ? 'pusher' : 'puller'}${D.lift ? ', plus four lift' : ''}`], ['Propeller diameter', n(S.motor.d) + ' mm'], ['Propeller position', `${n(cruise.x * 1000)} mm from nose, ${n(cruise.z * 1000)} mm high${D.n > 1 ? `, ${n(Math.abs(cruise.y) * 1000)} mm from centre` : ''}`], ['Drive efficiency', n(f.eta) + ' %'], ['Avionics load', n(f.over) + ' W'], ['Polar data', p.lib ? 'XFOIL library' : 'Aerofoil predictor']])}</div>
<div class="m">${sh.map(q => `<i style="width:${q[1] / r.mass * 100}%;background:${q[2]}"></i>`).join('')}</div><p class="s">${sh.map(q => `${q[0]} ${n(q[1], 2)} kg (${n(q[1] / r.mass * 100)}%)`).join(', ')}</p>
${L.map(([t, R]) => `${h(t)}<table class="c"><tr><th>Quantity</th><th>Formula</th><th>With this design</th><th>Result</th></tr>${R.map(q => `<tr><td>${q[0]}</td><td>${q[1]}</td><td>${q[2]}</td><td>${n(q[3], q[5])} ${isFinite(q[3]) ? q[4] : ''}</td></tr>`).join('')}</table>`).join('')}
${h('Wind tunnel')}${o.tun ? `<table><tr><th>Angle</th><th>Sideslip</th><th>Speed</th><th>C<sub>L</sub></th><th>C<sub>D</sub></th><th>Lift</th><th>Drag</th><th>L/D</th><th>Solver</th></tr>${o.tun.map(q => `<tr><td>${n(q.a, 1)}°${q.st ? ', stalled' : ''}</td><td>${n(q.b)}°</td><td>${n(q.V, 1)} m/s</td><td>${n(q.CL, 3)}</td><td>${n(q.CD, 4)}</td><td>${n(q.L, 1)} N</td><td>${n(q.D, 2)} N</td><td>${n(q.LD, 1)}</td><td>${esc(q.src)}</td></tr>`).join('')}</table><p class="s">Conditions solved in the wind tunnel for this exact design. Take-off weight is ${n(r.W, 1)} N.</p>` : '<p class="s">Not run for this version of the design. Open the Wind tunnel step to add results here.</p>'}
${h('Charts')}<div class="g2">${plot('Endurance against speed', 'Speed, m/s', 'min', sw.map(q => [q.V, end(q)]), r.ok ? [f.v, r.min] : null, { hl: [g.min, `Required ${n(g.min)} min`], vl: [r.Vs, `Stall ${n(r.Vs, 1)} m/s`], dt: `Cruise ${n(r.min)} min` })}${plot('Power required', 'Speed, m/s', 'W', sw.map(q => [q.V, q.P]), r.ok ? [f.v, c.P] : null, { vl: [r.Vs, `Stall ${n(r.Vs, 1)} m/s`], dt: `Cruise ${n(c.P)} W` })}${plot('Lift curve, section', 'Angle of attack, °', 'Cl', p.aoa.map((a, i) => [a, p.cl[i]]), [al, C.at(p.aoa, p.cl, al)], { vl: [p.stall, `Stall ${n(p.stall, 1)}°`], dt: `Cruise Cl ${n(C.at(p.aoa, p.cl, al), 2)}` })}${plot('Drag polar, section', 'Cd', 'Cl', one.map(i => [p.cd[i], p.cl[i]]), [C.cdAtCl(p, c.CL), C.at(p.aoa, p.cl, al)], { dt: `Cruise Cd ${n(C.cdAtCl(p, c.CL), 4)}` })}</div>
${h('Design checks')}<table>${C.checks(S, r).map(q => `<tr><td>${q[1]}</td><td>${q[2]}</td><td class="${q[0]}">${{ g: 'Pass', w: 'Caution', x: 'Fail' }[q[0]]}</td></tr>`).join('')}</table>
${h('Method and limits')}<ul><li>Lift, induced drag, neutral point and trim: vortex lattice with trailing wakes.</li><li>Profile drag and maximum lift: NACA 4-digit polars from XFOIL, read directly or through the MissionFoil predictor, for Reynolds 200 to 600 thousand.</li><li>Hover efficiency of 0.6 and the 3% wake loss of pushers are assumed values.</li><li>Still air, steady level flight. Climb, wind, gusts and battery ageing are not included.</li><li>Conceptual-design estimates. Verify before building or flying.</li></ul><p class="s">Made with MissionFoil Studio.</p></body></html>`;
}
root.Report = { steps, html };
})(typeof self !== 'undefined' ? self : globalThis);
