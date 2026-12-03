// EVENT HORIZON - STORY CUTSCENES
// Short 3D scenes that play before each campaign chapter (intro) and after it is won (outro).
// Each scene is data: a camera path, the robots and the king with their keyframes, subtitles,
// and an end card for outros. Scenes draw in their own Three.js scene, so the game is paused while they play.
import * as THREE from 'three';

const SKIP_KEYS = ['Space', 'Enter', 'Escape'];
const SKIP_GRACE = 0.8; // seconds before a key can skip, so the key that started the scene does not skip it
const SPEAKER_COLORS = { narrator: '#9fb4c8', king: '#ffc640', robot: '#66e0ff' };

// Lighting and colour for each place the scenes happen
const SETS = {
  hall: { floor: 0x2b2633, wall: 0x3a3050, sky: 0x08070f, carpet: 0x8a1a2a, light: 0xffe2b0 },
  reactor: { floor: 0x1b2232, wall: 0x243047, sky: 0x05080f, carpet: 0x0e5a66, light: 0x66e0ff },
  abyss: { floor: 0x1c1626, wall: 0x2a1e3a, sky: 0x06040c, carpet: 0x4a1a6a, light: 0xc39bff },
  neon: { floor: 0x14101f, wall: 0x221a33, sky: 0x060410, carpet: 0x7a0f5e, light: 0xff4fd8 },
  frozen: { floor: 0xdfeaf2, wall: 0xaecde0, sky: 0x9fc4dc, carpet: 0x3b6e8c, light: 0xcfeeff },
  final: { floor: 0x14101a, wall: 0x1e1828, sky: 0x020206, carpet: 0x3a2a0e, light: 0xffb040 },
};

const smooth = (f) => f * f * (3 - 2 * f);
const lerp = (a, b, f) => a + (b - a) * f;

// Camera: linear blend between keys with an ease, looking at a point
function sampleCam(keys, t) {
  if (t <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (t >= last.t) return last;
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const a = keys[i], b = keys[i + 1];
  const f = smooth((t - a.t) / (b.t - a.t));
  return {
    pos: a.pos.map((v, j) => lerp(v, b.pos[j], f)),
    look: a.look.map((v, j) => lerp(v, b.look[j], f)),
  };
}

// Actor: position, facing, crouch are blended; cheer switches on at its key
function sampleActor(keys, t) {
  let a = keys[0], b = keys[0], f = 0;
  const last = keys[keys.length - 1];
  if (t >= last.t) {
    a = b = last;
  } else if (t > keys[0].t) {
    let i = 0;
    while (keys[i + 1].t < t) i++;
    a = keys[i];
    b = keys[i + 1];
    f = smooth((t - a.t) / (b.t - a.t));
  }
  const dist = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]);
  return {
    pos: a.pos.map((v, j) => lerp(v, b.pos[j], f)),
    yaw: lerp(a.yaw || 0, b.yaw || 0, f),
    crouch: lerp(a.crouch || 0, b.crouch || 0, f),
    cheer: !!a.cheer,
    moving: a !== b && dist > 0.01,
  };
}

// A sentinel robot: box body, visor, arms and legs (legs and arms swing when it walks)
function makeRobot(color, glow) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6, metalness: 0.5 });
  const visor = new THREE.MeshBasicMaterial({ color: glow });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.45), metal);
  body.position.y = 1.4;
  g.add(body);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.45), metal);
  head.position.y = 2.1;
  g.add(head);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.05), visor);
  eye.position.set(0, 2.12, 0.24);
  g.add(eye);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.2, 1.0, 0);
    const lm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.0, 0.2), dark);
    lm.position.y = -0.5;
    leg.add(lm);
    g.add(leg);
    legs.push(leg);
    const arm = new THREE.Group();
    arm.position.set(s * 0.5, 1.7, 0);
    const am = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.18), metal);
    am.position.y = -0.4;
    arm.add(am);
    g.add(arm);
    arms.push(arm);
  }
  g.userData.legs = legs;
  g.userData.arms = arms;
  return g;
}

// The king: a crimson robe, a silver chest and head, and a gold crown
function makeKing() {
  const g = new THREE.Group();
  const robe = new THREE.MeshStandardMaterial({ color: 0x7a1020, roughness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc640, roughness: 0.3, metalness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc4ccd6, roughness: 0.35, metalness: 0.7 });
  const robeMesh = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.2, 18), robe);
  robeMesh.position.y = 1.1;
  g.add(robeMesh);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.4), steel);
  chest.position.y = 1.9;
  g.add(chest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 12), steel);
  head.position.y = 2.6;
  g.add(head);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: 0x66e0ff }));
  visor.position.set(0, 2.62, 0.3);
  g.add(visor);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 18), gold);
  band.position.y = 2.86;
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 6), gold);
    spike.position.set(Math.cos(a) * 0.34, 3.1, Math.sin(a) * 0.34);
    g.add(spike);
  }
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 8), gold);
  staff.position.set(0.55, 1.2, 0.1);
  g.add(staff);
  return g;
}

// A robot that walks from z = from to z = to, stands, then kneels
function walker(x, color, glow, arrive, kneel, opts = {}) {
  const from = opts.from ?? 30, to = opts.to ?? -7;
  const keys = [
    { t: 0, pos: [x, 0, from], yaw: Math.PI },
    { t: arrive, pos: [x, 0, to], yaw: Math.PI },
    { t: kneel, pos: [x, 0, to], yaw: Math.PI },
    { t: kneel + 1.5, pos: [x, 0, to], yaw: Math.PI, crouch: 1 },
  ];
  return { kind: 'robot', color, glow, keys };
}

// The king stands on the carpet, facing the entrance
const KING = () => ({
  kind: 'king',
  keys: [{ t: 0, pos: [0, 0, -20], yaw: 0 }],
});

// ---- Intros: a slow push-in on the king while the narrator sets up the chapter ----
const intro = (set, narrator, king) => ({
  duration: 12,
  set,
  camera: [
    { t: 0, pos: [0, 2.4, 30], look: [0, 2, -20] },
    { t: 12, pos: [0, 2.2, 12], look: [0, 2.4, -20] },
  ],
  actors: [KING()],
  subs: [
    { from: 0.8, to: 6, who: 'narrator', text: narrator },
    { from: 6.5, to: 11.5, who: 'king', speaker: 'King Halvar', text: king },
  ],
});

export const INTROS = {
  1: intro('hall',
    'The Event Horizon is spilling into the Ring. Aegis-7, the first station, went dark.',
    'Sentinel, its power cells must be restored. Go.'),
  2: intro('reactor',
    'Void infiltrators are breaching the reactor. The thermal core cannot fall.',
    'Hold the core, sentinel. While it lives, the Ring lives.'),
  3: intro('abyss',
    'Beyond the asteroid field waits A.P.E.X., a rogue mech with a void for a heart.',
    'Bring it down before the collapse reaches the Ring.'),
  4: intro('neon',
    'The Cyber Void is overrun by Hollow infiltrators. Its neon platforms must hold.',
    'Three waves, sentinel. Hold the line and the Ring will remember you.'),
  5: intro('frozen',
    'The Cryo Moon relay has gone silent. Four relay cores lie scattered across the glacier.',
    'Collect the cores. Each one will wake something hostile. Be ready.'),
  6: intro('final',
    'At the heart of the Event Horizon waits Singularity Prime. This is the last fight.',
    'Then end it, sentinel. For the Ring, and for everything still lit.'),
};

// ---- Outros: the robots report back to the king after the chapter is won ----
export const OUTROS = {
  // Chapter 1: the robots walk into the throne hall and kneel before the king
  1: {
    duration: 22,
    set: 'hall',
    camera: [
      { t: 0, pos: [0, 2.6, 40], look: [0, 1.8, 28] },
      { t: 10, pos: [0, 2.6, 8], look: [0, 1.8, -6] },
      { t: 14, pos: [-6, 2.8, -3], look: [-1, 2, -16] },
      { t: 22, pos: [0, 2.6, -1], look: [0, 2.5, -20] },
    ],
    actors: [
      walker(-3, 0x9aa6b8, 0x66e0ff, 10, 12),
      walker(0, 0x9aa6b8, 0x66e0ff, 10.5, 12.5),
      walker(3, 0x9aa6b8, 0x66e0ff, 11, 13),
      KING(),
    ],
    subs: [
      { from: 1, to: 5, who: 'narrator', text: 'Aegis-7 is silent no more. Word of the restored station reaches the Ring.' },
      { from: 14.5, to: 18.5, who: 'robot', speaker: 'Sentinel Ko', text: 'Your Majesty. Auxiliary cells restored. Aegis-7 is breathing again.' },
      { from: 19, to: 22, who: 'king', speaker: 'King Halvar', text: 'Then the drones will not reach the Ring. Rise, and carry word to every gate.' },
    ],
    card: { title: 'CHAPTER 01 COMPLETE', lines: ['The Silent Station is online.', 'Sentinels pledge themselves to the Ring.'] },
  },

  // Chapter 2: three wardens come in from the reactor and cheer the king
  2: {
    duration: 22,
    set: 'reactor',
    camera: [
      { t: 0, pos: [0, 2.8, 36], look: [0, 2, 18] },
      { t: 10, pos: [0, 2.6, 6], look: [0, 2.2, -14] },
      { t: 22, pos: [-4, 4, -2], look: [0, 3, -22] },
    ],
    actors: [
      walker(0, 0x5a6a7a, 0x66e0ff, 8.5, 9.5),
      walker(5, 0x5a6a7a, 0x66e0ff, 9, 10),
      { kind: 'robot', color: 0x5a6a7a, glow: 0x66e0ff, keys: [
        { t: 0, pos: [-5, 0, 30], yaw: Math.PI },
        { t: 8, pos: [-5, 0, -7], yaw: Math.PI },
        { t: 13, pos: [-5, 0, -7], yaw: Math.PI, cheer: true },
      ] },
      KING(),
    ],
    subs: [
      { from: 11, to: 15, who: 'robot', speaker: 'Warden Ro', text: 'The core held. Not one infiltrator reached the coolant.' },
      { from: 16, to: 20, who: 'king', speaker: 'King Halvar', text: 'Then the Ring keeps its heat another night. Remember this, wardens.' },
    ],
    card: { title: 'CHAPTER 02 COMPLETE', lines: ['The reactor is safe.', 'The Ring keeps its heat.'] },
  },

  // Chapter 3: a gold envoy walks in from the edge of the abyss
  3: {
    duration: 22,
    set: 'abyss',
    camera: [
      { t: 0, pos: [-10, 6, 30], look: [0, 2, 0] },
      { t: 12, pos: [0, 3, 12], look: [0, 2, -12] },
      { t: 22, pos: [0, 3, 2], look: [0, 2.5, -20] },
    ],
    actors: [
      walker(0, 0xffc640, 0xffe08a, 11, 12.5, { from: 28 }),
      KING(),
    ],
    subs: [
      { from: 1, to: 6, who: 'narrator', text: 'A.P.E.X. has fallen. Its void core is dead, and the fog over the Ring begins to clear.' },
      { from: 14, to: 18, who: 'robot', speaker: 'Envoy Ilse', text: 'Majesty, the Colossus is silent. The abyss has closed.' },
      { from: 19, to: 22, who: 'king', speaker: 'King Halvar', text: 'Then the Ring has its dawn. Rise, envoy.' },
    ],
    card: { title: 'CHAPTER 03 COMPLETE', lines: ['A.P.E.X. Void Colossus destroyed.', 'The Edge of the Abyss is sealed.'] },
  },

  // Chapter 4: two neon robots report from the arena and raise their arms
  4: {
    duration: 22,
    set: 'neon',
    camera: [
      { t: 0, pos: [8, 3, 30], look: [0, 2, 10] },
      { t: 12, pos: [-6, 3, 4], look: [0, 2.2, -10] },
      { t: 22, pos: [0, 3, -4], look: [0, 2.6, -20] },
    ],
    actors: [
      walker(-2, 0xb2358f, 0xff4fd8, 9, 10.5, { from: 28 }),
      walker(2, 0xb2358f, 0xff4fd8, 9.5, 11, { from: 28 }),
      KING(),
    ],
    subs: [
      { from: 13, to: 17, who: 'robot', speaker: 'Ronin Ash', text: 'Three waves, held. The neon platforms are ours again.' },
      { from: 18, to: 21, who: 'king', speaker: 'King Halvar', text: 'The Ring will remember the Neon Breach. Go and rest, Ronin.' },
    ],
    card: { title: 'CHAPTER 04 COMPLETE', lines: ['The Cyber Void is secured.'] },
  },

  // Chapter 5: the quartermaster brings the relay cores; the king lights a beacon
  5: {
    duration: 22,
    set: 'frozen',
    camera: [
      { t: 0, pos: [-6, 4, 34], look: [0, 2, 8] },
      { t: 11, pos: [6, 3, 4], look: [0, 2.4, -12] },
      { t: 22, pos: [0, 3.2, -2], look: [0, 2.8, -20] },
    ],
    actors: [
      walker(-3, 0xdfeaf2, 0x66e0ff, 9, 10.5, { from: 30 }),
      walker(3, 0xdfeaf2, 0x66e0ff, 9.5, 11, { from: 30 }),
      KING(),
    ],
    subs: [
      { from: 12, to: 16, who: 'robot', speaker: 'Quartermaster Bell', text: 'Four relay cores, Majesty. The glacier is quiet again.' },
      { from: 17, to: 21, who: 'king', speaker: 'King Halvar', text: 'Light the beacon. Let every station see that the Ring is awake.' },
    ],
    card: { title: 'CHAPTER 05 COMPLETE', lines: ['The Frozen Relay is online.'] },
  },

  // Chapter 6: the final boss falls, the robots gather round the king
  6: {
    duration: 26,
    set: 'final',
    camera: [
      { t: 0, pos: [0, 4, 40], look: [0, 2, 10] },
      { t: 12, pos: [0, 3, 10], look: [0, 2.4, -14] },
      { t: 26, pos: [0, 2.8, -4], look: [0, 3, -22] },
    ],
    actors: [
      walker(-4, 0x9aa6b8, 0xffb040, 9, 10, { from: 30 }),
      walker(0, 0xffc640, 0xffb040, 9.5, 10.5, { from: 30 }),
      walker(4, 0x9aa6b8, 0xffb040, 10, 11, { from: 30 }),
      KING(),
    ],
    subs: [
      { from: 1, to: 6, who: 'narrator', text: 'Singularity Prime collapses into light. The Event Horizon stills for the first time.' },
      { from: 13, to: 18, who: 'king', speaker: 'King Halvar', text: 'It is over, sentinels. The Ring is free. Go home.' },
    ],
    card: { title: 'THE EVENT HORIZON IS SEALED', lines: ['Campaign complete.', 'Thank you for playing.'], button: 'Return to menu' },
  },
};

// Plays intro and outro scenes on top of the game. The game loop skips its own frame while a scene plays.
export class CutsceneDirector {
  constructor(renderer) {
    this.renderer = renderer;
    this.playing = false;
    this.scene = null;
    this.camera = null;
    this.actors = [];
    this.script = null;
    this.onDone = null;
    this.extra = {};
    this.t = 0;
    this.cardShown = false;

    this.onKey = (e) => {
      if (!SKIP_KEYS.includes(e.code)) return;
      e.preventDefault();
      if (this.t >= SKIP_GRACE) this.skip();
    };
    this.onClick = (e) => {
      if (e.target === this.continueBtn) return;
      if (this.t >= SKIP_GRACE) this.skip();
    };

    this.buildOverlay();
  }

  buildOverlay() {
    const el = document.createElement('div');
    el.id = 'cutscene-overlay';
    el.style.cssText = 'position:fixed; inset:0; z-index:200; display:none; color:#e6f7ff; font-family:inherit; user-select:none;';
    el.innerHTML = `
      <div style="position:absolute; left:0; right:0; top:0; height:9vh; background:#000;"></div>
      <div style="position:absolute; left:0; right:0; bottom:0; height:9vh; background:#000;"></div>
      <div class="cs-skip" style="position:absolute; right:18px; top:calc(9vh + 8px); font-size:13px; opacity:0.7;">Space or click to skip</div>
      <div class="cs-sub" style="position:absolute; left:50%; bottom:13vh; transform:translateX(-50%); width:min(780px, 90vw); text-align:center; font-size:clamp(16px, 2.2vw, 22px); line-height:1.4; text-shadow:0 2px 8px #000;"></div>
      <div class="cs-card" style="display:none; position:absolute; inset:0; align-items:center; justify-content:center; background:rgba(3,6,12,0.55);">
        <div style="text-align:center; max-width:520px; margin:16px; padding:28px; border:1px solid #66e0ff55; background:rgba(6,12,20,0.88);">
          <div class="cs-title" style="font-family:var(--font-display, inherit); font-size:clamp(20px, 3vw, 30px); letter-spacing:3px; margin-bottom:14px;"></div>
          <div class="cs-lines" style="line-height:1.6; opacity:0.92; margin-bottom:22px;"></div>
          <button class="sci-btn primary cs-continue" style="font-size:1.05rem; padding:12px 30px;">Continue</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    this.subEl = el.querySelector('.cs-sub');
    this.skipEl = el.querySelector('.cs-skip');
    this.cardEl = el.querySelector('.cs-card');
    this.titleEl = el.querySelector('.cs-title');
    this.linesEl = el.querySelector('.cs-lines');
    this.continueBtn = el.querySelector('.cs-continue');
    this.continueBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.finish();
    });
  }

  play(script, onDone, extra = {}) {
    this.clearScene();
    this.script = script;
    this.onDone = onDone;
    this.extra = extra;
    this.t = 0;
    this.cardShown = false;
    this.playing = true;

    this.buildScene(script.set);
    this.buildActors(script.actors || []);

    const menu = document.getElementById('main-menu');
    if (menu) menu.classList.add('hidden');
    const hud = document.getElementById('hud-container');
    if (hud) hud.classList.add('hidden');

    this.el.style.display = 'block';
    this.cardEl.style.display = 'none';
    this.skipEl.style.display = 'block';
    this.subEl.textContent = '';
    window.addEventListener('keydown', this.onKey);
    this.el.addEventListener('click', this.onClick);
    this.update(0);
  }

  buildScene(setName) {
    const set = SETS[setName] || SETS.hall;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(set.sky);
    this.scene.fog = new THREE.Fog(set.sky, 45, 130);
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 400);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: set.floor, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(4, 60), new THREE.MeshStandardMaterial({ color: set.carpet, roughness: 1 }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0.02, 10);
    this.scene.add(carpet);

    const wall = new THREE.Mesh(new THREE.PlaneGeometry(200, 40), new THREE.MeshStandardMaterial({ color: set.wall, roughness: 0.8 }));
    wall.position.set(0, 20, -40);
    this.scene.add(wall);

    const pillarMat = new THREE.MeshStandardMaterial({ color: set.wall, roughness: 0.6, metalness: 0.2 });
    for (const x of [-12, 12]) {
      for (let z = -30; z <= 20; z += 10) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 12, 12), pillarMat);
        p.position.set(x, 6, z);
        this.scene.add(p);
      }
    }

    // The throne behind the king
    const throne = new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 1.5), new THREE.MeshStandardMaterial({ color: 0xffc640, roughness: 0.4, metalness: 0.8 }));
    throne.position.set(0, 1.6, -23.5);
    this.scene.add(throne);

    const hemi = new THREE.HemisphereLight(set.light, 0x222230, 2.6);
    const sun = new THREE.DirectionalLight(set.light, 1.8);
    sun.position.set(10, 30, 20);
    const glow = new THREE.PointLight(set.light, 90, 70);
    glow.position.set(0, 8, -6);
    this.scene.add(hemi, sun, glow);
  }

  buildActors(list) {
    this.actors = list.map((def, i) => {
      const obj = def.kind === 'king' ? makeKing() : makeRobot(def.color || 0x9aa6b8, def.glow || 0x66e0ff);
      this.scene.add(obj);
      return { def, obj, phase: i * 1.7 };
    });
  }

  poseActor(A, t) {
    const s = sampleActor(A.def.keys, t);
    const k = s.crouch;
    const walk = s.moving ? Math.sin(t * 7 + A.phase) : 0;
    A.obj.position.set(s.pos[0], s.pos[1] - k * 0.45, s.pos[2]);
    A.obj.rotation.y = s.yaw;
    const legs = A.obj.userData.legs;
    if (!legs) return;
    legs[0].rotation.x = -k * 1.3 + walk * 0.5 * (1 - k);
    legs[1].rotation.x = -k * 1.3 - walk * 0.5 * (1 - k);
    const arms = A.obj.userData.arms;
    arms[0].rotation.x = s.cheer ? -2.7 : -walk * 0.4;
    arms[1].rotation.x = s.cheer ? -2.7 : walk * 0.4;
  }

  update(delta) {
    if (!this.playing || !this.script) return;
    this.t += delta;
    const dur = this.script.duration;
    const t = Math.min(this.t, dur);

    const c = sampleCam(this.script.camera, t);
    this.camera.position.set(c.pos[0], c.pos[1], c.pos[2]);
    this.camera.lookAt(c.look[0], c.look[1], c.look[2]);
    for (const A of this.actors) this.poseActor(A, t);
    this.showSubtitle(t);

    if (this.t >= dur) {
      if (this.script.card) {
        if (!this.cardShown) this.showCard();
      } else {
        this.finish();
      }
    }
  }

  showSubtitle(t) {
    const line = (this.script.subs || []).find((s) => t >= s.from && t <= s.to);
    const key = line ? line.text : '';
    if (this.shownSub === key) return;
    this.shownSub = key;
    this.subEl.textContent = '';
    if (!line) return;
    const who = document.createElement('span');
    who.style.cssText = `display:block; font-weight:bold; color:${SPEAKER_COLORS[line.who] || '#e6f7ff'}; letter-spacing:1px;`;
    who.textContent = line.speaker || (line.who === 'narrator' ? 'Narrator' : '');
    const text = document.createElement('span');
    text.textContent = line.text;
    this.subEl.appendChild(who);
    this.subEl.appendChild(text);
  }

  showCard() {
    this.cardShown = true;
    this.subEl.textContent = '';
    this.skipEl.style.display = 'none';
    this.cardEl.style.display = 'flex';
    const card = this.script.card;
    this.titleEl.textContent = card.title;
    this.linesEl.innerHTML = '';
    const lines = [...(card.lines || []), ...(this.extra.rewards || [])].filter(Boolean);
    for (const text of lines) {
      const p = document.createElement('div');
      p.textContent = text;
      p.style.marginBottom = '6px';
      this.linesEl.appendChild(p);
    }
    this.continueBtn.textContent = card.button || 'Continue';
  }

  // Jumps to the end of the scene (or to its end card)
  skip() {
    if (!this.playing || this.cardShown) return;
    this.t = this.script.duration;
    this.update(0);
  }

  finish() {
    if (!this.playing) return;
    this.playing = false;
    window.removeEventListener('keydown', this.onKey);
    this.el.removeEventListener('click', this.onClick);
    this.el.style.display = 'none';
    this.shownSub = null;
    const done = this.onDone;
    this.onDone = null;
    this.clearScene();
    if (done) done();
  }

  // Draws the current frame. The game calls this instead of rendering its own scene.
  draw() {
    if (!this.playing || !this.scene) return;
    const aspect = window.innerWidth / window.innerHeight;
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  }

  clearScene() {
    if (this.scene) {
      this.scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      });
    }
    this.scene = null;
    this.camera = null;
    this.actors = [];
  }
}
