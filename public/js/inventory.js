// Inventory: a hotbar along the bottom of the screen, and a full inventory screen (I) with a card per item.
// Number keys 1-3 select a slot on the dogfight server. Clicking a card selects it too.

const FONT = 'var(--font-display)';

function box(css, id) {
  const el = document.createElement('div');
  if (id) el.id = id;
  el.style.cssText = css;
  return el;
}

export class InventoryPanel {
  // setCursorFree(true) frees the mouse for the inventory screen; setCursorFree(false) gives it back to the game
  constructor(setCursorFree) {
    this.setCursorFree = setCursorFree;
    this.visible = false;
    this.open = false;
    this.items = [];
    this.note = '';
    this.selected = 0;
    this.sig = '';

    this.hotbar = box(`position:fixed; left:50%; bottom:16px; transform:translateX(-50%); z-index:45; display:none; gap:8px; align-items:flex-end; font-family:${FONT}; color:#e6f7ff; pointer-events:none;`, 'inventory-hotbar');
    document.body.appendChild(this.hotbar);

    this.screen = box(`position:fixed; inset:0; z-index:90; display:none; align-items:center; justify-content:center; background:rgba(3,6,12,0.7); font-family:${FONT}; color:#e6f7ff;`, 'inventory-screen');
    this.panel = box('background:rgba(8,14,26,0.96); border:1px solid rgba(120,200,255,0.3); border-radius:10px; padding:20px; width:min(620px, 90vw); box-sizing:border-box;');
    this.screen.appendChild(this.panel);
    this.screen.addEventListener('click', (e) => {
      if (e.target === this.screen) this.close();
    });
    document.body.appendChild(this.screen);
  }

  // items: [{ id, name, count, desc }]; note is shown instead when there are no items
  update(visible, items, note) {
    this.visible = visible;
    this.items = items;
    this.note = note;
    if (this.selected >= items.length) this.selected = 0;
    if (!visible && this.open) this.close();
    const sig = JSON.stringify([visible, items, note, this.selected]);
    if (sig !== this.sig) {
      this.sig = sig;
      this.render();
    }
  }

  // Number keys: select the item in that slot
  select(n) {
    if (!this.visible || n < 1 || n > this.items.length) return;
    this.selected = n - 1;
    this.sig = '';
    this.render();
  }

  toggle() {
    if (this.open) this.close();
    else if (this.visible) this.openScreen();
  }

  openScreen() {
    this.open = true;
    this.screen.style.display = 'flex';
    this.setCursorFree(true);
    this.renderScreen();
  }

  close() {
    this.open = false;
    this.screen.style.display = 'none';
    this.setCursorFree(false);
  }

  render() {
    this.hotbar.style.display = this.visible ? 'flex' : 'none';
    this.hotbar.textContent = '';
    if (this.visible) {
      if (this.items.length) {
        this.items.forEach((it, i) => this.hotbar.appendChild(this.slot(it, i)));
      } else if (this.note) {
        const n = box('background:rgba(5,10,20,0.75); border-radius:6px; padding:8px 12px; font-size:0.7rem; letter-spacing:1px;');
        n.textContent = this.note;
        this.hotbar.appendChild(n);
      }
    }
    if (this.open) this.renderScreen();
  }

  slot(it, i) {
    const on = i === this.selected;
    const s = box(`width:92px; padding:8px 6px; text-align:center; background:rgba(5,10,20,0.78); border:2px solid ${on ? '#7fd8ff' : 'rgba(120,200,255,0.25)'}; border-radius:8px; box-shadow:${on ? '0 0 12px rgba(127,216,255,0.6)' : 'none'};`);
    const key = box('font-size:0.65rem; opacity:0.6;');
    key.textContent = String(i + 1);
    const name = box('font-size:0.7rem; letter-spacing:1px; margin:4px 0;');
    name.textContent = it.name;
    const count = box('font-size:1rem;');
    count.textContent = it.count;
    s.append(key, name, count);
    return s;
  }

  renderScreen() {
    this.panel.textContent = '';
    const title = box('font-size:1rem; letter-spacing:3px; margin-bottom:6px;');
    title.textContent = 'INVENTORY';
    const hint = box('font-size:0.7rem; opacity:0.6; margin-bottom:14px;');
    hint.textContent = 'Click an item to select it. Press I to close.';
    const grid = box('display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:10px;');
    if (!this.items.length) {
      grid.textContent = this.note;
    } else {
      this.items.forEach((it, i) => grid.appendChild(this.card(it, i)));
    }
    this.panel.append(title, hint, grid);
  }

  card(it, i) {
    const on = i === this.selected;
    const c = box(`padding:12px; background:rgba(5,10,20,0.8); border:2px solid ${on ? '#7fd8ff' : 'rgba(120,200,255,0.2)'}; border-radius:8px; cursor:pointer;`);
    const top = box('display:flex; justify-content:space-between; align-items:baseline; margin-bottom:6px;');
    const name = box('font-size:0.85rem; letter-spacing:1px;');
    name.textContent = it.name;
    const count = box('font-size:1rem;');
    count.textContent = it.count;
    top.append(name, count);
    const desc = box('font-size:0.7rem; opacity:0.75; line-height:1.4;');
    desc.textContent = it.desc;
    const key = box('font-size:0.65rem; opacity:0.5; margin-top:8px;');
    key.textContent = `Slot ${i + 1}`;
    c.append(top, desc, key);
    c.addEventListener('click', () => {
      this.selected = i;
      this.sig = '';
      this.renderScreen();
      this.render();
    });
    return c;
  }
}
