// EVENT HORIZON - OFFLINE PASSCODE LOCK
// Shows a full-screen lock whenever the game truly loses its connection to Firebase
// (Firebase's own ".info/connected" flag -- more reliable than navigator.onLine, which
// stays "true" on a dead Wi-Fi link that can't actually reach anything). While locked,
// typing a passcode unlocks play until you reconnect. The admin sets/rotates the current
// passcode from admin.html; past passcodes keep working for anyone who cached them
// while they were last online, since a genuinely offline client can never fetch a brand
// new one from the database.

const CACHE_KEY = 'eh_offline_codes';

export class OfflineLock {
  constructor(db) {
    this.db = db;
    this.unlockedUntilReconnect = false;
    this.validCodes = this.loadCache();
    this.el = null;
  }

  loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify([...this.validCodes])); } catch (_) { /* private mode etc. */ }
  }

  ensureEl() {
    if (this.el) return this.el;
    const el = document.createElement('div');
    el.id = 'offline-lock-screen';
    el.innerHTML = `
      <div class="offline-lock-card">
        <h2>NO CONNECTION</h2>
        <p>The link to Event Horizon's servers dropped. Enter the offline passcode to keep playing, or reconnect to the internet to continue normally.</p>
        <input type="text" id="offline-lock-input" autocomplete="off" placeholder="PASSCODE" />
        <button id="offline-lock-submit" class="sci-btn primary">UNLOCK</button>
        <div id="offline-lock-msg"></div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    el.querySelector('#offline-lock-submit').addEventListener('click', () => this.tryUnlock());
    el.querySelector('#offline-lock-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.tryUnlock();
    });
    return el;
  }

  tryUnlock() {
    const el = this.ensureEl();
    const input = el.querySelector('#offline-lock-input');
    const msg = el.querySelector('#offline-lock-msg');
    const code = (input.value || '').trim();
    if (code && this.validCodes.has(code)) {
      this.unlockedUntilReconnect = true;
      msg.textContent = '';
      input.value = '';
      this.hide();
    } else {
      msg.textContent = 'Wrong passcode.';
    }
  }

  show() {
    if (this.unlockedUntilReconnect) return; // already unlocked for this outage
    this.ensureEl().classList.add('active');
  }

  hide() {
    if (this.el) this.el.classList.remove('active');
  }

  init() {
    if (!this.db) return;
    // Cache every passcode seen while online, so a later offline check has something to compare against.
    this.db.ref('offlinePasscode/current').on('value', (snap) => {
      const v = snap.val();
      if (v) { this.validCodes.add(String(v)); this.saveCache(); }
    });
    this.db.ref('offlinePasscode/history').on('value', (snap) => {
      const v = snap.val() || {};
      Object.keys(v).forEach((code) => this.validCodes.add(code));
      this.saveCache();
    });

    this.db.ref('.info/connected').on('value', (snap) => {
      if (snap.val() === true) {
        this.unlockedUntilReconnect = false;
        this.hide();
      } else {
        this.show();
      }
    });
  }
}
