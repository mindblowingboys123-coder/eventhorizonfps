// EVENT HORIZON - DOGFIGHT VEHICLES
// The jet (flight, fuel and altitude) and each team's garage car (driver steers, the
// turret follows the driver's mouse, passengers shoot from their seats).
// Terminals in the hangar and the garages spawn extra vehicles, up to a limit.
// A vehicle is flown or driven by whoever sits in seat 0. When it is empty it goes back
// to its spawn spot. Positions are shared with other pilots through their player record,
// and spawned vehicles are shared through rooms/dogfight/vehicles.
import * as THREE from 'three';

export const JET_CEILING = 600;   // highest the jet can fly, in metres
export const JET_FUEL_MAX = 100;
const JET_MAX_SPEED = 120;
const JET_ACCEL = 50;
const JET_EYE = 1.4;
const CAR_EYE = 1.6;
const CAR_MAX = 16;
const CAR_REVERSE = 6;
const TERMINAL_COOLDOWN = 15000; // ms between spawns from one terminal
const TERMINAL_REACH = 4;        // metres
// Jet missiles (G, pilot only): four per jet, rearmed when you land
const MISSILE_COUNT = 4;
const MISSILE_SPEED = 160;       // metres per second, faster than a jet
const MISSILE_LIFE = 5;          // seconds before it burns out
const MISSILE_RELOAD = 800;      // ms between shots
const MISSILE_DAMAGE = 200;      // more than a pilot's 100 health + 50 shield, so one hit kills
const MISSILE_RADIUS = 8;        // blast radius, metres
const EXPLOSION_TIME = 1.2;      // seconds the fireball lasts
// Stingers: one on each garage roof. They lock onto a jet of the other team in range with a clear
// line of sight, then fire a homing missile. The target's own client runs the lock and takes the hit.
const STINGER_RANGE = 250;       // metres
const STINGER_LOCK = 2;          // seconds to lock
const STINGER_COOL = 6;          // seconds between shots
const STINGER_SPEED = 70;        // metres per second
const STINGER_DAMAGE = 80;       // halved inside a jet, so 40
const STATION_CONE = Math.cos(0.1); // crosshair cone for locking, cosine of the angle
const SAND_START = 3;           // sand buckets each player starts with
export const SAND_MAX = 5;             // most sand buckets a player can carry
const FIRE_RADIUS = 7;          // metres
const FIRE_TIME = 25;           // seconds a fire burns
const FIRE_DPS = 20;            // damage per second on foot
const FIRE_VEHICLE_SCALE = 0.3; // vehicles take this share of fire damage
const CRASH_RADIUS = 14;        // metres
const CRASH_DAMAGE = 120;       // to others caught in the blast
const CRASH_SELF = 60;          // to the pilot (halved in a vehicle)
const CRASH_SCALE = 3.5;        // size of the crash fireball
const FIRE_START = 0.35;        // a new fire starts at this share of its full size
const FIRE_GROW = 12;           // seconds for a fire to spread to full size
const MISSILE_FIRE_TIME = 10;  // seconds a fire from a missile burns
const POUR_TIME = 1.2;          // seconds a sand bucket takes to pour out
const CRASH_LIGHT = 25;         // m/s: bumps below this do nothing
const CRASH_FIRE = 40;          // m/s: hits from here cause a blast and a fire
const CRASH_KILL = 90;          // m/s: hits from here kill the pilot
// Stinger stations, one inside each garage at the back. Walk up and press H to man one.
// Bail-out, parachute, garage ladders and roof guns
const BAIL_MIN = 20;            // m: bail-out is refused below this height
const CHUTE_OPEN_FALL = 14;    // m/s sinking with the canopy open (V toggles it)
const CHUTE_FREE_FALL = 45;    // m/s diving with the canopy closed
const RUNAWAY_PITCH = -0.3;     // radians: a jet with no pilot nose-dives
const ROOF_Y = 10.6;            // top of a garage roof
const LADDER_TIME = 2;          // seconds to climb the garage ladder
const LAUNCHER_COOL = 1;        // seconds between roof launcher shots
const TURRET_RANGE = 300;       // metres
const TURRET_DAMAGE = 6;        // per bullet
const TURRET_RATE = 0.1;        // seconds between bullets
const GARAGES = [
  { team: 'red', x: -150, z: 0, side: 1 },
  { team: 'blue', x: 150, z: 0, side: -1 }
];

// Jets and garage cars are seen from behind (third person). Set to false for the cockpit view.
const THIRD_PERSON = true;

const STINGERS = [
  { team: 'red', x: -141, y: 0, z: -9 },
  { team: 'blue', x: 141, y: 0, z: -9 }
];
const FORWARD = new THREE.Vector3(0, 0, -1);

// Ladder on the outside of a garage's side wall: where you stand to climb, and where you step onto the roof
function ladderOf(g) {
  return { footX: g.x + g.side * 16.8, ladderX: g.x + g.side * 15.6, roofX: g.x + g.side * 12, z: g.z };
}

// Climb progress q: 0 at the ground foot, 1 standing on the roof
function ladderPoint(L, q) {
  if (q < 0.7) return { x: L.footX, y: ROOF_Y * (q / 0.7), z: L.z };
  const b = Math.min(1, (q - 0.7) / 0.3);
  return { x: L.footX + (L.roofX - L.footX) * b, y: ROOF_Y, z: L.z };
}

// Two roof guns per garage: a launcher and a machine gun, team only
const MOUNTS = [];
for (const g of GARAGES) {
  MOUNTS.push({ id: `${g.team}-launcher`, kind: 'launcher', team: g.team, x: g.x - g.side * 4, y: ROOF_Y, z: -5 });
  MOUNTS.push({ id: `${g.team}-mg`, kind: 'mg', team: g.team, x: g.x + g.side * 5, y: ROOF_Y, z: 5 });
}

// Unit direction for a mouse aim
function aimDir(aim) {
  const cp = Math.cos(aim.pitch);
  return { x: -Math.sin(aim.yaw) * cp, y: Math.sin(aim.pitch), z: -Math.cos(aim.yaw) * cp };
}

// Shortest difference between two headings, in radians
function angleDiff(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function r2(v) {
  return Math.round(v * 100) / 100;
}

// A parachute canopy: a dome above the rider with lines down to them. Used for the local rider and, shared, for everyone else.
export function makeCanopy() {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.9, side: THREE.DoubleSide });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), cloth);
  g.add(dome);
  const lines = new THREE.LineBasicMaterial({ color: 0x222222 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5),
      new THREE.Vector3(0, -2, 0)
    ]);
    g.add(new THREE.Line(geo, lines));
  }
  return g;
}

// Passenger seat offsets inside the car (x to the right, z to the back)
const SEAT_OFFSETS = [[0, 0], [0.7, 0.5], [-0.7, -0.6], [0.7, -0.9]];

// Extra vehicles a round can have out: jets in total, garage cars per team
export const SPAWN_LIMIT = { jet: 4, car: 3 };
// Damage taken while in a jet or garage car is multiplied by this (0.5 = twice the health)
export const VEHICLE_DAMAGE_SCALE = 0.5;

// Where spawned vehicles appear, and the terminals that spawn them
export const SPAWN_SLOTS = {
  jet: [{ x: -12, z: -185, hYaw: 0 }, { x: 12, z: -185, hYaw: 0 }, { x: -12, z: -215, hYaw: 0 }, { x: 12, z: -215, hYaw: 0 }],
  red: [{ x: -158, z: 7, hYaw: Math.PI / 2 }, { x: -142, z: 7, hYaw: Math.PI / 2 }, { x: -142, z: -5, hYaw: Math.PI / 2 }],
  blue: [{ x: 158, z: 7, hYaw: -Math.PI / 2 }, { x: 142, z: 7, hYaw: -Math.PI / 2 }, { x: 142, z: -5, hYaw: -Math.PI / 2 }]
};
export const TERMINALS = [
  { id: 'jet', name: 'JET TERMINAL', kind: 'jet', team: null, x: -22, z: -220 },
  { id: 'red', name: 'GARAGE TERMINAL', kind: 'car', team: 'red', x: -158, z: -8 },
  { id: 'blue', name: 'GARAGE TERMINAL', kind: 'car', team: 'blue', x: 158, z: -8 }
];

export const VEHICLES = {
  jet:       { kind: 'jet', name: 'JET',        seats: 1, team: null,   dock: { x: 0,    y: 0, z: -200, hYaw: 0 } },
  'car-red': { kind: 'car', name: 'GARAGE CAR', seats: 4, team: 'red',  dock: { x: -150, y: 0, z: 0,    hYaw: Math.PI / 2 } },
  'car-blue':{ kind: 'car', name: 'GARAGE CAR', seats: 4, team: 'blue', dock: { x: 150,  y: 0, z: 0,    hYaw: -Math.PI / 2 } }
};

const TEAM_TRIM = { red: 0xff4d4d, blue: 0x4d9dff };
const TEAM_CSS = { red: '#ff6b6b', blue: '#6bb6ff' };

export class DogfightManager {
  // deps: getPilots() -> [{ vehicle: {id, seat}, veh: {x,y,z,hYaw,hPitch,tYaw} }],
  //       isBlocked(x, z, feetY), notify(text), onExit({x,y,z}), camera, getTeam(),
  //       spawnVehicle(kind, team, slot) -> Promise<{ok, reason}>
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps;
    this.enabled = false;
    this.visuals = {};
    this.spawned = {};
    this.spawnedSrc = null;
    this.terminalGroup = null;
    this.terminalReady = {};
    this.hud = null;
    this.scoreHud = null;
    this.cockpits = null;
    this.trim = null;
    this.missileLightMats = [];
    this.missileShots = [];
    this.fx = [];
    this.parkedLocal = {};   // where a vehicle was left, until the shared record arrives
    this.stingerShots = [];   // stinger missiles this client fired, in flight
    this.stingerGroup = null;
    this.stingerCool = 0;     // seconds until this client's stinger can fire again
    this.roofSeat = null;     // manning a garage roof gun: { id, kind, sx, sz, yaw, pitch, fireAt }
    this.chute = null;        // parachuting: { x, y, z }
    this.chuteMesh = null;
    this.runaway = null;      // a jet with no pilot, going down: { id, x, y, z, yaw, speed, pubAt }
    this.climb = null;        // climbing a garage ladder: { L, up, t }
    this.roofGroup = null;
    this.mountMeshes = null;
    this.lastAim = { yaw: 0, pitch: 0 };
    this.slide = 0;           // the garage car's sideways slide, m/s
    this.gunner = false;      // a passenger on the car's turret
    this.gunCool = 0;
    this.shown = {};          // other vehicles as drawn, gliding towards their latest update
    this.hitCool = {};        // car run-overs: when each player was last hit
    this.holding = false;     // carrying the stinger
    this.stingerHud = null;
    this.stingerHeld = false; // left mouse button held
    this.stingerWasHeld = false;
    this.stingerLock = null;  // { id, t } the enemy jet being locked, and seconds held
    this.stingerPubAt = 0;    // countdown to the next shared update
    this.stingerShot = 0;     // key of the last shot fired by this client
    this.stingerShotTo = null;
    this.stingerRec = {};     // last shared record seen per carrier
    this.stingerSeen = {};    // when that record last changed (local clock)
    this.stingerShotNo = {};  // last shot key seen per carrier
    this.threats = [];        // stingers of the other team locking on this client's jet
    this.incomingUntil = 0;   // warning for an incoming stinger shot lasts until this time
    this.incomingFrom = null;
    this.buckets = SAND_START; // sand buckets carried
    this.pourT = 0;            // seconds left in the current pour
    this.sandMesh = null;      // the bucket held in front of the camera
    this.sandPivot = null;
    this.sandStream = null;
    this.fireMeshes = {};      // shared fires drawn here, by id
    this.missileMarks = [];    // HUD markers for own missiles in flight
    this.warn = null;
    this.arrow = null;
    this.reset();
  }

  // ---------- definitions ----------
  // Spawned vehicles come from the shared record (see setSpawned)
  setSpawned(records) {
    if (records === this.spawnedSrc) return;
    this.spawnedSrc = records;
    this.spawned = {};
    for (const id of Object.keys(records || {})) {
      const r = records[id];
      if (!r || (r.kind !== 'jet' && r.kind !== 'car')) continue;
      this.spawned[id] = {
        kind: r.kind,
        name: r.kind === 'jet' ? 'JET' : 'GARAGE CAR',
        seats: r.kind === 'jet' ? 1 : 4,
        team: r.kind === 'car' ? (r.team || null) : null,
        dock: { x: Number(r.x) || 0, y: 0, z: Number(r.z) || 0, hYaw: Number(r.hYaw) || 0 }
      };
    }
  }

  allDefs() {
    return { ...VEHICLES, ...this.spawned };
  }

  defOf(id) {
    return VEHICLES[id] || this.spawned[id] || null;
  }

  kindOf(id) {
    const d = this.defOf(id);
    return d ? d.kind : null;
  }

  // ---------- cockpit ----------
  // Frames, dashboards and the team trim on the camera, so you can see you are inside
  ensureCockpits() {
    if (this.cockpits) return;
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b3446, roughness: 0.7, metalness: 0.2 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x151a24, roughness: 0.6, metalness: 0.4 });
    const seat = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.9 });
    const trim = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    this.trim = trim;
    const add = (g, geo, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      g.add(m);
      return m;
    };

    const jet = new THREE.Group();
    add(jet, new THREE.BoxGeometry(2.8, 0.7, 0.9), dark, 0, -0.62, -0.95, -0.35);   // dashboard
    add(jet, new THREE.BoxGeometry(2.2, 0.06, 0.06), trim, 0, -0.27, -1.0, -0.35);  // team trim
    // Open canopy: no side or top frames, just a thin team rim along the top
    add(jet, new THREE.BoxGeometry(2.6, 0.04, 0.04), trim, 0, 0.95, -0.9);          // team rim
    add(jet, new THREE.CylinderGeometry(0.05, 0.07, 0.5, 8), frame, 0, -0.78, -0.6, 0.3); // stick
    add(jet, new THREE.BoxGeometry(0.25, 0.15, 0.4), frame, 0.9, -0.7, -0.8);       // throttle
    // Four missile lights, one per missile on the wings
    for (const x of [-0.95, -0.7, 0.7, 0.95]) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x7fffd4 });
      this.missileLightMats.push(mat);
      add(jet, new THREE.BoxGeometry(0.12, 0.08, 0.02), mat, x, -0.5, -1.02);
    }

    // The car has no roof, so the cabin walls are drawn from inside around you. Without them
    // the view over the rim shows only the ground and sky.
    const car = new THREE.Group();
    // Walls are tinted glass so the view stays open; the floor stays solid
    const cabin = new THREE.MeshStandardMaterial({ color: 0x2f3746, roughness: 0.8, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x2f3746, roughness: 0.8, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
    const floorY = -1.075;   // the car floor, relative to your eyes
    const topY = 0.35;       // the top of the cabin walls
    const wallH = topY - floorY;
    const midY = (floorY + topY) / 2;
    const panel = (w, h, x, y, z, rx, ry, mat) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      car.add(m);
    };
    panel(2.2, 4.4, 0, floorY, 0, -Math.PI / 2, 0, floorMat);   // floor
    panel(4.4, wallH, -1.1, midY, 0, 0, Math.PI / 2, cabin);    // left wall
    panel(4.4, wallH, 1.1, midY, 0, 0, -Math.PI / 2, cabin);    // right wall
    panel(2.2, wallH, 0, midY, 2.2, 0, Math.PI, cabin);         // back wall (behind the driver)
    panel(2.2, wallH, 0, midY, -2.2, 0, 0, glass);              // windscreen, see-through

    add(car, new THREE.BoxGeometry(2.6, 0.6, 1.0), dark, 0, -0.55, -1.1, -0.3);    // dashboard
    add(car, new THREE.BoxGeometry(0.4, 0.12, 0.02), trim, 0, -0.42, -1.07);        // team trim gauge
    add(car, new THREE.TorusGeometry(0.22, 0.03, 8, 20), frame, 0, -0.3, -0.75, 0.9); // steering wheel
    add(car, new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), frame, 0, -0.5, -0.9, 0.9); // column
    add(car, new THREE.BoxGeometry(0.08, wallH, 0.08), frame, -1.1, midY, -1.0);    // left pillar
    add(car, new THREE.BoxGeometry(0.08, wallH, 0.08), frame, 1.1, midY, -1.0);     // right pillar
    add(car, new THREE.BoxGeometry(2.4, 0.06, 0.06), frame, 0, topY, -1.0);         // roof rim
    add(car, new THREE.BoxGeometry(2.3, 0.05, 0.05), trim, 0, topY - 0.1, -1.06);   // team trim on the frame
    add(car, new THREE.BoxGeometry(0.1, 0.9, 0.1), frame, 0, -0.1, -1.0);           // centre post
    add(car, new THREE.BoxGeometry(0.6, 0.3, 0.6), seat, -0.45, -0.5, -0.4);        // driver seat back

    for (const g of [jet, car]) {
      g.visible = false;
      this.deps.camera.add(g);
    }
    this.cockpits = { jet, car };
  }

  // which: 'jet', 'car' or null. The trim takes your team's colour.
  showCockpit(which) {
    if (!this.cockpits) return;
    if (THIRD_PERSON) which = null;
    this.cockpits.jet.visible = which === 'jet';
    this.cockpits.car.visible = which === 'car';
    const team = this.deps.getTeam && this.deps.getTeam();
    if (this.trim) this.trim.color.set(TEAM_TRIM[team] || 0x00f0ff);
  }

  reset() {
    this.active = false;
    this.vehicleId = null;
    this.seat = 0;
    this.x = 0; this.y = 0; this.z = 0;
    this.hYaw = 0; this.hPitch = 0;
    this.tYaw = 0;
    this.speed = 0;
    this.fuel = JET_FUEL_MAX;
    this.missiles = MISSILE_COUNT;
    this.missileReady = 0;
    this.info = null;   // shared with other pilots: { id, seat }
    this.veh = null;    // shared with other pilots: vehicle position and aim
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      this.buckets = SAND_START;
      this.ensureCockpits();
      this.ensureTerminals();
      this.ensureStingers();
      this.setScoreHud(true);
    } else {
      this.destroyVisuals();
      this.destroyTerminals();
      this.dropStinger();
      this.clearFires();
      if (this.deps.setSandHeld) this.deps.setSandHeld(false);
      for (const el of this.missileMarks) el.style.display = 'none';
      this.destroyStingers();
      if (this.runaway && this.deps.unpark) this.deps.unpark(this.runaway.id);
      this.runaway = null;
      this.endChute();
      this.climb = null;
      this.destroyRoofKit();
      this.clearMissiles();
      this.reset();
      this.setHud(false);
      this.setScoreHud(false);
      this.showCockpit(null);
    }
  }

  // ---------- visuals ----------
  destroyVisuals() {
    for (const id of Object.keys(this.visuals)) this.scene.remove(this.visuals[id]);
    this.visuals = {};
  }

  makeJet() {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0x9aa4b5, metalness: 0.6, roughness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a4150, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.55, metalness: 0.1, roughness: 0.1 });
    const missile = new THREE.MeshStandardMaterial({ color: 0xdfe6ef, roughness: 0.4 });
    const warhead = new THREE.MeshStandardMaterial({ color: 0xff4d4d, emissive: 0x551010, roughness: 0.5 });

    // The pilot's control handle, in front of the seat and above the canopy, so it shows from behind
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.55, 8), dark);
    stick.position.set(0, 1.45, -1.3);
    stick.rotation.x = -0.35;
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), dark);
    grip.position.set(0, 1.75, -1.2);
    g.add(stick, grip);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.35, 7, 12), skin);
    body.rotation.x = Math.PI / 2;
    body.position.y = 1.0;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 12), skin);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 1.0, -4.2);
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.6, 12), dark);
    engine.rotation.x = Math.PI / 2;
    engine.position.set(0, 1.0, 3.8);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), glass);
    canopy.scale.set(1, 0.55, 1.5);
    canopy.position.set(0, 1.35, -1.2);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(9, 0.12, 1.8), skin);
    wings.position.set(0, 1.0, 0.2);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 1.2), skin);
    fin.position.set(0, 1.7, 2.8);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(3, 0.1, 0.8), skin);
    tail.position.set(0, 1.2, 2.8);
    g.add(body, nose, engine, canopy, wings, fin, tail);

    // Missiles: two under each wing on a pylon. Each pod keeps its parts so they can be hidden when fired.
    const pods = [];
    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.4), dark);
      pylon.position.set(side * 2.8, 0.85, -0.2);
      g.add(pylon);
      for (const x of [2.2, 3.2]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 8), missile);
        m.rotation.x = Math.PI / 2;
        m.position.set(side * x, 0.76, -0.2);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 8), warhead);
        tip.rotation.x = -Math.PI / 2;
        tip.position.set(side * x, 0.76, -1.05);
        g.add(m, tip);
        pods.push({ x: side * x, y: 0.76, z: -0.2, parts: [m, tip] });
      }
    }
    g.userData.pods = pods;
    return g;
  }

  // A Warthog-style garage car: a low, wide hull in the team colours with a sloped bonnet and a bull bar,
  // four fat tyres with rims, a roll cage over the seats and a chaingun turret on the back. Front is -z.
  makeCar(team) {
    const g = new THREE.Group();
    const paintColour = team === 'red' ? 0x8a2a2a : 0x2a4a8a;
    const paint = new THREE.MeshStandardMaterial({ color: paintColour, roughness: 0.55, metalness: 0.35 });
    const accent = new THREE.MeshStandardMaterial({ color: TEAM_TRIM[team] || 0xffffff, emissive: TEAM_TRIM[team] || 0xffffff, emissiveIntensity: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x20242e, roughness: 0.8 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x5a6070, roughness: 0.4, metalness: 0.7 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.95 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4b, roughness: 0.9 });

    const add = (geo, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      g.add(m);
      return m;
    };
    // Low hull, with a sloped bonnet at the front and a bull bar in front of it
    add(new THREE.BoxGeometry(2.3, 0.5, 4.3), paint, 0, 0.55, 0);
    add(new THREE.BoxGeometry(2.1, 0.35, 1.3), paint, 0, 0.7, -2.6, 0.15);
    add(new THREE.BoxGeometry(2.2, 0.7, 0.12), steel, 0, 0.7, -2.95);
    // Team stripe down each side
    add(new THREE.BoxGeometry(0.04, 0.1, 4.0), accent, -1.16, 0.85, 0);
    add(new THREE.BoxGeometry(0.04, 0.1, 4.0), accent, 1.16, 0.85, 0);
    // Roll cage: four uprights, a bar across the front and back, and rails along the sides
    for (const [x, z] of [[-1.05, -1.4], [1.05, -1.4], [-1.05, 1.4], [1.05, 1.4]]) {
      add(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), steel, x, 1.25, z);
    }
    add(new THREE.BoxGeometry(2.2, 0.07, 0.07), steel, 0, 1.9, -1.4);
    add(new THREE.BoxGeometry(2.2, 0.07, 0.07), steel, 0, 1.9, 1.4);
    add(new THREE.BoxGeometry(0.07, 0.07, 2.8), steel, -1.05, 1.9, 0);
    add(new THREE.BoxGeometry(0.07, 0.07, 2.8), steel, 1.05, 1.9, 0);
    // Four fat tyres with rims, centred on the hull
    for (const [x, z] of [[-1.25, -1.45], [1.25, -1.45], [-1.25, 1.45], [1.25, 1.45]]) {
      const t = add(new THREE.CylinderGeometry(0.6, 0.6, 0.5, 14), tyre, x, 0.6, z);
      t.rotation.z = Math.PI / 2;
      const rim = add(new THREE.CylinderGeometry(0.32, 0.32, 0.52, 10), steel, x, 0.6, z);
      rim.rotation.z = Math.PI / 2;
    }
    // Seats for four, the same places the passengers sit
    for (const [x, z] of SEAT_OFFSETS) {
      add(new THREE.BoxGeometry(0.55, 0.35, 0.55), seatMat, x, 0.72, z);
      add(new THREE.BoxGeometry(0.55, 0.5, 0.1), seatMat, x, 1.0, z + 0.25);
    }
    // Steering wheel in front of the driver seat
    const wheel = add(new THREE.TorusGeometry(0.22, 0.03, 8, 20), dark, 0, 1.15, -0.7);
    wheel.rotation.x = 0.9;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), dark, 0, 0.95, -0.9);

    // Chaingun turret on a raised mount at the back: a group that turns with the gunner's mouse
    // (or the driver's, when no passenger is on the gun)
    const turret = new THREE.Group();
    turret.position.set(0, 0.95, 0.75);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.4, 10), dark);
    pedestal.position.y = 0.2;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.5), dark);
    housing.position.set(0, 0.5, -0.2);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.52), accent);
    band.position.set(0, 0.67, -0.2);
    turret.add(pedestal, housing, band);
    for (const x of [-0.1, 0.1]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), steel);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(x, 0.5, -1.0);
      turret.add(barrel);
    }
    g.add(turret);
    g.userData.turret = turret;
    return g;
  }

  // Dust kicked up from the rear tyres when your garage car slides or drives fast on the ground
  updateDust(dt) {
    if (!this.dustPool) {
      this.dustPool = [];
      this.dustT = 0;
      const mat = new THREE.MeshBasicMaterial({ color: 0xc4b08a, transparent: true, opacity: 0.6, depthWrite: false });
      const geo = new THREE.SphereGeometry(0.3, 6, 4);
      for (let i = 0; i < 90; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.visible = false;
        this.scene.add(m);
        this.dustPool.push({ m, life: 0, vx: 0, vy: 0, vz: 0 });
      }
    }
    // Move and grow the puffs already out
    for (const p of this.dustPool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      p.vy -= 2 * dt;
      p.m.scale.setScalar(1 + (1 - Math.max(0, p.life) / 0.9) * 2);
      if (p.life <= 0) p.m.visible = false;
    }
    // Make new puffs while you slide or drive fast on the ground
    const car = this.active && this.seat === 0 && this.kindOf(this.vehicleId) === 'car';
    if (!car || this.y > 0.5 || (Math.abs(this.slide) < 1 && Math.abs(this.speed) < 8)) {
      this.dustT = 0;
      return;
    }
    this.dustT += dt;
    const c = Math.cos(this.hYaw), s = Math.sin(this.hYaw);
    while (this.dustT >= 0.03) {
      this.dustT -= 0.03;
      const p = this.dustPool.find((q) => q.life <= 0);
      if (!p) break;
      const side = Math.random() < 0.5 ? -1 : 1;
      // Rear tyre: 1.3 m back and 1.3 m to one side of the car (right is (c, -s), back is (s, c))
      p.m.position.set(this.x + s * 1.3 + c * side * 1.3, 0.4, this.z + c * 1.3 - s * side * 1.3);
      p.m.scale.setScalar(1);
      p.m.visible = true;
      p.life = 0.9;
      // Thrown back against the motion and out to the side the car is sliding towards
      const out = side * 2.5 - this.slide * 0.2;
      p.vx = s * this.speed * 0.25 + c * out;
      p.vz = c * this.speed * 0.25 - s * out;
      p.vy = 1.5 + Math.random() * 1.5;
    }
  }

  // The local player's own model, seated in the garage car (third person only)
  updateRider() {
    const show = THIRD_PERSON && this.active && this.kindOf(this.vehicleId) === 'car' && this.deps.makeRider;
    if (!show) {
      if (this.rider) this.rider.visible = false;
      return;
    }
    if (!this.rider) {
      this.rider = this.deps.makeRider();
      this.scene.add(this.rider);
    }
    // SEAT_OFFSETS is (right, back) in the car's frame; right is (cos, -sin) and back is (sin, cos) in world x, z
    const off = SEAT_OFFSETS[this.seat] || [0, 0];
    const c = Math.cos(this.hYaw), s = Math.sin(this.hYaw);
    this.rider.visible = true;
    this.rider.position.set(this.x + c * off[0] + s * off[1], this.y + 0.45, this.z - s * off[0] + c * off[1]);
    this.rider.rotation.y = this.hYaw;
    this.rider.scale.y = 0.72; // seated, not standing
  }

  // Garage and hangar terminals: walk up and press F to spawn a vehicle
  ensureTerminals() {
    if (this.terminalGroup) return;
    this.terminalGroup = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x20242e, roughness: 0.7 });
    for (const t of TERMINALS) {
      const g = new THREE.Group();
      const screenColour = TEAM_TRIM[t.team] || 0x00f0ff;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.5), dark);
      base.position.y = 1.1;
      const screen = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.05), new THREE.MeshBasicMaterial({ color: screenColour }));
      screen.position.set(0, 1.4, -0.27);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 0.1), new THREE.MeshBasicMaterial({ color: screenColour }));
      sign.position.set(0, 2.3, -0.27);
      g.add(base, screen, sign);
      g.position.set(t.x, 0, t.z);
      this.terminalGroup.add(g);
    }
    this.scene.add(this.terminalGroup);
  }

  destroyTerminals() {
    if (this.terminalGroup) this.scene.remove(this.terminalGroup);
    this.terminalGroup = null;
  }

  // Who is sitting where, from the other pilots' records
  occupancy() {
    const out = {};
    for (const p of this.deps.getPilots()) {
      const id = p.vehicle && p.vehicle.id;
      if (!id || !this.defOf(id) || !p.veh) continue;
      const o = out[id] || (out[id] = { seats: new Set(), state: null });
      const seat = Number(p.vehicle.seat) || 0;
      o.seats.add(seat);
      if (!o.state || seat === 0) o.state = p.veh;
      if (p.vehicle.gunner) { o.hasGunner = true; o.gunTYaw = p.veh.tYaw || 0; }
    }
    return out;
  }

  // Moves each vehicle to its pilot, or back to its spawn spot when it is empty
  updateVisuals() {
    this.updateRider();
    const now = performance.now();
    const dt = Math.min(0.1, (now - (this.visT || now)) / 1000);
    this.visT = now;
    if (!this.enabled) return;
    this.updateDust(dt);
    const defs = this.allDefs();
    for (const id of Object.keys(this.visuals)) {
      if (!defs[id]) {
        this.scene.remove(this.visuals[id]);
        delete this.visuals[id];
        delete this.shown[id];
      }
    }
    const occ = this.occupancy();
    for (const id of Object.keys(defs)) {
      const def = defs[id];
      if (!this.visuals[id]) {
        const g = def.kind === 'jet' ? this.makeJet() : this.makeCar(def.team);
        this.scene.add(g);
        this.visuals[id] = g;
      }
      const v = this.visuals[id];
      const dock = def.dock;
      const mine = this.active && this.vehicleId === id;
      const st = mine
        ? { x: this.x, y: this.y, z: this.z, hYaw: this.hYaw, hPitch: this.hPitch, tYaw: this.tYaw }
        : (occ[id] && occ[id].state) || this.parkedFor(id) || { x: dock.x, y: dock.y, z: dock.z, hYaw: dock.hYaw, hPitch: 0, tYaw: 0 };
      // A gunner on the car's turret turns it; otherwise the driver's mouse does
      const gunTYaw = !mine && occ[id] && occ[id].hasGunner ? occ[id].gunTYaw : st.tYaw;
      const target = { x: st.x, y: st.y, z: st.z, hYaw: st.hYaw || 0, hPitch: st.hPitch || 0, tYaw: gunTYaw || 0 };
      // Vehicles you are not in glide to their latest update instead of snapping to it
      let shown = target;
      if (!mine) {
        const cur = this.shown[id] || (this.shown[id] = { ...target });
        const k = Math.min(1, dt * 10);
        cur.x += (target.x - cur.x) * k;
        cur.y += (target.y - cur.y) * k;
        cur.z += (target.z - cur.z) * k;
        cur.hPitch += (target.hPitch - cur.hPitch) * k;
        cur.hYaw += angleDiff(target.hYaw, cur.hYaw) * k;
        cur.tYaw += angleDiff(target.tYaw, cur.tYaw) * k;
        shown = cur;
      }
      v.position.set(shown.x, shown.y, shown.z);
      v.rotation.set(def.kind === 'jet' ? shown.hPitch : 0, shown.hYaw, 0, 'YXZ');
      v.visible = !mine || THIRD_PERSON;
      if (v.userData.turret) v.userData.turret.rotation.y = shown.tYaw;
    }
  }

  // ---------- spawning ----------
  // A spawn slot for this kind with no vehicle close to it, or null
  freeSlot(kind, team) {
    const slots = kind === 'jet' ? SPAWN_SLOTS.jet : (SPAWN_SLOTS[team] || []);
    const defs = this.allDefs();
    const occ = this.occupancy();
    const spots = [];
    for (const id of Object.keys(defs)) {
      spots.push(defs[id].dock);
      if (occ[id] && occ[id].state) spots.push(occ[id].state);
      const parked = this.parkedFor(id);
      if (parked) spots.push(parked);
    }
    if (this.active) spots.push({ x: this.x, z: this.z });
    for (const s of slots) {
      if (!spots.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 5)) return s;
    }
    return null;
  }

  // Press F at a terminal: spawns one vehicle of its kind, if the limit allows it
  useTerminal(camPos, team) {
    if (!this.enabled || this.active) return;
    let term = null;
    let bestD = TERMINAL_REACH;
    for (const t of TERMINALS) {
      const d = Math.hypot(t.x - camPos.x, t.z - camPos.z);
      if (d < bestD) { bestD = d; term = t; }
    }
    if (!term) {
      this.deps.notify('Walk up to a terminal and press F.');
      return;
    }
    if (term.team && term.team !== team) {
      this.deps.notify('That terminal belongs to the other team.');
      return;
    }
    const now = performance.now();
    if (now < (this.terminalReady[term.id] || 0)) {
      this.deps.notify('The terminal is recharging.');
      return;
    }
    const slot = this.freeSlot(term.kind, term.team);
    if (!slot) {
      this.deps.notify('No free spot here. Wait for a vehicle to move.');
      return;
    }
    this.terminalReady[term.id] = now + TERMINAL_COOLDOWN;
    Promise.resolve(this.deps.spawnVehicle(term.kind, term.team, slot))
      .then((res) => {
        if (res && res.ok) {
          this.deps.notify(term.kind === 'jet' ? 'A new jet is ready in the hangar.' : 'A new garage car is ready in your garage.');
        } else {
          this.terminalReady[term.id] = 0;
          this.deps.notify((res && res.reason) || 'Could not spawn a vehicle.');
        }
      })
      .catch(() => {
        this.terminalReady[term.id] = 0;
        this.deps.notify('Could not spawn a vehicle.');
      });
  }

  // ---------- missiles (G, jet pilot only) ----------
  makeMissile() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 8),
      new THREE.MeshStandardMaterial({ color: 0xdfe6ef, roughness: 0.4 }));
    body.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 8),
      new THREE.MeshStandardMaterial({ color: 0xff4d4d, emissive: 0x551010 }));
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.9;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 8), new THREE.MeshBasicMaterial({ color: 0xffaa33 }));
    flame.rotation.x = Math.PI / 2;
    flame.position.z = 1.0;
    g.add(body, tip, flame);
    return g;
  }

  // Shows the missiles still on the wings and the dashboard lights for them
  syncMissiles() {
    this.missileLightMats.forEach((m, i) => m.color.set(i < this.missiles ? 0x7fffd4 : 0x1a2a2a));
    const visual = this.vehicleId && this.visuals[this.vehicleId];
    if (visual && visual.userData.pods) {
      visual.userData.pods.forEach((pod, i) => pod.parts.forEach((p) => { p.visible = i < this.missiles; }));
    }
  }

  fireMissile() {
    if (!this.active || this.seat !== 0 || this.kindOf(this.vehicleId) !== 'jet') return;
    const visual = this.visuals[this.vehicleId];
    if (!visual || !visual.userData.pods) return;
    if (this.missiles <= 0) {
      this.deps.notify('Out of missiles. Land to rearm.');
      return;
    }
    const now = performance.now();
    if (now < this.missileReady) return;
    this.missileReady = now + MISSILE_RELOAD;
    this.missiles -= 1;
    const pod = visual.userData.pods[this.missiles];
    this.syncMissiles();

    // Launch from the pod, straight along the nose
    visual.updateMatrixWorld(true);
    const start = visual.localToWorld(new THREE.Vector3(pod.x, pod.y, pod.z));
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(visual.quaternion);
    const group = this.makeMissile();
    group.quaternion.copy(visual.quaternion);
    group.position.copy(start);
    this.scene.add(group);
    this.missileShots.push({ group, pos: start.clone(), dir, life: MISSILE_LIFE });
  }

  // Blast: damages every pilot near the point through the normal hit system (unless hurtTargets is false)
  explode(at, hurtTargets = true, scale = 1) {
    if (hurtTargets) {
      for (const t of this.deps.getTargets()) {
        const c = new THREE.Vector3(t.pos.x, t.pos.y + 1, t.pos.z);
        if (c.distanceTo(at) <= MISSILE_RADIUS) this.deps.sendHit(t.id, MISSILE_DAMAGE, 'Missile');
      }
    }
    // Fireball: dark smoke, orange fire, a bright core and a shockwave ring on the ground
    const group = new THREE.Group();
    group.position.copy(at);
    const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x333842, transparent: true, opacity: 0.5, depthWrite: false }));
    const fire = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.8, depthWrite: false }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 1, depthWrite: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -at.y + 0.2;
    group.add(smoke, fire, core, ring);
    this.scene.add(group);
    this.fx.push({ group, life: EXPLOSION_TIME, max: EXPLOSION_TIME, scale });
    this.animateExplosion(this.fx[this.fx.length - 1]);
  }

  // Grows the fireball from 3 to 14 metres and fades it out
  animateExplosion(f) {
    const p = 1 - f.life / f.max;
    const R = (3 + 11 * Math.sqrt(p)) * (f.scale || 1);
    const [smoke, fire, core, ring] = f.group.children;
    smoke.scale.setScalar(R);
    smoke.material.opacity = 0.5 * (1 - p);
    fire.scale.setScalar(R * 0.75);
    fire.material.opacity = 0.8 * (1 - p);
    core.scale.setScalar(1 + R * 0.4 * (1 - p));
    core.material.opacity = 1 - p;
    ring.scale.setScalar(R * 1.3);
    ring.material.opacity = 0.9 * (1 - p);
  }

  // Moves the missiles in flight and the blasts; runs every frame in the dogfight server
  updateMissiles(delta) {
    const dt = Math.min(delta, 0.05);
    this.updateFires(dt);
    this.updateMarks();
    if (this.enabled) {
      this.updateStingerThreats();
      this.updateStingerShots(dt);
      const targets = this.deps.getTargets();
      for (let i = this.missileShots.length - 1; i >= 0; i--) {
        const m = this.missileShots[i];
        m.life -= dt;
        m.pos.addScaledVector(m.dir, MISSILE_SPEED * dt);
        m.group.position.copy(m.pos);
        let boom = m.life <= 0 || m.pos.y <= 0.2 || this.deps.isBlocked(m.pos.x, m.pos.z, m.pos.y) || this.inFire(m.pos);
        if (!boom) {
          for (const t of targets) {
            if (new THREE.Vector3(t.pos.x, t.pos.y + 1, t.pos.z).distanceTo(m.pos) < 2) { boom = true; break; }
          }
        }
        if (boom) {
          this.explode(m.pos.clone());
          if (m.pos.y < 4) this.missileFire(m.pos);
          this.scene.remove(m.group);
          this.missileShots.splice(i, 1);
        }
      }
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.group);
        this.fx.splice(i, 1);
      } else {
        this.animateExplosion(f);
      }
    }
  }

  clearMissiles() {
    for (const m of this.missileShots) this.scene.remove(m.group);
    for (const m of this.stingerShots) this.scene.remove(m.group);
    for (const f of this.fx) this.scene.remove(f.group);
    this.missileShots = [];
    this.stingerShots = [];
    this.fx = [];
  }

  // ---------- stingers (ground stations, one per garage) ----------
  ensureStingers() {
    if (this.stingerGroup) return;
    this.stingerGroup = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x20242e, roughness: 0.7 });
    for (const s of STINGERS) {
      const g = new THREE.Group();
      const accent = new THREE.MeshBasicMaterial({ color: TEAM_TRIM[s.team] });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 1.6), dark);
      base.position.y = 0.3;
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.6, 10), dark);
      tube.position.y = 1.1;
      tube.rotation.x = -0.5; // aimed up and out
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.62), accent);
      band.position.y = 0.66;
      g.add(base, tube, band);
      g.position.set(s.x, s.y, s.z);
      this.stingerGroup.add(g);
    }
    this.scene.add(this.stingerGroup);
  }

  destroyStingers() {
    if (this.stingerGroup) this.scene.remove(this.stingerGroup);
    this.stingerGroup = null;
  }

  // ---------- handheld stinger ----------
  // Take the stinger from your team's garage rack with T and carry it on foot. Hold left click on an
  // enemy jet in the crosshair for 2 s, release to fire. Press H at the rack to put it back. It is
  // lost if you die. Each player's stinger is shared as a record under stingers/{uid}.
  rackAt(camPos) {
    const team = this.deps.getTeam && this.deps.getTeam();
    const s = STINGERS.find((q) => q.team === team);
    return s && Math.hypot(camPos.x - s.x, camPos.z - s.z) <= 7 ? s : null;
  }

  myUid() {
    return this.deps.getUid ? this.deps.getUid() : null;
  }

  // True when the straight line from a to b is clear of structures
  lineClear(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      if (this.deps.isBlocked(a.x + dx * t, a.z + dz * t, a.y + dy * t)) return false;
    }
    return true;
  }

  // Position of a pilot's jet at pilot head height, or null when that pilot is gone
  pilotPos(id) {
    const p = this.deps.getPilots().find((q) => q.id === id && q.veh);
    return p ? new THREE.Vector3(p.veh.x, p.veh.y + 1, p.veh.z) : null;
  }

  // The enemy jet closest to the crosshair inside the cone, in range and in sight, or null
  stingerTargetIn(eye, fwd) {
    const me = this.deps.getTeam && this.deps.getTeam();
    let best = null;
    for (const p of this.deps.getPilots()) {
      if (!p.vehicle || !p.veh || p.team === me || this.kindOf(p.vehicle.id) !== 'jet') continue;
      const to = { x: p.veh.x, y: p.veh.y + 1, z: p.veh.z };
      const dx = to.x - eye.x;
      const dy = to.y - eye.y;
      const dz = to.z - eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1 || d > STINGER_RANGE) continue;
      const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d;
      if (dot < STATION_CONE) continue;
      if (!this.lineClear(eye, to)) continue;
      if (!best || dot > best.dot) best = { id: p.id, dot };
    }
    return best;
  }

  // H: take the stinger from the rack, or put it back on the rack
  toggleStinger(camPos) {
    if (!this.enabled) return false;
    if (this.active) {
      this.deps.notify('Get out of the vehicle first.');
      return false;
    }
    if (!this.rackAt(camPos)) {
      this.deps.notify('Walk up to your team\'s garage rack.');
      return false;
    }
    if (this.holding) {
      this.dropStinger();
      this.deps.notify('Stinger back on the rack.');
      return false;
    }
    this.holding = true;
    this.stingerHeld = false;
    this.stingerWasHeld = false;
    this.stingerLock = null;
    this.stingerPubAt = 0;
    this.ensureStingerHud();
    this.stingerHud.style.display = 'block';
    return true;
  }

  // Puts the stinger away: back on the rack, on death, or when leaving the dogfight
  dropStinger() {
    this.dismount(true);
    if (!this.holding) return;
    this.holding = false;
    this.stingerHeld = false;
    this.stingerWasHeld = false;
    this.stingerLock = null;
    if (this.deps.writeStinger) this.deps.writeStinger(null);
    if (this.stingerHud) this.stingerHud.style.display = 'none';
  }

  // Left mouse button state, from main.js
  setTrigger(down) {
    this.stingerHeld = !!down;
  }

  // Runs the carried stinger each frame: aim, lock on, fire on release
  updateStinger(delta, aim, eye) {
    if (!(this.holding || (this.roofSeat && this.roofSeat.kind === 'launcher')) || !this.enabled) return;
    const dt = Math.min(delta, 0.05);
    this.stingerCool = Math.max(0, this.stingerCool - dt);
    const cp = Math.cos(aim.pitch);
    const fwd = { x: -Math.sin(aim.yaw) * cp, y: Math.sin(aim.pitch), z: -Math.cos(aim.yaw) * cp };
    const lock = this.stingerLock;
    if (this.stingerHeld && this.stingerCool <= 0) {
      const hit = this.stingerTargetIn(eye, fwd);
      if (!hit) this.stingerLock = null;
      else if (!lock || lock.id !== hit.id) this.stingerLock = { id: hit.id, t: 0 };
      else lock.t = Math.min(STINGER_LOCK, lock.t + dt);
    } else {
      // Released: fire if the lock was complete and the stinger has cooled down
      if (!this.stingerHeld && this.stingerWasHeld && lock && lock.t >= STINGER_LOCK && this.stingerCool <= 0) {
        this.fireStinger(eye, fwd, lock.id);
      }
      this.stingerLock = null;
    }
    this.stingerWasHeld = this.stingerHeld;
    this.stingerPubAt -= dt;
    if (this.stingerPubAt <= 0) {
      this.stingerPubAt = 0.2;
      this.publishStinger(eye);
    }
    this.updateStingerHud();
  }

  fireStinger(eye, fwd, targetId) {
    this.stingerCool = this.roofSeat ? LAUNCHER_COOL : STINGER_COOL;
    if (this.roofSeat) this.roofSeat.fireAt = this.nowMs();
    const pos = new THREE.Vector3(eye.x, eye.y - 0.3, eye.z); // launched from the shoulder
    const tp = this.pilotPos(targetId);
    const dir = tp ? tp.clone().sub(pos).normalize() : new THREE.Vector3(fwd.x, fwd.y, fwd.z).normalize();
    const group = this.makeMissile();
    group.position.copy(pos);
    group.quaternion.setFromUnitVectors(FORWARD, dir);
    this.scene.add(group);
    this.stingerShots.push({ group, pos, dir, life: 8, target: targetId });
    this.stingerShot = Date.now() + Math.random();
    this.stingerShotTo = targetId;
    this.publishStinger(eye);
  }

  // Shares the carrier's state so the target jet sees the lock, the arrow and the shot
  publishStinger(eye) {
    if (!this.deps.writeStinger) return;
    const lock = this.stingerLock;
    const ratio = lock ? Math.min(1, lock.t / STINGER_LOCK) : 0;
    this.deps.writeStinger({
      team: this.deps.getTeam ? this.deps.getTeam() : null,
      x: eye.x,
      z: eye.z,
      lock: Math.round(ratio * 100) / 100,
      target: lock && ratio > 0 ? lock.id : null,
      shot: this.stingerShot,
      shotTo: this.stingerShotTo || null
    });
  }

  ensureStingerHud() {
    if (this.stingerHud) return;
    this.stingerHud = document.createElement('div');
    this.stingerHud.id = 'dog-stinger';
    this.stingerHud.style.cssText = 'position:fixed; left:50%; bottom:28px; transform:translateX(-50%); z-index:50; font-family:var(--font-display); color:#e6f7ff; background:rgba(5,10,20,0.7); border-radius:4px; padding:8px 16px; letter-spacing:2px; text-align:center; pointer-events:none; display:none;';
    document.body.appendChild(this.stingerHud);
  }

  updateStingerHud() {
    if (!this.stingerHud) return;
    const lock = this.stingerLock;
    const state = this.stingerCool > 0 ? `RELOADING ${this.stingerCool.toFixed(1)}s` : 'READY';
    const aim = lock
      ? `LOCK ${Math.round(Math.min(1, lock.t / STINGER_LOCK) * 100)}%`
      : 'HOLD LEFT CLICK ON AN ENEMY JET';
    this.stingerHud.textContent = `STINGER · ${state} · ${aim} · H TO RACK`;
  }

  // Target side: reads the stingers of the other team. Warns this client's jet about locks and shots.
  updateStingerThreats() {
    const now = performance.now();
    const recs = this.deps.getStingers ? this.deps.getStingers() : {};
    const me = this.deps.getTeam && this.deps.getTeam();
    const myId = this.myUid();
    const threats = [];
    for (const uid of Object.keys(recs)) {
      const rec = recs[uid];
      if (!rec || uid === myId || rec.team === me) continue;
      if (rec !== this.stingerRec[uid]) {
        this.stingerRec[uid] = rec;
        this.stingerSeen[uid] = now;
      }
      if (rec.shot !== undefined) {
        const seen = this.stingerShotNo[uid];
        if (seen === undefined) {
          this.stingerShotNo[uid] = rec.shot; // already there when we looked: not a new shot
        } else if (rec.shot !== seen) {
          this.stingerShotNo[uid] = rec.shot;
          if (rec.shotTo === myId) {
            this.incomingUntil = now + 3000;
            this.incomingFrom = { x: rec.x, z: rec.z };
          }
        }
      }
      const live = now - (this.stingerSeen[uid] || 0) < 1500;
      if (live && rec.target === myId && rec.lock > 0) {
        threats.push({ team: rec.team, x: rec.x, z: rec.z, lock: rec.lock });
      }
    }
    this.threats = threats;
  }

  // Moves the stinger missiles this client fired; they home on their target and hit it
  updateStingerShots(dt) {
    for (let i = this.stingerShots.length - 1; i >= 0; i--) {
      const m = this.stingerShots[i];
      m.life -= dt;
      const tp = this.pilotPos(m.target);
      if (tp) {
        const want = tp.clone().sub(m.pos).normalize();
        m.dir.lerp(want, Math.min(1, dt * 3)).normalize();
      }
      m.pos.addScaledVector(m.dir, STINGER_SPEED * dt);
      m.group.position.copy(m.pos);
      m.group.quaternion.setFromUnitVectors(FORWARD, m.dir);
      const hitIt = !!tp && tp.distanceTo(m.pos) < 3;
      const boom = hitIt || m.life <= 0 || m.pos.y <= 0.2 || this.deps.isBlocked(m.pos.x, m.pos.z, m.pos.y) || this.inFire(m.pos);
      if (boom) {
        if (hitIt) this.deps.sendHit(m.target, STINGER_DAMAGE, 'Stinger');
        this.explode(m.pos.clone(), false);
        this.scene.remove(m.group);
        this.stingerShots.splice(i, 1);
      }
    }
  }

  // The nearest thing to warn about: a stinger shot at this jet, or a lock on it
  alertTarget() {
    if (this.incomingUntil > performance.now() && this.incomingFrom) {
      return { x: this.incomingFrom.x, z: this.incomingFrom.z, text: 'INCOMING STINGER MISSILE' };
    }
    const t = this.threats[0];
    if (t) return { x: t.x, z: t.z, text: `STINGER LOCK ${Math.round(t.lock * 100)}% · ${t.team.toUpperCase()} GARAGE` };
    return null;
  }

  // ---------- sand buckets and fires ----------
  // Equip sand buckets from the hotbar, then press E near a fire to pour one out. E at your garage
  // takes another bucket (up to SAND_MAX) without equipping.
  useAction(camPos) {
    if (this.enabled && this.active && this.kindOf(this.vehicleId) === 'car') return this.toggleGunner(camPos);
    if (!this.enabled || this.active) return false;
    if (this.roofSeat) { this.dismount(false); return true; }
    if (this.climb) return true;
    const fire = this.nearestFire(camPos, 1);
    if (fire) {
      if (!(this.deps.isSandHeld && this.deps.isSandHeld())) {
        this.deps.notify('Equip sand buckets from the hotbar first (scroll, or I).');
        return true;
      }
      if (this.buckets <= 0) {
        this.deps.notify('No sand buckets. Take more from your garage.');
        return true;
      }
      this.buckets -= 1;
      this.pourT = POUR_TIME;
      if (this.deps.removeFire) this.deps.removeFire(fire.id);
      this.deps.notify('Fire put out.');
      return true;
    }
    if (this.rackAt(camPos)) {
      if (this.buckets >= SAND_MAX) {
        this.deps.notify('Your sand buckets are full.');
      } else {
        this.buckets += 1;
        this.deps.notify(`Sand bucket taken (${this.buckets}/${SAND_MAX}).`);
      }
      return true;
    }
    // Roof guns, then the garage ladder (E at the foot climbs, E at the top comes down)
    const m = this.mountNear(camPos);
    if (m) return this.mountOn(m);
    const lad = this.ladderNear(camPos);
    if (lad) { this.startClimb(lad.L, lad.up); return true; }
    return false;
  }

  // How big a fire is now: it starts at FIRE_START of its full size and spreads to full over FIRE_GROW seconds
  fireRadius(f, now) {
    const t = Math.max(0, (now - (f.at || now)) / 1000);
    const k = FIRE_START + (1 - FIRE_START) * Math.min(1, t / FIRE_GROW);
    return (f.r || FIRE_RADIUS) * k;
  }

  // The closest live fire that reaches a point on the ground (extra metres of reach), or null
  nearestFire(p, extra = 0) {
    const now = this.deps.now ? this.deps.now() : Date.now();
    const fires = this.deps.getFires ? this.deps.getFires() : {};
    let best = null;
    for (const id of Object.keys(fires)) {
      const f = fires[id];
      if (!f || f.until < now) continue;
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (d <= this.fireRadius(f, now) + extra && (!best || d < best.d)) best = { id, d };
    }
    return best;
  }

  // True when a point (missile, shot) is low enough and inside a fire, so it is knocked out
  inFire(p) {
    if (p.y > 5) return false;
    return !!this.nearestFire({ x: p.x, z: p.z }, 0);
  }

  // A hard crash: a blast that hurts people close by, and a fire on the ground. Bigger hits make a
  // bigger blast and fire. Hits below CRASH_FIRE leave no blast and no fire.
  crashBlast(p, hit) {
    const k = Math.max(0, Math.min(1, (hit - CRASH_FIRE) / (CRASH_KILL - CRASH_FIRE)));
    const at = new THREE.Vector3(p.x, p.y + 1, p.z);
    this.explode(at, false, CRASH_SCALE * (0.6 + 0.4 * k));
    const radius = CRASH_RADIUS * (0.6 + 0.4 * k);
    const dmg = CRASH_DAMAGE * (0.5 + 0.5 * k);
    for (const t of this.deps.getTargets()) {
      const c = new THREE.Vector3(t.pos.x, t.pos.y + 1, t.pos.z);
      if (c.distanceTo(at) <= radius) this.deps.sendHit(t.id, dmg, 'Crash');
    }
    if (this.deps.addFire) {
      const now = this.deps.now();
      const key = this.deps.addFire({ x: p.x, z: p.z, r: 4 + 6 * k, at: now, until: now + FIRE_TIME * 1000 });
      if (key && this.deps.removeFire) {
        setTimeout(() => this.deps.removeFire(key), FIRE_TIME * 1000 + 500);
      }
    }
  }

  makeFire() {
    const group = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 24),
      new THREE.MeshBasicMaterial({ color: 0x1a0d05, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.05;
    group.add(ground);
    const flame = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      group.add(new THREE.Mesh(new THREE.ConeGeometry(1.6, 4, 8), flame));
    }
    this.scene.add(group);
    return group;
  }

  // Draws the shared fires as they spread, and hurts this client's player while standing in one
  // (much less in a vehicle)
  updateFires(dt) {
    const now = this.deps.now ? this.deps.now() : Date.now();
    const fires = this.deps.getFires ? this.deps.getFires() : {};
    for (const id of Object.keys(this.fireMeshes)) {
      if (!fires[id] || fires[id].until < now) {
        this.scene.remove(this.fireMeshes[id]);
        delete this.fireMeshes[id];
      }
    }
    for (const id of Object.keys(fires)) {
      const f = fires[id];
      if (!f || f.until < now) continue;
      if (!this.fireMeshes[id]) this.fireMeshes[id] = this.makeFire();
      const r = this.fireRadius(f, now);
      const g = this.fireMeshes[id];
      g.position.set(f.x, 0, f.z);
      g.children[0].scale.setScalar(r);
      g.children.forEach((c, i) => {
        if (i === 0) return;
        const a = ((i - 1) / 7) * Math.PI * 2;
        c.position.set(Math.cos(a) * r * 0.5, 2, Math.sin(a) * r * 0.5);
        c.scale.y = 0.7 + 0.5 * Math.abs(Math.sin(now * 0.006 + i));
      });
    }
    const cam = this.deps.camera.position;
    if (cam.y > 4) return;
    for (const id of Object.keys(fires)) {
      const f = fires[id];
      if (!f || f.until < now) continue;
      if (Math.hypot(cam.x - f.x, cam.z - f.z) <= this.fireRadius(f, now)) {
        if (this.deps.hurt) this.deps.hurt(FIRE_DPS * dt * (this.active ? FIRE_VEHICLE_SCALE : 1));
        break;
      }
    }
    this.updatePour(dt);
  }

  clearFires() {
    for (const id of Object.keys(this.fireMeshes)) this.scene.remove(this.fireMeshes[id]);
    this.fireMeshes = {};
  }

  // A missile that lands on the ground starts a small fire
  missileFire(p) {
    if (!this.deps.addFire) return;
    const now = this.deps.now();
    const key = this.deps.addFire({ x: p.x, z: p.z, r: 3, at: now, until: now + MISSILE_FIRE_TIME * 1000 });
    if (key && this.deps.removeFire) setTimeout(() => this.deps.removeFire(key), MISSILE_FIRE_TIME * 1000 + 500);
  }

  // The sand bucket held in front of the camera. Pouring tilts it and runs a stream down.
  ensureSandMesh() {
    if (this.sandMesh) return;
    const g = new THREE.Group();
    const bucket = new THREE.MeshStandardMaterial({ color: 0x8a7d5f, roughness: 0.8 });
    const sand = new THREE.MeshStandardMaterial({ color: 0xd8b87a, roughness: 1 });
    const pivot = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.2, 14), bucket);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 14), sand);
    top.position.y = 0.09;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 6, 16, Math.PI), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    handle.position.y = 0.1;
    handle.rotation.z = Math.PI;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6),
      new THREE.MeshBasicMaterial({ color: 0xd8b87a, transparent: true, opacity: 0.85 }));
    stream.position.set(0.12, -0.5, 0);
    stream.visible = false;
    pivot.add(body, top, handle, stream);
    g.add(pivot);
    g.position.set(0.25, -0.25, -0.5);
    this.deps.camera.add(g);
    g.visible = false;
    this.sandMesh = g;
    this.sandPivot = pivot;
    this.sandStream = stream;
  }

  updatePour(dt) {
    const held = !!(this.deps.isSandHeld && this.deps.isSandHeld()) && this.enabled && !this.active;
    if (held) this.ensureSandMesh();
    if (!this.sandMesh) return;
    this.sandMesh.visible = held;
    this.pourT = Math.max(0, this.pourT - dt);
    const pouring = this.pourT > 0;
    const p = pouring ? 1 - this.pourT / POUR_TIME : 0;
    this.sandPivot.rotation.z = pouring ? -Math.sin(p * Math.PI) * 1.5 : 0;
    this.sandStream.visible = pouring;
  }

  // HUD markers for your missiles in flight: a diamond on screen, or a warning at the bottom if behind
  updateMarks() {
    const cam = this.deps.camera;
    const shots = this.active && this.enabled ? this.missileShots : [];
    while (this.missileMarks.length < shots.length) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed; z-index:50; font-family:var(--font-display); font-size:0.7rem; letter-spacing:1px; color:#ffd27a; text-shadow:0 0 6px #ff9a1a; pointer-events:none; transform:translate(-50%,-50%); display:none;';
      document.body.appendChild(el);
      this.missileMarks.push(el);
    }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    for (let i = 0; i < this.missileMarks.length; i++) {
      const el = this.missileMarks[i];
      const m = shots[i];
      if (!m) {
        el.style.display = 'none';
        continue;
      }
      const d = Math.round(m.pos.distanceTo(cam.position));
      const front = m.pos.clone().sub(cam.position).dot(fwd) > 0;
      if (front) {
        const v = m.pos.clone().project(cam);
        el.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
        el.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
        el.textContent = `◆ MISSILE ${d}m`;
      } else {
        el.style.left = '50%';
        el.style.top = `${innerHeight - 90}px`;
        el.textContent = `▼ MISSILE BEHIND ${d}m`;
      }
      el.style.display = 'block';
    }
  }

  // ---------- boarding ----------
  // Nearest vehicle you may use, within 6 metres
  nearestVehicle(px, pz, team) {
    const occ = this.occupancy();
    const defs = this.allDefs();
    let best = null;
    let bestD = 6;
    for (const id of Object.keys(defs)) {
      const def = defs[id];
      if (def.team && def.team !== team) continue; // the other team's garage car is off limits
      const pk = this.parkedFor(id);
      if (pk && pk.runaway) continue; // a jet with no pilot, going down
      const o = occ[id];
      // Where it is now: a pilot's position, else where it was left, else its dock
      const st = (o && o.state) || this.parkedFor(id) || def.dock;
      const d = Math.hypot(st.x - px, st.z - pz);
      if (d < bestD) { bestD = d; best = { id, occ: o, st }; }
    }
    return best;
  }

  toggleBoard(camPos, team) {
    if (!this.enabled) return false;
    if (this.chute) { this.toggleCanopy(); return false; }
    if (this.holding) {
      this.deps.notify('Put the stinger back on the rack (H) first.');
      return false;
    }
    if (this.deps.isSandHeld && this.deps.isSandHeld()) {
      this.deps.notify('Put the sand buckets away first (scroll to a weapon).');
      return false;
    }
    if (this.active) {
      // V in a jet in the air bails out; on the ground it gets out as before
      const flying = this.kindOf(this.vehicleId) === 'jet' && this.seat === 0 && this.y > 0.6;
      if (flying) this.bailOut(); else this.exit();
      return false;
    }
    const near = this.nearestVehicle(camPos.x, camPos.z, team);
    if (!near) {
      this.deps.notify('No vehicle close enough. Walk up to a jet or your team\'s garage car.');
      return false;
    }
    const used = near.occ ? near.occ.seats : new Set();
    let seat = -1;
    for (let i = 0; i < this.defOf(near.id).seats; i++) {
      if (!used.has(i)) { seat = i; break; }
    }
    if (seat < 0) {
      this.deps.notify('That vehicle is full.');
      return false;
    }
    this.board(near.id, seat, near.st);
    return true;
  }

  board(id, seat, st) {
    const kind = this.kindOf(id);
    this.active = true;
    this.vehicleId = id;
    this.seat = seat;
    this.slide = 0;
    this.gunner = false;
    this.showCockpit(kind);
    this.x = st.x; this.y = st.y; this.z = st.z;
    this.safe = { x: st.x, y: st.y, z: st.z };
    this.hYaw = st.hYaw || 0;
    this.hPitch = 0;
    this.tYaw = 0;
    this.speed = 0;
    if (kind === 'jet' && seat === 0) this.fuel = JET_FUEL_MAX;
    if (kind === 'jet') {
      this.missiles = MISSILE_COUNT;
      this.missileReady = 0;
      this.syncMissiles();
    }
    this.setHud(true);
  }

  exit() {
    const kind = this.kindOf(this.vehicleId);
    const flying = kind === 'jet' && this.seat === 0 && this.y > 0.6;
    if (this.speed > 3 || flying) {
      this.deps.notify('Slow down and land before getting out.');
      return;
    }
    const side = kind === 'jet' ? 3.5 : 2.8;
    let ex = this.x + side;
    if (this.deps.isBlocked(ex, this.z, this.y)) ex = this.x - side;
    this.deps.onExit({ x: ex, y: this.y, z: this.z });
    this.forceExit();
  }

  // Leaves the vehicle where it stands, so it stays there for everyone (not back at its dock)
  parkHere() {
    if (!this.active || this.seat !== 0 || !this.defOf(this.vehicleId)) return;
    const st = { x: this.x, y: this.y, z: this.z, hYaw: this.hYaw, hPitch: this.hPitch, tYaw: this.tYaw };
    this.parkedLocal[this.vehicleId] = st;
    if (this.deps.park) this.deps.park(this.vehicleId, st);
  }

  // Where an empty vehicle was left: the shared record first, then this client's copy
  parkedFor(id) {
    const shared = this.deps.getParked ? this.deps.getParked() : {};
    return shared[id] || this.parkedLocal[id] || null;
  }

  forceExit() {
    if (!this.active) return;
    this.gunner = false;
    this.parkHere();
    this.active = false;
    this.vehicleId = null;
    this.info = null;
    this.veh = null;
    this.setHud(false);
    this.showCockpit(null);
  }

  // ---------- movement ----------
  // Returns the camera for this frame, or null when not in a vehicle.
  // aim is the mouse look: { yaw, pitch }
  update(delta, input, aim) {
    if (this.active && !this.defOf(this.vehicleId)) {
      // The vehicle was removed (for example when a round restarts): step out where it stood
      this.deps.onExit({ x: this.x, y: 0, z: this.z });
      this.forceExit();
      this.deps.notify('That vehicle was removed.');
    }
    if (!this.active) {
      this.info = null;
      this.veh = null;
      return null;
    }
    const dt = Math.min(delta, 0.05);
    const id = this.vehicleId;
    const kind = this.kindOf(id);
    const pilot = this.seat === 0;

    if (kind === 'jet') {
      if (pilot) {
        this.hYaw = aim.yaw;
        this.hPitch = Math.max(-1.3, Math.min(1.3, aim.pitch));
        this.flyJet(dt, input);
        if (this.y <= 0.5 && this.missiles < MISSILE_COUNT) {
          this.missiles = MISSILE_COUNT;
          this.syncMissiles();
          this.deps.notify('Missiles rearmed.');
        }
      }
    } else if (pilot) {
      this.driveCar(dt, input);
      this.tYaw = aim.yaw - this.hYaw; // the turret follows the mouse
    } else {
      // Passengers ride along with the car
      const occ = this.occupancy()[id];
      if (occ && occ.state) {
        this.x = occ.state.x; this.y = occ.state.y; this.z = occ.state.z;
        this.hYaw = occ.state.hYaw || 0;
      }
    }

    if (this.gunner && !pilot) this.stepGunner(dt, aim);
    this.info = { id, seat: this.seat, gunner: !!this.gunner };
    this.veh = {
      x: round2(this.x), y: round2(this.y), z: round2(this.z),
      hYaw: round2(this.hYaw), hPitch: round2(this.hPitch),
      tYaw: round2(this.tYaw), fuel: Math.round(this.fuel)
    };
    this.updateHud();

    // Camera
    if (!THIRD_PERSON) {
      if (kind === 'jet') return { x: this.x, y: this.y + JET_EYE, z: this.z, yaw: this.hYaw, pitch: this.hPitch };
      if (pilot) return { x: this.x, y: this.y + CAR_EYE, z: this.z, yaw: aim.yaw, pitch: aim.pitch };
      const off = SEAT_OFFSETS[this.seat] || [0, 0];
      return { x: this.x + off[0], y: this.y + CAR_EYE - 0.3, z: this.z + off[1], yaw: aim.yaw, pitch: aim.pitch };
    }
    // Third person: the camera sits behind the vehicle, along the way the pilot is looking
    const a = kind === 'jet' && pilot ? { yaw: this.hYaw, pitch: this.hPitch } : aim;
    const dist = kind === 'jet' ? 22 : 9;
    const cp = Math.cos(a.pitch);
    const fx = -Math.sin(a.yaw) * cp, fy = Math.sin(a.pitch), fz = -Math.cos(a.yaw) * cp;
    return {
      x: this.x - fx * dist,
      y: Math.max(this.y + 1, this.y + 3 - fy * dist),
      z: this.z - fz * dist,
      yaw: a.yaw,
      pitch: a.pitch
    };
  }

  // True when the jet's body (nose, tail and wing tips) would be inside a structure at (x, y, z).
  // The body zone is the jet's height above the feet, and the feet never go below the floor top.
  hitsStructure(x, y, z) {
    const feet = Math.max(y - 0.8, 0.5);
    const fx = -Math.sin(this.hYaw), fz = -Math.cos(this.hYaw);   // forward
    const rx = Math.cos(this.hYaw), rz = -Math.sin(this.hYaw);    // right
    const pts = [
      [x, z],
      [x + fx * 4, z + fz * 4],          // nose
      [x - fx * 3.5, z - fz * 3.5],      // tail
      [x - rx * 4.5, z - rz * 4.5],      // left wing tip
      [x + rx * 4.5, z + rz * 4.5]       // right wing tip
    ];
    return pts.some(([px, pz]) => this.deps.isBlocked(px, pz, feet));
  }

  // True when another jet's body would overlap this jet at (x, y, z). Uses the other pilots' shared positions.
  hitsJet(x, y, z) {
    return this.deps.getPilots().some((p) => {
      if (!p.vehicle || !p.veh || this.kindOf(p.vehicle.id) !== 'jet') return false;
      const dx = p.veh.x - x;
      const dz = p.veh.z - z;
      const dy = p.veh.y - y;
      return Math.hypot(dx, dz) < 6 && Math.abs(dy) < 3;
    });
  }

  // The jet stops dead and the pilot takes a crash hit (at most one a second)
  // Hitting something. Light bumps do nothing. Harder hits cause a blast and a fire, and at
  // CRASH_KILL and above the pilot dies. The jet bounces back to where it was last clear.
  crash() {
    const hit = this.speed;
    const clear = this.safe || { x: this.x, y: this.y, z: this.z };
    const now = performance.now();
    if (hit >= CRASH_LIGHT && now - (this.lastCrash || 0) > 3000) {
      this.lastCrash = now;
      if (hit >= CRASH_KILL) {
        this.deps.notify('Crashed at full speed!');
        if (this.deps.hurt) this.deps.hurt(1e6);
      } else {
        this.deps.notify('Crashed into a structure!');
        if (this.deps.hurt) this.deps.hurt(CRASH_SELF * (hit / CRASH_KILL));
      }
      if (hit >= CRASH_FIRE) this.crashBlast(clear, hit);
    }
    this.x = clear.x; this.y = clear.y; this.z = clear.z;
    this.speed = Math.max(25, hit * 0.5);
  }

  flyJet(dt, input) {
    // Throttle burns fuel. With no fuel the engine is off and the jet glides down.
    if (input.forward && this.fuel > 0) {
      this.speed = Math.min(JET_MAX_SPEED, this.speed + JET_ACCEL * dt);
      this.fuel = Math.max(0, this.fuel - 1.2 * dt);
    } else if (input.back) {
      this.speed = Math.max(0, this.speed - 45 * dt);
    } else {
      this.speed = Math.max(0, this.speed - 6 * dt);
      this.fuel = Math.max(0, this.fuel - 0.2 * dt);
    }

    const cp = Math.cos(this.hPitch);
    const nx = this.x - Math.sin(this.hYaw) * cp * this.speed * dt;
    const ny = this.y + Math.sin(this.hPitch) * this.speed * dt;
    const nz = this.z - Math.cos(this.hYaw) * cp * this.speed * dt;
    if (this.hitsStructure(nx, ny, nz) || this.hitsJet(nx, ny, nz)) {
      this.crash();
    } else {
      this.x = nx; this.y = ny; this.z = nz;
      this.safe = { x: nx, y: ny, z: nz }; // last spot clear of everything, where a crash bounces back to
    }

    // Below stall speed the jet drops
    if (this.speed < 22) this.y -= (22 - this.speed) * 1.2 * dt;
    if (this.y > JET_CEILING) this.y = JET_CEILING;
    if (this.y <= 0) {
      this.y = 0;
      this.speed = Math.min(this.speed, 12); // landing slows the jet
    }
  }

  // The garage car. Turning at speed pushes it sideways; the tyres pull it back. Space (the handbrake)
  // cuts the grip and slows it, so a turn at speed becomes a drift.
  driveCar(dt, input) {
    const braking = !!input.handbrake;
    if (input.forward && !input.back) this.speed = Math.min(CAR_MAX, this.speed + 12 * dt);
    else if (input.back) this.speed = Math.max(-CAR_REVERSE, this.speed - 14 * dt);
    else if (this.speed > 0) this.speed = Math.max(0, this.speed - 6 * dt);
    else this.speed = Math.min(0, this.speed + 6 * dt);
    if (braking && this.speed !== 0) {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 10 * dt);
    }

    const steer = Number(input.left) - Number(input.right);
    if (Math.abs(this.speed) > 0.5) this.hYaw += steer * (braking ? 2.2 : 1.6) * dt;

    // Sideways slide (positive is to the right of the car): turning builds it, grip removes it
    this.slide += steer * this.speed * (braking ? 0.5 : 0.15) * dt;
    this.slide *= Math.exp(-(braking ? 1.2 : 6) * dt);
    const cap = Math.abs(this.speed) * 0.9 + 2;
    this.slide = Math.max(-cap, Math.min(cap, this.slide));

    const fx = -Math.sin(this.hYaw), fz = -Math.cos(this.hYaw);
    const rx = Math.cos(this.hYaw), rz = -Math.sin(this.hYaw);
    const nx = this.x + (fx * this.speed + rx * this.slide) * dt;
    const nz = this.z + (fz * this.speed + rz * this.slide) * dt;
    if (!this.deps.isBlocked(nx, nz, this.y)) {
      this.x = nx;
      this.z = nz;
      this.runOver();
    } else {
      this.speed = 0;
      this.slide = 0;
    }
  }

  // A garage car hits people it drives into. Fast enough is a splat, and each person is hit at most once a second.
  runOver() {
    if (Math.abs(this.speed) < 6) return;
    const now = this.nowMs();
    const inJet = new Set(this.deps.getPilots().filter((p) => p.vehicle && p.veh).map((p) => p.id));
    for (const t of this.deps.getTargets()) {
      if (inJet.has(t.id)) continue;
      if (Math.hypot(t.pos.x - this.x, t.pos.z - this.z) > 2.6 || Math.abs(t.pos.y - this.y) > 2) continue;
      if (now - (this.hitCool[t.id] || 0) < 1000) continue;
      this.hitCool[t.id] = now;
      this.deps.sendHit(t.id, Math.abs(this.speed) >= 12 ? 300 : 100, 'Run over');
    }
  }

  // ---------- bail-out, parachute, garage ladders and roof guns ----------
  nowMs() {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  // V in a jet in the air: the pilot bails out. The jet keeps going nose-down with nobody flying it.
  bailOut() {
    if (!this.active || this.seat !== 0) return false;
    if (this.y < BAIL_MIN) {
      this.deps.notify(`Too low to bail out. You need ${BAIL_MIN} m.`);
      return false;
    }
    this.runaway = { id: this.vehicleId, x: this.x, y: this.y, z: this.z, yaw: this.hYaw, speed: Math.max(40, this.speed), pubAt: 0 };
    this.publishRunaway();
    this.chute = { x: this.x, y: this.y, z: this.z, open: true };
    this.chuteMesh = makeCanopy();
    this.chuteMesh.position.set(this.x, this.y + 3.2, this.z);
    this.scene.add(this.chuteMesh);
    this.active = false;
    this.vehicleId = null;
    this.info = null;
    this.veh = null;
    this.setHud(false);
    this.showCockpit(null);
    this.deps.notify('Bailed out. A and D steer, W and S glide. V closes the canopy to dive faster.');
    return true;
  }

  // The jet with no pilot: flies on nose-down and crashes when it hits the ground or a structure
  stepRunaway(dt) {
    const r = this.runaway;
    if (!r) return;
    r.speed = Math.max(40, r.speed - 2 * dt);
    const cp = Math.cos(RUNAWAY_PITCH);
    const nx = r.x - Math.sin(r.yaw) * cp * r.speed * dt;
    const ny = r.y + Math.sin(RUNAWAY_PITCH) * r.speed * dt;
    const nz = r.z - Math.cos(r.yaw) * cp * r.speed * dt;
    if (ny <= 0 || this.hitsStructure(nx, ny, nz)) {
      this.crashBlast({ x: r.x, y: 0, z: r.z }, r.speed);
      if (this.deps.unpark) this.deps.unpark(r.id);
      this.runaway = null;
      return;
    }
    r.x = nx; r.y = ny; r.z = nz;
    r.pubAt -= dt;
    if (r.pubAt <= 0) {
      r.pubAt = 0.2;
      this.publishRunaway();
    }
  }

  publishRunaway() {
    const r = this.runaway;
    if (!r || !this.deps.park) return;
    this.deps.park(r.id, { x: r.x, y: r.y, z: r.z, hYaw: r.yaw, hPitch: RUNAWAY_PITCH, tYaw: 0, runaway: true });
  }

  // The parachute: W and S glide along the view, A and D steer sideways, it sinks at CHUTE_FALL
  stepChute(dt, input, aim) {
    const c = this.chute;
    const fx = -Math.sin(aim.yaw), fz = -Math.cos(aim.yaw);
    const rx = Math.cos(aim.yaw), rz = -Math.sin(aim.yaw);
    // Canopy open: a slow glide you can steer. Canopy closed: a fast dive, no steering.
    const glide = c.open ? (input.forward ? 4 : 0) - (input.back ? 2 : 0) : 0;
    const side = c.open ? (input.right ? 3 : 0) - (input.left ? 3 : 0) : 0;
    c.x += (fx * glide + rx * side) * dt;
    c.z += (fz * glide + rz * side) * dt;
    c.y -= (c.open ? CHUTE_OPEN_FALL : CHUTE_FREE_FALL) * dt;
    if (c.y <= 0) {
      this.endChute();
      this.deps.onExit({ x: c.x, y: 0, z: c.z });
      this.deps.notify('Landed.');
      return null;
    }
    if (this.chuteMesh) {
      this.chuteMesh.position.set(c.x, c.y + 3.2, c.z);
      this.chuteMesh.visible = c.open;
    }
    return { x: c.x, y: c.y + 1.6, z: c.z, yaw: aim.yaw, pitch: aim.pitch };
  }

  // V while under the chute: open or close the canopy
  toggleCanopy() {
    if (!this.chute) return;
    this.chute.open = !this.chute.open;
    this.deps.notify(this.chute.open ? 'Canopy open: slow glide.' : 'Canopy closed: diving fast.');
  }

  endChute() {
    this.chute = null;
    if (this.chuteMesh) this.scene.remove(this.chuteMesh);
    this.chuteMesh = null;
  }

  // Ladders: anyone can climb a garage ladder. E at the foot goes up, E near the top comes down.
  ladderNear(camPos) {
    for (const g of GARAGES) {
      const L = ladderOf(g);
      if (camPos.y < ROOF_Y - 1 && Math.hypot(camPos.x - L.footX, camPos.z - L.z) <= 2.5) return { L, up: true };
      if (camPos.y > ROOF_Y - 1 && Math.hypot(camPos.x - L.roofX, camPos.z - L.z) <= 3) return { L, up: false };
    }
    return null;
  }

  startClimb(L, up) {
    this.climb = { L, up, t: 0 };
    this.deps.notify(up ? 'Climbing the garage ladder...' : 'Climbing down...');
  }

  stepClimb(dt, aim) {
    const c = this.climb;
    c.t += dt;
    const p = Math.min(1, c.t / LADDER_TIME);
    const f = ladderPoint(c.L, c.up ? p : 1 - p);
    if (p >= 1) {
      this.climb = null;
      this.deps.onExit(f);
      return null;
    }
    return { x: f.x, y: f.y + 1.6, z: f.z, yaw: aim.yaw, pitch: aim.pitch };
  }

  // Roof guns: your team's only. Stand within reach of the gun and press E to man it.
  mountNear(camPos) {
    const team = this.deps.getTeam && this.deps.getTeam();
    let best = null;
    let bestD = 2.2;
    for (const m of MOUNTS) {
      if (m.team !== team) continue;
      if (camPos.y < ROOF_Y - 0.5 || camPos.y > ROOF_Y + 3) continue;
      const d = Math.hypot(camPos.x - m.x, camPos.z - m.z);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  // Someone else on this gun, as shared by the other players
  occupied(id) {
    const list = this.deps.getMountStates ? this.deps.getMountStates() : [];
    return list.some((q) => q.id === id);
  }

  mountOn(m) {
    if (this.holding) { this.deps.notify('Put the stinger back on the rack (H) first.'); return true; }
    if (this.deps.isSandHeld && this.deps.isSandHeld()) { this.deps.notify('Put the sand buckets away first (scroll to a weapon).'); return true; }
    if (this.occupied(m.id)) { this.deps.notify('Someone is already on that gun.'); return true; }
    const yaw = this.lastAim.yaw;
    // The seat is 1.4 m behind the gun, so the rider looks along it
    this.roofSeat = {
      id: m.id, kind: m.kind, x: m.x, y: m.y, z: m.z,
      sx: m.x + Math.sin(yaw) * 1.4, sz: m.z + Math.cos(yaw) * 1.4,
      yaw, pitch: this.lastAim.pitch, fireAt: 0, cool: 0
    };
    this.stingerHeld = false;
    this.stingerWasHeld = false;
    this.stingerLock = null;
    if (m.kind === 'launcher') {
      this.ensureStingerHud();
      this.stingerHud.style.display = 'block';
    }
    this.deps.notify(m.kind === 'launcher'
      ? 'Roof launcher: hold left click on an enemy jet to lock, release to fire. E to get off.'
      : 'Roof machine gun: hold left click to fire. E to get off.');
    return true;
  }

  // silent: leave the gun where it is without moving the rider (on death, or leaving the dogfight)
  dismount(silent) {
    const s = this.roofSeat;
    if (!s) return;
    this.roofSeat = null;
    this.stingerHeld = false;
    this.stingerWasHeld = false;
    this.stingerLock = null;
    if (s.kind === 'launcher') {
      if (this.deps.writeStinger) this.deps.writeStinger(null);
      if (this.stingerHud) this.stingerHud.style.display = 'none';
    }
    if (!silent && this.deps.onExit) this.deps.onExit({ x: s.sx, y: ROOF_Y, z: s.sz });
  }

  stepMount(dt, aim) {
    const s = this.roofSeat;
    s.yaw = aim.yaw;
    s.pitch = Math.max(-1.3, Math.min(1.3, aim.pitch));
    const eye = { x: s.sx, y: ROOF_Y + 1.6, z: s.sz };
    const a = { yaw: s.yaw, pitch: s.pitch };
    if (s.kind === 'launcher') {
      this.updateStinger(dt, a, eye);
    } else {
      s.cool = Math.max(0, s.cool - dt);
      if (this.stingerHeld && s.cool <= 0) {
        this.fireTurret(eye, aimDir(a));
        s.cool = TURRET_RATE;
      }
    }
    return { x: s.sx, y: ROOF_Y + 1.6, z: s.sz, yaw: s.yaw, pitch: s.pitch };
  }

  // Hitscan along the gun's aim: the nearest enemy pilot or foot player in the line of fire
  fireTurret(eye, fwd) {
    const me = this.deps.getTeam && this.deps.getTeam();
    const cands = [];
    const inJet = new Set();
    for (const p of this.deps.getPilots()) {
      if (!p.vehicle || !p.veh) continue;
      inJet.add(p.id);
      if (p.team !== me) cands.push({ id: p.id, c: { x: p.veh.x, y: p.veh.y + 1, z: p.veh.z }, r: 4 });
    }
    for (const t of this.deps.getTargets()) {
      if (inJet.has(t.id)) continue;
      cands.push({ id: t.id, c: { x: t.pos.x, y: t.pos.y + 1, z: t.pos.z }, r: 1 });
    }
    let best = null;
    for (const t of cands) {
      const dx = t.c.x - eye.x, dy = t.c.y - eye.y, dz = t.c.z - eye.z;
      const along = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (along < 1 || along > TURRET_RANGE || (best && along >= best.along)) continue;
      const px = dx - fwd.x * along, py = dy - fwd.y * along, pz = dz - fwd.z * along;
      if (Math.hypot(px, py, pz) > t.r) continue;
      if (!this.lineClear(eye, t.c)) continue;
      best = { id: t.id, along };
    }
    if (best && this.deps.sendHit) this.deps.sendHit(best.id, TURRET_DAMAGE, 'Turret');
    if (this.roofSeat) this.roofSeat.fireAt = this.nowMs();
  }

  // What this client shares about its rider on a gun, read by the other players
  netState() {
    const s = this.roofSeat;
    return {
      chute: this.chute ? (this.chute.open ? 'open' : 'free') : null,
      mount: s ? { id: s.id, yaw: r2(s.yaw), pitch: r2(s.pitch), fireAt: s.fireAt || 0 } : null
    };
  }

  // Runs every frame in the dogfight: the unpiloted jets, and the guns' aim for everyone
  updateRoof(delta, aim) {
    const dt = Math.min(delta, 0.05);
    this.lastAim = aim;
    this.stepRunaway(dt);
    this.updateMounts(dt);
  }

  updateMounts(dt) {
    if (!this.enabled) return;
    if (!this.roofGroup) this.ensureRoofKit();
    const remote = this.deps.getMountStates ? this.deps.getMountStates() : [];
    const now = this.nowMs();
    for (const m of this.mountMeshes) {
      let yaw = 0;
      let pitch = m.def.kind === 'launcher' ? 0.35 : 0;
      let fireAt = 0;
      if (this.roofSeat && this.roofSeat.id === m.def.id) {
        yaw = this.roofSeat.yaw;
        pitch = this.roofSeat.pitch;
        fireAt = this.roofSeat.fireAt;
      } else {
        const r = remote.find((q) => q.id === m.def.id);
        if (r) { yaw = r.yaw; pitch = r.pitch; fireAt = r.fireAt; }
      }
      const k = Math.min(1, dt * 12);
      m.yaw += Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw)) * k;
      m.pitch += (pitch - m.pitch) * k;
      m.head.rotation.set(m.pitch, m.yaw, 0, 'YXZ');
      m.flash.visible = fireAt > 0 && now - fireAt < 150;
    }
  }

  ensureRoofKit() {
    if (this.roofGroup) return;
    this.roofGroup = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a404c, roughness: 0.6, metalness: 0.4 });
    const rail = new THREE.BoxGeometry(0.1, ROOF_Y, 0.1);
    const rung = new THREE.BoxGeometry(0.08, 0.08, 0.7);
    for (const g of GARAGES) {
      const L = ladderOf(g);
      for (const dz of [-0.3, 0.3]) {
        const r = new THREE.Mesh(rail, steel);
        r.position.set(L.ladderX, ROOF_Y / 2, L.z + dz);
        this.roofGroup.add(r);
      }
      for (let y = 0.5; y < ROOF_Y; y += 0.5) {
        const r = new THREE.Mesh(rung, steel);
        r.position.set(L.ladderX, y, L.z);
        this.roofGroup.add(r);
      }
    }
    this.mountMeshes = MOUNTS.map((def) => this.makeMount(def, steel));
    this.scene.add(this.roofGroup);
  }

  makeMount(def, steel) {
    const g = new THREE.Group();
    const accent = new THREE.MeshBasicMaterial({ color: TEAM_TRIM[def.team] });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.8, 12), steel);
    base.position.y = 0.4;
    const head = new THREE.Group();
    head.position.y = 1.0;
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    flash.visible = false;
    if (def.kind === 'mg') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.9), steel);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), steel);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = -1.2;
      flash.position.z = -2.05;
      head.add(body, barrel, flash);
    } else {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.0, 10), steel);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = -1.0;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), accent);
      band.position.y = 0.0;
      flash.position.z = -2.1;
      head.add(tube, band, flash);
    }
    g.add(base, head);
    g.position.set(def.x, def.y, def.z);
    this.roofGroup.add(g);
    return { def, head, flash, yaw: 0, pitch: 0 };
  }

  destroyRoofKit() {
    if (this.roofGroup) this.scene.remove(this.roofGroup);
    this.roofGroup = null;
    this.mountMeshes = null;
  }

  // The camera is taken over by the parachute, the ladder or a roof gun
  outdoorActive() {
    return !!(this.chute || this.climb || this.roofSeat);
  }

  updateOutdoor(delta, input, aim) {
    const dt = Math.min(delta, 0.05);
    if (this.chute) return this.stepChute(dt, input, aim);
    if (this.climb) return this.stepClimb(dt, aim);
    if (this.roofSeat) return this.stepMount(dt, aim);
    return null;
  }

  // E in the garage car: a passenger takes the turret at the back, or gets off it
  toggleGunner(camPos) {
    if (this.gunner) {
      this.gunner = false;
      this.stingerHeld = false;
      this.deps.notify('Off the gun.');
      return true;
    }
    if (this.seat === 0) {
      this.deps.notify('The driver drives. A passenger can take the gun.');
      return true;
    }
    const tx = this.x + Math.sin(this.hYaw) * 0.7;
    const tz = this.z + Math.cos(this.hYaw) * 0.7;
    if (Math.hypot(camPos.x - tx, camPos.z - tz) > 3.5) {
      this.deps.notify('Walk to the gun on the back of the car.');
      return true;
    }
    const o = this.occupancy()[this.vehicleId];
    if (o && o.hasGunner) {
      this.deps.notify('Someone is already on the gun.');
      return true;
    }
    this.gunner = true;
    this.deps.notify('On the gun. Mouse aims, hold left click to fire, E to get off.');
    return true;
  }

  // A passenger on the car's turret: the mouse aims it and left click fires it
  stepGunner(dt, aim) {
    this.tYaw = aim.yaw - this.hYaw;
    this.gunCool = Math.max(0, this.gunCool - dt);
    if (this.stingerHeld && this.gunCool <= 0) {
      const eye = { x: this.x + Math.sin(this.hYaw) * 0.7, y: this.y + 1.6, z: this.z + Math.cos(this.hYaw) * 0.7 };
      this.fireTurret(eye, aimDir({ yaw: aim.yaw, pitch: aim.pitch }));
      this.gunCool = TURRET_RATE;
    }
  }

  // ---------- HUD ----------
  // Your team's colour, used for the HUD accents
  teamCss() {
    const team = this.deps.getTeam && this.deps.getTeam();
    return TEAM_CSS[team] || '#00f0ff';
  }

  // The panel (bottom left), the crosshair in the middle and the compass strip at the top
  setHud(on) {
    if (!this.hud) {
      this.hud = document.createElement('div');
      this.hud.id = 'dog-hud';
      this.hud.style.cssText = 'position:fixed; left:16px; bottom:120px; z-index:50; font-family:var(--font-display); color:#e6f7ff; min-width:250px; pointer-events:none; display:none;';
      document.body.appendChild(this.hud);

      this.reticle = document.createElement('div');
      this.reticle.id = 'dog-reticle';
      this.reticle.style.cssText = 'position:fixed; left:50%; top:50%; width:0; height:0; z-index:50; pointer-events:none; display:none;';
      document.body.appendChild(this.reticle);

      this.heading = document.createElement('div');
      this.heading.id = 'dog-heading';
      this.heading.style.cssText = 'position:fixed; top:112px; left:50%; transform:translateX(-50%); z-index:50; font-family:var(--font-display); color:#e6f7ff; background:rgba(5,10,20,0.6); border-radius:4px; padding:4px 14px; letter-spacing:3px; pointer-events:none; display:none;';
      document.body.appendChild(this.heading);

      this.warn = document.createElement('div');
      this.warn.id = 'dog-warn';
      this.warn.style.cssText = 'position:fixed; top:160px; left:50%; transform:translateX(-50%); z-index:51; font-family:var(--font-display); color:#fff; background:rgba(255,40,80,0.85); border-radius:4px; padding:6px 16px; letter-spacing:2px; font-size:0.85rem; box-shadow:0 0 18px rgba(255,40,80,0.7); pointer-events:none; display:none;';
      document.body.appendChild(this.warn);

      // Points from the crosshair towards whatever is threatening you (rotated each frame)
      this.arrow = document.createElement('div');
      this.arrow.id = 'dog-arrow';
      this.arrow.style.cssText = 'position:fixed; left:50%; top:50%; width:0; height:0; z-index:51; pointer-events:none; display:none;';
      this.arrow.innerHTML = '<div style="position:absolute; left:-14px; top:-330px; width:0; height:0; border-left:14px solid transparent; border-right:14px solid transparent; border-bottom:26px solid #ff4d6d; filter:drop-shadow(0 0 6px #ff4d6d);"></div>';
      document.body.appendChild(this.arrow);
    }
    const shown = on ? 'block' : 'none';
    this.hud.style.display = shown;
    this.reticle.style.display = shown;
    this.heading.style.display = shown;
    if (!on) {
      this.warn.style.display = 'none';
      this.arrow.style.display = 'none';
    }
    if (on) this.drawReticle();
  }

  drawReticle() {
    const c = this.teamCss();
    this.reticle.innerHTML = `
      <div style="position:absolute; left:-14px; top:-14px; width:28px; height:28px; border:2px solid ${c}; border-radius:50%; opacity:0.85; box-shadow:0 0 10px ${c};"></div>
      <div style="position:absolute; left:-1px; top:-24px; width:2px; height:8px; background:${c};"></div>
      <div style="position:absolute; left:-1px; top:16px; width:2px; height:8px; background:${c};"></div>
      <div style="position:absolute; left:-24px; top:-1px; width:8px; height:2px; background:${c};"></div>
      <div style="position:absolute; left:16px; top:-1px; width:8px; height:2px; background:${c};"></div>
      <div style="position:absolute; left:-2px; top:-2px; width:4px; height:4px; border-radius:50%; background:${c};"></div>`;
  }

  updateHud() {
    if (!this.hud || !this.active) return;
    const kind = this.kindOf(this.vehicleId);
    const c = this.teamCss();
    const teamName = (this.deps.getTeam && this.deps.getTeam()) ? this.deps.getTeam().toUpperCase() : 'NO TEAM';

    // A gauge: label, value and a glowing bar
    const bar = (label, pct, colour, value) => `
      <div style="display:flex; justify-content:space-between; font-size:0.7rem; letter-spacing:2px; color:#8aa; margin-top:6px;">
        <span>${label}</span><b style="color:#e6f7ff;">${value}</b></div>
      <div style="height:6px; background:#1b2433; border-radius:3px; margin-top:3px; overflow:hidden;">
        <div style="height:100%; width:${Math.max(0, Math.min(100, pct))}%; background:${colour}; box-shadow:0 0 8px ${colour};"></div></div>`;
    const panel = (body) => `<div style="background:linear-gradient(135deg, rgba(6,14,26,0.85), rgba(6,14,26,0.45)); border:1px solid ${c}; border-left:4px solid ${c}; border-radius:4px; padding:10px 14px; box-shadow:0 0 18px ${c}44;">${body}</div>`;

    if (kind === 'jet' && this.seat === 0) {
      const fuel = Math.round(this.fuel);
      const alt = Math.round(this.y);
      const pips = Array.from({ length: MISSILE_COUNT }, (_, i) =>
        `<span style="display:inline-block; width:14px; height:14px; margin-right:4px; border:1px solid ${c}; background:${i < this.missiles ? c : 'transparent'};"></span>`).join('');
      this.hud.innerHTML = panel(`
        <div style="font-size:0.75rem; letter-spacing:3px; color:${c};">JET · ${teamName}</div>
        ${bar('ALTITUDE', (this.y / JET_CEILING) * 100, '#7fffd4', `${alt} m`)}
        ${bar('SPEED', (this.speed / JET_MAX_SPEED) * 100, c, `${Math.round(this.speed)} m/s (dies above ${CRASH_KILL})`)}
        ${bar('FUEL', fuel, fuel < 20 ? '#ff4d6d' : '#00f0ff', `${fuel}%${fuel <= 0 ? ' OUT' : ''}`)}
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; font-size:0.7rem; letter-spacing:2px; color:#8aa;">
          <span>MISSILES ${pips}</span><span>G FIRE</span></div>
        <div style="font-size:0.65rem; color:#6b7a90; margin-top:6px;">V land and get out</div>`);
    } else if (kind === 'jet') {
      this.hud.innerHTML = panel(`
        <div style="font-size:0.75rem; letter-spacing:3px; color:${c};">JET PASSENGER · ${teamName}</div>
        <div style="font-size:0.65rem; color:#6b7a90; margin-top:6px;">V to get out when stopped</div>`);
    } else {
      const speedPct = (Math.abs(this.speed) / CAR_MAX) * 100;
      const body = this.seat === 0
        ? `<div style="font-size:0.75rem; letter-spacing:3px; color:${c};">GARAGE CAR · DRIVER · ${teamName}</div>
           ${bar('SPEED', speedPct, c, `${Math.round(Math.abs(this.speed) * 4)} km/h`)}
           <div style="font-size:0.65rem; color:#6b7a90; margin-top:6px;">Mouse aims the turret · V to get out when stopped</div>`
        : `<div style="font-size:0.75rem; letter-spacing:3px; color:${c};">GARAGE CAR · PASSENGER · ${teamName}</div>
           <div style="font-size:0.65rem; color:#6b7a90; margin-top:6px;">Left click to shoot · V to get out when stopped</div>`;
      this.hud.innerHTML = panel(body);
    }

    // Compass strip: 0 is north, turning clockwise with the vehicle
    const deg = Math.round((((360 - this.hYaw * 180 / Math.PI) % 360) + 360) % 360) % 360;
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    let marker = '';

    // Stinger warning: a banner, an arrow from the crosshair to the threat, and a red mark on the compass
    const alert = this.alertTarget();
    if (alert) {
      const dx = alert.x - this.x;
      const dz = alert.z - this.z;
      const fwd = dx * -Math.sin(this.hYaw) + dz * -Math.cos(this.hYaw);
      const lat = dx * Math.cos(this.hYaw) + dz * -Math.sin(this.hYaw); // positive = to the right
      const rel = Math.atan2(lat, fwd);
      const side = Math.abs(rel) < 0.2 ? 'AHEAD' : `${Math.round(Math.abs(rel) * 180 / Math.PI)}° ${rel > 0 ? 'RIGHT' : 'LEFT'}`;
      this.warn.style.display = 'block';
      this.warn.textContent = `⚠ ${alert.text} · ${side}`;
      this.arrow.style.display = 'block';
      this.arrow.style.transform = `rotate(${rel}rad)`;
      // Where it is on the compass: heading to the threat
      const toHeading = ((360 - Math.atan2(-dx, -dz) * 180 / Math.PI) % 360 + 360) % 360;
      marker = ` <span style="color:#ff4d6d;">▼ ${Math.round(toHeading)}°</span>`;
    } else {
      this.warn.style.display = 'none';
      this.arrow.style.display = 'none';
    }

    this.heading.innerHTML = `<span style="color:${c};">${names[Math.round(deg / 45) % 8]}</span> &nbsp;${String(deg).padStart(3, '0')}°${marker}`;
  }

  // Score, your team and round timer at the top of the screen (dogfight server only)
  setScoreHud(on) {
    if (!this.scoreHud) {
      this.scoreHud = document.createElement('div');
      this.scoreHud.id = 'dog-score';
      this.scoreHud.style.cssText = 'position:fixed; top:14px; left:50%; transform:translateX(-50%); z-index:50; font-family:var(--font-display); color:#e6f7ff; background:rgba(5,7,13,0.75); border:1px solid rgba(0,240,255,0.4); border-radius:6px; padding:8px 16px; text-align:center; pointer-events:none; display:none;';
      document.body.appendChild(this.scoreHud);
    }
    this.scoreHud.style.display = on ? 'block' : 'none';
  }

  updateScore(score, round, now, team) {
    if (!this.scoreHud || this.scoreHud.style.display === 'none') return;
    const s = score || { red: 0, blue: 0 };
    let status = '';
    if (round && round.winner) {
      const won = round.winner === 'draw' ? 'DRAW' : `${String(round.winner).toUpperCase()} WINS`;
      status = `${won} · next round soon`;
    } else if (round && round.end) {
      const left = Math.max(0, Math.ceil((round.end - now) / 1000));
      status = `ROUND ${round.n || 1} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
    }
    const you = team
      ? `<div style="font-size:0.85rem; letter-spacing:2px; font-weight:bold; color:${TEAM_CSS[team]};">YOU ARE ON ${team.toUpperCase()} TEAM</div>`
      : '';
    this.scoreHud.innerHTML = `
      ${you}
      <div style="font-size:1.1rem;"><span style="color:#ff6b6b;">RED ${s.red || 0}</span>
        <span style="color:#8aa;"> : </span>
        <span style="color:#6bb6ff;">${s.blue || 0} BLUE</span></div>
      <div style="font-size:0.7rem; color:#8aa; margin-top:2px;">${status} · first to 20 kills</div>`;
  }
}

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}
