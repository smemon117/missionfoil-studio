// Chart readout shared by both pages: one tooltip with every series, pointer, touch and arrow keys
const Tip = (() => {
  let el; const mk = (t, c, p) => { const e = document.createElement(t); if (c) e.className = c; p.append(e); return e; };
  function box() {
    if (el) return el; const s = document.createElement('style');
    s.textContent = '#tip{position:fixed;z-index:60;left:0;top:0;pointer-events:none;background:var(--paper,var(--pan));color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:7px 10px;font-size:12px;line-height:1.5;max-width:260px;box-shadow:0 2px 8px rgb(15 29 56/.14)}#tip[hidden]{display:none}#tip p{margin:0;color:var(--dim)}#tip div{display:flex;align-items:center;gap:7px}#tip i{flex:none;width:12px;height:2px;border-radius:1px}#tip b{font-weight:700;white-space:nowrap}#tip span{color:var(--dim)}';
    document.head.append(s); el = mk('div', '', document.body); el.id = 'tip'; el.hidden = true; el.setAttribute('role', 'status'); return el;
  }
  // rows: { c colour or empty, v value, n name }; x, y in window pixels
  function show(x, y, head, rows) {
    const t = box(); t.textContent = ''; mk('p', '', t).textContent = head;
    for (const r of rows) { const d = mk('div', '', t); mk('i', '', d).style.background = r.c || 'none'; mk('b', '', d).textContent = r.v; if (r.n) mk('span', '', d).textContent = r.n; }
    t.hidden = false; const w = t.offsetWidth, h = t.offsetHeight; t.style.transform = `translate(${Math.max(4, x + 14 + w > innerWidth ? x - w - 14 : x + 14)}px,${Math.max(4, Math.min(innerHeight - h - 4, y - h / 2))}px)`;
  }
  const hide = () => { if (el) el.hidden = true; };
  // h: go(px, py) draws the readout, off() clears it, start() first keyboard position, pts() positions to step through (optional)
  function bind(e, h) {
    let k = null; e.tabIndex = 0; const at = q => { const r = e.getBoundingClientRect(); k = null; h.go(q.clientX - r.left, q.clientY - r.top); }, off = () => { k = null; h.off(); hide(); };
    e.addEventListener('pointermove', at); e.addEventListener('pointerdown', at); e.addEventListener('pointerleave', off); e.addEventListener('blur', off);
    e.addEventListener('keydown', q => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[q.key]; if (q.key === 'Escape') return off(); if (!d) return; q.preventDefault(); const P = h.pts && h.pts();
      if (P && P.length) { k = k === null ? h.start(P) : Math.max(0, Math.min(P.length - 1, k + d)); h.go(...P[k]); } else { k = k === null ? h.start() : Math.max(0, Math.min(e.clientWidth, k + d * e.clientWidth / 50)); h.go(k, e.clientHeight / 2); }
    });
  }
  // nearest of [[x, y, ...]] to a point
  const near = (P, x, y) => P.reduce((a, p) => { const d = Math.hypot(p[0] - x, p[1] - y); return d < a[0] ? [d, p] : a; }, [1e9, null]);
  return { show, hide, bind, near };
})();
