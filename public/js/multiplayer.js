// EVENT HORIZON - MULTIPLAYER WORLD CLIENT (Firebase Realtime Database, compat SDK)
// Pilots share one world through the Realtime Database instead of a game server.
// Uses the same Firebase connection as auth.js (window.firebase), so no extra setup
// besides databaseURL in firebase-config.js. Same public API and event names as before.
import * as THREE from 'three';
import { SPAWN_LIMIT, VEHICLE_DAMAGE_SCALE, makeCanopy } from './dogfight.js';
import { BASES } from './ctf.js';

const ROOMS = {
  'world-hub':     { name: 'Event Horizon - World Server (Global)', map: 'singularity' },
  'aegis-station': { name: 'Aegis Space Station Arena', map: 'station' },
  'mars-outpost':  { name: 'Mars Red Dunes Colony', map: 'mars' },
  'cyber-void':    { name: 'Cyber Void Jump Arena', map: 'cyber' },
  'halo-city':     { name: 'Halo City River District', map: 'halo' },
  'dogfight':      { name: 'Dogfight - Red vs Blue', map: 'dogfight' },
  'twin-halls':    { name: 'Twin Halls Arena', map: 'twin' },
  'ctf-twin':      { name: 'Twin Halls - Capture the Flag', map: 'twin' },
  'custom-stl':    { name: 'Custom STL Map', map: 'custom' }
};

// Dogfight rounds
const ROUND_MS = 5 * 60 * 1000; // a round lasts 5 minutes...
const WIN_PAUSE_MS = 10000;     // ...then a 10 second pause before the next one
const WIN_KILLS = 20;           // or the first team to 20 kills wins

const SPAWN_POINTS = {
  dogfight: [{ x: -60, y: 4, z: -30 }, { x: -60, y: 4, z: 30 }, { x: 60, y: 4, z: -30 }, { x: 60, y: 4, z: 30 }],
  singularity: [
    { x: 0, y: 3, z: 0 }, { x: 25, y: 5, z: 25 }, { x: -25, y: 5, z: -25 },
    { x: 30, y: 6, z: -30 }, { x: -30, y: 6, z: 30 }
  ],
  station: [
    { x: 0, y: 2, z: 0 }, { x: 18, y: 2, z: 18 }, { x: -18, y: 2, z: -18 },
    { x: 20, y: 2, z: -20 }, { x: -20, y: 2, z: 20 }
  ],
  mars: [
    { x: 0, y: 2, z: 0 }, { x: 35, y: 3, z: 35 }, { x: -35, y: 3, z: -35 },
    { x: 40, y: 4, z: -20 }, { x: -40, y: 4, z: 20 }
  ],
  halo: [
    { x: -100, y: 2, z: -60 }, { x: 100, y: 2, z: 60 }, { x: -100, y: 2, z: 60 }, { x: 100, y: 2, z: -60 }
  ],
  cyber: [
    { x: 0, y: 4, z: 0 }, { x: 22, y: 6, z: 22 }, { x: -22, y: 6, z: -22 },
    { x: 25, y: 8, z: -25 }, { x: -25, y: 8, z: 25 }
  ]
};

const SEND_INTERVAL_MS = 100;   // 10 position updates per second keeps database usage low
const SHOT_TTL_MS = 3000;       // tracers older than this are ignored and cleaned up
const FEED_TTL_MS = 10000;      // chat and kill messages older than this are ignored and cleaned up
const HIT_MAX_AGE_MS = 5000;    // hits older than this are stale
const COMMAND_MAX_AGE_MS = 15000;
const MAX_DAMAGE = 100000;      // high enough that HORIZEN'S FINAL (99999) still kills in one shot
const SDK_VERSION = '10.8.0';   // same version auth.js loads

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round2(v) { return Math.round(num(v) * 100) / 100; }
function round3(v) { return Math.round(num(v) * 1000) / 1000; }

// Removes undefined values, which the database rejects
function clean(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function randomSpawn(map, team) {
  let points = SPAWN_POINTS[map] || SPAWN_POINTS.singularity;
  // Dogfight: red starts on the west side, blue on the east side
  if (map === 'dogfight' && team) points = points.filter((p) => (team === 'red' ? p.x < 0 : p.x > 0));
  const pt = points[Math.floor(Math.random() * points.length)];
  return {
    x: pt.x + (Math.random() * 4 - 2),
    y: pt.y,
    z: pt.z + (Math.random() * 4 - 2)
  };
}

// Waits until auth.js has initialised Firebase, then makes sure the database library is loaded
function loadDatabaseSDK() {
  return new Promise((resolve, reject) => {
    if (window.firebase && window.firebase.database) return resolve();
    const s = document.createElement('script');
    s.src = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/firebase-database-compat.js`;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the Firebase database library.'));
    document.head.appendChild(s);
  });
}

export async function getDatabase() {
  const started = Date.now();
  while (!(window.firebase && window.firebase.apps && window.firebase.apps.length)) {
    if (Date.now() - started > 15000) {
      throw new Error('Firebase is not set up. Check js/firebase-config.js.');
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  await loadDatabaseSDK();

  const options = window.firebase.app().options || {};
  if (!options.databaseURL) {
    throw new Error('Add databaseURL to FIREBASE_CONFIG in js/firebase-config.js (copy it from the Realtime Database page).');
  }
  return window.firebase.database();
}

// Resolves with the signed-in user (guest accounts count), or null when nobody is signed in
function waitForUser() {
  return new Promise((resolve) => {
    const auth = window.firebase.auth();
    let done = false;
    let unsub = null;
    unsub = auth.onAuthStateChanged((user) => {
      if (done) return;
      done = true;
      resolve(user);
      if (unsub) unsub();
    });
  });
}

export class MultiplayerClient {
  constructor(scene, skinManager, weaponManager, soundEngine) {
    this.scene = scene;
    this.skins = skinManager;
    this.weapons = weaponManager;
    this.sound = soundEngine;

    this.db = null;
    this.selfId = null;
    this.currentRoom = null;
    this.otherPlayers = {};
    this.isConnected = false;
    this.joined = false;
    this.myRef = null;
    this.myUid = null;
    this.myName = 'Pilot';
    this.vitals = { health: 100, shield: 50 };
    this.dead = false;
    this.stats = { kills: 0, deaths: 0 };
    this.lastMap = null;
    this.spawnedVehicles = {}; // dogfight: extra jets and cars from the terminals, shared by all
    this.parked = {};          // dogfight: where each vehicle was last left, shared by all
    this.stingers = {};        // dogfight: stingers being carried, by player (see dogfight.js)
    this.fires = {};           // dogfight: fires on the ground, shared by all (see dogfight.js)
    this.serverOffset = 0;
    this.clockStarted = false;
    this.listenerCleanups = [];
    this.lastSendMoveTime = 0;
    this.cloaked = false;

    // main.js replaces this with a God Mode check
    this.isInvincible = () => false;
  }

  // ---------- helpers ----------

  async ready() {
    if (!this.db) this.db = await getDatabase();
    return this.db;
  }

  roomRef(sub) {
    return this.db.ref(`rooms/${this.currentRoom}/${sub}`);
  }

  listen(ref, event, cb) {
    ref.on(event, cb);
    this.listenerCleanups.push(() => ref.off(event, cb));
  }

  now() {
    return Date.now() + this.serverOffset;
  }

  startClock() {
    if (this.clockStarted) return;
    this.clockStarted = true;
    // Firebase keeps this value up to date with the difference between our clock and the server's
    this.db.ref('.info/serverTimeOffset').on('value', (snap) => {
      this.serverOffset = num(snap.val(), 0);
    });
  }

  async requireUser() {
    await this.ready();
    const user = await waitForUser();
    if (!user) throw new Error('Sign in or play as guest to use multiplayer.');
    return user;
  }

  writeMine(fields) {
    if (!this.myRef) return;
    this.myRef.update(clean(fields)).catch((e) => console.warn('Could not update your pilot:', e));
  }

  postFeed(room, item) {
    const ref = this.db.ref(`rooms/${room}/feed`).push(clean({ ...item, t: this.now() }));
    setTimeout(() => { ref.remove().catch(() => {}); }, FEED_TTL_MS);
  }

  async currentMapId(room) {
    const snap = await this.db.ref(`rooms/${room}/meta/map`).once('value');
    if (snap.exists()) return this.parseRoomMap(snap.val()).base;
    // A 1v1 duel room has no static ROOMS entry -- it always plays on the Twin Halls layout.
    return ROOMS[room] ? ROOMS[room].map : 'twin';
  }

  // ---------- joining and leaving ----------

  connect(roomId = 'world-hub', playerName = 'Pilot', skinId = 'vanguard', weaponId = 'rifle') {
    this.disconnect();
    this.joinRoom(roomId, playerName, skinId, weaponId).catch((err) => {
      if (err && err.code === 'ACCOUNT_DELETED') return; // the account-deleted overlay already explains it
      console.error('Multiplayer join failed:', err);
      alert('Could not join the world server: ' + err.message);
    });
  }

  async joinRoom(roomId, playerName, skinId, weaponId) {
    const user = await this.requireUser();

    // A deleted/banned account can't join at all, and is told why.
    const banSnap = await this.db.ref(`bannedAccounts/${user.uid}`).once('value');
    if (banSnap.exists()) {
      const info = banSnap.val() || {};
      window.dispatchEvent(new CustomEvent('account_deleted', { detail: { reason: info.reason || 'No reason given.' } }));
      const err = new Error('This account was deleted by an admin.');
      err.code = 'ACCOUNT_DELETED';
      throw err;
    }

    const isDuel = typeof roomId === 'string' && roomId.startsWith('duel-');
    const room = (ROOMS[roomId] || isDuel) ? roomId : 'world-hub';
    this.startClock();

    // Stop listening to the room we were in before, so its events cannot reach this one
    this.listenerCleanups.forEach((off) => { try { off(); } catch (e) { /* already closed */ } });
    this.listenerCleanups = [];

    this.currentRoom = room;
    this.myUid = user.uid;
    this.selfId = user.uid;
    this.myName = String(playerName || 'Pilot').trim().substring(0, 16) || 'Pilot';
    this.vitals = { health: 100, shield: 50 };
    this.dead = false;
    this.stats = { kills: 0, deaths: 0 };
    this.team = (room === 'dogfight' || room === 'ctf-twin') ? await this.chooseTeam(room) : null;

    const spawn = randomSpawn(await this.currentMapId(room), this.team);
    this.myRef = this.db.ref(`rooms/${room}/players/${user.uid}`);

    // If this browser closes or drops off the internet, Firebase removes this pilot automatically
    this.myRef.onDisconnect().remove();

    await this.myRef.set(clean({
      id: user.uid,
      name: this.myName,
      skin: skinId || 'vanguard',
      weapon: weaponId || 'rifle',
      x: spawn.x, y: spawn.y, z: spawn.z,
      rotX: 0, rotY: 0,
      isMoving: false, isCrouching: false,
      health: 100, shield: 50,
      kills: 0, deaths: 0
    }));

    this.joined = true;
    this.isConnected = true;
    this.lastMap = null;
    this.attachListeners(room, user.uid);
    this.postFeed(room, { kind: 'chat', sender: 'SYSTEM', text: `${this.myName} entered the Event Horizon sector.`, isSystem: true });

    window.dispatchEvent(new CustomEvent('multiplayer_joined', {
      detail: { selfId: user.uid, spawn, room }
    }));
  }

  // Signs in as an admin-capable client without joining a room (used by the admin roster)
  async connectAdminOnly() {
    const user = await this.requireUser();
    this.startClock();
    this.myUid = user.uid;
    this.isConnected = true;
  }

  disconnect() {
    this.listenerCleanups.forEach((off) => { try { off(); } catch (e) { /* already closed */ } });
    this.listenerCleanups = [];

    if (this.joined && this.myRef) {
      this.postFeed(this.currentRoom, { kind: 'chat', sender: 'SYSTEM', text: `${this.myName} disconnected from sector.`, isSystem: true });
      this.myRef.onDisconnect().cancel().catch(() => {});
      this.myRef.remove().catch(() => {});
    }

    this.myRef = null;
    this.joined = false;
    this.isConnected = false;
    this.lastRoom = this.currentRoom || this.lastRoom || null;
    this.currentRoom = null;
    this.lastMap = null;
    this.dead = false;
    this.clearAllRemotePlayers();
  }

  // ---------- listening to the room ----------

  attachListeners(room, me) {
    const R = (sub) => this.db.ref(`rooms/${room}/${sub}`);

    // Other pilots: positions, joins, leaves
    this.listen(R('players'), 'child_added', (snap) => {
      if (snap.key !== me && snap.val()) this.addRemotePlayer({ id: snap.key, ...snap.val() });
    });
    this.listen(R('players'), 'child_changed', (snap) => {
      if (snap.key !== me && snap.val()) this.updateRemotePlayer(snap.key, snap.val());
    });
    this.listen(R('players'), 'child_removed', (snap) => {
      this.removeRemotePlayer(snap.key);
    });

    // Tracers from other pilots
    this.listen(R('shots').limitToLast(50), 'child_added', (snap) => {
      const s = snap.val();
      if (!s || !s.o || !s.d || s.uid === me || this.now() - num(s.t) > SHOT_TTL_MS) return;
      const origin = new THREE.Vector3(s.o.x, s.o.y, s.o.z);
      const dir = new THREE.Vector3(s.d.x, s.d.y, s.d.z);
      this.weapons.spawnTracer(origin, dir, num(s.c, 0x00f0ff));
      if (this.sound) this.sound.playShoot(s.w || 'rifle');
    });

    // If the admin deletes this account mid-session, show it immediately rather than waiting
    // for a reconnect to discover it.
    this.listen(this.db.ref(`bannedAccounts/${me}`), 'value', (snap) => {
      if (snap.exists()) {
        const info = snap.val() || {};
        window.dispatchEvent(new CustomEvent('account_deleted', { detail: { reason: info.reason || 'No reason given.' } }));
      }
    });

    // Damage aimed at this pilot
    this.listen(R(`hits/${me}`), 'child_added', (snap) => {
      const h = snap.val();
      snap.ref.remove().catch(() => {});
      if (!h || this.dead || this.now() - num(h.t) > HIT_MAX_AGE_MS) return;
      this.applyHit(h);
    });

    // Admin commands aimed at this pilot
    this.listen(R(`commands/${me}`), 'child_added', (snap) => {
      const c = snap.val();
      snap.ref.remove().catch(() => {});
      if (c && this.now() - num(c.t) < COMMAND_MAX_AGE_MS) this.handleCommand(c);
    });

    // Chat and kill messages
    this.listen(R('feed').limitToLast(30), 'child_added', (snap) => {
      const f = snap.val();
      if (!f || this.now() - num(f.t) > FEED_TTL_MS) return;

      if (f.kind === 'chat') {
        window.dispatchEvent(new CustomEvent('chat_message_received', {
          detail: { sender: f.sender, text: f.text, isSystem: !!f.isSystem }
        }));
      } else if (f.kind === 'kill') {
        // The killer earns the kill
        if (f.killerId === me && f.victimId !== me) {
          this.stats.kills += 1;
          this.writeMine({ kills: this.stats.kills });
        }
        // Your own death is shown by main.js, so skip it here
        if (f.victimId !== me) {
          window.dispatchEvent(new CustomEvent('kill_feed_event', {
            detail: { killerName: f.killerName, victimName: f.victimName, weapon: f.weapon }
          }));
        }
      }
    });

    // Domain expansions: the overlord writes one cast here; every client applies it to itself
    this.listen(R('domain'), 'value', (snap) => {
      const v = snap.val();
      if (v && v.at) window.dispatchEvent(new CustomEvent('domain_event', { detail: v }));
    });

    // Room map and Singularity Collapse share one value (meta/map), so they always arrive together
    let roomPrimed = false;
    let lastRoomRaw = null;
    if (room === 'dogfight') {
      this.listen(R('score'), 'value', (snap) => { this.score = snap.val() || { red: 0, blue: 0 }; });
      this.listen(R('round'), 'value', (snap) => { this.round = snap.val() || null; });
      this.listen(R('vehicles'), 'value', (snap) => { this.spawnedVehicles = snap.val() || {}; });
      this.listen(R('parked'), 'value', (snap) => { this.parked = snap.val() || {}; });
      this.listen(R('stingers'), 'value', (snap) => { this.stingers = snap.val() || {}; });
      this.listen(R('fires'), 'value', (snap) => { this.fires = snap.val() || {}; });
    }
    if (room === 'ctf-twin') {
      this.listen(R('score'), 'value', (snap) => { this.score = snap.val() || { red: 0, blue: 0 }; });
      this.listen(R('parked'), 'value', (snap) => { this.parked = snap.val() || {}; });
    }
    this.listen(R('meta/map'), 'value', (snap) => {
      const raw = snap.val() ? String(snap.val()) : null;
      if (raw === lastRoomRaw) return;
      lastRoomRaw = raw;
      const firstTime = !roomPrimed;
      roomPrimed = true;
      // Only the room you are in may change your map
      if (room !== this.currentRoom) return;
      window.dispatchEvent(new CustomEvent('room_state', {
        detail: { ...this.parseRoomMap(raw), firstTime }
      }));
    });
  }

  setCloaked(cloaked) {
    this.cloaked = !!cloaked;
  }

  // Other pilots see you disappear the moment you die (main.js shows your body only to you)
  markDead() {
    if (this.dead) return;
    this.dead = true;
    this.writeMine({ dead: true });
  }

  // ---------- combat ----------

  applyHit(h) {
    if (this.isInvincible()) return;

    // Armoured jet and garage car: the damage is scaled down while you are in one
    // Missiles ignore the halving, so they still kill in one hit from inside a jet or car
    const scale = this.vehicleInfo && h.w !== 'Missile' ? VEHICLE_DAMAGE_SCALE : 1;
    const dmg = Math.min(MAX_DAMAGE, Math.max(0, num(h.dmg, 0))) * scale;
    let shield = this.vitals.shield;
    let health = this.vitals.health;

    // Shield absorbs damage first, the same as the old server did
    let rest = dmg;
    if (shield > 0) {
      const absorbed = Math.min(shield, rest);
      shield -= absorbed;
      rest -= absorbed;
    }
    health = Math.max(0, health - rest);

    this.vitals = { health, shield };
    this.writeMine({ health, shield });
    window.dispatchEvent(new CustomEvent('self_damaged', { detail: { damage: dmg, health, shield } }));

    if (health <= 0) this.die(h.from, h.fromName, h.w);
  }

  // Overlord only: casts a domain at a point in the current room. Returns true when the server accepted it.
  async triggerDomain({ id, x, y, z, by }) {
    if (!this.isConnected || !this.db || !this.currentRoom) return false;
    const payload = {
      id, x, y, z,
      at: this.now(),
      byId: this.myUid || '',
      by: String(by || 'OVERLORD').replace(/[.#$\[\]]/g, '/')
    };
    try {
      await this.db.ref(`rooms/${this.currentRoom}/domain`).set(payload);
      return true;
    } catch (e) {
      console.error('Domain refused:', e);
      alert('The server refused the domain expansion. Only the overlord account can cast one.');
      return false;
    }
  }

  triggerCataclysm(base = 'singularity') {
    if (!this.isConnected || !this.db || !this.currentRoom) return 0;
    const at = this.now();
    const name = String(this.myName || 'OVERLORD').replace(/\|/g, '/');
    // The collapse is written into the room's map value, keeping the base map so it can return later
    this.db.ref(`rooms/${this.currentRoom}/meta/map`)
      .set(`c|${at}|${this.myUid}|${name}|${base}`)
      .catch((e) => {
        console.error('Singularity collapse refused:', e);
        const fbUser = window.firebase && window.firebase.auth ? window.firebase.auth().currentUser : null;
        const who = !fbUser ? 'Not signed in to Firebase.'
          : fbUser.email ? 'Signed in as ' + fbUser.email + (fbUser.emailVerified ? ' (verified).' : ' (email NOT verified).')
          : 'Signed in as a guest (no email). Sign in with the admin email instead.';
        if (fbUser && fbUser.email && !fbUser.emailVerified) {
          if (confirm('The server refused the Singularity Collapse. ' + who + '\n\nSend a verification email to ' + fbUser.email + '? Click the link in it, then sign out and back in.')) {
            fbUser.sendEmailVerification()
              .then(() => alert('Verification email sent. Click the link in it (check spam), then sign out and back in.'))
              .catch((err) => alert('Could not send the verification email: ' + err.message));
          }
        } else {
          alert('The server refused the Singularity Collapse. ' + who);
        }
      });
    return at;
  }

  // meta/map is a plain map id, or "c|<at>|<byUid>|<byName>|<baseMap>" during a collapse
  parseRoomMap(raw) {
    if (!raw) return { base: null, collapse: null };
    const s = String(raw);
    if (!s.startsWith('c|')) return { base: s, collapse: null };
    const [, at, byId, by, base] = s.split('|');
    return {
      base: base || 'singularity',
      collapse: { at: Number(at) || 0, byId: byId || '', by: by || 'OVERLORD' }
    };
  }

  // ---------- dogfight: teams, kills and rounds ----------
  // The team with fewer pilots gets the next one
  async chooseTeam(room = 'dogfight') {
    let red = 0;
    let blue = 0;
    try {
      const snap = await this.db.ref(`rooms/${room}/players`).once('value');
      const all = snap.val() || {};
      for (const uid of Object.keys(all)) {
        if (uid === this.myUid || !all[uid]) continue;
        if (all[uid].team === 'red') red++;
        else if (all[uid].team === 'blue') blue++;
      }
    } catch (e) {
      console.warn('Could not count the teams', e);
    }
    return red <= blue ? 'red' : 'blue';
  }

  // Your death counts as a kill for the killer's team (the victim's client saves it, once)
  dogfightKill(killerId) {
    if (this.currentRoom !== 'dogfight' || !killerId || !this.db) return;
    const killer = this.otherPlayers[killerId];
    const team = killer && killer.team;
    if (!team) return;
    this.db.ref(`rooms/dogfight/score/${team}`)
      .transaction((v) => (Number(v) || 0) + 1)
      .then((res) => {
        if (res.committed && Number(res.snapshot.val()) >= WIN_KILLS) this.endRound(team);
      })
      .catch((e) => console.warn('Score not saved', e));
  }

  endRound(winner) {
    this.db.ref('rooms/dogfight/round').transaction((cur) => {
      if (!cur || cur.winner) return cur;
      return { ...cur, winner, won: this.now() };
    }).catch((e) => console.warn('Round not ended', e));
  }

  // Called about once a second on the dogfight server: starts, ends and restarts rounds
  tickDogfight() {
    if (this.currentRoom !== 'dogfight' || !this.db) return;
    const now = this.now();
    const round = this.round;
    const roundRef = this.db.ref('rooms/dogfight/round');
    if (!round) {
      roundRef.transaction((cur) => cur || { n: 1, end: now + ROUND_MS, winner: null, won: null }).catch(() => {});
      return;
    }
    if (!round.winner && round.end && now >= round.end) {
      const s = this.score || {};
      const red = Number(s.red) || 0;
      const blue = Number(s.blue) || 0;
      this.endRound(red === blue ? 'draw' : (red > blue ? 'red' : 'blue'));
      return;
    }
    if (round.winner && round.won && now >= round.won + WIN_PAUSE_MS) {
      roundRef.transaction((cur) => {
        if (!cur || !cur.winner || now < (cur.won || 0) + WIN_PAUSE_MS) return cur;
        return { n: (cur.n || 1) + 1, end: now + ROUND_MS, winner: null, won: null };
      }).then((res) => {
        if (res.committed) {
          this.db.ref('rooms/dogfight/score').set({ red: 0, blue: 0 });
          // Spawned vehicles last one round; the terminals can make new ones
          this.db.ref('rooms/dogfight/vehicles').remove().catch(() => {});
          this.db.ref('rooms/dogfight/parked').remove().catch(() => {});
        }
      }).catch(() => {});
    }
  }

  // Pilots in vehicles, for the dogfight vehicles to draw and to count seats
  getVehiclePilots() {
    return Object.values(this.otherPlayers)
      .filter((p) => p.vehicle && p.veh)
      .map((p) => ({ id: p.id, vehicle: p.vehicle, veh: p.veh, team: p.team }));
  }

  // Extra vehicles spawned from the terminals (shared record, see dogfight.js)
  getSpawnedVehicles() {
    return this.spawnedVehicles || {};
  }

  // Where each vehicle was last left (shared record, see dogfight.js)
  getParked() {
    return this.parked || {};
  }

  // Stingers being carried, by player id (shared records, see dogfight.js)
  getStingers() {
    return this.stingers || {};
  }

  // Writes this player's stinger record, or removes it when rec is null
  writeStinger(rec) {
    if (this.currentRoom !== 'dogfight' || !this.db || !this.myUid) return;
    const ref = this.db.ref(`rooms/dogfight/stingers/${this.myUid}`);
    const done = rec ? ref.set(rec) : ref.remove();
    done.catch((e) => console.warn('Stinger not updated', e));
  }

  // Fires on the ground, shared by all players
  getFires() {
    return this.fires || {};
  }

  // Starts a fire; returns its key so it can be put out later
  addFire(fire) {
    if (this.currentRoom !== 'dogfight' || !this.db) return null;
    const ref = this.db.ref('rooms/dogfight/fires').push(fire);
    ref.catch((e) => console.warn('Fire not started', e));
    return ref.key;
  }

  removeFire(id) {
    if (this.currentRoom !== 'dogfight' || !this.db || !id) return;
    this.db.ref(`rooms/dogfight/fires/${id}`).remove().catch((e) => console.warn('Fire not removed', e));
  }

  // Capture the flag: each flag is a parked record, and the score is the room's score record
  getFlags() {
    const p = this.parked || {};
    return { red: p['flag-red'] || null, blue: p['flag-blue'] || null };
  }

  writeFlag(team, rec) {
    if (this.currentRoom !== 'ctf-twin' || !this.db) return;
    this.db.ref(`rooms/ctf-twin/parked/flag-${team}`).set({
      team, x: rec.x, y: rec.y, z: rec.z, home: !!rec.home, carrier: rec.carrier || null, t: this.now()
    }).catch((e) => console.warn('Flag not saved', e));
  }

  addCtfScore(team) {
    if (this.currentRoom !== 'ctf-twin' || !this.db) return;
    this.db.ref(`rooms/ctf-twin/score/${team}`).transaction((v) => (v || 0) + 1);
  }

  resetCtf() {
    if (this.currentRoom !== 'ctf-twin' || !this.db) return;
    this.db.ref('rooms/ctf-twin/score').set({ red: 0, blue: 0 }).catch((e) => console.warn('Score not reset', e));
    this.writeFlag('red', { ...BASES.red, y: 0, home: true, carrier: null });
    this.writeFlag('blue', { ...BASES.blue, y: 0, home: true, carrier: null });
  }

  parkVehicle(id, st) {
    if (this.currentRoom !== 'dogfight' || !this.db) return;
    this.db.ref(`rooms/dogfight/parked/${id}`)
      .set({ x: st.x, y: st.y, z: st.z, hYaw: st.hYaw, hPitch: st.hPitch, tYaw: st.tYaw, runaway: !!st.runaway, t: this.now() })
      .catch((e) => console.warn('Vehicle not parked', e));
  }

  // A jet with no pilot is gone once it crashes: remove its parked record
  unparkVehicle(id) {
    if (this.currentRoom !== 'dogfight' || !this.db || !id) return;
    this.db.ref(`rooms/dogfight/parked/${id}`).remove().catch((e) => console.warn('Vehicle not removed', e));
  }

  // Adds one jet or garage car at a spawn slot, if the round's limit allows it
  async spawnDogfightVehicle(kind, team, slot) {
    if (this.currentRoom !== 'dogfight' || !this.db) return { ok: false, reason: 'Terminals only work on the dogfight server.' };
    const all = Object.values(this.spawnedVehicles || {}).filter(Boolean);
    if (kind === 'jet') {
      if (all.filter((v) => v.kind === 'jet').length >= SPAWN_LIMIT.jet) {
        return { ok: false, reason: `The hangar already has ${SPAWN_LIMIT.jet} extra jets out.` };
      }
    } else if (all.filter((v) => v.kind === 'car' && v.team === team).length >= SPAWN_LIMIT.car) {
      return { ok: false, reason: `Your team already has ${SPAWN_LIMIT.car} extra garage cars out.` };
    }
    try {
      await this.db.ref('rooms/dogfight/vehicles').push({
        kind,
        team: kind === 'car' ? team : null,
        x: slot.x,
        z: slot.z,
        hYaw: slot.hYaw,
        by: this.myUid || '',
        t: this.now()
      });
      return { ok: true };
    } catch (e) {
      console.warn('Vehicle not spawned', e);
      return { ok: false, reason: 'The terminal could not spawn a vehicle. Try again.' };
    }
  }

  die(killerId, killerName, weapon) {
    this.dead = true;
    this.stats.deaths += 1;
    this.writeMine({ deaths: this.stats.deaths, dead: true });
    this.dogfightKill(killerId);
    this.postFeed(this.currentRoom, {
      kind: 'kill',
      killerId: killerId || '',
      killerName: killerName || 'The Void',
      victimId: this.myUid,
      victimName: this.myName,
      weapon: weapon || 'Plasma Rifle'
    });
    window.dispatchEvent(new CustomEvent('self_killed', {
      detail: { killerId: killerId || null, killerName: killerName || 'The Void', victimName: this.myName, weapon: weapon }
    }));
  }

  handleCommand(c) {
    const extra = c.extra || {};
    switch (c.action) {
      case 'kill_player': {
        this.vitals = { health: 0, shield: 0 };
        this.writeMine({ health: 0, shield: 0 });
        window.dispatchEvent(new CustomEvent('self_damaged', { detail: { damage: 0, health: 0, shield: 0 } }));
        if (!this.dead) this.die(c.from, '⚡ OVERLORD (ADMIN)', 'Orbital Singularity Cannon');
        break;
      }
      case 'heal_player': {
        this.vitals = { health: 500, shield: 500 };
        this.writeMine({ health: 500, shield: 500 });
        window.dispatchEvent(new CustomEvent('self_damaged', { detail: { damage: 0, health: 500, shield: 500 } }));
        break;
      }
      case 'set_grants': {
        window.dispatchEvent(new CustomEvent('grants_updated', { detail: extra.grants || null }));
        break;
      }
      case 'force_skin': {
        this.writeMine({ skin: String(extra.skin || 'celestial') });
        break;
      }
      case 'grant_credits': {
        window.dispatchEvent(new CustomEvent('admin_credit_grant', { detail: { amount: num(extra.amount, 10000) } }));
        break;
      }
      case 'kick_player': {
        alert('Terminated by Overlord.');
        this.disconnect();
        window.location.reload();
        break;
      }
      case 'close_tab': {
        this.disconnect();
        // This tab was opened by a script (the sign-in page's launcher), so a script may close it.
        // If the browser refuses (e.g. the tab was opened normally, not via that launcher),
        // fall back to a blank, disconnected page instead of leaving the game sitting open.
        window.close();
        setTimeout(() => {
          try {
            document.body.innerHTML = '';
            document.title = 'about:blank';
            document.body.style.cssText = 'margin:0;height:100vh;background:#000';
          } catch (_) {}
        }, 150);
        break;
      }
    }
  }

  // ---------- sending ----------

  setVitals(health, shield) {
    this.vitals = { health: num(health, 100), shield: num(shield, 50) };
  }

  sendMove(pos, rotX, rotY, isMoving, isCrouching) {
    if (!this.joined || !this.myRef) return;
    const t = performance.now();
    if (t - this.lastSendMoveTime < SEND_INTERVAL_MS) return;
    this.lastSendMoveTime = t;

    // pos is the camera (eye height). Other pilots need the feet position, or their models float.
    const feetOffset = isCrouching ? 0.9 : 1.7; // same heights controls.js uses
    this.writeMine({
      x: round2(pos.x),
      y: round2(pos.y - feetOffset),
      z: round2(pos.z),
      rotX: round2(rotX),
      rotY: round2(rotY),
      isMoving: !!isMoving,
      isCrouching: !!isCrouching,
      health: num(this.vitals.health, 100),
      shield: num(this.vitals.shield, 50),
      cloaked: this.cloaked,
      dead: !!this.dead,
      team: this.team || null,
      vehicle: this.vehicleInfo || null,
      veh: this.vehicleVeh || null,
      chute: this.chuteInfo || null,
      mount: this.mountInfo || null
    });
  }

  sendShoot(origin, direction, weaponId, tracerColor) {
    if (!this.joined) return;
    const ref = this.roomRef('shots').push(clean({
      uid: this.myUid,
      o: { x: round3(origin.x), y: round3(origin.y), z: round3(origin.z) },
      d: { x: round3(direction.x), y: round3(direction.y), z: round3(direction.z) },
      w: weaponId || 'rifle',
      c: num(tracerColor, 0x00f0ff),
      t: this.now()
    }));
    setTimeout(() => { ref.remove().catch(() => {}); }, SHOT_TTL_MS);
  }

  sendHit(targetId, damage, weaponId) {
    if (!this.joined || !targetId || targetId === this.myUid) return;
    this.roomRef(`hits/${targetId}`).push(clean({
      dmg: num(damage, 20),
      from: this.myUid,
      fromName: this.myName,
      w: weaponId || 'rifle',
      t: this.now()
    }));
  }

  sendRespawn() {
    if (!this.joined) return;
    this.dead = false;
    this.vitals = { health: 100, shield: 50 };
    this.writeMine({ health: 100, shield: 50, dead: false });
  }

  sendChat(text) {
    if (!this.joined) return;
    const msg = String(text || '').trim().substring(0, 120);
    if (msg) this.postFeed(this.currentRoom, { kind: 'chat', sender: this.myName, text: msg, isSystem: false });
  }

  sendAdminAction(action, targetId = null, extra = {}) {
    if (!this.isConnected || !this.db) return;
    const room = this.currentRoom || this.lastRoom || 'world-hub';

    if (action === 'change_map') {
      this.db.ref(`rooms/${room}/meta/map`).set(String(extra.map || 'singularity'))
        .catch((e) => console.error('Admin map change refused:', e));
    } else if (action === 'broadcast') {
      this.postFeed(room, {
        kind: 'chat',
        sender: '⚡ OVERLORD ADMIN',
        text: String(extra.text || 'SYSTEM PROTOCOLS OVERRIDDEN').substring(0, 200),
        isSystem: true
      });
    } else if (targetId) {
      // Firebase logs a refused write on its own, so no catch is needed here
      this.db.ref(`rooms/${room}/commands/${targetId}`).push(clean({
        action,
        extra,
        from: this.myUid,
        t: this.now()
      }));
    }
  }

  // Admin: saves the map for the room you are in, or the World Server from the menu
  async setRoomMap(mapId) {
    await this.connectAdminOnly();
    const room = this.currentRoom || this.lastRoom || 'world-hub';
    await this.db.ref(`rooms/${room}/meta/map`).set(String(mapId || 'singularity'));
    return room;
  }

  // Deletes every pilot record in the room you are in (or last were in). Live players reappear on their next move.
  async clearRoomPlayers() {
    const room = this.currentRoom || this.lastRoom || 'world-hub';
    await this.ready();
    await this.db.ref(`rooms/${room}/players`).remove();
    return room;
  }

  // Deletes/deactivates an account with a visible reason. The target sees it instantly if
  // they're currently connected (via the bannedAccounts listener in attachListeners), and
  // is blocked from ever joining again until the admin removes the ban.
  async banAccount(targetUid, reason) {
    await this.requireUser();
    await this.db.ref(`bannedAccounts/${targetUid}`).set({
      reason: String(reason || '').slice(0, 300),
      bannedAt: window.firebase.database.ServerValue.TIMESTAMP
    });
  }

  async unbanAccount(targetUid) {
    await this.requireUser();
    await this.db.ref(`bannedAccounts/${targetUid}`).remove();
  }

  async requestAdminPlayerList() {
    const room = this.currentRoom || this.lastRoom || 'world-hub';
    let list = [];
    try {
      await this.ready();
      const snap = await this.db.ref(`rooms/${room}/players`).once('value');
      const val = snap.val() || {};
      list = Object.keys(val).map((id) => ({ id, ...val[id] }));
    } catch (e) {
      console.error('Could not read the player roster:', e);
    }
    window.dispatchEvent(new CustomEvent('admin_player_list_received', { detail: list }));
  }

  // Used by the main menu server list. Returns [{ id, name, map, playerCount }]
  async fetchRoomList() {
    await this.requireUser();
    return Promise.all(Object.keys(ROOMS).map(async (id) => {
      const [playersSnap, mapSnap] = await Promise.all([
        this.db.ref(`rooms/${id}/players`).once('value'),
        this.db.ref(`rooms/${id}/meta/map`).once('value')
      ]);
      const players = playersSnap.val() || {};
      return {
        id,
        name: ROOMS[id].name,
        map: mapSnap.val() ? this.parseRoomMap(mapSnap.val()).base : ROOMS[id].map,
        playerCount: Object.keys(players).length
      };
    }));
  }

  // ---------- 1v1 duel invites ----------
  // A duel room is a private, unlisted instance (id "duel-<sender>-<time>") that always
  // plays on the Twin Halls layout. Two ways to get someone into one:
  //  - sendDuelInvite(uid): targets a player currently visible in your room.
  //  - createDuelLink(): makes a one-time code/link for someone who isn't in the room.

  newDuelRoomId(myUid) {
    return `duel-${String(myUid).slice(0, 6)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  // Invite a currently-visible player by uid. They'll see it via listenForIncomingInvites().
  async sendDuelInvite(toUid, toName) {
    const user = await this.requireUser();
    if (!toUid || toUid === user.uid) return null;
    const roomId = this.newDuelRoomId(user.uid);
    const inviteId = this.db.ref().push().key;
    const payload = {
      from: user.uid, fromName: this.myName || 'Pilot',
      to: toUid, toName: toName || 'Pilot',
      roomId, status: 'pending', createdAt: this.now()
    };
    await Promise.all([
      this.db.ref(`invites/${toUid}/${inviteId}`).set(payload),
      this.db.ref(`outgoingInvites/${user.uid}/${inviteId}`).set(payload)
    ]);
    return inviteId;
  }

  // Call once after sign-in (menu or in-game) to be notified of incoming duel invites.
  // Returns a promise resolving to an unsubscribe function.
  async listenForIncomingInvites(onInvite) {
    const user = await this.requireUser();
    const ref = this.db.ref(`invites/${user.uid}`);
    const handler = ref.on('child_added', (snap) => {
      const v = snap.val();
      if (v && v.status === 'pending') onInvite({ id: snap.key, ...v });
    });
    return () => ref.off('child_added', handler);
  }

  // Call after sending an invite to learn when the recipient accepts/declines.
  // Returns a promise resolving to an unsubscribe function.
  async listenForInviteResponses(onResponse) {
    const user = await this.requireUser();
    const ref = this.db.ref(`outgoingInvites/${user.uid}`);
    const handler = ref.on('child_changed', (snap) => {
      const v = snap.val();
      if (v) onResponse({ id: snap.key, ...v });
    });
    return () => ref.off('child_changed', handler);
  }

  // Recipient calls this with the invite object received from listenForIncomingInvites().
  // Returns the roomId to join if accepted, or null if declined.
  async respondToInvite(invite, accept) {
    await this.requireUser();
    const update = { status: accept ? 'accepted' : 'declined' };
    // Update first so the sender's listener (child_changed) sees the response...
    await Promise.all([
      this.db.ref(`invites/${invite.to}/${invite.id}`).update(update),
      this.db.ref(`outgoingInvites/${invite.from}/${invite.id}`).update(update)
    ]);
    // ...then clean both nodes up so a declined/ignored invite can never resurface on a later login.
    this.db.ref(`invites/${invite.to}/${invite.id}`).remove().catch(() => {});
    this.db.ref(`outgoingInvites/${invite.from}/${invite.id}`).remove().catch(() => {});
    return accept ? invite.roomId : null;
  }

  // Makes a one-time code + shareable link for someone who isn't currently in your room.
  async createDuelLink() {
    const user = await this.requireUser();
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    const roomId = this.newDuelRoomId(user.uid);
    await this.db.ref(`duelCodes/${code}`).set({
      from: user.uid, fromName: this.myName || 'Pilot', roomId, createdAt: this.now()
    });
    return { code, roomId, link: `${location.origin}${location.pathname}?duel=${code}` };
  }

  // Redeems a duel code (from createDuelLink). Returns the roomId, or null if invalid/used.
  async redeemDuelCode(code) {
    await this.requireUser();
    const ref = this.db.ref(`duelCodes/${String(code).trim().toUpperCase()}`);
    const snap = await ref.once('value');
    const v = snap.val();
    if (!v) return null;
    ref.remove().catch(() => {});
    return v.roomId;
  }

  // ---------- remote pilots ----------

  addRemotePlayer(data) {
    if (this.otherPlayers[data.id]) return;

    const skin = data.skin || 'vanguard';
    const name = data.name || 'Pilot';
    const health = num(data.health, 100);
    const model = this.skins.createPlayerModel(skin, name);
    model.position.set(num(data.x), num(data.y), num(data.z));
    // Invisible box around the body that shots hit (the visible parts are too thin to hit reliably)
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 1.8, 0.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitbox.position.set(0, 0.9, 0);
    hitbox.name = 'pilot-hitbox';
    model.add(hitbox);
    this.scene.add(model);
    model.visible = !data.cloaked && !data.dead && !data.vehicle;
    this.skins.updateNametag(model, name, health, 100);

    this.otherPlayers[data.id] = {
      id: data.id,
      name,
      skin,
      model,
      targetPos: new THREE.Vector3(num(data.x), num(data.y), num(data.z)),
      targetRot: num(data.rotY),
      pitch: num(data.rotX),
      isMoving: !!data.isMoving,
      health,
      kills: num(data.kills),
      deaths: num(data.deaths),
      score: num(data.kills) * 100,
      cloaked: !!data.cloaked,
      team: data.team || null,
      vehicle: data.vehicle || null,
      veh: data.veh || null,
      chute: data.chute || null,
      mount: data.mount || null,
      canopy: null
    };
  }

  updateRemotePlayer(id, d) {
    const rp = this.otherPlayers[id];
    if (!rp) {
      this.addRemotePlayer({ id, ...d });
      return;
    }

    // A new suit means a new model
    if (d.skin && d.skin !== rp.skin) {
      this.removeRemotePlayer(id);
      this.addRemotePlayer({ id, ...d });
      return;
    }

    if (d.x !== undefined) rp.targetPos.set(num(d.x), num(d.y), num(d.z));
    if (d.rotY !== undefined) rp.targetRot = num(d.rotY);
    if (d.rotX !== undefined) rp.pitch = num(d.rotX);
    if (d.team !== undefined) rp.team = d.team || null;
    if (d.vehicle !== undefined) rp.vehicle = d.vehicle || null;
    if (d.veh !== undefined) rp.veh = d.veh || null;
    if (d.chute !== undefined) rp.chute = d.chute || null;
    if (d.mount !== undefined) rp.mount = d.mount || null;
    rp.isMoving = !!d.isMoving;
    if (d.health !== undefined) rp.health = num(d.health, rp.health);
    if (d.dead !== undefined) rp.dead = !!d.dead;
    if (d.cloaked !== undefined) rp.cloaked = !!d.cloaked;
    rp.model.visible = !rp.cloaked && !rp.dead && !rp.vehicle;
    if (d.kills !== undefined) { rp.kills = num(d.kills); rp.score = rp.kills * 100; }
    if (d.deaths !== undefined) rp.deaths = num(d.deaths);
    if (d.name) rp.name = d.name;
    this.skins.updateNametag(rp.model, rp.name, rp.health, 100);
  }

  removeRemotePlayer(id) {
    if (this.otherPlayers[id]) {
      this.scene.remove(this.otherPlayers[id].model);
      if (this.otherPlayers[id].canopy) this.scene.remove(this.otherPlayers[id].canopy);
      delete this.otherPlayers[id];
    }
  }

  clearAllRemotePlayers() {
    for (const id in this.otherPlayers) {
      this.scene.remove(this.otherPlayers[id].model);
      if (this.otherPlayers[id].canopy) this.scene.remove(this.otherPlayers[id].canopy);
    }
    this.otherPlayers = {};
  }

  update(delta) {
    for (const id in this.otherPlayers) {
      const rp = this.otherPlayers[id];
      rp.model.position.lerp(rp.targetPos, Math.min(1, delta * 15));
      rp.model.rotation.y += (rp.targetRot - rp.model.rotation.y) * Math.min(1, delta * 12);
      this.skins.animateModel(rp.model, delta, rp.isMoving);
      this.updateCanopy(rp);
    }
  }

  // A parachuting player's canopy, drawn above them for everyone
  updateCanopy(rp) {
    if (rp.chute && !rp.canopy) {
      rp.canopy = makeCanopy();
      this.scene.add(rp.canopy);
    }
    if (rp.canopy) {
      rp.canopy.visible = rp.chute === 'open';
      rp.canopy.position.set(rp.model.position.x, rp.model.position.y + 3.2, rp.model.position.z);
    }
  }

  // Who is manning a roof gun, and where it is aimed
  getMountStates() {
    return Object.values(this.otherPlayers)
      .filter((p) => p.mount && p.mount.id)
      .map((p) => ({ id: p.mount.id, yaw: num(p.mount.yaw), pitch: num(p.mount.pitch), fireAt: num(p.mount.fireAt) }));
  }

  getRemotePlayerMeshes() {
    // Cloaked and dead pilots cannot be shot
    return Object.values(this.otherPlayers).filter((p) => !p.cloaked && !p.dead && !(this.currentRoom === 'dogfight' && this.team && p.team === this.team)).map((p) => ({
      id: p.id,
      mesh: p.model,
      name: p.name
    }));
  }
}
