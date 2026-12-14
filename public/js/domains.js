// EVENT HORIZON - DOMAIN EXPANSIONS (overlord only)
// The overlord casts a domain: a dome around them that lasts 12 seconds. Pilots inside feel its effect.
// The cast is written to the room (rooms/{room}/domain); every client applies it to itself.
import * as THREE from 'three';

export const DOMAIN_RADIUS = 25;      // metres
export const DOMAIN_LIFE_MS = 12000;  // how long the dome stays up
export const DOMAIN_COOLDOWN_MS = 45000;

// effect: freeze | burn | slow | pull | crush | sentence
export const DOMAINS = [
  { id: 1, name: 'Unlimited Void', user: 'Satoru Gojo', color: 0x9fd8ff, effect: 'freeze', freezeMs: 6000, note: 'Pilots inside are frozen for 6 seconds' },
  { id: 2, name: 'Malevolent Shrine', user: 'Ryomen Sukuna', color: 0xff3344, effect: 'burn', dps: 60, note: '60 damage per second while inside' },
  { id: 3, name: 'Chimera Shadow Garden', user: 'Megumi Fushiguro', color: 0x33ff99, effect: 'slow', factor: 0.5, note: 'Movement halved while inside' },
  { id: 4, name: 'Horizon of the Captivating Skandha', user: 'Dagon', color: 0x3366ff, effect: 'pull', pullSpeed: 14, note: 'Pulled toward the centre' },
  { id: 5, name: 'Graveyard Domain', user: 'Smallpox Deity', color: 0x88ff44, effect: 'burn', dps: 15, note: '15 damage per second while inside' },
  { id: 6, name: 'Coffin of the Iron Mountain', user: 'Jogo', color: 0xff8833, effect: 'crush', damage: 100, note: '100 damage to everyone inside when cast' },
  { id: 7, name: 'Self-Embodiment of Perfection', user: 'Mahito', color: 0xcc66ff, effect: 'slow', factor: 0.5, heal: true, note: 'Pilots inside are slowed; the overlord heals to full' },
  { id: 8, name: 'Deadly Sentencing', user: 'Hiromi Higuruma', color: 0xffe066, effect: 'sentence', freezeMs: 5000, note: 'Frozen for 5 seconds, then killed if still inside' }
];

export class DomainSystem {
  constructor(scene) {
    this.scene = scene;
    this.dome = null;
    this.current = null;    // the dome on screen: { def, center, endMs, mine }
    this.sentence = null;   // Deadly Sentencing waiting to finish: { at, center }
    this.seen = 0;          // the last cast time handled, so each cast runs once
    this.frozenUntil = 0;   // game clock (ms) until the local pilot is frozen
    this.slow = 1;          // movement multiplier while inside a slowing dome
    this.pullSpeed = 0;     // pull toward the centre while inside a pulling dome
    this.burnAcc = 0;       // burn damage builds up and lands twice a second
  }

  frozen(nowMs) {
    return nowMs < this.frozenUntil;
  }

  // A cast arrived from the room. ctx: { myUid, pos, dead, chat, takeDamage, heal }
  receive(p, nowMs, ctx) {
    const def = DOMAINS.find((d) => d.id === p.id);
    if (!def || !p.at || p.at === this.seen) return;
    this.seen = p.at;
    if (nowMs - p.at > DOMAIN_LIFE_MS) return; // cast before we joined; too old to start
    this.clearDome();

    const center = new THREE.Vector3(p.x, p.y, p.z);
    const mine = !!p.byId && p.byId === ctx.myUid;
    this.current = { def, center, endMs: p.at + DOMAIN_LIFE_MS, mine };
    this.buildDome(def, center);
    ctx.chat(`${def.name} (${def.user}) by ${p.by || 'OVERLORD'}. ${def.note}.`);

    if (mine) {
      if (def.heal) ctx.heal();
      return; // the caster is not affected by their own domain, except for the heal
    }
    if (ctx.dead || ctx.pos.distanceTo(center) > DOMAIN_RADIUS) return;

    // One-off effects happen when the dome first reaches a pilot who is inside it
    if (def.effect === 'freeze') {
      this.frozenUntil = nowMs + def.freezeMs;
    } else if (def.effect === 'crush') {
      ctx.takeDamage(def.damage);
    } else if (def.effect === 'sentence') {
      this.frozenUntil = nowMs + def.freezeMs;
      this.sentence = { at: p.at + def.freezeMs, center };
    }
  }

  // Runs every frame. ctx: { pos, dead, takeDamage, kill, push(dx, dz) }
  update(dt, nowMs, ctx) {
    const c = this.current;
    let inside = false;
    if (c) {
      if (nowMs >= c.endMs) {
        this.clearDome();
      } else {
        this.animateDome(nowMs);
        inside = !c.mine && !ctx.dead && ctx.pos.distanceTo(c.center) <= DOMAIN_RADIUS;
        const def = c.def;
        this.slow = inside && def.effect === 'slow' ? def.factor : 1;
        this.pullSpeed = inside && def.effect === 'pull' ? def.pullSpeed : 0;
        if (inside && def.effect === 'burn') {
          this.burnAcc += dt;
          if (this.burnAcc >= 0.5) {
            ctx.takeDamage(def.dps * this.burnAcc);
            this.burnAcc = 0;
          }
        }
        if (inside && def.effect === 'pull') {
          const dir = new THREE.Vector3(c.center.x - ctx.pos.x, 0, c.center.z - ctx.pos.z);
          if (dir.lengthSq() > 1) {
            dir.normalize();
            ctx.push(dir.x * def.pullSpeed * dt * 4, dir.z * def.pullSpeed * dt * 4);
          }
        }
      }
    }
    if (!c || !inside) {
      if (!c || c.def.effect !== 'slow') this.slow = 1;
      if (!c || c.def.effect !== 'pull') this.pullSpeed = 0;
    }

    // Deadly Sentencing: when the freeze ends, anyone still inside is killed
    if (this.sentence && nowMs >= this.sentence.at) {
      const s = this.sentence;
      this.sentence = null;
      if (!ctx.dead && ctx.pos.distanceTo(s.center) <= DOMAIN_RADIUS) ctx.kill();
    }
  }

  buildDome(def, center) {
    this.removeMesh();
    const group = new THREE.Group();
    group.position.copy(center);
    const solid = new THREE.Mesh(
      new THREE.SphereGeometry(DOMAIN_RADIUS, 32, 20),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })
    );
    const lines = new THREE.Mesh(
      new THREE.SphereGeometry(DOMAIN_RADIUS, 16, 10),
      new THREE.MeshBasicMaterial({ color: def.color, wireframe: true, transparent: true, opacity: 0.45 })
    );
    group.add(solid, lines);
    this.scene.add(group);
    this.dome = group;
  }

  animateDome(nowMs) {
    if (!this.dome) return;
    const pulse = 1 + 0.015 * Math.sin(nowMs / 180);
    this.dome.scale.setScalar(pulse);
  }

  removeMesh() {
    if (!this.dome) return;
    this.scene.remove(this.dome);
    this.dome.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.dome = null;
  }

  clearDome() {
    this.removeMesh();
    this.current = null;
    this.slow = 1;
    this.pullSpeed = 0;
  }
}

// The K menu: the overlord picks a domain by clicking it or pressing 1-8.
let menuEl = null;
export function isDomainMenuOpen() {
  return !!menuEl;
}

export function closeDomainMenu() {
  if (menuEl) {
    menuEl.remove();
    menuEl = null;
  }
}

export function openDomainMenu(onPick, cooldownLeftMs) {
  if (menuEl) return;
  const cool = cooldownLeftMs > 0 ? `Recharging: ${Math.ceil(cooldownLeftMs / 1000)}s` : 'Ready';
  menuEl = document.createElement('div');
  menuEl.id = 'domain-menu';
  menuEl.style.cssText = 'position:fixed; inset:0; z-index:200; background:rgba(3,6,12,0.8); display:flex; align-items:center; justify-content:center; font-family:inherit; color:#e6f7ff;';
  const rows = DOMAINS.map((d) => `
    <button data-id="${d.id}" style="display:flex; gap:10px; align-items:center; width:100%; text-align:left; padding:8px 10px; margin:4px 0; background:rgba(255,255,255,0.04); border:1px solid #${d.color.toString(16).padStart(6, '0')}; border-radius:4px; color:#e6f7ff; cursor:pointer;">
      <span style="font-weight:bold; min-width:18px;">${d.id}</span>
      <span style="flex:1;">
        <b style="color:#${d.color.toString(16).padStart(6, '0')};">${d.name}</b>
        <span style="display:block; font-size:0.78rem; opacity:0.75;">${d.user} - ${d.note}</span>
      </span>
    </button>`).join('');
  menuEl.innerHTML = `
    <div style="background:#070d18; border:1px solid rgba(0,240,255,0.4); border-radius:8px; padding:18px; width:min(560px, 92vw); max-height:90vh; overflow:auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <b style="letter-spacing:1px;">DOMAIN EXPANSIONS (OVERLORD)</b>
        <span style="font-size:0.8rem; opacity:0.8;">${cool}</span>
      </div>
      <div style="font-size:0.78rem; opacity:0.7; margin-bottom:6px;">Each dome lasts 12 seconds around you. Press K or Esc to close.</div>
      ${rows}
    </div>`;
  menuEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-id]');
    if (!btn) return;
    onPick(Number(btn.dataset.id));
  });
  document.body.appendChild(menuEl);
}
