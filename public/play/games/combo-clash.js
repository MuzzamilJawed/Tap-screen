// Combo Clash — controller (landscape gamepad with a charging TURBO meter).
// Left thumb = left limbs, right thumb = right limbs. Landing hits charges the
// TURBO power bar; when it's FULL you can arm TURBO for a devastating next strike.
export function createController(api) {
  const root = api.root;
  let phase = 'wait';     // wait | fight | ko | spectator
  let power = 0;          // 0..100 turbo charge
  let armed = false;      // turbo armed for the next strike
  const CHARGE = 9;       // power gained per landed hit

  root.innerHTML = `
    <style>
      .cf { position:fixed; top:0; left:0; width:100vw; height:100vh; background:#0a0806;
            font-family:'Segoe UI',system-ui,sans-serif; user-select:none; -webkit-user-select:none; overflow:hidden; }
      @media (orientation:portrait) {
        .cf { top:0; left:100vw; width:100vh; height:100vw; transform-origin:0 0; transform:rotate(90deg); }
      }
      .cf-rotate { position:absolute; top:6px; left:0; right:0; text-align:center; z-index:9; pointer-events:none;
                   color:#fff; font-size:12px; letter-spacing:.03em; background:#000000aa; padding:5px; }
      @media (orientation:landscape) { .cf-rotate { display:none; } }

      .cf-pad { position:absolute; inset:0; display:flex; padding:12px; gap:12px; }
      .cf-col { flex:1; display:flex; flex-direction:column; gap:12px; }

      .atk { flex:1; border-radius:26px; border:2px solid #ffffff14; color:#0a0c08; font-weight:900;
             display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
             position:relative; font-size:20px; letter-spacing:.02em; touch-action:manipulation;
             transition:transform .05s ease, filter .1s ease, box-shadow .12s ease; }
      .atk .ico { font-size:46px; line-height:1; }
      .atk .sub { font-size:12px; opacity:.72; font-weight:800; }
      .atk .side { position:absolute; top:12px; left:16px; font-size:15px; font-weight:900; opacity:.55; }
      .atk:active { transform:scale(.95); filter:brightness(1.15); }
      .lp { background:radial-gradient(circle at 50% 30%,#fca5a5,#ef4444); }
      .lk { background:radial-gradient(circle at 50% 30%,#93c5fd,#3b82f6); }
      .rp { background:radial-gradient(circle at 50% 30%,#fdba74,#f97316); }
      .rk { background:radial-gradient(circle at 50% 30%,#67e8f9,#06b6d4); }
      .cf.armed .atk { box-shadow:0 0 0 3px #fde047, 0 0 26px #fde047aa; }

      .cf-center { width:27%; max-width:270px; flex:none; display:flex; flex-direction:column;
                   align-items:center; gap:8px; padding:8px 6px; }
      .cf-brand { font-weight:900; letter-spacing:.14em; font-size:15px; color:#e9ecdf; text-align:center; }
      .cf-brand b { color:#ef4444; }
      .cf-status { flex:1; display:flex; align-items:center; justify-content:center; text-align:center;
                   font-weight:900; font-size:18px; color:var(--accent); }
      .cf-status small { display:block; color:var(--muted); font-weight:700; font-size:11px; margin-top:2px; }

      .cf-power { width:100%; }
      .cf-power-label { display:flex; justify-content:space-between; font-size:11px; font-weight:800;
                        letter-spacing:.06em; color:var(--muted); margin-bottom:4px; }
      .cf-power-label b { color:#fde047; }
      .cf-meter { height:14px; border-radius:8px; background:#0d100a; border:1px solid #2a2f22; overflow:hidden;
                  box-shadow:inset 0 2px 6px #0008; }
      .cf-meter > i { display:block; height:100%; width:0%; border-radius:8px;
                      background:linear-gradient(90deg,#f97316,#fde047); transition:width .14s ease; }
      .cf.ready .cf-meter > i { animation:cfpulse .8s ease-in-out infinite; }
      @keyframes cfpulse { 0%,100%{ filter:brightness(1) } 50%{ filter:brightness(1.5) } }

      .cf-combo { width:100%; height:78px; border-radius:20px; font-weight:900; font-size:19px; letter-spacing:.08em;
                  color:#3a2c05; background:radial-gradient(circle at 50% 30%,#fef08a,#f59e0b); border:2px solid #ffffff22;
                  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
                  transition:transform .06s ease, filter .1s ease, box-shadow .12s ease; }
      .cf-combo .tag { font-size:11px; letter-spacing:.03em; opacity:.8; }
      .cf-combo:disabled { opacity:.45; filter:grayscale(.55); }
      .cf.ready .cf-combo { box-shadow:0 0 26px #fde047; animation:cfpulse .8s ease-in-out infinite; }
      .cf-combo:active { transform:scale(.96); }

      .cf.cf-dim .atk, .cf.cf-dim .cf-combo { opacity:.42; filter:grayscale(.5); pointer-events:none; }
      .cf-spec { position:absolute; inset:0; display:none; align-items:center; justify-content:center; text-align:center;
                 background:#0a0806; color:var(--muted); font-size:22px; font-weight:800; padding:30px; z-index:6; }
    </style>

    <div class="cf" id="cf">
      <div class="cf-rotate">↻ turn your phone sideways — hold it like a controller</div>
      <div class="cf-pad">
        <div class="cf-col">
          <button class="atk lp" data-limb="LP"><span class="side">L</span><span class="ico">🥊</span>PUNCH</button>
          <button class="atk lk" data-limb="LK"><span class="side">L</span><span class="ico">🦵</span>KICK</button>
        </div>
        <div class="cf-center">
          <div class="cf-brand">COMBO <b>CLASH</b></div>
          <div class="cf-status" id="cfStatus">GET READY<small>punch · kick</small></div>
          <div class="cf-power">
            <div class="cf-power-label"><span>TURBO POWER</span><b id="cfPct">0%</b></div>
            <div class="cf-meter"><i id="cfMeter"></i></div>
          </div>
          <button class="cf-combo" id="cfCombo" disabled>⚡ TURBO<span class="tag" id="cfComboTag">charging…</span></button>
        </div>
        <div class="cf-col">
          <button class="atk rp" data-limb="RP"><span class="side">R</span><span class="ico">🥊</span>PUNCH</button>
          <button class="atk rk" data-limb="RK"><span class="side">R</span><span class="ico">🦵</span>KICK</button>
        </div>
      </div>
      <div class="cf-spec" id="cfSpec"></div>
    </div>`;

  const $ = s => root.querySelector(s);
  const cf = $('#cf'), statusEl = $('#cfStatus'), spec = $('#cfSpec'), comboBtn = $('#cfCombo'),
        pad = root.querySelector('.cf-pad'), meter = $('#cfMeter'), pctEl = $('#cfPct'), comboTag = $('#cfComboTag');

  function renderPower() {
    meter.style.width = power + '%';
    pctEl.textContent = Math.round(power) + '%';
    const full = power >= 100;
    cf.classList.toggle('ready', full && phase === 'fight' && !armed);
    cf.classList.toggle('armed', armed);
    comboBtn.disabled = !full || phase !== 'fight' || armed;
    comboTag.textContent = armed ? 'STRIKE NOW!' : (full ? 'tap to unleash' : 'charging…');
    comboBtn.firstChild.textContent = armed ? '⚡ ARMED ' : (full ? '⚡ TURBO READY ' : '⚡ TURBO ');
  }

  function armTurbo() {
    if (power < 100 || phase !== 'fight' || armed) return;
    armed = true; api.vibrate(30); renderPower();
  }

  function strike(limb, e) {
    if (e) e.preventDefault();
    if (phase !== 'fight') return;
    if (armed) {
      api.send({ type: 'attack', limb, heavy: true, turbo: true });
      api.vibrate(40);
      armed = false; power = 0;
    } else {
      api.send({ type: 'attack', limb, heavy: false });
      api.vibrate(12);
      power = Math.min(100, power + CHARGE);
    }
    renderPower();
  }

  root.querySelectorAll('.atk').forEach(btn => {
    const limb = btn.dataset.limb;
    btn.addEventListener('touchstart', e => strike(limb, e), { passive: false });
    btn.addEventListener('mousedown', e => strike(limb, e));
  });
  comboBtn.addEventListener('touchstart', e => { e.preventDefault(); armTurbo(); }, { passive: false });
  comboBtn.addEventListener('mousedown', e => { e.preventDefault(); armTurbo(); });

  function setPhase(p, winner, fightersList) {
    phase = p;
    const meId = api.me && api.me.id;
    const amFighter = !Array.isArray(fightersList) || fightersList.includes(meId);
    if (p === 'fight' && !amFighter) {
      spec.style.display = 'flex'; pad.style.display = 'none';
      spec.textContent = '👀 Watching the fight — winner stays!';
      return;
    }
    spec.style.display = 'none'; pad.style.display = 'flex';
    cf.classList.toggle('cf-dim', p !== 'fight');
    if (p === 'fight') { statusEl.innerHTML = 'FIGHT!<small>fill turbo to unleash</small>'; power = 0; armed = false; }
    else if (p === 'ko') statusEl.innerHTML = winner ? `${esc(winner)}<small>wins the round</small>` : 'ROUND OVER';
    else statusEl.innerHTML = 'GET READY<small>punch · kick</small>';
    renderPower();
  }
  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

  api.onMessage(m => { if (m.phase) setPhase(m.phase, m.winner, m.fighters); });

  return {
    start() { setPhase('wait'); renderPower(); },
    destroy() {},
  };
}
