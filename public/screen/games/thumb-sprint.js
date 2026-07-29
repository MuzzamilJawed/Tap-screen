// Thumb Sprint — screen side (3D foot race).
// Players alternate LEFT/RIGHT taps to run; alternating adds momentum. Each player
// picks a character (colour + hat) on their phone. First past the line wins.
import * as THREE from '/vendor/three.module.js';
import { charFor } from '/shared/sprint-characters.js';

export function createGame(api) {
  const root = api.root;

  const TRACK_LEN = 42, LANE_W = 1.7, STEP_IMPULSE = 0.85, MAX_VEL = 4.2, FRICTION = 2.0;

  const runners = new Map();      // playerId -> runner state
  const playerChar = new Map();   // playerId -> character id
  let state = 'countdown';
  let raf = null, lastT = 0, finishOrder = 0;

  root.innerHTML = `
    <style>
      .sp-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; }
      .sp-top { position:absolute; top:26px; left:30px; right:30px; display:flex; justify-content:space-between; align-items:flex-start; }
      .sp-title { font-size:30px; font-weight:900; letter-spacing:-.02em; }
      .sp-title small { display:block; font-size:14px; font-weight:700; letter-spacing:.14em; color:var(--muted); }
      .sp-board { display:flex; flex-direction:column; gap:8px; align-items:flex-end; }
      .sp-row { display:flex; align-items:center; gap:10px; background:#12150ecc; border:1px solid var(--line);
                padding:7px 14px; border-radius:999px; font-weight:800; font-size:16px; backdrop-filter:blur(6px); }
      .sp-row .rank { color:var(--muted); font-size:14px; min-width:20px; }
      .sp-row .bar { width:130px; height:8px; border-radius:6px; background:#0008; overflow:hidden; }
      .sp-row .bar > i { display:block; height:100%; width:0; border-radius:6px; }
      .sp-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; }
      .sp-count { font-size:210px; font-weight:900; text-shadow:0 10px 50px #000; animation:pop .5s ease; }
      .sp-go { font-size:170px; font-weight:900; color:var(--accent); text-shadow:0 0 40px #a3e63588; animation:pop .4s ease; }
      @keyframes pop { from{ transform:scale(.5); opacity:0 } to{ transform:scale(1); opacity:1 } }
      .sp-winner .big { font-size:104px; animation:pop .5s ease; }
      .sp-winner .who { font-size:58px; font-weight:900; margin-top:6px; text-shadow:0 6px 20px #000; }
      .sp-winner .hint { font-size:20px; color:var(--muted); margin-top:20px; }
      .sp-foot { position:absolute; bottom:22px; left:0; right:0; text-align:center; color:var(--muted); font-size:16px; }
    </style>
    <canvas class="sp-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
    <div class="sp-hud">
      <div class="sp-top">
        <div class="sp-title">🏃 Thumb Sprint<small>LEFT · RIGHT · LEFT — go go go</small></div>
        <div class="sp-board" id="spBoard"></div>
      </div>
      <div class="sp-center" id="spCenter"></div>
      <div class="sp-foot">Pick your runner &amp; tap Left/Right on your phone · Esc to exit</div>
    </div>`;

  const canvas = root.querySelector('.sp-canvas');
  const board = root.querySelector('#spBoard');
  const center = root.querySelector('#spCenter');

  // ---- scene --------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = makeSkyTexture();
  scene.fog = new THREE.Fog(0x243318, 30, 72);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight(0xdff2b0, 0x1a1508, 1.15));
  scene.add(new THREE.AmbientLight(0x3a4426, 0.35));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2.1);
  sun.position.set(-8, 18, -6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 22; sun.shadow.camera.bottom = -8;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  const rim = new THREE.PointLight(0xf472b6, 90, 70); rim.position.set(10, 7, 8); scene.add(rim);
  const rim2 = new THREE.PointLight(0xfb923c, 60, 60); rim2.position.set(-10, 6, 4); scene.add(rim2);

  const trackWidth = 12;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, TRACK_LEN + 60),
    new THREE.MeshStandardMaterial({ color: 0x121a0d, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = TRACK_LEN / 2; ground.receiveShadow = true;
  scene.add(ground);

  const laneStrip = new THREE.Mesh(new THREE.PlaneGeometry(trackWidth, TRACK_LEN + 20),
    new THREE.MeshStandardMaterial({ color: 0x33461f, roughness: 1 }));
  laneStrip.rotation.x = -Math.PI / 2; laneStrip.position.set(0, 0.01, TRACK_LEN / 2); laneStrip.receiveShadow = true;
  scene.add(laneStrip);

  const lineMat = new THREE.MeshStandardMaterial({ color: 0xeef4d8, emissive: 0x2a3212, roughness: .7 });
  for (let i = 0; i <= 6; i++) {
    const lx = -trackWidth / 2 + (i * trackWidth) / 6;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.13, TRACK_LEN + 20), lineMat);
    line.rotation.x = -Math.PI / 2; line.position.set(lx, 0.02, TRACK_LEN / 2); scene.add(line);
  }

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a4a26, roughness: .8 });
  for (let z = 0; z <= TRACK_LEN + 6; z += 3) {
    for (const sx of [-trackWidth / 2 - 0.6, trackWidth / 2 + 0.6]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6), poleMat);
      pole.position.set(sx, 0.55, z); pole.castShadow = true; scene.add(pole);
    }
  }

  // ---- roadside village: houses + trees down both sides -------------------
  buildVillage();
  function buildVillage() {
    const walls = [0xb45309, 0x9a3412, 0x0f766e, 0x4d7c0f, 0x7c2d12, 0xa16207, 0x6d5b3a];
    const roofs = [0x3f2a1a, 0x201a17, 0x134e4a, 0x365314, 0x581c1c];
    let i = 0;
    for (let z = -6; z <= TRACK_LEN + 10; z += 4.2) {
      for (const side of [-1, 1]) {
        i++;
        const off = trackWidth / 2 + 3 + (i % 3) * 1.1;
        const x = side * off;
        if (i % 3 === 1) scene.add(makeTree(x, z + (i % 2)));
        else scene.add(makeHouse(x, z, walls[i % walls.length], roofs[i % roofs.length], side, i));
      }
    }
    // a couple of distant hill silhouettes behind the finish for depth
    for (const [hx, hs] of [[-16, 7], [15, 9], [0, 11]]) {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(hs, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x1a2a10, roughness: 1 }));
      hill.position.set(hx, -0.5, TRACK_LEN + 24); scene.add(hill);
    }
  }
  function makeHouse(x, z, wall, roof, side, i) {
    const g = new THREE.Group();
    const h = 1.4 + (i % 3) * 0.35, w = 1.7, d = 1.7;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: wall, roughness: .95 }));
    body.position.y = h / 2; body.castShadow = true; body.receiveShadow = true; g.add(body);
    const roofM = new THREE.Mesh(new THREE.ConeGeometry(w * 0.95, 0.85, 4), new THREE.MeshStandardMaterial({ color: roof, roughness: .8 }));
    roofM.position.y = h + 0.42; roofM.rotation.y = Math.PI / 4; roofM.castShadow = true; g.add(roofM);
    // warm lit windows facing the track (cosy dusk village)
    const winMat = new THREE.MeshStandardMaterial({ color: 0xffe1a1, emissive: 0xffb347, emissiveIntensity: 1.3 });
    for (const wy of [h * 0.55, h * 0.55 - 0.5].slice(0, h > 1.6 ? 2 : 1)) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.42), winMat);
      win.position.set(-side * (w / 2 + 0.01), Math.max(0.4, wy), 0);
      win.rotation.y = side * Math.PI / 2; g.add(win);
    }
    g.position.set(x, 0, z);
    g.rotation.y = side < 0 ? 0.22 : -0.22;
    return g;
  }
  function makeTree(x, z) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.9, 7), new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 1 }));
    trunk.position.y = 0.45; trunk.castShadow = true; g.add(trunk);
    const greens = [0x3f6212, 0x4d7c0f, 0x365314];
    for (let k = 0; k < 3; k++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.58 - k * 0.13, 10, 10), new THREE.MeshStandardMaterial({ color: greens[k % 3], roughness: 1 }));
      f.position.y = 1.0 + k * 0.36; f.castShadow = true; g.add(f);
    }
    g.position.set(x, 0, z);
    return g;
  }

  // start line + finish line (checkered)
  const checker = makeCheckerTexture();
  const startLine = new THREE.Mesh(new THREE.PlaneGeometry(trackWidth, 1.0),
    new THREE.MeshStandardMaterial({ map: checker.clone(), roughness: 1 }));
  startLine.rotation.x = -Math.PI / 2; startLine.position.set(0, 0.03, 0); scene.add(startLine);

  const finish = new THREE.Mesh(new THREE.PlaneGeometry(trackWidth, 1.4),
    new THREE.MeshStandardMaterial({ map: checker, roughness: 1 }));
  finish.rotation.x = -Math.PI / 2; finish.position.set(0, 0.03, TRACK_LEN); scene.add(finish);
  const banner = new THREE.Mesh(new THREE.BoxGeometry(trackWidth + 1.6, 0.7, 0.15),
    new THREE.MeshStandardMaterial({ map: checker }));
  banner.position.set(0, 3.2, TRACK_LEN); scene.add(banner);
  for (const sx of [-trackWidth / 2 - 0.8, trackWidth / 2 + 0.8]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.5, 10),
      new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0x3a0f26 }));
    post.position.set(sx, 1.75, TRACK_LEN); post.castShadow = true; scene.add(post);
  }

  // ---- runner + character models -----------------------------------------
  function makeRunner(char, name) {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: new THREE.Color(char.color), roughness: .45, metalness: .05 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14140f, roughness: .7 });
    const torso = mesh(new THREE.CapsuleGeometry(0.26, 0.5, 6, 12), body, 0, 1.05, 0);
    const head = mesh(new THREE.SphereGeometry(0.23, 18, 18), body, 0, 1.62, 0);
    const armL = limb(body, 0.5), armR = limb(body, 0.5);
    armL.position.set(-0.3, 1.32, 0); armR.position.set(0.3, 1.32, 0);
    const legL = limb(dark, 0.6), legR = limb(dark, 0.6);
    legL.position.set(-0.13, 0.78, 0); legR.position.set(0.13, 0.78, 0);
    [torso, head].forEach(m => { m.castShadow = true; });
    g.add(torso, head, armL, armR, legL, legR);
    g.add(makeHat(char.hat, char.accent));
    if (name) g.add(makeTag(name, char.color));
    g.userData = { armL, armR, legL, legR, torso };
    return g;
  }
  function mesh(geo, mat, x, y, z) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; }
  function limb(mat, len) {
    const pivot = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, len, 0.13), mat);
    m.position.y = -len / 2; m.castShadow = true; pivot.add(m); return pivot;
  }

  function makeHat(type, accent) {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: accent, roughness: .5, metalness: .1 });
    const glow = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: .7, roughness: .4 });
    if (type === 'band') {
      const b = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 20), m); b.rotation.x = Math.PI / 2; b.position.y = 1.66; g.add(b);
    } else if (type === 'cap') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), m); cap.position.y = 1.72; g.add(cap);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.22), m); brim.position.set(0, 1.72, 0.24); g.add(brim);
    } else if (type === 'spikes') {
      for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 6), m); const a = (i - 2) * 0.15; s.position.set(a, 1.86, 0); s.rotation.z = -a * 1.4; g.add(s); }
    } else if (type === 'antenna') {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), m); rod.position.y = 1.95; g.add(rod);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 12), glow); ball.position.y = 2.13; g.add(ball);
    } else if (type === 'halo') {
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 24), glow); h.rotation.x = Math.PI / 2; h.position.y = 2.05; g.add(h);
    } else if (type === 'horns') {
      for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 8), m); h.position.set(sx * 0.16, 1.82, 0); h.rotation.z = sx * 0.5; g.add(h); }
    }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  function makeTag(name, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d');
    roundRect(x, 6, 12, 244, 40, 20); x.fillStyle = 'rgba(10,12,8,.82)'; x.fill();
    x.lineWidth = 3; x.strokeStyle = color; roundRect(x, 6, 12, 244, 40, 20); x.stroke();
    x.fillStyle = '#f2efe4'; x.font = 'bold 28px Segoe UI, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(name.slice(0, 12), 128, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false }));
    spr.scale.set(1.8, 0.45, 1); spr.position.y = 2.45; spr.renderOrder = 10;
    return spr;
  }
  function roundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

  function makeSkyTexture() {
    const c = document.createElement('canvas'); c.width = 8; c.height = 256;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.00, '#070a05'); g.addColorStop(0.55, '#132009');
    g.addColorStop(0.78, '#2a3a16'); g.addColorStop(0.90, '#4a3a1c'); g.addColorStop(1.00, '#2a3016');
    x.fillStyle = g; x.fillRect(0, 0, 8, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeCheckerTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#f2efe4' : '#0a0c08'; x.fillRect(i * 8, j * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 1); t.magFilter = THREE.NearestFilter; return t;
  }

  // ---- field --------------------------------------------------------------
  function buildRunners() {
    runners.forEach(r => scene.remove(r.model));
    runners.clear();
    const list = api.players;
    list.forEach((p, i) => {
      const char = charFor(playerChar.get(p.id), i);
      const x = (i - (list.length - 1) / 2) * LANE_W;
      const model = makeRunner(char, p.name);
      model.position.set(x, 0, 0);
      scene.add(model);
      runners.set(p.id, {
        id: p.id, name: p.name, color: char.color, model, idx: i,
        laneX: x, z: 0, vel: 0, phase: 0, lastFoot: null, steps: 0, done: false, place: 0,
      });
    });
    layoutStartCamera();
    renderBoard();
  }

  function updateRunnerCharacter(r, charId) {
    const char = charFor(charId, r.idx);
    scene.remove(r.model);
    const model = makeRunner(char, r.name);
    model.position.set(r.laneX, r.model ? r.model.position.y : 0, r.z);
    scene.add(model);
    r.model = model; r.color = char.color;
    renderBoard();
  }

  function layoutStartCamera() { camera.position.set(-7, 5.5, -8.5); camera.lookAt(0, 1, 6); }

  // ---- input --------------------------------------------------------------
  api.onInput((data) => {
    if (data.type === 'char') {
      if (state === 'racing' || state === 'done') return;
      playerChar.set(data.playerId, data.char);
      const r = runners.get(data.playerId);
      if (r) updateRunnerCharacter(r, data.char);
      return;
    }
    if (state !== 'racing' || data.type !== 'step') return;
    const r = runners.get(data.playerId);
    if (!r || r.done) return;
    if (r.lastFoot && data.foot === r.lastFoot) { r.vel = Math.max(0, r.vel - 0.15); return; }
    r.lastFoot = data.foot; r.steps++;
    r.vel = Math.min(MAX_VEL, r.vel + STEP_IMPULSE);
  });

  // ---- leaderboard --------------------------------------------------------
  function renderBoard() {
    const sorted = [...runners.values()].sort((a, b) => b.z - a.z);
    board.innerHTML = sorted.map((r, i) => {
      const pct = Math.min(100, (r.z / TRACK_LEN) * 100);
      return `<div class="sp-row"><span class="rank">${r.done ? '🏁' : '#' + (i + 1)}</span>
        <span class="dot" style="width:12px;height:12px;border-radius:50%;background:${r.color};display:inline-block"></span>
        ${esc(r.name)}<span class="bar"><i style="width:${pct}%;background:${r.color}"></i></span></div>`;
    }).join('');
  }
  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

  // ---- flow ---------------------------------------------------------------
  function startCountdown() {
    state = 'countdown'; finishOrder = 0;
    buildRunners();
    api.toPlayers({ phase: 'wait' });
    let n = 3;
    center.innerHTML = `<div class="sp-count">${n}</div>`;
    const iv = setInterval(() => {
      n--;
      if (n > 0) center.innerHTML = `<div class="sp-count">${n}</div>`;
      else if (n === 0) center.innerHTML = `<div class="sp-go">GO!</div>`;
      else { clearInterval(iv); center.innerHTML = ''; state = 'racing'; api.toPlayers({ phase: 'go' }); }
    }, 800);
  }

  function finishRunner(r) {
    r.done = true; r.vel = Math.max(r.vel, 1.5); r.place = ++finishOrder;
    if (r.place === 1) {
      state = 'done';
      center.innerHTML = `<div class="sp-winner"><div class="big">🏆</div>
        <div class="who" style="color:${r.color}">${esc(r.name)} wins!</div>
        <div class="hint">Tap anywhere / Enter to race again · Esc to exit</div></div>`;
      api.toPlayers({ phase: 'done', winner: r.name });
    }
  }

  // ---- loop ---------------------------------------------------------------
  function tick(t) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (t - (lastT || t)) / 1000); lastT = t;
    let leadZ = 0;
    runners.forEach(r => {
      if (state === 'racing' || (state === 'done' && !r.done)) {
        r.vel = Math.max(0, r.vel - r.vel * FRICTION * dt);
        r.z += r.vel * dt;
        if (r.z >= TRACK_LEN && !r.done) { r.z = TRACK_LEN; finishRunner(r); }
      } else if (r.done) {
        r.vel = Math.max(0, r.vel - r.vel * 3 * dt);
        r.z = Math.min(TRACK_LEN + 3, r.z + r.vel * dt);
      }
      r.phase += (0.6 + r.vel * 2.4) * dt * Math.PI * 2 * (r.vel > 0.05 ? 1 : 0.15);
      const sw = Math.min(1, 0.35 + r.vel * 0.22), s = Math.sin(r.phase), u = r.model.userData;
      u.legL.rotation.x = s * sw; u.legR.rotation.x = -s * sw;
      u.armL.rotation.x = -s * sw * 0.9; u.armR.rotation.x = s * sw * 0.9;
      r.model.position.z = r.z;
      r.model.position.y = Math.abs(Math.sin(r.phase)) * 0.06 * Math.min(1, r.vel);
      r.model.rotation.x = -Math.min(0.25, r.vel * 0.06);
      leadZ = Math.max(leadZ, r.z);
    });

    const camTargetZ = leadZ - 8.5;
    camera.position.z += (camTargetZ - camera.position.z) * Math.min(1, dt * 3);
    camera.position.x += (-7 - camera.position.x) * Math.min(1, dt * 3);
    camera.position.y += (5.5 - camera.position.y) * Math.min(1, dt * 3);
    camera.lookAt(0, 1, leadZ + 5);
    rim.position.z = leadZ + 4; sun.position.z = leadZ - 6;
    sun.target.position.set(0, 0, leadZ); sun.target.updateMatrixWorld();

    if (state === 'racing' || state === 'done') renderBoard();
    renderer.render(scene, camera);
  }

  // ---- lifecycle ----------------------------------------------------------
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function replay(e) { if (state !== 'done') return; if (e && e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return; startCountdown(); }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', replay);
  root.addEventListener('click', replay);

  return {
    start() { resize(); startCountdown(); raf = requestAnimationFrame(tick); },
    onPlayers() { if (state === 'countdown') buildRunners(); },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', replay);
      renderer.dispose();
    },
  };
}
