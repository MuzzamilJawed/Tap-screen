// Sling Storm — controller (the phone IS the slingshot).
// A slingshot with a loaded projectile sits on your screen. Touch and drag the
// pouch BACK to stretch the elastic — how far you pull sets the power, the angle
// of your pull sets the launch arc. Release to fire it across the big screen and
// burst balloons. Live aim is streamed to the screen so you see the arc there.
export function createController(api) {
  const root = api.root;

  let phase = 'wait';        // wait | aim | flying | over
  let myTurn = false;
  let dragging = false;
  let anchor = { x: 0, y: 0 };     // fork centre (rest position of the pouch)
  let pull = { x: 0, y: 0 };       // current pouch offset from anchor (screen px)
  let maxStretch = 160;
  let lastSend = 0;
  const DEG = Math.PI / 180;
  const A_MIN = 10 * DEG, A_MAX = 80 * DEG;

  root.innerHTML = `
    <style>
      .sl { position:fixed; inset:0; background:radial-gradient(120% 90% at 50% 0%, #1b2a3a, #0a0f16 70%);
            font-family:'Segoe UI',system-ui,sans-serif; user-select:none; -webkit-user-select:none;
            overflow:hidden; touch-action:none; }
      .sl-top { position:absolute; top:0; left:0; right:0; display:flex; justify-content:space-between;
                align-items:center; padding:12px 16px; z-index:4; }
      .sl-score { display:flex; align-items:center; gap:8px; font-weight:900; font-size:15px; }
      .sl-score .n { font-size:26px; line-height:1; }
      .sl-badge { text-align:center; }
      .sl-badge .b { font-weight:900; letter-spacing:.16em; font-size:13px; color:#9fe7c9; }
      .sl-status { position:absolute; top:52px; left:0; right:0; text-align:center; z-index:4;
                   font-weight:900; font-size:19px; padding:0 20px; transition:color .2s; }
      .sl-status small { display:block; font-weight:700; font-size:12px; color:#8ba0b5; margin-top:3px; }

      .sl-stage { position:absolute; inset:0; z-index:2; }
      svg { position:absolute; inset:0; width:100%; height:100%; }
      .band { stroke:#f4cf8a; stroke-width:9; stroke-linecap:round; }
      .fork { stroke:#8b5a2b; stroke-width:16; stroke-linecap:round; }
      .fork-in { stroke:#a9743d; stroke-width:7; stroke-linecap:round; }
      .power-arc { fill:none; stroke-width:10; stroke-linecap:round; opacity:.9; }
      .pouch { filter:drop-shadow(0 6px 10px #0009); }

      .sl-meter { position:absolute; bottom:20px; left:20px; right:20px; z-index:4; }
      .sl-meter .row { display:flex; justify-content:space-between; font-size:12px; font-weight:800;
                       letter-spacing:.05em; color:#8ba0b5; margin-bottom:5px; }
      .sl-meter .row b { color:#fde047; }
      .sl-bar { height:14px; border-radius:8px; background:#0d141c; border:1px solid #26313d; overflow:hidden;
                box-shadow:inset 0 2px 6px #0008; }
      .sl-bar > i { display:block; height:100%; width:0%; border-radius:8px;
                    background:linear-gradient(90deg,#22c55e,#fde047,#f97316); transition:width .06s linear; }
      .sl-hint { position:absolute; bottom:64px; left:0; right:0; text-align:center; z-index:4;
                 color:#7f93a8; font-size:13px; }

      .sl-cover { position:absolute; inset:0; z-index:6; display:none; flex-direction:column;
                  align-items:center; justify-content:center; text-align:center; gap:8px; padding:30px;
                  background:rgba(8,12,18,.82); backdrop-filter:blur(4px); }
      .sl-cover .em { font-size:64px; }
      .sl-cover .t { font-size:26px; font-weight:900; }
      .sl-cover .s { font-size:15px; color:#8ba0b5; }
      .sl.dim .sl-stage, .sl.dim .sl-meter, .sl.dim .sl-hint { opacity:.35; pointer-events:none; }
    </style>

    <div class="sl" id="sl">
      <div class="sl-top">
        <div class="sl-score" id="slL"><span class="dot" style="background:#34d399"></span><span class="n">0</span></div>
        <div class="sl-badge"><div class="b">SLING · STORM</div></div>
        <div class="sl-score" id="slR" style="flex-direction:row-reverse"><span class="dot" style="background:#fb923c"></span><span class="n">0</span></div>
      </div>
      <div class="sl-status" id="slStatus">Waiting…</div>

      <div class="sl-stage" id="slStage">
        <svg id="slSvg" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line class="fork"    id="forkStem" x1="50" y1="78" x2="50" y2="42"/>
          <line class="fork"    id="forkL"    x1="50" y1="44" x2="40" y2="30"/>
          <line class="fork"    id="forkR"    x1="50" y1="44" x2="60" y2="30"/>
          <line class="band"    id="bandL"/>
          <line class="band"    id="bandR"/>
          <path  class="power-arc" id="arc"/>
          <g class="pouch" id="pouch">
            <circle id="ball" r="7" fill="#3a2b1a" stroke="#f4cf8a" stroke-width="2"/>
            <text id="ballFace" x="0" y="4" font-size="9" text-anchor="middle">🎯</text>
          </g>
        </svg>
      </div>

      <div class="sl-hint" id="slHint">drag the ball back & down · release to fire</div>
      <div class="sl-meter" id="slMeter">
        <div class="row"><span>POWER</span><b id="slPct">0%</b></div>
        <div class="sl-bar"><i id="slBar"></i></div>
      </div>

      <div class="sl-cover" id="slCover">
        <div class="em" id="covEm">👀</div>
        <div class="t" id="covT">Waiting</div>
        <div class="s" id="covS"></div>
      </div>
    </div>`;

  const $ = s => root.querySelector(s);
  const sl = $('#sl'), svg = $('#slSvg'), stage = $('#slStage');
  const bandL = $('#bandL'), bandR = $('#bandR'), pouch = $('#pouch'), arc = $('#arc');
  const statusEl = $('#slStatus'), hint = $('#slHint');
  const barEl = $('#slBar'), pctEl = $('#slPct');
  const cover = $('#slCover'), covEm = $('#covEm'), covT = $('#covT'), covS = $('#covS');
  const scoreL = $('#slL'), scoreR = $('#slR');

  // Work in the SVG's 0..100 space; convert touch px -> svg units.
  function toSvg(clientX, clientY) {
    const r = svg.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * 100, y: ((clientY - r.top) / r.height) * 100 };
  }

  // Rest anchor = the fork mouth (top of the Y). Max stretch in svg units.
  anchor = { x: 50, y: 40 };
  maxStretch = 46;

  function setPouch(px, py) {
    pouch.setAttribute('transform', `translate(${px}, ${py})`);
    // bands from the two fork tips to the pouch
    bandL.setAttribute('x1', 40); bandL.setAttribute('y1', 30);
    bandL.setAttribute('x2', px); bandL.setAttribute('y2', py);
    bandR.setAttribute('x1', 60); bandR.setAttribute('y1', 30);
    bandR.setAttribute('x2', px); bandR.setAttribute('y2', py);
  }
  setPouch(anchor.x, anchor.y);

  // Compute launch angle + power from the current pull.
  function aimFromPull() {
    // pull vector: how far the ball moved from rest (dx right, dy down)
    const dx = pull.x, dy = pull.y;
    const len = Math.hypot(dx, dy);
    const power = Math.max(0, Math.min(1, len / maxStretch));
    // launch is opposite the pull; elevation from the vertical pull component.
    // pulling straight down => steep (near 80°); pulling more sideways => flatter.
    let angle = Math.atan2(Math.max(0, dy), Math.abs(dx) + 0.0001);
    angle = Math.max(A_MIN, Math.min(A_MAX, angle));
    return { angle, power };
  }

  function drawArcPreview(angle, power) {
    // little dotted arc on the phone as feedback (screen shows the real one)
    const speed = 20 + power * 40;
    let x = 50, y = 40, vx = Math.cos(angle) * speed * 0.5, vy = -Math.sin(angle) * speed * 0.5;
    let d = `M ${x} ${y}`;
    for (let i = 0; i < 20; i++) { vy += 3.2; x += vx * 0.06; y += vy * 0.06; if (y > 100 || x > 100) break; d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`; }
    arc.setAttribute('d', d);
    arc.setAttribute('stroke', power > .66 ? '#f97316' : power > .33 ? '#fde047' : '#22c55e');
  }
  function clearArc() { arc.setAttribute('d', ''); }

  function renderMeter(power) {
    barEl.style.width = Math.round(power * 100) + '%';
    pctEl.textContent = Math.round(power * 100) + '%';
  }

  // ---- drag handling ------------------------------------------------------
  function start(clientX, clientY, e) {
    if (!myTurn || phase !== 'aim') return;
    if (e) e.preventDefault();
    dragging = true;
    move(clientX, clientY);
  }
  function move(clientX, clientY) {
    if (!dragging) return;
    const p = toSvg(clientX, clientY);
    let dx = p.x - anchor.x, dy = p.y - anchor.y;
    // clamp to max stretch radius
    const len = Math.hypot(dx, dy);
    if (len > maxStretch) { dx = dx / len * maxStretch; dy = dy / len * maxStretch; }
    pull = { x: dx, y: dy };
    setPouch(anchor.x + dx, anchor.y + dy);
    const { angle, power } = aimFromPull();
    renderMeter(power);
    drawArcPreview(angle, power);
    const now = performance.now();
    if (now - lastSend > 55) { lastSend = now; api.send({ type: 'aim', angle, power }); }
  }
  function end(e) {
    if (!dragging) return;
    if (e) e.preventDefault();
    dragging = false;
    const { angle, power } = aimFromPull();
    if (power < 0.06) { resetPouch(); return; }  // tap without a real pull
    api.vibrate(35);
    api.send({ type: 'fire', angle, power });
    // fling animation
    phase = 'flying'; myTurn = false;
    flingBall();
    statusEl.innerHTML = 'FIRE! 🚀<small>watch the big screen</small>';
    hint.textContent = '';
    clearArc(); renderMeter(0);
  }

  function flingBall() {
    const startX = anchor.x + pull.x, startY = anchor.y + pull.y;
    const { angle, power } = aimFromPull();
    const speed = 20 + power * 46;
    let x = 50, y = 40, vx = Math.cos(angle) * speed * 0.5, vy = -Math.sin(angle) * speed * 0.5;
    // hide bands during flight
    let f = 0;
    const iv = setInterval(() => {
      f++; vy += 3.4; x += vx * 0.06; y += vy * 0.06;
      setPouch(x, y);
      bandL.setAttribute('x2', 50); bandL.setAttribute('y2', 40);
      bandR.setAttribute('x2', 50); bandR.setAttribute('y2', 40);
      if (x > 108 || y > 108 || f > 26) { clearInterval(iv); resetPouch(); }
    }, 24);
  }

  function resetPouch() { pull = { x: 0, y: 0 }; setPouch(anchor.x, anchor.y); clearArc(); renderMeter(0); }

  // pointer/touch/mouse
  stage.addEventListener('touchstart', e => { const t = e.touches[0]; start(t.clientX, t.clientY, e); }, { passive: false });
  stage.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) { e.preventDefault(); move(t.clientX, t.clientY); } }, { passive: false });
  stage.addEventListener('touchend', e => end(e), { passive: false });
  stage.addEventListener('mousedown', e => start(e.clientX, e.clientY, e));
  const onMouseMove = e => move(e.clientX, e.clientY);
  const onMouseUp = e => end(e);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  // ---- messages from screen ----------------------------------------------
  function setScores(L, R) {
    if (L != null) scoreL.querySelector('.n').textContent = L;
    if (R != null) scoreR.querySelector('.n').textContent = R;
  }

  function onMsg(m) {
    if (m.type === 'score') { setScores(m.L, m.R); return; }
    if (m.type === 'turn') {
      setScores(m.L, m.R);
      const meId = api.me && api.me.id;
      myTurn = !!meId && m.activeId === meId;
      phase = 'aim';
      cover.style.display = 'none';
      resetPouch();
      if (myTurn) {
        sl.classList.remove('dim');
        statusEl.style.color = '#9fe7c9';
        statusEl.innerHTML = 'YOUR SHOT 🎯<small>stretch back & release</small>';
        hint.textContent = 'drag the ball back & down · release to fire';
        api.vibrate(20);
      } else {
        sl.classList.add('dim');
        statusEl.style.color = '#8ba0b5';
        statusEl.innerHTML = m.activeId ? 'Opponent is aiming…<small>hang tight</small>'
                                        : 'CPU is aiming… 🤖<small>hang tight</small>';
        hint.textContent = '';
      }
      return;
    }
    if (m.type === 'over') {
      phase = 'over'; myTurn = false; sl.classList.add('dim');
      setScores(m.L, m.R);
      cover.style.display = 'flex';
      covEm.textContent = m.winner ? '🏆' : '🤝';
      covT.textContent = m.winner ? `${m.winner} wins!` : "It's a draw!";
      covS.textContent = `Final: ${m.L} · ${m.R} — tap the big screen to play again`;
      return;
    }
  }
  api.onMessage(onMsg);

  return {
    start() {
      phase = 'wait'; myTurn = false; sl.classList.add('dim');
      statusEl.innerHTML = 'Get ready…<small>the match is loading</small>';
      resetPouch();
    },
    destroy() {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    },
  };
}
