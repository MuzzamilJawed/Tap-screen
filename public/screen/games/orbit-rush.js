// Orbit Rush — screen side. Each player flies a ship with their phone joystick and
// collects stars in a shared arena. Most stars when the timer ends wins.
export function createGame(api) {
  const root = api.root;
  root.innerHTML = `
    <style>
      .or { position:absolute; inset:0; }
      .or canvas { position:absolute; inset:0; width:100%; height:100%; }
      .or-hud { position:absolute; top:24px; left:0; right:0; display:flex; justify-content:center; gap:26px; pointer-events:none; }
      .or-hud .s { display:flex; align-items:center; gap:10px; font-size:26px; font-weight:900;
                   background:rgba(15,16,28,.7); padding:8px 18px; border-radius:999px; border:1px solid var(--line); }
      .or-hud .s .dot { width:14px; height:14px; }
      .or-time { position:absolute; top:26px; right:34px; font-size:30px; font-weight:900; }
      .or-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
                   font-size:150px; font-weight:900; pointer-events:none; }
      .or-final { text-align:center; background:rgba(11,12,21,.8); padding:40px 60px; border-radius:24px; border:1px solid var(--line); }
      .or-final .big { font-size:58px; font-weight:900; }
      .or-final ol { list-style:none; padding:0; margin:20px 0 0; font-size:28px; }
      .or-foot { position:absolute; bottom:22px; left:0; right:0; text-align:center; color:var(--muted); font-size:18px; }
    </style>
    <div class="or">
      <canvas id="arena"></canvas>
      <div class="or-hud" id="hud"></div>
      <div class="or-time" id="time"></div>
      <div class="or-center" id="center"></div>
      <div class="or-foot">Steer with the joystick on your phone · Esc to exit</div>
    </div>`;

  const canvas = root.querySelector('#arena');
  const ctx = canvas.getContext('2d');
  const hud = root.querySelector('#hud');
  const timeEl = root.querySelector('#time');
  const centerEl = root.querySelector('#center');

  let W = 0, H = 0, dpr = Math.min(devicePixelRatio, 2);
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  setTimeout(resize, 0);

  const ships = new Map();  // playerId -> {x,y,vx,vy,dir:{x,y},color,name,score}
  const stars = [];
  let phase = 'countdown';
  let timeLeft = 45;
  let raf = null, timerIv = null;

  function spawnShips() {
    ships.clear();
    const list = api.players;
    list.forEach((p, i) => {
      const a = (i / Math.max(1, list.length)) * Math.PI * 2;
      ships.set(p.id, {
        x: (W || 1200) / 2 + Math.cos(a) * 120,
        y: (H || 700) / 2 + Math.sin(a) * 120,
        vx: 0, vy: 0, dir: { x: 0, y: 0 },
        color: p.color, name: p.name, score: 0,
      });
    });
  }

  function spawnStar() {
    const m = 60;
    stars.push({ x: m + Math.random() * ((W || 1200) - m * 2), y: 90 + Math.random() * ((H || 700) - 150), r: 0, born: performance.now() });
  }

  api.onInput((data) => {
    if (data.type !== 'joy') return;
    const s = ships.get(data.playerId);
    if (s) s.dir = { x: clamp(data.x), y: clamp(data.y) };
  });

  function renderHud() {
    const list = [...ships.entries()];
    hud.innerHTML = list.map(([id, s]) =>
      `<div class="s"><span class="dot" style="background:${s.color}"></span>${esc(s.name)} ${s.score}</div>`).join('');
  }

  function update(dt) {
    ships.forEach(s => {
      const accel = 900;
      s.vx += s.dir.x * accel * dt;
      s.vy += s.dir.y * accel * dt;
      const drag = Math.pow(0.0016, dt);
      s.vx *= drag; s.vy *= drag;
      s.x += s.vx * dt; s.y += s.vy * dt;
      // bounce off walls
      const pad = 22;
      if (s.x < pad) { s.x = pad; s.vx = Math.abs(s.vx) * .5; }
      if (s.x > W - pad) { s.x = W - pad; s.vx = -Math.abs(s.vx) * .5; }
      if (s.y < 70 + pad) { s.y = 70 + pad; s.vy = Math.abs(s.vy) * .5; }
      if (s.y > H - pad) { s.y = H - pad; s.vy = -Math.abs(s.vy) * .5; }
      // collect stars
      for (let i = stars.length - 1; i >= 0; i--) {
        const st = stars[i];
        if (Math.hypot(st.x - s.x, st.y - s.y) < 34) {
          stars.splice(i, 1);
          s.score++;
          api.toPlayers({ playerId: idOf(s), phase: 'grab', score: s.score });
        }
      }
    });
  }

  function idOf(ship) {
    for (const [id, s] of ships) if (s === ship) return id;
    return null;
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    // subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 70) { ctx.beginPath(); ctx.moveTo(x, 60); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 60; y < H; y += 70) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const now = performance.now();
    stars.forEach(st => {
      st.r = 14 + Math.sin(now / 200 + st.born) * 3;
      drawStar(st.x, st.y, st.r, '#fbbf24');
    });

    ships.forEach(s => {
      const ang = Math.atan2(s.vy, s.vx);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(ang + Math.PI / 2);
      // glow
      ctx.shadowColor = s.color; ctx.shadowBlur = 18;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(0, -20); ctx.lineTo(14, 16); ctx.lineTo(0, 8); ctx.lineTo(-14, 16);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff';
      ctx.font = '700 16px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(s.name, s.x, s.y - 28);
    });
  }

  function drawStar(x, y, r, color) {
    ctx.save(); ctx.translate(x, y);
    ctx.shadowColor = color; ctx.shadowBlur = 16; ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * 0.45;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (phase === 'play') update(dt);
    draw();
    renderHud();
    raf = requestAnimationFrame(loop);
  }

  function startCountdown() {
    phase = 'countdown';
    spawnShips();
    stars.length = 0;
    let n = 3;
    centerEl.textContent = n;
    api.toPlayers({ phase: 'wait' });
    const iv = setInterval(() => {
      n--;
      if (n > 0) centerEl.textContent = n;
      else if (n === 0) centerEl.textContent = 'GO!';
      else { clearInterval(iv); centerEl.textContent = ''; beginPlay(); }
    }, 750);
  }

  function beginPlay() {
    phase = 'play';
    timeLeft = 45;
    timeEl.textContent = timeLeft;
    for (let i = 0; i < 5; i++) spawnStar();
    api.toPlayers({ phase: 'go' });
    clearInterval(timerIv);
    timerIv = setInterval(() => {
      timeLeft--;
      timeEl.textContent = timeLeft;
      if (stars.length < 6 && Math.random() < 0.8) spawnStar();
      if (timeLeft <= 0) { clearInterval(timerIv); endGame(); }
    }, 1000);
  }

  function endGame() {
    phase = 'done';
    timeEl.textContent = '';
    const ranked = [...ships.values()].sort((a, b) => b.score - a.score);
    const medals = ['🥇', '🥈', '🥉'];
    centerEl.innerHTML = `<div class="or-final"><div class="big">🚀 Time!</div>
      <ol>${ranked.map((s, i) => `<li style="color:${s.color}">${medals[i] || '·'} ${esc(s.name)} — ${s.score} ⭐</li>`).join('') || '<li>No players</li>'}</ol>
      <div style="color:var(--muted);margin-top:22px;font-size:20px">Enter to play again · Esc to exit</div></div>`;
    api.toPlayers({ phase: 'done' });
  }

  function replay(e) {
    if (phase !== 'done') return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    centerEl.innerHTML = '';
    startCountdown();
  }
  window.addEventListener('keydown', replay);

  function clamp(v) { return Math.max(-1, Math.min(1, v || 0)); }
  function esc(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}

  return {
    start() { last = performance.now(); raf = requestAnimationFrame(loop); startCountdown(); },
    onPlayers(list) {
      if (phase === 'countdown') spawnShips();
      else list.forEach(p => { if (!ships.has(p.id)) {
        ships.set(p.id, { x: W/2, y: H/2, vx:0, vy:0, dir:{x:0,y:0}, color:p.color, name:p.name, score:0 });
      }});
    },
    destroy() {
      cancelAnimationFrame(raf); clearInterval(timerIv);
      window.removeEventListener('keydown', replay); ro.disconnect();
    },
  };

  // kick the render loop
  ;
}
