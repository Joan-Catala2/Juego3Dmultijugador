import { CHARACTERS, TEAMS, MATCH } from '../config.js';
import { getSkin, SKINS } from './chars.js';

/**
 * HUD de partida: marcador, temporizador, aliados, vida propia,
 * cooldowns, killfeed, cuenta atrás de reaparición y pantalla final.
 */
export class BattleHUD {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.myTeam = 'A';
    this.killfeed = [];
    this.root.classList.add('battle-hud');
    this.root.innerHTML = `
      <div class="bh-top">
        <div class="bh-team bh-team-a"><span class="bh-team-name"></span><b data-scoreA>0</b></div>
        <div class="bh-clock"><span data-clock>3:00</span><small data-phase>EN ESPERA</small></div>
        <div class="bh-team bh-team-b"><b data-scoreB>0</b><span class="bh-team-name"></span></div>
      </div>

      <div class="bh-side">
        <div class="bh-panel-title">EQUIPO <span data-teamname></span></div>
        <ul class="bh-team-list" data-teams></ul>
        <div class="bh-panel-title bh-enemy-title">ENEMIGOS <span data-ecount></span></div>
        <ul class="bh-team-list bh-enemy-list" data-enemies></ul>
      </div>

      <div class="bh-bottom">
        <div class="bh-char">
          <span class="bh-swatch" data-swatch></span>
          <div class="bh-char-info"><b data-cname></b><small data-crole></small></div>
        </div>
        <div class="bh-vitals">
          <div class="bh-hpbar"><i data-hpfill></i><u data-hpshield></u></div>
          <div class="bh-hptext" data-hptext>100 / 100</div>
        </div>
        <div class="bh-abilities">
          <div class="bh-slot" data-slot="basic"><span class="bh-key">CLIC</span><div class="bh-cd" data-cdb></div><span class="bh-sname" data-bname></span></div>
          <div class="bh-slot" data-slot="special"><span class="bh-key">R</span><div class="bh-cd" data-cda></div><span class="bh-sname" data-aname></span></div>
        </div>
      </div>

      <div class="bh-feed" data-feed></div>

      <div class="bh-respawn hidden" data-respawn>
        <div class="bh-respawn-title">ELIMINADO</div>
        <div class="bh-respawn-sub">Reapareces en <b data-respawn-sec>5</b> s</div>
        <button class="btn btn-primary" data-respawn-btn>Reaparecer</button>
      </div>

      <div class="bh-countdown hidden" data-countdown>
        <div>LA PARTIDA EMPIEZA EN</div><b>3</b>
      </div>

      <div class="bh-results hidden" data-results>
        <div class="bh-results-card">
          <h2 data-result-title></h2>
          <div class="bh-results-score" data-result-score></div>
          <table class="bh-results-table"><thead><tr><th>Jugador</th><th>Piel</th><th>K</th><th>D</th><th>Daño</th><th>Curación</th></tr></thead><tbody data-result-body></tbody></table>
          <div class="bh-results-actions">
            <button class="btn btn-ghost" data-result-close>Cerrar</button>
            <button class="btn btn-primary" data-result-rematch>Volver al lobby</button>
          </div>
        </div>
      </div>
    `;

    this.$ = (s) => root.querySelector(s);
    this.elClock = this.$('[data-clock]');
    this.elPhase = this.$('[data-phase]');
    this.elScoreA = this.$('[data-scoreA]');
    this.elScoreB = this.$('[data-scoreB]');
    this.elTeamName = this.$('[data-teamname]');
    this.elTeams = this.$('[data-teams]');
    this.elEnemies = this.$('[data-enemies]');
    this.elEnemyCount = this.$('[data-ecount]');
    this.elSwatch = this.$('[data-swatch]');
    this.elCName = this.$('[data-cname]');
    this.elCRole = this.$('[data-crole]');
    this.elHpFill = this.$('[data-hpfill]');
    this.elHpShield = this.$('[data-hpshield]');
    this.elHpText = this.$('[data-hptext]');
    this.elCdB = this.$('[data-cdb]');
    this.elCda = this.$('[data-cda]');
    this.elBName = this.$('[data-bname]');
    this.elAName = this.$('[data-aname]');
    this.elFeed = this.$('[data-feed]');
    this.elRespawn = this.$('[data-respawn]');
    this.elRespawnSec = this.$('[data-respawn-sec]');
    this.elCountdown = this.$('[data-countdown]');
    this.elResults = this.$('[data-results]');

    this.$('[data-team-a-name]')?.remove?.();
    root.querySelectorAll('.bh-team-name').forEach((el) => {
      el.textContent = el.closest('.bh-team-a') ? TEAMS.A.name : TEAMS.B.name;
    });

    this.$('[data-respawn-btn]').addEventListener('click', () => game.net.respawn());
    this.$('[data-result-close]').addEventListener('click', () => this.elResults.classList.add('hidden'));
    this.$('[data-result-rematch]').addEventListener('click', () => game.net.rematch());

    game.net.on('state', (s) => this._onState(s));
    game.net.on('phase', (s) => this._onPhase(s));
    game.net.on('die', (m) => this._onDie(m));
    game.net.on('hp', (m) => this._pushHp(m));
    game.net.on('welcome', (m) => { this.myTeam = m.team; });
    this._tick = setInterval(() => this._update(), 200);
  }

  _onState(s) {
    this.state = s;
    if (s.score) {
      this.elScoreA.textContent = s.score.A;
      this.elScoreB.textContent = s.score.B;
    }
    if (s.timeLeft !== undefined) this.elClock.textContent = this._fmt(s.timeLeft);
    if (s.phase) this.elPhase.textContent = this._phaseLabel(s.phase);
    if (s.teams) this._renderTeams(s.teams);
    if (s.phase === 'countdown' && s.countdown) {
      this.elCountdown.classList.remove('hidden');
      this.elCountdown.querySelector('b').textContent = s.countdown;
    } else {
      this.elCountdown.classList.add('hidden');
    }
    if (s.phase === 'playing') {
      this._update();
    }
  }

  _onPhase(s) {
    if (s.phase === 'finished') {
      this._showResults(s);
    } else if (s.phase === 'lobby' || s.phase === 'playing') {
      this.elResults.classList.add('hidden');
    }
    this._onState(s);
  }

  _onDie(m) {
    this.killfeed.unshift({
      killer: this._playerName(m.killer),
      victim: this._playerName(m.victim),
      killerTeam: this._teamOf(m.killer),
      victimTeam: this._teamOf(m.victim),
    });
    this.killfeed = this.killfeed.slice(0, 4);
    this._renderFeed();
    if (m.victim === this.game.myId) {
      this._deadAt = performance.now();
      this.elRespawn.classList.remove('hidden');
    }
  }

  _pushHp(m) {
    if (!this.state) return;
    for (const t of ['A', 'B']) for (const p of this.state.teams?.[t] || []) {
      if (m.players[p.id]) {
        p.hp = m.players[p.id].h;
        p.shield = m.players[p.id].s;
      }
    }
    this._update();
  }

  _teamOf(id) {
    if (id === this.game.myId) return this.game.myTeam;
    const r = this.game.remote.get(id);
    return r?.team || 'A';
  }

  _findPlayer(id) {
    if (!this.state?.teams) return null;
    for (const t of ['A', 'B']) for (const p of this.state.teams[t] || []) if (p?.id === id) return { ...p, team: t };
    if (id === this.game.myId) return { id, name: 'Tú', team: this.game.myTeam, skin: this.game.localSkin };
    return null;
  }

  _playerName(id) {
    if (id === this.game.myId) return 'Tú';
    const r = this.game.remote.get(id);
    if (r) return r.name;
    return '?';
  }

  _renderTeams(teams) {
    const ally = teams[this.myTeam] || [];
    const enemy = teams[this.myTeam === 'A' ? 'B' : 'A'] || [];
    this.elTeamName.textContent = TEAMS[this.myTeam].name;
    this.elEnemies.innerHTML = '';
    this.elEnemies.dataset.count = enemy.length;
    this.elEnemyCount.textContent = enemy.length;
    const mk = (arr, isAlly) => {
      if (isAlly) this.elTeams.innerHTML = '';
      const target = isAlly ? this.elTeams : this.elEnemies;
      for (const p of arr) {
        const li = document.createElement('li');
        li.className = 'bh-player';
        const skin = getSkin(p.skin);
        li.innerHTML = `
          <span class="bh-dot ${p.alive ? 'on' : ''}"></span>
          <span class="bh-swatch mini" style="background:${skin.color}"></span>
          <span class="bh-name">${p.name}${p.id === this.game.myId ? ' <b>(tú)</b>' : ''}</span>
          <span class="bh-mini-hp"><i style="width:${(p.hp / (p.maxHp || 100)) * 100}%"></i></span>
          <span class="bh-kd">${p.kills || 0}/${p.deaths || 0}</span>
        `;
        target.appendChild(li);
      }
    };
    mk(ally, true);
    mk(enemy, false);
    const total = [...ally, ...enemy].filter(Boolean).length;
  }

  _renderFeed() {
    this.elFeed.innerHTML = this.killfeed
      .map(
        (k) =>
          `<div class="bh-feed-line"><span class="bh-fk ${k.killerTeam === 'B' ? 'red' : 'blue'}">${k.killer}</span><span> ☠ </span><span class="bh-fv ${k.victimTeam === 'B' ? 'red' : 'blue'}">${k.victim}</span></div>`
      )
      .join('');
  }

  _update() {
    if (!this.game.myId) return;
    const st = CHARACTERS[this.game.localSkin];
    if (st) {
      this.elSwatch.style.background = st.color || getSkin(this.game.localSkin).color;
      this.elCName.textContent = getSkin(this.game.localSkin).name;
      this.elCRole.textContent = st.role;
      this.elBName.textContent = st.basic.kind === 'melee' ? 'Golpe' : st.basic.kind === 'beam' ? 'Chorro' : 'Proyectil';
      this.elAName.textContent = st.ability.name;
      this.elAName.title = st.ability.desc || '';
    }
    const mine = (this.state?.teams?.[this.game.myTeam] || []).find((p) => p?.id === this.game.myId);
    const hpInfo = this.game.hp.players[this.game.myId] || (mine ? { h: mine.hp, s: 0 } : null);
    const maxHp = mine?.maxHp || st?.hp || 100;
    const hp = hpInfo ? hpInfo.h : maxHp;
    const sh = hpInfo ? hpInfo.s : 0;
    this.elHpFill.style.width = `${Math.max(0, (hp / maxHp) * 100)}%`;
    this.elHpShield.style.width = `${Math.max(0, (sh / maxHp) * 100)}%`;
    const sl = hpInfo?.sl ? Math.round(hpInfo.sl * 100) : 0;
    const ab = hpInfo?.ab ? Math.round(hpInfo.ab * 100) : 0;
    const tags = [sh ? `Escudo ${sh}` : '', sl ? `Lento -${sl}%` : '', ab ? `Aura +${ab}%` : ''].filter(Boolean).join(' · ');
    this.elHpText.textContent = `${hp} / ${maxHp}` + (tags ? `  (${tags})` : '');
    const now = Date.now();
    this._updateCd(this.elCdB, this.game.basicReadyAt || 0, st?.basic.interval || 1);
    this._updateCd(this.elCda, this.game.abReadyAt || 0, st?.ability.cooldown || 1);
    const slotR = this.$('[data-slot="special"]');
    if (slotR) slotR.classList.toggle('pending', !!this.game._abPending);
    if (this._deadAt) {
      const rem = Math.max(0, MATCH.respawnDelay - (performance.now() - this._deadAt) / 1000);
      this.elRespawnSec.textContent = rem.toFixed(1);
      if (rem <= 0) this.elRespawn.classList.add('hidden');
    }
  }

  _updateCd(el, readyAt, total) {
    const rem = Math.max(0, (readyAt - Date.now()) / 1000);
    const frac = total ? Math.max(0, Math.min(1, rem / total)) : 0;
    el.style.setProperty('--cd', `${frac * 360}deg`);
    el.classList.toggle('ready', rem <= 0);
    el.textContent = rem > 0.1 ? rem.toFixed(1) : '';
  }

  _fmt(sec) {
    if (sec == null) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _phaseLabel(p) {
    return { lobby: 'EN ESPERA', countdown: 'EMPIEZA…', playing: 'EN JUEGO', finished: 'FINAL' }[p] || p;
  }

  _showResults(s) {
    const w = s.winner;
    const win = w === this.game.myTeam;
    this.$('[data-result-title]').textContent = w ? (win ? 'VICTORIA' : 'DERROTA') : 'EMPATE';
    this.$('[data-result-score]').textContent = `${s.score.A}  ·  ${s.score.B}`;
    const body = this.$('[data-result-body]');
    body.innerHTML = (s.stats || [])
      .map(
        (p) =>
          `<tr class="bh-team-${p.team}"><td>${p.name}${p.id === this.game.myId ? ' ★' : ''}</td><td>${getSkin(p.skin).name}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.dmg}</td><td>${p.heal}</td></tr>`
      )
      .join('');
    this.elResults.classList.remove('hidden');
  }

  dispose() {
    clearInterval(this._tick);
  }
}
