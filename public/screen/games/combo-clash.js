// Combo Clash — screen side (3D fighting game).
// Two fighters trade blows: 4 limbs (left/right punch, left/right kick) plus a
// combo modifier for heavy variants. 1v1 between players, or vs the CPU when only
// one player has joined. Three selectable arenas: Ancient, Modern, Neon.
import * as THREE from '/vendor/three.module.js';

export function createGame(api) {
  const root = api.root;

  const ROUND_TIME = 60;
  const DMG = { LP: 5, RP: 5, LK: 8, RK: 8 };
  const COOLDOWN = { LP: 300, RP: 300, LK: 460, RK: 460 };
  const LIMB = { LP: 'armL', RP: 'armR', LK: 'legL', RK: 'legR' };
  const GUARD = { armL: -0.85, armR: -0.85, legL: 0, legR: 0 };

  const THEMES = [
    { id: 'ancient', name: 'Ancient', bg: 0x2a2013, floor: 0x6b5638, tag: 'Temple ruins' },
    { id: 'modern',  name: 'Modern',  bg: 0x0e131c, floor: 0x2a2f38, tag: 'City rooftop' },
    { id: 'neon',    name: 'Neon',    bg: 0x08040f, floor: 0x120a1f, tag: 'Cyber arena' },
  ];

  let fighters = [];
  const fighterByPlayer = new Map();
  let state = 'arena';   // arena | countdown | fighting | ko
  let raf = null, lastT = 0, roundEndsAt = 0, timeLeft = ROUND_TIME, cdIv = null;
  const sparks = [];

  root.innerHTML = `
    <style>
      .cc-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; }
      .cc-bars { position:absolute; top:24px; left:30px; right:30px; display:flex; align-items:flex-start; gap:20px; }
      .cc-side { flex:1; }
      .cc-side.r { text-align:right; }
      .cc-name { font-weight:900; font-size:22px; letter-spacing:.02em; margin-bottom:6px; text-shadow:0 2px 8px #000; }
      .cc-bar { height:20px; border-radius:10px; background:#0008; border:2px solid #ffffff22; overflow:hidden; }
      .cc-bar > i { display:block; height:100%; transition:width .12s ease;
                    background:linear-gradient(90deg,#22c55e,#a3e635); }
      .cc-side.r .cc-bar > i { margin-left:auto; background:linear-gradient(270deg,#22c55e,#a3e635); }
      .cc-bar.low > i { background:linear-gradient(90deg,#ef4444,#f59e0b) !important; }
      .cc-timer { width:96px; text-align:center; }
      .cc-timer .t { font-size:40px; font-weight:900; line-height:1; text-shadow:0 2px 10px #000; }
      .cc-timer .vs { font-size:15px; font-weight:800; color:var(--muted); letter-spacing:.2em; }
      .cc-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; }
      .cc-count { font-size:190px; font-weight:900; text-shadow:0 10px 50px #000; animation:ccpop .45s ease; }
      .cc-fight { font-size:150px; font-weight:900; color:#ef4444; text-shadow:0 0 40px #ef444488; animation:ccpop .4s ease; }
      @keyframes ccpop { from{ transform:scale(.4); opacity:0 } to{ transform:scale(1); opacity:1 } }
      .cc-win .big { font-size:120px; animation:ccpop .5s ease; }
      .cc-win .who { font-size:56px; font-weight:900; margin-top:4px; text-shadow:0 6px 20px #000; }
      .cc-win .hint { font-size:19px; color:var(--muted); margin-top:18px; }
      .cc-foot { position:absolute; bottom:20px; left:0; right:0; text-align:center; color:var(--muted); font-size:15px; }

      /* arena picker */
      .cc-pick { position:absolute; inset:0; z-index:5; display:flex; flex-direction:column;
                 align-items:center; justify-content:center; gap:26px; background:rgba(8,6,10,.7); backdrop-filter:blur(4px); }
      .cc-pick h2 { font-size:46px; font-weight:900; letter-spacing:-.02em; margin:0; }
      .cc-pick .sub { color:var(--muted); font-size:18px; margin-top:-14px; }
      .cc-arenas { display:flex; gap:24px; pointer-events:auto; }
      .cc-arena { width:300px; height:200px; border-radius:22px; border:2px solid var(--line); overflow:hidden;
                  cursor:pointer; position:relative; transition:transform .14s ease, border-color .14s ease; padding:0; }
      .cc-arena:hover, .cc-arena.sel { transform:translateY(-6px); border-color:#fff; }
      .cc-arena .lbl { position:absolute; left:0; right:0; bottom:0; padding:14px 18px; text-align:left;
                       background:linear-gradient(0deg,#000c,#0000); }
      .cc-arena .lbl b { font-size:24px; font-weight:900; display:block; }
      .cc-arena .lbl span { font-size:14px; color:#d8d8d8; }
      .cc-arena .num { position:absolute; top:12px; left:14px; font-weight:900; font-size:16px; color:#fff9; }
    </style>
    <canvas class="cc-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
    <div class="cc-hud">
      <div class="cc-bars" id="ccBars"></div>
      <div class="cc-center" id="ccCenter"></div>
      <div class="cc-foot">Punch · Kick · Combo on your phone · Esc to exit</div>
    </div>
    <div class="cc-pick" id="ccPick">
      <div><h2>Choose your arena</h2><div class="sub">click one — or press 1 / 2 / 3</div></div>
      <div class="cc-arenas" id="ccArenas"></div>
    </div>`;

  const canvas = root.querySelector('.cc-canvas');
  const barsEl = root.querySelector('#ccBars');
  const center = root.querySelector('#ccCenter');
  const pick = root.querySelector('#ccPick');
  const arenasEl = root.querySelector('#ccArenas');

  // arena picker cards (CSS-preview gradients)
  const previews = {
    ancient: 'linear-gradient(160deg,#c9a86a,#6b4f2a 55%,#2a2013)',
    modern:  'linear-gradient(160deg,#5b6b86,#28303f 55%,#0e131c)',
    neon:    'linear-gradient(160deg,#22d3ee,#a21caf 50%,#08040f)',
  };
  THEMES.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'cc-arena'; b.dataset.id = t.id;
    b.style.background = previews[t.id];
    b.innerHTML = `<div class="num">${i + 1}</div><div class="lbl"><b>${t.name}</b><span>${t.tag}</span></div>`;
    b.addEventListener('click', () => chooseArena(t.id));
    arenasEl.appendChild(b);
  });

  // ---- renderer / scene ---------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  camera.position.set(0, 2.3, 7.4); camera.lookAt(0, 1.25, 0);

  const ambient = new THREE.AmbientLight(0xffffff, 0.5); scene.add(ambient);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(4, 9, 6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -8; key.shadow.camera.right = 8; key.shadow.camera.top = 10; key.shadow.camera.bottom = -4;
  key.shadow.bias = -0.0004;
  scene.add(key);
  let arena = new THREE.Group(); scene.add(arena);

  // ---- helpers ------------------------------------------------------------
  const M = (c, e) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .8 }, e));
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const cyl = (r, h, s, m) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, s), m);

  // ---- arenas -------------------------------------------------------------
  function buildArena(id) {
    scene.remove(arena);
    arena.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    arena = new THREE.Group();
    const theme = THEMES.find(t => t.id === id);
    scene.background = new THREE.Color(theme.bg);
    scene.fog = new THREE.Fog(theme.bg, 14, 42);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 48), M(theme.floor, { roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; arena.add(floor);
    // fighting ring outline
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 5.7, 48), M(0xffffff, { roughness: 1, emissive: 0x222222 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; arena.add(ring);

    if (id === 'ancient') buildAncient();
    else if (id === 'modern') buildModern();
    else buildNeon();

    scene.add(arena);
  }

  function buildAncient() {
    ambient.color.set(0xffe0b0); ambient.intensity = 0.55;
    key.color.set(0xffd9a0); key.intensity = 1.7;
    const stone = M(0x9a8763, { roughness: 1 });
    for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) {
      const p = cyl(0.5, 5.5, 16, stone);
      p.position.set(sx * (6.5 + (i % 2)), 2.75, -3 - i * 2.4); p.castShadow = true; arena.add(p);
      const cap = box(1.4, 0.5, 1.4, stone); cap.position.set(sx * (6.5 + (i % 2)), 5.6, -3 - i * 2.4); arena.add(cap);
      // torch glow
      const fl = new THREE.PointLight(0xff8a3c, 22, 14); fl.position.set(sx * 5.2, 3.6, -2 - i * 2.4); arena.add(fl);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), M(0xffb347, { emissive: 0xff7a1a, emissiveIntensity: 2 }));
      flame.position.copy(fl.position); arena.add(flame);
    }
    // temple steps backdrop
    for (let i = 0; i < 4; i++) { const s = box(20, 0.6, 2, M(0x7d6a48, { roughness: 1 })); s.position.set(0, 0.3 + i * 0.6, -11 - i * 1.6); s.receiveShadow = true; arena.add(s); }
  }

  function buildModern() {
    ambient.color.set(0xaecbff); ambient.intensity = 0.5;
    key.color.set(0xdfe8ff); key.intensity = 1.5;
    const winTex = makeWindowsTexture();
    for (let i = 0; i < 16; i++) {
      const h = 6 + (i * 37 % 10);
      const b = box(2.4, h, 2.4, new THREE.MeshStandardMaterial({ color: 0x1a2130, roughness: .7, map: winTex, emissive: 0x223, emissiveMap: winTex, emissiveIntensity: .9 }));
      const ang = (i / 16) * Math.PI * 2;
      const rad = 12 + (i % 3) * 2.4;
      b.position.set(Math.sin(ang) * rad, h / 2, -Math.abs(Math.cos(ang)) * rad - 4);
      b.castShadow = true; arena.add(b);
    }
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 24), M(0xf5f3e6, { emissive: 0xbfc4d0, emissiveIntensity: .8 }));
    moon.position.set(-9, 12, -22); arena.add(moon);
    for (const sx of [-1, 1]) { const l = new THREE.PointLight(0x7fb0ff, 26, 30); l.position.set(sx * 7, 8, 2); arena.add(l); }
  }

  function buildNeon() {
    ambient.color.set(0x40306a); ambient.intensity = 0.5;
    key.color.set(0x9a7bff); key.intensity = 0.9;
    // glowing grid floor
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), new THREE.MeshStandardMaterial({ map: makeGridTexture(), transparent: true }));
    grid.rotation.x = -Math.PI / 2; grid.position.y = 0.03; arena.add(grid);
    const neons = [0x22d3ee, 0xf472b6, 0xa855f7, 0x38bdf8];
    for (let i = 0; i < 8; i++) for (const sx of [-1, 1]) {
      const c = neons[i % neons.length];
      const p = cyl(0.28, 6, 12, M(c, { emissive: c, emissiveIntensity: 1.4, roughness: .3 }));
      p.position.set(sx * (6 + (i % 3)), 3, -2 - i * 2.2); arena.add(p);
      const l = new THREE.PointLight(c, 20, 16); l.position.set(sx * 6, 3, -2 - i * 2.2); arena.add(l);
    }
    for (const [c, x] of [[0x22d3ee, -6], [0xf472b6, 6]]) { const l = new THREE.PointLight(c, 40, 30); l.position.set(x, 5, 5); arena.add(l); }
  }

  function makeWindowsTexture() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#0c1018'; x.fillRect(0, 0, 64, 128);
    for (let j = 6; j < 128; j += 12) for (let i = 6; i < 64; i += 12) {
      x.fillStyle = ((i * j) % 5 < 2) ? '#ffd98a' : '#1b2740'; x.fillRect(i, j, 7, 8);
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 2); return t;
  }
  function makeGridTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = '#0a0616'; x.fillRect(0, 0, 256, 256);
    x.strokeStyle = '#22d3ee'; x.lineWidth = 2; x.shadowColor = '#22d3ee'; x.shadowBlur = 6;
    for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); return t;
  }

  // ---- fighters -----------------------------------------------------------
  function makeFighterModel(color) {
    const g = new THREE.Group();
    const skin = M(new THREE.Color(color), { roughness: .5, metalness: .05, emissive: 0x000000 });
    const dark = M(0x1a1a14, { roughness: .7 });
    const torso = box(0.62, 0.7, 0.36, skin); torso.position.y = 1.15; torso.castShadow = true;
    const belt = box(0.64, 0.14, 0.38, dark); belt.position.y = 0.82;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 18), skin); head.position.y = 1.72; head.castShadow = true;
    const armL = limb(0.5, skin, true), armR = limb(0.5, skin, true);
    armL.position.set(-0.4, 1.42, 0); armR.position.set(0.4, 1.42, 0);
    const legL = limb(0.64, dark, false), legR = limb(0.64, dark, false);
    legL.position.set(-0.17, 0.82, 0); legR.position.set(0.17, 0.82, 0);
    g.add(torso, belt, head, armL, armR, legL, legR);
    g.userData = { armL, armR, legL, legR, torso, head, skin };
    return g;
  }
  function limb(len, mat, isArm) {
    const pivot = new THREE.Group();
    const seg = box(0.15, len, 0.15, mat); seg.position.y = -len / 2; seg.castShadow = true; pivot.add(seg);
    const end = isArm
      ? new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), mat)   // fist
      : box(0.18, 0.14, 0.3, mat);                                    // foot
    end.position.y = -len - (isArm ? 0.02 : -0.02); end.castShadow = true; pivot.add(end);
    return pivot;
  }

  function makeFighterState(p, side, isCPU) {
    const model = makeFighterModel(p.color);
    model.position.set(side * 1.7, 0, 0);
    model.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2; // face the middle
    scene.add(model);
    return {
      id: p.id, name: p.name, color: p.color, side, isCPU, model, baseX: side * 1.7,
      hp: 100, anims: { armL: null, armR: null, legL: null, legR: null },
      cd: { LP: 0, RP: 0, LK: 0, RK: 0 }, hitUntil: 0, lungeUntil: 0, aiNext: 0, ko: false, koT: 0,
    };
  }

  function buildFighters() {
    fighters.forEach(f => scene.remove(f.model));
    fighters = []; fighterByPlayer.clear();
    const list = api.players;
    const p1 = list[0] || { id: 'cpu1', name: 'CPU', color: '#ef4444' };
    fighters.push(makeFighterState(p1, -1, !list[0]));
    const p2 = list[1] || { id: 'cpu', name: 'CPU', color: '#38bdf8' };
    fighters.push(makeFighterState(p2, 1, !list[1]));
    fighters.forEach(f => { if (!f.isCPU) fighterByPlayer.set(f.id, f); });
    renderBars();
  }

  const opponentOf = f => fighters[0] === f ? fighters[1] : fighters[0];

  // ---- combat -------------------------------------------------------------
  let shakeUntil = 0, shakeMag = 0;
  function attack(f, limbKey, heavy, turbo) {
    if (state !== 'fighting' || f.ko) return;
    const now = performance.now();
    if (now < f.cd[limbKey]) return;                 // this limb still recovering
    const isKick = limbKey === 'LK' || limbKey === 'RK';
    const mult = turbo ? 4 : heavy ? 2 : 1;    // turbo is a big finisher-tier hit
    f.cd[limbKey] = now + COOLDOWN[limbKey] * (turbo ? 1.8 : heavy ? 1.5 : 1);
    const pivot = LIMB[limbKey];
    const ext = (isKick ? -1.5 : -1.7) - (turbo ? 0.7 : heavy ? 0.4 : 0);
    f.anims[pivot] = { start: now, dur: (isKick ? 300 : 220) * (turbo ? 1.4 : heavy ? 1.25 : 1), ext };
    f.lungeUntil = now + (turbo ? 240 : 150);
    // resolve the hit
    const opp = opponentOf(f);
    if (!opp.ko) {
      opp.hp = Math.max(0, opp.hp - DMG[limbKey] * mult);
      opp.hitUntil = now + (turbo ? 380 : 200);
      spawnSpark(f, heavy, turbo);
      if (turbo) { shakeUntil = now + 300; shakeMag = 0.35; }
      renderBars();
      if (opp.hp <= 0) knockout(opp);
    }
  }

  function spawnSpark(f, heavy, turbo) {
    const opp = opponentOf(f);
    const size = turbo ? 0.5 : heavy ? 0.34 : 0.24;
    const geo = new THREE.IcosahedronGeometry(size, turbo ? 1 : 0);
    const col = turbo ? 0xffe24a : heavy ? 0xffd24a : 0xffffff;
    const emi = turbo ? 0xff5a1a : heavy ? 0xff8a1a : 0xfff2b0;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, emissive: emi, emissiveIntensity: 2.4, transparent: true }));
    m.position.set((f.baseX + opp.baseX) / 2, 1.25 + (Math.random() * 0.3 - 0.15), 0.2);
    scene.add(m); sparks.push({ m, born: performance.now(), heavy: heavy || turbo, turbo });
  }

  function knockout(loser) {
    if (state === 'ko') return;
    state = 'ko'; loser.ko = true; loser.koT = performance.now();
    const winner = opponentOf(loser);
    center.innerHTML = `<div class="cc-win"><div class="big">🥊</div>
      <div class="who" style="color:${winner.color}">${esc(winner.name)} wins!</div>
      <div class="hint">Enter / tap to rematch · T for new arena · Esc to exit</div></div>`;
    api.toPlayers({ phase: 'ko', winner: winner.name });
  }

  function timeUp() {
    if (state !== 'fighting') return;
    const [a, b] = fighters;
    if (a.hp === b.hp) { state = 'ko'; center.innerHTML = `<div class="cc-win"><div class="big">🤝</div><div class="who">Draw!</div><div class="hint">Enter / tap to rematch</div></div>`; api.toPlayers({ phase: 'ko', winner: null }); }
    else knockout(a.hp < b.hp ? a : b);
  }

  // ---- CPU ----------------------------------------------------------------
  function cpuThink(f, now) {
    if (!f.isCPU || state !== 'fighting' || f.ko) return;
    if (now < f.aiNext) return;
    const limbs = ['LP', 'RP', 'LK', 'RK'];
    const pickLimb = limbs[Math.floor(Math.random() * limbs.length)];
    attack(f, pickLimb, Math.random() < 0.18);
    f.aiNext = now + 380 + Math.random() * 520;
  }

  // ---- input --------------------------------------------------------------
  api.onInput((data) => {
    if (data.type !== 'attack') return;
    const f = fighterByPlayer.get(data.playerId);
    if (f) attack(f, data.limb, !!data.heavy, !!data.turbo);
  });

  // ---- HUD ----------------------------------------------------------------
  function renderBars() {
    if (fighters.length < 2) { barsEl.innerHTML = ''; return; }
    const [a, b] = fighters;
    barsEl.innerHTML = `
      <div class="cc-side"><div class="cc-name" style="color:${a.color}">${esc(a.name)}</div>
        <div class="cc-bar ${a.hp <= 30 ? 'low' : ''}"><i style="width:${a.hp}%"></i></div></div>
      <div class="cc-timer"><div class="t" id="ccT">${Math.ceil(timeLeft)}</div><div class="vs">VS</div></div>
      <div class="cc-side r"><div class="cc-name" style="color:${b.color}">${esc(b.name)}</div>
        <div class="cc-bar ${b.hp <= 30 ? 'low' : ''}"><i style="width:${b.hp}%"></i></div></div>`;
  }
  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

  // ---- flow ---------------------------------------------------------------
  let chosenArena = null;
  function chooseArena(id) {
    chosenArena = id;
    [...arenasEl.children].forEach(el => el.classList.toggle('sel', el.dataset.id === id));
    pick.style.display = 'none';
    buildArena(id);
    startFight();
  }

  function startFight() {
    clearInterval(cdIv);
    buildFighters();
    state = 'countdown'; timeLeft = ROUND_TIME; renderBars();
    api.toPlayers({ phase: 'wait' });
    let n = 3;
    center.innerHTML = `<div class="cc-count">${n}</div>`;
    cdIv = setInterval(() => {
      if (state !== 'countdown') { clearInterval(cdIv); return; } // aborted (e.g. arena change)
      n--;
      if (n > 0) center.innerHTML = `<div class="cc-count">${n}</div>`;
      else if (n === 0) center.innerHTML = `<div class="cc-fight">FIGHT!</div>`;
      else {
        clearInterval(cdIv); center.innerHTML = '';
        state = 'fighting'; roundEndsAt = performance.now() + ROUND_TIME * 1000;
        api.toPlayers({ phase: 'fight', fighters: fighters.filter(f => !f.isCPU).map(f => f.id) });
      }
    }, 800);
  }

  function rematch() {
    if (state !== 'ko') return;
    center.innerHTML = '';
    startFight();
  }

  // ---- animation loop -----------------------------------------------------
  function tick(t) {
    raf = requestAnimationFrame(tick);
    const now = t, dt = Math.min(0.05, (t - (lastT || t)) / 1000); lastT = t;

    if (state === 'fighting') {
      timeLeft = Math.max(0, (roundEndsAt - now) / 1000);
      const tEl = document.getElementById('ccT'); if (tEl) tEl.textContent = Math.ceil(timeLeft);
      if (timeLeft <= 0) timeUp();
    }

    fighters.forEach(f => {
      cpuThink(f, now);
      const u = f.model.userData;
      // limb poses
      for (const key of ['armL', 'armR', 'legL', 'legR']) {
        let ang = GUARD[key];
        const a = f.anims[key];
        if (a) {
          const e = (now - a.start) / a.dur;
          if (e >= 1) f.anims[key] = null;
          else ang = GUARD[key] + (a.ext - GUARD[key]) * Math.sin(Math.PI * e);
        } else if (!f.ko) {
          ang += Math.sin(now / 380 + (key.includes('R') ? 1 : 0)) * 0.04; // idle sway
        }
        u[key].rotation.x = ang;
      }
      // stance / facing
      const dir = f.side < 0 ? 1 : -1;
      let x = f.baseX;
      if (now < f.lungeUntil) x += dir * 0.28;      // step into the strike
      if (now < f.hitUntil) { x -= dir * 0.14; u.skin.emissive.setHex(0x661111); } else u.skin.emissive.setHex(0x000000);
      f.model.position.x = x;
      f.model.position.y = f.ko ? f.model.position.y : Math.abs(Math.sin(now / 300)) * 0.02;
      if (f.ko) {
        // fall backwards
        const k = Math.min(1, (now - f.koT) / 700);
        f.model.rotation.z = dir * k * 1.4; f.model.position.y = 0.1 * (1 - k) - 0.0;
      } else f.model.rotation.z = 0;
    });

    // sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; const e = (now - s.born) / 260;
      if (e >= 1) { scene.remove(s.m); s.m.geometry.dispose(); sparks.splice(i, 1); continue; }
      s.m.scale.setScalar((s.heavy ? 1.6 : 1) * (0.6 + e * 1.8));
      s.m.material.opacity = 1 - e; s.m.rotation.x += 0.3; s.m.rotation.y += 0.4;
    }

    // subtle camera life + turbo impact shake
    let sx = 0, sy = 0;
    if (now < shakeUntil) { const k = (shakeUntil - now) / 300; sx = Math.sin(now / 18) * shakeMag * k; sy = Math.cos(now / 15) * shakeMag * k; }
    camera.position.x = Math.sin(now / 2600) * 0.4 + sx;
    camera.position.y = 2.3 + sy;
    camera.lookAt(0, 1.25, 0);
    renderer.render(scene, camera);
  }

  // ---- lifecycle ----------------------------------------------------------
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function onKey(e) {
    if (e.key === 't' || e.key === 'T') { clearInterval(cdIv); state = 'arena'; pick.style.display = 'flex'; center.innerHTML = ''; api.toPlayers({ phase: 'wait' }); return; }
    if (state === 'arena') {
      if (e.key === '1') chooseArena('ancient');
      else if (e.key === '2') chooseArena('modern');
      else if (e.key === '3') chooseArena('neon');
      return;
    }
    if (state === 'ko' && (e.key === 'Enter' || e.key === ' ')) rematch();
  }
  function onClick() { if (state === 'ko') rematch(); }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);

  return {
    start() { resize(); scene.background = new THREE.Color(0x0a0810); pick.style.display = 'flex'; state = 'arena'; raf = requestAnimationFrame(tick); },
    onPlayers() { if (state === 'fighting' || state === 'countdown') return; /* fighters set at fight start */ },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearInterval(cdIv);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKey);
      renderer.dispose();
    },
  };
}
