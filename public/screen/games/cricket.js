// Cricket Clash — screen side (3D floodlit stadium).
// A batting-vs-bowling duel down a real pitch. One player BATS while the other
// BOWLS; roles swap each innings and the higher total wins. With a single player
// the CPU fills the empty seat — so the human bats one innings and bowls the next
// (you get to do both, and both are shown on the big screen).
//
// Per ball: the bowler releases, the ball flies down the pitch, and the batter's
// swing timing (measured when the tap lands) decides the outcome — 6 / 4 / 2 / 1,
// a dot, or OUT (bowled). One wicket ends the innings; 6 legal balls do too.
import * as THREE from '/vendor/three.module.js';

export function createGame(api) {
  const root = api.root;

  // ---- rules / tuning -----------------------------------------------------
  const BALLS = 6;                 // one over per innings
  const FLIGHT = { slow: 1500, fast: 1050 }; // ms bowler-release → batting crease
  const AFTER = 260;               // ms crease → stumps if the ball is not hit
  const CPU_BOWL_DELAY = 1300;     // CPU winds up before releasing
  // swing timing error (ms) → outcome, keyed off |dt| where dt = swing − ideal
  const BAND = { six: 70, four: 150, two: 220, one: 320 };
  const EARLY_OUT = -430;          // swung wildly early → played on / bowled

  const NEAR_Z = 5.0, FAR_Z = -5.0;  // batsman crease / bowler crease along the pitch
  const STUMP_Z = 5.7;

  // ---- match state --------------------------------------------------------
  let match = null;   // { innings, roles, score:[a,b], target, ... }
  let ball = null;    // per-delivery state
  let state = 'idle'; // idle | intro | ready | bowling | result | break | over
  let raf = null, lastT = 0;
  let flashUntil = 0, flashHex = 0x000000;

  root.innerHTML = `
    <style>
      .ck-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; }
      .ck-top { position:absolute; top:22px; left:28px; right:28px; display:flex; justify-content:space-between; align-items:flex-start; gap:20px; }
      .ck-card { background:#0b1016cc; border:1px solid #ffffff1c; border-radius:16px; padding:12px 18px; backdrop-filter:blur(4px); box-shadow:0 8px 26px -10px #000; }
      .ck-card .lbl { font-size:12px; letter-spacing:.16em; color:var(--muted); font-weight:800; text-transform:uppercase; }
      .ck-bat .who { font-size:26px; font-weight:900; line-height:1.05; text-shadow:0 2px 8px #000; }
      .ck-bat .role { font-size:12px; color:#22d3ee; font-weight:800; letter-spacing:.05em; }
      .ck-score { text-align:center; }
      .ck-score .runs { font-size:44px; font-weight:900; line-height:1; }
      .ck-score .meta { font-size:13px; color:var(--muted); font-weight:700; margin-top:3px; }
      .ck-bowl { text-align:right; }
      .ck-bowl .who { font-size:22px; font-weight:900; text-shadow:0 2px 8px #000; }
      .ck-bowl .role { font-size:12px; color:#fbbf24; font-weight:800; letter-spacing:.05em; }
      .ck-target { position:absolute; top:112px; left:0; right:0; text-align:center; color:#fbbf24; font-weight:800; font-size:16px; text-shadow:0 2px 8px #000; }

      .ck-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; }
      .ck-count { font-size:150px; font-weight:900; text-shadow:0 10px 50px #000; animation:ckpop .4s ease; }
      .ck-call { font-weight:900; text-shadow:0 6px 30px #000; animation:ckpop .35s ease; }
      .ck-call.big6 { font-size:150px; color:#facc15; text-shadow:0 0 44px #f59e0b; }
      .ck-call.big4 { font-size:130px; color:#34d399; text-shadow:0 0 40px #10b981; }
      .ck-call.run  { font-size:104px; color:#e5e7eb; }
      .ck-call.dot  { font-size:92px; color:#94a3b8; }
      .ck-call.out  { font-size:132px; color:#ef4444; text-shadow:0 0 44px #b91c1c; }
      @keyframes ckpop { from{ transform:scale(.4); opacity:0 } to{ transform:scale(1); opacity:1 } }

      .ck-intro { display:flex; flex-direction:column; align-items:center; gap:6px; animation:ckpop .45s ease; }
      .ck-intro .k { font-size:22px; letter-spacing:.24em; color:var(--muted); font-weight:800; }
      .ck-intro .b { font-size:70px; font-weight:900; text-shadow:0 6px 22px #000; }
      .ck-intro .s { font-size:20px; color:var(--muted); }
      .ck-win .cup { font-size:110px; animation:ckpop .5s ease; }
      .ck-win .who { font-size:52px; font-weight:900; text-shadow:0 6px 20px #000; }
      .ck-win .line { font-size:22px; color:var(--muted); margin-top:6px; }
      .ck-win .hint { font-size:18px; color:var(--muted); margin-top:18px; }

      .ck-foot { position:absolute; bottom:20px; left:0; right:0; text-align:center; color:var(--muted); font-size:15px; }
    </style>
    <canvas class="ck-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
    <div class="ck-hud">
      <div class="ck-top">
        <div class="ck-card ck-bat"><div class="lbl">Batting</div><div class="who" id="ckBatName">—</div><div class="role">🏏 on strike</div></div>
        <div class="ck-card ck-score"><div class="runs" id="ckRuns">0</div><div class="meta" id="ckMeta">0 balls</div></div>
        <div class="ck-card ck-bowl"><div class="lbl">Bowling</div><div class="who" id="ckBowlName">—</div><div class="role">🎯 to bowl</div></div>
      </div>
      <div class="ck-target" id="ckTarget"></div>
      <div class="ck-center" id="ckCenter"></div>
      <div class="ck-foot">Bat &amp; bowl from your phones · Enter to continue · Esc to exit</div>
    </div>`;

  const canvas = root.querySelector('.ck-canvas');
  const center = root.querySelector('#ckCenter');
  const elBat = root.querySelector('#ckBatName');
  const elBowl = root.querySelector('#ckBowlName');
  const elRuns = root.querySelector('#ckRuns');
  const elMeta = root.querySelector('#ckMeta');
  const elTarget = root.querySelector('#ckTarget');
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // ---- renderer / scene ---------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x081019);
  scene.fog = new THREE.Fog(0x081019, 34, 70);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 300);
  camera.position.set(0, 4.3, 11.2); camera.lookAt(0, 1.2, -1.5);

  const ambient = new THREE.AmbientLight(0x8fa9c8, 0.55); scene.add(ambient);
  const moon = new THREE.DirectionalLight(0xcfe0ff, 0.85);
  moon.position.set(6, 16, 8); moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.left = -16; moon.shadow.camera.right = 16;
  moon.shadow.camera.top = 16; moon.shadow.camera.bottom = -10; moon.shadow.bias = -0.0004;
  scene.add(moon);

  const M = (c, e) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .85 }, e));
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const cyl = (rt, rb, h, s, m) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m);

  // ---- stadium ------------------------------------------------------------
  let stumpsNear, stumpsFar;
  buildStadium();
  function buildStadium() {
    // outfield
    const field = new THREE.Mesh(new THREE.CircleGeometry(19, 64), M(0x1f7a3a, { roughness: 1 }));
    field.rotation.x = -Math.PI / 2; field.receiveShadow = true; scene.add(field);
    // mown ring shading
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(9, 19, 64), M(0x27924a, { roughness: 1 }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.005; scene.add(ring2);
    // boundary rope
    const rope = new THREE.Mesh(new THREE.TorusGeometry(17, 0.12, 8, 80), M(0xf1f5f9, { emissive: 0x334155, roughness: .6 }));
    rope.rotation.x = -Math.PI / 2; rope.position.y = 0.06; scene.add(rope);

    // pitch strip
    const pitch = box(2.2, 0.04, 13.4, M(0xcbb38a, { roughness: 1 }));
    pitch.position.set(0, 0.02, 0); pitch.receiveShadow = true; scene.add(pitch);
    // crease lines
    const lineMat = M(0xffffff, { emissive: 0x555555, roughness: .6 });
    for (const z of [NEAR_Z, FAR_Z]) {
      const l = box(2.2, 0.02, 0.06, lineMat); l.position.set(0, 0.045, z); scene.add(l);
    }

    // stumps at both ends
    stumpsNear = makeStumps(); stumpsNear.position.set(0, 0, STUMP_Z); scene.add(stumpsNear);
    stumpsFar = makeStumps(); stumpsFar.position.set(0, 0, -STUMP_Z); scene.add(stumpsFar);

    // grandstand wall (open toward the camera) + crowd texture
    const crowd = makeCrowdTexture();
    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(21, 21, 7, 64, 1, true, -Math.PI * 0.92, Math.PI * 1.84),
      new THREE.MeshStandardMaterial({ map: crowd, side: THREE.BackSide, roughness: 1 }));
    stand.position.y = 3.5; scene.add(stand);
    // roof band
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(21.6, 21.6, 0.8, 64, 1, true, -Math.PI * 0.92, Math.PI * 1.84), M(0x121821, { roughness: 1 }));
    roof.position.y = 7.2; scene.add(roof);

    // floodlight pylons
    for (const a of [-2.35, -0.8, 0.8, 2.35]) {
      const x = Math.sin(a) * 20, z = Math.cos(a) * 20;
      const pole = cyl(0.18, 0.26, 13, 10, M(0x30363f, { roughness: .7 }));
      pole.position.set(x, 6.5, z); scene.add(pole);
      const panel = box(3.2, 1.5, 0.3, M(0x0c0f14, { emissive: 0xdfe8ff, emissiveIntensity: 1.4 }));
      panel.position.set(x * 0.92, 12.6, z * 0.92); panel.lookAt(0, 2, 0); scene.add(panel);
      const fl = new THREE.PointLight(0xdfe8ff, 90, 60, 2); fl.position.set(x * 0.8, 12, z * 0.8); scene.add(fl);
    }
  }

  function makeStumps() {
    const g = new THREE.Group();
    const wood = M(0xf5e6c8, { roughness: .6 });
    for (const dx of [-0.22, 0, 0.22]) { const s = cyl(0.05, 0.05, 1.0, 8, wood); s.position.set(dx, 0.5, 0); s.castShadow = true; g.add(s); }
    for (const dx of [-0.11, 0.11]) { const b = cyl(0.03, 0.03, 0.24, 6, wood); b.rotation.z = Math.PI / 2; b.position.set(dx, 1.02, 0); g.add(b); }
    g.userData.fall = 0;
    return g;
  }
  function resetStumps(s) { s.rotation.set(0, 0, 0); s.position.y = 0; s.userData.fall = 0; s.visible = true; }

  function makeCrowdTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d');
    const grd = x.createLinearGradient(0, 0, 0, 96); grd.addColorStop(0, '#0c1420'); grd.addColorStop(1, '#162234');
    x.fillStyle = grd; x.fillRect(0, 0, 512, 96);
    const cols = ['#e2e8f0', '#f87171', '#60a5fa', '#fbbf24', '#34d399', '#c084fc', '#fb7185'];
    for (let j = 20; j < 92; j += 8) for (let i = 4; i < 512; i += 8) {
      x.fillStyle = cols[(i * j) % cols.length];
      x.globalAlpha = 0.35 + ((i + j) % 5) * 0.12;
      x.beginPath(); x.arc(i + (j % 16 ? 0 : 4), j, 2.4, 0, 7); x.fill();
    }
    x.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(6, 1); return t;
  }

  // ---- players (figures) --------------------------------------------------
  function makeFigure(color, kind) {
    const g = new THREE.Group();
    const skin = M(new THREE.Color(color), { roughness: .55 });
    const kit = M(0xf4f6f8, { roughness: .7 });
    const dark = M(0x1f2937, { roughness: .8 });
    const torso = box(0.5, 0.62, 0.3, kit); torso.position.y = 1.12; torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 16), skin); head.position.y = 1.58; head.castShadow = true;
    const legL = box(0.16, 0.6, 0.18, dark), legR = box(0.16, 0.6, 0.18, dark);
    legL.position.set(-0.13, 0.5, 0); legR.position.set(0.13, 0.5, 0);
    // arms are pivots so we can swing / windmill them
    const armL = limb(kit), armR = limb(kit);
    armL.position.set(-0.3, 1.36, 0); armR.position.set(0.3, 1.36, 0);
    g.add(torso, head, legL, legR, armL, armR);
    g.userData = { armL, armR };
    if (kind === 'bat') {
      const bat = box(0.12, 0.86, 0.05, M(0xcaa15a, { roughness: .5 }));
      bat.position.y = -0.5; armR.add(bat); g.userData.bat = bat;
    }
    return g;
  }
  function limb(mat) {
    const pivot = new THREE.Group();
    const seg = box(0.13, 0.5, 0.13, mat); seg.position.y = -0.25; seg.castShadow = true; pivot.add(seg);
    return pivot;
  }

  const batsman = makeFigure('#22d3ee', 'bat');
  batsman.position.set(0.55, 0, NEAR_Z - 0.5); batsman.rotation.y = Math.PI; scene.add(batsman); // faces bowler
  const bowler = makeFigure('#fbbf24', 'ball');
  bowler.position.set(0, 0, FAR_Z + 0.4); scene.add(bowler); // faces batsman

  // the ball
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 16), M(0xd11a2a, { roughness: .35, emissive: 0x3a0207 }));
  ballMesh.castShadow = true; ballMesh.visible = false; scene.add(ballMesh);

  // ---- input --------------------------------------------------------------
  api.onInput((data) => {
    if (!match) return;
    if (data.type === 'bowl' && data.playerId === match.roles.bowlerId) {
      requestBowl(data.speed === 'fast' ? 'fast' : 'slow');
    } else if (data.type === 'swing' && data.playerId === match.roles.batterId) {
      resolveSwing(performance.now());
    } else if (data.type === 'next') {
      advance();
    }
  });

  // ---- match flow ---------------------------------------------------------
  function startMatch() {
    const list = api.players;
    const p1 = list[0] || { id: 'cpu-a', name: 'CPU', color: '#22d3ee' };
    const p2 = list[1] || { id: 'cpu-b', name: 'CPU', color: '#fbbf24' };
    match = {
      players: [p1, p2],
      innings: 0,           // 0 = first, 1 = second
      score: [0, 0],
      balls: 0, out: false,
      target: null,
      roles: null,
    };
    setInnings(0);
  }

  function setInnings(n) {
    match.innings = n; match.balls = 0; match.out = false;
    // innings 0: players[0] bats, players[1] bowls. innings 1: swap.
    const bat = match.players[n === 0 ? 0 : 1];
    const bowl = match.players[n === 0 ? 1 : 0];
    match.roles = {
      batterId: bat.id, batterName: bat.name, batterColor: bat.color,
      bowlerId: bowl.id, bowlerName: bowl.name, bowlerColor: bowl.color,
      batterCPU: isCPU(bat.id), bowlerCPU: isCPU(bowl.id),
    };
    match.target = n === 1 ? match.score[0] + 1 : null;
    tintKit(batsman, bat.color); tintKit(bowler, bowl.color);
    resetStumps(stumpsNear); resetStumps(stumpsFar);
    renderHUD();
    intro();
  }
  const isCPU = id => /^cpu-/.test(id);
  function tintKit(fig, color) {
    // head takes the player colour so you can tell who is who
    fig.children[1].material.color.set(color);
  }

  function intro() {
    state = 'intro';
    const r = match.roles;
    center.innerHTML = `<div class="ck-intro">
      <div class="k">INNINGS ${match.innings + 1} OF 2</div>
      <div class="b" style="color:${r.batterColor}">${esc(r.batterName)} batting</div>
      <div class="s">${esc(r.bowlerName)} bowling · ${BALLS} balls · 1 wicket${match.target ? ` · needs ${match.target} to win` : ''}</div>
    </div>`;
    broadcast('intro');
    clearTimeout(intro._t); intro._t = setTimeout(nextBall, 2600);
  }

  function nextBall() {
    if (state === 'over') return;
    center.innerHTML = '';
    ballMesh.visible = false;
    state = 'ready';
    ball = { released: false, swung: false, speed: 'slow', releaseT: 0, contactT: 0, endT: 0, cpuSwingAt: 0, cpuBowlAt: 0 };
    resetStumps(stumpsNear);
    renderHUD();
    broadcast('ready');
    // CPU bowler winds up on its own
    if (match.roles.bowlerCPU) ball.cpuBowlAt = performance.now() + CPU_BOWL_DELAY;
  }

  function requestBowl(speed) {
    if (state !== 'ready' || !ball || ball.released) return;
    ball.speed = speed;
    const now = performance.now();
    ball.released = true; ball.releaseT = now;
    ball.contactT = now + FLIGHT[speed];
    ball.endT = ball.contactT + AFTER;
    state = 'bowling';
    ballMesh.visible = true;
    bowlAnimT = now;   // trigger the windmill
    // CPU batter picks a swing time (skill = timing error around the ideal)
    if (match.roles.batterCPU) ball.cpuSwingAt = ball.contactT + cpuSwingError();
    broadcast('bowling');
  }
  let bowlAnimT = -1e9, swingAnimT = -1e9;

  function cpuSwingError() {
    const r = Math.random();
    if (r < 0.13) return EARLY_OUT - 60 - Math.random() * 120;  // occasional wild miss → out
    if (r < 0.33) return (Math.random() * 2 - 1) * 60;          // sweet timing → boundary
    return (Math.random() * 2 - 1) * 190;                       // ordinary contact
  }

  function resolveSwing(now) {
    if (state !== 'bowling' || !ball || ball.swung) return;
    ball.swung = true;
    swingAnimT = now;
    const dt = now - ball.contactT;         // <0 early, >0 late
    let runs = 0, out = false, kind = 'dot';
    const a = Math.abs(dt);
    if (dt < EARLY_OUT) { out = true; kind = 'out'; }
    else if (a <= BAND.six) { runs = 6; kind = 'six'; }
    else if (a <= BAND.four) { runs = 4; kind = 'four'; }
    else if (a <= BAND.two) { runs = 2; kind = 'run'; }
    else if (a <= BAND.one) { runs = 1; kind = 'run'; }
    else { runs = 0; kind = 'dot'; }
    concludeBall(runs, out, kind, dt);
  }

  function concludeBall(runs, out, kind, dt) {
    state = 'result';
    match.balls++;
    if (out) { match.out = true; knockStumps(); }
    else match.score[match.innings] += runs;

    // launch the struck ball for the replay beat
    if (!out && ball.swung && runs > 0) launchHit(runs, dt);
    else if (out) ballThroughToStumps();
    else ballThroughToStumps(); // dot: trickles through / defended

    flash(kind === 'out' ? 0xef4444 : kind === 'six' ? 0xf59e0b : kind === 'four' ? 0x10b981 : 0x000000, kind === 'dot' ? 0 : 0.5);
    showCall(kind, runs);
    renderHUD();
    broadcast('result', { outcome: { kind, runs, out } });

    const done = match.out || match.balls >= BALLS ||
                 (match.target != null && match.score[1] >= match.target);
    clearTimeout(concludeBall._t);
    concludeBall._t = setTimeout(() => {
      if (done) endInnings(); else nextBall();
    }, out ? 2300 : 1700);
  }

  function showCall(kind, runs) {
    const map = {
      six: `<div class="ck-call big6">SIX! 🎉</div>`,
      four: `<div class="ck-call big4">FOUR! 🏏</div>`,
      run: `<div class="ck-call run">${runs} run${runs > 1 ? 's' : ''}</div>`,
      dot: `<div class="ck-call dot">• dot ball</div>`,
      out: `<div class="ck-call out">OUT! 🎯</div>`,
    };
    center.innerHTML = map[kind] || '';
  }

  function endInnings() {
    center.innerHTML = '';
    if (match.innings === 0) { setInnings(1); return; }
    gameOver();
  }

  function gameOver() {
    state = 'over';
    ballMesh.visible = false;
    const [s0, s1] = match.score;
    const [p0, p1] = match.players;
    let winner = null, line;
    if (s0 > s1) { winner = p0; line = `${esc(p0.name)} ${s0} beat ${esc(p1.name)} ${s1}`; }
    else if (s1 > s0) { winner = p1; line = `${esc(p1.name)} ${s1} beat ${esc(p0.name)} ${s0}`; }
    else line = `Tie! ${s0} apiece`;
    center.innerHTML = `<div class="ck-win"><div class="cup">${winner ? '🏆' : '🤝'}</div>
      <div class="who" style="color:${winner ? winner.color : '#e5e7eb'}">${winner ? esc(winner.name) + ' wins!' : "It's a tie!"}</div>
      <div class="line">${line}</div>
      <div class="hint">Enter / tap to play again · Esc to exit</div></div>`;
    elTarget.textContent = '';
    broadcast('over', { winnerName: winner ? winner.name : null });
  }

  function advance() {
    if (state === 'over') { startMatch(); }
  }

  // ---- ball physics -------------------------------------------------------
  let hitVel = null, hitT = 0;
  function launchHit(runs, dt) {
    // aim: mistimed early → leg side (+x), late → off side (−x); power scales with runs
    const side = dt < 0 ? 1 : -1;
    const pow = runs >= 6 ? 1 : runs >= 4 ? 0.72 : 0.4;
    hitVel = new THREE.Vector3(side * (2 + pow * 4) * (0.5 + Math.random()), runs >= 6 ? 9 + Math.random() * 2 : runs >= 4 ? 3.2 : 4.5, -(6 + pow * 9));
    hitT = performance.now();
    ballMesh.position.set(0.35, 0.85, NEAR_Z - 0.35);
  }
  function ballThroughToStumps() { hitVel = null; }
  function knockStumps() { stumpsNear.userData.fall = 0.0001; }

  function updateBall(now) {
    if (!ball) return;
    if (state === 'bowling' && ball.released) {
      // timed-out: batter never swung → bowled
      if (!ball.swung && now >= ball.endT) { concludeBall(0, true, 'out', 999); return; }
      const p = Math.min(1, (now - ball.releaseT) / FLIGHT[ball.speed]);
      placeBallFlight(p);
    } else if (state === 'result') {
      if (hitVel) { // struck ball arcs away
        const t = (now - hitT) / 1000;
        ballMesh.position.x = 0.35 + hitVel.x * t;
        ballMesh.position.y = Math.max(0.13, 0.85 + hitVel.y * t - 4.9 * t * t);
        ballMesh.position.z = (NEAR_Z - 0.35) + hitVel.z * t;
      } else if (ball.released) { // dot / bowled: ball carries on to the stumps
        const p = Math.min(1, (now - ball.contactT) / AFTER);
        if (p < 1) placeBallToStumps(p);
        else ballMesh.visible = false;
      }
    }
  }
  function placeBallFlight(p) {
    // z from bowler crease to batting crease; a pitched bounce in the middle
    ballMesh.position.z = FAR_Z + (NEAR_Z - FAR_Z) * p;
    ballMesh.position.x = 0.06 * Math.sin(p * 3);
    const bounce = 0.6;
    ballMesh.position.y = p < bounce
      ? 2.0 - (2.0 - 0.22) * (p / bounce)
      : 0.22 + (0.9 - 0.22) * ((p - bounce) / (1 - bounce));
    ballMesh.visible = true;
  }
  function placeBallToStumps(p) {
    ballMesh.position.z = NEAR_Z + (STUMP_Z - NEAR_Z) * p;
    ballMesh.position.x *= (1 - p);
    ballMesh.position.y = 0.4 * (1 - p) + 0.35;
    ballMesh.visible = true;
  }

  // ---- HUD ----------------------------------------------------------------
  function renderHUD() {
    if (!match) return;
    const r = match.roles;
    elBat.textContent = r.batterName; elBat.style.color = r.batterColor;
    elBowl.textContent = r.bowlerName; elBowl.style.color = r.bowlerColor;
    elRuns.textContent = match.score[match.innings];
    const left = Math.max(0, BALLS - match.balls);
    elMeta.textContent = `${match.balls}/${BALLS} balls${match.out ? ' · OUT' : ` · ${left} left`}`;
    elTarget.textContent = match.target != null
      ? `🎯 Target ${match.target} — needs ${Math.max(0, match.target - match.score[1])} from ${left}`
      : (match.innings === 0 ? 'Set a total to defend' : '');
  }

  function flash(hex, amt) { if (!amt) return; flashHex = hex; flashUntil = performance.now() + 260; }

  // ---- messaging to phones ------------------------------------------------
  function broadcast(phase, extra) {
    if (!match) return;
    api.toPlayers(Object.assign({
      phase, innings: match.innings,
      batterId: match.roles.batterId, bowlerId: match.roles.bowlerId,
      batterName: match.roles.batterName, bowlerName: match.roles.bowlerName,
      score: match.score[match.innings], target: match.target,
      balls: match.balls, ballsMax: BALLS, out: match.out,
    }, extra || {}));
  }

  // ---- animation loop -----------------------------------------------------
  function tick(t) {
    raf = requestAnimationFrame(tick);
    const now = t; lastT = t;

    // CPU actors
    if (ball) {
      if (state === 'ready' && match.roles.bowlerCPU && ball.cpuBowlAt && now >= ball.cpuBowlAt) requestBowl(Math.random() < 0.5 ? 'fast' : 'slow');
      if (state === 'bowling' && match.roles.batterCPU && ball.cpuSwingAt && !ball.swung && now >= ball.cpuSwingAt) resolveSwing(now);
    }

    updateBall(now);

    // bowler windmill during flight
    const bw = bowler.userData;
    const bwT = (now - bowlAnimT) / 620;
    if (bwT >= 0 && bwT < 1) { bw.armR.rotation.x = -Math.PI * 2 * bwT; bowler.position.z = (FAR_Z + 0.4) + Math.sin(bwT * Math.PI) * 0.6; }
    else { bw.armR.rotation.x = -0.2; if (bowler.position.z !== FAR_Z + 0.4) bowler.position.z = FAR_Z + 0.4; }
    bw.armL.rotation.x = -0.2;

    // batsman: ready stance + swing arc
    const u = batsman.userData;
    const swT = (now - swingAnimT) / 340;
    if (swT >= 0 && swT < 1) { const s = Math.sin(Math.PI * swT); u.armR.rotation.x = -0.4 - s * 2.2; u.armL.rotation.x = -0.4 - s * 1.6; batsman.rotation.z = -s * 0.35; }
    else { u.armR.rotation.x = -0.4; u.armL.rotation.x = -0.4; batsman.rotation.z = 0; }

    // stumps toppling on a wicket
    for (const st of [stumpsNear, stumpsFar]) if (st.userData.fall) {
      st.userData.fall = Math.min(1, st.userData.fall + 0.06);
      st.rotation.x = st.userData.fall * 1.3; st.position.y = -st.userData.fall * 0.1;
    }

    // floodlit flash on big moments
    if (now < flashUntil) { const k = (flashUntil - now) / 260; ambient.intensity = 0.55 + k * 1.2; ambient.color.lerp(new THREE.Color(flashHex), 0.3); }
    else { ambient.intensity += (0.55 - ambient.intensity) * 0.1; ambient.color.lerp(new THREE.Color(0x8fa9c8), 0.1); }

    // gentle broadcast camera drift
    camera.position.x = Math.sin(now / 4200) * 0.6;
    camera.lookAt(0, 1.2, -1.5);
    renderer.render(scene, camera);
  }

  // ---- lifecycle ----------------------------------------------------------
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function onKey(e) {
    if (e.key === 'Enter' || e.key === ' ') { if (state === 'over') advance(); }
  }
  function onClick() { if (state === 'over') advance(); }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);

  return {
    start() { resize(); startMatch(); raf = requestAnimationFrame(tick); },
    onPlayers() { /* teams are locked in when the match starts */ },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(intro._t); clearTimeout(concludeBall._t);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKey);
      root.removeEventListener('click', onClick);
      renderer.dispose();
    },
  };
}
