// Orbit Rush — controller. An analog joystick; sends a normalized direction vector.
export function createController(api) {
  const root = api.root;
  let phase = 'wait';
  let score = 0;

  root.innerHTML = `
    <div class="rot">
      <div class="rot-hint">↻ turn your phone sideways to steer</div>
      <div class="joy-wrap" id="wrap">
        <div class="joy-base" id="base"></div>
        <div class="joy-stick" id="stick"></div>
        <div class="joy-hint" id="hint">Get ready…</div>
      </div>
    </div>`;

  const wrap = root.querySelector('#wrap');
  const base = root.querySelector('#base');
  const stick = root.querySelector('#stick');
  const hint = root.querySelector('#hint');

  const RADIUS = 74;
  let active = false, cx = 0, cy = 0;
  let vec = { x: 0, y: 0 };
  let sendIv = null;

  function place(x, y) { base.style.left = stick.style.left = x + 'px'; base.style.top = stick.style.top = y + 'px'; }
  function center() {
    const r = wrap.getBoundingClientRect();
    place(r.width / 2, r.height / 2);
  }

  function start(e) {
    if (phase !== 'go') return;
    e.preventDefault();
    active = true;
    const t = point(e);
    cx = t.x; cy = t.y;
    base.style.left = cx + 'px'; base.style.top = cy + 'px';
    move(e);
    api.vibrate(10);
  }
  function move(e) {
    if (!active) return;
    e.preventDefault();
    const t = point(e);
    let dx = t.x - cx, dy = t.y - cy;
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) { dx = dx / d * RADIUS; dy = dy / d * RADIUS; }
    stick.style.left = (cx + dx) + 'px';
    stick.style.top = (cy + dy) + 'px';
    vec = { x: dx / RADIUS, y: dy / RADIUS };
  }
  function end(e) {
    if (!active) return;
    active = false;
    vec = { x: 0, y: 0 };
    center();
  }
  function point(e) {
    const r = wrap.getBoundingClientRect();
    const src = e.touches ? e.touches[0] : e;
    return { x: src.clientX - r.left, y: src.clientY - r.top };
  }

  wrap.addEventListener('touchstart', start, { passive: false });
  wrap.addEventListener('touchmove', move, { passive: false });
  wrap.addEventListener('touchend', end);
  wrap.addEventListener('mousedown', start);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);

  function setPhase(p) {
    phase = p;
    if (p === 'wait') { hint.textContent = 'Get ready…'; wrap.style.opacity = '.5'; }
    else if (p === 'go') { hint.textContent = 'Drag to fly · grab the stars!'; wrap.style.opacity = '1'; }
    else if (p === 'done') { hint.textContent = `Final: ${score} ⭐ — see the screen`; wrap.style.opacity = '.5'; vec = { x: 0, y: 0 }; }
  }

  api.onMessage((m) => {
    if (m.phase) setPhase(m.phase);
    if (m.phase === 'grab' && typeof m.score === 'number') { score = m.score; api.vibrate(25); }
    if (m.phase === 'go') score = 0;
  });

  return {
    start() {
      center();
      setPhase('wait');
      sendIv = setInterval(() => {
        if (phase === 'go') api.send({ type: 'joy', x: +vec.x.toFixed(3), y: +vec.y.toFixed(3) });
      }, 60);
    },
    destroy() {
      clearInterval(sendIv);
      wrap.removeEventListener('touchstart', start);
      wrap.removeEventListener('touchmove', move);
      wrap.removeEventListener('touchend', end);
      wrap.removeEventListener('mousedown', start);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
    },
  };
}
