// Inventory panel: what you carry in the dogfight. Shown at all times except on the main menu.
export class InventoryPanel {
  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'inventory';
    this.el.style.cssText = 'position:fixed; right:16px; bottom:16px; z-index:45; font-family:var(--font-display); color:#e6f7ff; background:rgba(5,10,20,0.7); border-radius:6px; padding:10px 14px; min-width:200px; letter-spacing:1px; font-size:0.75rem; pointer-events:none; display:none;';
    document.body.appendChild(this.el);
  }

  // lines are plain text written by the game, never player input
  update(visible, title, lines) {
    this.el.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    this.el.textContent = '';
    const head = document.createElement('div');
    head.style.cssText = 'opacity:0.7; margin-bottom:6px;';
    head.textContent = title;
    this.el.appendChild(head);
    for (const line of lines) {
      const row = document.createElement('div');
      row.textContent = line;
      this.el.appendChild(row);
    }
  }
}
