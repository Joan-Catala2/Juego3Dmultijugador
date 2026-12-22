import { SKINS, getSkin, skinIndex } from './chars.js';

/**
 * HUD compacto (esquina superior izquierda) para cambiar de skin
 * en cualquier momento: nombre, botones prev/next, desplegable con
 * swatch de color, indicador de seleccionado.
 *
 * options = { skin, onChange(skinId), onOpenSelector? }
 */
export class SkinHUD {
  constructor(root, options = {}) {
    this.onChange = options.onChange || (() => {});
    this.onOpenSelector = options.onOpenSelector || null;
    this.skin = getSkin(options.skin || 'militar');
    this.open = false;

    root.classList.add('hud-skins');
    root.innerHTML = `
      <div class="hud-skins-card">
        <div class="hud-skins-head">
          <span class="hud-eyebrow">SKIN</span>
          <span class="hud-count" data-count></span>
        </div>
        <div class="hud-skins-row">
          <button class="hud-nav" data-prev title="Skin anterior (Q)">&#8249;</button>
          <span class="hud-swatch" data-swatch></span>
          <div class="hud-skins-names">
            <span class="hud-skin-name" data-name>&nbsp;</span>
            <span class="hud-skin-sub" data-sub>Personaje jugable</span>
          </div>
          <button class="hud-nav" data-next title="Skin siguiente (E)">&#8250;</button>
        </div>
        <div class="hud-skins-actions">
          <button class="hud-toggle" data-toggle>&#9662; Ver todas</button>
          ${this.onOpenSelector ? '<button class="hud-open3d" data-open3d>Galería 3D</button>' : ''}
        </div>
        <ul class="hud-list" data-list></ul>
      </div>
    `;

    this.$ = (sel) => root.querySelector(sel);
    this.elName = this.$('[data-name]');
    this.elSwatch = this.$('[data-swatch]');
    this.elCount = this.$('[data-count]');
    this.elList = this.$('[data-list]');
    this.elCard = this.$('.hud-skins-card');

    this.$('[data-prev]').addEventListener('click', () => this.step(-1));
    this.$('[data-next]').addEventListener('click', () => this.step(1));
    this.$('[data-toggle]').addEventListener('click', () => this.toggleList());
    if (this.onOpenSelector) this.$('[data-open3d]').addEventListener('click', () => this.onOpenSelector());

    this._buildList();
    this._refresh();
    this._keys = (e) => {
      if (e.repeat) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key.toLowerCase() === 'q') this.step(-1);
      if (e.key.toLowerCase() === 'e') this.step(1);
    };
    window.addEventListener('keydown', this._keys);
  }

  get id() {
    return this.skin.id;
  }

  setSkin(id) {
    const skin = getSkin(id);
    if (skin.id === this.skin.id) return;
    this.skin = skin;
    this._refresh();
  }

  step(dir) {
    const i = (skinIndex(this.skin.id) + dir + SKINS.length) % SKINS.length;
    const skin = SKINS[i];
    if (skin.id !== this.skin.id) {
      this.skin = skin;
      this._refresh();
      this.onChange(skin.id);
    }
  }

  toggleList(force) {
    this.open = force !== undefined ? force : !this.open;
    this.elList.classList.toggle('open', this.open);
    this.$('[data-toggle]').innerHTML = this.open ? '&#9652; Ocultar' : '&#9662; Ver todas';
  }

  dispose() {
    window.removeEventListener('keydown', this._keys);
  }

  _buildList() {
    this.items = SKINS.map((s, i) => {
      const li = document.createElement('li');
      li.className = 'hud-item';
      li.innerHTML = `
        <span class="hud-item-swatch" style="--c:${s.color}"></span>
        <span class="hud-item-name">${s.name}</span>
        <span class="hud-item-check">&#10003;</span>
      `;
      li.title = `Cambiar a ${s.name}`;
      li.addEventListener('click', () => {
        this.toggleList(false);
        if (s.id !== this.skin.id) {
          this.skin = s;
          this._refresh();
          this.onChange(s.id);
        }
      });
      this.elList.appendChild(li);
      return li;
    });
  }

    _refresh() {
    const idx = skinIndex(this.skin.id);
    this.elName.textContent = this.skin.name;
    this.elSwatch.style.setProperty('--c', this.skin.color);
    this.elCount.textContent = ${idx + 1}/;
    const sub = this.[data-sub];
    if (sub) {
      const st = window.__CHARACTERS__?.[this.skin.id];
      sub.textContent = st ? ${st.role} · R:  : 'Personaje jugable';
      sub.title = st?.ability?.desc || '';
    }
    this.items.forEach((li, i) => {
      const sel = SKINS[i].id === this.skin.id;
      li.classList.toggle('selected', sel);
      li.tabIndex = sel ? 0 : -1;
    });
    this.elCard.classList.remove('bump');
    void this.elCard.offsetWidth;
    this.elCard.classList.add('bump');
  }
dispose() {
    window.removeEventListener('keydown', this._keys);
  }

  _buildList() {
    this.items = SKINS.map((s, i) => {
      const li = document.createElement('li');
      li.className = 'hud-item';
      li.innerHTML = `
        <span class="hud-item-swatch" style="--c:${s.color}"></span>
        <span class="hud-item-name">${s.name}</span>
        <span class="hud-item-check">&#10003;</span>
      `;
      li.title = `Cambiar a ${s.name}`;
      li.addEventListener('click', () => {
        this.toggleList(false);
        if (s.id !== this.skin.id) {
          this.skin = s;
          this._refresh();
          this.onChange(s.id);
        }
      });
      this.elList.appendChild(li);
      return li;
    });
  }

  _refresh() {
    const idx = skinIndex(this.skin.id);
    this.elName.textContent = this.skin.name;
    this.elSwatch.style.setProperty('--c', this.skin.color);
    this.elCount.textContent = `${idx + 1}/${SKINS.length}`;
    this.items.forEach((li, i) => {
      const sel = SKINS[i].id === this.skin.id;
      li.classList.toggle('selected', sel);
      li.tabIndex = sel ? 0 : -1;
    });
    this.elCard.classList.remove('bump');
    void this.elCard.offsetWidth;
    this.elCard.classList.add('bump');
  }
}
