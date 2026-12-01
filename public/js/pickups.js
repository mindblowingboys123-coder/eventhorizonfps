// Ammo and health packs scattered around each map. Walk over one to take it; it comes back after a while.
// Packs are per player: each player finds and takes their own, so they are not shared over the network.

import * as THREE from 'three';

const PACK_RADIUS = 1.6;   // metres from your feet
const RESPAWN_MS = 45000;  // a taken pack comes back after this long
const AMMO_SPOTS = [[14, 0], [-14, 0]];  // metres from each spawn point, fixed
const HEALTH_SPOTS = [[0, 14]];
const HEALTH_GIVEN = 40;   // health a health pack restores (up to the maximum)
const AMMO_MAGS = 2;       // magazines of reserve ammo each ammo pack gives, for every weapon that uses reserve ammo
const WEAPON_SPOTS = [[-8, -8]];   // a gun on the ground near each spawn point
const WEAPON_IDS = ['shotgun', 'railgun', 'minigun', 'mortar', 'ghost', 'eventlance'];
const ROOF_WEAPON_SPOTS = [[-40, 0], [40, 0]]; // on top of the Twin Halls buildings
const SKIP_MAPS = ['dogfight']; // the dogfight server has its own pickups (the garages and sand buckets)

export class PickupManager {
  // deps: { maps, onHealth(amount), onAmmo(), notify(text) }
  constructor(deps) {
    this.deps = deps;
    this.builtFor = null;
    this.group = null;
    this.packs = [];
    this.ray = new THREE.Raycaster();
  }

  // Called every frame in the game. feet: where the player stands. ready: false while dead, in a vehicle, or in a menu.
  update(delta, feet, ready) {
    const maps = this.deps.maps;
    const mg = maps.currentMapGroup;
    if (!mg) return;
    if (this.builtFor !== mg) this.build(mg);
    const now = performance.now();
    for (const p of this.packs) {
      if (p.taken) {
        if (now >= p.backAt) {
          p.taken = false;
          p.mesh.visible = true;
        } else {
          continue;
        }
      }
      p.body.rotation.y += delta * 1.5;
      p.body.position.y = 0.55 + Math.sin(now * 0.003 + p.phase) * 0.08;
      if (ready && Math.hypot(feet.x - p.x, feet.z - p.z) <= PACK_RADIUS && Math.abs(feet.y - p.y) < 2.5) {
        this.take(p, now);
      }
    }
  }

  take(p, now) {
    p.taken = true;
    p.mesh.visible = false;
    p.backAt = now + RESPAWN_MS;
    if (p.kind === 'weapon') {
      this.deps.onWeapon(p.weapon);
      this.deps.notify('Picked up a ' + p.weapon + ' (kept until you leave the room)');
    } else if (p.kind === 'health') {
      this.deps.onHealth(HEALTH_GIVEN);
      this.deps.notify('Health pack +' + HEALTH_GIVEN);
    } else {
      this.deps.onAmmo();
      this.deps.notify('Ammo pack: +' + AMMO_MAGS + ' magazines');
    }
  }

  // Places packs around the map's spawn points, keeping off walls and other solid boxes
  build(mg) {
    this.builtFor = mg;
    this.packs = [];
    this.group = new THREE.Group();
    mg.add(this.group);
    const maps = this.deps.maps;
    if (SKIP_MAPS.includes(maps.currentMapId)) return;
    const spawns = (maps.currentSpawns || []).filter((s) => s && typeof s.x === 'number');
    const centres = spawns.length ? spawns : [{ x: 0, z: 0 }];
    // Fixed spots, the same every time: ammo either side of each spawn point, one health pack in front of it.
    // If a spot is not on the ground (or is blocked), it is nudged a little nearer or further.
    if (maps.currentMapId === 'twin') {
      for (const [dx, dz] of ROOF_WEAPON_SPOTS) {
        const y = this.groundAt(dx, dz, 12);
        if (y !== null) this.addPack('weapon', dx, dz, y, this.pickWeapon());
      }
    }
    for (const c of centres) {
      for (const [kind, spots] of [['ammo', AMMO_SPOTS], ['health', HEALTH_SPOTS], ['weapon', WEAPON_SPOTS]]) {
        for (const [dx, dz] of spots) {
          for (const k of [1, 0.6, 1.4]) {
            const x = c.x + dx * k;
            const z = c.z + dz * k;
            const y = this.groundAt(x, z);
            if (y === null || !this.clear(x, z)) continue;
            this.addPack(kind, x, z, y, kind === 'weapon' ? this.pickWeapon() : null);
            break;
          }
        }
      }
    }
  }

  pickWeapon() {
    return WEAPON_IDS[Math.floor(Math.random() * WEAPON_IDS.length)];
  }

  // Height of the walkable ground under (x, z): cast down onto the map and take the first thing hit.
  // Null when that is not ground (off the edge of the map, or a roof or platform above). maxY allows roofs.
  groundAt(x, z, maxY = 1.5) {
    const mg = this.deps.maps.currentMapGroup;
    if (!mg) return null;
    this.ray.set(new THREE.Vector3(x, 80, z), new THREE.Vector3(0, -1, 0));
    this.ray.far = 160;
    for (const h of this.ray.intersectObject(mg, true)) {
      if (this.inPackGroup(h.object)) continue;
      return h.point.y <= maxY ? h.point.y : null;
    }
    return null;
  }

  inPackGroup(o) {
    for (let n = o; n; n = n.parent) if (n === this.group) return true;
    return false;
  }

  // True when nothing solid stands on the ground at (x, z)
  clear(x, z) {
    for (const b of this.deps.maps.colliders || []) {
      if (b.max.y <= 0.5) continue; // the floor
      if (x > b.min.x - 2 && x < b.max.x + 2 && z > b.min.z - 2 && z < b.max.z + 2) return false;
    }
    return true;
  }

  addPack(kind, x, z, y, weapon = null) {
    const body = new THREE.Group();
    const mesh = new THREE.Group();
    if (kind === 'weapon') {
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.25), new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.4, metalness: 0.6 }));
      const sight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: 0xc77dff }));
      sight.position.set(0, 0.2, 0);
      body.add(gun, sight);
    } else if (kind === 'ammo') {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x7a5a2a, roughness: 0.7 }));
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.1, 0.52), new THREE.MeshBasicMaterial({ color: 0xffb000 }));
      body.add(crate, stripe);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.5 }));
      const red1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.52), new THREE.MeshBasicMaterial({ color: 0xff2b2b }));
      const red2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.52), new THREE.MeshBasicMaterial({ color: 0xff2b2b }));
      body.add(box, red1, red2);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 24), new THREE.MeshBasicMaterial({
      color: kind === 'ammo' ? 0xffb000 : kind === 'weapon' ? 0xc77dff : 0x35ff8c, side: THREE.DoubleSide, transparent: true, opacity: 0.7
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    mesh.add(body, ring);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.packs.push({ kind, x, y, z, weapon, mesh, body, taken: false, backAt: 0, phase: Math.random() * 6 });
  }
}
