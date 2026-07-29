// Tap Battle — screen side. A tap race: each tap advances a racer; first to the line wins.
export function createGame(api) {
  const GOAL = 60; // taps to finish
  const racers = new Map(); // playerId -> { name, color, taps, el, x }
  let state = 'countdown'; // countdown | racing | done
  let raf = null;

  const root = api.root;
  root.innerHTML = `
    <style>
      .tb { position:absolute; inset:0; display:flex; flex-direction:column; padding:60px 70px; }
      .tb-head { display:flex; align-items:baseline; justify-content:space-between; }
      .tb-title { font-size:52px; font-weight:900; }
      .tb-sub { color:var(--muted); font-size:22px; }
      .tb-track { flex:1; display:flex; flex-direction:column; justify-content:center; gap:18px; margin-top:20px; }
      .lane { position:relative; height:64px; border-radius:16px; background:rgba(255,255,255,.04);
              border:1px solid var(--line); overflow:hidden; }
      .lane .finish { position:absolute; right:70px; top:0; bottom:0; width:4px;
              background:repeating-linear-gradient(0deg,#fff 0 8px,#0000 8px 16px); opacity:.5; }
      .racer { position:absolute; top:50%; transform:translate(-50%,-50%); left:2%;
              display:flex; align-items:center; gap:12px; transition:left .12s ease; }
      .racer .puck { width:44px; height:44px; border-radius:50%; display:grid; place-items:center;
              font-size:24px; box-shadow:0 6px 16px -4px #000; }
      .racer .lbl { font-weight:800; font-size:20px; text-shadow:0 2px 6px #000; }
      .tb-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
              font-size:180px; font-weight:900; pointer-events:none; }
      .winner { text-align:center; }
      .winner .big { font-size:72px; font-weight:900; }
      .winner .who { font-size:40px; font-weight:900; margin-top:8px; }
      .tb-foot { text-align:center; color:var(--muted); font-size:18px; margin-top:14px; }
    </style>
    <div class="tb">
      <div class="tb-head">
        <div class="tb-title">⚡ Tap Battle</div>
        <div class="tb-sub" id="tbSub">Get ready…</div>
      </div>
      <div class="tb-track" id="track"></div>
      <div class="tb-foot">Esc to exit</div>
      <div class="tb-center" id="center"></div>
    </div>`;

  const track = root.querySelector('#track');
  const center = root.querySelector('#center');
  const sub = root.querySelector('#tbSub');

  function buildRacers() {
    track.innerHTML = '';
    racers.clear();
    const list = api.players;
    if (!list.length) {
      track.innerHTML = `<div style="text-align:center;color:var(--muted);font-size:26px">Waiting for players to join…</div>`;
      return;
    }
    list.forEach(p => {
      const lane = document.createElement('div');
      lane.className = 'lane';
      lane.innerHTML = `<div class="finish"></div>
        <div class="racer"><div class="puck" style="background:${p.color}">🏃</div>
        <div class="lbl">${escape(p.name)}</div></div>`;
      track.appendChild(lane);
      racers.set(p.id, { name: p.name, color: p.color, taps: 0, el: lane.querySelector('.racer') });
    });
  }
  function escape(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}

  function positionRacers() {
    racers.forEach(r => {
      const pct = Math.min(1, r.taps / GOAL);
      r.el.style.left = `calc(2% + ${pct} * (100% - 120px))`;
    });
  }

  api.onPlayers(() => { if (state === 'countdown') buildRacers(); });

  api.onInput((data) => {
    if (state !== 'racing') return;
    const r = racers.get(data.playerId);
    if (!r) return;
    if (data.type === 'tap') {
      r.taps++;
      positionRacers();
      if (r.taps >= GOAL) finish(r);
    }
  });

  function startCountdown() {
    buildRacers();
    let n = 3;
    center.textContent = n;
    api.toPlayers({ phase: 'wait' });
    const iv = setInterval(() => {
      n--;
      if (n > 0) { center.textContent = n; }
      else if (n === 0) { center.textContent = 'GO!'; }
      else {
        clearInterval(iv);
        center.textContent = '';
        state = 'racing';
        sub.textContent = 'TAP TAP TAP!';
        api.toPlayers({ phase: 'go' });
      }
    }, 800);
  }

  function finish(r) {
    if (state === 'done') return;
    state = 'done';
    sub.textContent = 'Finished!';
    center.innerHTML = `<div class="winner"><div class="big">🏆</div>
      <div class="who" style="color:${r.color}">${escape(r.name)} wins!</div>
      <div class="tb-foot" style="font-size:22px;margin-top:16px">Tap anywhere / Enter to play again · Esc to exit</div></div>`;
    api.toPlayers({ phase: 'done', winner: r.name });
  }

  function replay(e) {
    if (state !== 'done') return;
    if (e && e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    state = 'countdown';
    center.textContent = '';
    startCountdown();
  }
  window.addEventListener('keydown', replay);
  root.addEventListener('click', replay);

  return {
    start() { startCountdown(); },
    onPlayers(list) { if (state === 'countdown') buildRacers(); },
    destroy() {
      window.removeEventListener('keydown', replay);
      if (raf) cancelAnimationFrame(raf);
    },
  };
}
