// Sling Storm — screen side (3D slingshot / "burst the balloons" game).
// A real 3D arena: two little slingshot characters face a cluster of floating
// balloons in the middle. Each side takes turns launching a projectile in an arc
// (gravity + physics). A shot flies THROUGH the cluster and pops every balloon it
// touches. Turns alternate — human vs CPU (or player vs player when two phones are
// in). When the balloons are gone or both sides run out of shots, whoever popped
// the most wins. Aiming happens on the phone by stretching the slingshot back.
import * as THREE from '/vendor/three.module.js';

export function createGame(api) {
  const root = api.root;

  // ---- tunables -----------------------------------------------------------
  const MAX_SHOTS = 10;               // shots per side
  const BALLOONS = 14;
  const GRAV = 22;                    // gravity units/s^2
  const SPEED_MIN = 13, SPEED_MAX = 30;
  const PROJ_R = 0.38, BALLOON_R = 0.72;
  const LAUNCH = { x: 11, y: 2.4 };   // slingshot pouch position (mirrored per side)
  const WIND_MAX = 7;                 // horizontal gust accel units/s^2

  // ---- state --------------------------------------------------------------
  let raf = null, lastT = 0;
  let state = 'intro';                // intro | aiming | flying | over
  let turn = 'L';                     // 'L' (left) or 'R' (right) whose turn
  let wind = 0;                       // this turn's horizontal wind (+ blows right)
  let proj = null;                    // active projectile {mesh, v, born, owner, trail[]}
  const balloons = [];                // {mesh, base, phase, alive, r}
  const bursts = [];                  // particle systems
  let sides = null;                   // { L:{...}, R:{...} }
  let aimLine = null, aimDots = null; // trajectory preview
  let cpuTimer = null;

  // ---- HUD / DOM ----------------------------------------------------------
  root.innerHTML = `
    <style>
      .ss-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; }
      .ss-top { position:absolute; top:22px; left:30px; right:30px; display:flex; align-items:flex-start; gap:18px; }
      .ss-side { flex:1; display:flex; flex-direction:column; }
      .ss-side.r { align-items:flex-end; text-align:right; }
      .ss-name { font-weight:900; font-size:22px; text-shadow:0 2px 8px #000; }
      .ss-score { font-weight:900; font-size:52px; line-height:1; text-shadow:0 3px 14px #000; }
      .ss-shots { display:flex; gap:5px; margin-top:8px; }
      .ss-side.r .ss-shots { justify-content:flex-end; }
      .ss-pip { width:12px; height:12px; border-radius:50%; background:#0006; border:2px solid #ffffff33; }
      .ss-pip.on { background:currentColor; border-color:#fff8; box-shadow:0 0 8px currentColor; }
      .ss-mid { width:150px; text-align:center; flex:none; }
      .ss-mid .vs { font-size:15px; font-weight:800; letter-spacing:.24em; color:var(--muted); }
      .ss-mid .balloons-left { font-size:34px; font-weight:900; margin-top:2px; text-shadow:0 2px 10px #000; }
      .ss-mid .balloons-left small { display:block; font-size:12px; font-weight:700; color:var(--muted); letter-spacing:.08em; }
      .ss-wind { position:absolute; top:112px; left:0; right:0; text-align:center; z-index:3; }
      .ss-wind .chip { display:inline-flex; align-items:center; gap:8px; padding:5px 14px; border-radius:999px;
                       background:#0007; font-weight:900; font-size:15px; letter-spacing:.08em; color:#dbeafe;
                       text-shadow:0 2px 6px #000; }
      .ss-wind .arrow { font-size:20px; line-height:1; }
      .ss-wind .bars { display:inline-flex; gap:3px; }
      .ss-wind .bars i { width:5px; height:14px; border-radius:2px; background:#ffffff22; }
      .ss-wind .bars i.on { background:#7dd3fc; box-shadow:0 0 6px #7dd3fc; }
      .ss-turn { position:absolute; top:150px; left:0; right:0; text-align:center; font-weight:900;
                 font-size:26px; letter-spacing:.04em; text-shadow:0 3px 12px #000; transition:opacity .2s; }
      .ss-turn b { padding:2px 14px; border-radius:999px; background:#0007; }
      .ss-foot { position:absolute; bottom:22px; left:0; right:0; text-align:center; color:var(--muted); font-size:15px; }
      .ss-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; }
      .ss-pop { font-size:120px; font-weight:900; text-shadow:0 10px 40px #000; animation:sspop .5s ease; }
      @keyframes sspop { from{ transform:scale(.4); opacity:0 } to{ transform:scale(1); opacity:1 } }
      .ss-win .big { font-size:110px; animation:sspop .5s ease; }
      .ss-win .who { font-size:52px; font-weight:900; margin-top:2px; text-shadow:0 6px 20px #000; }
      .ss-win .tally { font-size:22px; color:#d8d8d8; margin-top:10px; }
      .ss-win .hint { font-size:18px; color:var(--muted); margin-top:16px; }
    </style>
    <canvas class="ss-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
    <div class="ss-hud">
      <div class="ss-top">
        <div class="ss-side" id="ssL"></div>
        <div class="ss-mid">
          <div class="vs">SLING · STORM</div>
          <div class="balloons-left"><span id="ssBleft">0</span><small>balloons left</small></div>
        </div>
        <div class="ss-side r" id="ssR"></div>
      </div>
      <div class="ss-wind" id="ssWind"></div>
      <div class="ss-turn" id="ssTurn"></div>
      <div class="ss-center" id="ssCenter"></div>
      <div class="ss-foot">Stretch the slingshot on your phone to aim · release to fire · Esc to exit</div>
    </div>`;

  const canvas = root.querySelector('.ss-canvas');
  const elL = root.querySelector('#ssL');
  const elR = root.querySelector('#ssR');
  const elBleft = root.querySelector('#ssBleft');
  const elWind = root.querySelector('#ssWind');
  const elTurn = root.querySelector('#ssTurn');
  const center = root.querySelector('#ssCenter');

  // ---- renderer / scene ---------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8ec9ff);
  scene.fog = new THREE.Fog(0x9fd0ff, 40, 90);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
  camera.position.set(0, 8, 27); camera.lookAt(0, 4.5, 0);

  const ambient = new THREE.AmbientLight(0xffffff, 0.72); scene.add(ambient);
  const key = new THREE.DirectionalLight(0xfff2d0, 1.5);
  key.position.set(-8, 18, 12); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -22; key.shadow.camera.right = 22;
  key.shadow.camera.top = 22; key.shadow.camera.bottom = -6; key.shadow.bias = -0.0004;
  scene.add(key);

  const M = (c, e) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .85 }, e));
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const cyl = (rt, rb, h, s, m) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m);
  const sph = (r, m, seg = 20) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), m);

  // ---- world (real 3D theme: grassy hills, sky, sun, clouds) --------------
  function buildWorld() {
    // ground
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), M(0x5cb454, { roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    // darker play strip
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(60, 26), M(0x4aa347, { roughness: 1 }));
    strip.rotation.x = -Math.PI / 2; strip.position.y = 0.01; scene.add(strip);

    // rolling back hills
    for (let i = 0; i < 7; i++) {
      const r = 8 + (i * 53 % 6);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        M(i % 2 ? 0x3f9a54 : 0x4aa85a, { roughness: 1 }));
      hill.position.set(-30 + i * 10, -1, -26 - (i % 3) * 5);
      hill.receiveShadow = true; scene.add(hill);
    }
    // sun
    const sun = sph(3.2, M(0xfff3b0, { emissive: 0xffe07a, emissiveIntensity: 1.4 }), 24);
    sun.position.set(-20, 24, -40); scene.add(sun);
    // clouds
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      for (let j = 0; j < 4; j++) { const p = sph(1.4 + (j % 2), M(0xffffff, { roughness: 1, emissive: 0x445, emissiveIntensity: .05 })); p.position.set(j * 1.6 - 2, (j % 2) * 0.5, 0); g.add(p); }
      g.position.set(-26 + i * 11, 15 + (i % 3) * 2, -34 - (i % 2) * 6);
      g.scale.setScalar(1.1 + (i % 3) * .3); scene.add(g);
    }
    // fence line behind
    for (let x = -26; x <= 26; x += 4) {
      const post = box(0.3, 2.2, 0.3, M(0x8a5a33)); post.position.set(x, 1.1, -10.5); post.castShadow = true; scene.add(post);
    }
  }

  // ---- a little slingshot + character per side ----------------------------
  function buildSlinger(sideX, color) {
    const g = new THREE.Group();
    const dir = sideX < 0 ? 1 : -1;  // aiming direction (toward center)

    // wooden slingshot fork
    const wood = M(0x8b5a2b, { roughness: .9 });
    const stem = cyl(0.16, 0.2, 2.2, 10, wood); stem.position.y = 1.1; stem.castShadow = true; g.add(stem);
    for (const s of [-1, 1]) {
      const arm = cyl(0.12, 0.14, 1.5, 10, wood);
      arm.position.set(0, 2.5, s * 0.45); arm.rotation.x = s * 0.5; arm.castShadow = true; g.add(arm);
    }
    // elastic bands (updated each frame while aiming)
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .6 });
    const bandL = cyl(0.04, 0.04, 1, 6, bandMat), bandR = cyl(0.04, 0.04, 1, 6, bandMat);
    g.add(bandL, bandR);

    // character (a cute rounded fella holding the sling)
    const skin = M(new THREE.Color(color), { roughness: .5, metalness: .05 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.75, 22, 18), skin);
    body.scale.set(1, 1.15, 1); body.position.set(dir * 0.95, 1.0, 0); body.castShadow = true; g.add(body);
    const eyeW = M(0xffffff), pupil = M(0x111111);
    for (const s of [-1, 1]) {
      const e = sph(0.16, eyeW, 12); e.position.set(dir * 1.45, 1.35, s * 0.28); g.add(e);
      const p = sph(0.075, pupil, 10); p.position.set(dir * 1.58, 1.35, s * 0.28); g.add(p);
    }
    const beak = cyl(0.001, 0.14, 0.3, 8, M(0xf59e0b)); beak.rotation.z = dir * Math.PI / 2;
    beak.position.set(dir * 1.62, 1.15, 0); g.add(beak);
    const brow = box(0.5, 0.08, 0.7, M(new THREE.Color(color).multiplyScalar(0.7)));
    brow.position.set(dir * 1.4, 1.55, 0); brow.rotation.z = dir * 0.25; g.add(brow);

    g.position.set(sideX, 0, 0);
    scene.add(g);
    return { group: g, bandL, bandR, body, dir, color, forkTop: new THREE.Vector3(sideX, LAUNCH.y, 0) };
  }

  // ---- balloons -----------------------------------------------------------
  const BALLOON_COLORS = [0xef4444, 0xf59e0b, 0x22d3ee, 0xa855f7, 0xec4899, 0x84cc16, 0x3b82f6];
  function buildBalloons() {
    balloons.forEach(b => scene.remove(b.mesh));
    balloons.length = 0;
    let n = 0;
    // loose pyramid cluster in the middle
    const rows = [5, 4, 3, 2];
    let y = 2.4;
    for (let r = 0; r < rows.length; r++) {
      const count = rows[r];
      for (let i = 0; i < count && n < BALLOONS; i++) {
        const x = (i - (count - 1) / 2) * 2.1 + (r % 2 ? 0.5 : -0.4);
        const z = ((i * 37 + r * 13) % 7 - 3) * 0.6;
        makeBalloon(x, y + (i % 2) * 0.3, z, BALLOON_COLORS[n % BALLOON_COLORS.length], n);
        n++;
      }
      y += 2.0;
    }
    updateBalloonCount();
  }
  function makeBalloon(x, y, z, color, seed) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: .25, metalness: .05, emissive: color, emissiveIntensity: .12 });
    const body = sph(BALLOON_R, mat, 22); body.scale.set(1, 1.18, 1); body.castShadow = true; g.add(body);
    const knot = cyl(0.06, 0.12, 0.2, 6, mat); knot.position.y = -BALLOON_R * 1.18; g.add(knot);
    // string
    const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -BALLOON_R * 1.25, 0), new THREE.Vector3(0.15, -BALLOON_R * 1.25 - 1.1, 0)]);
    g.add(new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0x333333 })));
    // shine highlight
    const shine = sph(0.16, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55 }), 10);
    shine.position.set(-0.25, 0.32, 0.5); g.add(shine);
    g.position.set(x, y, z);
    scene.add(g);
    balloons.push({ mesh: g, base: new THREE.Vector3(x, y, z), phase: seed * 1.7, alive: true, r: BALLOON_R });
  }
  const aliveBalloons = () => balloons.filter(b => b.alive);
  function updateBalloonCount() { elBleft.textContent = aliveBalloons().length; }

  // ---- projectile physics -------------------------------------------------
  // angle: elevation in radians (0..~1.4). power: 0..1.
  function velocityFor(side, angle, power) {
    const speed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * clamp(power, 0, 1);
    return new THREE.Vector3(side.dir * speed * Math.cos(angle), speed * Math.sin(angle), 0);
  }

  function launch(side, angle, power) {
    clearAim();
    const mat = M(0x3a2b1a, { roughness: .5, metalness: .3, emissive: 0x140d05 });
    const mesh = sph(PROJ_R, mat, 16); mesh.castShadow = true;
    mesh.position.copy(side.forkTop);
    scene.add(mesh);
    proj = { mesh, v: velocityFor(side, angle, power), owner: side === sides.L ? 'L' : 'R', t: 0, trail: [] };
    state = 'flying';
    setTurnBanner('');
  }

  function stepProjectile(dt) {
    if (!proj) return;
    proj.t += dt;
    proj.v.y -= GRAV * dt;
    const p = proj.mesh.position;
    p.addScaledVector(proj.v, dt);
    proj.mesh.rotation.x += dt * 6; proj.mesh.rotation.z += dt * 4;

    // trail puffs
    if ((proj.trail.length === 0) || p.distanceTo(proj.trail[proj.trail.length - 1].pos) > 0.6) {
      const puff = sph(0.16, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .5 }), 8);
      puff.position.copy(p); scene.add(puff); proj.trail.push({ mesh: puff, pos: p.clone(), born: proj.t });
    }

    // collisions
    for (const b of balloons) {
      if (!b.alive) continue;
      if (p.distanceTo(b.mesh.position) < b.r + PROJ_R) popBalloon(b, proj.owner);
    }

    // end of flight
    if (p.y <= PROJ_R || Math.abs(p.x) > 30 || proj.t > 6) endShot();
  }

  function popBalloon(b, owner) {
    b.alive = false;
    scene.remove(b.mesh);
    sides[owner].score++;
    spawnBurst(b.mesh.position, b.mesh.children[0].material.color);
    renderScores(); updateBalloonCount();
    flashPop('POP!');
    api.toPlayers({ type: 'score', L: sides.L.score, R: sides.R.score });
  }

  function spawnBurst(pos, color) {
    const bits = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.18),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .6, transparent: true }));
      m.position.copy(pos);
      const v = new THREE.Vector3((Math.random() - .5) * 8, Math.random() * 7 + 1, (Math.random() - .5) * 8);
      scene.add(m); bits.push({ m, v });
    }
    bursts.push({ bits, t: 0 });
  }

  function flashPop(txt) {
    center.innerHTML = `<div class="ss-pop">💥</div>`;
    clearTimeout(flashPop._t);
    flashPop._t = setTimeout(() => { if (state === 'flying') center.innerHTML = ''; }, 420);
  }

  function endShot() {
    if (!proj) return;
    // clear projectile + trail
    scene.remove(proj.mesh); proj.mesh.geometry.dispose();
    proj.trail.forEach(t => scene.remove(t.mesh));
    const owner = proj.owner;
    proj = null;
    center.innerHTML = '';
    sides[owner].shots--;
    renderScores();

    if (isGameOver()) { finish(); return; }
    // next side
    turn = owner === 'L' ? 'R' : 'L';
    beginTurn();
  }

  function isGameOver() {
    if (aliveBalloons().length === 0) return true;
    return sides.L.shots <= 0 && sides.R.shots <= 0;
  }

  // ---- turn flow ----------------------------------------------------------
  function beginTurn() {
    // skip a side that's out of shots (if the other still has some)
    if (sides[turn].shots <= 0) { turn = turn === 'L' ? 'R' : 'L'; }
    const s = sides[turn];
    if (s.isCPU) {
      state = 'flying'; // lock inputs during CPU think
      setTurnBanner(`<b style="color:${s.color}">${esc(s.name)}</b> is aiming…`);
      api.toPlayers({ type: 'turn', activeId: null, L: sides.L.score, R: sides.R.score,
                      shotsL: sides.L.shots, shotsR: sides.R.shots });
      cpuTimer = setTimeout(cpuShoot, 1100);
    } else {
      state = 'aiming';
      setTurnBanner(`<b style="color:${s.color}">${esc(s.name)}</b> — your shot! Stretch & fire 🎯`);
      api.toPlayers({ type: 'turn', activeId: s.id, L: sides.L.score, R: sides.R.score,
                      shotsL: sides.L.shots, shotsR: sides.R.shots });
    }
  }

  // CPU picks a live balloon and solves an arc to it, with a little inaccuracy.
  function cpuShoot() {
    const s = sides[turn];
    const live = aliveBalloons();
    if (!live.length) { finish(); return; }
    const target = live[Math.floor(Math.random() * live.length)].mesh.position;
    const X = Math.abs(target.x - s.forkTop.x);
    const dy = target.y - s.forkTop.y;
    // choose an angle, solve required speed: dy = X tanθ - g X² / (2 s² cos²θ)
    let angle = 0.8 + (Math.random() - .5) * 0.5;
    let denom = 2 * Math.cos(angle) * Math.cos(angle) * (X * Math.tan(angle) - dy);
    let s2 = denom > 0 ? (GRAV * X * X) / denom : SPEED_MAX * SPEED_MAX;
    let speed = clamp(Math.sqrt(Math.max(1, s2)), SPEED_MIN, SPEED_MAX);
    // inaccuracy so the CPU is beatable
    angle += (Math.random() - .5) * 0.12;
    speed *= 0.94 + Math.random() * 0.12;
    const power = clamp((speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN), 0, 1);
    launch(s, angle, power);
  }

  // ---- aim preview (from the aiming phone) --------------------------------
  api.onInput((data) => {
    if (data.type === 'aim') { if (state === 'aiming' && sides[turn] && !sides[turn].isCPU && data.playerId === sides[turn].id) previewArc(data.angle, data.power); }
    else if (data.type === 'fire') {
      if (state !== 'aiming') return;
      const s = sides[turn];
      if (!s || s.isCPU || data.playerId !== s.id) return;
      launch(s, clamp(data.angle, 0.15, 1.45), clamp(data.power, 0.05, 1));
    }
  });

  function previewArc(angle, power) {
    const s = sides[turn];
    const v = velocityFor(s, clamp(angle, 0.15, 1.45), clamp(power, 0.05, 1));
    const pts = []; const p = s.forkTop.clone(); const vv = v.clone(); const dt = 0.05;
    for (let i = 0; i < 44; i++) { pts.push(p.clone()); vv.y -= GRAV * dt; p.addScaledVector(vv, dt); if (p.y < 0) break; }
    if (!aimLine) {
      aimLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .5 }));
      scene.add(aimLine);
      aimDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: s.color, size: 0.6, transparent: true, opacity: .95 }));
      scene.add(aimDots);
    }
    aimDots.material.color.set(s.color);
    aimLine.geometry.setFromPoints(pts);
    aimDots.geometry.setFromPoints(pts.filter((_, i) => i % 3 === 0));
    // stretch the character's band + lean back
    stretchBand(s, angle, power);
  }

  function stretchBand(s, angle, power) {
    const pull = 0.4 + power * 1.1;
    const pouch = s.forkTop.clone();
    pouch.x -= s.dir * Math.cos(angle) * pull;
    pouch.y -= Math.sin(angle) * pull * 0.7;
    s.body.position.x = s.dir * (0.95 - power * 0.35);
    orientBand(s.bandL, s.group, new THREE.Vector3(0, 2.5, 0.45), pouch);
    orientBand(s.bandR, s.group, new THREE.Vector3(0, 2.5, -0.45), pouch);
  }
  function orientBand(band, group, forkLocal, pouchWorld) {
    const forkWorld = group.localToWorld(forkLocal.clone());
    const mid = forkWorld.clone().add(pouchWorld).multiplyScalar(0.5);
    const len = forkWorld.distanceTo(pouchWorld);
    band.position.copy(group.worldToLocal(mid.clone()));
    band.scale.y = Math.max(0.1, len);
    const gp = group.worldToLocal(pouchWorld.clone()), gf = forkLocal.clone();
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gp.clone().sub(gf).normalize());
  }

  function clearAim() {
    if (aimLine) { scene.remove(aimLine); scene.remove(aimDots); aimLine = aimDots = null; }
    // reset bands to rest
    if (sides) for (const k of ['L', 'R']) { const s = sides[k]; if (s) { s.body.position.x = s.dir * 0.95; restBand(s); } }
  }
  function restBand(s) {
    const pouch = s.forkTop.clone(); pouch.x -= s.dir * 0.1;
    orientBand(s.bandL, s.group, new THREE.Vector3(0, 2.5, 0.45), pouch);
    orientBand(s.bandR, s.group, new THREE.Vector3(0, 2.5, -0.45), pouch);
  }

  // ---- HUD render ---------------------------------------------------------
  function renderScores() {
    renderSide(elL, sides.L, false);
    renderSide(elR, sides.R, true);
  }
  function renderSide(el, s, right) {
    const pips = Array.from({ length: MAX_SHOTS }, (_, i) =>
      `<span class="ss-pip ${i < s.shots ? 'on' : ''}" style="color:${s.color}"></span>`).join('');
    el.innerHTML = `
      <div class="ss-name" style="color:${s.color}">${esc(s.name)}${s.isCPU ? ' 🤖' : ''}</div>
      <div class="ss-score" style="color:${s.color}">${s.score}</div>
      <div class="ss-shots">${pips}</div>`;
  }
  function setTurnBanner(html) { elTurn.innerHTML = html; elTurn.style.opacity = html ? 1 : 0; }

  // ---- finish -------------------------------------------------------------
  function finish() {
    state = 'over';
    clearTimeout(cpuTimer);
    const L = sides.L, R = sides.R;
    let big, who, color;
    if (L.score === R.score) { big = '🤝'; who = "It's a draw!"; color = '#fff'; }
    else { const w = L.score > R.score ? L : R; big = '🏆'; who = `${w.name} wins!`; color = w.color; }
    setTurnBanner('');
    center.innerHTML = `<div class="ss-win">
      <div class="big">${big}</div>
      <div class="who" style="color:${color}">${esc(who)}</div>
      <div class="tally">${esc(L.name)} ${L.score} &nbsp;·&nbsp; ${R.score} ${esc(R.name)}</div>
      <div class="hint">Enter / tap to play again · Esc to exit</div></div>`;
    api.toPlayers({ type: 'over', L: L.score, R: R.score, winner: L.score === R.score ? null : (L.score > R.score ? L.name : R.name) });
  }

  // ---- setup a fresh match ------------------------------------------------
  function setupMatch() {
    // wipe any existing slingers
    if (sides) { scene.remove(sides.L.group); scene.remove(sides.R.group); }
    clearTimeout(cpuTimer);
    const list = api.players;
    const p1 = list[0] || { id: 'cpuL', name: 'CPU', color: '#34d399' };
    const p2 = list[1] || { id: 'cpuR', name: 'CPU', color: '#fb923c' };
    const gL = buildSlinger(-LAUNCH.x, p1.color);
    const gR = buildSlinger(LAUNCH.x, p2.color);
    sides = {
      L: Object.assign(gL, { id: p1.id, name: p1.name, color: p1.color, isCPU: !list[0], score: 0, shots: MAX_SHOTS }),
      R: Object.assign(gR, { id: p2.id, name: p2.name, color: p2.color, isCPU: !list[1], score: 0, shots: MAX_SHOTS }),
    };
    buildBalloons();
    renderScores();
    restBand(sides.L); restBand(sides.R);
    turn = 'L';
    beginTurn();
  }

  // ---- animation loop -----------------------------------------------------
  function tick(t) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.045, (t - (lastT || t)) / 1000); lastT = t;
    const now = t / 1000;

    // balloons bob
    for (const b of balloons) {
      if (!b.alive) continue;
      b.mesh.position.y = b.base.y + Math.sin(now * 1.3 + b.phase) * 0.28;
      b.mesh.position.x = b.base.x + Math.cos(now * 0.9 + b.phase) * 0.12;
      b.mesh.rotation.z = Math.sin(now + b.phase) * 0.12;
    }
    // idle character breathing
    if (sides) for (const k of ['L', 'R']) { const s = sides[k]; if (s) s.body.position.y = 1.0 + Math.sin(now * 2 + (k === 'L' ? 0 : 1)) * 0.03; }

    stepProjectile(dt);

    // bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      const bu = bursts[i]; bu.t += dt;
      bu.bits.forEach(p => { p.v.y -= 16 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += .3; p.m.rotation.y += .4; p.m.material.opacity = Math.max(0, 1 - bu.t / 0.9); });
      if (bu.t > 0.9) { bu.bits.forEach(p => scene.remove(p.m)); bursts.splice(i, 1); }
    }

    // gentle camera drift
    camera.position.x = Math.sin(now * 0.25) * 1.6;
    camera.lookAt(0, 4.5, 0);
    renderer.render(scene, camera);
  }

  // ---- helpers ------------------------------------------------------------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

  // ---- lifecycle ----------------------------------------------------------
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function onKey(e) { if (state === 'over' && (e.key === 'Enter' || e.key === ' ')) setupMatch(); }
  function onClick() { if (state === 'over') setupMatch(); }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);

  return {
    start() { resize(); buildWorld(); setupMatch(); raf = requestAnimationFrame(tick); },
    onPlayers() { /* players are locked in at match start */ },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(cpuTimer); clearTimeout(flashPop._t);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKey);
      renderer.dispose();
    },
  };
}
