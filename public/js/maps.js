// EVENT HORIZON - 3D MULTI-LANDSCAPE ENVIRONMENT BUILDER
import * as THREE from 'three';

// Every staircase on every map uses this one colour
const STAIR_COLOR = 0x9d4edd;
let sharedStairMat = null;
function stairMaterial() {
  if (!sharedStairMat) {
    sharedStairMat = new THREE.MeshStandardMaterial({ color: STAIR_COLOR, emissive: STAIR_COLOR, emissiveIntensity: 0.35, roughness: 0.45, metalness: 0.3 });
  }
  return sharedStairMat;
}

// ---- Endless landscape ----
// Each map has a ground colour, fog, the props that repeat forever, and a core
// square (no props inside it, where the hand-built map is).
// The ground colour matches each map's own floor, so the edge does not show.
const LANDSCAPE = {
  halo:        { ground: 0x3a3f55, fog: 0x0b0e1a, core: 120, prop: 'tree', reserved: [{ x: 140, z: 0, r: 9 }] },
  mars:        { ground: 0x8a4a2a, fog: 0x2a1408, core: 110, prop: 'boulder' },
  station:     { ground: 0x3b4558, fog: 0x0a0d18, core: 90,  prop: 'crate' },
  cyber:       { ground: 0x1f1b38, fog: 0x0a0912, core: 70,  prop: 'crystal' },
  shattered:   { ground: 0x2b3347, fog: 0x0a0d18, core: 90,  prop: 'rubble' },
  singularity: { ground: 0x2a3046, fog: 0x0a0d18, core: 80,  prop: null }
};
const LANDSCAPE_Y = -0.2;   // just under every map floor
const CELL = 40;            // metres per chunk of props
const CELL_RADIUS = 3;      // chunks kept loaded around the player
const PROPS_PER_CELL = 4;

// Small seeded random generator, so each chunk always looks the same
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class MapManager {
  constructor(scene) {
    this.scene = scene;
    this.currentMapGroup = null;
    this.colliders = [];
    this.animatedObjects = [];
    this.currentMapId = 'singularity';
    this.custom = null; // the uploaded STL map, set by main.js before the custom room is joined
  }

  loadMap(mapId = 'singularity') {
    // Clear previous map
    if (this.currentMapGroup) {
      this.scene.remove(this.currentMapGroup);
      this.currentMapGroup = null;
    }
    this.colliders = [];
    this.colliders.jumpPads = [];
    this.animatedObjects = [];
    this.currentMapId = mapId;

    const mapGroup = new THREE.Group();
    let spawnPoints = [];

    switch (mapId) {
      case 'station':
        spawnPoints = this.buildAegisStation(mapGroup);
        break;
      case 'mars':
        spawnPoints = this.buildMarsOutpost(mapGroup);
        break;
      case 'halo':
        spawnPoints = this.buildHaloCity(mapGroup);
        break;
      case 'shattered':
        spawnPoints = this.buildShatteredFloor(mapGroup);
        break;
      case 'cyber':
        spawnPoints = this.buildCyberVoid(mapGroup);
        break;
      case 'dogfight':
        spawnPoints = this.buildDogfight(mapGroup);
        break;
      case 'twin':
        spawnPoints = this.buildTwinHalls(mapGroup);
        break;
      case 'custom':
        spawnPoints = this.buildCustom(mapGroup);
        break;
      case 'singularity':
      default:
        spawnPoints = this.buildSingularityCore(mapGroup);
        break;
    }

    this.addBlockOutlines(mapGroup);
    this.startLandscape(mapGroup, mapId);
    this.currentSpawns = spawnPoints;
    this.scene.add(mapGroup);
    this.currentMapGroup = mapGroup;

    return {
      colliders: this.colliders,
      spawnPoints: spawnPoints
    };
  }

  // The uploaded STL map: its mesh, and its triangles as the collision world
  buildCustom(group) {
    const c = this.custom;
    if (!c) return [{ x: 0, y: 4, z: 0 }];
    // Light for the model (the material is lit, so without lights it is black)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 2.2);
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.position.set(200, 400, 150);
    group.add(hemi, sun);
    group.add(c.mesh);
    this.colliders.world = c.world;
    return [c.spawn];
  }

  // ========================================================
  // 1. THE SINGULARITY CORE (EVENT HORIZON BLACK HOLE)
  // ========================================================
  buildSingularityCore(group) {
    // Starfield sky
    this.addStarfield(group, 2500, 0xa0c4ff);

    // CENTRAL EVENT HORIZON BLACK HOLE
    const blackHoleGroup = new THREE.Group();
    blackHoleGroup.position.set(0, -60, 0);

    // Pure black sphere of the singularity
    const singularityGeo = new THREE.SphereGeometry(35, 32, 32);
    const singularityMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const singularityMesh = new THREE.Mesh(singularityGeo, singularityMat);
    blackHoleGroup.add(singularityMesh);

    // Glowing Accretion Disk (Inner Ring)
    const diskGeo = new THREE.RingGeometry(38, 90, 64);
    diskGeo.rotateX(Math.PI / 2);
    const diskMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75
    });
    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    blackHoleGroup.add(diskMesh);

    // Outer Warped Accretion Ring (Orange & Violet)
    const outerDiskGeo = new THREE.RingGeometry(55, 140, 64);
    outerDiskGeo.rotateX(Math.PI / 2.3);
    const outerDiskMat = new THREE.MeshBasicMaterial({
      color: 0x9d4edd,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5
    });
    const outerDiskMesh = new THREE.Mesh(outerDiskGeo, outerDiskMat);
    blackHoleGroup.add(outerDiskMesh);

    group.add(blackHoleGroup);
    this.animatedObjects.push({
      update: (delta) => {
        diskMesh.rotation.y += delta * 0.4;
        outerDiskMesh.rotation.y -= delta * 0.25;
      }
    });

    // FLOATING ASTEROID PLATFORMS
    const platformMat = new THREE.MeshStandardMaterial({
      color: 0x3b4a6b,
      roughness: 0.6,
      metalness: 0.2
    });
    const metalTrimMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.7,
      roughness: 0.3
    });
    const energyBridgeMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide
    });

    // Center Main Platform
    this.createPlatform(group, 0, 0, 0, 36, 3, 36, platformMat, metalTrimMat);

    // Energy Pillars on center platform
    this.createEnergyPillar(group, 14, 1.5, 14, 0x00f0ff);
    this.createEnergyPillar(group, -14, 1.5, 14, 0x00f0ff);
    this.createEnergyPillar(group, 14, 1.5, -14, 0x00f0ff);
    this.createEnergyPillar(group, -14, 1.5, -14, 0x00f0ff);

    // 4 Satellite Outer Platforms
    this.createPlatform(group, 45, 5, 0, 22, 2.5, 22, platformMat, metalTrimMat);
    this.createPlatform(group, -45, 5, 0, 22, 2.5, 22, platformMat, metalTrimMat);
    this.createPlatform(group, 0, 8, 45, 22, 2.5, 22, platformMat, metalTrimMat);
    this.createPlatform(group, 0, 8, -45, 22, 2.5, 22, platformMat, metalTrimMat);

    // Glowing stairways from the centre platform up to the four satellite platforms
    const stairGlow = new THREE.MeshStandardMaterial({ color: 0x0b3b45, emissive: 0x00f0ff, emissiveIntensity: 0.5, roughness: 0.4 });
    this.buildStairRun(group, { axis: 'x', start: 18, length: 16, dir: +1, cross: 0, width: 6, baseY: 1.5, topY: 6.25, mat: stairGlow });
    this.buildStairRun(group, { axis: 'x', start: -18, length: 16, dir: -1, cross: 0, width: 6, baseY: 1.5, topY: 6.25, mat: stairGlow });
    this.buildStairRun(group, { axis: 'z', start: 18, length: 16, dir: +1, cross: 0, width: 6, baseY: 1.5, topY: 9.25, mat: stairGlow });
    this.buildStairRun(group, { axis: 'z', start: -18, length: 16, dir: -1, cross: 0, width: 6, baseY: 1.5, topY: 9.25, mat: stairGlow });

    // Jump Pads (Propels players)
    this.createJumpPad(group, 0, 1.6, 12, 0x00f0ff);
    this.createJumpPad(group, 0, 1.6, -12, 0x00f0ff);

    // HIGH VISIBILITY LIGHTING
    const hemi = new THREE.HemisphereLight(0xffffff, 0x445577, 2.6);
    const amb = new THREE.AmbientLight(0xffffff, 2.2);
    const dir1 = new THREE.DirectionalLight(0xffffff, 3.5);
    dir1.position.set(30, 50, 30);
    const dir2 = new THREE.DirectionalLight(0x00f0ff, 2.0);
    dir2.position.set(-30, 40, -30);
    group.add(hemi, amb, dir1, dir2);

    return [
      new THREE.Vector3(0, 3, 0),
      new THREE.Vector3(45, 7, 0),
      new THREE.Vector3(-45, 7, 0),
      new THREE.Vector3(0, 10, 45),
      new THREE.Vector3(0, 10, -45)
    ];
  }

  // ========================================================
  // 2. AEGIS SPACE STATION (SECTOR 7)
  // ========================================================
  buildAegisStation(group) {
    this.addStarfield(group, 1500, 0x48cae4);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.3, metalness: 0.6 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });
    const neonCyan = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const neonOrange = new THREE.MeshBasicMaterial({ color: 0xff6b35 });

    // Central Hangar Floor
    this.createPlatform(group, 0, 0, 0, 50, 2, 50, floorMat, wallMat);

    // Outer Perimeter Station Walls
    this.createWall(group, 0, 5, 25, 50, 10, 2, wallMat);
    this.createWall(group, 0, 5, -25, 50, 10, 2, wallMat);
    this.createWall(group, 25, 5, 0, 2, 10, 50, wallMat);
    this.createWall(group, -25, 5, 0, 2, 10, 50, wallMat);

    // Glowing wall strip lights
    const strip1 = new THREE.Mesh(new THREE.BoxGeometry(48, 0.4, 0.2), neonCyan);
    strip1.position.set(0, 6, 24);
    const strip2 = new THREE.Mesh(new THREE.BoxGeometry(48, 0.4, 0.2), neonCyan);
    strip2.position.set(0, 6, -24);
    group.add(strip1, strip2);

    // Cargo Crates & Cover Barriers
    this.createCoverCrate(group, 8, 2, 6, 4, 3, 4, neonCyan);
    this.createCoverCrate(group, -8, 2, -6, 4, 3, 4, neonCyan);
    this.createCoverCrate(group, -12, 2, 10, 5, 3, 3, neonOrange);
    this.createCoverCrate(group, 12, 2, -10, 5, 3, 3, neonOrange);

    // Central Observation Hub Generator: a hollow room you can walk into (door faces +z)
    this.buildHollowRoom(group, { x: 0, z: 0, w: 8, d: 8, h: 8, baseY: 1, facing: +1, wallMat, roofMat: wallMat });

    const genRing = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.25, 12, 32), neonCyan);
    genRing.rotation.x = Math.PI / 2;
    genRing.position.set(0, 5, 0);
    group.add(genRing);

    this.animatedObjects.push({
      update: (delta) => { genRing.rotation.z += delta * 1.5; }
    });

    // HIGH INTENSITY FLOOD LIGHTING
    const hemi = new THREE.HemisphereLight(0xffffff, 0x475569, 2.8);
    const amb = new THREE.AmbientLight(0xffffff, 2.2);
    const lightCenter = new THREE.PointLight(0xffffff, 4.0, 45);
    lightCenter.position.set(0, 8, 0);
    const light1 = new THREE.PointLight(0x00f0ff, 3.5, 35);
    light1.position.set(15, 8, 15);
    const light2 = new THREE.PointLight(0x00f0ff, 3.5, 35);
    light2.position.set(-15, 8, -15);
    group.add(hemi, amb, lightCenter, light1, light2);

    return [
      new THREE.Vector3(0, 2.5, 16),
      new THREE.Vector3(0, 2.5, -16),
      new THREE.Vector3(16, 2.5, 0),
      new THREE.Vector3(-16, 2.5, 0)
    ];
  }

  // ========================================================
  // 3. MARS RED DUNES OUTPOST
  // ========================================================
  buildMarsOutpost(group) {
    this.scene.fog = new THREE.FogExp2(0xf97316, 0.003);

    const redSandMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.8 });
    const habitatMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.6 });
    const solarPanelMat = new THREE.MeshBasicMaterial({ color: 0x0284c7 });

    // Martian terrain base
    this.createPlatform(group, 0, 0, 0, 90, 2, 90, redSandMat, redSandMat);

    // Habitat Terraforming Dome: a hollow room with a doorway, and a flat roof you can stand on
    const domeMat = habitatMat.clone();
    domeMat.side = THREE.DoubleSide; // visible from inside too
    const domeGeo = new THREE.SphereGeometry(14, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.set(-18, 1, -12);
    group.add(dome);
    this.buildHollowRoom(group, { x: -18, z: -12, w: 26, d: 26, h: 13, baseY: 1, facing: +1, wallMat: habitatMat, roofMat: habitatMat });
    // Stairs from the ground up to the dome roof (roof top is 14.6), entering from the west
    this.buildStairRun(group, { axis: 'x', start: -44, length: 13, dir: +1, cross: -12, width: 4, baseY: 1, topY: 14.6, mat: habitatMat });

    // Satellite Array Tower
    const towerGeo = new THREE.CylinderGeometry(0.5, 1.5, 24, 8);
    const tower = new THREE.Mesh(towerGeo, habitatMat);
    tower.position.set(22, 12, 18);
    group.add(tower);
    this.addBoxCollider(22, 12, 18, 4, 24, 4);

    const dishGeo = new THREE.SphereGeometry(4, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2.5);
    const dish = new THREE.Mesh(dishGeo, habitatMat);
    dish.position.set(22, 24, 18);
    dish.rotation.x = -Math.PI / 3;
    group.add(dish);

    // Solar Panel Banks
    for (let i = -1; i <= 1; i++) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 12), solarPanelMat);
      panel.position.set(16 + i * 8, 3, -15);
      panel.rotation.x = 0.35;
      group.add(panel);
      this.addBoxCollider(16 + i * 8, 3, -15, 6, 3, 12);
    }

    // Rocky Martian Canyons (Barriers)
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      const rockGeo = new THREE.DodecahedronGeometry(6 + Math.random() * 4);
      const rock = new THREE.Mesh(rockGeo, redSandMat);
      const rx = Math.cos(ang) * 42;
      const rz = Math.sin(ang) * 42;
      rock.position.set(rx, 4, rz);
      group.add(rock);
      this.addBoxCollider(rx, 4, rz, 10, 10, 10);
    }

    const hemi = new THREE.HemisphereLight(0xffedd5, 0x9a3412, 2.5);
    const amb = new THREE.AmbientLight(0xffffff, 2.2);
    const sun = new THREE.DirectionalLight(0xffeedd, 3.8);
    sun.position.set(30, 45, 10);
    group.add(hemi, amb, sun);

    return [
      new THREE.Vector3(0, 3, 0),
      new THREE.Vector3(-25, 3, 15),
      new THREE.Vector3(25, 3, -25),
      new THREE.Vector3(5, 3, 28)
    ];
  }

  // ========================================================
  // 4. CYBER VOID ARENA
  // ========================================================
  buildCyberVoid(group) {
    this.addStarfield(group, 2000, 0x00f0ff);

    const darkGridMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.6 });
    const neonCyan = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const neonPink = new THREE.MeshBasicMaterial({ color: 0xff007f });

    // Multi-tiered cyber arenas
    this.createPlatform(group, 0, 0, 0, 60, 2, 60, darkGridMat, neonCyan);

    // Upper sniper towers
    this.createPlatform(group, 20, 10, 20, 14, 2, 14, darkGridMat, neonPink);
    this.createPlatform(group, -20, 10, -20, 14, 2, 14, darkGridMat, neonPink);
    this.createPlatform(group, 20, 10, -20, 14, 2, 14, darkGridMat, neonPink);
    this.createPlatform(group, -20, 10, 20, 14, 2, 14, darkGridMat, neonPink);

    // Center Elevated Cyber Core
    this.createPlatform(group, 0, 5, 0, 18, 2, 18, darkGridMat, neonCyan);


    // Jump pads leading to upper platforms
    this.createJumpPad(group, 10, 1.5, 10, 0x00f0ff);
    this.createJumpPad(group, -10, 1.5, -10, 0x00f0ff);
    this.createJumpPad(group, 10, 1.5, -10, 0x00f0ff);
    this.createJumpPad(group, -10, 1.5, 10, 0x00f0ff);

    // High intensity cyber arena lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0x111827, 2.8);
    const amb = new THREE.AmbientLight(0xffffff, 2.4);
    const p1 = new THREE.PointLight(0x00f0ff, 4.5, 60);
    p1.position.set(0, 12, 0);
    const p2 = new THREE.PointLight(0xff007f, 3.5, 60);
    p2.position.set(0, 6, 0);
    group.add(hemi, amb, p1, p2);

    return [
      new THREE.Vector3(0, 7.5, 0),
      new THREE.Vector3(20, 12.5, 20),
      new THREE.Vector3(-20, 12.5, -20),
      new THREE.Vector3(15, 2.5, 0),
      new THREE.Vector3(-15, 2.5, 0)
    ];
  }

  // ========================================================
  // 5. SHATTERED FLOOR (SINGULARITY COLLAPSE MAP)
  // ========================================================
  buildShatteredFloor(group) {
    this.addStarfield(group, 2500, 0xffb3a0);
    this.addBlackHole(group);

    const slabMat = new THREE.MeshStandardMaterial({ color: 0x3b2a3d, roughness: 0.7, metalness: 0.3 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xff3355 });
    const padColor = 0xffb3a0;

    // Static core island in the middle, with two jump pads
    this.createPlatform(group, 0, 0, 0, 12, 3, 12, slabMat, glowMat);
    this.createJumpPad(group, 4, 1.66, 4, padColor);
    this.createJumpPad(group, -4, 1.66, -4, padColor);

    // Shattered pieces of floor that orbit the core and bob up and down
    const TILE_COUNT = 10;
    const tileH = 1.2;
    for (let i = 0; i < TILE_COUNT; i++) {
      const w = 6 + (i % 3) * 1.5;
      const d = 5 + (i % 2) * 2;
      const size = new THREE.Vector3(w, tileH, d);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, tileH, d), slabMat);
      group.add(mesh);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.12, d + 0.2), glowMat);
      edge.position.set(0, tileH / 2 + 0.02, 0);
      mesh.add(edge);

      // Three orbit rings; the inner ring is the one with jump pads
      const ring = i % 3;
      const radius = 16 + ring * 8;
      const dir = i % 2 ? 1 : -1;
      const state = { angle: (i / TILE_COUNT) * Math.PI * 2, t: i * 0.7 };
      const speed = dir * (3 / radius);            // about 3 units per second around the orbit
      const baseY = 4 + ring * 2.5;
      const bob = 1.2 + (i % 2) * 0.6;
      const place = (s) => new THREE.Vector3(
        Math.cos(s.angle) * radius,
        baseY + Math.sin(s.t * 0.6) * bob,
        Math.sin(s.angle) * radius
      );

      mesh.position.copy(place(state));
      const box = new THREE.Box3();
      box.setFromCenterAndSize(mesh.position, size);
      box.userData = { delta: { x: 0, y: 0, z: 0 } };
      this.colliders.push(box);

      const prev = mesh.position.clone();
      this.animatedObjects.push({
        update: (dt) => {
          state.angle += speed * dt;
          state.t += dt;
          mesh.position.copy(place(state));
          box.setFromCenterAndSize(mesh.position, size);
          // How far the tile moved this frame, so the controller can carry a player standing on it
          box.userData.delta = {
            x: mesh.position.x - prev.x,
            y: mesh.position.y - prev.y,
            z: mesh.position.z - prev.z
          };
          prev.copy(mesh.position);
        }
      });

      // Some tiles carry a jump pad that moves with them
      if (ring === 0) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.3, 16), new THREE.MeshBasicMaterial({ color: padColor }));
        pad.position.set(0, tileH / 2 + 0.16, 0);
        mesh.add(pad);
        this.colliders.jumpPads.push({
          get x() { return mesh.position.x; },
          get y() { return mesh.position.y + tileH / 2 + 0.31; },
          get z() { return mesh.position.z; },
          r: 1.5
        });
      }
    }

    // HIGH VISIBILITY LIGHTING
    const hemi = new THREE.HemisphereLight(0xffe0d0, 0x442233, 2.4);
    const amb = new THREE.AmbientLight(0xffffff, 2.0);
    const dir1 = new THREE.DirectionalLight(0xffffff, 3.0);
    dir1.position.set(30, 50, 30);
    group.add(hemi, amb, dir1);

    return [
      new THREE.Vector3(0, 3, 0),
      new THREE.Vector3(-4, 3, -4)
    ];
  }

  addBlackHole(group) {
    const blackHoleGroup = new THREE.Group();
    blackHoleGroup.position.set(0, -60, 0);
    blackHoleGroup.add(new THREE.Mesh(new THREE.SphereGeometry(35, 32, 32), new THREE.MeshBasicMaterial({ color: 0x000000 })));

    const diskGeo = new THREE.RingGeometry(38, 90, 64);
    diskGeo.rotateX(Math.PI / 2);
    const disk = new THREE.Mesh(diskGeo, new THREE.MeshBasicMaterial({
      color: 0xff3355, side: THREE.DoubleSide, transparent: true, opacity: 0.7
    }));
    blackHoleGroup.add(disk);
    group.add(blackHoleGroup);
    this.animatedObjects.push({ update: (dt) => { disk.rotation.y += dt * 0.4; } });
  }

  // Expanding fireball from the black hole
  playBlast() {
    if (!this.currentMapGroup) return;
    const geo = new THREE.SphereGeometry(1, 24, 24);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, -60, 0);
    const group = this.currentMapGroup;
    group.add(mesh);
    let t = 0;
    const obj = {
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / 1.6);
        mesh.scale.setScalar(1 + k * 130);
        mat.opacity = 0.9 * (1 - k);
        if (k >= 1) {
          group.remove(mesh);
          geo.dispose();
          mat.dispose();
          obj.done = true;
        }
      }
    };
    this.animatedObjects.push(obj);
  }

  // ========================================================
  // 6. HALO CITY (buildings on both banks, a shallow river through the middle)
  // ========================================================
  // TWIN HALLS: a flat plain with a two-storey building on each side (rooms, a door and stairs further back),
  // and four small huts around them
  buildTwinHalls(group) {
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x3a3f55, roughness: 0.8, metalness: 0.1 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2a3146, roughness: 0.5, metalness: 0.5 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5573, roughness: 0.6, metalness: 0.4 });
    const neonMat = new THREE.MeshBasicMaterial({ color: 0x9d4edd });
    this.createPlatform(group, 0, -0.5, 0, 260, 1, 200, groundMat);
    this.buildHaloBuilding(group, -40, 0, 1, 10, wallMat, neonMat, roofMat, 0);
    this.buildHaloBuilding(group, 40, 0, 1, 10, wallMat, neonMat, roofMat, 0);
    for (const [x, z] of [[-75, -40], [-75, 40], [75, -40], [75, 40]]) {
      this.buildHollowRoom(group, { x, z, w: 10, d: 10, h: 5, baseY: 0, facing: 1, wallMat, roofMat, doorW: 3 });
    }
    return [
      new THREE.Vector3(-95, 1, 0),
      new THREE.Vector3(95, 1, 0),
      new THREE.Vector3(-95, 1, -20),
      new THREE.Vector3(95, 1, 20)
    ];
  }

  buildHaloCity(group) {
    this.addStarfield(group, 1500, 0xc8b8ff);

    const groundMat = new THREE.MeshStandardMaterial({ color: 0x3a3f55, roughness: 0.8, metalness: 0.1 });
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x1b2433, roughness: 0.9 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b5573, roughness: 0.6, metalness: 0.4 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2a3146, roughness: 0.5, metalness: 0.5 });
    const neonMat = new THREE.MeshBasicMaterial({ color: 0x9d4edd });
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x1d6fb8, transparent: true, opacity: 0.7, roughness: 0.2, metalness: 0.1 });

    // Banks: solid ground on both sides of the river
    this.createPlatform(group, 0, -0.5, -65, 240, 1, 110, groundMat);
    this.createPlatform(group, 0, -0.5, 65, 240, 1, 110, groundMat);

    // River: a shallow channel between the banks that you can wade through
    this.createPlatform(group, 0, -0.375, 0, 240, 0.25, 20, bedMat);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(240, 20), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.15, 0);
    group.add(water);
    // Wading volume: controls.js slows the player inside it
    this.colliders.water = [new THREE.Box3(new THREE.Vector3(-120, -0.5, -10), new THREE.Vector3(120, -0.1, 10))];

    // Two low bridges across the river (deck top is flush with the banks, so you walk onto them)
    this.createPlatform(group, -30, 0, 0, 6, 0.5, 24, deckMat, neonMat);
    this.createPlatform(group, 30, 0, 0, 6, 0.5, 24, deckMat, neonMat);

    // Buildings along both banks. Each one is hollow with a doorway facing the river,
    // so you can walk inside. Its roof can be climbed onto.
    const xs = [-90, -70, -50, -30, -10, 10, 30, 50, 70, 90];
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1f2637, roughness: 0.7, metalness: 0.3 });
    xs.forEach((x, i) => {
      const hN = 10 + ((i * 7) % 5) * 4;
      const hS = 10 + ((i * 3 + 2) % 5) * 4;
      // North bank: door faces +z (toward the river). South bank: door faces -z.
      // Each building gets one of three staircase styles, so no two look the same
      this.buildHaloBuilding(group, x, -34, +1, hN, wallMat, neonMat, roofMat, i);
      this.buildHaloBuilding(group, x, 34, -1, hS, wallMat, neonMat, roofMat, i + 1);
    });

    // Jump pads: one in front of every building door, plus two on the banks
    xs.forEach((x) => {
      this.createJumpPad(group, x, 0.15, -24, 0x9d4edd);
      this.createJumpPad(group, x, 0.15, 24, 0x9d4edd);
    });
    this.createJumpPad(group, -60, 0.15, -18, 0x9d4edd);
    this.createJumpPad(group, 60, 0.15, 18, 0x9d4edd);

    // A treehouse in a tree out past the city, on the east side
    this.buildTreehouse(group, 140, 0);

    // A ring of light high above the city
    const ring = new THREE.Mesh(new THREE.TorusGeometry(260, 5, 16, 160), new THREE.MeshBasicMaterial({ color: 0x9d4edd }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 150, 0);
    group.add(ring);

    // HIGH VISIBILITY LIGHTING
    const hemi = new THREE.HemisphereLight(0xc8b8ff, 0x332244, 2.4);
    const amb = new THREE.AmbientLight(0xffffff, 1.8);
    const dir1 = new THREE.DirectionalLight(0xffffff, 3.0);
    dir1.position.set(30, 50, 30);
    group.add(hemi, amb, dir1);

    return [
      new THREE.Vector3(-100, 2, -60),
      new THREE.Vector3(100, 2, 60),
      new THREE.Vector3(-100, 2, 60),
      new THREE.Vector3(100, 2, -60)
    ];
  }

  // A run of solid steps. The run starts at coordinate `start` on `axis` ('x' or 'z') and
  // runs `length` units in direction `dir` (+1 or -1). `cross` is the other coordinate of the
  // run's centre line. Steps climb from baseY to topY, each rising at most 0.6 so the
  // controller can walk up them. Every step box reaches down to baseY, so the stairs are solid.
  buildStairRun(group, { axis, start, length, dir, cross, width, baseY, topY, mat }) {
    const n = Math.ceil((topY - baseY) / 0.6);
    const tread = length / n;
    for (let k = 0; k < n; k++) {
      const top = baseY + ((topY - baseY) * (k + 1)) / n;
      const h = top - baseY;
      const a0 = start + dir * k * tread;
      const a1 = start + dir * (k + 1) * tread;
      const c = (Math.min(a0, a1) + Math.max(a0, a1)) / 2;
      const sx = axis === 'x' ? tread : width;
      const sz = axis === 'x' ? width : tread;
      const cx = axis === 'x' ? c : cross;
      const cz = axis === 'x' ? cross : c;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), stairMaterial());
      mesh.position.set(cx, baseY + h / 2, cz);
      group.add(mesh);
      this.addBoxCollider(cx, baseY + h / 2, cz, sx, h, sz);
    }
  }

  // A hollow room with a doorway in its front wall (facing = +1 or -1 along z) and a solid roof.
  // Its floor is the ground at baseY. Walls, lintel and roof are solid, so you walk in through the door.
  buildHollowRoom(group, { x, z, w, d, h, baseY, facing, wallMat, roofMat, t = 0.8, doorW = 4 }) {
    const hw = w / 2, hd = d / 2;
    const frontZ = z + facing * (hd - t / 2);
    const backZ = z - facing * (hd - t / 2);
    const mid = baseY + h / 2;
    this.createWall(group, x, mid, backZ, w, h, t, wallMat);
    this.createWall(group, x - hw + t / 2, mid, z, t, h, d, wallMat);
    this.createWall(group, x + hw - t / 2, mid, z, t, h, d, wallMat);
    const pieceW = (w - doorW) / 2;
    const pieceX = doorW / 2 + pieceW / 2;
    this.createWall(group, x - pieceX, mid, frontZ, pieceW, h, t, wallMat);
    this.createWall(group, x + pieceX, mid, frontZ, pieceW, h, t, wallMat);
    this.createWall(group, x, baseY + h - 1, frontZ, doorW, 2, t, wallMat);
    this.createWall(group, x, baseY + h + 0.3, z, w, 0.6, d, roofMat);
  }

  // A hollow 16x14 building with a 4-wide doorway in its front wall. facing = +1 or -1
  // is the direction the door faces (along z). Walls, lintel and roof are all solid colliders,
  // so you walk in through the door and the side walls keep you inside.
  buildHaloBuilding(group, x, z, facing, h, wallMat, neonMat, roofMat, style = 0) {
    const w = 16, d = 14, t = 0.8, doorW = 4;
    const hw = w / 2, hd = d / 2;
    const frontZ = z + facing * (hd - t / 2);
    const backZ = z - facing * (hd - t / 2);

    // Back wall and both side walls
    this.createWall(group, x, h / 2, backZ, w, h, t, wallMat);
    this.createWall(group, x - hw + t / 2, h / 2, z, t, h, d, wallMat);
    this.createWall(group, x + hw - t / 2, h / 2, z, t, h, d, wallMat);

    // Front wall, split around the doorway
    const pieceW = (w - doorW) / 2;
    const pieceX = doorW / 2 + pieceW / 2;
    this.createWall(group, x - pieceX, h / 2, frontZ, pieceW, h, t, wallMat);
    this.createWall(group, x + pieceX, h / 2, frontZ, pieceW, h, t, wallMat);
    // Lintel above the doorway (the top 2 units of the front wall)
    this.createWall(group, x, h - 1, frontZ, doorW, 2, t, wallMat);

    // Roof: solid, you can stand on it
    this.createWall(group, x, h + 0.3, z, w, 0.6, d, roofMat);

    // Neon strip on the inside of the back wall, so the interior is readable
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w - 3, 0.3, 0.1), neonMat);
    strip.position.set(x, 3.5, backZ + facing * (t / 2 + 0.06));
    group.add(strip);

    this.buildHaloSecondFloor(group, x, z, facing, h, roofMat);
    this.buildHaloStairs(group, x, z, facing, h + 0.6, 1);
  }

  // Upper floor for a Halo building, reached by stairs inside the room that run up the
  // left-hand wall. The floor covers the rest of the room, so the stairwell stays open.
  buildHaloSecondFloor(group, x, z, facing, h, floorMat) {
    const w = 16, d = 14, t = 0.8, hw = w / 2, hd = d / 2;
    const H = Math.round((h * 0.5) / 0.6) * 0.6; // floor height, a whole number of steps
    const innerLeft = x - hw + t;
    const innerRight = x + hw - t;
    const innerFront = z + facing * (hd - t);
    const innerDepth = d - 2 * t;
    const well = 2.5;                 // width of the stairwell
    const sx0 = innerLeft + 0.2;      // stairwell runs from here...
    const sx1 = sx0 + well;           // ...to here

    // Stairs from the front of the room to the back, up to the floor height
    this.buildStairRun(group, { axis: 'z', start: innerFront, length: innerDepth, dir: -facing, cross: (sx0 + sx1) / 2, width: well, baseY: 0, topY: H, mat: null });

    // The floor: from the stairwell to the right-hand wall, top flush with the top step
    const floorW = innerRight - sx1;
    this.createPlatform(group, (sx1 + innerRight) / 2, H - 0.3, z, floorW, 0.6, innerDepth, floorMat);
  }

  // Stairs that wrap round the back of a Halo building and up its right-hand side.
  // They start at the front corner on that side, run back along the side wall, round the
  // back wall, and finish at the roof edge. side = +1 is the right-hand side.
  buildHaloStairs(group, x, z, f, topY, side) {
    const w = 16, d = 14, hw = w / 2, hd = d / 2, W = 2.5; // W = width of the stairs
    const frontZ = z + f * hd;
    const backZ = z - f * hd;
    const xr = x + side * hw;
    const L = d + w;                // the path length: side wall, then back wall
    const n = Math.ceil(topY / 0.6);
    const rise = topY / n;
    const tread = L / n;
    for (let k = 0; k < n; k++) {
      const top = (k + 1) * rise;
      const s = (k + 0.5) * tread;  // distance along the path to the middle of this step
      let cx, cz, sx, sz;
      if (s <= d) {
        // Along the side wall, from the front corner toward the back
        cx = xr + side * W / 2;
        cz = frontZ - f * s;
        sx = W; sz = tread;
      } else {
        // Across the back wall, from the side corner to the far side
        const s2 = s - d;
        cx = xr - side * s2;
        cz = backZ - f * W / 2;
        sx = tread; sz = W;
      }
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, top, sz), stairMaterial());
      mesh.position.set(cx, top / 2, cz);
      group.add(mesh);
      this.addBoxCollider(cx, top / 2, cz, sx, top, sz);
    }
  }

  // Helper creation methods
  createPlatform(parent, x, y, z, w, h, d, mat, trimMat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);

    if (trimMat) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.4, d + 0.2), trimMat);
      trim.position.set(x, y + h / 2 - 0.15, z);
      parent.add(trim);
    }

    this.addBoxCollider(x, y, z, w, h, d);
    return mesh;
  }

  createWall(parent, x, y, z, w, h, d, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    this.addBoxCollider(x, y, z, w, h, d);
  }

  createBridge(parent, x, y, z, w, h, d, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    this.addBoxCollider(x, y, z, w, h, d);
  }

  createEnergyPillar(parent, x, y, z, colorHex) {
    const pillarGeo = new THREE.CylinderGeometry(0.8, 0.8, 12, 16);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.2 });
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(x, y + 6, z);
    parent.add(p);

    const beamGeo = new THREE.CylinderGeometry(0.2, 0.2, 12, 8);
    const beamMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(x, y + 6, z);
    parent.add(beam);

    this.addBoxCollider(x, y + 6, z, 2, 12, 2);
  }

  createCoverCrate(parent, x, y, z, w, h, d, neonMat) {
    const crateGeo = new THREE.BoxGeometry(w, h, d);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });
    const crate = new THREE.Mesh(crateGeo, crateMat);
    crate.position.set(x, y, z);
    parent.add(crate);

    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.3, d + 0.1), neonMat);
    band.position.set(x, y, z);
    parent.add(band);

    this.addBoxCollider(x, y, z, w, h, d);
  }

  createJumpPad(parent, x, y, z, colorHex) {
    const padGeo = new THREE.CylinderGeometry(1.5, 1.8, 0.3, 16);
    const padMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(x, y, z);
    parent.add(pad);
    this.colliders.jumpPads.push({ x, y: y + 0.15, z, r: 1.5 });
  }

  addBoxCollider(x, y, z, w, h, d) {
    const halfW = w / 2;
    const halfH = h / 2;
    const halfD = d / 2;
    const box = new THREE.Box3(
      new THREE.Vector3(x - halfW, y - halfH, z - halfD),
      new THREE.Vector3(x + halfW, y + halfH, z + halfD)
    );
    this.colliders.push(box);
  }

  addStarfield(parent, count = 2000, color = 0xffffff) {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i += 3) {
      positions[i] = (Math.random() - 0.5) * 600;
      positions[i + 1] = Math.random() * 250 - 50;
      positions[i + 2] = (Math.random() - 0.5) * 600;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ size: 1.5, color: color, transparent: true, opacity: 0.8 });
    const points = new THREE.Points(geo, mat);
    parent.add(points);
  }

  // Thin glowing edges on the solid blocks of every map, so the shapes are easy to read.
  // Stairs, neon trims and thin strips are left alone.
  addBlockOutlines(group) {
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.45 });
    const blocks = [];
    group.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry || obj.geometry.type !== 'BoxGeometry') return;
      if (obj.material === sharedStairMat || obj.material.type === 'MeshBasicMaterial') return;
      const p = obj.geometry.parameters;
      if (Math.min(p.width, p.height, p.depth) < 0.6) return;
      blocks.push(obj);
    });
    blocks.forEach((obj) => {
      obj.add(new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry), edgeMat));
    });
  }

  update(delta, playerPos = null) {
    for (let i = 0; i < this.animatedObjects.length; i++) {
      this.animatedObjects[i].update(delta);
    }
    this.animatedObjects = this.animatedObjects.filter((o) => !o.done);
    this.updateLandscape(playerPos);
  }

  // ========================================================
  // DOGFIGHT: a flat plain, red on the west and blue on the east, a jet hangar
  // in the back and a garage for each team
  // ========================================================
  buildDogfight(group) {
    const redGround = new THREE.MeshStandardMaterial({ color: 0x4a2a2a, roughness: 1 });
    const blueGround = new THREE.MeshStandardMaterial({ color: 0x2a3a52, roughness: 1 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a4256, roughness: 0.6, metalness: 0.3 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: 0.7 });

    const west = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), redGround);
    west.rotation.x = -Math.PI / 2;
    west.position.set(-1000, 0, 0);
    const east = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), blueGround);
    east.rotation.x = -Math.PI / 2;
    east.position.set(1000, 0, 0);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(3, 2000), lineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.02, 0);
    group.add(west, east, line);

    // Light for the plain (other maps have their own lights, this one had none)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 2.2);
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.position.set(200, 400, 150);
    group.add(hemi, sun);

    // Solid floor under the whole plain, so you land on it instead of falling through
    this.addBoxCollider(0, -0.5, 0, 4000, 1, 4000);

    // Team garages (the car inside belongs to its team) and the jet hangar
    this.buildHollowRoom(group, { x: -150, z: 0, w: 30, d: 26, h: 10, baseY: 0, facing: +1, wallMat, roofMat, doorW: 8 });
    this.buildHollowRoom(group, { x: 150, z: 0, w: 30, d: 26, h: 10, baseY: 0, facing: -1, wallMat, roofMat, doorW: 8 });
    this.buildHollowRoom(group, { x: 0, z: -200, w: 60, d: 60, h: 22, baseY: 0, facing: +1, wallMat, roofMat, doorW: 14 });

    // Obstacles on the plain: tall towers and low barriers at fixed spots, so every pilot and driver
    // sees the same layout. Jets, cars and players collide with them.
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5a6070, roughness: 0.8 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 1 });
    const TOWERS = [[-70, -70], [-70, 70], [70, -70], [70, 70], [-25, 0], [25, 0], [0, -110], [0, 110]];
    const BARRIERS = [[-110, 0], [110, 0], [-45, 40], [45, -40]];
    for (const [x, z] of TOWERS) {
      const h = 40;
      const m = new THREE.Mesh(new THREE.BoxGeometry(8, h, 8), towerMat);
      m.position.set(x, h / 2, z);
      group.add(m);
      this.addBoxCollider(x, h / 2, z, 8, h, 8);
    }
    for (const [x, z] of BARRIERS) {
      const h = 6;
      const m = new THREE.Mesh(new THREE.BoxGeometry(20, h, 3), barrierMat);
      m.position.set(x, h / 2, z);
      group.add(m);
      this.addBoxCollider(x, h / 2, z, 20, h, 3);
    }

    // Sky: a dome from deep blue overhead to pale haze at the horizon, with a sun.
    // It is kept around the camera (see main.js), so it stays inside the far plane.
    const skyGeo = new THREE.SphereGeometry(900, 32, 16);
    const top = new THREE.Color(0x1a56b8);
    const horizon = new THREE.Color(0xc4e4ff);
    const c = new THREE.Color();
    const colors = [];
    const pos = skyGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = Math.pow(Math.max(0, pos.getY(i) / 900), 0.6);
      c.copy(horizon).lerp(top, t);
      colors.push(c.r, c.g, c.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    const skySun = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c1, fog: false }));
    skySun.position.set(400, 600, -500);
    group.add(sky, skySun);
    this.skyDome = sky;

    // Spawns are filtered by team in main.js (red on the west, blue on the east)
    const spawns = [];
    for (const z of [-30, -10, 10, 30]) {
      spawns.push({ x: -60, y: 4, z });
      spawns.push({ x: 60, y: 4, z });
    }
    return spawns;
  }

  // ---------- Endless landscape ----------
  startLandscape(mapGroup, mapId) {
    const cfg = LANDSCAPE[mapId] || LANDSCAPE.singularity;
    // The first map (Singularity Core) gets no landscape floor, only its own platforms
    if (mapId === 'singularity' || mapId === 'dogfight' || mapId === 'custom') {
      this.endless = null;
      this.scene.fog = null;
      return;
    }
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000),
      new THREE.MeshStandardMaterial({ color: cfg.ground, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = LANDSCAPE_Y;
    mapGroup.add(ground);
    // Solid floor under the whole landscape, so players land on it instead of falling through
    this.addBoxCollider(0, LANDSCAPE_Y - 0.5, 0, 8000, 1, 8000);
    this.scene.fog = new THREE.Fog(cfg.fog, 110, 320);

    // Shared geometry and materials for every prop of this map
    const A = {
      trunk: new THREE.BoxGeometry(0.7, 4, 0.7),
      trunkMat: new THREE.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 1 }),
      crown: new THREE.IcosahedronGeometry(2.2, 1),
      crownMat: new THREE.MeshStandardMaterial({ color: 0x2f8f3a, roughness: 0.9 }),
      boulder: new THREE.IcosahedronGeometry(1.6, 0),
      boulderMat: new THREE.MeshStandardMaterial({ color: 0x9a6a4a, roughness: 1 }),
      rock: new THREE.DodecahedronGeometry(1.4, 0),
      rockMat: new THREE.MeshStandardMaterial({ color: 0x5b6474, roughness: 0.9 }),
      crystal: new THREE.ConeGeometry(0.6, 4, 4),
      crystalMat: new THREE.MeshStandardMaterial({ color: 0x00f0ff, emissive: 0x00f0ff, emissiveIntensity: 0.6 }),
      rubble: new THREE.BoxGeometry(1.2, 0.8, 1.0),
      rubbleMat: new THREE.MeshStandardMaterial({ color: 0x3a3f4d, roughness: 0.8 }),
      crate: new THREE.BoxGeometry(1.6, 1.6, 1.6),
      crateMat: new THREE.MeshStandardMaterial({ color: 0x5b6474, roughness: 0.6, metalness: 0.4 }),
      pillar: new THREE.CylinderGeometry(0.6, 0.6, 6, 8),
      pillarMat: new THREE.MeshStandardMaterial({ color: 0x2a3146, emissive: 0x00f0ff, emissiveIntensity: 0.25, roughness: 0.5, metalness: 0.5 })
    };

    this.endless = {
      cfg, A, mapGroup,
      cells: new Map(),
      lastCx: null, lastCz: null
    };
  }

  // Makes one prop; returns its group and the solid box (centre, size) if it has one
  makeProp(kind, x, z, rng) {
    const A = this.endless.A;
    const g = new THREE.Group();
    const s = 0.8 + rng() * 0.6;
    const yaw = rng() * Math.PI * 2;
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    let box = null;

    if (kind === 'tree') {
      const trunk = new THREE.Mesh(A.trunk, A.trunkMat);
      trunk.position.y = 2 * s; trunk.scale.setScalar(s);
      const crown = new THREE.Mesh(A.crown, A.crownMat);
      crown.position.y = 5.2 * s; crown.scale.setScalar(s);
      g.add(trunk, crown);
      box = { cy: 2 * s, sx: 0.8 * s, sy: 4 * s, sz: 0.8 * s };
    } else if (kind === 'boulder' || kind === 'rock') {
      const geo = kind === 'boulder' ? A.boulder : A.rock;
      const mat = kind === 'boulder' ? A.boulderMat : A.rockMat;
      const m = new THREE.Mesh(geo, mat);
      m.position.y = 1.0 * s;
      m.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      m.scale.set(s, s * 0.8, s);
      g.add(m);
      box = { cy: 0.9 * s, sx: 2.4 * s, sy: 1.8 * s, sz: 2.4 * s };
    } else if (kind === 'crystal') {
      const m = new THREE.Mesh(A.crystal, A.crystalMat);
      m.position.y = 2 * s; m.scale.setScalar(s);
      g.add(m);
      box = { cy: 2 * s, sx: 1.2 * s, sy: 4 * s, sz: 1.2 * s };
    } else if (kind === 'crate') {
      const m = new THREE.Mesh(A.crate, A.crateMat);
      m.position.y = 0.8 * s; m.scale.setScalar(s);
      m.rotation.y = yaw;
      g.add(m);
      box = { cy: 0.8 * s, sx: 1.6 * s, sy: 1.6 * s, sz: 1.6 * s };
    } else if (kind === 'pillar') {
      const m = new THREE.Mesh(A.pillar, A.pillarMat);
      m.position.y = 3 * s; m.scale.setScalar(s);
      g.add(m);
      box = { cy: 3 * s, sx: 1.2 * s, sy: 6 * s, sz: 1.2 * s };
    } else if (kind === 'rubble') {
      const m = new THREE.Mesh(A.rubble, A.rubbleMat);
      m.position.y = 0.4 * s; m.scale.setScalar(s);
      g.add(m);
      box = { cy: 0.4 * s, sx: 1.2 * s, sy: 0.8 * s, sz: 1.0 * s };
    }
    return { group: g, box };
  }

  buildCell(cx, cz) {
    const e = this.endless;
    const rng = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0);
    const group = new THREE.Group();
    const boxes = [];
    if (!e.cfg.prop) { // this map has only its floor
      e.mapGroup.add(group);
      e.cells.set(cx + ',' + cz, { group, boxes });
      return;
    }
    for (let i = 0; i < PROPS_PER_CELL; i++) {
      const x = (cx + rng()) * CELL;
      const z = (cz + rng()) * CELL;
      // Keep the hand-built map area clear, and any reserved spots (like the treehouse)
      const excess = Math.max(Math.abs(x), Math.abs(z)) - e.cfg.core;
      if (excess < 0) continue;
      // Props thin out near the map and fill in farther away, so the edge fades in
      if (rng() > Math.min(1, excess / 80)) continue;
      if ((e.cfg.reserved || []).some((r) => Math.hypot(x - r.x, z - r.z) < r.r)) continue;
      const prop = this.makeProp(e.cfg.prop, x, z, rng);
      group.add(prop.group);
      if (prop.box) {
        const b = prop.box;
        const before = this.colliders.length;
        this.addBoxCollider(x, b.cy, z, b.sx, b.sy, b.sz);
        boxes.push(this.colliders[before]);
      }
    }
    e.mapGroup.add(group);
    e.cells.set(cx + ',' + cz, { group, boxes });
  }

  unloadCell(key) {
    const e = this.endless;
    const cell = e.cells.get(key);
    if (!cell) return;
    e.mapGroup.remove(cell.group);
    for (const box of cell.boxes) {
      const i = this.colliders.indexOf(box);
      if (i !== -1) this.colliders.splice(i, 1);
    }
    e.cells.delete(key);
  }

  updateLandscape(playerPos) {
    const e = this.endless;
    if (!e || !playerPos) return;
    const cx = Math.floor(playerPos.x / CELL);
    const cz = Math.floor(playerPos.z / CELL);
    if (cx === e.lastCx && cz === e.lastCz) return;
    e.lastCx = cx;
    e.lastCz = cz;

    const wanted = new Set();
    for (let dx = -CELL_RADIUS; dx <= CELL_RADIUS; dx++) {
      for (let dz = -CELL_RADIUS; dz <= CELL_RADIUS; dz++) {
        const key = (cx + dx) + ',' + (cz + dz);
        wanted.add(key);
        if (!e.cells.has(key)) this.buildCell(cx + dx, cz + dz);
      }
    }
    for (const key of [...e.cells.keys()]) {
      if (!wanted.has(key)) this.unloadCell(key);
    }
  }

  // A tree with a treehouse on top, reached by stairs
  buildTreehouse(group, x, z) {
    const bark = new THREE.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 1 });
    const leaves = new THREE.MeshStandardMaterial({ color: 0x2f8f3a, roughness: 0.9 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2e, roughness: 0.9 });

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8, 1.2), bark);
    trunk.position.set(x, 4, z);
    group.add(trunk);
    this.addBoxCollider(x, 4, z, 1.2, 8, 1.2);

    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(3.5, 1), leaves);
    crown.position.set(x, 9, z);
    group.add(crown);

    // Platform at height 6.5, with the stairs running up to it along x
    this.createPlatform(group, x, 6, z, 7, 1, 7, wood, wood);
    this.buildStairRun(group, { axis: 'x', start: x - 11, length: 7.5, dir: +1, cross: z, width: 2.5, baseY: 0, topY: 6.5, mat: null });
    this.buildHollowRoom(group, { x, z, w: 4, d: 4, h: 3, baseY: 6.5, facing: +1, wallMat: wood, roofMat: wood });
  }
}

// Random spawn that is as far as possible from living pilots, so nobody can wait next to a spawn.
// Picks at random among the safest half of the spawn points, so it is not predictable.
export function pickSafeSpawn(spawns, foePositions, random = Math.random) {
  if (!spawns || spawns.length === 0) return { x: 0, y: 4, z: 0 };
  const scored = spawns.map((s) => {
    let nearest = Infinity;
    for (const f of foePositions) nearest = Math.min(nearest, Math.hypot(f.x - s.x, f.z - s.z));
    return { s, nearest };
  });
  scored.sort((a, b) => b.nearest - a.nearest);
  const pool = scored.slice(0, Math.max(1, Math.ceil(scored.length / 2)));
  return pool[Math.floor(random() * pool.length)].s;
}
