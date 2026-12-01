// Capture the flag on Twin Halls. Take the enemy flag from its base and carry it to your own base while
// your flag is at home. The first team to CTF_WIN captures wins. Flags are kept in the room's parked record
// (so everyone sees them) and the score in the room's score record.

import * as THREE from 'three';

export const CTF_WIN = 3;
export const BASES = { red: { x: -95, z: 0 }, blue: { x: 95, z: 0 } };
const TAKE_RANGE = 2.5;   // metres from a flag to pick it up
const BASE_RANGE = 6;     // metres from your base to score
const SYNC_MS = 200;      // how often the carrier moves the flag
const STALE_MS = 5000;    // a carrier silent this long has lost the flag
const PICK_COOL_MS = 1000;
const TRIM = { red: 0xff4d4d, blue: 0x4d9dff };
const other = (t) => (t === 'red' ? 'blue' : 'red');
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function homeFlag(team) {
  return { team, x: BASES[team].x, y: 0, z: BASES[team].z, home: true, carrier: null };
}

export class CtfManager {
  // deps: getTeam, getUid, getFlags, writeFlag, addScore, resetCtf, getScore, notify, now
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps;
    this.enabled = false;
    this.meshes = {};
    this.hud = null;
    this.lastSync = 0;
    this.lastPick = 0;
    this.won = false;
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      for (const t of ['red', 'blue']) {
        if (!this.meshes[t]) {
          this.meshes[t] = this.makeFlag(t);
          this.scene.add(this.meshes[t]);
        }
      }
      if (!this.hud) {
        this.hud = document.createElement('div');
        this.hud.style.cssText = 'position:fixed; top:64px; left:50%; transform:translateX(-50%); z-index:50; font-family:var(--font-display); color:#e6f7ff; background:rgba(5,10,20,0.7); border-radius:4px; padding:6px 16px; letter-spacing:2px; pointer-events:none; display:none;';
        document.body.appendChild(this.hud);
      }
    } else {
      for (const t of Object.keys(this.meshes)) this.scene.remove(this.meshes[t]);
      this.meshes = {};
      if (this.hud) this.hud.style.display = 'none';
      this.won = false;
    }
  }

  // A pole with a team-coloured banner on top
  makeFlag(team) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x20242e }));
    pole.position.y = 1.2;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshBasicMaterial({ color: TRIM[team], side: THREE.DoubleSide }));
    banner.position.set(0.45, 2.0, 0);
    g.add(pole, banner);
    return g;
  }

  // Called every frame in the CTF room. feet: where the player stands. ready: alive and on foot.
  update(feet, ready, uid, team) {
    if (!this.enabled) return;
    const flags = this.deps.getFlags();
    const f = { red: flags.red || homeFlag('red'), blue: flags.blue || homeFlag('blue') };
    const now = this.deps.now();
    for (const t of ['red', 'blue']) {
      const rec = f[t];
      // A carried flag is held high, on the carrier's back
      this.meshes[t].position.set(rec.x, rec.y + (rec.carrier ? 2.4 : 0), rec.z);
    }
    const score = this.deps.getScore() || {};
    this.drawHud(team, f, score, uid);

    const winner = ['red', 'blue'].find((t) => (score[t] || 0) >= CTF_WIN);
    if (winner && !this.won) {
      this.won = true;
      this.deps.notify(`${winner.toUpperCase()} WINS! Next match in 10 seconds.`);
      setTimeout(() => {
        this.won = false;
        // Only the winning team's client resets the room, so it happens once
        if (team === winner && this.deps.resetCtf) this.deps.resetCtf();
      }, 10000);
    }
    if (!ready || !team || this.won) return;

    const enemyT = other(team);
    const mine = f[team];
    const enemy = f[enemyT];
    const stale = !!enemy.carrier && now - (enemy.t || 0) > STALE_MS;

    if (enemy.carrier === uid && !stale) {
      // You carry the enemy flag: keep it with you, and score when it reaches your base with yours at home
      if (now - this.lastSync > SYNC_MS) {
        this.lastSync = now;
        this.deps.writeFlag(enemyT, { ...enemy, x: feet.x, y: feet.y, z: feet.z });
      }
      if (mine.home && dist(feet, BASES[team]) <= BASE_RANGE) {
        this.deps.writeFlag(enemyT, homeFlag(enemyT));
        this.deps.addScore(team);
        this.deps.notify('Flag captured!');
      }
      return;
    }
    if (now - this.lastPick < PICK_COOL_MS) return;

    // Your own flag lying loose: touch it to bring it home
    if (!mine.home && (!mine.carrier || (mine.carrier && now - (mine.t || 0) > STALE_MS)) && dist(feet, mine) <= TAKE_RANGE) {
      this.lastPick = now;
      this.deps.writeFlag(team, homeFlag(team));
      this.deps.notify('Your flag is back home.');
    }
    // The enemy flag at their base, or dropped, and not held by anyone: pick it up
    if ((!enemy.carrier || stale) && dist(feet, enemy) <= TAKE_RANGE) {
      this.lastPick = now;
      this.deps.writeFlag(enemyT, { ...enemy, home: false, carrier: uid, x: feet.x, y: feet.y, z: feet.z });
      this.deps.notify('You have the flag. Get it back to your base!');
    }
  }

  // Dying drops the flag you carry, where you fell
  dropOnDeath(uid, feet) {
    if (!this.enabled) return;
    const flags = this.deps.getFlags();
    for (const t of ['red', 'blue']) {
      const rec = flags[t];
      if (rec && rec.carrier === uid) {
        this.deps.writeFlag(t, { ...rec, home: false, carrier: null, x: feet.x, y: feet.y, z: feet.z });
      }
    }
  }

  drawHud(team, f, score, uid) {
    if (!this.hud) return;
    this.hud.style.display = 'block';
    const carrying = f.red.carrier === uid || f.blue.carrier === uid;
    const status = carrying ? 'YOU HAVE THE FLAG' : (team ? `YOU ARE ${team.toUpperCase()}` : '');
    this.hud.textContent = `RED ${score.red || 0} : ${score.blue || 0} BLUE · FIRST TO ${CTF_WIN} · ${status}`;
  }
}
