const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/partyludo');
const rules = require('../public/js/party-ludo');
const themes = require('../public/party-ludo.json');
const { LAUNCHED_GAMES } = require('../games/lib/launch');

const config = { name: '小云', role: 'GENTLEMAN', mixed: false, ids: ['sweet'] };
function start(count = 2, random = () => 0, library = themes) {
  const state = game.createState();
  game.initGame(state, count);
  for (let seat = 0; seat < count; seat++) {
    assert.equal(rules.handleMove({ action: 'configure', config }, state, seat, library, random), null);
  }
  return state;
}

function roll(state, face) {
  return rules.handleMove({ action: 'roll' }, state, state.currentPlayer, themes, () => (face - 1) / 6);
}

test('only the party variant joins the launch list and all four routes finish in 52 steps', () => {
  assert.deepEqual([...LAUNCHED_GAMES].sort(), ['adventure', 'couplebomb', 'couplemono', 'couplequiz', 'coupleundercover', 'desireauction', 'ghostcard', 'greenhat', 'heartcards', 'ledgeraffair', 'lovedice', 'mooncourt', 'pairquiz', 'partyludo', 'partywheel', 'peachslots', 'permission', 'posedice', 'redline', 'truthdare']);
  assert.equal(new Set(rules.ring.map(String)).size, 48);
  rules.paths.forEach((path, seat) => {
    assert.equal(path.length, 53);
    assert.deepEqual(path[52], [6, 6]);
    const state = start(4, () => seat / 4);
    assert.equal(state.currentPlayer, seat);
    state.players[seat].step = 49;
    roll(state, seat ? 6 : 3);
    assert.equal(state.players[seat].step, 52);
    assert.equal(state.winner, seat);
    assert.equal(state.card, null);
    assert.equal(game.handleMove({ action: 'roll' }, state, seat), 'g_invalid_action');
  });
});

test('role isolation, empty selection and exactly two distinct mixed packs are enforced on the server', () => {
  assert.deepEqual(themes.slice(0, 5).map(t => t.tasks.length), [43, 42, 42, 42, 42]);
  for (const role of Object.keys(rules.roles)) {
    const available = themes.filter(t => rules.eligible(t, role));
    assert.equal(available.length, 13);
    assert.ok(available.slice(5).every(t => t.tasks.length === 37 && t.audience === role));
  }
  const state = game.createState();
  game.initGame(state, 2);
  for (const ids of [[], ['sweet'], ['sweet', 'sweet'], ['sweet', 'love', 'couple'], ['sweet', 'school_wife']]) {
    assert.equal(game.handleMove({ action: 'configure', config: { ...config, mixed: true, ids } }, state, 0), 'g_invalid_action');
  }
  assert.equal(game.handleMove({ action: 'roll' }, state, 0), 'g_invalid_action');
  assert.equal(game.handleMove({ action: 'configure', config: { ...config, mixed: true, ids: ['sweet', 'school_husband'] } }, state, 0), null);
  assert.equal(state.phase, 'setup');
  assert.equal(state.players[1].config, null);
});

test('theme selection follows all three caps, including both packs in mixed mode', () => {
  assert.deepEqual(rules.allowedThemes(themes, 'light').map(t => t.id), ['sweet']);
  assert.deepEqual(rules.allowedThemes(themes, 'medium').map(t => t.id), ['sweet', 'love', 'couple']);
  assert.equal(rules.allowedThemes(themes, 'heavy').length, themes.length);
  const state = game.createState();
  game.initGame(state, 2);
  const mixed = { action: 'configure', config: { ...config, mixed: true, ids: ['sweet', 'advanced'] } };
  assert.equal(game.handleMove(mixed, state, 0, 'medium'), 'g_invalid_action');
  assert.equal(game.handleMove(mixed, state, 0, 'heavy'), null);
  assert.equal(game.limit(state, 'light'), true);
  assert.equal(state.players[0].config, null);
  assert.equal(state.phase, 'setup');
});

test('lowering a cap during play retires a pending task and switches to a permitted pack', () => {
  const state = game.createState();
  game.initGame(state, 2);
  const high = { ...config, ids: ['advanced'] };
  for (let seat = 0; seat < 2; seat++) {
    rules.handleMove({ action: 'configure', config: high }, state, seat, themes, () => 0);
  }
  assert.equal(game.handleMove({ action: 'roll' }, state, 0, 'heavy'), null);
  assert.ok(state.card);
  assert.equal(game.limit(state, 'light'), true);
  assert.equal(state.card, null);
  assert.deepEqual(state.players[0].config.ids, ['sweet']);
  assert.equal(game.handleMove({ action: 'roll' }, state, state.currentPlayer, 'light'), null);
  assert.equal(state.card.source, themes[0].name);
});

test('lowering another seat keeps undrawn cards in an unaffected theme bag', () => {
  const state = game.createState();
  game.initGame(state, 2);
  const high = { ...config, ids: ['advanced'] };
  rules.handleMove({ action: 'configure', config }, state, 0, themes, () => 0);
  rules.handleMove({ action: 'configure', config: high }, state, 1, themes, () => 0);
  assert.equal(game.handleMove({ action: 'roll' }, state, 0, 'heavy'), null);
  const before = structuredClone(state.bags);
  assert.ok(Object.keys(before).length);
  assert.equal(game.limit(state, 'light'), true);
  assert.deepEqual(state.bags, before);
});

test('roll, resolve and reject are turn gated, rejection moves back two with a floor at zero', () => {
  const state = start();
  assert.equal(game.handleMove({ action: 'roll' }, state, 1), 'g_not_your_turn');
  roll(state, 5);
  assert.equal(state.players[0].step, 5);
  assert.equal(game.handleMove({ action: 'accept' }, state, 1), 'g_not_your_turn');
  assert.equal(roll(state, 2), 'g_invalid_action');
  game.handleMove({ action: 'reject' }, state, 0);
  assert.equal(state.players[0].step, 3);
  assert.equal(state.roll, null);
  assert.equal(state.currentPlayer, 1);
  roll(state, 1);
  game.handleMove({ action: 'reject' }, state, 1);
  assert.equal(state.players[1].step, 0);
  assert.equal(state.currentPlayer, 0);
});

test('a star or neighbor draws a reward and a collision transfers the decision to the occupant', () => {
  for (const step of [7, 8, 9]) {
    const state = start();
    state.players[0].step = step - 1;
    roll(state, 1);
    assert.match(state.card.text, /\[★/);
  }
  const state = start(3);
  state.players[0].step = 12;
  state.players[1].step = 1;
  roll(state, 1);
  assert.equal(state.card.executor, 1);
  assert.equal(game.handleMove({ action: 'reject' }, state, 0), 'g_not_your_turn');
  assert.equal(game.handleMove({ action: 'reject' }, state, 1), null);
  assert.equal(state.players[1].step, 0);
  assert.equal(state.players[0].step, 13);
  assert.equal(state.currentPlayer, 1);
});

test('shuffled task cycles span seats and survive local JSON resume without changing configuration', () => {
  const tasks = ['A', 'B', 'C', 'D'];
  let state = start(2, () => 0, [{ ...themes[0], tasks }]);
  const seen = [];
  for (let i = 0; i < 8; i++) {
    roll(state, 1);
    state = JSON.parse(JSON.stringify(state));
    seen.push(state.card.text);
    assert.deepEqual(state.players[state.currentPlayer].config, config);
    assert.equal(state.card.source, themes[0].name);
    assert.equal(game.handleMove({ action: 'accept' }, state, i % 2), null);
  }
  assert.notDeepEqual(seen.slice(0, 4), tasks);
  assert.deepEqual(seen.slice(0, 4).sort(), tasks);
  assert.deepEqual(seen.slice(4).sort(), tasks);
  assert.equal(game.playerView(state).bags, undefined);
  assert.equal(game.playerView(state).packs, undefined);
  assert.equal(game.handleMove({ action: 'stop' }, state, 1), null);
  assert.equal(state.phase, 'setup');
});

test('same-device renderer returns to saved setup and can resume the board after reload', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const active = start();
  const seats = active.players.map(player => player.config);
  seats[1] = { ...config, mixed: true, ids: ['sweet', 'love'] };
  let storage = JSON.stringify({ count: 2, seats, edits: [], state: active });

  async function open() {
    const timers = [];
    const controls = new Map();
    const freeze = {};
    const pause = { open: false, showModal() { this.open = true; } };
    let html = '';
    const local = {
      classList: { add() {} }, freeze, pause,
      set innerHTML(value) {
        html = value;
        controls.clear();
        for (const [, id] of value.matchAll(/id="([^"]+)"/g)) {
          controls.set('#' + id, { classList: { add() {} } });
        }
        for (const [, seat] of value.matchAll(/data-seat="(\d+)" class="pl-piece"/g)) {
          controls.set(`.pl-piece[data-seat="${seat}"]`, { style: {} });
        }
      },
      get innerHTML() { return html; },
      querySelector: selector => selector === '.pl-board, .pl-setup' ? local : controls.get(selector),
      querySelectorAll: () => [],
      append(modal) { this.card = modal; },
      runAnimation() { while (timers.length) timers.shift()(); },
    };
    vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
      PartyLudo: rules,
      window: {},
      document: {
        getElementById: id => ({ localFlight: local, localFreeze: freeze, localPause: pause })[id],
        createElement: () => ({ show() {}, addEventListener() {}, querySelector: () => ({}) }),
      },
      localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } },
      fetch: async () => ({ json: async () => structuredClone(themes) }),
      clearTimeout,
      setTimeout(callback, delay) {
        if (!local.firstDelay) local.firstDelay = delay;
        timers.push(callback);
      },
    });
    await new Promise(resolve => setImmediate(resolve));
    return local;
  }

  let local = await open();
  assert.match(local.innerHTML, /先手 · 1号·小云/);
  assert.equal(local.innerHTML.match(/class="pl-star"/g).length, rules.stars.length);
  assert.doesNotMatch(local.innerHTML, /ϟ/);
  assert.match(local.innerHTML, /class="pl-camp pl-active"/);
  local.querySelector('#stopFlight').onclick();
  assert.match(local.innerHTML, /甜蜜日常 \+ 暧昧升温/);
  assert.match(local.innerHTML, /主题库/);
  assert.deepEqual(JSON.parse(storage).seats, seats);
  assert.equal(local.freeze.disabled, true);
  local.freeze.onclick(); // disabled controls are inert even if a stale header proxy invokes the handler.
  assert.equal(local.pause.open, false);
  assert.deepEqual(JSON.parse(storage).state, active);
  local = await open();
  assert.ok(local.querySelector('#resumeFlight'), 'refresh stays in the setup editor');
  assert.equal(local.querySelector('#rollFlight'), undefined);
  local.querySelector('#resumeFlight').onclick();
  assert.equal(local.freeze.disabled, false);
  assert.ok(local.querySelector('#rollFlight'));
  assert.match(local.innerHTML, /0\/52/);
  // Before rolling, the die displays pips (not an empty box) and clear button text.
  assert.equal(local.innerHTML.match(/<i style="grid-area:/g).length, 5);
  assert.match(local.innerHTML, /class="pl-roll-label">掷骰<\/span>/);
  local.querySelector('#rollFlight').onclick();
  assert.equal(local.firstDelay, 400);
  assert.match(local.innerHTML, /pl-ghost/);
  assert.match(local.innerHTML, /pl-route pl-path/);
  assert.equal(JSON.parse(storage).state.players[0].step, 0);
  assert.match(local.innerHTML, /--roll-duration:400ms/);
  assert.match(local.innerHTML, /确认移动/);
  assert.equal(local.card, undefined);
  local.runAnimation();
  const rolled = JSON.parse(storage).state;
  assert.equal(local.innerHTML.match(/<i style="grid-area:/g).length, rolled.roll.face);
  assert.match(local.innerHTML, new RegExp(rolled.roll.face + ' 点 · 查看任务'));
  assert.equal(local.card.className, 'pl-dialog pl-task');
  assert.doesNotMatch(local.card.innerHTML, /Freeze|叫停/);
  assert.equal(local.inert, true);
  const [r, c] = rules.paths[0][rolled.players[0].step];
  assert.equal(local.querySelector('.pl-piece[data-seat="0"]').style.gridArea, (r + 1) + '/' + (c + 1));
  assert.match(local.card.innerHTML, /接受任务/);

  const finished = start();
  finished.players[finished.currentPlayer].step = 51;
  roll(finished, 1);
  storage = JSON.stringify({ count: 2, seats, edits: [], state: finished });
  local = await open();
  assert.match(local.innerHTML, /获胜/);
  assert.equal(local.freeze.disabled, true);
  local.querySelector('#stopFlight').onclick();
  local = await open();
  assert.match(local.innerHTML, /查看上次结果/);
  local.querySelector('#resumeFlight').onclick();
  assert.deepEqual(JSON.parse(storage).state, finished);
});

test('returning to the lobby clears an open online task before the next setup', async () => {
  const window = {};
  const root = {
    classList: { add() {} },
    querySelector: () => ({}),
    append(modal) { this.modal = modal; },
    replaceChildren() { this.modal = null; this.innerHTML = ''; },
  };
  const document = {
    getElementById: () => null,
    createElement: () => ({ show() { this.open = true; }, addEventListener() {}, querySelector: () => ({}) }),
  };
  const script = require('node:fs').readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  require('node:vm').runInNewContext(script, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules, window, document, clearTimeout, fetch: async () => ({ json: async () => themes }),
  });
  const renderer = window.gameRenderers.get('partyludo');
  const state = start();
  roll(state, 3);
  renderer.render(state, root, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(root.modal.open, true);
  renderer.onReturnToLobby();
  assert.equal(root.modal, null);
  assert.equal(root.innerHTML, '');
});

test('expired seats stop blocking setup, preserve roll order, and leave no plane on the track', () => {
  const state = game.createState();
  game.initGame(state, 4);
  assert.equal(game.handleMove({ action: 'configure', config }, state, 0), null);
  assert.equal(game.handleMove({ action: 'configure', config }, state, 1), null);
  game.onPlayerLeft(state, 2);
  assert.equal(state.phase, 'setup');
  game.onPlayerLeft(state, 3);
  assert.equal(state.phase, 'play');
  state.currentPlayer = 0;
  state.players[0].step = 12;
  state.players[3].step = rules.paths[3].indexOf(rules.paths[0][13]);
  roll(state, 1);
  assert.equal(state.card.executor, 0);
  game.handleMove({ action: 'stop' }, state, 0);
  assert.deepEqual(game.getPendingActors(state), [0, 1]);

  const collision = start(4);
  collision.players[0].step = 36;
  collision.players[2].step = 1;
  roll(collision, 1);
  assert.equal(collision.card.executor, 2);
  game.onPlayerLeft(collision, 2);
  assert.equal(collision.card, null);
  assert.equal(collision.currentPlayer, 1);
});

test('expiry of the last seat clears the turn for remaining spectators', () => {
  const state = start();
  game.onPlayerLeft(state, 1);
  game.onPlayerLeft(state, 0);
  assert.equal(state.phase, 'setup');
  assert.equal(state.currentPlayer, null);
  assert.deepEqual(game.getPendingActors(state), []);
});

test('online flying chess keeps room nickname instead of overwriting with role label', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const window = {
    roomCommon: {
      effectiveCap: 'medium',
      preset: '3p_hwb',
      seats: [
        { index: 0, nickname: '夜航船长', label: '丈夫' },
        { index: 1, nickname: '星光伴侣', label: '妻子' },
      ],
    },
    getPlayerName: i => ['夜航船长', '星光伴侣'][i],
  };
  const root = {
    classList: { add() {} },
    querySelector: selector => selector === '.pl-packs' ? null : ({}),
    querySelectorAll: () => [],
    replaceChildren() { this.innerHTML = ''; },
  };
  const document = { getElementById: () => null };
  const script = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  vm.runInNewContext(script, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules, window, document, clearTimeout, fetch: async () => ({ json: () => themes }),
  });
  const renderer = window.gameRenderers.get('partyludo');
  const state = game.createState();
  game.initGame(state, 2);
  renderer.render(state, root, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(root.innerHTML, /value="夜航船长"/);
  assert.doesNotMatch(root.innerHTML, /value="丈夫"/);

  // Returning to lobby clears cached setup so an updated room nickname is picked up next game.
  renderer.onReturnToLobby();
  window.roomCommon.seats[0].nickname = '新昵称';
  renderer.render(state, root, 0);
  assert.match(root.innerHTML, /value="新昵称"/);
});

test('room safety panel keeps private calibration out of the public seat roster', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  assert.match(source, /我的边界（仅自己可见）/);
  assert.doesNotMatch(source, /已校准/);
});

test('flying chess renders start/direction markers, reject copy, and theme selection highlights', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const css = fs.readFileSync(require.resolve('../public/party-ludo.css'), 'utf8');

  assert.match(css, /\.pl-track \.pl-start/);
  assert.match(css, /\.pl-packs label\.is-selected/);
  assert.match(css, /\.pl-seat button\.is-selected/);

  let modal;
  let setupHtml = '';
  let packBtn;
  const local = {
    classList: { add() {} },
    set innerHTML(value) {
      setupHtml = value;
      packBtn = {};
    },
    get innerHTML() { return setupHtml; },
    querySelector: selector => selector === '.pl-board, .pl-setup' ? local : selector === '.pl-packs' ? null : ({}),
    querySelectorAll: selector => selector === '.pl-seat' ? [{
      querySelector: tag => tag === 'button' ? packBtn : ({}),
    }] : [],
    append(dialog) { modal = dialog; },
  };
  const labelStates = new Map();
  const makeCheck = (id, checked) => {
    const label = { classList: { toggle(cls, on) { labelStates.set(id + ':' + cls, !!on); } } };
    return { value: id, checked, closest: () => label };
  };
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '', dialog() {} },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: () => local,
      createElement: () => ({
        show() {},
        close() {},
        set innerHTML(html) {
          this.html = html;
          this.mixed = { checked: false };
          this.checks = [...html.matchAll(/<input type="checkbox" value="([^"]+)"([^>]*)>/g)]
            .map(([, id, attrs]) => makeCheck(id, attrs.includes('checked')));
          this.primary = { disabled: false };
        },
        querySelector(sel) {
          if (sel === '#mixed') return this.mixed;
          if (sel === '.primary') return this.primary;
          return {};
        },
        querySelectorAll(sel) { return sel === '.pl-packs input' ? this.checks : []; },
      }),
    },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout() {},
  });
  await new Promise(resolve => setImmediate(resolve));

  assert.match(setupHtml, /拒绝退后两步/);
  assert.match(setupHtml, /相遇时由对方执行，拒绝回起点/);
  packBtn.onclick();
  assert.ok(modal);
  modal.checks[0].checked = true;
  modal.checks[0].onchange();
  assert.equal(labelStates.get(modal.checks[0].value + ':is-selected'), true);
  assert.equal(modal.primary.disabled, false);
  modal.primary.onclick();
  assert.match(setupHtml, /class="pl-pack-btn is-selected"/);

  // Verify board start markers and direction arrows.
  const active = start(4);
  let boardHtml = '';
  const onlineWin = {};
  const boardRoot = {
    classList: { add() {} },
    set innerHTML(v) { boardHtml = v; },
    get innerHTML() { return boardHtml; },
    querySelector: () => ({}),
    querySelectorAll: () => [],
  };
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    window: onlineWin,
    document: { getElementById: () => null },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout() {},
  });
  onlineWin.gameRenderers.get('partyludo').render(active, boardRoot, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(boardHtml.match(/class="pl-tile pl-start"/g).length, 4);
  for (let s = 0; s < 4; s++) {
    assert.ok(boardHtml.includes(`data-start-seat="${s}"`));
  }
  assert.equal(boardHtml.match(/class="pl-start-label">起<\/span>/g).length, 4);
  assert.ok(boardHtml.includes('class="pl-dir"'));
  assert.equal(boardHtml.match(/class="pl-dir pl-home-dir"/g).length, 16);
  assert.equal(boardHtml.match(/class="pl-safe"/g).length, 4);
  assert.equal(boardHtml.match(/class="pl-star"/g).length, rules.stars.length);
});

test('board renders all four start tiles with 起 label, direction arrow, and high-contrast styling', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const css = fs.readFileSync(require.resolve('../public/party-ludo.css'), 'utf8');
  const active = start(4);
  const storage = JSON.stringify({ count: 4, seats: active.players.map(p => p.config), edits: [], state: active });
  let html = '';
  const local = {
    classList: { add() {} },
    set innerHTML(value) { html = value; },
    get innerHTML() { return html; },
    querySelector: () => ({ classList: { add() {} } }),
    querySelectorAll: () => [],
    append() {},
  };
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: () => local,
      createElement: () => ({ show() {}, addEventListener() {}, querySelector: () => ({}) }),
    },
    localStorage: { getItem: () => storage, setItem() {} },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout,
  });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(html.match(/class="pl-tile\b/g).length, 48);
  const expected = [
    { seat: 0, arrow: '→' },
    { seat: 1, arrow: '↓' },
    { seat: 2, arrow: '↑' },
    { seat: 3, arrow: '←' },
  ];
  for (const { seat, arrow } of expected) {
    const [row, col] = rules.paths[seat][1];
    const pattern = new RegExp(
      `<div class="pl-tile pl-start" data-start-seat="${seat}" aria-label="玩家${seat + 1}起点" style="grid-area:${row + 1}/${col + 1};--seat:#[0-9a-f]{6}"><span class="pl-start-label">起</span><span class="pl-start-arrow" aria-hidden="true">${arrow}</span></div>`
    );
    assert.match(html, pattern);
  }
  assert.match(css, /\.pl-track \.pl-start\s*\{[^}]*border:\s*2px solid/s);
  assert.match(css, /\.pl-start-label\s*\{[^}]*font-weight:/s);
  assert.match(css, /\.pl-start-arrow\s*\{/s);
});

test('local theme editor creates an independent pack in either mode and can select filtered copies by id', async () => {
  const script = require('node:fs').readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  for (const mode of ['swap', 'couple']) {
    let saved, modal;
    const store = new Map();
    const controls = new Map();
    const local = {
      classList: { add() {} }, querySelectorAll: () => [],
      querySelector(sel) {
        if (sel === '.pl-packs') return null;
        if (sel === '.pl-setup' || sel === '.pl-board, .pl-setup') return this;
        if (!controls.has(sel)) controls.set(sel, {});
        return controls.get(sel);
      },
      append(el) { modal = el; },
    };
    function editor() {
      const picker = {}, audience = { value: 'common' }, name = {}, tasks = {}, ok = {}, cancel = {};
      return { picker, name, tasks, ok, show() {}, close() {}, remove() {},
        set innerHTML(html) {
          name.value = html.match(/placeholder="主题名称" value="([^"]*)"/)[1];
          tasks.value = html.match(/aria-label="任务">([\s\S]*?)<\/textarea>/)[1];
        },
        querySelectorAll: sel => sel === 'select' ? [picker, audience] : [],
        querySelector: sel => ({ input: name, textarea: tasks, '.primary': ok, button: cancel })[sel],
      };
    }
    require('node:vm').runInNewContext(script, {
      PartyUI: { avatar: () => '' }, PartyMode: { ...require('../public/js/party-mode'), readMode: () => mode },
      PartyLudo: rules, window: {}, document: { getElementById: id => id === 'localFlight' ? local : null, createElement: editor },
      localStorage: { getItem: k => store.get(k), setItem: (k, value) => { store.set(k, value); saved = JSON.parse(value); } },
      fetch: async () => ({ json: async () => structuredClone(themes) }), clearTimeout, setTimeout,
    });
    await new Promise(resolve => setImmediate(resolve));
    local.querySelector('#library').onclick();
    modal.picker.value = 'love'; modal.picker.onchange();
    assert.equal(modal.name.value, themes.find(t => t.id === 'love').name);
    modal.picker.value = 'new'; modal.picker.onchange();
    assert.equal(modal.name.value, '');
    assert.equal(modal.tasks.value, '');
    modal.name.value = '测试主题'; modal.tasks.value = '测试任务'; modal.ok.onclick();
    assert.equal(saved.edits.length, 1);
    assert.match(saved.edits[0].id, /^custom-/);
    assert.deepEqual(saved.edits[0].tasks, ['测试任务']);
    local.querySelector('#library').onclick();
    assert.equal(modal.name.value, themes[0].name, 'saving never replaces the first built-in pack');
    modal.picker.value = saved.edits[0].id; modal.picker.onchange();
    assert.equal(modal.name.value, '测试主题');
  }
});

test('theme selection modal toggles full-row highlight state and styles for selected packs', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const css = fs.readFileSync(require.resolve('../public/party-ludo.css'), 'utf8');
  const seat0 = { name: '小云', role: 'GENTLEMAN', mixed: false, ids: ['sweet'] };
  const seat1 = { name: '小月', role: 'LADY', mixed: false, ids: ['love'] };
  let storage = JSON.stringify({ count: 2, seats: [seat0, seat1], edits: [], state: game.createState() });

  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: name => set.add(name),
      contains: name => set.has(name),
      toggle(name, force) {
        if (force === undefined) return set.has(name) ? (set.delete(name), false) : (set.add(name), true);
        if (force) set.add(name);
        else set.delete(name);
        return force;
      },
    };
  }

  let modal;
  const seatButtons = [];
  const local = {
    classList: makeClassList(),
    innerHTML: '',
    querySelector: selector => {
      if (selector === '.pl-board, .pl-setup') return local;
      if (selector === '.pl-packs') return null;
      return {};
    },
    querySelectorAll(selector) {
      if (selector !== '.pl-seat') return [];
      seatButtons.length = 0;
      return [0, 1].map(() => {
        const btn = {};
        seatButtons.push(btn);
        return { querySelector: sel => (sel === 'button' ? btn : {}) };
      });
    },
    append(el) { modal = el; },
  };

  function createDialog() {
    let dialogHtml = '';
    let mixed;
    let checks = [];
    const primary = { disabled: false };
    const cancel = {};
    return {
      className: '',
      show() {},
      close() { this.onclose?.(); },
      remove() {},
      set innerHTML(value) {
        dialogHtml = value;
        mixed = { checked: /id="mixed"[^>]*checked/.test(value) };
        checks = [...value.matchAll(/<label class="([^"]*)">\s*<input type="checkbox" value="([^"]+)"([^>]*)>/g)].map(
          ([, classes, val, attrs]) => {
            const label = { classList: makeClassList(classes.split(/\s+/).filter(Boolean)) };
            return {
              value: val,
              checked: /\bchecked\b/.test(attrs),
              closest: sel => (sel === 'label' ? label : null),
              parentElement: label,
            };
          }
        );
      },
      get innerHTML() { return dialogHtml; },
      querySelector(sel) {
        if (sel === '#mixed') return mixed;
        if (sel === '.primary') return primary;
        if (sel === 'button') return cancel;
        return {};
      },
      querySelectorAll(sel) {
        return sel === '.pl-packs input' ? checks : [];
      },
    };
  }

  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: () => local,
      createElement: () => createDialog(),
    },
    localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout,
  });
  await new Promise(resolve => setImmediate(resolve));

  seatButtons[0].onclick();
  assert.ok(modal);
  const checks = modal.querySelectorAll('.pl-packs input');
  const mixed = modal.querySelector('#mixed');
  const confirm = modal.querySelector('.primary');
  const byId = id => checks.find(c => c.value === id);

  assert.equal(byId('sweet').closest('label').classList.contains('is-selected'), true);
  assert.equal(byId('love').closest('label').classList.contains('is-selected'), false);
  assert.equal(confirm.disabled, false);

  byId('love').checked = true;
  byId('love').onchange();
  assert.equal(byId('sweet').closest('label').classList.contains('is-selected'), false);
  assert.equal(byId('love').closest('label').classList.contains('is-selected'), true);
  assert.equal(confirm.disabled, false);

  mixed.checked = true;
  mixed.onchange();
  assert.equal(confirm.disabled, true);
  byId('couple').checked = true;
  byId('couple').onchange();
  assert.equal(byId('love').closest('label').classList.contains('is-selected'), true);
  assert.equal(byId('couple').closest('label').classList.contains('is-selected'), true);
  assert.equal(confirm.disabled, false);

  mixed.checked = false;
  mixed.onchange();
  assert.equal(byId('love').closest('label').classList.contains('is-selected'), false);
  assert.equal(byId('couple').closest('label').classList.contains('is-selected'), false);
  assert.equal(confirm.disabled, true);

  assert.match(css, /\.pl-packs label\.is-selected,\s*\.pl-packs label:has\(input:checked\)\s*\{[^}]*border:\s*2px solid var\(--accent\)[^}]*background:/s);
});

test('partyludo die final face matches rolled pips, stays stable across turns, button keeps size and progress syncs with piece animation', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const css = fs.readFileSync(require.resolve('../public/party-ludo.css'), 'utf8');

  // Button stability and contained roll animation rules.
  assert.match(css, /\.pl-root #rollFlight\s*\{[^}]*min-width:\s*176px;[^}]*min-height:\s*66px;/s);
  assert.match(css, /\.pl-die\s*\{[^}]*flex:\s*0 0 52px;/s);
  assert.match(css, /\.pl-roll-label\s*\{[^}]*min-width:/s);
  assert.doesNotMatch(css, /@keyframes pl-roll\s*\{[^}]*rotateX\(110deg\)/s);

  const active = start(2);
  let storage = JSON.stringify({ count: 2, seats: active.players.map(p => p.config), edits: [], state: active });
  const timers = [];
  const pieces = new Map();
  const scores = new Map();
  let rollBtn;
  let html = '';
  const local = {
    classList: { add() {} },
    set innerHTML(value) {
      html = value;
      pieces.clear();
      scores.clear();
      const cls = new Set();
      rollBtn = {
        disabled: /id="rollFlight"[^>]*disabled/.test(value),
        classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
      };
      for (const [, seat] of value.matchAll(/data-seat="(\d+)" class="pl-piece"/g)) {
        pieces.set(seat, { style: {} });
      }
      for (const [, seat, text] of value.matchAll(/data-score-seat="(\d+)"[^>]*><b>[▲●◆■]<\/b><span>[\s\S]*?<\/span><small>([^<]+)<\/small>/g)) {
        scores.set(seat, { textContent: text });
      }
    },
    get innerHTML() { return html; },
    querySelector(sel) {
      if (sel === '.pl-board, .pl-setup') return local;
      if (sel === '#rollFlight') return rollBtn;
      const pieceMatch = sel.match(/\.pl-piece\[data-seat="(\d+)"\]/);
      if (pieceMatch) return pieces.get(pieceMatch[1]);
      const scoreMatch = sel.match(/\.pl-score\[data-score-seat="(\d+)"\] small/);
      if (scoreMatch) return scores.get(scoreMatch[1]);
      return {};
    },
    querySelectorAll: () => [],
    append(modal) { this.card = modal; },
  };
  let acceptBtn;
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: () => local,
      createElement: () => {
        acceptBtn = {};
        return {
          show() {},
          addEventListener() {},
          querySelector: sel => sel === '.primary' ? acceptBtn : ({}),
        };
      },
    },
    localStorage: { getItem: () => storage, setItem: (_, v) => { storage = v; } },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    Math: Object.assign(Object.create(Math), { random: () => 3 / 6 }), // forces face = 4
    clearTimeout,
    setTimeout(fn) { timers.push(fn); },
  });
  await new Promise(resolve => setImmediate(resolve));

  rollBtn.onclick();
  assert.equal(rollBtn.classList.contains('rolling'), true);
  assert.match(html, /data-face="4"/);
  assert.equal(html.match(/<i style="grid-area:/g).length, 4);
  // Before piece animation steps run, progress stays at roll.from (0/52), not jumping to 4/52.
  assert.equal(scores.get('0').textContent, '0/52');

  timers.shift()(); // unique move confirmation
  assert.equal(rollBtn.disabled, true);
  for (let expectedStep = 1; expectedStep <= 4; expectedStep++) {
    timers.shift()();
    assert.equal(rollBtn.classList.contains('rolling'), false);
    const [r, c] = rules.paths[0][expectedStep];
    assert.equal(pieces.get('0').style.gridArea, (r + 1) + '/' + (c + 1));
    assert.equal(scores.get('0').textContent, `${expectedStep}/52`);
  }
  assert.equal(timers.length, 0);
  assert.equal(rollBtn.disabled, false);
  assert.equal(scores.get('0').textContent, '4/52');

  // After accepting the task (clearing state.roll), die keeps the last rolled face (4), not resetting to 5.
  acceptBtn.onclick();
  assert.match(html, /data-face="4"/);
  assert.equal(html.match(/<i style="grid-area:/g).length, 4);
});

test('partyludo match board provides return-to-lobby button in both local and online modes', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const pageHtml = fs.readFileSync(require.resolve('../public/party-ludo.html'), 'utf8');
  const PartyMode = require('../public/js/party-mode');

  assert.match(pageHtml, /id="localPauseLobby"\s+href="\/">返回大厅<\/a>/);

  // 1. Local match: renders <a id="backLobby" ... href="/?mode=couple">返回大厅</a> alongside #stopFlight
  const active = start(2);
  const storage = JSON.stringify({ count: 2, seats: active.players.map(p => p.config), edits: [], state: active });
  let localHtml = '';
  let localCleared = 0;
  const localControls = new Map();
  const localRoot = {
    classList: { add() {} },
    set innerHTML(v) {
      localHtml = v;
      localControls.clear();
      for (const [, id] of v.matchAll(/id="([^"]+)"/g)) {
        localControls.set('#' + id, { classList: { add() {}, remove() {} } });
      }
    },
    get innerHTML() { return localHtml; },
    querySelector: sel => sel === '.pl-board, .pl-setup' ? localRoot : localControls.get(sel),
    querySelectorAll: () => [],
    append() {},
  };
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    PartyMode: { ...PartyMode, readMode: () => 'couple' },
    window: {},
    document: {
      getElementById: () => localRoot,
      createElement: () => ({ show() {}, addEventListener() {}, querySelector: () => ({}) }),
    },
    localStorage: { getItem: () => storage, setItem() {} },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout() { localCleared++; },
    setTimeout() {},
  });
  await new Promise(resolve => setImmediate(resolve));

  assert.match(localHtml, /<a id="backLobby" class="pl-back-lobby" href="\/\?mode=couple">返回大厅<\/a>/);
  assert.match(localHtml, /id="stopFlight"[^>]*>返回配置<\/button>/);
  const beforeClicks = localCleared;
  localControls.get('#backLobby').onclick();
  assert.ok(localCleared > beforeClicks);

  // 2. Online match: renders <button ... id="backLobby" ...>返回大厅</button> and triggers window.doLeaveRoom()
  let onlineHtml = '';
  let leftRoomCount = 0;
  const onlineControls = new Map();
  const onlineWin = {
    roomCommon: { mode: 'swap', seats: [{ index: 0, nickname: '玩家A' }, { index: 1, nickname: '玩家B' }] },
    doLeaveRoom() { leftRoomCount++; },
  };
  const onlineRoot = {
    classList: { add() {} },
    set innerHTML(v) {
      onlineHtml = v;
      onlineControls.clear();
      for (const [, id] of v.matchAll(/id="([^"]+)"/g)) {
        onlineControls.set('#' + id, { classList: { add() {}, remove() {} } });
      }
    },
    get innerHTML() { return onlineHtml; },
    querySelector: sel => onlineControls.get(sel) || ({}),
    querySelectorAll: () => [],
  };
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '' },
    PartyLudo: rules,
    PartyMode,
    window: onlineWin,
    document: { getElementById: () => null },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout() {},
    setTimeout() {},
  });
  onlineWin.gameRenderers.get('partyludo').render(active, onlineRoot, 0);
  await new Promise(resolve => setImmediate(resolve));

  assert.match(onlineHtml, /<button type="button" id="backLobby" class="pl-back-lobby">返回大厅<\/button>/);
  assert.doesNotMatch(onlineHtml, /id="stopFlight"/);
  onlineControls.get('#backLobby').onclick();
  assert.equal(leftRoomCount, 1);
});

test('preview survives a snapshot, locks the roll and charges boost once on confirmed collision', () => {
  const state = start();
  state.players[0].step = 5;
  state.players[1].step = 1;
  const request = { action: 'roll', preview: true, item: 'boost' };
  assert.equal(rules.handleMove(request, state, 0, themes, () => .99), null);
  const snapshot = JSON.parse(JSON.stringify(game.playerView(state)));
  assert.equal(snapshot.players[0].step, 5);
  assert.equal(snapshot.players[0].items.boost, 1);
  assert.equal(snapshot.card, null);
  assert.equal(snapshot.packs, undefined);
  assert.equal(rules.landing(snapshot).opponent, 1);
  assert.equal(rules.landing(snapshot).step, 13);
  assert.equal(game.handleMove(request, state, 0), 'g_invalid_action');
  assert.equal(game.handleMove({ action: 'use_item', item: 'swap', target: 1 }, state, 0), 'g_invalid_action');
  assert.equal(game.handleMove({ action: 'fly', number: 0 }, state, 0), 'g_invalid_action');
  const confirm = { action: 'fly', number: snapshot.roll.number, step: 52 };
  assert.equal(game.handleMove(confirm, state, 1), 'g_not_your_turn');
  assert.equal(game.handleMove(confirm, state, 0), null);
  assert.equal(state.players[0].step, 13);
  assert.equal(state.players[0].items.boost, 0);
  assert.equal(state.card.executor, 1);
  assert.equal(game.handleMove(confirm, state, 0), 'g_not_your_turn');
});

test('online clocks skip idle rolls, pending moves and tasks without penalties or item charges', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  assert.equal(game.getPhaseDeadline(game.createState()), 0);
  const state = start();
  assert.equal(game.getPhaseDeadline(state), 16000);
  function expire() {
    const deadline = game.getPhaseDeadline(state);
    const seat = state.currentPlayer;
    t.mock.timers.tick(14999);
    game.onTimeout(state);
    assert.equal(state.currentPlayer, seat);
    assert.equal(game.getPhaseDeadline(state), deadline);
    t.mock.timers.tick(1);
    game.onTimeout(state);
    assert.equal(state.currentPlayer, 1 - seat);
    assert.equal(state.card, null);
    assert.equal(state.roll, null);
    assert.equal(game.getPhaseDeadline(state), deadline + 15000);
  }
  expire();
  assert.equal(game.handleMove({ action: 'roll', preview: true, item: 'boost' }, state, 1), null);
  expire();
  assert.equal(state.players[1].items.boost, 1);
  assert.equal(state.players[1].step, 0);
  assert.equal(game.handleMove({ action: 'roll', item: 'shield' }, state, 0), null);
  const step = state.players[0].step;
  assert.equal(state.card.shielded, true);
  expire();
  assert.equal(state.players[0].step, step);
  assert.equal(state.players[0].items.shield, 1);
  state.players[1].step = 51;
  assert.equal(game.handleMove({ action: 'roll' }, state, 1), null);
  assert.equal(game.getPhaseDeadline(state), 0);
});

test('manual flight keeps a six in preview until confirmed and limits controls to the actor', async () => {
  const state = start();
  const sent = [];
  const window = { makeGameMove: move => sent.push(move) };
  const toggle = { checked: false };
  const dice = { classList: { add() {}, remove() {} } };
  const root = {
    classList: { add() {} },
    querySelector: selector => ({ '#autoFlight': toggle, '#rollFlight': dice })[selector],
  };
  const script = require('node:fs').readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  require('node:vm').runInNewContext(script, {
    PartyUI: { avatar: () => '' }, PartyLudo: rules, window,
    document: { getElementById: () => null },
    fetch: async () => ({ json: async () => themes }),
    clearTimeout,
    setTimeout: () => assert.fail('unexpected auto move'),
  });
  const renderer = window.gameRenderers.get('partyludo');
  renderer.render(state, root, 0);
  await new Promise(resolve => setImmediate(resolve));
  toggle.onchange();
  rules.handleMove({ action: 'roll', preview: true }, state, 0, themes, () => .99);
  renderer.render(state, root, 0);
  assert.match(root.innerHTML, /落点 6\/52 · 起飞/);
  assert.match(root.innerHTML, /role="button" tabindex="0"/);
  dice.onclick();
  assert.equal(sent[0].action, 'fly');
  assert.equal(sent[0].number, state.roll.number);
  renderer.render(state, root, 1);
  assert.doesNotMatch(root.innerHTML, /role="button" tabindex="0"/);
  assert.match(root.innerHTML, /pl-wait/);
  assert.match(root.innerHTML, /等待移动/);
});

test('local partyludo persists pause across refresh, blocks task card and actions until explicit resume', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const active = start();
  roll(active, 3);
  assert.ok(active.card);
  const seats = active.players.map(p => p.config);
  let storage = JSON.stringify({ count: 2, seats, edits: [], state: active });

  async function mount() {
    const controls = new Map();
    const modals = [];
    let html = '';
    const freezeBtn = {};
    const pauseModal = {
      open: false,
      showCalls: 0,
      showModal() { this.open = true; this.showCalls++; },
      close() { this.open = false; this.onclose?.(); },
    };
    const surface = { inert: false };
    const local = {
      classList: { add() {} },
      set innerHTML(value) {
        html = value;
        controls.clear();
        for (const [, id] of value.matchAll(/id="([^"]+)"/g)) {
          controls.set('#' + id, { classList: { add() {}, remove() {} }, disabled: value.includes(`id="${id}"`) && value.includes('disabled') });
        }
      },
      get innerHTML() { return html; },
      querySelector: selector => selector === '.pl-board, .pl-setup' ? surface : controls.get(selector),
      querySelectorAll: selector => selector === '.pl-dialog' ? modals : [],
      append(modal) { modals.push(modal); },
    };
    vm.runInNewContext(renderer, {
      PartyUI: { avatar: () => '', dialog() {} },
      PartyLudo: rules,
      window: {},
      document: {
        getElementById: id => id === 'localFlight' ? local : id === 'localFreeze' ? freezeBtn : id === 'localPause' ? pauseModal : null,
        createElement: () => ({
          show() { this.open = true; },
          remove() { const idx = modals.indexOf(this); if (idx >= 0) modals.splice(idx, 1); },
          addEventListener() {},
          querySelector: () => ({}),
        }),
      },
      localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } },
      fetch: async () => ({ json: async () => structuredClone(themes) }),
      clearTimeout,
      setTimeout: () => {},
    });
    await new Promise(resolve => setImmediate(resolve));
    return { local, freezeBtn, pauseModal, modals, surface };
  }

  const first = await mount();
  assert.equal(first.modals.length, 1);
  first.freezeBtn.onclick();
  assert.equal(first.pauseModal.open, true);
  assert.equal(first.modals.length, 0);
  assert.equal(JSON.parse(storage).pause.frozen, true);

  // Refresh while paused: must NOT open task card, must re-open pause dialog, and must block roll/task actions.
  const reloaded = await mount();
  assert.equal(reloaded.pauseModal.open, true);
  assert.equal(reloaded.modals.length, 0);
  assert.match(reloaded.local.innerHTML, /已暂停/);
  const rollBefore = JSON.parse(storage).state.rollCount;
  reloaded.local.querySelector('#rollFlight').onclick();
  assert.equal(reloaded.modals.length, 0);
  assert.equal(JSON.parse(storage).state.rollCount, rollBefore);

  // Refresh a second time: still paused.
  const reloadedAgain = await mount();
  assert.equal(reloadedAgain.pauseModal.open, true);
  assert.equal(reloadedAgain.modals.length, 0);

  // Explicitly resume: pause flag clears and pending task card re-opens.
  reloadedAgain.pauseModal.close();
  assert.equal(JSON.parse(storage).pause, null);
  assert.equal(reloadedAgain.modals.length, 1);
  assert.match(reloadedAgain.modals[0].innerHTML, /接受任务/);
});

test('local partyludo shows stable seat numbers for identically named players across board, task, swap and winner', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8');
  const sameName = { name: '小林', role: 'GENTLEMAN', mixed: false, ids: ['sweet'] };
  const state = game.createState();
  game.initGame(state, 2);
  rules.handleMove({ action: 'configure', config: sameName }, state, 0, themes, () => 0);
  rules.handleMove({ action: 'configure', config: sameName }, state, 1, themes, () => 0);
  state.players[0].step = 10;
  state.players[1].step = 20;

  let modal = null;
  let swapBtn = null;
  let html = '';
  const root = {
    classList: { add() {} },
    set innerHTML(v) {
      html = v;
      swapBtn = v.includes('data-item="swap"') ? { dataset: { item: 'swap' } } : null;
    },
    get innerHTML() { return html; },
    querySelector: sel => sel === '.pl-board, .pl-setup' ? root : ({ classList: { add() {}, remove() {} } }),
    querySelectorAll: sel => sel === '[data-item]' && swapBtn ? [swapBtn] : [],
    append(dialog) { modal = dialog; },
  };
  let storage = JSON.stringify({ count: 2, seats: [sameName, sameName], edits: [], state });
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '', dialog() {} },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: id => id === 'localFlight' ? root : null,
      createElement: () => ({ show() {}, addEventListener() {}, querySelector: () => ({}) }),
    },
    localStorage: { getItem: () => storage, setItem: (_, v) => { storage = v; } },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout: () => {},
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(html, /1号·小林/);
  assert.match(html, /2号·小林/);
  swapBtn.onclick();
  assert.match(html, /2号·小林 \(20\/52\)/);

  // Collision transfers task execution to seat 1 -> task title must show 2号·小林.
  state.players[0].step = 12;
  state.players[1].step = 1;
  roll(state, 1);
  assert.equal(state.card.executor, 1);
  storage = JSON.stringify({ count: 2, seats: [sameName, sameName], edits: [], state });
  modal = null;
  vm.runInNewContext(renderer, {
    PartyUI: { avatar: () => '', dialog() {} },
    PartyLudo: rules,
    window: {},
    document: {
      getElementById: id => id === 'localFlight' ? root : null,
      createElement: () => ({ show() {}, addEventListener() {}, querySelector: () => ({}) }),
    },
    localStorage: { getItem: () => storage, setItem: (_, v) => { storage = v; } },
    fetch: async () => ({ json: async () => structuredClone(themes) }),
    clearTimeout,
    setTimeout: () => {},
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(html, /执行 · 2号·小林/);
  assert.match(modal.innerHTML, /<h2>2号·小林 执行<\/h2>/);
});

test('online freeze retains exact remaining time and the untouched task/roll through repeated pauses', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const state = start();
  const actor = state.currentPlayer;
  assert.equal(game.handleMove({ action: 'roll', preview: true, item: 'shield' }, state, actor), null);
  const roll = structuredClone(state.roll);
  t.mock.timers.tick(4000);
  const firstDeadline = state.deadline;
  assert.equal(game.setClockPaused(state, true), true);
  assert.equal(state.deadline, 0);
  assert.equal(game.getPhaseDeadline(state), 0);
  assert.deepEqual(game.getPendingActors(state), []);
  t.mock.timers.tick(40000);
  assert.equal(game.setClockPaused(state, true), false);
  game.onTimeout(state);
  assert.equal(game.handleMove({ action: 'fly', number: roll.number }, state, actor), 'g_invalid_action');
  assert.deepEqual(state.roll, roll);
  assert.equal(state.currentPlayer, actor);
  assert.equal(state.players[actor].step, 0);
  assert.equal(state.players[actor].items.shield, 1);
  assert.equal(game.playerView(state)._clockPause, undefined);
  assert.equal(game.setClockPaused(state, false), true);
  assert.equal(state.deadline, firstDeadline + 40000);
  assert.equal(game.setClockPaused(state, false), false);
  assert.equal(game.handleMove({ action: 'fly', number: roll.number }, state, actor), null);
  const task = structuredClone(state.card);
  const players = structuredClone(state.players);
  const taskDeadline = state.deadline;
  t.mock.timers.tick(12000);
  game.setClockPaused(state, true);
  t.mock.timers.tick(60000);
  game.onTimeout(state);
  assert.deepEqual(state.card, task);
  assert.deepEqual(state.players, players);
  assert.equal(state.currentPlayer, actor);
  game.setClockPaused(state, false);
  assert.equal(state.deadline, taskDeadline + 60000);
  t.mock.timers.tick(2999);
  game.onTimeout(state);
  assert.deepEqual(state.card, task);
  t.mock.timers.tick(1);
  game.onTimeout(state);
  assert.equal(state.card, null);
  assert.equal(state.currentPlayer, 1 - actor);
  assert.equal(state.players[actor].items.shield, 1);
});

test('a frozen timer may resume at zero remaining without refreshing to fifteen seconds', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const state = start();
  game.getPhaseDeadline(state);
  t.mock.timers.tick(15000);
  game.setClockPaused(state, true);
  t.mock.timers.tick(20000);
  game.onTimeout(state);
  assert.equal(state.currentPlayer, 0);
  game.setClockPaused(state, false);
  assert.equal(state.deadline, Date.now());
  game.onTimeout(state);
  assert.equal(state.currentPlayer, 1);
});

test('one permanent remaining seat cannot configure, move, or receive another turn', () => {
  for (const leaver of [0, 1]) {
    const state = start();
    roll(state, 2);
    game.onPlayerLeft(state, leaver);
    assert.equal(state.phase, 'setup');
    assert.equal(state.currentPlayer, null);
    assert.equal(state.card, null);
    assert.equal(game.getPhaseDeadline(state), 0);
    assert.deepEqual(game.getPendingActors(state), []);
    const survivor = 1 - leaver;
    assert.equal(game.handleMove({ action: 'roll' }, state, survivor), 'g_invalid_action');
    assert.equal(game.handleMove({ action: 'configure', config }, state, survivor), 'g_invalid_action');
    assert.equal(state.winner, null);
  }
});
