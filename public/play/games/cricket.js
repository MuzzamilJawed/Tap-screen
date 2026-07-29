// Cricket Clash — controller. Adapts to your current role each innings:
//  • BATTING  → one big SWING bat button; time it as the ball reaches you on screen.
//  • BOWLING  → pick Slow / Fast, then a big BOWL button to release.
// Roles swap between innings; the screen tells us which one we are every ball.
export function createController(api) {
  const root = api.root;
  let role = 'watch';   // bat | bowl | watch
  let phase = 'ready';  // ready | bowling | result | intro | over
  let speed = 'fast';
  let canSwing = false, canBowl = false;

  root.innerHTML = `
    <style>
      .ck { position:fixed; inset:0; background:#070d13; font-family:'Segoe UI',system-ui,sans-serif;
            user-select:none; -webkit-user-select:none; display:flex; flex-direction:column; padding:14px; gap:12px; }
      .ck-bar { display:flex; justify-content:space-between; align-items:center; gap:10px; }
      .ck-role { font-weight:900; font-size:15px; letter-spacing:.05em; padding:6px 12px; border-radius:999px;
                 border:1px solid #ffffff22; }
      .ck-role.bat { color:#0a0c08; background:linear-gradient(90deg,#22d3ee,#67e8f9); }
      .ck-role.bowl { color:#0a0c08; background:linear-gradient(90deg,#fbbf24,#fde047); }
      .ck-role.watch { color:#cbd5e1; background:#1e293b; }
      .ck-mini { text-align:right; font-size:12px; color:#94a3b8; font-weight:700; line-height:1.3; }
      .ck-mini b { color:#e2e8f0; }

      .ck-stage { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; }
      .ck-hint { color:#93a3b5; font-size:15px; font-weight:700; text-align:center; min-height:20px; }
      .ck-hint.hot { color:#22d3ee; }

      .big-btn { width:min(74vw,320px); aspect-ratio:1; border-radius:50%; border:none; color:#04121a;
                 font-weight:900; font-size:32px; letter-spacing:.04em; display:flex; flex-direction:column;
                 align-items:center; justify-content:center; gap:6px; touch-action:manipulation;
                 box-shadow:0 18px 40px -14px #000, inset 0 -8px 18px #0003; transition:transform .06s ease, filter .1s ease; }
      .big-btn .ico { font-size:64px; line-height:1; }
      .big-btn .tag { font-size:14px; font-weight:800; opacity:.72; letter-spacing:.02em; }
      .big-btn:active { transform:scale(.94); filter:brightness(1.12); }
      .big-btn:disabled { opacity:.4; filter:grayscale(.6); box-shadow:none; }
      .swing { background:radial-gradient(circle at 50% 32%,#a5f3fc,#06b6d4); }
      .bowl  { background:radial-gradient(circle at 50% 32%,#fde68a,#f59e0b); }
      .ck.armed .swing { box-shadow:0 0 0 4px #22d3ee, 0 0 34px #22d3eeaa; }

      .speed { display:flex; gap:10px; }
      .speed button { flex:1; padding:12px 0; border-radius:14px; border:1px solid #334155; background:#101a26;
                      color:#cbd5e1; font-weight:800; font-size:15px; letter-spacing:.04em; }
      .speed button.on { color:#04121a; background:linear-gradient(90deg,#fbbf24,#fde047); border-color:transparent; }

      .ck-watch { flex:1; display:flex; align-items:center; justify-content:center; text-align:center;
                  color:#94a3b8; font-size:19px; font-weight:800; padding:24px; }
      .ck-call { font-size:40px; font-weight:900; }
    </style>
    <div class="ck" id="ck">
      <div class="ck-bar">
        <div class="ck-role watch" id="ckRole">—</div>
        <div class="ck-mini" id="ckMini"></div>
      </div>
      <div class="ck-stage" id="ckStage"></div>
    </div>`;

  const ck = root.querySelector('#ck');
  const roleEl = root.querySelector('#ckRole');
  const miniEl = root.querySelector('#ckMini');
  const stage = root.querySelector('#ckStage');
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // ---- render the stage for the current role/phase ------------------------
  function renderStage() {
    if (role === 'bat') {
      stage.innerHTML = `
        <div class="ck-hint" id="ckHint">Watch the screen…</div>
        <button class="big-btn swing" id="ckSwing" disabled><span class="ico">🏏</span>SWING<span class="tag">time the ball</span></button>`;
      const btn = stage.querySelector('#ckSwing');
      btn.addEventListener('touchstart', e => { e.preventDefault(); swing(); }, { passive: false });
      btn.addEventListener('mousedown', e => { e.preventDefault(); swing(); });
    } else if (role === 'bowl') {
      stage.innerHTML = `
        <div class="speed" id="ckSpeed">
          <button data-s="slow">🐢 SLOW</button>
          <button data-s="fast">⚡ FAST</button>
        </div>
        <div class="ck-hint" id="ckHint">Pick pace, then bowl</div>
        <button class="big-btn bowl" id="ckBowl"><span class="ico">🎯</span>BOWL<span class="tag">release the ball</span></button>`;
      stage.querySelector('#ckSpeed').addEventListener('click', e => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        speed = b.dataset.s; markSpeed(); api.vibrate(10);
      });
      const btn = stage.querySelector('#ckBowl');
      btn.addEventListener('touchstart', e => { e.preventDefault(); bowl(); }, { passive: false });
      btn.addEventListener('mousedown', e => { e.preventDefault(); bowl(); });
      markSpeed();
    } else {
      stage.innerHTML = `<div class="ck-watch" id="ckHint">Watching the match on the big screen…</div>`;
    }
    applyPhase();
  }

  function markSpeed() {
    stage.querySelectorAll('#ckSpeed button').forEach(b => b.classList.toggle('on', b.dataset.s === speed));
  }

  function swing() {
    if (role !== 'bat' || !canSwing) return;
    canSwing = false;
    const btn = stage.querySelector('#ckSwing'); if (btn) btn.disabled = true;
    ck.classList.remove('armed');
    api.vibrate(28);
    api.send({ type: 'swing' });
    setHint('Nice — watch the result!');
  }

  function bowl() {
    if (role !== 'bowl' || !canBowl) return;
    canBowl = false;
    const btn = stage.querySelector('#ckBowl'); if (btn) btn.disabled = true;
    api.vibrate(24);
    api.send({ type: 'bowl', speed });
    setHint('Ball away! 🎯');
  }

  function setHint(txt, hot) {
    const h = stage.querySelector('#ckHint'); if (!h) return;
    h.textContent = txt; h.classList.toggle('hot', !!hot);
  }

  // ---- apply the current phase to the buttons -----------------------------
  function applyPhase() {
    const swingBtn = stage.querySelector('#ckSwing');
    const bowlBtn = stage.querySelector('#ckBowl');
    if (role === 'bat') {
      if (phase === 'bowling') { canSwing = true; if (swingBtn) swingBtn.disabled = false; ck.classList.add('armed'); setHint('NOW — swing!', true); }
      else { canSwing = false; if (swingBtn) swingBtn.disabled = true; ck.classList.remove('armed'); if (phase === 'ready') setHint('Get ready to swing…'); }
    } else if (role === 'bowl') {
      if (phase === 'ready') { canBowl = true; if (bowlBtn) bowlBtn.disabled = false; setHint('Your ball — pick pace & bowl'); }
      else { canBowl = false; if (bowlBtn) bowlBtn.disabled = true; if (phase === 'bowling') setHint('Ball in flight…'); }
    }
  }

  // ---- messages from the screen -------------------------------------------
  api.onMessage(m => {
    if (!m || !m.phase) return;
    phase = m.phase;
    const meId = api.me && api.me.id;
    const newRole = m.batterId === meId ? 'bat' : m.bowlerId === meId ? 'bowl' : 'watch';
    if (newRole !== role) { role = newRole; renderRoleChip(); renderStage(); }

    // scoreboard line
    const left = Math.max(0, (m.ballsMax || 0) - (m.balls || 0));
    const tgt = m.target != null ? ` · 🎯${m.target}` : '';
    miniEl.innerHTML = `Inns <b>${(m.innings || 0) + 1}/2</b> · <b>${m.score || 0}</b> runs · ${left} balls${tgt}`;

    if (phase === 'result' && m.outcome) {
      const o = m.outcome;
      // the delivery is done — retire the swing button until the next ball
      canSwing = false; ck.classList.remove('armed');
      const sb = stage.querySelector('#ckSwing'); if (sb) sb.disabled = true;
      if (role === 'bat') {
        if (o.out) { setHint('OUT! 🎯', true); api.vibrate([40, 60, 40]); }
        else if (o.runs === 6) { setHint('SIX! 🎉', true); api.vibrate([20, 40, 20, 40]); }
        else if (o.runs === 4) { setHint('FOUR! 🏏', true); api.vibrate([20, 40, 20]); }
        else if (o.runs > 0) { setHint(`${o.runs} run${o.runs > 1 ? 's' : ''} 👍`, true); api.vibrate(20); }
        else setHint('Dot ball — no run');
      } else if (role === 'bowl') {
        if (o.out) { setHint('WICKET! 🎉 Got them!', true); api.vibrate([30, 50, 30]); }
        else if (o.runs >= 4) setHint(`Ouch — ${o.runs} conceded`);
        else setHint(o.runs ? `${o.runs} off that ball` : 'Dot ball — well bowled!');
      }
    } else if (phase === 'over') {
      const won = m.winnerName && api.me && m.winnerName === api.me.name;
      stage.innerHTML = `<div class="ck-watch"><div><div class="ck-call">${won ? '🏆 You win!' : (m.winnerName ? esc(m.winnerName) + ' wins' : "It's a tie!")}</div><div style="margin-top:10px;font-size:15px;color:#94a3b8">Tap the big screen to play again</div></div></div>`;
      api.vibrate(won ? [30, 60, 30, 60, 60] : 30);
    } else if (phase === 'intro') {
      if (role === 'bat') setHint('You are batting — get ready! 🏏');
      else if (role === 'bowl') setHint('You are bowling this innings 🎯');
    } else {
      applyPhase();
    }
  });

  function renderRoleChip() {
    roleEl.className = 'ck-role ' + role;
    roleEl.textContent = role === 'bat' ? '🏏 BATTING' : role === 'bowl' ? '🎯 BOWLING' : '👀 WATCHING';
  }

  return {
    start() { renderRoleChip(); renderStage(); miniEl.textContent = 'Waiting for the match…'; },
    destroy() {},
  };
}
