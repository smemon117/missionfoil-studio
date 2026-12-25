// The 2D wind tunnel from MissionFoil, in a frame. It is loaded on first use, follows whatever it is told and rests when hidden.
// on.place is told when the user moves, sizes or turns the body in the picture; o is { lim: [smallest, largest size], wheel: true to zoom with the wheel }
var Tunnel2D = (host, title, o = {}) => {
  const rad = 16 / 240; let f = null, ready = false, awake = false; const now = {}, q = {};
  const post = () => { if (ready) for (const k of ['setup', 'load', 'shape', 'place', 'angle', 'view', 'speed', 'contrast', 'pause', 'rest']) if (q[k]) { f.contentWindow.postMessage({ mf: 1, t: k, ...q[k] }, '*'); delete q[k]; } };
  const say = (k, m) => { const s = JSON.stringify(m); if (now[k] === s) return; now[k] = s; q[k] = m; post(); };
  addEventListener('message', e => { if (f && e.source === f.contentWindow && e.data && e.data.mf && e.data.t === 'ready') { ready = true; host.classList.add('ready'); post(); }
    if (f && e.source === f.contentWindow && e.data && e.data.mf && e.data.t === 'placed') { const { k, x, y, a, end } = e.data; now.place = JSON.stringify({ k, x, y }); now.angle = JSON.stringify({ a }); if (o.placed) o.placed({ k, x, y }, a, end); } });
  const T = {
    show() { if (!f) { f = document.createElement('iframe'); f.title = title; f.src = 'tunnel.html'; f.scrolling = 'no'; f.tabIndex = -1; host.append(f); say('setup', { lim: o.lim || [.6, 2], wheel: !!o.wheel }); } awake = true; say('rest', { v: false }); },
    hide() { if (f && awake) { awake = false; say('rest', { v: true }); } },
    section(naca, a) { const s = 'n' + naca; if (now.what !== s) { now.what = s; now.angle = JSON.stringify({ a }); delete q.angle; delete q.shape; q.load = { naca, a }; post(); } else say('angle', { a }); },
    // the aircraft from the side, drawn about 8 units long; key changes when the shape does
    aircraft(s, a, noBody, size = 1) { const k = 's' + JSON.stringify([s.body, s.wing, s.tail, s.canard, s.booms, s.foil, noBody]), thin = Math.min(1, size); if (now.what === k && now.thin === thin) return say('angle', { a });
      const raw = Core.sideView(s, 0, noBody).flat(), X = raw.map(p => p[0]), Z = raw.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), z = Math.min(8.4 / (x1 - x0), 4 / (z1 - z0)), at = [6.8, 4.5];
      const polys = Core.sideView(s, 2.2 * rad / z / thin, noBody).map(o => o.map(p => [at[0] + (p[0] - (x0 + x1) / 2) * z, at[1] - (p[1] - (z0 + z1) / 2) * z])); const keep = now.what === k && !(q.shape && !q.shape.keep); now.what = k; now.thin = thin; now.angle = JSON.stringify({ a }); delete q.angle; delete q.load; q.shape = { polys, at, a, keep, span: (x1 - x0) * z }; post(); },
    // k is the size against the standard one, x and y the shift from the standard place in tunnel units, y down
    place: p => say('place', { k: p.k, x: p.x, y: p.y }),
    view: v => say('view', { v }), speed: v => say('speed', { v }), contrast: v => say('contrast', { v }), pause: v => say('pause', { v }),
    restart() { if (ready) f.contentWindow.postMessage({ mf: 1, t: 'restart' }, '*'); }
  }; return T;
};
// the same eight views as MissionFoil; the last three use Schroeder's lattice Boltzmann solver, the rest a Navier-Stokes grid solver
Tunnel2D.VIEWS = [['smoke', 'Smoke and lines'], ['pressure', 'Static pressure'], ['velocity', 'Velocity'], ['vorticity', 'Vorticity'], ['particles', 'Particles'], ['schroeder_curl', 'Schroeder curl'], ['schroeder_flowlines', 'Schroeder flowlines'], ['schroeder_speed', 'Schroeder speed']];
// where a body sits in the tunnel: MissionFoil's standard size and place until the user changes it
Tunnel2D.HOME = { k: 1, x: 0, y: 0 };
// the buttons for the views, the same in both tunnels
Tunnel2D.strip = (on, attr) => [['Grid solver', 0, 5], ['Schroeder solver', 5, 8]].map(([n, a, b]) => `<span class="vg" role="group" aria-label="${n}"><small>${n}</small>${Tunnel2D.VIEWS.slice(a, b).map(([k, t]) => `<button ${attr(k)} aria-pressed="${k === on}">${t.replace(/^Schroeder (.)/, (m, c) => c.toUpperCase()).replace('Static pressure', 'Pressure')}</button>`).join('')}</span>`).join('');
Tunnel2D.isLBM = v => v.startsWith('schroeder');
