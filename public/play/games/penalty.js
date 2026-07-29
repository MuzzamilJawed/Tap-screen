// Penalty Shootout — controller. Your job flips every kick:
//  • TAKING  → drag the crosshair anywhere on the goal, then tap SHOOT on the
//              sweeping power bar. More power = more pace, but less placement.
//  • KEEPING → blind-pick one of six dive zones before the ball is struck.
// The big screen never shows the taker's aim, so the keeper really is guessing.
export function createController(api) {
  const root = api.root;

  let role = 'watch';    // shoot | keep | watch
  let phase = 'wait';    // format | intro | ready | runup | result | sudden | over
  let aim = { x: 0, y: 0.3 };
  let power = 0.5, sweeping = false, sweepDir = 1, sweepRaf = null, lastSweep = 0;
  let armed = false;     // can still act this kick
  let clockRaf = null, clockEnd = 0;

  root.innerHTML = `
    <style>
      .pk { position:fixed; inset:0; background:radial-gradient(120% 90% at 50% 0%, #14301f, #070d09 72%);
            font-family:'Segoe UI',system-ui,sans-serif; user-select:none; -webkit-user-select:none;
            display:flex; flex-direction:column; padding:12px; gap:10px; touch-action:none; overflow:hidden; }
      .pk-bar { display:flex; justify-content:space-between; align-items:center; gap:10px; }
      .pk-role { font-weight:900; font-size:14px; letter-spacing:.05em; padding:6px 12px; border-radius:999px; border:1px solid #ffffff22; }
      .pk-role.shoot { color:#052e16; background:linear-gradient(90deg,#4ade80,#a3e635); }
      .pk-role.keep  { color:#082f49; background:linear-gradient(90deg,#38bdf8,#7dd3fc); }
      .pk-role.watch { color:#cbd5e1; background:#1e293b; }
      .pk-mini { text-align:right; font-size:12px; color:#93a3b5; font-weight:700; line-height:1.35; }
      .pk-mini b { color:#e8f0e6; font-size:15px; }

      .pk-stage { flex:1; display:flex; flex-direction:column; gap:10px; min-height:0; }
      .pk-hint { text-align:center; font-size:14px; font-weight:800; color:#93a3b5; min-height:19px; }
      .pk-hint.hot { color:#4ade80; }
      .pk-hint.cold { color:#38bdf8; }

      /* ---- the goal mouth: used for aiming AND for picking a dive ---- */
      .goal { position:relative; width:100%; flex:1; min-height:130px; border-radius:14px; overflow:hidden;
              background:linear-gradient(#0d2a18 0%, #10351d 62%, #16491f 100%); border:1px solid #ffffff18; }
      .goal .sky { position:absolute; inset:0 0 22% 0; background:linear-gradient(#0a1a2c,#123152); opacity:.55; }
      .goal .frame { position:absolute; left:12.1%; right:12.1%; top:27.6%; bottom:0;
                     border:5px solid #f8fafc; border-bottom:none; border-radius:3px 3px 0 0;
                     box-shadow:0 0 22px #ffffff30, inset 0 0 40px #ffffff10; }
      .goal .net { position:absolute; inset:0;
                   background-image:linear-gradient(#ffffff26 1px, transparent 1px), linear-gradient(90deg,#ffffff26 1px, transparent 1px);
                   background-size:9% 14%; }
      .goal .grass { position:absolute; left:0; right:0; bottom:0; height:14%; background:#1d7a3a; opacity:.5; }

      .reticle { position:absolute; width:46px; height:46px; margin:-23px 0 0 -23px; pointer-events:none;
                 transition:transform .04s linear; }
      .reticle::before, .reticle::after { content:''; position:absolute; background:#fde047; box-shadow:0 0 8px #fde04799; }
      .reticle::before { left:0; right:0; top:50%; height:2px; margin-top:-1px; }
      .reticle::after { top:0; bottom:0; left:50%; width:2px; margin-left:-1px; }
      .reticle i { position:absolute; inset:9px; border:2px solid #fde047; border-radius:50%; }
      .reticle.off i, .reticle.off::before, .reticle.off::after { background:#f87171; border-color:#f87171; box-shadow:0 0 8px #f8717199; }

      /* ---- keeper zones ---- */
      .zones { position:absolute; left:12.1%; right:12.1%; top:27.6%; bottom:0;
               display:grid; grid-template-columns:repeat(3,1fr); grid-template-rows:repeat(2,1fr); gap:4px; padding:4px; }
      .zone { border-radius:8px; background:#ffffff10; border:2px solid #ffffff24; display:flex; align-items:center;
              justify-content:center; font-size:26px; color:#e2e8f0; font-weight:900; transition:transform .07s ease; }
      .zone:active { transform:scale(.94); }
      .zone.on { background:#38bdf855; border-color:#7dd3fc; box-shadow:0 0 18px #38bdf8aa; }
      .zone.ball { background:#fde04766; border-color:#fde047; }
      .zones.locked .zone { opacity:.45; }
      .zones.locked .zone.on { opacity:1; }

      /* ---- power + shoot ---- */
      .pk-power { display:flex; align-items:center; gap:10px; }
      .pk-power .lab { font-size:11px; font-weight:900; letter-spacing:.12em; color:#8ba0b5; }
      .pk-track { position:relative; flex:1; height:16px; border-radius:9px; background:#0b140f; border:1px solid #26332b; overflow:hidden; }
      .pk-track > i { position:absolute; inset:0 auto 0 0; width:0%; border-radius:9px;
                      background:linear-gradient(90deg,#22c55e,#fde047 62%,#f97316); }
      .pk-track .sweet { position:absolute; top:0; bottom:0; left:62%; right:12%; border-left:1px dashed #ffffff55; border-right:1px dashed #ffffff55; }
      .pk-pct { font-size:13px; font-weight:900; color:#fde047; min-width:42px; text-align:right; }

      .act { border-radius:18px; border:none; font-weight:900; letter-spacing:.04em; padding:18px 0;
             font-size:24px; color:#052e16; background:radial-gradient(circle at 50% 25%,#bbf7d0,#22c55e);
             box-shadow:0 14px 30px -14px #000; transition:transform .06s ease, filter .1s ease; width:100%; }
      .act:active { transform:scale(.97); filter:brightness(1.1); }
      .act:disabled { opacity:.4; filter:grayscale(.6); box-shadow:none; }

      .clock { height:5px; border-radius:4px; background:#0b140f; overflow:hidden; border:1px solid #26332b; }
      .clock > i { display:block; height:100%; width:100%; transform-origin:left;
                   background:linear-gradient(90deg,#22c55e,#fde047,#ef4444); }

      .fmt { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
      .fmt button { padding:26px 0; border-radius:18px; font-weight:900; font-size:26px; color:#e2e8f0;
                    background:#101f16; border:2px solid #2c4436; }
      .fmt button span { display:block; font-size:11px; letter-spacing:.12em; color:#8ba0b5; margin-top:6px; }
      .fmt button:active { border-color:#4ade80; }

      .pk-msg { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center;
                text-align:center; gap:10px; color:#93a3b5; padding:18px; }
      .pk-msg .em { font-size:56px; }
      .pk-msg .t { font-size:26px; font-weight:900; color:#e8f0e6; }
      .pk-msg .s { font-size:14px; }
    </style>
    <div class="pk">
      <div class="pk-bar">
        <div class="pk-role watch" id="pkRole">—</div>
        <div class="pk-mini" id="pkMini">Waiting for the shootout…</div>
      </div>
      <div class="pk-stage" id="pkStage"></div>
    </div>`;

  const $ = s => root.querySelector(s);
  const roleEl = $('#pkRole'), miniEl = $('#pkMini'), stage = $('#pkStage');
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  const GOAL_HTML = `
    <div class="goal" id="pkGoal">
      <div class="sky"></div>
      <div class="grass"></div>
      <div class="frame"><div class="net"></div></div>
    </div>`;

  // -------------------------------------------------------------------------
  // Stage rendering per role
  // -------------------------------------------------------------------------
  function renderStage() {
    stopSweep(); stopClock();
    if (role === 'shoot') {
      stage.innerHTML = `
        <div class="pk-hint" id="pkHint">Get ready to shoot…</div>
        <div class="clock"><i id="pkClock"></i></div>
        ${GOAL_HTML}
        <div class="pk-power">
          <span class="lab">POWER</span>
          <div class="pk-track"><i id="pkFill"></i><div class="sweet"></div></div>
          <span class="pk-pct" id="pkPct">50%</span>
        </div>
        <button class="act" id="pkShoot" disabled>⚽ SHOOT</button>`;
      const goal = $('#pkGoal');
      const ret = document.createElement('div');
      ret.className = 'reticle'; ret.innerHTML = '<i></i>';
      goal.appendChild(ret);
      goal.addEventListener('touchstart', e => { e.preventDefault(); dragAim(e.touches[0], goal); }, { passive: false });
      goal.addEventListener('touchmove', e => { e.preventDefault(); dragAim(e.touches[0], goal); }, { passive: false });
      goal.addEventListener('mousedown', e => { e.preventDefault(); mouseAim = true; dragAim(e, goal); });
      goal.addEventListener('mousemove', e => { if (mouseAim) dragAim(e, goal); });
      const btn = $('#pkShoot');
      btn.addEventListener('touchstart', e => { e.preventDefault(); shoot(); }, { passive: false });
      btn.addEventListener('mousedown', e => { e.preventDefault(); shoot(); });
      placeReticle();
    } else if (role === 'keep') {
      stage.innerHTML = `
        <div class="pk-hint cold" id="pkHint">Pick your dive — blind!</div>
        <div class="clock"><i id="pkClock"></i></div>
        ${GOAL_HTML}
        <div class="pk-hint" style="font-size:12px;font-weight:700" id="pkSub">tap a corner before the ball is struck</div>`;
      const zones = document.createElement('div');
      zones.className = 'zones'; zones.id = 'pkZones';
      zones.innerHTML = [
        ['tl', '↖'], ['tc', '↑'], ['tr', '↗'],
        ['bl', '↙'], ['bc', '↓'], ['br', '↘'],
      ].map(([id, gl]) => `<button class="zone" data-z="${id}">${gl}</button>`).join('');
      $('#pkGoal').appendChild(zones);
      zones.addEventListener('click', e => {
        const b = e.target.closest('[data-z]'); if (!b) return;
        dive(b.dataset.z);
      });
    } else {
      stage.innerHTML = `<div class="pk-msg" id="pkHint"><div class="em">👀</div><div class="t">Watching</div><div class="s">the shootout is on the big screen</div></div>`;
    }
    applyPhase();
  }

  let mouseAim = false;
  window.addEventListener('mouseup', () => { mouseAim = false; });

  // -------------------------------------------------------------------------
  // Aiming
  // -------------------------------------------------------------------------
  function dragAim(pt, goal) {
    // you can line the shot up during the intro, but only fire once armed
    if (role !== 'shoot' || !pt) return;
    if (phase !== 'ready' && phase !== 'intro' && phase !== 'sudden' && phase !== 'dived') return;
    const r = goal.getBoundingClientRect();
    aim.x = Math.max(-1, Math.min(1, ((pt.clientX - r.left) / r.width) * 2 - 1));
    aim.y = Math.max(0, Math.min(1, 1 - (pt.clientY - r.top) / r.height));
    placeReticle();
  }

  function placeReticle() {
    const ret = stage.querySelector('.reticle');
    if (!ret) return;
    ret.style.left = ((aim.x + 1) / 2 * 100) + '%';
    ret.style.top = ((1 - aim.y) * 100) + '%';
    // red crosshair once you are aiming outside the frame
    const onTarget = Math.abs(aim.x) <= 0.757 && aim.y <= 0.724;
    ret.classList.toggle('off', !onTarget);
  }

  // -------------------------------------------------------------------------
  // Power sweep — ping-pongs until you tap SHOOT
  // -------------------------------------------------------------------------
  function startSweep() {
    if (sweeping) return;
    sweeping = true; lastSweep = performance.now();
    const step = (now) => {
      if (!sweeping) return;
      const dt = Math.min(64, now - lastSweep); lastSweep = now;
      power += sweepDir * (dt / 900);
      if (power >= 1) { power = 1; sweepDir = -1; }
      else if (power <= 0.05) { power = 0.05; sweepDir = 1; }
      const fill = $('#pkFill'), pct = $('#pkPct');
      if (fill) fill.style.width = (power * 100).toFixed(0) + '%';
      if (pct) pct.textContent = Math.round(power * 100) + '%';
      sweepRaf = requestAnimationFrame(step);
    };
    sweepRaf = requestAnimationFrame(step);
  }
  function stopSweep() {
    sweeping = false;
    if (sweepRaf) cancelAnimationFrame(sweepRaf);
    sweepRaf = null;
  }

  // -------------------------------------------------------------------------
  // Shot clock mirror
  // -------------------------------------------------------------------------
  function startClock(ms) {
    stopClock();
    clockEnd = performance.now() + ms;
    const bar = $('#pkClock');
    if (!bar) return;
    const step = () => {
      const p = Math.max(0, (clockEnd - performance.now()) / ms);
      bar.style.transform = `scaleX(${p})`;
      if (p > 0) clockRaf = requestAnimationFrame(step);
    };
    clockRaf = requestAnimationFrame(step);
  }
  function stopClock() { if (clockRaf) cancelAnimationFrame(clockRaf); clockRaf = null; }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  function shoot() {
    if (role !== 'shoot' || !armed) return;
    armed = false;
    stopSweep(); stopClock();
    const btn = $('#pkShoot'); if (btn) btn.disabled = true;
    api.vibrate(35);
    api.send({ type: 'shoot', ax: aim.x, ay: aim.y, power });
    setHint(`Struck it — ${Math.round(power * 100)}% power! ⚽`, 'hot');
  }

  function dive(zone) {
    if (role !== 'keep' || !armed) return;
    armed = false;
    stopClock();
    const zones = $('#pkZones');
    if (zones) {
      zones.classList.add('locked');
      zones.querySelectorAll('[data-z]').forEach(b => b.classList.toggle('on', b.dataset.z === zone));
    }
    api.vibrate(30);
    api.send({ type: 'dive', zone });
    setHint('Dive locked in 🧤', 'cold');
    setSub('no take-backs — watch the big screen');
  }

  function setHint(txt, tone) {
    const h = $('#pkHint'); if (!h) return;
    h.classList.remove('hot', 'cold');
    if (tone) h.classList.add(tone);
    if (h.classList.contains('pk-msg')) { const t = h.querySelector('.t'); if (t) t.textContent = txt; }
    else h.textContent = txt;
  }
  function setSub(txt) { const s = $('#pkSub'); if (s) s.textContent = txt; }

  // -------------------------------------------------------------------------
  // Phase → what the pad allows right now
  // -------------------------------------------------------------------------
  function applyPhase() {
    const btn = $('#pkShoot');
    if (role === 'shoot') {
      if (phase === 'ready') {
        armed = true;
        if (btn) btn.disabled = false;
        setHint('Drag to aim, tap SHOOT on the bar', 'hot');
        startSweep();
      } else {
        armed = false;
        if (btn) btn.disabled = true;
        stopSweep();
        if (phase === 'runup') setHint('Run-up… 🏃');
        else if (phase === 'intro') setHint('You are on the spot — pick your corner ⚽', 'hot');
      }
    } else if (role === 'keep') {
      if (phase === 'ready' || phase === 'intro') {
        if (phase === 'ready') armed = true;
        const zones = $('#pkZones');
        if (zones && phase === 'ready' && !zones.classList.contains('locked')) setHint('Pick your dive — blind!', 'cold');
      } else if (phase === 'runup') {
        setHint(armed ? 'Last chance — dive!' : 'Here it comes… 🧤', 'cold');
      }
    }
  }

  // -------------------------------------------------------------------------
  // Messages from the screen
  // -------------------------------------------------------------------------
  api.onMessage(m => {
    if (!m || !m.phase) return;
    const meId = api.me && api.me.id;

    if (m.phase === 'format') {
      role = 'watch'; phase = 'format';
      renderRoleChip();
      stopSweep(); stopClock();
      stage.innerHTML = `
        <div class="pk-msg"><div class="em">⚽</div><div class="t">Penalty Shootout</div><div class="s">How many kicks each?</div></div>
        <div class="fmt" id="pkFmt">
          <button data-k="3">3<span>QUICK FIRE</span></button>
          <button data-k="5">5<span>CLASSIC</span></button>
        </div>`;
      $('#pkFmt').addEventListener('click', e => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        api.vibrate(20);
        api.send({ type: 'format', kicks: Number(b.dataset.k) });
      });
      miniEl.textContent = 'Pick a format on any phone';
      return;
    }

    phase = m.phase;
    const newRole = m.takerId === meId ? 'shoot' : m.keeperId === meId ? 'keep' : 'watch';
    const changed = newRole !== role;
    role = newRole;
    if (changed) renderRoleChip();

    // scoreboard line
    const sd = m.sudden ? ' · ⚡SD' : '';
    miniEl.innerHTML = `<b>${m.scoreA ?? 0} – ${m.scoreB ?? 0}</b><br>${esc(m.nameA || '')} v ${esc(m.nameB || '')}${sd}`;

    if (phase === 'intro' || phase === 'sudden') {
      aim = { x: 0, y: 0.3 }; power = 0.5; sweepDir = 1; armed = false;
      renderStage();
      if (phase === 'sudden') setHint('SUDDEN DEATH — one kick each ⚡', 'hot');
      else if (role === 'shoot') setHint('You are on the spot ⚽', 'hot');
      else if (role === 'keep') setHint('You are in goal 🧤', 'cold');
      api.vibrate(15);
      return;
    }

    if (phase === 'ready') {
      if (changed || !stage.querySelector('.goal')) renderStage();
      armed = true;
      applyPhase();
      if (m.aimMs && (role === 'shoot' || role === 'keep')) startClock(m.aimMs);
      api.vibrate(role === 'watch' ? 0 : 20);
      return;
    }

    if (phase === 'runup') { applyPhase(); return; }

    if (phase === 'dived') {
      if (role === 'shoot') setHint('Keeper has committed… now shoot!', 'hot');
      return;
    }

    if (phase === 'result') {
      armed = false; stopSweep(); stopClock();
      const btn = $('#pkShoot'); if (btn) btn.disabled = true;
      // show where the ball actually went, on the keeper's grid
      const zones = $('#pkZones');
      if (zones && m.ballX != null) {
        zones.classList.add('locked');
        const col = m.ballX < -1.2 ? 0 : m.ballX > 1.2 ? 2 : 1;
        const row = m.ballY > 1.2 ? 0 : 1;
        const cell = zones.children[row * 3 + col];
        if (cell) cell.classList.add('ball');
      }
      const o = m.outcome;
      if (role === 'shoot') {
        if (o === 'goal') { setHint('GOAL! ⚽ Buried it', 'hot'); api.vibrate([25, 50, 25, 50]); }
        else if (o === 'save') { setHint('Saved 🧤 — they read you', 'cold'); api.vibrate([40, 60]); }
        else if (o === 'post') { setHint('Off the woodwork! 🥅', 'hot'); api.vibrate([30, 40, 30]); }
        else { setHint('Wide! 😖 Off target', 'cold'); api.vibrate(60); }
      } else if (role === 'keep') {
        if (o === 'save') { setHint('SAVED IT! 🧤 Huge', 'cold'); api.vibrate([25, 50, 25, 50]); }
        else if (o === 'goal') { setHint('Beaten — into the net ⚽'); api.vibrate(50); }
        else { setHint("Missed the target — you're off the hook 😅", 'cold'); api.vibrate(25); }
      }
      return;
    }

    if (phase === 'over') {
      role = 'watch'; armed = false; stopSweep(); stopClock();
      renderRoleChip();
      const won = m.winnerId && meId && m.winnerId === meId;
      stage.innerHTML = `
        <div class="pk-msg">
          <div class="em">${won ? '🏆' : '⚽'}</div>
          <div class="t">${won ? 'You win the shootout!' : esc(m.winnerName || '') + ' wins'}</div>
          <div class="s">${m.scoreA ?? 0} – ${m.scoreB ?? 0} · tap below for another shootout</div>
        </div>
        <button class="act" id="pkAgain">↻ PLAY AGAIN</button>`;
      $('#pkAgain').addEventListener('click', () => api.send({ type: 'next' }));
      api.vibrate(won ? [30, 60, 30, 60, 80] : 40);
      return;
    }
  });

  function renderRoleChip() {
    roleEl.className = 'pk-role ' + role;
    roleEl.textContent = role === 'shoot' ? '⚽ TAKING' : role === 'keep' ? '🧤 KEEPING' : '👀 WATCHING';
  }

  return {
    start() {
      renderRoleChip();
      stage.innerHTML = `<div class="pk-msg"><div class="em">⚽</div><div class="t">Get ready</div><div class="s">the shootout is loading on the big screen</div></div>`;
    },
    destroy() { stopSweep(); stopClock(); },
  };
}
