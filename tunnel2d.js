// The 2D wind tunnel from MissionFoil, in a frame. It is loaded on first use, follows whatever it is told and rests when hidden.
var Tunnel2D = (host, title) => {
  const rad = 16 / 240; let f = null, ready = false, awake = false; const now = {}, q = {};
  const post = () => { if (ready) for (const k of ['load', 'shape', 'angle', 'view', 'speed', 'contrast', 'pause', 'rest']) if (q[k]) { f.contentWindow.postMessage({ mf: 1, t: k, ...q[k] }, '*'); delete q[k]; } };
  const say = (k, m) => { const s = JSON.stringify(m); if (now[k] === s) return; now[k] = s; q[k] = m; post(); };
  addEventListener('message', e => { if (f && e.source === f.contentWindow && e.data && e.data.mf && e.data.t === 'ready') { ready = true; host.classList.add('ready'); post(); } });
  const T = {
    show() { if (!f) { f = document.createElement('iframe'); f.title = title; f.src = 'tunnel.html'; f.scrolling = 'no'; f.tabIndex = -1; host.append(f); } awake = true; say('rest', { v: false }); },
    hide() { if (f && awake) { awake = false; say('rest', { v: true }); } },
    section(naca, a) { const s = 'n' + naca; if (now.what !== s) { now.what = s; now.angle = JSON.stringify({ a }); delete q.angle; delete q.shape; q.load = { naca, a }; post(); } else say('angle', { a }); },
    // the aircraft from the side, drawn about 8 units long; key changes when the shape does
    aircraft(s, a, noBody) { const k = 's' + JSON.stringify([s.body, s.wing, s.tail, s.canard, s.booms, s.foil, noBody]); if (now.what === k) return say('angle', { a });
      const raw = Core.sideView(s, 0, noBody).flat(), X = raw.map(p => p[0]), Z = raw.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), z = Math.min(8.4 / (x1 - x0), 4 / (z1 - z0)), at = [6.8, 4.5];
      const polys = Core.sideView(s, 2.2 * rad / z, noBody).map(o => o.map(p => [at[0] + (p[0] - (x0 + x1) / 2) * z, at[1] - (p[1] - (z0 + z1) / 2) * z])); now.what = k; now.angle = JSON.stringify({ a }); delete q.angle; delete q.load; q.shape = { polys, at, a }; post(); },
    view: v => say('view', { v }), speed: v => say('speed', { v }), contrast: v => say('contrast', { v }), pause: v => say('pause', { v }),
    restart() { if (ready) f.contentWindow.postMessage({ mf: 1, t: 'restart' }, '*'); }
  }; return T;
};
// the same eight views as MissionFoil; the last three use Schroeder's lattice Boltzmann solver, the rest a Navier-Stokes grid solver
Tunnel2D.VIEWS = [['smoke', 'Smoke and lines'], ['pressure', 'Static pressure'], ['velocity', 'Velocity'], ['vorticity', 'Vorticity'], ['particles', 'Particles'], ['schroeder_curl', 'Schroeder curl'], ['schroeder_flowlines', 'Schroeder flowlines'], ['schroeder_speed', 'Schroeder speed']];
Tunnel2D.isLBM = v => v.startsWith('schroeder');
