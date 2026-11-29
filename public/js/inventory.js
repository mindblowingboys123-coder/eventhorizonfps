// Inventory: a hotbar along the bottom of the screen, and a full inventory screen (I) with a card per item.
// Scrolling the mouse wheel cycles through the items you can equip. Clicking a card equips it too.

const FONT = 'var(--font-display)';

function box(css, id) {
  const el = document.createElement('div');
  if (id) el.id = id;
  el.style.cssText = css;
  return el;
}

export class InventoryPanel {
  // setCursorFree(true) frees the mouse for the inventory screen; setCursorFree(false) gives it back to the game.
  // onSelect(id) equips an item; only items with selectable: true can be equipped.
  constructor(setCursorFree, onSelect) {
    this.setCursorFree = setCursorFree;
    this.onSelect = onSelect;
    this.visible = false;
    this.open = false;
    this.items = [];
    this.note = '';
    this.selectedId = null;
    this.sig = '';

    this.hotbar = box(`position:fixed; left:50%; bottom:56px; transform:translateX(-50%); z-index:45; display:none; gap:6px; align-items:flex-end; justify-content:center; flex-wrap:wrap; width:94vw; max-width:1100px; font-family:${FONT}; color:#e6f7ff; pointer-events:none;`, 'inventory-hotbar');
    document.body.appendChild(this.hotbar);

    this.screen = box(`position:fixed; inset:0; z-index:90; display:none; align-items:center; justify-content:center; background:rgba(3,6,12,0.7); font-family:${FONT}; color:#e6f7ff;`, 'inventory-screen');
    this.panel = box('background:rgba(8,14,26,0.96); border:1px solid rgba(120,200,255,0.3); border-radius:10px; padding:20px; width:min(680px, 92vw); max-height:86vh; overflow:auto; box-sizing:border-box;');
    this.screen.appendChild(this.panel);
    this.screen.addEventListener('click', (e) => {
      if (e.target === this.screen) this.close();
    });
    document.body.appendChild(this.screen);
  }

  // items: [{ id, name, count, desc, selectable }]; selectedId is the item in hand
  update(visible, items, note, selectedId) {
    this.visible = visible;
    this.items = items;
    this.note = note;
    this.selectedId = selectedId;
    if (!visible && this.open) this.close();
    const sig = JSON.stringify([visible, items, note, selectedId]);
    if (sig !== this.sig) {
      this.sig = sig;
      this.render();
    }
  }

  // Mouse wheel: move the selection to the next (dir > 0) or previous selectable item
  cycle(dir) {
    if (!this.visible) return;
    const ids = this.items.filter((it) => it.selectable).map((it) => it.id);
    if (!ids.length) return;
    const at = ids.indexOf(this.selectedId);
    const next = ids[(((at < 0 ? 0 : at) + (dir > 0 ? 1 : -1)) % ids.length + ids.length) % ids.length];
    this.onSelect(next);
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
        this.items.forEach((it) => this.hotbar.appendChild(this.slot(it)));
      } else if (this.note) {
        const n = box('background:rgba(5,10,20,0.75); border-radius:6px; padding:8px 12px; font-size:0.7rem; letter-spacing:1px;');
        n.textContent = this.note;
        this.hotbar.appendChild(n);
      }
    }
    if (this.open) this.renderScreen();
  }

  // Keyboard shortcut for an item: pressing its key equips it
  hotkey(code) {
    const it = this.items.find((i) => i.selectable && i.hotkey === code);
    if (!it) return false;
    this.onSelect(it.id);
    return true;
  }

  slot(it) {
    const on = it.id === this.selectedId;
    const s = box(`width:80px; flex:0 0 auto; padding:6px 4px; text-align:center; background:rgba(5,10,20,0.78); border:2px solid ${on ? '#7fd8ff' : 'rgba(120,200,255,0.25)'}; border-radius:8px; box-shadow:${on ? '0 0 12px rgba(127,216,255,0.6)' : 'none'};`);
    const key = box('font-size:0.6rem; opacity:0.6;');
    key.textContent = it.key || '';
    const name = box('font-size:0.56rem; letter-spacing:1px; line-height:1.2; min-height:2.4em; overflow-wrap:anywhere;');
    name.textContent = it.name;
    const count = box('font-size:0.85rem; margin-top:3px;');
    count.textContent = it.count;
    s.append(key, name, count);
    return s;
  }

  renderScreen() {
    this.panel.textContent = '';
    const title = box('font-size:1rem; letter-spacing:3px; margin-bottom:6px;');
    title.textContent = 'INVENTORY';
    const hint = box('font-size:0.7rem; opacity:0.6; margin-bottom:14px;');
    hint.textContent = 'Scroll or click an item to equip it. Press I to close.';
    const grid = box('display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:10px;');
    if (!this.items.length) {
      grid.textContent = this.note;
    } else {
      this.items.forEach((it) => grid.appendChild(this.card(it)));
    }
    this.panel.append(title, hint, grid);
  }

  card(it) {
    const on = it.id === this.selectedId;
    const c = box(`padding:12px; background:rgba(5,10,20,0.8); border:2px solid ${on ? '#7fd8ff' : 'rgba(120,200,255,0.2)'}; border-radius:8px; cursor:${it.selectable ? 'pointer' : 'default'};`);
    const top = box('display:flex; justify-content:space-between; align-items:baseline; margin-bottom:6px;');
    const name = box('font-size:0.85rem; letter-spacing:1px;');
    name.textContent = it.name;
    const count = box('font-size:1rem;');
    count.textContent = it.count;
    top.append(name, count);
    const desc = box('font-size:0.7rem; opacity:0.75; line-height:1.4;');
    desc.textContent = it.desc;
    c.append(top, desc);
    if (it.selectable) {
      c.addEventListener('click', () => this.onSelect(it.id));
    }
    return c;
  }
}
