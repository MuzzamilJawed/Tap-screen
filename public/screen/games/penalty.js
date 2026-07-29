// Penalty Shootout — screen side (3D floodlit football stadium).
// A penalty duel: one player is the TAKER, the other is the KEEPER, and the
// roles swap every kick. Each player takes 3 or 5 kicks (chosen before kick-off);
// if the shootout is level after regulation it goes to sudden death — one kick
// each, repeated until somebody wins.
//
// Per kick: the taker aims anywhere at (or past) the goal mouth from their phone
// and times a sweeping power bar; the keeper blind-picks one of six dive zones
// before the ball is struck. The aim is never drawn on the big screen before the
// strike, so the keeper can't read it off the TV.
import * as THREE from '/vendor/three.module.js';

export function createGame(api) {
  const root = api.root;

  // ---- pitch / goal metrics (metres; the goal sits a little closer than a
  // real 11m spot so it reads well on a TV) ---------------------------------
  const GOAL_W = 7.32, GOAL_H = 2.44, GOAL_D = 2.0;
  const POST_X = GOAL_W / 2;
  const GOAL_Z = -10.5;          // goal line
  const NET_Z = GOAL_Z - GOAL_D; // back of the net
  const SPOT_Z = 0;              // penalty spot
  const BALL_R = 0.11;

  // The phone's aim pad spans a bit more than the frame, so you can genuinely
  // miss. These map normalised aim (ax -1..1, ay 0..1) onto the goal plane.
  const AIM_X = POST_X * 1.32;   // 4.83
  const AIM_Y = GOAL_H * 1.38;   // 3.37

  // ---- rules / tuning -----------------------------------------------------
  let FORMAT = 5;                // kicks each in regulation (3 or 5)
  const AIM_MS = 9000;           // shot clock per kick
  const RUNUP_MS = 640;          // taker's run-up before contact
  const KEEPER_REACT = 60;       // keeper commits just after contact
  const FLIGHT = { slow: 980, fast: 560 };  // ms spot → goal line by power

  // Six dive zones, as the keeper sees them on the phone.
  const ZONES = [
    { id: 'tl', x: -2.35, y: 1.85 }, { id: 'tc', x: 0, y: 1.95 }, { id: 'tr', x: 2.35, y: 1.85 },
    { id: 'bl', x: -2.45, y: 0.55 }, { id: 'bc', x: 0, y: 0.45 }, { id: 'br', x: 2.45, y: 0.55 },
  ];
  const ZONE_BY_ID = Object.fromEntries(ZONES.map(z => [z.id, z]));
  // CPU keepers guess low and wide more often than they fly into a top corner.
  const CPU_ZONE_W = { bl: .22, br: .22, bc: .18, tl: .13, tr: .13, tc: .12 };

  // ---- match state --------------------------------------------------------
  let match = null;   // { players, score, kicks, round, sudden, ... }
  let kick = null;    // per-kick state
  let state = 'format'; // format | intro | ready | runup | flight | result | over
  let raf = null;
  let flashUntil = 0, flashHex = 0x000000;
  let crowdEnergy = 0.18;

  root.innerHTML = `
    <style>
      .pk-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; }
      .pk-top { position:absolute; top:22px; left:28px; right:28px; display:flex; justify-content:space-between; align-items:flex-start; gap:20px; }
      .pk-card { background:#08120bcc; border:1px solid #ffffff1c; border-radius:16px; padding:12px 18px; backdrop-filter:blur(4px); box-shadow:0 8px 26px -10px #000; }
      .pk-card .lbl { font-size:12px; letter-spacing:.16em; color:var(--muted); font-weight:800; text-transform:uppercase; }
      .pk-side .who { font-size:26px; font-weight:900; line-height:1.05; text-shadow:0 2px 8px #000; }
      .pk-side .role { font-size:12px; font-weight:800; letter-spacing:.05em; }
      .pk-side.right { text-align:right; }
      .pk-score { text-align:center; min-width:210px; }
      .pk-score .nums { font-size:46px; font-weight:900; line-height:1; letter-spacing:.02em; }
      .pk-score .meta { font-size:13px; color:var(--muted); font-weight:700; margin-top:4px; }

      .pk-marks { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
      .pk-row { display:flex; gap:5px; justify-content:center; }
      .pk-dot { width:15px; height:15px; border-radius:50%; border:2px solid #ffffff33; background:#0b1410; }
      .pk-dot.goal { background:#22c55e; border-color:#4ade80; box-shadow:0 0 10px #22c55e99; }
      .pk-dot.miss { background:#ef4444; border-color:#f87171; }
      .pk-dot.now  { border-color:#fbbf24; animation:pkpulse 1s infinite; }
      @keyframes pkpulse { 50% { box-shadow:0 0 12px #fbbf24; } }

      .pk-clock { position:absolute; top:150px; left:0; right:0; text-align:center; }
      .pk-clock .bar { display:inline-block; width:min(340px,32vw); height:9px; border-radius:6px; background:#0b1410cc; border:1px solid #ffffff22; overflow:hidden; }
      .pk-clock .bar > i { display:block; height:100%; width:100%; background:linear-gradient(90deg,#22c55e,#fde047,#ef4444); transform-origin:left; }
      .pk-clock .txt { font-size:13px; letter-spacing:.14em; font-weight:800; color:var(--muted); margin-bottom:6px; }

      .pk-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; }
      .pk-call { font-weight:900; text-shadow:0 6px 30px #000; animation:pkpop .35s ease; }
      .pk-call.goal { font-size:150px; color:#4ade80; text-shadow:0 0 46px #16a34a; }
      .pk-call.save { font-size:126px; color:#38bdf8; text-shadow:0 0 40px #0284c7; }
      .pk-call.miss { font-size:118px; color:#f87171; text-shadow:0 0 40px #b91c1c; }
      .pk-call.post { font-size:112px; color:#fbbf24; text-shadow:0 0 40px #b45309; }
      .pk-call small { display:block; font-size:24px; color:#cbd5e1; font-weight:800; letter-spacing:.04em; margin-top:6px; text-shadow:0 2px 10px #000; }
      @keyframes pkpop { from{ transform:scale(.4); opacity:0 } to{ transform:scale(1); opacity:1 } }

      .pk-intro { display:flex; flex-direction:column; align-items:center; gap:8px; animation:pkpop .45s ease; }
      .pk-intro .k { font-size:20px; letter-spacing:.24em; color:var(--muted); font-weight:800; }
      .pk-intro .b { font-size:66px; font-weight:900; text-shadow:0 6px 22px #000; line-height:1.05; }
      .pk-intro .s { font-size:20px; color:var(--muted); }
      .pk-intro .vs { font-size:15px; color:#94a3b8; font-weight:700; }

      .pk-pick { pointer-events:auto; display:flex; flex-direction:column; align-items:center; gap:20px; animation:pkpop .4s ease; }
      .pk-pick .t { font-size:54px; font-weight:900; text-shadow:0 6px 22px #000; }
      .pk-pick .s { font-size:18px; color:var(--muted); margin-top:-10px; }
      .pk-fmt { display:flex; gap:20px; }
      .pk-fmt button { min-width:190px; padding:22px 26px; border-radius:20px; font-weight:900; font-size:30px;
                       background:#0d1a12; border:2px solid #2a4034; color:#e2e8f0; box-shadow:0 14px 34px -16px #000;
                       transition:transform .1s ease, border-color .15s ease, background .15s ease; }
      .pk-fmt button span { display:block; font-size:13px; font-weight:800; letter-spacing:.1em; color:var(--muted); margin-top:6px; }
      .pk-fmt button:hover, .pk-fmt button.on { transform:translateY(-3px); border-color:#4ade80; background:#12251a; }

      .pk-win .cup { font-size:104px; animation:pkpop .5s ease; }
      .pk-win .who { font-size:52px; font-weight:900; text-shadow:0 6px 20px #000; }
      .pk-win .line { font-size:22px; color:var(--muted); margin-top:6px; }
      .pk-win .hint { font-size:18px; color:var(--muted); margin-top:18px; }

      .pk-foot { position:absolute; bottom:20px; left:0; right:0; text-align:center; color:var(--muted); font-size:15px; }
    </style>
    <canvas class="pk-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
    <div class="pk-hud">
      <div class="pk-top">
        <div class="pk-card pk-side"><div class="lbl">Taking</div><div class="who" id="pkTakerName">—</div><div class="role" id="pkTakerRole" style="color:#4ade80">⚽ on the spot</div></div>
        <div class="pk-card pk-score">
          <div class="nums" id="pkNums">0 – 0</div>
          <div class="meta" id="pkMeta">best of 5</div>
          <div class="pk-marks"><div class="pk-row" id="pkMarksA"></div><div class="pk-row" id="pkMarksB"></div></div>
        </div>
        <div class="pk-card pk-side right"><div class="lbl">Keeping</div><div class="who" id="pkKeepName">—</div><div class="role" style="color:#38bdf8">🧤 on the line</div></div>
      </div>
      <div class="pk-clock" id="pkClock" style="display:none">
        <div class="txt" id="pkClockTxt">SHOT CLOCK</div>
        <div class="bar"><i id="pkClockBar"></i></div>
      </div>
      <div class="pk-center" id="pkCenter"></div>
      <div class="pk-foot">Aim &amp; keep from your phones · Enter to continue · Esc to exit</div>
    </div>`;

  const canvas = root.querySelector('.pk-canvas');
  const center = root.querySelector('#pkCenter');
  const elTaker = root.querySelector('#pkTakerName');
  const elKeeper = root.querySelector('#pkKeepName');
  const elNums = root.querySelector('#pkNums');
  const elMeta = root.querySelector('#pkMeta');
  const elMarksA = root.querySelector('#pkMarksA');
  const elMarksB = root.querySelector('#pkMarksB');
  const elClock = root.querySelector('#pkClock');
  const elClockBar = root.querySelector('#pkClockBar');
  const elClockTxt = root.querySelector('#pkClockTxt');
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // =========================================================================
  // Crowd audio — a synthesised terrace bed that roars on big moments. No
  // asset files, and it stays silent until the browser lets us start it.
  // =========================================================================
  const audio = makeAudio();
  function makeAudio() {
    let ctx;
    const dead = { unlock() {}, roar() {}, kick() {}, whistle() {}, clang() {}, close() {} };
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return dead; }
    if (!ctx) return dead;

    const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);

    // Looping brown-ish noise = distant terrace murmur.
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.025 * w) / 1.025; d[i] = last * 3.2; }
    const bed = ctx.createBufferSource(); bed.buffer = buf; bed.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 430; lp.Q.value = 0.6;
    const bedGain = ctx.createGain(); bedGain.gain.value = 0.34;
    bed.connect(lp); lp.connect(bedGain); bedGain.connect(master);
    try { bed.start(); } catch (e) { /* already started */ }

    const now = () => ctx.currentTime;
    function noiseBurst(dur, freq, q, peak) {
      const n = ctx.createBufferSource();
      const b = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
      const c = b.getChannelData(0);
      for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1;
      n.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, now());
      g.gain.exponentialRampToValueAtTime(0.0001, now() + dur);
      n.connect(f); f.connect(g); g.connect(master); n.start();
      n.stop(now() + dur);
    }
    function tone(type, f0, f1, dur, peak) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, now());
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), now() + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, now());
      g.gain.exponentialRampToValueAtTime(0.0001, now() + dur);
      o.connect(g); g.connect(master); o.start(); o.stop(now() + dur);
    }

    return {
      unlock() {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        master.gain.cancelScheduledValues(now());
        master.gain.linearRampToValueAtTime(0.55, now() + 1.2);
      },
      // level 0..1 — how hard the stadium goes up
      roar(level = 1) {
        const t = now(), peak = 0.34 + level * 1.25;
        bedGain.gain.cancelScheduledValues(t);
        bedGain.gain.setValueAtTime(bedGain.gain.value, t);
        bedGain.gain.linearRampToValueAtTime(peak, t + 0.12);
        bedGain.gain.linearRampToValueAtTime(0.34, t + 1.6 + level * 1.6);
        lp.frequency.cancelScheduledValues(t);
        lp.frequency.setValueAtTime(lp.frequency.value, t);
        lp.frequency.linearRampToValueAtTime(500 + level * 2200, t + 0.12);
        lp.frequency.linearRampToValueAtTime(430, t + 1.8 + level * 1.6);
      },
      kick() { noiseBurst(0.11, 1100, 1.1, 0.5); tone('sine', 150, 60, 0.16, 0.4); },
      whistle() { tone('triangle', 2050, 2250, 0.34, 0.16); },
      clang() { tone('triangle', 620, 240, 0.55, 0.3); tone('sine', 1450, 700, 0.35, 0.14); },
      close() { try { ctx.close(); } catch (e) { /* ignore */ } },
    };
  }
  const unlockAudio = () => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  // =========================================================================
  // Renderer / scene
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060d14);
  scene.fog = new THREE.Fog(0x060d14, 30, 78);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 300);
  const camPos = new THREE.Vector3(0, 2.9, 5.4);
  const camLook = new THREE.Vector3(0, 1.25, GOAL_Z);
  const camPosWant = camPos.clone(), camLookWant = camLook.clone();
  camera.position.copy(camPos); camera.lookAt(camLook);

  const ambient = new THREE.AmbientLight(0x93aec9, 0.6); scene.add(ambient);
  const key = new THREE.DirectionalLight(0xdbe8ff, 0.95);
  key.position.set(7, 18, 6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -14; key.shadow.camera.right = 14;
  key.shadow.camera.top = 8; key.shadow.camera.bottom = -16; key.shadow.bias = -0.0004;
  scene.add(key);

  const M = (c, e) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .85 }, e));
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const cyl = (rt, rb, h, s, m) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m);

  // =========================================================================
  // Stadium
  // =========================================================================
  buildPitch();
  const netBack = buildGoal();
  const crowd = buildStands();
  buildFloodlights();

  function buildPitch() {
    const turf = box(72, 0.2, 96, M(0x1e7c3c, { roughness: 1 }));
    turf.position.set(0, -0.1, -18); turf.receiveShadow = true; scene.add(turf);
    // mown stripes running across the camera
    for (let i = 0; i < 14; i++) {
      if (i % 2) continue;
      const s = box(72, 0.02, 6, M(0x24913f, { roughness: 1 }));
      s.position.set(0, 0.012, -48 + i * 6 + 3); scene.add(s);
    }
    const paint = M(0xf1f5f9, { emissive: 0x2b3440, roughness: .6 });
    const line = (w, d, x, z) => { const l = box(w, 0.02, d, paint); l.position.set(x, 0.03, z); scene.add(l); };
    line(72, 0.14, 0, GOAL_Z);                       // goal line
    line(40.3, 0.14, 0, GOAL_Z + 16.5);              // 18-yard line
    line(0.14, 16.5, -20.15, GOAL_Z + 8.25);         // box sides
    line(0.14, 16.5, 20.15, GOAL_Z + 8.25);
    line(18.3, 0.14, 0, GOAL_Z + 5.5);               // 6-yard line
    line(0.14, 5.5, -9.15, GOAL_Z + 2.75);
    line(0.14, 5.5, 9.15, GOAL_Z + 2.75);
    // penalty spot + the D
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 20), paint);
    spot.rotation.x = -Math.PI / 2; spot.position.set(0, 0.035, SPOT_Z); scene.add(spot);
    const arc = new THREE.Mesh(new THREE.RingGeometry(9.05, 9.19, 64, 1, Math.PI * 1.18, Math.PI * 0.64), paint);
    arc.rotation.x = -Math.PI / 2; arc.position.set(0, 0.035, SPOT_Z); scene.add(arc);
  }

  // Goal frame + a net woven from line segments (so it can bulge on a goal).
  function buildGoal() {
    const white = M(0xf8fafc, { roughness: .35, metalness: .05, emissive: 0x1e293b });
    const R = 0.075;
    const postL = cyl(R, R, GOAL_H, 12, white); postL.position.set(-POST_X, GOAL_H / 2, GOAL_Z);
    const postR = postL.clone(); postR.position.x = POST_X;
    const bar = cyl(R, R, GOAL_W + R * 2, 12, white);
    bar.rotation.z = Math.PI / 2; bar.position.set(0, GOAL_H, GOAL_Z);
    [postL, postR, bar].forEach(m => { m.castShadow = true; scene.add(m); });
    // back stanchions
    for (const sx of [-1, 1]) {
      const s = cyl(0.05, 0.05, GOAL_H * 0.9, 8, white);
      s.position.set(sx * POST_X, GOAL_H * 0.45, NET_Z); scene.add(s);
    }

    const netMat = new THREE.LineBasicMaterial({ color: 0xd8e6f2, transparent: true, opacity: 0.42 });
    // --- back net: a lattice we keep hold of so a goal can push it out ------
    const NX = 26, NY = 11;
    const pts = [];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      pts.push(new THREE.Vector3(-POST_X + (GOAL_W * i) / (NX - 1), (GOAL_H * j) / (NY - 1), NET_Z));
    }
    const idx = [];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const a = j * NX + i;
      if (i < NX - 1) idx.push(a, a + 1);
      if (j < NY - 1) idx.push(a, a + NX);
    }
    const backGeo = new THREE.BufferGeometry().setFromPoints(pts);
    backGeo.setIndex(idx);
    const back = new THREE.LineSegments(backGeo, netMat);
    scene.add(back);
    back.userData.rest = Float32Array.from(backGeo.attributes.position.array);

    // --- side + roof netting (static) --------------------------------------
    const side = [];
    for (const sx of [-1, 1]) {
      for (let j = 0; j <= 5; j++) { const y = (GOAL_H * j) / 5; side.push(new THREE.Vector3(sx * POST_X, y, GOAL_Z), new THREE.Vector3(sx * POST_X, y, NET_Z)); }
      for (let i = 0; i <= 5; i++) { const z = GOAL_Z - (GOAL_D * i) / 5; side.push(new THREE.Vector3(sx * POST_X, 0, z), new THREE.Vector3(sx * POST_X, GOAL_H, z)); }
    }
    for (let i = 0; i <= 6; i++) { const x = -POST_X + (GOAL_W * i) / 6; side.push(new THREE.Vector3(x, GOAL_H, GOAL_Z), new THREE.Vector3(x, GOAL_H, NET_Z)); }
    for (let i = 0; i <= 4; i++) { const z = GOAL_Z - (GOAL_D * i) / 4; side.push(new THREE.Vector3(-POST_X, GOAL_H, z), new THREE.Vector3(POST_X, GOAL_H, z)); }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(side), netMat));

    return back;
  }

  // Terraces: a texture bowl for the far stands, plus real bobbing bodies in
  // the rows behind the goal where the camera can actually see them.
  function buildStands() {
    const tex = makeCrowdTexture();
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 42, 11, 64, 1, true),
      new THREE.MeshStandardMaterial({ map: tex, side: THREE.BackSide, roughness: 1 }));
    bowl.position.set(0, 5.5, -14); scene.add(bowl);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(43, 43, 1.2, 64, 1, true), M(0x0e1620, { roughness: 1 }));
    roof.position.set(0, 11.4, -14); scene.add(roof);

    // tiered concrete steps behind the goal
    const TIERS = 8;
    for (let t = 0; t < TIERS; t++) {
      const step = box(46, 0.9, 1.3, M(0x1a2430, { roughness: 1 }));
      step.position.set(0, 0.45 + t * 0.85, GOAL_Z - 4.2 - t * 1.25); scene.add(step);
    }

    // instanced spectators (one box each) that bob in place
    const perRow = 40, rows = TIERS;
    const count = perRow * rows;
    const geo = new THREE.BoxGeometry(0.44, 0.86, 0.34);
    const mesh = new THREE.InstancedMesh(geo, M(0xffffff, { roughness: 1 }), count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const cols = [0xe2e8f0, 0xf87171, 0x60a5fa, 0xfbbf24, 0x34d399, 0xc084fc, 0xfb7185, 0x22d3ee];
    const seats = [];
    const c = new THREE.Color();
    for (let r = 0; r < rows; r++) for (let i = 0; i < perRow; i++) {
      const n = r * perRow + i;
      seats.push({
        x: -19.5 + i * (39 / (perRow - 1)) + (Math.random() - 0.5) * 0.3,
        y: 1.35 + r * 0.85,
        z: GOAL_Z - 4.2 - r * 1.25 + (Math.random() - 0.5) * 0.2,
        phase: Math.random() * Math.PI * 2,
        rate: 0.9 + Math.random() * 0.7,
      });
      mesh.setColorAt(n, c.setHex(cols[(r * 7 + i * 3) % cols.length]));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);

    // a couple of banners draped over the front rail
    for (const bx of [-11, 9]) {
      const b = box(7, 1.1, 0.06, M(bx < 0 ? 0x1d4ed8 : 0xb91c1c, { roughness: 1, emissive: 0x0b1220 }));
      b.position.set(bx, 1.0, GOAL_Z - 3.5); scene.add(b);
    }

    // camera flashes that pop during celebrations
    const flashes = [];
    const fGeo = new THREE.PlaneGeometry(0.28, 0.28);
    for (let i = 0; i < 46; i++) {
      const m = new THREE.Mesh(fGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
      m.position.set((Math.random() - 0.5) * 38, 1.6 + Math.random() * 6.4, GOAL_Z - 4 - Math.random() * 9);
      scene.add(m); flashes.push({ m, at: 0 });
    }

    return { mesh, seats, dummy: new THREE.Object3D(), flashes };
  }

  function makeCrowdTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#0a121c'); g.addColorStop(0.55, '#152233'); g.addColorStop(1, '#0d1826');
    x.fillStyle = g; x.fillRect(0, 0, 512, 128);
    const cols = ['#e2e8f0', '#f87171', '#60a5fa', '#fbbf24', '#34d399', '#c084fc', '#fb7185'];
    for (let j = 26; j < 122; j += 7) for (let i = 3; i < 512; i += 7) {
      x.fillStyle = cols[(i * j) % cols.length];
      x.globalAlpha = 0.3 + ((i + j) % 5) * 0.13;
      x.beginPath(); x.arc(i + (j % 14 ? 0 : 3.5), j, 2.1, 0, 7); x.fill();
    }
    x.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.repeat.set(9, 1);
    return t;
  }

  function buildFloodlights() {
    for (const a of [-2.5, -0.9, 0.9, 2.5]) {
      const px = Math.sin(a) * 38, pz = -14 + Math.cos(a) * 38;
      const pole = cyl(0.2, 0.3, 22, 10, M(0x2b323b, { roughness: .7 }));
      pole.position.set(px, 11, pz); scene.add(pole);
      const panel = box(4.4, 2, 0.35, M(0x0b0f14, { emissive: 0xe6eeff, emissiveIntensity: 1.5 }));
      panel.position.set(px * 0.93, 21, pz * 0.93 - 1); panel.lookAt(0, 2, GOAL_Z); scene.add(panel);
      const fl = new THREE.PointLight(0xe6eeff, 260, 90, 2);
      fl.position.set(px * 0.8, 19, pz * 0.8); scene.add(fl);
    }
  }

  // =========================================================================
  // Characters
  // =========================================================================
  function makeFigure(shirtHex, opts = {}) {
    const g = new THREE.Group();
    const shirt = M(shirtHex, { roughness: .75 });
    const shorts = M(0x11161d, { roughness: .85 });
    const skin = M(0xd9a06b, { roughness: .7 });
    const boots = M(0x0b0f14, { roughness: .6 });

    const torso = box(0.56, 0.66, 0.32, shirt); torso.position.y = 1.16; torso.castShadow = true;
    const hips = box(0.5, 0.28, 0.3, shorts); hips.position.y = 0.76;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 18), skin); head.position.y = 1.62; head.castShadow = true;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.216, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), M(0x2a1a12, { roughness: 1 }));
    hair.position.y = 1.63;

    const legL = limb(shorts, skin, boots, 0.62), legR = limb(shorts, skin, boots, 0.62);
    legL.position.set(-0.15, 0.68, 0); legR.position.set(0.15, 0.68, 0);
    const armL = limb(shirt, skin, opts.gloves ? M(opts.gloveHex || 0xfbbf24, { roughness: .6 }) : skin, 0.5);
    const armR = limb(shirt, skin, opts.gloves ? M(opts.gloveHex || 0xfbbf24, { roughness: .6 }) : skin, 0.5);
    armL.position.set(-0.34, 1.4, 0); armR.position.set(0.34, 1.4, 0);

    g.add(torso, hips, head, hair, legL, legR, armL, armR);
    g.userData = { armL, armR, legL, legR, torso, head, shirt };
    return g;
  }
  // a two-segment limb on a pivot: upper (kit colour) + lower (skin) + end cap
  function limb(upperMat, lowerMat, endMat, len) {
    const pivot = new THREE.Group();
    const up = box(0.15, len * 0.55, 0.15, upperMat); up.position.y = -len * 0.275; up.castShadow = true;
    const lo = box(0.13, len * 0.45, 0.13, lowerMat); lo.position.y = -len * 0.775;
    const end = box(0.17, 0.12, 0.24, endMat); end.position.set(0, -len - 0.05, 0.03);
    pivot.add(up, lo, end);
    return pivot;
  }

  const taker = makeFigure(0x4ade80);
  taker.position.set(-0.55, 0, SPOT_Z + 2.4); scene.add(taker);
  const keeper = makeFigure(0x38bdf8, { gloves: true, gloveHex: 0xfde047 });
  keeper.position.set(0, 0, GOAL_Z + 0.35); keeper.rotation.y = Math.PI; scene.add(keeper);
  const keeperHome = new THREE.Vector3(0, 0, GOAL_Z + 0.35);

  // the ball
  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_R, 24, 20),
    new THREE.MeshStandardMaterial({ map: makeBallTexture(), roughness: .45 }));
  ballMesh.castShadow = true; scene.add(ballMesh);
  function makeBallTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#f8fafc'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#111827';
    const patches = [[26, 30], [78, 22], [56, 62], [104, 70], [16, 88], [70, 104], [118, 40], [38, 4]];
    for (const [px, py] of patches) {
      x.beginPath();
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 - 0.4, r = 12 + (k % 2) * 3;
        const vx = px + Math.cos(a) * r, vy = py + Math.sin(a) * r;
        k ? x.lineTo(vx, vy) : x.moveTo(vx, vy);
      }
      x.closePath(); x.fill();
    }
    return new THREE.CanvasTexture(c);
  }
  function resetBall() {
    ballMesh.position.set(0, BALL_R, SPOT_Z);
    ballMesh.rotation.set(0, 0, 0);
    ballMesh.visible = true;
    free = null;
  }

  // =========================================================================
  // Match flow
  // =========================================================================
  const isCPU = id => /^cpu-/.test(id);

  function askFormat() {
    state = 'format';
    match = null;
    elClock.style.display = 'none';
    renderHUD();
    center.innerHTML = `
      <div class="pk-pick">
        <div class="t">⚽ Penalty Shootout</div>
        <div class="s">How many kicks each?</div>
        <div class="pk-fmt">
          <button data-k="3">3 KICKS<span>QUICK FIRE</span></button>
          <button data-k="5" class="on">5 KICKS<span>CLASSIC</span></button>
        </div>
        <div class="s">Level after that? Sudden death until someone wins.</div>
      </div>`;
    center.querySelectorAll('[data-k]').forEach(b => {
      b.addEventListener('click', () => startMatch(Number(b.dataset.k)));
    });
    api.toPlayers({ phase: 'format', kicks: FORMAT });
  }

  function startMatch(kicks) {
    FORMAT = kicks === 3 ? 3 : 5;
    const list = api.players;
    const p1 = list[0] || { id: 'cpu-a', name: 'CPU', color: '#4ade80' };
    const p2 = list[1] || { id: 'cpu-b', name: 'CPU', color: '#38bdf8' };
    match = {
      players: [p1, p2],
      score: [0, 0],
      marks: [[], []],   // 'goal' | 'miss' per kick taken
      taken: [0, 0],     // kicks taken by each player
      index: 0,          // 0 = players[0] takes, 1 = players[1] takes
      round: 0,
      sudden: false,
      winner: null,
    };
    audio.unlock(); audio.whistle();
    nextKick(true);
  }

  // Who takes / keeps this kick, and how many each has left in regulation.
  function rolesNow() {
    const i = match.index;
    const t = match.players[i], k = match.players[1 - i];
    return {
      takerIdx: i, keeperIdx: 1 - i,
      taker: t, keeper: k,
      takerCPU: isCPU(t.id), keeperCPU: isCPU(k.id),
    };
  }
  const left = idx => Math.max(0, FORMAT - match.taken[idx]);

  function nextKick(withIntro) {
    if (state === 'over') return;
    kick = null;
    resetBall();
    resetKeeper();
    resetTaker();
    netRelax(true);
    const r = rolesNow();
    tintKit(taker, r.taker.color);
    tintKit(keeper, r.keeper.color);
    renderHUD();

    if (withIntro) {
      state = 'intro';
      const suffix = match.sudden ? 'SUDDEN DEATH' : `KICK ${Math.min(FORMAT, match.taken[r.takerIdx] + 1)} OF ${FORMAT}`;
      center.innerHTML = `
        <div class="pk-intro">
          <div class="k">${suffix}</div>
          <div class="b" style="color:${r.taker.color}">${esc(r.taker.name)} to shoot</div>
          <div class="s">${esc(r.keeper.name)} in goal 🧤</div>
          <div class="vs">aim from your phone · the keeper picks a dive blind</div>
        </div>`;
      broadcast('intro');
      clearTimeout(nextKick._t);
      nextKick._t = setTimeout(armKick, 2200);
    } else {
      armKick();
    }
  }

  function armKick() {
    if (state === 'over') return;
    center.innerHTML = '';
    const r = rolesNow();
    state = 'ready';
    kick = {
      startT: performance.now(),
      deadline: performance.now() + AIM_MS,
      shot: null,          // { ax, ay, power }
      dive: null,          // zone id
      diveLocked: false,
      strikeAt: 0,
      flight: 0,
      tx: 0, ty: 0, curl: 0, lift: 0,
      outcome: null,
      resolved: false,
      cpuShootAt: r.takerCPU ? performance.now() + 900 + Math.random() * 1100 : 0,
      cpuDiveAt: r.keeperCPU ? performance.now() + 500 + Math.random() * 1600 : 0,
    };
    elClock.style.display = '';
    elClockTxt.textContent = r.takerCPU ? 'CPU IS STEPPING UP' : 'SHOT CLOCK';
    broadcast('ready', { aimMs: AIM_MS });
    audio.roar(0.12);
  }

  // ---- input from the phones ----------------------------------------------
  api.onInput((data) => {
    if (!data) return;
    if (state === 'format' && data.type === 'format') { startMatch(Number(data.kicks)); return; }
    if (state === 'over' && (data.type === 'next' || data.type === 'shoot')) { askFormat(); return; }
    if (!match || !kick) return;
    const r = rolesNow();
    if (data.type === 'dive' && data.playerId === r.keeper.id) {
      // A keeper may still commit during the run-up — but never after contact.
      if (state !== 'ready' && state !== 'runup') return;
      if (kick.diveLocked || (kick.strikeAt && performance.now() >= kick.strikeAt)) return;
      if (!ZONE_BY_ID[data.zone]) return;
      kick.dive = data.zone; kick.diveLocked = true;
      broadcast('dived');
    } else if (data.type === 'shoot' && data.playerId === r.taker.id) {
      if (state !== 'ready' || kick.shot) return;
      strike(clamp(+data.ax || 0, -1, 1), clamp(+data.ay || 0, 0, 1), clamp(+data.power || 0.5, 0.05, 1));
    }
  });
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---- the strike ---------------------------------------------------------
  function strike(ax, ay, power) {
    const r = rolesNow();
    kick.shot = { ax, ay, power };
    // Power buys pace but costs placement — hammering it can drag the ball wide.
    const sigma = 0.62 * Math.max(0, power - 0.6);
    const jitter = () => (Math.random() + Math.random() + Math.random() - 1.5) * sigma;
    kick.tx = ax * AIM_X + jitter();
    kick.ty = Math.max(BALL_R, ay * AIM_Y + jitter());
    kick.flight = FLIGHT.slow + (FLIGHT.fast - FLIGHT.slow) * power;
    kick.curl = (Math.random() - 0.5) * 1.5 - Math.sign(ax) * 0.35;
    kick.lift = 0.35 + kick.ty * 0.16;
    kick.strikeAt = performance.now() + RUNUP_MS;
    state = 'runup';
    takerRunT = performance.now();
    elClock.style.display = 'none';
    // The keeper is still allowed to commit during the run-up; after contact
    // the CPU (or an undecided human) is locked into whatever it has.
    if (r.keeperCPU && !kick.diveLocked) kick.cpuDiveAt = Math.min(kick.cpuDiveAt || Infinity, kick.strikeAt - 120);
    broadcast('runup');
  }

  function cpuAim() {
    // CPU takers favour the corners but are not perfect.
    const corner = Math.random() < 0.72;
    const ax = corner ? (Math.random() < 0.5 ? -1 : 1) * (0.44 + Math.random() * 0.26)
                      : (Math.random() - 0.5) * 0.5;
    const ay = corner && Math.random() < 0.45 ? 0.42 + Math.random() * 0.24 : 0.08 + Math.random() * 0.2;
    return { ax, ay, power: 0.52 + Math.random() * 0.44 };
  }
  function cpuZone() {
    let r = Math.random();
    for (const [id, w] of Object.entries(CPU_ZONE_W)) { r -= w; if (r <= 0) return id; }
    return 'bc';
  }

  // ---- did it go in? ------------------------------------------------------
  function resolve() {
    if (kick.resolved) return;
    kick.resolved = true;
    const r = rolesNow();
    const bx = kick.tx, by = kick.ty;
    const frameX = POST_X - BALL_R, frameY = GOAL_H - BALL_R;

    let outcome;
    if (Math.abs(bx) > frameX + 0.14 || by > frameY + 0.14) outcome = 'miss';
    else if (Math.abs(bx) > frameX - 0.05 || by > frameY - 0.05) outcome = 'post';
    else {
      // On target — can the keeper get there? Reach shrinks as the ball flies
      // faster, and it is easier to stretch sideways than to re-adjust height.
      const z = kick.dive ? ZONE_BY_ID[kick.dive] : ZONE_BY_ID.bc;
      const reach = 1.15 * (1.15 - 0.45 * kick.shot.power);
      const d = Math.hypot(bx - z.x, (by - z.y) * 1.25);
      outcome = d <= reach ? 'save' : 'goal';
    }
    kick.outcome = outcome;

    const scored = outcome === 'goal';
    if (scored) match.score[r.takerIdx]++;
    match.marks[r.takerIdx].push(scored ? 'goal' : 'miss');
    match.taken[r.takerIdx]++;

    state = 'result';
    startBallAftermath(outcome);
    showCall(outcome, r);
    renderHUD();
    reactCrowd(outcome);
    broadcast('result', {
      outcome, scored,
      dive: kick.dive || null,
      ballX: +bx.toFixed(2), ballY: +by.toFixed(2),
    });

    clearTimeout(resolve._t);
    resolve._t = setTimeout(afterKick, outcome === 'goal' ? 2600 : 2300);
  }

  function showCall(outcome, r) {
    const map = {
      goal: `<div class="pk-call goal">GOAL! ⚽<small>${esc(r.taker.name)} buries it</small></div>`,
      save: `<div class="pk-call save">SAVED! 🧤<small>${esc(r.keeper.name)} guessed right</small></div>`,
      miss: `<div class="pk-call miss">MISSED! 😖<small>${esc(r.taker.name)} sends it wide</small></div>`,
      post: `<div class="pk-call post">OFF THE WOODWORK! 🥅<small>so close</small></div>`,
    };
    center.innerHTML = map[outcome] || '';
  }

  function reactCrowd(outcome) {
    if (outcome === 'goal') { audio.roar(1); crowdEnergy = 1; flash(0x22c55e); popFlashes(); }
    else if (outcome === 'save') { audio.roar(0.75); crowdEnergy = 0.8; flash(0x38bdf8); popFlashes(0.5); }
    else if (outcome === 'post') { audio.clang(); audio.roar(0.6); crowdEnergy = 0.7; flash(0xfbbf24); }
    else { audio.roar(0.35); crowdEnergy = 0.5; }
  }

  // ---- shootout bookkeeping ----------------------------------------------
  function afterKick() {
    if (state === 'over') return;
    center.innerHTML = '';
    const [a, b] = match.score;

    if (match.sudden) {
      // Sudden death is decided only once both have taken the round's kick.
      if (match.taken[0] === match.taken[1]) {
        if (a !== b) return finish(a > b ? 0 : 1, 'sudden death');
        match.round++;
      }
      match.index = 1 - match.index;
      return nextKick(match.taken[0] === match.taken[1]);
    }

    // Regulation: a player can clinch it once the other cannot catch up.
    const remA = left(0), remB = left(1);
    if (a > b + remB) return finish(0, 'clinched');
    if (b > a + remA) return finish(1, 'clinched');
    if (remA === 0 && remB === 0) {
      if (a !== b) return finish(a > b ? 0 : 1, 'shootout');
      match.sudden = true; match.round = 0;
      match.index = 1 - match.index;
      suddenDeathIntro();
      return;
    }
    match.index = 1 - match.index;
    nextKick(true);
  }

  function suddenDeathIntro() {
    state = 'intro';
    renderHUD();
    center.innerHTML = `
      <div class="pk-intro">
        <div class="k">LEVEL AFTER ${FORMAT} EACH</div>
        <div class="b" style="color:#fbbf24">SUDDEN DEATH</div>
        <div class="s">One kick each — first player ahead wins it</div>
      </div>`;
    audio.whistle(); audio.roar(0.5);
    broadcast('sudden');
    clearTimeout(nextKick._t);
    nextKick._t = setTimeout(() => nextKick(true), 2600);
  }

  function finish(winnerIdx, how) {
    state = 'over';
    match.winner = match.players[winnerIdx];
    elClock.style.display = 'none';
    ballMesh.visible = true;
    const [a, b] = match.score;
    const w = match.players[winnerIdx], l = match.players[1 - winnerIdx];
    const ws = winnerIdx === 0 ? a : b, ls = winnerIdx === 0 ? b : a;
    center.innerHTML = `
      <div class="pk-win">
        <div class="cup">🏆</div>
        <div class="who" style="color:${w.color}">${esc(w.name)} wins!</div>
        <div class="line">${esc(w.name)} ${ws} – ${ls} ${esc(l.name)} · ${how}</div>
        <div class="hint">Enter / click to play again · Esc to exit</div>
      </div>`;
    renderHUD();
    audio.roar(1); crowdEnergy = 1; popFlashes(); flash(0xfde047);
    broadcast('over', { winnerId: w.id, winnerName: w.name, scoreA: a, scoreB: b });
  }

  function advance() { if (state === 'over') askFormat(); }

  // =========================================================================
  // Ball motion
  // =========================================================================
  let free = null;  // free-flying ball after the moment of truth

  function ballDuringFlight(p) {
    const e = p * p * (3 - 2 * p) * 0.25 + p * 0.75;  // slight ease so it reads fast early
    ballMesh.position.z = SPOT_Z + (GOAL_Z - SPOT_Z) * e;
    ballMesh.position.x = kick.tx * e + kick.curl * Math.sin(Math.PI * e);
    ballMesh.position.y = BALL_R + (kick.ty - BALL_R) * e + kick.lift * Math.sin(Math.PI * e);
  }

  function startBallAftermath(outcome) {
    const speed = (GOAL_Z - SPOT_Z) / (kick.flight / 1000); // negative (towards -z)
    const pos = ballMesh.position.clone();
    if (outcome === 'goal') {
      free = { v: new THREE.Vector3(0, 0, speed * 0.45), g: 6, stopZ: NET_Z + BALL_R, mode: 'net' };
    } else if (outcome === 'save') {
      const away = Math.sign(kick.tx || (Math.random() - 0.5)) || 1;
      free = { v: new THREE.Vector3(away * (3 + Math.random() * 3), 2 + Math.random() * 2, 7 + Math.random() * 4), g: 9.8, mode: 'loose' };
    } else if (outcome === 'post') {
      const away = Math.sign(kick.tx) || 1;
      free = { v: new THREE.Vector3(-away * (4 + Math.random() * 3), 1.5, 6 + Math.random() * 4), g: 9.8, mode: 'loose' };
    } else {
      free = { v: new THREE.Vector3(Math.sign(kick.tx) * 2, 1.2, speed * 0.5), g: 4, mode: 'wide' };
    }
    free.t0 = performance.now();
    free.p0 = pos;
  }

  function updateFreeBall(now) {
    if (!free) return;
    const t = (now - free.t0) / 1000;
    const x = free.p0.x + free.v.x * t;
    const y = free.p0.y + free.v.y * t - 0.5 * free.g * t * t;
    const z = free.p0.z + free.v.z * t;
    if (free.mode === 'net') {
      const zz = Math.max(free.stopZ, z);
      ballMesh.position.set(x, Math.max(BALL_R, y), zz);
      netBulge(x, Math.max(BALL_R, y), Math.max(0, 1 - (now - free.t0) / 900));
    } else {
      ballMesh.position.set(x, Math.max(BALL_R, y), z);
      if (y < BALL_R && !free.dead) { // bounce off the turf until it settles
        const vy = Math.abs(free.v.y - free.g * t) * 0.45;
        if (vy < 0.7) { free.dead = true; free.v.set(0, 0, 0); free.g = 0; }
        free.p0 = new THREE.Vector3(x, BALL_R, z);
        if (!free.dead) free.v.set(free.v.x * 0.7, vy, free.v.z * 0.7);
        free.t0 = now;
      }
    }
    // roll/spin
    ballMesh.rotation.x -= 0.22; ballMesh.rotation.y += 0.06;
  }

  // ---- net bulge ----------------------------------------------------------
  function netBulge(hx, hy, amt) {
    const attr = netBack.geometry.attributes.position;
    const rest = netBack.userData.rest;
    const arr = attr.array;
    const depth = 0.85 * amt;
    for (let i = 0; i < arr.length; i += 3) {
      const dx = rest[i] - hx, dy = rest[i + 1] - hy;
      const f = Math.exp(-(dx * dx + dy * dy) / 1.6);
      arr[i + 2] = rest[i + 2] - depth * f;
    }
    attr.needsUpdate = true;
  }
  function netRelax(hard) {
    const attr = netBack.geometry.attributes.position;
    const rest = netBack.userData.rest;
    const arr = attr.array;
    let moved = false;
    for (let i = 2; i < arr.length; i += 3) {
      if (hard) arr[i] = rest[i];
      else if (Math.abs(arr[i] - rest[i]) > 0.001) { arr[i] += (rest[i] - arr[i]) * 0.08; moved = true; }
    }
    if (hard || moved) attr.needsUpdate = true;
  }

  // =========================================================================
  // Character animation
  // =========================================================================
  let takerRunT = -1e9, keeperDiveT = -1e9, keeperDiveZone = null;

  function resetTaker() {
    taker.position.set(-0.55, 0, SPOT_Z + 2.4);
    taker.rotation.set(0, 0, 0);
    const u = taker.userData;
    u.armL.rotation.set(0, 0, 0); u.armR.rotation.set(0, 0, 0);
    u.legL.rotation.set(0, 0, 0); u.legR.rotation.set(0, 0, 0);
    takerRunT = -1e9;
  }
  function resetKeeper() {
    keeper.position.copy(keeperHome);
    keeper.rotation.set(0, Math.PI, 0);
    const u = keeper.userData;
    u.armL.rotation.set(0, 0, -0.5); u.armR.rotation.set(0, 0, 0.5);
    u.legL.rotation.set(0, 0, 0); u.legR.rotation.set(0, 0, 0);
    keeperDiveT = -1e9; keeperDiveZone = null;
  }
  function tintKit(fig, hex) { fig.userData.shirt.color.set(hex); }

  function animateTaker(now) {
    const u = taker.userData;
    const t = (now - takerRunT) / (RUNUP_MS + 260);
    if (t < 0 || t > 1.6) {
      // idle: shifting weight beside the ball
      taker.position.x = -0.55 + Math.sin(now / 900) * 0.03;
      return;
    }
    const runP = Math.min(1, t * (RUNUP_MS + 260) / RUNUP_MS);
    // run in from the mark to just beside the ball
    taker.position.z = (SPOT_Z + 2.4) + (SPOT_Z + 0.28 - (SPOT_Z + 2.4)) * ease(runP);
    taker.position.x = -0.55 + 0.16 * ease(runP);
    const stride = Math.sin(runP * 14) * 0.9;
    u.legL.rotation.x = stride; u.legR.rotation.x = -stride;
    u.armL.rotation.x = -stride * 0.6; u.armR.rotation.x = stride * 0.6;
    if (runP >= 1) {
      // the swing itself
      const s = Math.min(1, (t * (RUNUP_MS + 260) - RUNUP_MS) / 200);
      u.legR.rotation.x = -1.9 * Math.sin(Math.PI * s) - 0.2;
      u.legL.rotation.x = 0.25;
      u.armL.rotation.x = -0.9 * Math.sin(Math.PI * s);
      u.armR.rotation.z = 0.5 * Math.sin(Math.PI * s);
      taker.rotation.z = -0.12 * Math.sin(Math.PI * s);
    }
  }
  const ease = p => 1 - Math.pow(1 - p, 2);

  function animateKeeper(now) {
    const u = keeper.userData;
    if (keeperDiveT < 0) {
      // on the line, bouncing and waving the gloves
      const b = Math.sin(now / 260);
      keeper.position.y = Math.abs(b) * 0.09;
      keeper.position.x = keeperHome.x + Math.sin(now / 620) * 0.16;
      u.armL.rotation.z = -0.5 - b * 0.35; u.armR.rotation.z = 0.5 + b * 0.35;
      u.armL.rotation.x = -0.2; u.armR.rotation.x = -0.2;
      return;
    }
    const z = ZONE_BY_ID[keeperDiveZone] || ZONE_BY_ID.bc;
    const p = Math.min(1, (now - keeperDiveT) / 400);
    const e = ease(p);
    const side = Math.sign(z.x);
    keeper.position.x = keeperHome.x + z.x * 0.82 * e;
    // low dives leave the ground less than a top-corner leap
    const high = z.y > 1.2;
    keeper.position.y = (high ? 0.85 : 0.35) * Math.sin(Math.PI * Math.min(1, p * 1.15)) * (side ? 1 : 0.75);
    keeper.rotation.z = side * (high ? 1.15 : 1.45) * e;
    keeper.rotation.x = side ? 0 : (high ? -0.4 : 0.5) * e;
    // arms stretch towards the ball
    u.armL.rotation.z = -0.5 - 1.0 * e; u.armR.rotation.z = 0.5 + 1.0 * e;
    u.armL.rotation.x = -0.3 - (high ? 1.1 : 0.2) * e;
    u.armR.rotation.x = -0.3 - (high ? 1.1 : 0.2) * e;
    u.legL.rotation.x = -0.5 * e; u.legR.rotation.x = 0.5 * e;
  }

  // =========================================================================
  // HUD
  // =========================================================================
  function renderHUD() {
    if (!match) {
      elTaker.textContent = '—'; elKeeper.textContent = '—';
      elNums.textContent = '0 – 0'; elMeta.textContent = 'choose a format';
      elMarksA.innerHTML = ''; elMarksB.innerHTML = '';
      return;
    }
    const r = rolesNow();
    elTaker.textContent = r.taker.name; elTaker.style.color = r.taker.color;
    elKeeper.textContent = r.keeper.name; elKeeper.style.color = r.keeper.color;
    elNums.innerHTML = `<span style="color:${match.players[0].color}">${match.score[0]}</span> – <span style="color:${match.players[1].color}">${match.score[1]}</span>`;
    elMeta.textContent = match.sudden
      ? `sudden death · round ${match.round + 1}`
      : `best of ${FORMAT} · ${Math.max(left(0), left(1))} kick${Math.max(left(0), left(1)) === 1 ? '' : 's'} left`;
    elMarksA.innerHTML = marksRow(0);
    elMarksB.innerHTML = marksRow(1);
  }

  function marksRow(idx) {
    const marks = match.marks[idx];
    const total = match.sudden ? marks.length + (match.index === idx && state !== 'over' ? 1 : 0) : Math.max(FORMAT, marks.length);
    let html = '';
    for (let i = 0; i < total; i++) {
      const m = marks[i];
      const now = !m && i === marks.length && match.index === idx && state !== 'over';
      html += `<span class="pk-dot ${m || ''} ${now ? 'now' : ''}"></span>`;
    }
    return html;
  }

  function updateClock(now) {
    if (state !== 'ready' || !kick) return;
    const p = Math.max(0, (kick.deadline - now) / AIM_MS);
    elClockBar.style.transform = `scaleX(${p})`;
    if (p <= 0 && !kick.shot) {
      // out of time — the taker rushes it with whatever they had
      const a = cpuAim();
      strike(a.ax * 0.6, 0.22, 0.45);
    }
  }

  function flash(hex) { flashHex = hex; flashUntil = performance.now() + 320; }
  function popFlashes(rate = 1) {
    const now = performance.now();
    for (const f of crowd.flashes) if (Math.random() < 0.75 * rate) f.at = now + Math.random() * 1400;
  }

  // ---- messaging to the phones -------------------------------------------
  function broadcast(phase, extra) {
    if (!match) return;
    const r = rolesNow();
    api.toPlayers(Object.assign({
      phase,
      takerId: r.taker.id, keeperId: r.keeper.id,
      takerName: r.taker.name, keeperName: r.keeper.name,
      scoreA: match.score[0], scoreB: match.score[1],
      nameA: match.players[0].name, nameB: match.players[1].name,
      kicks: FORMAT, sudden: match.sudden,
      takenA: match.taken[0], takenB: match.taken[1],
      diveLocked: !!(kick && kick.diveLocked),
    }, extra || {}));
  }

  // =========================================================================
  // Loop
  // =========================================================================
  function tick(now) {
    raf = requestAnimationFrame(tick);

    // --- CPU actors --------------------------------------------------------
    if (kick && state === 'ready') {
      const r = rolesNow();
      if (r.keeperCPU && !kick.diveLocked && kick.cpuDiveAt && now >= kick.cpuDiveAt) {
        kick.dive = cpuZone(); kick.diveLocked = true; broadcast('dived');
      }
      if (r.takerCPU && !kick.shot && kick.cpuShootAt && now >= kick.cpuShootAt) {
        const a = cpuAim(); strike(a.ax, a.ay, a.power);
      }
      updateClock(now);
    }

    // --- kick timeline -----------------------------------------------------
    if (kick && state === 'runup') {
      const r = rolesNow();
      if (r.keeperCPU && !kick.diveLocked && now >= kick.strikeAt - 120) { kick.dive = cpuZone(); kick.diveLocked = true; }
      if (now >= kick.strikeAt) {
        state = 'flight';
        audio.kick();
        keeperDiveZone = kick.dive || 'bc';
        keeperDiveT = now + KEEPER_REACT;
      }
    }
    if (kick && state === 'flight') {
      const p = (now - kick.strikeAt) / kick.flight;
      if (p >= 1) resolve();
      else { ballDuringFlight(Math.max(0, p)); ballMesh.rotation.x -= 0.35; ballMesh.rotation.z += 0.1; }
    }
    if (state === 'result' || state === 'over') updateFreeBall(now);
    if (state !== 'result' || !free || free.mode !== 'net') netRelax(false);

    // --- characters --------------------------------------------------------
    animateTaker(now);
    if (keeperDiveT >= 0 && now >= keeperDiveT) animateKeeper(now);
    else if (keeperDiveT < 0) animateKeeper(now);

    // --- crowd -------------------------------------------------------------
    crowdEnergy += (0.18 - crowdEnergy) * 0.012;
    const { mesh, seats, dummy } = crowd;
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i];
      const bob = Math.sin(now / 300 * s.rate + s.phase);
      dummy.position.set(s.x, s.y + Math.max(0, bob) * (0.06 + crowdEnergy * 0.5), s.z);
      dummy.rotation.z = bob * crowdEnergy * 0.14;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    for (const f of crowd.flashes) {
      const dt = now - f.at;
      f.m.material.opacity = f.at && dt > 0 && dt < 130 ? 1 - dt / 130 : 0;
    }

    // --- lighting punch on big moments -------------------------------------
    if (now < flashUntil) {
      const k = (flashUntil - now) / 320;
      ambient.intensity = 0.6 + k * 1.3;
      ambient.color.lerp(new THREE.Color(flashHex), 0.25);
    } else {
      ambient.intensity += (0.6 - ambient.intensity) * 0.1;
      ambient.color.lerp(new THREE.Color(0x93aec9), 0.08);
    }

    // --- camera ------------------------------------------------------------
    if (state === 'flight') { camPosWant.set(0, 2.5, 3.4); camLookWant.set(kick.tx * 0.35, 1.35, GOAL_Z); }
    else if (state === 'result' && kick && kick.outcome === 'goal') { camPosWant.set(2.6, 2.6, -1.6); camLookWant.set(0, 1.3, GOAL_Z - 1); }
    else if (state === 'result') { camPosWant.set(-1.8, 2.4, 1.4); camLookWant.set(0, 1.2, GOAL_Z); }
    else if (state === 'over') { camPosWant.set(Math.sin(now / 3000) * 4, 3.2, 2.4); camLookWant.set(0, 1.4, GOAL_Z); }
    else { camPosWant.set(Math.sin(now / 4200) * 0.7, 2.9, 5.4); camLookWant.set(0, 1.25, GOAL_Z); }
    camPos.lerp(camPosWant, 0.045); camLook.lerp(camLookWant, 0.06);
    camera.position.copy(camPos); camera.lookAt(camLook);

    renderer.render(scene, camera);
  }

  // =========================================================================
  // Lifecycle
  // =========================================================================
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function onKey(e) {
    if (state === 'format' && (e.key === '3' || e.key === '5')) { startMatch(Number(e.key)); return; }
    if ((e.key === 'Enter' || e.key === ' ') && state === 'over') advance();
  }
  function onClick(e) { if (state === 'over' && !e.target.closest('button')) advance(); }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);

  return {
    start() { resize(); resetBall(); askFormat(); raf = requestAnimationFrame(tick); },
    onPlayers() { /* sides are locked in when the shootout starts */ },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(nextKick._t); clearTimeout(resolve._t);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      root.removeEventListener('click', onClick);
      audio.close();
      renderer.dispose();
    },
  };
}
