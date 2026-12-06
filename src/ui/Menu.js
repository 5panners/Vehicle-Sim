import { PRESETS } from '../vehicles/presets.js';
import { BOT_SKILLS, BOT_PARAMS, BOT_SKILL_DEFAULTS, MISTAKE_TYPES, saveBotSkills, resetBotSkill, resetAllBotSkills } from '../game/BotDriver.js';
import { MAX_OPPONENTS } from '../game/Race.js';
import { MAX_SLOTS, SLOT_KINDS, NET_RATES } from '../net/Multiplayer.js';
import { BROKERS } from '../net/Relay.js';
import { FLOW_OPTIONS } from '../render/Graphics.js';
import { trackThumb, trackFacts, carShot, carFrames, carClass } from './Thumbs.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c);
  return el;
};

/** what each circuit is, for its card */
const TRACK_INFO = {
  test: { kind: 'Proving ground', blurb: 'Skidpad, launch pad, surface strips, jump park and a test loop for trying set-ups.' },
  bramley: { kind: 'Grand Prix', blurb: 'Rolling parkland: a plunging first corner, a tight hairpin and a fast loop out through the woods.' },
  ardenne: { kind: 'Grand Prix', blurb: 'Seven kilometres through forested uplands: a flat-out climb from the valley floor and fast sweepers.' },
  kart: { kind: 'Kart', blurb: 'Compact club circuit with a long straight, a hairpin, an S-bend and a technical infield.' },
  city: { kind: 'Street kart', blurb: 'Between the towers of the harbour district, over a canal bridge and a jump.' },
  serena: { kind: 'Kart', blurb: 'Coastal figure-of-eight over a stone viaduct and through a headland tunnel, between pastel villages.' },
  stanmore: { kind: 'Kart', blurb: 'Floodlit club circuit inside a racecourse: two straights and eight tight corners.' },
  vallmar: { kind: 'Grand Prix', blurb: 'Modern Grand Prix circuit: a kilometre-long straight, painted run-off and a stadium finish.' },
  canyon: { kind: 'Off-road', blurb: '1.25 km: jump the crossover, bermed dirt and sand turns, and tight tarmac dropping into a 24 m valley.' },
  bigcross: { kind: 'Off-road', blurb: 'Figure-of-eight with a flat crossing and esses: a big table-top jump, berms, whoops and banked turns.' },
  dirtcanyon: { kind: 'Off-road', blurb: '2.4 km down a sheer-walled canyon: snowy ledges, a frozen lake, ice patches, a crossover and high-speed table-top jumps.' },
  dunes: { kind: 'Off-road test', blurb: 'Switchbacks and hairpins on sand and grass: a big jump, berms, whoops and banked turns.' },
};

/** the pages that set up a race: each one a single selection, all sharing one start bar */
const RACE_PAGES = ['track', 'vehicle', 'race', 'online'];
const NEXT_PAGE = { track: ['vehicle', 'Vehicle'], vehicle: ['race', 'Race'] };

const TABS = [['track', 'Track'], ['vehicle', 'Vehicle'], ['race', 'Race'], ['online', 'Online'], ['ai', 'Bot AI'], ['audio', 'Audio'], ['graphics', 'Graphics'], ['controls', 'Controls']];

/** rough peak power from the torque curve (no boost), in hp */
const peakHp = (cfg) => Math.round(Math.max(...cfg.engine.torqueCurve.map(([rpm, nm]) => (nm * rpm) / 9549)) * 1.341 * (1 + (cfg.engine.turbo?.maxBoost || 0)));

/**
 * Main menu (Esc / Start): Create Race, Controls (binding + calibration) and Vehicle tabs.
 * Pauses the game while open. Gamepad: LB/RB switch tabs, D-pad moves, A selects, B/Start closes.
 */
export class Menu {
  constructor(app, root) {
    this.app = app; this.root = root; this.isOpen = false; this.tab = 'track'; this.navPrev = {};
    this.panel = h('div', { class: 'panel menu' });
    this.tabBar = h('div', { class: 'tabs' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }), h('span', {}, 'VEHICLE', h('b', {}, 'SIM'))),
      h('nav', { class: 'tablist' }, ...TABS.map(([id, label]) => h('button', { class: 'tab', 'data-tab': id, onclick: () => this.show(id) }, label))),
      h('button', { class: 'btn close', title: 'Close (Esc / Start)', onclick: () => this.close() }, 'Resume', h('kbd', {}, 'Esc')));
    this.body = h('div', { class: 'tabbody' });
    this.controlsRoot = h('div', { class: 'controls-root' });
    this.panel.append(this.tabBar, this.body);
    root.append(this.panel);
  }

  toggle() { this.isOpen ? this.close() : this.open(); }
  open(tab = this.tab) { this.isOpen = true; this.root.classList.add('open'); this.show(tab); }
  close() {
    if (!this.isOpen) return;
    this.isOpen = false; this.root.classList.remove('open');
    if (this.setup?.isOpen) { this.setup.onClose = null; this.setup.close(); this.setup.onClose = () => this.close(); }
  }

  show(tab) {
    this.tab = tab;
    for (const b of this.tabBar.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === tab);
    if (tab !== 'controls' && this.setup?.isOpen) { this.setup.onClose = null; this.setup.close(); this.setup.onClose = () => this.close(); }
    this.body.innerHTML = '';
    if (RACE_PAGES.includes(tab)) this.body.append(this._race(tab));
    else if (tab === 'ai') this.body.append(this._ai());
    else if (tab === 'audio') this.body.append(this._audio());
    else if (tab === 'graphics') this.body.append(this._graphics());
    else { this.body.append(this.controlsRoot); this.setup.open(); }
    this.body.querySelector('.card.selected, button, select, input')?.focus({ preventScroll: true });
  }

  update(dt) {
    if (!this.isOpen) return;
    if (this._netStats && (this._netT = (this._netT || 0) + dt) > 0.5) { this._netT = 0; this._netStats.textContent = this.app.net.statsText(); }
    this.root.classList.toggle('has-pad', !!this.app.input.padConnected);
    if (this.tab === 'controls') this.setup.update(dt);      // live input bars + its own pad navigation
    if (this.tab === 'graphics' && this._clock) { this._clock.textContent = this.app.gfx.hourText; if (document.activeElement !== this._hourSlider) this._hourSlider.value = this.app.gfx.s.hour; }
    const pad = this.app.input.activePad();
    if (!pad || pad.mapping !== 'standard') return;
    const edge = (i) => { const v = pad.buttons[i]?.pressed; const was = this.navPrev[i]; this.navPrev[i] = v; return v && !was; };
    const ids = TABS.map((t) => t[0]), k = ids.indexOf(this.tab);
    if (edge(4)) this.show(ids[(k + ids.length - 1) % ids.length]);
    if (edge(5)) this.show(ids[(k + 1) % ids.length]);
    if (this.tab === 'controls') return;
    const focusables = [...this.body.querySelectorAll('button:not([disabled]), select, input, [role=button]:not([aria-disabled=true]), summary')].filter((n) => n.offsetParent !== null && !n.classList.contains('tune'));   // the cards' Tune buttons are for the mouse; the pad opens Tuning with Tab on the keyboard
    // move to the nearest control in a direction on screen (cards sit in a grid, so up/down/left/right mean what they say)
    const move = (dx, dy) => {
      const cur = document.activeElement, from = focusables.includes(cur) ? cur.getBoundingClientRect() : null;
      if (!from) { focusables[0]?.focus(); return; }
      const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
      let best = null;
      for (const n of focusables) {
        if (n === cur || cur.contains(n) || n.contains(cur)) continue;
        const r = n.getBoundingClientRect(), x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy;
        const along = dx * x + dy * y, across = Math.abs(dx * y - dy * x);
        if (along <= 4) continue;                                   // not in that direction
        const score = along + across * 2.2;
        if (!best || score < best.score) best = { n, score };
      }
      if (best) { best.n.focus({ preventScroll: true }); best.n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    };
    const el = document.activeElement, adjusts = el?.type === 'range' || el?.tagName === 'SELECT';
    if (edge(13)) move(0, 1);
    if (edge(12)) move(0, -1);
    if (edge(14) || edge(15)) {
      const dir = pad.buttons[15]?.pressed ? 1 : -1;
      if (el?.type === 'range') { el.value = +el.value + dir * +el.step * 2; el.dispatchEvent(new Event('input')); }
      else if (el?.tagName === 'SELECT') { el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + dir)); el.dispatchEvent(new Event('change')); }
      else move(dir, 0);
    }
    // Y: start the race from anywhere in Create Race (the Start button sits at the bottom of a long page)
    if (edge(3) && RACE_PAGES.includes(this.tab)) this.body.querySelector('.startbar .btn.primary')?.click();
    if (edge(0) && el && focusables.includes(el)) el.click();
    if (edge(1) || edge(9)) this.close();
  }

  /** online connection settings: all live except the relay (used on the next Host / Join) */
  _netTune(select) {
    const net = this.app.net, t = net.tune;
    const pred = h('input', { type: 'range', min: 0, max: 1, step: 0.1, value: t.predict });
    const predOut = h('span', { class: 'val' }, `${Math.round(t.predict * 100)}%`);
    pred.addEventListener('input', () => { net.setTune('predict', +pred.value); predOut.textContent = `${Math.round(+pred.value * 100)}%`; });
    this._netStats = h('span', { class: 'net-status' }, net.statsText());
    return [
      h('h3', {}, 'Connection'),
      h('div', { class: 'row' }, h('label', {}, 'Relay'), select(t.relay, [['auto', 'Auto (fastest for each game)'], ...BROKERS.map((b) => [b.id, b.name])], (v) => net.setTune('relay', v)),
        h('span', { class: 'hint' }, 'Auto: the host times each relay and picks the fastest; joining players find the host on whichever it picked. Applies on the next Host / Join.')),
      h('div', { class: 'row' }, h('label', {}, 'Direct link'), select(t.direct ? 'on' : 'off', [['on', 'On (fallback: relay)'], ['off', 'Off (relay only)']], (v) => net.setTune('direct', v === 'on')),
        h('span', { class: 'hint' }, 'Joining players connect straight to the host (WebRTC): one trip instead of two through the relay, and a lost update never holds up the next. If a network blocks it, the relay carries on.')),
      h('div', { class: 'row' }, h('label', {}, 'Update rate'), select(t.rate, NET_RATES.map((r) => [r, `${r} a second`]), (v) => net.setTune('rate', +v)),
        h('span', { class: 'hint' }, 'How often your vehicle is sent. Higher is smoother and fresher. Over a direct link it is used in full; the relays cap it (test.mosquitto.org at 22, broker.emqx.io at 8).')),
      h('div', { class: 'row' }, h('label', {}, 'Smoothing'), select(t.buffer, [[0, 'Auto'], ...[0.05, 0.075, 0.1, 0.15, 0.2, 0.3].map((b) => [b, `${b * 1000} ms`])], (v) => net.setTune('buffer', +v)),
        h('span', { class: 'hint' }, 'How far behind the newest update others are drawn. Less is fresher but can stutter.')),
      h('div', { class: 'row' }, h('label', {}, 'Prediction'), pred, predOut,
        h('span', { class: 'hint' }, 'Draws others ahead along their path to make up the delay. Too high overshoots corners.')),
      h('div', { class: 'row' }, h('label', {}, 'Now'), this._netStats),
      h('p', { class: 'hint' }, 'While driving: J shows these stats, , and . change prediction, - and = change smoothing (0 = auto).'),
    ];
  }

  // ---------------------------------------------------------------- Create Race
  /** grid slots, P1 first: 'you', 'bot' or 'empty'. Online, players who join take a bot's place.
   *  The default (and any grid saved by an older build) is a full grid of bots with you in a random slot. */
  _slots(s) {
    const ok = Array.isArray(s.slots) && s.slots.length === MAX_SLOTS && s.slots.every((k) => k === 'you' || k === 'bot' || k === 'empty')
      && s.slots.filter((k) => k === 'you').length === 1;
    if (ok) return s.slots;
    const mine = Math.floor(Math.random() * Math.min(MAX_SLOTS, MAX_OPPONENTS + 1));
    return Array.from({ length: MAX_SLOTS }, (_, i) => (i === mine ? 'you' : i <= MAX_OPPONENTS ? 'bot' : 'empty'));
  }

  _race(page = 'race') {
    const app = this.app, net = app.net, s = { ...app.raceSettings, map: app.pickedMap && app.maps[app.pickedMap] ? app.pickedMap : app.mapId };   // the track you picked last (kept while you browse vehicles)
    const hadSlots = Array.isArray(s.slots) && s.slots.length === MAX_SLOTS;
    s.slots = this._slots(s);
    const save = () => { const { map, ...rest } = s; app.raceSettings = rest; net.refreshLobby(); };
    if (!hadSlots) { const { map, ...rest } = s; app.raceSettings = rest; }   // keep the random start slot, so the other pages show the same grid
    const select = (value, options, onchange, attrs = {}) => {
      const el = h('select', { onchange: (e) => onchange(e.target.value), ...attrs }, ...options.map(([v, label]) => h('option', { value: v }, label)));
      el.value = String(value); return el;
    };
    const online = net.active, host = net.isHost, guest = online && !host;
    const nameIn = h('input', { type: 'text', value: app.playerName, maxlength: 16, class: 'text', onchange: (e) => { app.playerName = e.target.value.trim() || 'Player'; } });

    // ---- the grid: one dropdown per slot
    const grid = h('div', { class: 'slots' });
    const drawSlots = () => {
      grid.innerHTML = '';
      const lobby = online ? net.lobby : null;
      for (let i = 0; i < MAX_SLOTS; i++) {
        let el;
        const ls = lobby?.slots?.[i];
        if (ls?.k === 'human') el = h('div', { class: 'slot-name' + (ls.id === net.id ? ' me' : '') }, ls.id === net.id ? `${ls.name} (you)` : ls.name);
        else if (guest) el = h('div', { class: 'slot-name dim' }, ls ? (ls.k === 'bot' ? 'Bot' : 'Empty') : '…');
        else {
          const kind = online ? ls?.k ?? 'empty' : s.slots[i];
          const opts = online ? SLOT_KINDS : [['you', `${app.playerName} (you)`], ...SLOT_KINDS];
          el = select(kind, opts, (v) => {
            if (online) { net.setSlot(i, v); drawSlots(); return; }
            if (v === 'you') s.slots = s.slots.map((k) => (k === 'you' ? 'bot' : k));
            else if (s.slots[i] === 'you') { this.app.hud.showToast('Pick another slot for yourself first', 1500); drawSlots(); return; }
            s.slots[i] = v; save(); drawSlots();
          });
        }
        grid.append(h('div', { class: 'slot' }, h('span', { class: 'pos' }, `P${i + 1}`), el));
      }
      const bots = online ? (lobby?.slots ?? []).filter((x) => x.k === 'bot').length : s.slots.filter((k) => k === 'bot').length;
      const players = online ? (lobby?.slots ?? []).filter((x) => x.k === 'human').length : 1;
      const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      grid.append(h('div', { class: 'slot-sum' }, online ? `${pl(players, 'player')} · ${pl(bots, 'bot')}${players < MAX_SLOTS ? ` · ${pl(MAX_SLOTS - players, 'place')} left for players` : ' · full'}`
        : `You against ${pl(bots, 'bot')}. Players who join online take a bot's place.`));
    };
    drawSlots();
    net.onChange = () => { if (!this.isOpen || this.tab !== page) return; if (guest !== (net.active && !net.isHost) || online !== net.active) { this.show(page); return; } if (guest) { this.show(page); return; } drawSlots(); statusEl.textContent = net.status; buttons(); };

    // ---- online: shared password through the relay
    const pw = h('input', { type: 'password', placeholder: 'Password', class: 'text', value: net.password || '' });
    const statusEl = h('span', { class: 'net-status' }, net.status);
    const btnBox = h('span', { class: 'net-btns' });
    const run = (p) => p.catch((e) => { statusEl.textContent = e.message; });
    const buttons = () => {
      btnBox.innerHTML = '';
      if (!net.active) {
        btnBox.append(
          h('button', { class: 'btn primary', onclick: () => { app.playerName = nameIn.value.trim() || 'Player'; save(); run(net.host(pw.value, s.slots).then(() => this.show(page))); } }, 'Host match'),
          h('button', { class: 'btn', onclick: () => { app.playerName = nameIn.value.trim() || 'Player'; run(net.join(pw.value).then(() => this.show(page))); } }, 'Join match'));
      } else btnBox.append(h('button', { class: 'btn', onclick: () => { net.leave(); this.show(page); } }, 'Leave'));
    };
    buttons();

    const startBtn = guest ? h('span', { class: 'hint' }, 'The host starts the race.')
      : h('button', { class: 'btn primary', onclick: () => {
        save();
        if (online) {
          if (s.map !== app.mapId) { net._pendingMap(s.map); return; }      // the host moves everyone to the new track
          this.close(); net.startRace(); return;
        }
        const lineup = s.slots.filter((k) => k === 'you' || k === 'bot').map((k) => ({ kind: k === 'you' ? 'me' : 'bot' }));
        if (lineup.length < 2) { app.hud.showToast('Set at least one slot to Bot (or host online for players)', 2000); return; }
        this.close(); app.createRace({ map: s.map, laps: s.laps, skill: s.skill, lineup, slots: s.slots, opponents: lineup.length - 1, slot: lineup.findIndex((l) => l.kind === 'me') + 1 });
      } }, online ? 'Start online race' : 'Start race');

    const lockIfGuest = guest ? { disabled: 'disabled' } : {};
    const trackNow = online ? net.lobby?.map ?? app.mapId : s.map;
    const lapsNow = online ? net.lobby?.laps ?? s.laps : s.laps, skillNow = online ? net.lobby?.skill ?? s.skill : s.skill;
    const summary = h('div', { class: 'summary' });
    const drawSummary = () => {
      const m = app.maps[s.map] ?? app.maps[app.mapId], bots = s.slots.filter((k) => k === 'bot').length;
      summary.innerHTML = '';
      summary.append(h('b', {}, m.name), h('span', {}, app.vehicle.config.name), h('span', {}, s.laps ? `${s.laps} lap${s.laps === 1 ? '' : 's'}` : 'Practice'),
        h('span', {}, online ? `${(net.lobby?.slots ?? []).filter((x) => x.k === 'human').length} players` : `${bots} bot${bots === 1 ? '' : 's'} · ${BOT_SKILLS[s.skill]?.name ?? ''}`));
    };
    drawSummary();
    const tracks = page === 'track' ? this._trackCards(trackNow, (id) => { s.map = id; app.pickedMap = id; drawSummary(); }, guest) : null;
    const cars = page === 'vehicle' ? this._carCards({ locked: guest, onPick: () => drawSummary() }) : null;
    const seg = (value, options, onchange) => {
      const box = h('div', { class: 'seg', role: 'group' });
      const draw = (v) => { box.innerHTML = ''; for (const [val, label] of options) box.append(h('button', { class: 'seg-btn' + (String(val) === String(v) ? ' on' : ''), ...lockIfGuest, onclick: () => { onchange(val); draw(val); drawSummary(); } }, label)); };
      draw(value); return box;
    };
    const pages = {
      track: () => h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Choose a track'), h('span', { class: 'hint' }, guest ? 'Chosen by the host' : 'It loads when the race starts')), tracks),
      vehicle: () => h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Choose a vehicle'), h('span', { class: 'hint' }, guest ? 'Chosen by the host' : 'Every vehicle on the grid is the same model. Tune opens its settings.')), cars),
      race: () => h('section', { class: 'settings' },
        h('div', { class: 'sec-head' }, h('h2', {}, 'Race settings')),
        h('div', { class: 'opts' },
          h('div', { class: 'opt' }, h('label', {}, 'Laps'), seg(lapsNow, [[0, 'Practice'], [1, '1'], [3, '3'], [5, '5'], [10, '10'], [20, '20']], (v) => { s.laps = +v; save(); })),
          h('div', { class: 'opt' }, h('label', {}, 'Bot skill'), seg(skillNow, BOT_SKILLS.map((k, i) => [i, k.name]), (v) => { s.skill = +v; save(); })),
          h('div', { class: 'opt' }, h('label', {}, 'Your name'), nameIn)),
        h('h3', {}, 'Starting grid'), grid,
        h('p', { class: 'hint keys' }, 'Quick keys: O = practice against one opponent · K = opponent skill · 1 = restart from the grid.')),
      online: () => h('section', { class: 'online' },
        h('div', { class: 'sec-head' }, h('h2', {}, 'Play online'), h('span', { class: 'hint' }, 'Race friends with a shared password')),
        h('p', { class: 'hint' }, 'Type the same password on both sides, then one presses Host match and the others Join match. Each player who joins takes a bot\'s place on the grid (or an empty slot), and the bot comes back if they leave. Runs through a free public relay: share the password only with the people you are racing.'),
        h('div', { class: 'row' }, h('label', {}, 'Password'), pw, btnBox),
        h('div', { class: 'row' }, h('label', {}, 'Status'), statusEl),
        ...this._netTune(select)),
    };
    const next = NEXT_PAGE[page];
    const box = h('div', { class: 'race-form page-' + page },
      pages[page](),
      h('div', { class: 'startbar' }, summary,
        app.race ? h('button', { class: 'btn', onclick: () => { app.endRace(); this.show(page); } }, online && !host ? 'Leave race' : 'End current race') : null,
        next ? h('button', { class: 'btn', onclick: () => this.show(next[0]) }, `Next: ${next[1]} →`) : null,
        startBtn));
    if (startBtn.classList?.contains('primary')) startBtn.append(h('kbd', { class: 'padkey' }, 'Y'));
    return box;
  }

  /** circuit cards: outline, kind, length, corners and climb */
  _trackCards(current, onPick, locked) {
    const app = this.app, wrap = h('div', { class: 'cards tracks' });
    for (const [id, m] of Object.entries(app.maps)) {
      if (!m) continue;
      const f = trackFacts(m), info = TRACK_INFO[id] ?? {};
      const card = h('div', { class: 'card track' + (id === current ? ' selected' : ''), role: 'button', tabindex: '0', 'aria-pressed': String(id === current), ...(locked ? { 'aria-disabled': 'true' } : {}), 'data-id': id },
        h('div', { class: 'art' }, trackThumb(m, 300, 170), id === app.mapId ? h('span', { class: 'badge' }, 'Loaded') : null),
        h('div', { class: 'body' },
          h('span', { class: 'kind' }, info.kind ?? 'Circuit'),
          h('h4', {}, m.name.replace(/ \((city )?kart\)$/, '')),
          h('p', {}, info.blurb ?? ''),
          h('div', { class: 'facts' },
            h('span', {}, h('b', {}, f.length >= 1000 ? (f.length / 1000).toFixed(2) : Math.round(f.length)), f.length >= 1000 ? ' km' : ' m'),
            f.corners ? h('span', {}, h('b', {}, f.corners), ' corners') : null,
            f.climb > 1 ? h('span', {}, h('b', {}, Math.round(f.climb)), ' m climb') : null)));
      const pick = () => {
        if (locked) return;
        for (const c of wrap.children) { c.classList.toggle('selected', c === card); c.setAttribute('aria-pressed', String(c === card)); }
        onPick(id);
      };
      card.addEventListener('click', pick);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      wrap.append(card);
    }
    return wrap;
  }

  /** vehicle cards: a rendered picture, class, power, weight and power-to-weight */
  _carCards({ compact = false, locked = false, onPick } = {}) {
    const app = this.app, wrap = h('div', { class: 'cards cars' + (compact ? ' compact' : '') });
    const all = PRESETS.map((cfg, i) => ({ cfg, i })).filter(({ cfg }) => cfg.name !== 'Base');
    const maxHp = Math.max(...all.map(({ cfg }) => peakHp(cfg))), maxPw = Math.max(...all.map(({ cfg }) => peakHp(cfg) / cfg.body.mass));
    for (const { cfg, i } of all) {
      const hp = peakHp(cfg), pw = hp / cfg.body.mass;
      const img = h('img', { alt: '', class: 'car-art', decoding: 'async' });
      carShot(app, i).then((url) => { img.src = url; img.classList.add('ready'); }).catch(() => {});
      // the vehicle turns on the spot while its card is hovered, focused or selected
      let frames = null, spin = 0, at = 0;
      const turn = () => {
        if (!img.isConnected) { clearInterval(spin); spin = 0; return; }
        if (frames?.length) { at = (at + 1) % frames.length; img.src = frames[at]; }
      };
      const wake = () => { if (spin) return; carFrames(app, i).then((f) => { frames = f; }); spin = setInterval(turn, 70); };
      const rest = () => { if (card.classList.contains('selected') || card.matches(':hover, :focus-within')) return; clearInterval(spin); spin = 0; if (frames?.length) { at = 0; img.src = frames[0]; } };
      const stat = (label, value, frac) => h('div', { class: 'stat' }, h('span', {}, label), h('i', {}, h('em', { style: `width:${Math.round(Math.max(0.06, Math.min(1, frac)) * 100)}%` })), h('b', {}, value));
      const card = h('div', { class: 'card car' + (i === app.presetIndex ? ' selected' : ''), role: 'button', tabindex: '0', 'aria-pressed': String(i === app.presetIndex), ...(locked ? { 'aria-disabled': 'true' } : {}) },
        h('div', { class: 'art', style: `--paint:#${(cfg.color ?? 0x888888).toString(16).padStart(6, '0')}` }, img,
          locked ? null : h('button', { class: 'btn tiny tune', title: `Open ${cfg.name}'s settings`, onclick: (e) => { e.stopPropagation(); app.loadPreset(i); this.close(); if (!app.tuning.isOpen) app.tuning.toggle(); else app.tuning.render(); } }, 'Tune')),
        h('div', { class: 'body' },
          h('span', { class: 'kind' }, carClass(cfg)),
          h('h4', {}, cfg.name),
          stat('Power', `${hp} hp`, hp / maxHp), stat('Weight', `${cfg.body.mass} kg`, cfg.body.mass / 1400), stat('Power/weight', `${Math.round(pw * 1000)} hp/t`, pw / maxPw),
          compact ? null : h('p', {}, cfg.description || '')));
      const pick = () => {
        if (locked) return;
        app.loadPreset(i);
        for (const c of wrap.children) { c.classList.toggle('selected', c === card); c.setAttribute('aria-pressed', String(c === card)); c.dispatchEvent(new Event('rest')); }
        wake();
        onPick?.(i);
      };
      card.addEventListener('pointerenter', wake); card.addEventListener('focusin', wake);
      card.addEventListener('pointerleave', rest); card.addEventListener('focusout', rest); card.addEventListener('rest', rest);
      if (i === app.presetIndex) setTimeout(wake, 0);
      card.addEventListener('click', pick);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      wrap.append(card);
    }
    return wrap;
  }

  // ---------------------------------------------------------------- Bot AI
  _ai() {
    const app = this.app, lvl = this.aiLevel ?? app.raceSettings.skill;
    this.aiLevel = lvl;
    const sk = BOT_SKILLS[lvl], def = BOT_SKILL_DEFAULTS[lvl];
    const levels = h('div', { class: 'levels' }, ...BOT_SKILLS.map((k, i) => h('button', { class: 'tab' + (i === lvl ? ' active' : ''), onclick: () => { this.aiLevel = i; this.show('ai'); } }, k.name)));
    const sliders = BOT_PARAMS.map((p) => {
      const out = h('span', { class: 'val' }, p.fmt(sk[p.key]));
      const r = h('input', { type: 'range', min: p.min, max: p.max, step: p.step, value: sk[p.key], title: p.help });
      r.addEventListener('input', () => {
        sk[p.key] = +r.value; out.textContent = p.fmt(sk[p.key]); saveBotSkills();
        if (p.key === 'grip' || p.key === 'brake') app.race?.refreshSkills();   // pace and braking points change at once
      });
      const mark = Math.abs(sk[p.key] - def[p.key]) > 1e-9 ? ' *' : '';
      return h('div', { class: 'row' }, h('label', {}, p.label + mark), r, out);
    });
    const log = app.race ? app.race.mistakeSummary() : [];
    const mistakes = log.length ? h('div', { class: 'mistakes' }, h('h3', {}, 'Mistakes in the current race'),
      ...log.map((b) => h('div', { class: 'row' }, h('label', {}, h('i', { class: 'dot', style: `background:${b.color}` }), b.name),
        h('span', {}, b.log.length ? MISTAKE_TYPES.map((t) => [t, b.log.filter((m) => m === t).length]).filter(([, n]) => n).map(([t, n]) => `${n}× ${t}`).join(' · ') : 'none yet')))) : null;
    return h('div', { class: 'ai-form' },
      h('p', { class: 'hint' }, 'Each skill level has its own settings. Changes are saved and take effect straight away, even mid-race. A mistake is rolled for at every corner: late braking, a missed apex, a sliding exit or over-braking.'),
      levels, ...sliders,
      h('div', { class: 'row btnrow' }, h('label', {}, ''),
        h('button', { class: 'btn', onclick: () => { resetBotSkill(lvl); app.race?.refreshSkills(); this.show('ai'); } }, `Reset ${sk.name}`),
        h('button', { class: 'btn ghost', onclick: () => { resetAllBotSkills(); app.race?.refreshSkills(); this.show('ai'); } }, 'Reset all levels')),
      h('p', { class: 'hint' }, '* = changed from the default. Hover a slider for what it does.'),
      mistakes);
  }

  // ---------------------------------------------------------------- Audio
  _graphics() {
    const g = this.app.gfx, S = g.s;
    const slider = (label, key, min, max, step, fmt, hint) => {
      const out = h('span', { class: 'val' }, fmt(S[key]));
      const r = h('input', { type: 'range', min, max, step, value: S[key], title: hint });
      r.addEventListener('input', () => { g.set(key, +r.value); out.textContent = fmt(S[key]); });
      return { row: h('div', { class: 'row' }, h('label', {}, label), r, out), input: r, out };
    };
    const shadow = slider('Shadow distance', 'shadowDistance', 0, 200, 5, (v) => (v ? `${v} m` : 'Off'), 'How far around the vehicle shadows are drawn (0 turns them off)');
    const scale = slider('Render scale', 'renderScale', 0.5, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`, 'Below 100% draws fewer pixels (faster); above 100% is sharper but heavier');
    const time = slider('Time of day', 'hour', 0, 24, 0.05, () => g.hourText, 'Drag to set the time');
    this._clock = time.out; this._hourSlider = time.input;
    const flow = h('select', { onchange: (e) => g.set('flow', +e.target.value) }, ...FLOW_OPTIONS.map(([v, label]) => h('option', { value: v }, label)));
    flow.value = String(S.flow);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const sunI = slider('Sun intensity', 'sunIntensity', 0, 3, 0.05, pct, 'Brightness of the sun (100% is the map\'s own daylight)');
    const moonI = slider('Moon intensity', 'moonIntensity', 0, 10, 0.1, pct, 'Brightness of the moonlight at night');
    const colour = (label, key, hint) => {
      const c = h('input', { type: 'color', value: S[key], title: hint });
      c.addEventListener('input', () => g.set(key, c.value));
      return h('div', { class: 'row' }, h('label', {}, label), c, h('span', { class: 'hint' }, hint));
    };
    return h('div', { class: 'ai-form' },
      h('p', { class: 'hint' }, 'Shadows, resolution and the sky. Time of day moves the sun (and the moon at night), the colour of the sky and fog and the light levels; the clock can run on its own so a race can end at dusk.'),
      shadow.row, scale.row, time.row,
      h('div', { class: 'row' }, h('label', {}, 'Time flow'), flow, h('span', { class: 'hint' }, 'How fast the clock runs')),
      h('h3', {}, 'Sun and moon'),
      sunI.row, colour('Sun colour', 'sunColor', 'Noon colour; it warms towards the horizon'),
      moonI.row, colour('Moon colour', 'moonColor', 'Moonlight colour at night'),
      h('div', { class: 'row btnrow' }, h('label', {}, ''),
        h('button', { class: 'btn', onclick: () => { g.reset(); this.show('graphics'); } }, 'Reset graphics')));
  }

  _audio() {
    const au = this.app.audio, S = au.settings;
    const slider = (label, key, hint) => {
      const out = h('span', { class: 'val' }, `${Math.round(S[key] * 100)}%`);
      const r = h('input', { type: 'range', min: 0, max: key === 'master' ? 1 : 1.5, step: 0.05, value: S[key], title: hint });
      r.addEventListener('input', () => { au.set(key, +r.value); out.textContent = `${Math.round(S[key] * 100)}%`; });
      return h('div', { class: 'row' }, h('label', {}, label), r, out);
    };
    const check = (label, key, hint) => {
      const c = h('input', { type: 'checkbox', title: hint }); c.checked = !!S[key];
      c.addEventListener('change', () => { au.set(key, c.checked); this.show('audio'); });
      return h('div', { class: 'row' }, h('label', {}, label), c, h('span', { class: 'hint' }, hint));
    };
    return h('div', { class: 'ai-form' },
      h('p', { class: 'hint' }, 'Every vehicle has its own sound: engine (with a turbo whistle on boosted cars), tyre squeal, loose-surface and kerb rumble, wall scrapes and impacts. Opponents are heard in space, with distance, stereo position and Doppler. Settings save in the browser and apply at once.'),
      slider('Master volume', 'master', 'Overall level'),
      slider('Engines', 'engine', 'Your engine, the opponents\' engines and the turbo whistle'),
      slider('Tyres & surfaces', 'tyres', 'Squeal, gravel and grass rumble, kerb rumble'),
      slider('Impacts & scrapes', 'impacts', 'Wall and vehicle hits, landings, scraping barriers'),
      slider('Wind', 'wind', 'Wind noise at speed (your vehicle only)'),
      slider('Opponents', 'opponents', 'How loud the other vehicles are overall'),
      slider('Commentator', 'commentary', 'The voice that shouts "Go! Go! Go!" when the lights go out (0 turns it off)'),
      check('3D positioning', 'spatial', 'Opponents get quieter with distance and move across the stereo image'),
      check('Doppler effect', 'doppler', 'Pitch shift as vehicles pass (needs 3D positioning)'),
      check('Mute everything', 'muted', 'Same as the M key'),
      h('div', { class: 'row btnrow' }, h('label', {}, 'Try it'),
        h('button', { class: 'btn', onclick: () => au.preview('engine') }, 'Engine'),
        h('button', { class: 'btn', onclick: () => au.preview('squeal') }, 'Tyre squeal'),
        h('button', { class: 'btn', onclick: () => au.preview('impact') }, 'Impact'),
        h('button', { class: 'btn', onclick: () => au.say('Go! Go! Go!', { rate: 1.25, pitch: 1.12 }) }, 'Commentator'),
        h('button', { class: 'btn ghost', onclick: () => { au.resetSettings(); this.show('audio'); } }, 'Reset')));
  }

}
