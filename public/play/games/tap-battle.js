// Tap Battle — controller. A giant TAP button; each press sends a tap.
export function createController(api) {
  const root = api.root;
  let phase = 'wait';

  root.innerHTML = `<div class="rot">
    <div class="rot-hint">↻ turn your phone sideways</div>
    <button class="big-btn" id="tapBtn">WAIT…</button>
  </div>`;
  const btn = root.querySelector('#tapBtn');

  function setPhase(p, winner) {
    phase = p;
    if (p === 'wait') { btn.textContent = 'GET READY'; btn.style.filter = 'grayscale(.6)'; }
    else if (p === 'go') { btn.textContent = 'TAP!'; btn.style.filter = 'none'; }
    else if (p === 'done') {
      btn.textContent = winner ? `🏆 ${winner}` : 'DONE';
      btn.style.filter = 'grayscale(.4)';
    }
  }

  function tap(e) {
    e.preventDefault();
    if (phase !== 'go') return;
    api.vibrate(12);
    api.send({ type: 'tap' });
    // quick visual pop
    btn.animate([{ transform: 'scale(.94)' }, { transform: 'scale(1)' }], { duration: 90 });
  }

  btn.addEventListener('touchstart', tap, { passive: false });
  btn.addEventListener('mousedown', tap);

  api.onMessage((m) => { if (m.phase) setPhase(m.phase, m.winner); });

  return {
    start() { setPhase('wait'); },
    destroy() {
      btn.removeEventListener('touchstart', tap);
      btn.removeEventListener('mousedown', tap);
    },
  };
}
