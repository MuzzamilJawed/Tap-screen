// Quiz Rush — screen side. Multiple-choice trivia; faster correct answers score more.
const QUESTIONS = [
  { q: 'Which planet is known as the Red Planet?', a: ['Venus', 'Mars', 'Jupiter', 'Saturn'], c: 1 },
  { q: 'How many continents are there on Earth?', a: ['5', '6', '7', '8'], c: 2 },
  { q: 'What is the largest mammal?', a: ['Elephant', 'Blue whale', 'Giraffe', 'Orca'], c: 1 },
  { q: 'Which language runs in a web browser?', a: ['Python', 'C++', 'JavaScript', 'Ruby'], c: 2 },
  { q: 'What year did the first iPhone launch?', a: ['2005', '2007', '2009', '2010'], c: 1 },
  { q: 'Which is NOT a primary color of light?', a: ['Red', 'Green', 'Blue', 'Yellow'], c: 3 },
  { q: 'The Great Barrier Reef is off which country?', a: ['Brazil', 'Australia', 'Kenya', 'Mexico'], c: 1 },
  { q: 'How many strings on a standard guitar?', a: ['4', '5', '6', '7'], c: 2 },
];
const OPT_COLORS = ['#fb923c', '#a3e635', '#f87171', '#fbbf24'];
const OPT_LETTERS = ['A', 'B', 'C', 'D'];

export function createGame(api) {
  const scores = new Map();  // playerId -> points
  const answered = new Map(); // playerId -> {choice, atMs}
  let order = shuffle([...Array(QUESTIONS.length).keys()]).slice(0, 6);
  let qi = 0;
  let phase = 'question';
  let qStart = 0;
  const ROUND_MS = 12000;
  let timer = null, tick = null;

  const root = api.root;
  root.innerHTML = `
    <style>
      .qr { position:absolute; inset:0; display:flex; flex-direction:column; padding:50px 70px; }
      .qr-top { display:flex; justify-content:space-between; align-items:center; }
      .qr-count { font-size:24px; color:var(--muted); font-weight:800; }
      .qr-timer { height:10px; background:#ffffff18; border-radius:6px; overflow:hidden; margin:22px 0 30px; }
      .qr-timer > i { display:block; height:100%; width:100%; background:linear-gradient(90deg,#a3e635,#fbbf24,#fb923c); transition:width .1s linear; }
      .qr-q { font-size:52px; font-weight:900; line-height:1.15; text-align:center; margin:10px 0 34px; }
      .qr-opts { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
      .opt { display:flex; align-items:center; gap:18px; padding:26px 30px; border-radius:20px;
             font-size:32px; font-weight:800; border:2px solid transparent; background:#ffffff0c; }
      .opt .k { width:52px; height:52px; border-radius:14px; display:grid; place-items:center;
             font-size:28px; color:#0a0c08; flex:none; }
      .opt.correct { background:#4ade8022; border-color:#4ade80; }
      .opt.wrong { opacity:.4; }
      .opt .cnt { margin-left:auto; font-size:22px; color:var(--muted); }
      .qr-foot { margin-top:auto; display:flex; justify-content:space-between; align-items:center; color:var(--muted); font-size:18px; }
      .lead { display:flex; gap:14px; flex-wrap:wrap; }
      .lead .p { display:flex; align-items:center; gap:8px; font-weight:800; color:var(--text); }
      .lead .p .dot { width:12px; height:12px; }
      .final { text-align:center; margin:auto; }
      .final .big { font-size:64px; font-weight:900; }
      .final ol { list-style:none; padding:0; margin:24px 0 0; font-size:30px; }
      .final li { margin:8px 0; font-weight:800; }
    </style>
    <div class="qr" id="qrRoot"></div>`;
  const host = root.querySelector('#qrRoot');

  api.players.forEach(p => scores.set(p.id, 0));

  api.onInput((data) => {
    if (phase !== 'question' || data.type !== 'answer') return;
    if (answered.has(data.playerId)) return;
    if (!scores.has(data.playerId)) scores.set(data.playerId, 0);
    answered.set(data.playerId, { choice: data.choice, atMs: performance.now() - qStart });
    updateCounts();
    if (answered.size >= api.players.length && api.players.length > 0) revealSoon();
  });

  function renderQuestion() {
    phase = 'question';
    answered.clear();
    qStart = performance.now();
    const Q = QUESTIONS[order[qi]];
    host.innerHTML = `
      <div class="qr-top">
        <div class="qr-count">Question ${qi + 1} / ${order.length}</div>
        <div class="lead" id="lead"></div>
      </div>
      <div class="qr-timer"><i id="bar"></i></div>
      <div class="qr-q">${esc(Q.q)}</div>
      <div class="qr-opts">
        ${Q.a.map((t, i) => `
          <div class="opt" data-i="${i}">
            <span class="k" style="background:${OPT_COLORS[i]}">${OPT_LETTERS[i]}</span>
            <span>${esc(t)}</span><span class="cnt" data-cnt="${i}"></span>
          </div>`).join('')}
      </div>
      <div class="qr-foot"><span>Answer on your phone</span><span>Esc to exit</span></div>`;
    renderLead();
    api.toPlayers({ phase: 'question', n: qi + 1, total: order.length });

    const bar = host.querySelector('#bar');
    const t0 = performance.now();
    clearInterval(tick);
    tick = setInterval(() => {
      const left = Math.max(0, 1 - (performance.now() - t0) / ROUND_MS);
      bar.style.width = (left * 100) + '%';
      if (left <= 0) { clearInterval(tick); reveal(); }
    }, 80);
    clearTimeout(timer);
  }

  function updateCounts() {
    const counts = [0, 0, 0, 0];
    answered.forEach(a => counts[a.choice]++);
    counts.forEach((c, i) => {
      const n = host.querySelector(`[data-cnt="${i}"]`);
      if (n) n.textContent = c ? `${c}` : '';
    });
  }

  function revealSoon() { clearTimeout(timer); timer = setTimeout(reveal, 700); }

  function reveal() {
    if (phase !== 'question') return;
    phase = 'reveal';
    clearInterval(tick);
    const Q = QUESTIONS[order[qi]];
    host.querySelectorAll('.opt').forEach(o => {
      const i = +o.dataset.i;
      if (i === Q.c) o.classList.add('correct'); else o.classList.add('wrong');
    });
    // score: correct answers earn 500 + up to 500 speed bonus
    answered.forEach((a, pid) => {
      if (a.choice === Q.c) {
        const speed = Math.max(0, 1 - a.atMs / ROUND_MS);
        scores.set(pid, (scores.get(pid) || 0) + Math.round(500 + speed * 500));
      }
    });
    renderLead();
    api.toPlayers({ phase: 'reveal', correct: Q.c });
    clearTimeout(timer);
    timer = setTimeout(next, 2600);
  }

  function renderLead() {
    const lead = host.querySelector('#lead');
    if (!lead) return;
    const top = [...api.players].sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0)).slice(0, 4);
    lead.innerHTML = top.map(p => `<span class="p"><span class="dot" style="background:${p.color}"></span>${esc(p.name)} ${scores.get(p.id) || 0}</span>`).join('');
  }

  function next() {
    qi++;
    if (qi >= order.length) return final();
    renderQuestion();
  }

  function final() {
    phase = 'final';
    clearInterval(tick);
    const ranked = [...api.players].sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0));
    const medals = ['🥇', '🥈', '🥉'];
    host.innerHTML = `<div class="final">
      <div class="big">🧠 Results</div>
      <ol>${ranked.map((p, i) => `<li style="color:${p.color}">${medals[i] || '·'} ${esc(p.name)} — ${scores.get(p.id) || 0}</li>`).join('') || '<li>No players</li>'}</ol>
      <div style="color:var(--muted);margin-top:26px;font-size:20px">Enter to play again · Esc to exit</div>
    </div>`;
    api.toPlayers({ phase: 'final' });
  }

  function replay(e) {
    if (phase !== 'final') return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    scores.forEach((_, k) => scores.set(k, 0));
    order = shuffle([...Array(QUESTIONS.length).keys()]).slice(0, 6);
    qi = 0;
    renderQuestion();
  }
  window.addEventListener('keydown', replay);

  function esc(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
  function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

  return {
    start() { renderQuestion(); },
    onPlayers(list) { list.forEach(p => { if (!scores.has(p.id)) scores.set(p.id, 0); }); renderLead(); },
    destroy() {
      clearInterval(tick); clearTimeout(timer);
      window.removeEventListener('keydown', replay);
    },
  };
}
