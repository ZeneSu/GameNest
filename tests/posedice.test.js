const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const rules = require('../public/js/posedice');
const deck = require('../public/posedice.json');

function start(count = 3) {
  const state = rules.createState();
  rules.initGame(state, count);
  return state;
}

function move(state, action, seat = state.currentPlayer, extra = {}, value = 0) {
  return rules.handleMove({ action, revision: state.revision, ...extra }, state, seat, 'medium', () => value);
}

test('pose dice has four six-sided dice at each tier, and respects the cap', () => {
  for (const cap of rules.tiers) {
    const state = start();
    assert.equal(deck[cap].length, 4);
    for (const faces of deck[cap]) {
      assert.equal(faces.length, 6);
      assert.equal(new Set(faces).size, 6);
      assert.match(faces[5], /^自选/);
    }
    assert.equal(rules.handleMove({ action: 'roll', revision: 0 }, state, 0, cap, () => 0.999), null);
    assert.equal(state.task.tier, cap);
    assert.equal(rules.limit(state, 'light'), cap !== 'light');
    assert.equal(state.currentPlayer, 0);
    if (cap !== 'light') assert.equal(state.task, null);
  }
});

test('multiple special faces require separate one-time choices from the current player', () => {
  const state = start();
  move(state, 'roll', 0, {}, 0.999);
  assert.deepEqual(state.task.faces, [6, 6, 6, 6]);
  assert.ok(move(state, 'choose', 1, { die: 0, face: 1 }));
  assert.ok(move(state, 'choose', 0, { die: 0, face: 6 }));
  assert.ok(move(state, 'choose', 0, { die: 4, face: 1 }));
  for (let die = 0; die < 4; die++) {
    assert.ok(move(state, 'complete'));
    assert.equal(move(state, 'choose', 0, { die, face: die + 1 }), null);
    assert.ok(move(state, 'choose', 0, { die, face: 5 }));
  }
  assert.deepEqual(state.task.faces, [1, 2, 3, 4]);
  assert.ok(move(state, 'complete', 0, { revision: 1 }));
  assert.equal(move(state, 'complete'), null);
  assert.equal(state.currentPlayer, 1);
});

test('2–4 seats get three turns each, partner skip advances once and other seats cannot skip', () => {
  for (const count of [2, 3, 4]) {
    const state = start(count);
    for (let i = 0; i < count * 3; i++) {
      assert.equal(state.round, 1 + Math.floor(i / count));
      assert.equal(state.currentPlayer, i % count);
      assert.equal(move(state, 'roll'), null);
      assert.equal(state.task.partner, (i + 1) % count);
      if (count > 2) assert.ok(move(state, 'skip', (i + 2) % count));
      assert.equal(i % 2 ? move(state, 'complete') : move(state, 'skip', state.task.partner), null);
    }
    assert.equal(state.winner, -1);
    assert.deepEqual(state.turns, Array(count).fill(3));
    assert.ok(move(state, 'roll'));
  }
});

test('expired partner cancels a pending roll, expired actor passes, fewer than two ends play', () => {
  const state = start(4);
  move(state, 'roll');
  rules.leave(state, 1);
  assert.equal(state.task, null);
  move(state, 'roll');
  assert.equal(state.task.partner, 2);
  rules.leave(state, 0);
  assert.equal(state.currentPlayer, 2);
  rules.leave(state, 3);
  assert.equal(state.winner, -1);
});

test('same-device setup assigns roles, renders 24 sides and blocks a roll during Freeze', async () => {
  const button = { dataset: { action: 'roll' } };
  const controls = { '#pdCount': { value: '3' }, '#pdRoles': {}, '#pdCap': { value: 'light' }, button: {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll: selector => selector === '[data-action]' ? [button] : [],
  };
  const elements = { pdLocal: root, pdFreeze: {}, pdPaused: { showModal() {} } };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    document: { getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
  };
  for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls['#pdRoles'].textContent, '丈夫 · 妻子 · 单男');
  for (const count of ['2', '4']) {
    controls['#pdCount'].value = count;
    controls['#pdCount'].onchange();
    assert.equal(controls['#pdRoles'].textContent.split(' · ').length, Number(count));
  }
  controls.button.onclick();
  assert.match(root.innerHTML, /轮到 夫妻A夫/);
  assert.doesNotMatch(root.innerHTML, /class="pd-side"/);
  elements.pdFreeze.onclick();
  button.onclick();
  assert.match(root.innerHTML, /摇四骰/);
  elements.pdPaused.onclose();
  button.onclick();
  assert.match(root.innerHTML, /搭档 夫妻A妻/);
  assert.match(root.innerHTML, /pd-roll/);
  assert.equal(root.innerHTML.match(/class="pd-side"/g).length, 24);
});

test('pending actors include the partner only during the offer, with skip permission only', () => {
  const { getPendingActors } = require('../games/posedice');
  const state = start();
  assert.deepEqual(getPendingActors(state), [0]);
  move(state, 'roll');
  assert.deepEqual(getPendingActors(state), [0, 1]);
  assert.ok(move(state, 'complete', 1));
  assert.equal(move(state, 'skip', 1), null);
  assert.deepEqual(getPendingActors(state), [1]);
  rules.leave(state, 0);
  rules.leave(state, 1);
  assert.deepEqual(getPendingActors(state), []);
});

test('local refresh restores posedice round and task, restart keeps settings', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };

  async function localPage(random = () => 0) {
    const actions = ['roll', 'complete', 'skip'].map(action => ({ dataset: { action } }));
    const controls = { '#pdCount': { value: '3' }, '#pdRoles': {}, '#pdCap': { value: 'light' }, button: {}, '[data-again]': {} };
    const root = {
      querySelector: selector => controls[selector],
      querySelectorAll: selector => selector === '[data-action]' ? actions : [],
    };
    const elements = { pdLocal: root, pdFreeze: {}, pdPaused: { showModal() {} } };
    const context = {
      localStorage: storage,
      PartyUI: { avatarLabel: (seat, name, label) => label },
      document: { getElementById: id => elements[id] },
      fetch: async () => ({ json: () => deck }),
      Math: Object.assign(Object.create(Math), { random }),
    };
    for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
    }
    await new Promise(resolve => setImmediate(resolve));
    return { controls, elements, root, rollBtn: actions[0], completeBtn: actions[1] };
  }

  const page = await localPage();
  page.controls['#pdCount'].value = '4';
  page.controls['#pdCap'].value = 'heavy';
  page.controls['#pdCap'].onchange();
  page.controls.button.onclick();
  page.rollBtn.onclick();
  assert.match(page.root.innerHTML, /搭档 夫妻A妻/);

  const resumed = await localPage();
  assert.match(resumed.root.innerHTML, /搭档 夫妻A妻/);
  assert.doesNotMatch(resumed.root.innerHTML, /pd-roll/);
  assert.equal(resumed.elements.pdFreeze.hidden, false);
  resumed.completeBtn.onclick();
  assert.match(resumed.root.innerHTML, /轮到 夫妻A妻/);

  for (let i = 0; i < 11; i++) {
    resumed.rollBtn.onclick();
    resumed.completeBtn.onclick();
  }
  assert.match(resumed.root.innerHTML, /本局结束/);
  resumed.controls['[data-again]'].onclick();
  const setup = await localPage();
  assert.equal(setup.controls['#pdCount'].value, '4');
  assert.equal(setup.controls['#pdCap'].value, 'heavy');
  storage.setItem('posedice.local.v1', '{');
  assert.match((await localPage()).root.innerHTML, /开始轮玩/);
});

test('posedice and lovedice stay on inline results without popping up the draw overlay', () => {
  const source = fs.readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  const line = source.split('\n').find(l => l.includes('Inline results include interactive rewards'));
  assert.ok(line && line.includes("'posedice'") && line.includes("'partywheel'") && line.includes("'lovedice'"));
});

test('posedice hides pause on settlement, preserves 2p count on replay, and avoids draw copy online', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };
  const actions = ['roll', 'complete'].map(action => ({ dataset: { action } }));
  const controls = { '#pdCount': { value: '3' }, '#pdRoles': {}, '#pdCap': { value: 'light' }, button: {}, '[data-again]': {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll: selector => selector === '[data-action]' ? actions : [],
  };
  const elements = { pdLocal: root, pdFreeze: {}, pdPaused: { showModal() {} } };
  const context = {
    localStorage: storage,
    PartyUI: { avatarLabel: (seat, name, label) => label },
    document: { getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
  };
  for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  controls['#pdCount'].value = '2';
  controls['#pdCount'].onchange();
  controls.button.onclick();
  assert.equal(elements.pdFreeze.hidden, false);
  for (let i = 0; i < 6; i++) {
    actions[0].onclick();
    actions[1].onclick();
  }
  assert.match(root.innerHTML, /本局结束/);
  assert.equal(elements.pdFreeze.hidden, true);
  assert.equal(root.innerHTML.match(/data-again/g).length, 1);
  controls['[data-again]'].onclick();
  assert.equal(controls['#pdCount'].value, '2');
  assert.match(root.innerHTML, /<option value="2" selected>2<\/option>/);

  // Online syncGameActions hides the global pause button on posedice settlement.
  const source = fs.readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  const section = (a, b) => source.slice(source.indexOf(a), source.indexOf(b));
  const freezeBtn = { hidden: false };
  const box = { style: {}, querySelector: () => ({ style: {} }) };
  const ctx = {
    game: 'posedice',
    players: [{ isHost: true }, {}],
    state: { winner: -1 },
    isHost: true,
    spectating: false,
    el: { overlay: { style: {} }, gameActions: box },
    document: { getElementById: () => box, querySelector: sel => sel === '#roomSafety .freeze' ? freezeBtn : null },
    _t: k => k,
  };
  const { syncGameActions } = vm.runInNewContext(
    section('function isGameFinished(', 'function showGame(') + '({ syncGameActions })', ctx);
  syncGameActions();
  assert.equal(freezeBtn.hidden, true);
  ctx.state.winner = null;
  syncGameActions();
  assert.equal(freezeBtn.hidden, false);
  assert.match(source, /\['posedice', 'partywheel'\]\.includes\(game\)\s*\?\s*'本局结束'/);
});

test('posedice online opponent view matches host faces and task without re-randomizing', async () => {
  const serverGame = require('../games/posedice');
  const state = serverGame.createState();
  serverGame.initGame(state, 2);
  assert.equal(serverGame.handleMove({ action: 'roll', revision: 0 }, state, 0, 'medium'), null);
  assert.equal(state.task.words.length, 4);
  if (state.task.faces.includes(6)) {
    while (state.task.faces.includes(6)) {
      const die = state.task.faces.indexOf(6);
      assert.equal(serverGame.handleMove({ action: 'choose', die, face: 2, revision: state.revision }, state, 0, 'medium'), null);
    }
  }
  assert.equal(typeof state.task.text, 'string');

  async function mountOnline(seat) {
    let randomCalls = 0;
    const win = {
      roomCommon: {
        mode: 'couple',
        frozen: false,
        seats: [
          { index: 0, nickname: '房主甲', label: '玩家A' },
          { index: 1, nickname: '伴侣乙', label: '玩家B' },
        ],
      },
      getPlayerName: i => ['房主甲', '伴侣乙'][i],
      makeGameMove() {},
    };
    const root = {
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const context = {
      window: win,
      PartyUI: { avatarLabel: (i, n, label) => label },
      document: { getElementById: () => null },
      fetch: async () => ({ json: async () => deck }),
      Math: Object.assign(Object.create(Math), { random: () => { randomCalls++; return 0.99; } }),
    };
    for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
    }
    const renderer = win.gameRenderers.get('posedice');
    renderer.render(structuredClone(state), root, seat);
    await new Promise(resolve => setImmediate(resolve));
    // Re-rendering the same revision should keep identical faces/task without calling random.
    renderer.render(structuredClone(state), root, seat);
    return { html: root.innerHTML, randomCalls };
  }

  const host = await mountOnline(0);
  const guest = await mountOnline(1);
  assert.equal(host.randomCalls, 0);
  assert.equal(guest.randomCalls, 0);
  const extractFaces = html => [...html.matchAll(/data-die="(\d)" data-face="(\d)" data-word="([^"]+)"/g)]
    .map(([, die, face, word]) => ({ die: Number(die), face: Number(face), word }));
  const hostFaces = extractFaces(host.html);
  const guestFaces = extractFaces(guest.html);
  assert.equal(hostFaces.length, 4);
  assert.deepEqual(guestFaces, hostFaces);
  assert.deepEqual(guestFaces.map(f => f.face), state.task.faces);
  assert.deepEqual(guestFaces.map(f => f.word), state.task.words);
  const extractTask = html => html.match(/<div class="pd-detail"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.equal(extractTask(guest.html), extractTask(host.html));
  assert.ok(extractTask(guest.html).includes(state.task.text));
});

test('local posedice persists pause across refresh and blocks moves until explicit resume', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };

  async function mount() {
    const actions = ['roll', 'complete', 'skip'].map(action => ({ dataset: { action } }));
    const controls = { '#pdCount': { value: '2' }, '#pdRoles': {}, '#pdCap': { value: 'light' }, button: {} };
    const root = {
      querySelector: selector => controls[selector],
      querySelectorAll: selector => selector === '[data-action]' ? actions : [],
    };
    const pdPaused = {
      open: false,
      showModal() { this.open = true; },
      close() { this.open = false; this.onclose?.(); },
    };
    const elements = { pdLocal: root, pdFreeze: {}, pdPaused };
    const context = {
      localStorage: storage,
      PartyUI: { avatarLabel: (seat, name, label) => label },
      document: { getElementById: id => elements[id] },
      fetch: async () => ({ json: () => deck }),
      Math: Object.assign(Object.create(Math), { random: () => 0 }),
    };
    for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
    }
    await new Promise(resolve => setImmediate(resolve));
    return { controls, elements, root, rollBtn: actions[0], completeBtn: actions[1] };
  }

  const first = await mount();
  first.controls.button.onclick();
  first.elements.pdFreeze.onclick();
  assert.equal(first.elements.pdPaused.open, true);
  assert.equal(JSON.parse(data.get('posedice.local.v1')).pause.frozen, true);

  // Refresh while paused: modal stays open, 已暂停 is shown, and rolling is blocked.
  const resumed = await mount();
  assert.equal(resumed.elements.pdPaused.open, true);
  assert.match(resumed.root.innerHTML, /已暂停/);
  assert.match(resumed.root.innerHTML, /data-action="roll" disabled/);
  resumed.rollBtn.onclick();
  assert.equal(JSON.parse(data.get('posedice.local.v1')).state.task, null);

  // Explicitly resume: pause flag clears and rolling works again.
  resumed.elements.pdPaused.close();
  assert.equal(JSON.parse(data.get('posedice.local.v1')).pause, null);
  assert.doesNotMatch(resumed.root.innerHTML, /已暂停/);
  resumed.rollBtn.onclick();
  assert.ok(JSON.parse(data.get('posedice.local.v1')).state.task);
});

test('online posedice refresh during the guest turn thaws the heading and controls without changing the dice or revision', async () => {
  const game = start(2);
  assert.equal(move(game, 'roll', 0), null);
  assert.equal(move(game, 'skip', 0), null);
  assert.equal(game.currentPlayer, 1);
  const requests = [];
  const win = {
    roomCommon: {
      mode: 'couple', frozen: true,
      seats: [{ index: 0, nickname: '房主', label: '玩家A' }, { index: 1, nickname: '访客', label: '玩家B' }],
    },
    getPlayerName: i => ['房主', '访客'][i],
    makeGameMove: request => requests.push(request),
  };
  // Model the rendered nodes, including actual disabled attributes and retained animation.
  let renders = 0;
  let heading, roundLabel, buttons, tray;
  const root = {
    set innerHTML(html) {
      renders++;
      heading = { innerHTML: html.match(/<h2>(.*?)<\/h2>/s)?.[1] };
      roundLabel = { textContent: html.match(/<small>(.*?)<\/small>/s)?.[1] };
      buttons = [...html.matchAll(/<button[^>]*data-(action|choice)="([^"]+)"([^>]*)>/g)].map(
        ([, type, value, attrs]) => ({ dataset: { [type]: value }, disabled: /\bdisabled\b/.test(attrs) }));
      tray = html.includes('class="pd-tray') ? {
        classList: { toggle(cls, enabled) { tray.paused = enabled; } },
      } : null;
    },
    querySelector: selector => ({
      '.pd-panel': root, '.pd-panel > small': roundLabel, '.pd-panel > h2': heading, '.pd-tray': tray,
    })[selector],
    querySelectorAll: selector => selector === '[data-action], [data-choice]' ? buttons :
      buttons?.filter(button => selector === '[data-action]' ? button.dataset.action : button.dataset.choice) || [],
  };
  const context = {
    window: win,
    PartyUI: { avatarLabel: (i, n, label) => label },
    document: { getElementById: () => null },
    fetch: async () => ({ json: () => deck }),
  };
  for (const script of ['party-roles', 'posedice', 'renderers/posedice']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  const renderer = win.gameRenderers.get('posedice');
  // The room_joined snapshot after refreshing while paused draws a disabled roll button.
  renderer.render(structuredClone(game), root, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(heading.innerHTML, /已暂停/);
  assert.match(roundLabel.textContent, /已暂停/);
  assert.equal(buttons[0].disabled, true);
  buttons[0].onclick(); // even an attempted programmatic click while paused must not send.
  assert.equal(requests.length, 0);

  win.roomCommon.frozen = false;
  renderer.onSafety(win.roomCommon); // common:snapshot contains no game-state update.
  assert.doesNotMatch(heading.innerHTML, /已暂停/);
  assert.doesNotMatch(roundLabel.textContent, /已暂停/);
  assert.equal(buttons[0].disabled, false);
  assert.equal(renders, 1, 'only the initial board is rendered');
  buttons[0].onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ action: 'roll', revision: game.revision }]);

  assert.equal(move(game, 'roll', 1, {}, 0.999), null);
  renderer.render(structuredClone(game), root, 1);
  const rollTray = tray;
  const rollRenders = renders;
  assert.equal(buttons.filter(button => button.dataset.choice).length, 5);
  assert.equal(buttons.some(button => button.dataset.action === 'skip'), true);

  // An unchanged game revision can arrive together with new room safety state.
  win.roomCommon.frozen = true;
  renderer.render(structuredClone(game), root, 1);
  assert.match(heading.innerHTML, /已暂停/);
  assert.ok(buttons.every(button => button.disabled));
  assert.equal(tray.paused, true);
  buttons[0].onclick();
  assert.equal(requests.length, 1);

  win.roomCommon.frozen = false;
  renderer.onSafety(win.roomCommon);
  assert.doesNotMatch(heading.innerHTML, /已暂停/);
  assert.ok(buttons.every(button => !button.disabled));
  assert.equal(tray.paused, false);
  assert.equal(tray, rollTray, 'safety update must not replace the animated dice tray');
  assert.equal(renders, rollRenders);
  const skip = buttons.find(button => button.dataset.action === 'skip');
  skip.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(requests.at(-1))), { action: 'skip', revision: game.revision });
  assert.equal(move(game, 'skip', 1), null);
  renderer.render(structuredClone(game), root, 1);
  assert.match(heading.innerHTML, /轮到 房主/);
  assert.equal(buttons.some(button => button.dataset.action === 'roll'), false);
});
