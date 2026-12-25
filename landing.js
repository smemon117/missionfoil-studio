// Landing page story. One real aircraft from the app's engine, driven by scroll position.
// story.json is written by tools/story.js, so every number and smoke line is a computed result.
(() => {
'use strict';
const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t), span = (t, a, b) => ease(clamp((t - a) / (b - a)));

/* reveals below the story */
for (const g of document.querySelectorAll('.bars, .sheet, .people, .types')) { [...g.children].forEach((c, i) => c.style.setProperty('--i', i)); new IntersectionObserver((e, o) => { if (e.some(q => q.isIntersecting)) { g.classList.add('in'); o.disconnect(); } }, { rootMargin: '0px 0px -18% 0px', threshold: .1 }).observe(g); }
// someone with a saved aircraft goes back to it
try { const s = JSON.parse(localStorage.getItem('mfstudio1')); if (s && s.S && (s.S.picked || s.S.id)) document.querySelectorAll('[data-go]').forEach(a => { a.textContent = 'Continue designing'; }); } catch (e) {}

const chapters = [...document.querySelectorAll('.ch')], stage = $('stage'), root = document.documentElement;
fetch('story.json').then(r => r.ok ? r.json() : Promise.reject()).then(D => { curve(D); try { play(D); } catch (e) { root.classList.add('nogl'); } }).catch(() => root.classList.add('nogl'));

/* endurance curve */
const CV = { x: v => 34 + (v - 9) / 13 * 376, y: m => 160 - m / 120 * 150 };
function curve(D) { const { x, y } = CV; $('curve').innerHTML = [0, 40, 80, 120].map(m => `<line x1="34" x2="410" y1="${y(m)}" y2="${y(m)}" stroke="#2b4272"/><text x="26" y="${y(m) + 4}" text-anchor="end">${m}</text>`).join('') + [10, 15, 20].map(v => `<text x="${x(v)}" y="182" text-anchor="middle">${v}</text>`).join('') + `<text x="410" y="182" text-anchor="end">m/s</text><path pathLength="1" d="M${D.curve.map(p => x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('L')}" fill="none" stroke="#8fbaff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="1"/><circle r="8" fill="#0b1a36" stroke="#ffb84d" stroke-width="4" cx="${x(10)}" cy="${y(107.1)}"/>`; }

function play(D) {
  const T = THREE, C = Core, cv = $('gl'); Stage.init(cv); Stage.theme('#41639f', '#5a9bff'); const R = Stage.R, scene = Stage.scene, cam = Stage.pc; R.setPixelRatio(Math.min(innerWidth < 960 ? 1.75 : 2, devicePixelRatio)); R.autoClear = false; Stage.gridS.visible = false; scene.fog = new T.Fog(0x14274b, 4, 11);
  // each aircraft is built once by the app's own mesh code, then kept in its own group
  const make = (s, shade) => { const ac = C.build(s), g = new T.Group(); Stage.build(ac, { shade, hide: new Set(shade === 'wire' ? ['motor'] : []), part: null }); while (Stage.craft.children.length) g.add(Stage.craft.children[0]); g.visible = false; g.props = g.children.filter(c => c.isGroup); g.ac = ac; scene.add(g); return g; };
  const plat = D.platforms.map(p => make(p.s, 'edges')), S0 = D.platforms[0].s, wide = make(D.final, 'edges'), ghost = make(S0, 'wire'), solid = make(S0, 'edges'); scene.remove(wide);
  Stage.grid.position.set(.5, 0, -.42); Stage.ground.position.set(.5, 0, -.421); Stage.grid.scale.setScalar(1.6);

  // the short and long wing share one mesh layout, so growing the span is a blend between them
  const pairs = []; { const list = g => { const o = []; g.children.forEach(c => { if (!c.isGroup) o.push(c.geometry); }); return o; }, a = list(solid), b = list(wide); a.forEach((g, i) => { for (const n of ['position', 'normal']) if (g.attributes[n] && b[i] && b[i].attributes[n].array.length === g.attributes[n].array.length) pairs.push([g.attributes[n], g.attributes[n].array.slice(), b[i].attributes[n].array]); g.computeBoundingSphere(); g.boundingSphere.radius *= 2; }); }
  let grown = -1; const grow = t => { if (t === grown) return; grown = t; for (const [at, a, b] of pairs) { const o = at.array; for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * t; at.needsUpdate = true; } };

  // wing ribs: the aerofoil itself, inside the see-through wing
  const N = 40, ribs = [], E = []; for (let i = 0; i <= 8; i++) E.push(.09 + .87 * i / 8);
  const wings = D.foils.map(f => C.build({ ...S0, foil: f.code }).wing), pts = wings.map(w => [1, -1].flatMap(sd => E.map(e => { const o = []; for (let i = 0; i <= N; i++) { const X = (1 - Math.cos(Math.PI * i / N)) / 2; o.push(C.surfPoint(w, e, X, true, sd), C.surfPoint(w, e, X, false, sd)); } return new Float32Array(o.flat()); })));
  const blue = new T.MeshBasicMaterial({ color: 0x3f86ff, side: T.DoubleSide, toneMapped: false, transparent: true, opacity: .5 }), lead = new T.MeshBasicMaterial({ color: 0x3f86ff, side: T.DoubleSide, toneMapped: false }), edge = new T.LineBasicMaterial({ color: 0xffffff, toneMapped: false });
  pts[0].forEach((p, k) => { const g = new T.BufferGeometry(), ix = [], ol = []; g.setAttribute('position', new T.BufferAttribute(p.slice(), 3)); for (let i = 0; i < N; i++) { const a = i * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); ol.push(a, a + 2, a + 1, a + 3); } g.setIndex(ix); const l = new T.BufferGeometry(); l.setAttribute('position', g.attributes.position); l.setIndex(ol); const m = new T.Mesh(g, k === 8 ? lead : blue), q = new T.LineSegments(l, edge); m.frustumCulled = q.frustumCulled = false; ghost.add(m, q); ribs.push(g.attributes.position); });
  const morph = q => { const i = Math.min(D.foils.length - 2, Math.floor(q)), t = q - i; ribs.forEach((at, k) => { const a = pts[i][k], b = pts[i + 1][k]; for (let j = 0; j < a.length; j++) at.array[j] = a[j] + (b[j] - a[j]) * t; at.needsUpdate = true; }); };

  // smoke: ribbons a fixed number of pixels wide, coloured by local speed, revealed downstream
  const smoke = (() => { const pos = [], dir = [], sd = [], sp = [], tm = [], ix = []; let n = 0, end = 0; D.lines.forEach((L, li) => { const k = L.length / 5; for (let i = 0; i < k; i++) { const a = Math.max(0, i - 1) * 5, b = Math.min(k - 1, i + 1) * 5, d = [L[b] - L[a], L[b + 1] - L[a + 1], L[b + 2] - L[a + 2]]; for (const s of [1, -1]) { pos.push(L[i * 5], L[i * 5 + 1], L[i * 5 + 2]); dir.push(...d); sd.push(s); sp.push(L[i * 5 + 3]); tm.push(L[i * 5 + 4], li * .618 % 1); } end = Math.max(end, L[i * 5 + 4]); if (i) ix.push(n - 2, n - 1, n, n - 1, n + 1, n); n += 2; } });
    const g = new T.BufferGeometry(), at = (k, a, c) => g.setAttribute(k, new T.Float32BufferAttribute(a, c)); at('position', pos, 3); at('dir', dir, 3); at('sd', sd, 1); at('sp', sp, 1); at('tm', tm, 2); g.setIndex(ix);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { px: { value: new T.Vector2(1, 1) }, w: { value: 1.6 }, head: { value: 0 }, now: { value: 0 }, op: { value: 1 } },
      vertexShader: 'attribute vec3 dir; attribute float sd, sp; attribute vec2 tm; uniform vec2 px; uniform float w; varying float vS; varying vec2 vT; void main() { vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.), b = projectionMatrix * modelViewMatrix * vec4(position + normalize(dir) * .01, 1.); vec2 d = (b.xy / b.w - a.xy / a.w) * px; d = length(d) > 1e-6 ? normalize(d) : vec2(1., 0.); a.xy += vec2(-d.y, d.x) * sd * w / px * a.w; vS = sp; vT = tm; gl_Position = a; }',
      fragmentShader: 'uniform float head, now, op; varying float vS; varying vec2 vT; vec3 k(float s) { float x = clamp((s - .6) / .8, 0., 1.); vec3 a = vec3(.17,.42,.95), b = vec3(.42,.66,1.), c = vec3(.66,.82,1.), d = vec3(1.,.8,.48), e = vec3(1.,.62,.12); return x < .28 ? mix(a, b, x / .28) : x < .5 ? mix(b, c, (x - .28) / .22) : x < .72 ? mix(c, d, (x - .5) / .22) : mix(d, e, (x - .72) / .28); } void main() { float a = smoothstep(head, head - .25, vT.x); if (a < .01) discard; float f = fract(vT.x * .8 - now * .45 + vT.y); gl_FragColor = vec4(k(vS), a * op * (.4 + .6 * smoothstep(.45, 1., f))); }' });
    const q = new T.Mesh(g, m); q.frustumCulled = false; q.visible = false; q.end = end; q.renderOrder = 3; scene.add(q); return q; })();

  // span dimension line, and the frame that sweeps along when one aircraft becomes the next
  const lineOf = (P, c) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); const l = new T.LineSegments(g, new T.LineBasicMaterial({ color: c, toneMapped: false, transparent: true })); l.frustumCulled = false; l.visible = false; scene.add(l); return l; };
  const dim = lineOf([-.16, -1, 0, -.16, 1, 0, -.2, -1, 0, -.02, -1, 0, -.2, 1, 0, -.02, 1, 0], 0xffffff), gate = lineOf([0, -1.25, -.4, 0, 1.25, -.4, 0, 1.25, -.4, 0, 1.25, .5, 0, 1.25, .5, 0, -1.25, .5, 0, -1.25, .5, 0, -1.25, -.4], 0x8fbaff);

  // camera per chapter, start and end: look-at x y z, azimuth, elevation, distance
  const K = [[[.5, 0, -.02, -.72, .36, 4.1], [.5, 0, -.02, -.95, .45, 4.3]], [[.45, 0, 0, -.55, .95, 5.3], [.45, 0, 0, -.95, .8, 5.5]], [[.42, -.72, .02, -1.42, .1, 1.05], [.42, -.72, .02, -1.2, .2, 1.15]], [[.45, 0, 0, -.5, 1.02, 4.7], [.45, 0, 0, -.3, .85, 5.4]], [[.6, 0, 0, -.9, .3, 4.5], [.6, 0, 0, -2.05, .3, 4.3]], [[.5, 0, .05, -2.5, .2, 4.9], [.5, 0, .05, -2.75, .14, 5.4]]];
  const at = (i, t) => K[i][0].map((v, k) => mix(v, K[i][1][k], t) * (k === 5 && i === 3 && mobile ? 1.22 : 1)); // the span line needs more room on a narrow screen
  let tops = [], W = 0, H = 0, vh = 0, mobile = false; const size = () => { W = stage.clientWidth; H = stage.clientHeight; mobile = innerWidth <= 960; vh = innerHeight; R.setSize(W, H, false); const y = scrollY; tops = chapters.map(c => { const r = c.getBoundingClientRect(); return [r.top + y - 60, r.height]; }); smoke.material.uniforms.px.value.set(W / 2, H / 2); smoke.material.uniforms.w.value = mobile ? 1.1 : 1.4; kick(); };
  // position in the story: chapter i with progress t while its text is held, or u on the way from i to i + 1
  const where = y => { for (let i = 0; i < tops.length; i++) { const [a, h] = tops[i], hold = Math.max(1, h - H); if (y <= a + hold || i === tops.length - 1) return [i, clamp((y - a) / hold), 0]; const n = tops[i + 1][0]; if (y < n) return [i, 1, clamp((y - a - hold) / (n - a - hold))]; } };
  const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };

  let cur = scrollY, shown = false, busy = false, prev = 0, spin = 0, drift = 0, now = 0;
  function frame(ms) {
    const dt = Math.min(.05, (ms - prev) / 1000 || 0); prev = ms; now += dt; const y = scrollY; cur = calm ? y : Math.abs(y - cur) > vh * 3 ? y : cur + (y - cur) * (1 - Math.exp(-dt * 9));
    let [i, t, u] = where(cur); if (calm) { if (u > .5) i++; t = i ? 1 : 0; u = 0; } const v = ease(u);
    // who is on stage: a, or a turning into b with the cut at c
    let a = solid, b = null, c = 0; const q = clamp((t - .06) / .9) * 4, qi = Math.min(3, Math.floor(q)), qt = span(q - qi, .35, .95);
    if (i === 0) a = plat[0]; else if (i === 1) { a = plat[qi]; if (qt > 0) { b = plat[qi + 1]; c = qt; } if (c >= 1) { a = b; b = null; } if (u > 0) { a = plat[4]; b = ghost; c = v; } } else if (i === 2) { a = ghost; if (u > 0) { b = solid; c = v; } }
    if (i === 1) { const p = D.platforms[u > 0 ? 4 : qt > .5 ? qi + 1 : qi]; put($('pName'), p.name); put($('pNote'), p.note); }
    { const E = $('pTag'), [A, B] = E.children, o = i === 0 ? span(u, .55, 1) : i === 1 ? 1 - span(u, 0, .4) : 0, k = i === 1 && u === 0 ? qi : i ? 3 : 0, w = i === 0 ? 0 : u > 0 ? 1 : clamp(mix(-.25, 1.25, qt)); E.style.opacity = o; if (o > 0) { put(A, D.platforms[k].name); put(B, D.platforms[k + 1].name); A.style.clipPath = `inset(0 0 0 ${w * 100}%)`; B.style.clipPath = `inset(0 ${(1 - w) * 100}% 0 0)`; } }
    const fq = i < 2 ? 0 : i > 2 ? 2 : clamp((t - .1) / .75) * 2, fm = Math.floor(Math.min(1.999, fq)), fe = Math.min(2, fm + span(fq - fm, .25, .9)); if (ghost === a || ghost === b) morph(fe); [...$('foils').children].forEach((r, k) => r.classList.toggle('on', k === Math.round(fe)));
    const g = i < 3 ? 0 : i > 3 ? 1 : span(t, .08, .85); grow(g); if (i === 3) { const n = g * 12, k = Math.min(11, Math.floor(n)), f = n - k, A = D.spans[k], B = D.spans[k + 1]; put($('gLd'), mix(A.ld, B.ld, f).toFixed(1)); put($('gM'), mix(A.mass, B.mass, f).toFixed(2) + ' kg'); put($('gE'), Math.round(mix(A.min, B.min, f)) + ' min'); }
    const flow = i === 4 ? 1 - v : i === 3 ? v : 0; smoke.visible = flow > .01; const U = smoke.material.uniforms; U.head.value = i === 3 ? v * smoke.end * .35 : mix(.35, 1.15, span(t, 0, .45)) * smoke.end; U.op.value = i === 4 ? flow : 1; U.now.value = calm ? 0 : now;
    { const k = i < 4 ? 0 : i === 4 ? v * .999 : 1, V = i === 5 ? mix(15, 10, span(t, .12, .85)) : 15, n = (V - 9) * 2, j = Math.min(D.curve.length - 2, Math.floor(n)), m = mix(D.curve[j][1], D.curve[j + 1][1], n - j), pa = $('curve').querySelector('path'), o = $('curve').querySelector('circle'); if (i >= 4) { pa.style.strokeDashoffset = 1 - k; o.setAttribute('cx', CV.x(V)); o.setAttribute('cy', CV.y(m)); o.style.opacity = k > .6 ? 1 : 0; put($('eMin'), String(Math.round(m))); put($('eV'), V.toFixed(1)); } }
    // camera: eased between chapters, framed beside the text on wide screens and above it on phones
    const p = u > 0 ? at(i, 1).map((w, k) => mix(w, at(i + 1, 0)[k], v)) : at(i, t), asp = W / H, fit = mobile ? Math.max(1, .82 / asp) * 1 : Math.max(1, 1.5 / asp), d = p[5] * fit, ce = Math.cos(p[4]);
    cam.aspect = asp; cam.setViewOffset(W, H, mobile ? 0 : -W * .2, mobile ? H * .2 : 0, W, H); cam.position.set(p[0] - d * ce * Math.cos(p[3]), p[1] + d * ce * Math.sin(p[3]), p[2] + d * Math.sin(p[4])); cam.lookAt(p[0], p[1], p[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); scene.fog.near = d + 1.2; scene.fog.far = d + 6;
    if (!calm) { const V = i === 5 ? mix(1, .66, span(t, .12, .85)) : 1; spin += dt * 34 * V; drift = (drift + dt * (i === 0 || i > 3 ? .55 : .12) * V) % .16; } Stage.grid.position.x = .5 + drift;
    for (const G of [...plat, solid, ghost]) { G.visible = false; } for (const G of [a, b]) if (G) G.props.forEach((m, k) => { m.rotation.z = 0; m.children[0].rotation.z = .55 + spin * (k % 2 ? -1 : 1); m.children[1].rotation.z = .55 + Math.PI + spin * (k % 2 ? -1 : 1); });
    // span label
    const da = i === 3 ? span(t, 0, .06) * (1 - v) : 0, hs = mix(.75, 1.05, g); dim.visible = da > .01; dim.material.opacity = da; dim.scale.set(1, hs, 1); const L = $('dimL'); L.style.opacity = da; if (da > .01) { const w = new T.Vector3(-.16, 0, 0).project(cam); L.style.transform = `translate(${(w.x + 1) / 2 * W}px, ${(1 - w.y) / 2 * H}px) translate(-50%, -50%)`; put(L, Math.round(hs * 2000) + ' mm'); }
    R.clear(); if (b) { const x = mix(-.35, 1.65, c); gate.position.x = x; gate.visible = true; gate.material.opacity = Math.min(1, 6 * c * (1 - c)); a.visible = true; R.clippingPlanes = [new T.Plane(new T.Vector3(1, 0, 0), -x)]; R.render(scene, cam); a.visible = gate.visible = false; b.visible = true; R.clippingPlanes = [new T.Plane(new T.Vector3(-1, 0, 0), x)]; R.render(scene, cam); b.visible = false; R.clippingPlanes = []; }
    else { a.visible = true; R.render(scene, cam); }
    if (!root.classList.contains('on')) root.classList.add('on');
    if (shown && !document.hidden && (!calm || Math.abs(scrollY - cur) > .5)) requestAnimationFrame(frame); else busy = false;
  }
  const kick = () => { if (!busy && shown && !document.hidden) { busy = true; prev = performance.now(); requestAnimationFrame(frame); } };
  new IntersectionObserver(e => { shown = e[e.length - 1].isIntersecting; kick(); }).observe(stage); new ResizeObserver(size).observe(stage); new ResizeObserver(size).observe($('text')); document.addEventListener('visibilitychange', kick); addEventListener('scroll', kick, { passive: true });
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); shown = false; root.classList.add('nogl'); }); size();
}
})();
