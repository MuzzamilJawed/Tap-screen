// Thumb Sprint — controller.
// A landscape gamepad: big LEFT pad and RIGHT pad on the two sides with a small
// console between them. Alternate LEFT / RIGHT to sprint. Before the race you
// pick your runner.
import { CHARACTERS } from '/shared/sprint-characters.js';

export function createController(api) {
  const root = api.root;
  let phase = 'wait';
  let expected = 'L';
  let picked = null;

  root.innerHTML = `
    <style>
      .sc { position:fixed; inset:0; background:#080a06; overflow:hidden;
            font-family:'Segoe UI',system-ui,sans-serif; user-select:none; -webkit-user-select:none; }

      /* ---- character select (before the race) ---- */
      .sc-select { position:absolute; inset:0; display:flex; flex-direction:column;
                   padding:20px 18px calc(18px + env(safe-area-inset-bottom)); gap:14px; }
      .sc-sel-h { text-align:center; }
      .sc-sel-h b { font-size:22px; font-weight:900; letter-spacing:-.01em; }
      .sc-sel-h span { display:block; color:var(--muted); font-size:13px; margin-top:3px; }
      .sc-chars { flex:1; display:grid; grid-template-columns:1fr 1fr 1fr; gap:12px; align-content:center; }
      .sc-char { position:relative; border-radius:20px; padding:14px 8px 12px; text-align:center;
                 background:#12150e; border:2px solid var(--line); transition:transform .1s ease, border-color .1s ease; }
      .sc-char:active { transform:scale(.96); }
      .sc-char.on { border-color:#fff; box-shadow:0 0 0 3px #ffffff22, 0 12px 26px -12px #000; }
      .sc-char .ring { width:56px; height:56px; margin:0 auto 8px; border-radius:50%;
                       display:grid; place-items:center; font-size:28px; }
      .sc-char .nm { font-weight:800; font-size:14px; }
      .sc-char .tick { position:absolute; top:8px; right:10px; color:#fff; font-size:14px; opacity:0; }
      .sc-char.on .tick { opacity:1; }
      .sc-sel-foot { text-align:center; color:var(--muted); font-size:13px; min-height:18px; }

      /* ---- play pads (landscape gamepad) ---- */
      .sc-play { position:absolute; inset:0; display:flex; }
      .sc-pad { flex:1; position:relative; display:flex; flex-direction:column; align-items:center;
                justify-content:center; gap:20px; border:none; color:#e9ecdf; touch-action:manipulation;
                background:radial-gradient(120% 80% at 50% 45%, #16190f, #0a0c07); transition:filter .08s ease; }
      .sc-pad:active { filter:brightness(1.15); }
      .sc-dot { width:128px; height:128px; border-radius:50%; background:#0d100a; border:4px solid #2a2f22;
                display:grid; place-items:center; font-size:56px; font-weight:900; color:#3a4030;
                transition:transform .06s ease, box-shadow .15s ease, background .1s ease, color .1s ease; }
      .sc-lbl { font-size:30px; font-weight:900; letter-spacing:.22em; text-shadow:0 2px 10px #000; }
      .sc-pad.left.next  .sc-dot { border-color:#a3e635; color:#a3e635; box-shadow:0 0 34px 6px #a3e63566; animation:scp .7s ease-in-out infinite; }
      .sc-pad.right.next .sc-dot { border-color:#fb923c; color:#fb923c; box-shadow:0 0 34px 6px #fb923c66; animation:scp .7s ease-in-out infinite; }
      .sc-pad.left:active  .sc-dot { background:#a3e635; color:#0a0c08; transform:scale(1.1); }
      .sc-pad.right:active .sc-dot { background:#fb923c; color:#0a0c08; transform:scale(1.1); }
      @keyframes scp { 0%,100%{ transform:scale(1);} 50%{ transform:scale(1.07);} }

      .sc-mid { width:26%; max-width:250px; flex:none; display:flex; flex-direction:column; align-items:center;
                justify-content:space-between; padding:18px 10px; background:#0a0c07;
                border-left:1px solid #1c2113; border-right:1px solid #1c2113; z-index:3; }
      .sc-brand { font-weight:900; letter-spacing:.18em; font-size:16px; color:#e9ecdf; text-align:center; line-height:1.3; }
      .sc-status { font-weight:900; font-size:22px; color:var(--accent); text-align:center; }
      .sc-who { font-size:13px; color:var(--muted); font-weight:700; text-align:center; min-height:16px; }
      .sc-meter { width:100%; height:14px; border-radius:8px; background:#0d100a; border:1px solid #1c2113; overflow:hidden; }
      .sc-meter > i { display:block; height:100%; width:0%; border-radius:8px;
                      background:linear-gradient(90deg,var(--accent),var(--accent2)); transition:width .12s ease; }
      .sc-hide { display:none !important; }
      .sc-rotate { position:absolute; top:8px; left:0; right:0; text-align:center; color:#fff;
                   font-size:12px; letter-spacing:.04em; z-index:9; pointer-events:none; background:#000000aa; padding:5px; }
      @media (orientation:landscape) { .sc-rotate { display:none; } }

      /* On a portrait phone, present the pads as a landscape controller. */
      @media (orientation:portrait) {
        #scPlay:not(.sc-hide) {
          position:fixed; top:0; left:100vw; width:100vh; height:100vw;
          transform-origin:0 0; transform:rotate(90deg);
        }
      }
    </style>

    <div class="sc">
      <div class="sc-select" id="scSelect">
        <div class="sc-sel-h"><b>Choose your runner</b><span>tap to pick — you can change until GO</span></div>
        <div class="sc-chars" id="scChars"></div>
        <div class="sc-sel-foot" id="scFoot">waiting for the host to start…</div>
      </div>

      <div class="sc-play sc-hide" id="scPlay">
        <div class="sc-rotate">↻ turn your phone sideways — hold it like a controller</div>
        <button class="sc-pad left" id="padL"><span class="sc-dot">◄</span><span class="sc-lbl">LEFT</span></button>
        <div class="sc-mid">
          <div class="sc-brand">THUMB<br>SPRINT</div>
          <div class="sc-status" id="scStatus">READY</div>
          <div class="sc-who" id="scWho"></div>
          <div class="sc-meter"><i id="scMeter"></i></div>
        </div>
        <button class="sc-pad right" id="padR"><span class="sc-dot">►</span><span class="sc-lbl">RIGHT</span></button>
      </div>
    </div>`;

  const $ = s => root.querySelector(s);
  const selectView = $('#scSelect'), playView = $('#scPlay');
  const charsBox = $('#scChars'), foot = $('#scFoot');
  const padL = $('#padL'), padR = $('#padR');
  const statusEl = $('#scStatus'), meter = $('#scMeter'), whoEl = $('#scWho');

  // ---- character picker ---------------------------------------------------
  CHARACTERS.forEach(c => {
    const b = document.createElement('button');
    b.className = 'sc-char'; b.dataset.id = c.id;
    b.innerHTML = `<span class="tick">✓</span>
      <span class="ring" style="background:${c.color}22;border:2px solid ${c.color}">${c.emoji}</span>
      <span class="nm" style="color:${c.color}">${c.name}</span>`;
    b.addEventListener('click', () => pick(c.id));
    charsBox.appendChild(b);
  });
  function pick(id) {
    picked = id;
    charsBox.querySelectorAll('.sc-char').forEach(el => el.classList.toggle('on', el.dataset.id === id));
    api.vibrate(14);
    api.send({ type: 'char', char: id });
    const c = CHARACTERS.find(x => x.id === id);
    whoEl.textContent = c ? c.name : '';
    whoEl.style.color = c ? c.color : '';
  }

  // ---- pads ---------------------------------------------------------------
  function highlight() {
    padL.classList.toggle('next', phase === 'go' && expected === 'L');
    padR.classList.toggle('next', phase === 'go' && expected === 'R');
  }
  function step(foot, e) {
    if (e) e.preventDefault();
    if (phase !== 'go') return;
    const good = foot === expected;
    api.send({ type: 'step', foot });
    if (good) { expected = expected === 'L' ? 'R' : 'L'; pace = Math.min(1, pace + 0.14); api.vibrate(16); }
    else api.vibrate(6);
    highlight();
  }
  padL.addEventListener('touchstart', e => step('L', e), { passive: false });
  padR.addEventListener('touchstart', e => step('R', e), { passive: false });
  padL.addEventListener('mousedown', e => step('L', e));
  padR.addEventListener('mousedown', e => step('R', e));

  let pace = 0, paceRAF = null;
  function paceLoop() {
    pace = Math.max(0, pace - 0.018);
    meter.style.width = Math.min(100, pace * 100) + '%';
    paceRAF = requestAnimationFrame(paceLoop);
  }

  // ---- phase wiring -------------------------------------------------------
  function setPhase(p, winner) {
    phase = p;
    if (p === 'go') {
      selectView.classList.add('sc-hide'); playView.classList.remove('sc-hide');
      expected = 'L'; statusEl.textContent = 'SPRINT!'; statusEl.style.color = '';
    } else if (p === 'done') {
      statusEl.textContent = winner ? `${winner} WINS` : 'FINISH';
    } else { // wait
      selectView.classList.remove('sc-hide'); playView.classList.add('sc-hide');
      foot.textContent = 'waiting for the host to start…';
      if (picked) api.send({ type: 'char', char: picked });
    }
    highlight();
  }

  api.onMessage(m => { if (m.phase) setPhase(m.phase, m.winner); });

  return {
    start() {
      const me = api.me;
      const def = CHARACTERS.find(c => c.color.toLowerCase() === (me && me.color || '').toLowerCase());
      pick(def ? def.id : CHARACTERS[0].id);
      setPhase('wait');
      paceLoop();
    },
    destroy() { if (paceRAF) cancelAnimationFrame(paceRAF); },
  };
}
