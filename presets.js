// Starting aircraft and body styles (millimetres, kilograms).
(function (root) {
const z7 = [0, 0, 0, 0, 0, 0, 0];
// shape multipliers at the seven body stations: width, height, centre-line lift
const STYLES = {
  tube: ['Tube', [0, .8, 1, 1, .92, .55, .22], [0, .78, 1, 1, .9, .55, .24], [-.08, -.04, 0, 0, .03, .14, .2], 2.4],
  tear: ['Teardrop', [0, .72, 1, .96, .74, .38, 0], [0, .7, 1, .95, .72, .36, 0], [0, 0, 0, 0, 0, 0, 0], 2],
  pod: ['Pod and boom', [0, .78, 1, .62, .2, .15, .12], [0, .76, 1, .66, .2, .15, .12], [-.1, -.05, 0, .1, .22, .24, .25], 2.1],
  box: ['Cargo box', [.35, .88, 1, 1, .96, .6, .25], [.3, .8, 1, 1, .94, .6, .3], [-.12, -.05, 0, 0, .03, .17, .3], 4.5],
  slim: ['Slim dart', [0, .5, .85, 1, .95, .75, .45], [0, .5, .85, 1, .95, .75, .45], [0, 0, 0, 0, 0, 0, 0], 2],
  flat: ['Flat blended', [0, .62, .95, 1, .84, .5, .12], [0, .6, 1, .92, .62, .3, .1], [0, 0, 0, 0, 0, 0, 0], 2],
  camera: ['Camera nose', [.3, .95, 1, .84, .7, .5, .3], [.3, 1, .98, .76, .62, .46, .3], [-.18, -.14, -.05, .04, .08, .12, .16], 2.8]
};
const body = (style, len, w, h) => { const s = STYLES[style]; return { style, len, sq: s[4], w: s[1].map(v => Math.round(v * w)), h: s[2].map(v => Math.round(v * h)), z: s[3].map(v => Math.round(v * h)) }; };
const wing = o => ({ span: 1500, cr: 240, ct: 160, sweep: 2, dih: 3, wash: 1, inc: 0, x: 260, z: 0, blend: 40, let: 0, ...o });
const tail = o => ({ type: 'conv', x: 930, span: 480, c: 130, taper: .7, fin: 170, inc: -1, ...o });
const flight = o => ({ v: 15, alt: 120, struct: 1.4, pay: .3, chem: 'lipo', cells: 4, mah: 5000, soc: 80, eta: 62, over: 8, hover: 15, xb: 200, xp: 300, ...o });
const off = { on: false, y: 250, x: 300, len: 700, d: 26 }, nocan = { on: false, x: 60, span: 420, c: 90, z: 0, inc: 3 };
const mk = (o) => ({ foil: '2412', foilSrc: 'ml', mission: 'Surveillance', goal: { min: 60, vs: 12, mass: 5, span: 2500, thick: 10 }, auto: '', trim: true, scale: true, weights: [.5, .25, .25], rankW: [.5, .35, .15], booms: { ...off }, canard: { ...nocan }, xwing: false, sitter: false, ...o, motor: { push: false, vt: false, dx: 0, dz: 0, y2: 0, l1: 0, l2: 0, ...o.motor } });
const CONFIGS = {
  fixed: ['Fixed wing', 'Tube body, wing and tail. The easiest to get flying.', mk({ body: body('tube', 1080, 120, 130), wing: wing({ z: 35, x: 303 }), tail: tail(), motor: { type: 'nose', d: 280, y: 200 }, flight: flight() })],
  bwb: ['Blended wing', 'Body and wing melt into one skin. Efficient, less forgiving.', mk({ body: body('flat', 640, 300, 120), wing: wing({ span: 1500, cr: 280, ct: 130, sweep: 24, dih: 1, wash: 3, inc: 0, x: 133, blend: 190, let: 90 }), tail: tail({ type: 'none' }), motor: { type: 'push', d: 250, y: 200 }, flight: flight({ xb: 250, xp: 300, struct: 1.2 }) })],
  wing: ['Flying wing', 'Swept wing with a small pod. Simple and light.', mk({ body: body('tear', 430, 110, 85), wing: wing({ span: 1400, cr: 270, ct: 150, sweep: 26, dih: 0, wash: 3, inc: 0, x: 66, blend: 45, let: 120 }), tail: tail({ type: 'none' }), motor: { type: 'push', d: 230, y: 200 }, flight: flight({ xb: 180, xp: 230, struct: .9, mah: 4000 }) })],
  boom: ['Twin boom', 'Pusher motor behind a short pod, clear view forward.', mk({ body: body('camera', 620, 150, 150), wing: wing({ span: 1800, cr: 250, ct: 170, x: 201, z: 30 }), booms: { on: true, y: 210, x: 330, len: 820, d: 24 }, tail: tail({ type: 'h', x: 1010, c: 125, fin: 150 }), motor: { type: 'push', d: 300, y: 200 }, flight: flight({ struct: 2, pay: .6, mah: 8000, cells: 6, xb: 170, xp: 110 }) })],
  glider: ['Glider', 'Long, thin wing for the longest flights.', mk({ body: body('pod', 1250, 95, 105), wing: wing({ span: 2600, cr: 210, ct: 110, x: 287, z: 28, dih: 4, sweep: 1 }), tail: tail({ type: 't', x: 1120, span: 440, c: 100, fin: 190 }), motor: { type: 'nose', d: 300, y: 200 }, flight: flight({ v: 13, struct: 1.3, pay: .1, mah: 3000, cells: 3, xb: 150, xp: 230 }) })],
  canard: ['Canard', 'Small wing in front, main wing behind.', mk({ body: body('slim', 1000, 105, 105), wing: wing({ span: 1400, cr: 250, ct: 130, sweep: 20, x: 533, inc: 0, let: 130, blend: 60 }), canard: { on: true, x: 90, span: 460, c: 100, z: 0, inc: 3 }, tail: tail({ type: 'none' }), motor: { type: 'push', d: 260, y: 200 }, flight: flight({ xb: 600, xp: 450 }) })],
  sitter: ['Tailsitter', 'Takes off standing on its tail, then tips over to fly.', mk({ sitter: true, body: body('tear', 460, 120, 100), wing: wing({ span: 1100, cr: 250, ct: 180, sweep: 12, dih: 0, wash: 1, inc: 0, x: 78, blend: 60, let: 110 }), tail: tail({ type: 'none' }), motor: { type: 'twin', d: 300, y: 270 }, flight: flight({ v: 16, struct: 1, pay: .15, mah: 4500, xb: 90, xp: 130 }) })],
  hybrid: ['Hybrid VTOL', 'Four lift props on booms, one pusher for cruise.', mk({ body: body('camera', 800, 160, 160), wing: wing({ span: 2100, cr: 280, ct: 190, x: 283, z: 45 }), booms: { on: true, y: 300, x: 60, len: 1240, d: 28 }, tail: tail({ type: 'h', x: 1120, c: 140, fin: 170 }), motor: { type: 'lift', d: 400, y: 300 }, flight: flight({ v: 20, struct: 3.6, pay: .6, mah: 16000, cells: 6, over: 14, xb: 260, xp: 130 }) })],
  xwing: ['X-wing quad', 'Four wings in an X with a motor on each. Lifts off vertically.', mk({ xwing: true, sitter: true, body: body('slim', 520, 92, 92), wing: wing({ span: 700, cr: 170, ct: 110, sweep: 10, dih: 0, wash: 0, inc: 0, x: 187, blend: 30 }), tail: tail({ type: 'none' }), motor: { type: 'quad', d: 180, y: 200 }, flight: flight({ v: 24, struct: .9, pay: .1, mah: 4000, cells: 6, hover: 20, xb: 180, xp: 100 }) })]
};
root.Presets = { STYLES, CONFIGS, body };
})(typeof self !== 'undefined' ? self : globalThis);
