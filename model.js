// Starts the 3D viewers on a project page. The heavy code loads only when a model is about to be seen.
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

for (const el of document.querySelectorAll('[data-model]')) {
  const s = JSON.parse(el.dataset.model), stage = el.querySelector('.model-stage'), start = make('button', 'model-start', 'View in 3D');
  let started = false;
  const go = async () => {
    if (started) return; started = true; start.disabled = true; start.textContent = 'Loading';
    if (!start.isConnected) stage.append(start);
    try {
      const { createViewer, unpack } = await import('./viewer.js');
      const r = await fetch(s.src); if (!r.ok) throw new Error(r.status);
      build(createViewer(stage, await unpack(await r.arrayBuffer()), s));
      start.remove();
    } catch (e) { console.error(e); start.textContent = "Couldn't load the 3D model"; }
  };
  function build(v) {
    stage.querySelector('.model-poster')?.remove();
    v.canvas.setAttribute('aria-label', `${el.dataset.label || '3D model'}. Drag or use the arrow keys to turn it, plus and minus to zoom.`);
    const bar = make('div', 'model-bar'), full = make('button', '', 'Full screen'), reset = make('button', '', 'Reset');
    const cut = structuredClone(s.section || {}); let box, slider;
    const apply = () => v.update({ ...s, section: cut });
    if (s.visitorCut) {
      const label = make('label', 'model-cut'), sl = make('label', 'model-depth');
      box = make('input'); box.type = 'checkbox'; slider = make('input'); slider.type = 'range'; slider.min = 0; slider.max = 100; slider.step = .5; slider.setAttribute('aria-label', 'Cut position');
      const sync = () => { box.checked = !!cut.on; slider.value = cut.pos ?? 50; slider.disabled = !cut.on; }; sync(); reset.sync = sync;
      box.onchange = () => { cut.on = box.checked; slider.disabled = !cut.on; apply(); };
      slider.oninput = () => { cut.pos = +slider.value; apply(); };
      label.append(box, 'Cutaway'); sl.append(slider); bar.append(label, sl);
    }
    reset.onclick = () => { Object.assign(cut, { on: false, pos: 50 }, s.section); reset.sync?.(); apply(); v.look(s.view); };
    // The page can still be scrolled past the model: the wheel zooms only after a click inside it.
    let big = false; v.controls.enableZoom = false;
    v.canvas.addEventListener('pointerdown', () => v.controls.enableZoom = true, true);
    stage.addEventListener('pointerleave', e => { if (!big && e.pointerType === 'mouse') v.controls.enableZoom = false; });
    const setBig = on => { big = on; el.classList.toggle('full', on); document.documentElement.classList.toggle('model-open', on); full.textContent = on ? 'Close' : 'Full screen'; v.controls.enableZoom = on; };
    full.onclick = () => setBig(!big);
    addEventListener('keydown', e => { if (e.key === 'Escape' && big) { setBig(false); full.focus(); } });
    const hint = make('span', 'model-hint', 'Drag to turn');
    bar.append(hint, reset, full); el.append(bar);
    if (s.legend) {
      const ul = make('ul', 'model-parts');
      for (const p of s.parts) if (p.name && !p.hidden) { const li = make('li'), dot = make('i'); dot.style.background = p.color; li.append(dot, p.name); ul.append(li); }
      el.append(ul);
    }
  }
  start.onclick = go;
  if (matchMedia('(hover:hover) and (min-width:901px)').matches) {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '300px' });
    io.observe(el);
  } else stage.append(start);
}
