// EVENT HORIZON - STAFF ROLES AND PILOT ROSTER
// Roles: map (manage maps), cheats (cheat switches), core (pilot roster, grants, broadcast, collapse).
// The overlord has all of them and is the only account that can change roles.
// Rules on the server enforce this; the checks here only decide what the admin console shows.
import { SKIN_DEFINITIONS } from './skins.js';
import { getDatabase } from './multiplayer.js';

export const ROLE_KEYS = ['map', 'cheats', 'core'];
export const ROLE_LABELS = { map: 'Map Admin', cheats: 'Cheats Admin', core: 'Core Admin' };

function cloud() {
  return window.firebase && window.firebase.firestore ? window.firebase.firestore() : null;
}

export function cleanRoles(roles) {
  const out = {};
  ROLE_KEYS.forEach((k) => { out[k] = !!(roles && roles[k]); });
  return out;
}

// Every pilot account the game has saved (overlord and core admins)
export async function listPilots(limit = 500) {
  const db = cloud();
  if (!db) throw new Error('Cloud is not connected.');
  const snap = await db.collection('pilots').limit(limit).get();
  return snap.docs.map((d) => {
    const x = d.data() || {};
    return {
      uid: d.id,
      name: x.name || 'Unnamed pilot',
      level: x.level || 1,
      credits: x.credits || 0,
      unlockedSkins: Array.isArray(x.unlockedSkins) ? x.unlockedSkins : [],
      unlockedWeapons: Array.isArray(x.unlockedWeapons) ? x.unlockedWeapons : [],
      ammoGrant: x.ammoGrant === true
    };
  });
}

// Core or overlord: gives a pilot infinite ammo (or takes it back). The pilot gets it on their next load.
export async function setAmmoGrant(uid, on) {
  const db = cloud();
  if (!db) throw new Error('Cloud is not connected.');
  await db.collection('pilots').doc(uid).update({ ammoGrant: !!on });
}

// Current roles for every account that has one (overlord only)
export async function listStaffRoles() {
  const db = cloud();
  if (!db) throw new Error('Cloud is not connected.');
  const snap = await db.collection('staff').get();
  const out = {};
  snap.forEach((d) => { out[d.id] = cleanRoles(d.data()); });
  return out;
}

// Overlord only: writes the roles to Firestore (for core grants) and to the database (for map rules)
export async function saveStaffRoles(uid, roles) {
  const db = cloud();
  if (!db) throw new Error('Cloud is not connected.');
  const clean = cleanRoles(roles);
  const by = (window.firebase.auth().currentUser || {}).email || '';
  await db.collection('staff').doc(uid).set({ ...clean, by, at: Date.now() });
  const rtdb = await getDatabase();
  await rtdb.ref(`staff/${uid}`).set(clean);
  return clean;
}

// Core or overlord: adds credits, unlocks a suit or a weapon for a pilot.
// A pilot who is online keeps their own copy until their next save, so grants show up on their next load.
export async function givePilot(uid, { credits = 0, skin = null, weapon = null }) {
  const db = cloud();
  if (!db) throw new Error('Cloud is not connected.');
  const F = window.firebase.firestore.FieldValue;
  const patch = {};
  if (credits) patch.credits = F.increment(Math.floor(credits));
  if (skin) {
    if (!SKIN_DEFINITIONS[skin]) throw new Error('Unknown suit.');
    patch.unlockedSkins = F.arrayUnion(skin);
  }
  if (weapon) patch.unlockedWeapons = F.arrayUnion(weapon);
  if (Object.keys(patch).length === 0) return;
  await db.collection('pilots').doc(uid).update(patch);
}

function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function roleBadges(roles) {
  if (!roles) return '<span style="color:var(--text-muted);">no staff role</span>';
  const names = ROLE_KEYS.filter((k) => roles[k]).map((k) => ROLE_LABELS[k]);
  return names.length ? esc(names.join(', ')) : '<span style="color:var(--text-muted);">no staff role</span>';
}

// Draws the pilot list. canGrant: core or overlord. canRoles: overlord only.
export function renderPilots(container, pilots, staffRoles, { canGrant, canRoles, filter = '' }) {
  container.innerHTML = '';
  const q = filter.trim().toLowerCase();
  const shown = pilots.filter((p) => !q || p.name.toLowerCase().includes(q) || p.uid.toLowerCase().includes(q));
  if (shown.length === 0) {
    container.innerHTML = '<div style="color:var(--text-muted); font-style:italic;">No pilots match.</div>';
    return;
  }
  const suitOptions = Object.keys(SKIN_DEFINITIONS)
    .map((id) => `<option value="${esc(id)}">${esc(SKIN_DEFINITIONS[id].name)}</option>`)
    .join('');

  shown.forEach((p) => {
    const row = document.createElement('div');
    row.style.cssText = 'background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); border-radius:5px; padding:10px; display:flex; flex-direction:column; gap:8px;';
    const roles = staffRoles[p.uid];
    row.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
        <div>
          <b style="color:#fff;">${esc(p.name)}</b>
          <span style="font-size:0.75rem; color:var(--text-muted);">LVL ${p.level} | ${p.credits.toLocaleString()} CR | ID ${esc(p.uid.substring(0, 10))}</span>
        </div>
        <div style="font-size:0.8rem;">${roleBadges(roles)}</div>
      </div>
      ${canGrant ? `
      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        <button class="sci-btn pilot-ammo" style="padding:6px 10px; font-size:0.75rem;">${p.ammoGrant ? 'INFINITE AMMO: ON (TAKE BACK)' : 'INFINITE AMMO: OFF (GIVE)'}</button>
        <input type="number" class="sci-input pilot-credits" min="1" step="1" placeholder="Credits" style="width:110px;">
        <button class="sci-btn pilot-give-credits" style="padding:6px 10px; font-size:0.75rem;">GIVE CREDITS</button>
        <select class="sci-input pilot-skin" style="min-width:160px;"><option value="">Pick a suit</option>${suitOptions}</select>
        <button class="sci-btn pilot-give-skin" style="padding:6px 10px; font-size:0.75rem;">UNLOCK SUIT</button>
      </div>` : ''}
      ${canRoles ? `
      <div style="display:flex; gap:12px; flex-wrap:wrap; align-items:center; font-size:0.8rem;">
        ${ROLE_KEYS.map((k) => `<label style="display:flex; gap:4px; align-items:center;"><input type="checkbox" class="pilot-role" data-role="${k}" ${roles && roles[k] ? 'checked' : ''}> ${ROLE_LABELS[k]}</label>`).join('')}
        <button class="sci-btn pilot-save-roles" style="padding:6px 10px; font-size:0.75rem;">SAVE ROLES</button>
      </div>` : ''}
    `;

    if (canGrant) {
      row.querySelector('.pilot-ammo').addEventListener('click', async (ev) => {
        const on = !p.ammoGrant;
        try {
          await setAmmoGrant(p.uid, on);
          p.ammoGrant = on;
          ev.currentTarget.textContent = on ? 'INFINITE AMMO: ON (TAKE BACK)' : 'INFINITE AMMO: OFF (GIVE)';
          alert(on ? `${p.name} now has infinite ammo from their next load.` : `Infinite ammo taken back from ${p.name}.`);
        } catch (e) {
          alert('Could not change infinite ammo: ' + (e.message || e));
        }
      });

      row.querySelector('.pilot-give-credits').addEventListener('click', async () => {
        const amount = Number(row.querySelector('.pilot-credits').value);
        if (!(amount > 0)) return alert('Enter an amount of credits above 0.');
        try {
          await givePilot(p.uid, { credits: amount });
          alert(`Gave ${amount.toLocaleString()} CR to ${p.name}.`);
        } catch (e) {
          alert('Could not give credits: ' + (e.message || e));
        }
      });
      row.querySelector('.pilot-give-skin').addEventListener('click', async () => {
        const skin = row.querySelector('.pilot-skin').value;
        if (!skin) return alert('Pick a suit first.');
        try {
          await givePilot(p.uid, { skin });
          alert(`Unlocked ${SKIN_DEFINITIONS[skin].name} for ${p.name}.`);
        } catch (e) {
          alert('Could not unlock suit: ' + (e.message || e));
        }
      });
    }

    if (canRoles) {
      row.querySelector('.pilot-save-roles').addEventListener('click', async () => {
        const next = {};
        row.querySelectorAll('.pilot-role').forEach((box) => { next[box.dataset.role] = box.checked; });
        try {
          await saveStaffRoles(p.uid, next);
          staffRoles[p.uid] = cleanRoles(next);
          alert(`Saved roles for ${p.name}.`);
        } catch (e) {
          alert('Could not save roles: ' + (e.message || e));
        }
      });
    }

    container.appendChild(row);
  });
}
