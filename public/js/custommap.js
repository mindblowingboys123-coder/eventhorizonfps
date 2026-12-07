// EVENT HORIZON - CUSTOM STL MAPS
// The admin uploads an .stl file. It is stored as base64 text in pieces at maps/current in the Realtime
// Database, so every player who joins the Custom STL room downloads the same map. Walls, slopes and floors use the
// exact triangles of the model (TriangleWorld), so the player collides with the real shape.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { getDatabase } from './multiplayer.js';

export const MAX_STL_BYTES = 60 * 1024 * 1024; // 60 MB
const CHUNK_CHARS = 4000000; // base64 text is stored in pieces of this many characters
const GAME_PLAYER_HEIGHT = 1.7; // a player stands this many metres tall in the game
const TARGET_SIZE = 200;   // fallback when no player height is given: the longer side becomes this many metres
const CELL = 4;            // grid cell size for the triangle lookup, in metres
const MAX_CELLS = 64;      // triangles covering more cells than this go in the always-checked list
const WALL_LIMIT = 0.5;    // triangles steeper than this (|normal.y| below it) are walls

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(text) {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

function parseStl(buffer) {
  const geo = new STLLoader().parse(buffer);
  if (!geo || !geo.attributes.position || geo.attributes.position.count < 3) {
    throw new Error('That file has no triangles.');
  }
  return geo;
}

// Admin: checks the file, then saves it as a new named map. The pieces are written first and the list
// entry last, so a map only appears in the list once it is complete.
export async function uploadCustomMap(file, { name, byName, playerSize }, onProgress = () => {}) {
  if (!file) throw new Error('Choose an .stl file first.');
  if (!/\.stl$/i.test(file.name)) throw new Error('The file must end in .stl.');
  if (file.size > MAX_STL_BYTES) {
    throw new Error(`The file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 60 MB.`);
  }
  if (!(playerSize > 0)) throw new Error("Enter how tall a player is in the file's units first.");
  const buffer = await file.arrayBuffer();
  parseStl(buffer); // throws if the file is not a readable STL
  const text = toBase64(buffer);
  const count = Math.ceil(text.length / CHUNK_CHARS);
  const mapName = (name || file.name).slice(0, 60);
  const db = await getDatabase();
  const id = db.ref('mapList').push().key;
  for (let i = 0; i < count; i++) {
    onProgress(`Uploading part ${i + 1} of ${count}...`);
    await db.ref(`mapData/${id}/${i}`).set(text.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS));
  }
  await db.ref(`mapList/${id}`).set({
    name: mapName,
    count,
    bytes: buffer.byteLength,
    playerSize,
    by: byName || '',
    at: window.firebase.database.ServerValue.TIMESTAMP
  });
  return { id, name: mapName };
}

// Admin: every saved map (the list only, not the map data), newest first, and which one is active
export async function listCustomMaps() {
  const db = await getDatabase();
  const [listSnap, activeSnap] = await Promise.all([
    db.ref('mapList').once('value'),
    db.ref('customRoom/activeMap').once('value')
  ]);
  const raw = listSnap.val() || {};
  const maps = Object.keys(raw)
    .map((id) => ({ id, ...raw[id] }))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
  return { active: activeSnap.val() || null, maps };
}

// Admin: changes how a saved map faces. It applies the next time someone joins the room.
export async function setMapOrientation(id, { up, turn }) {
  const db = await getDatabase();
  await db.ref(`mapList/${id}`).update({ up, turn });
}

// Admin: the map the Custom STL room plays
export async function setActiveMap(id) {
  const db = await getDatabase();
  await db.ref('customRoom/activeMap').set(id);
}

// Admin: deletes a map for everyone. If it was the active one, the room has no map until another is picked.
export async function deleteCustomMap(id) {
  const db = await getDatabase();
  await db.ref(`mapData/${id}`).remove();
  await db.ref(`mapList/${id}`).remove();
  const act = await db.ref('customRoom/activeMap').once('value');
  if (act.val() === id) await db.ref('customRoom/activeMap').remove();
}

// Everyone: downloads the active map, or returns null if none is active
export async function fetchActiveMap() {
  const db = await getDatabase();
  const act = await db.ref('customRoom/activeMap').once('value');
  const id = act.val();
  if (!id) return null;
  const [metaSnap, dataSnap] = await Promise.all([
    db.ref(`mapList/${id}`).once('value'),
    db.ref(`mapData/${id}`).once('value')
  ]);
  const meta = metaSnap.val();
  if (!meta) return null;
  const chunks = dataSnap.val() || {};
  const parts = [];
  for (let i = 0; i < meta.count; i++) {
    if (typeof chunks[i] !== 'string') throw new Error('That map is incomplete. Delete it and upload it again.');
    parts.push(chunks[i]);
  }
  return {
    name: meta.name || 'Custom map',
    playerSize: meta.playerSize || null,
    up: meta.up || 'y',
    turn: meta.turn || 0,
    buffer: fromBase64(parts.join(''))
  };
}

// Turns the model to face the way the admin chose: a Z-up model is stood up, then it turns in 90-degree steps
function orientPositions(src, { up = 'y', turn = 0 } = {}) {
  const out = new Float32Array(src.length);
  const a = ((Number(turn) || 0) * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < src.length; i += 3) {
    let x = src[i], y = src[i + 1], z = src[i + 2];
    if (up === 'z') {
      // Turn -90 degrees about x: Z-up becomes Y-up
      const ny = z;
      z = -y;
      y = ny;
    }
    // Turn about the up axis
    out[i] = x * c + z * s;
    out[i + 1] = y;
    out[i + 2] = -x * s + z * c;
  }
  return out;
}

// Turns STL bytes into a mesh to draw, a triangle world to collide with, and a spawn point
export function buildCustomMap(buffer, name, playerSize, orient = {}) {
  const geo = parseStl(buffer);
  const src = orientPositions(geo.attributes.position.array, orient);

  // Fit the model: centred on x and z, feet on y = 0, longest horizontal side = TARGET_SIZE
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < src.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (src[i + k] < min[k]) min[k] = src[i + k];
      if (src[i + k] > max[k]) max[k] = src[i + k];
    }
  }
  const span = Math.max(max[0] - min[0], max[2] - min[2]) || 1;
  // The admin's player height sets the scale, so the map is as big as the game's players see it
  const s = playerSize > 0 ? GAME_PLAYER_HEIGHT / playerSize : TARGET_SIZE / span;
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2, base = min[1];
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = (src[i] - cx) * s;
    out[i + 1] = (src[i + 1] - base) * s;
    out[i + 2] = (src[i + 2] - cz) * s;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide })
  );
  const world = new TriangleWorld(out);
  // Spawn on the floor nearest the middle of the map (the centre may be a hole or a wall).
  // Skip spots with something overhead: the floor under a roof or overhang is not a place to start.
  const up = new THREE.Vector3(0, 1, 0);
  const candidates = [];
  const anyFloor = [];
  for (let x = -100; x <= 100; x += 5) {
    for (let z = -100; z <= 100; z += 5) {
      const y = world.topFloorAt(x, z);
      if (y !== null) candidates.push({ x, y, z, d: x * x + z * z });
      const yAny = world.topAt(x, z);
      if (yAny !== null) anyFloor.push({ x, y: yAny, z, d: x * x + z * z });
    }
  }
  if (candidates.length === 0) candidates.push(...anyFloor);
  candidates.sort((a, b) => a.d - b.d);
  let spawn = null;
  for (const c of candidates) {
    const headroom = world.raycast(new THREE.Vector3(c.x, c.y + 0.1, c.z), up, 2.5);
    if (headroom) continue;
    spawn = { x: c.x, y: c.y + 2, z: c.z };
    break;
  }
  if (!spawn && candidates.length) spawn = { x: candidates[0].x, y: candidates[0].y + 2, z: candidates[0].z };
  if (!spawn) spawn = { x: 0, y: 10, z: 0 };
  return { mesh, world, spawn, name };
}

// Splits big triangles into smaller ones (same surface, no visible change) so every floor
// piece sits in the lookup grid and the floor is never missed between two far corners.
const SPLIT_EDGE = CELL * 2;   // split while a triangle edge is longer than this, in metres
const SPLIT_MAX_TRIS = 1000000; // stop splitting past this many collision triangles
function subdivideTriangles(src) {
  const out = [];
  const emit = (a, b, c) => {
    out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
  const edge = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const split = (a, b, c, depth) => {
    const longest = Math.max(edge(a, b), edge(b, c), edge(c, a));
    if (longest <= SPLIT_EDGE || depth >= 8 || out.length / 9 >= SPLIT_MAX_TRIS) {
      emit(a, b, c);
      return;
    }
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    split(a, ab, ca, depth + 1);
    split(ab, b, bc, depth + 1);
    split(ca, bc, c, depth + 1);
    split(ab, bc, ca, depth + 1);
  };
  for (let i = 0; i < src.length; i += 9) {
    split(
      [src[i], src[i + 1], src[i + 2]],
      [src[i + 3], src[i + 4], src[i + 5]],
      [src[i + 6], src[i + 7], src[i + 8]],
      0
    );
  }
  return new Float32Array(out);
}

// Exact triangle collision and ground for one map. Triangles are kept in a grid on the x-z plane.
// Positions are a flat array: three corners per triangle, x y z each.
export class TriangleWorld {
  constructor(input) {
    const pos = subdivideTriangles(input);
    this.pos = pos;
    const n = pos.length / 9;
    this.count = n;
    this.steep = new Uint8Array(n); // 0 = floor, 1 = wall, 2 = degenerate (ignored)
    this.faceUp = new Uint8Array(n); // 1 = normal points up (a top surface), 0 = underside
    // Models exported with inverted winding would show their floors as undersides; the signed volume tells which way is out
    let vol = 0;
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      // a . (b x c) for each corner triple, summed (positive for outward winding)
      const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
      const bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
      const cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
      vol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    const flip = vol < 0 ? -1 : 1;
    this.cells = new Map();
    this.large = [];
    this.tri = new THREE.Triangle();
    this.P = new THREE.Vector3();
    this.Q = new THREE.Vector3();

    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
      const bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
      const cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-9) { this.steep[t] = 2; continue; }
      this.steep[t] = Math.abs(ny) / nl < WALL_LIMIT ? 1 : 0;
      this.faceUp[t] = ny * flip > 0 ? 1 : 0;

      const ix0 = Math.floor(Math.min(ax, bx, cx) / CELL), ix1 = Math.floor(Math.max(ax, bx, cx) / CELL);
      const iz0 = Math.floor(Math.min(az, bz, cz) / CELL), iz1 = Math.floor(Math.max(az, bz, cz) / CELL);
      if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > MAX_CELLS) { this.large.push(t); continue; }
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const key = `${ix},${iz}`;
          let list = this.cells.get(key);
          if (!list) { list = []; this.cells.set(key, list); }
          list.push(t);
        }
      }
    }
  }

  // Triangles near an x-z point, with a padding in metres
  near(x, z, pad) {
    const out = new Set();
    const ix0 = Math.floor((x - pad) / CELL), ix1 = Math.floor((x + pad) / CELL);
    const iz0 = Math.floor((z - pad) / CELL), iz1 = Math.floor((z + pad) / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const list = this.cells.get(`${ix},${iz}`);
        if (list) for (const t of list) out.add(t);
      }
    }
    for (const t of this.large) out.add(t);
    return out;
  }

  // Height of triangle t above the x-z point, or null if the point is outside it
  heightAt(t, x, z) {
    const p = this.pos, o = t * 9;
    const ax = p[o], ay = p[o + 1], az = p[o + 2];
    const e1x = p[o + 3] - ax, e1y = p[o + 4] - ay, e1z = p[o + 5] - az;
    const e2x = p[o + 6] - ax, e2y = p[o + 7] - ay, e2z = p[o + 8] - az;
    const det = e1x * e2z - e2x * e1z;
    if (Math.abs(det) < 1e-12) return null;
    const px = x - ax, pz = z - az;
    const u = (px * e2z - e2x * pz) / det;
    const v = (e1x * pz - px * e1z) / det;
    const eps = 1e-4;
    if (u < -eps || v < -eps || u + v > 1 + eps) return null;
    return ay + u * e1y + v * e2y;
  }

  // The nearest triangle a ray hits, up to maxDist: { point, dist } or null
  raycast(origin, dir, maxDist) {
    const p = this.pos;
    const seen = new Set();
    let best = null;
    const step = CELL / 2;
    for (let d = 0; d <= maxDist + step; d += step) {
      const x = origin.x + dir.x * d, z = origin.z + dir.z * d;
      for (const t of this.near(x, z, 0)) {
        if (seen.has(t) || this.steep[t] === 2) continue;
        seen.add(t);
        // Moller-Trumbore ray / triangle test
        const o = t * 9;
        const ax = p[o], ay = p[o + 1], az = p[o + 2];
        const e1x = p[o + 3] - ax, e1y = p[o + 4] - ay, e1z = p[o + 5] - az;
        const e2x = p[o + 6] - ax, e2y = p[o + 7] - ay, e2z = p[o + 8] - az;
        const hx = dir.y * e2z - dir.z * e2y, hy = dir.z * e2x - dir.x * e2z, hz = dir.x * e2y - dir.y * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (Math.abs(det) < 1e-9) continue;
        const f = 1 / det;
        const sx = origin.x - ax, sy = origin.y - ay, sz = origin.z - az;
        const u = f * (sx * hx + sy * hy + sz * hz);
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = f * (dir.x * qx + dir.y * qy + dir.z * qz);
        if (v < 0 || u + v > 1) continue;
        const dist = f * (e2x * qx + e2y * qy + e2z * qz);
        if (dist > 1e-4 && dist <= maxDist && (best === null || dist < best.dist)) best = { dist };
      }
    }
    if (!best) return null;
    return { dist: best.dist, point: new THREE.Vector3(origin.x + dir.x * best.dist, origin.y + dir.y * best.dist, origin.z + dir.z * best.dist) };
  }

  // Highest floor under an x-z point, or null
  topAt(x, z) {
    let best = null;
    for (const t of this.near(x, z, 0.01)) {
      if (this.steep[t] !== 0) continue;
      const y = this.heightAt(t, x, z);
      if (y !== null && (best === null || y > best)) best = y;
    }
    return best;
  }

  // Highest walkable top surface at x, z (undersides of roofs and overhangs are not counted)
  topFloorAt(x, z) {
    let best = null;
    for (const t of this.near(x, z, 0.01)) {
      if (this.steep[t] !== 0 || this.faceUp[t] !== 1) continue;
      const y = this.heightAt(t, x, z);
      if (y !== null && (best === null || y > best)) best = y;
    }
    return best;
  }

  setTri(t) {
    const p = this.pos, o = t * 9;
    this.tri.a.set(p[o], p[o + 1], p[o + 2]);
    this.tri.b.set(p[o + 3], p[o + 4], p[o + 5]);
    this.tri.c.set(p[o + 6], p[o + 7], p[o + 8]);
  }

  // Moves a capsule (radius, feet at y = feet, height) out of walls and finds the floor under it.
  // Returns the new x and z, the floor height when standing on it, and whether it hit walls.
  // prevFeet is the feet height at the start of the frame, so a floor crossed during a fast fall still catches us
  resolve(x, feet, z, radius, height, stepUp, prevFeet = feet) {
    let px = x, pz = z;
    let hitX = false, hitZ = false;

    // Walls: push out of steep triangles at three heights along the body
    for (let pass = 0; pass < 2; pass++) {
      for (const t of this.near(px, pz, radius + 0.5)) {
        if (this.steep[t] !== 1) continue;
        this.setTri(t);
        for (const sy of [feet + 0.4, feet + height * 0.5, feet + height - 0.2]) {
          this.P.set(px, sy, pz);
          this.tri.closestPointToPoint(this.P, this.Q);
          const ox = px - this.Q.x, oy = sy - this.Q.y, oz = pz - this.Q.z;
          const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
          if (d < radius && d > 1e-6) {
            const k = (radius - d) / d;
            const mx = ox * k, mz = oz * k;
            px += mx;
            pz += mz;
            if (Math.abs(mx) > 1e-6) hitX = true;
            if (Math.abs(mz) > 1e-6) hitZ = true;
          }
        }
      }
    }

    // Floor: the highest floor under the body that is no more than a step above the feet
    let top = null;
    for (const t of this.near(px, pz, 0.01)) {
      if (this.steep[t] !== 0) continue;
      const y = this.heightAt(t, px, pz);
      if (y === null || y > Math.max(feet, prevFeet) + stepUp || y < feet - 3) continue;
      if (top === null || y > top) top = y;
    }
    const onGround = top !== null && feet <= top + 0.1;
    return {
      x: px,
      z: pz,
      feet: onGround ? top : feet,
      onGround,
      hitX,
      hitZ
    };
  }
}
