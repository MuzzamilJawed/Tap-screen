// Quiz Rush — controller. Four large A/B/C/D buttons.
const OPT_COLORS = ['#fb923c', '#a3e635', '#f87171', '#fbbf24'];
const OPT_LETTERS = ['A', 'B', 'C', 'D'];

export function createController(api) {
  const root = api.root;
  let phase = 'question';
  let picked = null;

  root.innerHTML = `<div class="rot">
    <div class="rot-hint">↻ turn your phone sideways</div>
    <div class="choice-grid" id="grid">
      ${OPT_LETTERS.map((L, i) => `<button class="choice-btn" data-i="${i}" style="background:${OPT_COLORS[i]}">${L}</button>`).join('')}
    </div>
  </div>`;
  const grid = root.querySelector('#grid');
  const btns = [...grid.querySelectorAll('.choice-btn')];

  function setEnabled(on) { btns.forEach(b => b.disabled = !on); }

  function pick(i) {
    if (phase !== 'question' || picked !== null) return;
    picked = i;
    api.vibrate(15);
    btns.forEach((b, j) => b.classList.toggle('picked', j === i));
    setEnabled(false);
    api.send({ type: 'answer', choice: i });
  }

  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) pick(+b.dataset.i);
  });

  api.onMessage((m) => {
    if (m.phase === 'question') {
      phase = 'question'; picked = null;
      btns.forEach(b => b.classList.remove('picked'));
      setEnabled(true);
    } else if (m.phase === 'reveal') {
      phase = 'reveal';
      setEnabled(false);
      btns.forEach((b, j) => {
        if (j === m.correct) b.classList.add('picked');
        else b.style.opacity = j === picked ? '.5' : '.25';
      });
    } else if (m.phase === 'final') {
      phase = 'final';
      api.showMessage('🧠 Round over!', 'Check the big screen for results.');
    }
  });

  return {
    start() { setEnabled(true); },
    destroy() {},
  };
}
