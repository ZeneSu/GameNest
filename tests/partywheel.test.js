const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../public/js/partywheel');
const game = require('../games/partywheel');
const deck = require('../public/partywheel.json');

const total = deck.sectors.reduce((sum, { weight }) => sum + weight, 0);

function start(count = 3) {
  const state = rules.createState();
  rules.initGame(state, count);
  return state;
}

function spin(state, id, cap = 'light', draw = 0) {
  const index = deck.sectors.findIndex(sector => sector.id === id);
  const first = deck.sectors.slice(0, index).reduce((sum, { weight }) => sum + weight, 0);
  const values = [(first + 0.5) / total, draw];
  return rules.handleMove({ action: 'spin', revision: state.revision }, state, state.currentPlayer, deck, cap, () => values.shift());
}

function move(state, action, seat = state.currentPlayer, revision = state.revision) {
  return rules.handleMove({ action, revision }, state, seat, deck, 'light');
}

function selectTier(state, tier, cap = 'heavy', seat = state.currentPlayer) {
  return game.handleMove({ action: 'set_tier', tier, revision: state.revision }, state, seat, cap);
}

test('only the current player selects within the cap, and redraw cools without spending a turn', () => {
  const state = start();
  assert.equal(state.tier, 'light');
  assert.equal(selectTier(state, 'heavy', 'medium'), 'g_invalid_action');
  assert.equal(selectTier(state, 'other'), 'g_invalid_action');
  assert.equal(selectTier(state, 'medium', 'heavy', 1), 'g_not_your_turn');
  assert.equal(state.revision, 0);
  assert.equal(selectTier(state, 'heavy'), null);
  assert.equal(spin(state, 'transfer', 'heavy'), null);
  assert.equal(selectTier(state, 'light'), 'g_not_your_turn');
  const redraw = seat => rules.handleMove({ action: 'redraw', revision: state.revision }, state, seat, deck, 'heavy', () => 0);
  assert.equal(redraw(2), 'g_not_your_turn');
  for (const tier of ['medium', 'light', 'light']) {
    const previous = state.task.id;
    assert.equal(redraw(state.task.partner), null);
    assert.equal(state.tier, tier);
    assert.equal(state.task.tier, tier);
    assert.notEqual(state.task.id, previous);
    assert.equal(state.currentPlayer, 0);
    assert.deepEqual(state.turns, [0, 0, 0]);
  }
  assert.equal(move(state, 'complete', state.task.actor), null);
  assert.equal(state.currentPlayer, 1);
});

test('room icebreakers and bet settlement survive a free redraw', () => {
  const state = start();
  const tracker = require('../public/js/party-deck');
  tracker.bindState(state, tracker.createTracker({ icebreakerRounds: 2 }));
  assert.equal(selectTier(state, 'heavy'), null);
  const bet = { target: 'special', stake: 2 };
  assert.equal(rules.handleMove({ action: 'spin', bet, revision: state.revision }, state, 0, deck, 'heavy', () => 0), null);
  assert.equal(state.task.tier, 'light');
  assert.equal(state.chips[0], 8);
  const initialSector = state.sector;
  const betResults = structuredClone(state.lastBetResults);
  assert.equal(state.task.originalSector, initialSector);
  assert.equal(state.task.redrawn, false);
  assert.equal(rules.handleMove({ action: 'redraw', revision: state.revision }, state, 1, deck, 'heavy', () => 0), null);
  assert.equal(state.chips[0], 8);
  assert.equal(state.spins, 1);
  assert.equal(state.task.originalSector, initialSector);
  assert.equal(state.task.redrawn, true);
  assert.deepEqual(state.lastBetResults, betResults);
  assert.equal(state.task.betMissed, true);
  assert.equal(move(state, 'complete'), null);
  assert.equal(state.chips[0], 10);
  assert.equal(selectTier(state, 'heavy'), null);
  assert.equal(spin(state, 'warm', 'heavy'), null);
  assert.equal(state.task.tier, 'light');
});

test('unreachable group and exact bets cost nothing and give no comeback bonus', () => {
  const state = start();
  const card = deck.tasks.find(card => card.tier === 'light' && !card.tags.some(tag => rules.betMatches('talk', tag)));
  state.bags.light = { remaining: [card.id], last: null };
  const side = { action: 'bet', revision: 0, target: 'sector:warm', stake: 2 };
  assert.equal(game.handleMove(side, state, 1), null);
  const spinBet = { action: 'spin', revision: 0, bet: { target: 'talk', stake: 2 } };
  assert.equal(rules.handleMove(spinBet, state, 0, deck, 'light', () => 0), null);
  assert.deepEqual(state.chips, [10, 10, 10]);
  assert.deepEqual(state.lastBetResults.map(result => result.voided), [true, true]);
  assert.equal(state.task.betMissed, false);
});

test('ordinary and special sectors exhaust one bag per level, including the refill boundary', () => {
  const state = start();
  const size = deck.tasks.filter(card => card.tier === 'light').length;
  for (let cycle = 0; cycle < 2; cycle++) {
    const seen = new Set();
    for (let i = 0; i < size; i++) {
      const previous = state.task?.id;
      const action = previous ? 'redraw' : 'spin';
      const random = [i % 2 ? 0.999 : 0, i === size - 1 ? 0 : 0.999];
      assert.equal(rules.handleMove({ action, revision: state.revision }, state, 0, deck, 'light', () => random.shift()), null);
      assert.notEqual(state.task.id, previous);
      seen.add(state.task.id);
    }
    assert.equal(seen.size, size);
  }
});

test('switching back resumes the bag, idle cap changes clamp the level and a new game clears it', () => {
  const state = start();
  spin(state, 'warm');
  const first = state.task.id;
  move(state, 'skip');
  selectTier(state, 'heavy');
  spin(state, 'warm', 'heavy');
  assert.equal(rules.limit(state, 'medium'), true);
  assert.equal(state.task, null);
  assert.equal(rules.limit(state, 'light'), true);
  spin(state, 'warm');
  assert.notEqual(state.task.id, first);
  rules.initGame(state, 3);
  assert.deepEqual(state, start());
});

test('12 configured sectors receive exactly their weight shares', () => {
  assert.equal(deck.sectors.length, 12);
  const picks = Array(12).fill(0);
  for (let ticket = 0; ticket < total; ticket++) {
    picks[rules.pickSector(deck.sectors, () => (ticket + 0.5) / total)]++;
  }
  assert.deepEqual(picks, deck.sectors.map(sector => sector.weight));
  assert.equal(rules.pickSector(deck.sectors, () => 0), 0);
  assert.equal(rules.pickSector(deck.sectors, () => 1 - Number.EPSILON), 11);
});

test('at least 60 unique cards offer each intensity at every ordinary sector', () => {
  assert.ok(deck.tasks.length >= 60);
  assert.equal(new Set(deck.tasks.map(card => card.id)).size, deck.tasks.length);
  assert.equal(new Set(deck.tasks.map(card => card.text)).size, deck.tasks.length);
  for (const { id } of deck.sectors.slice(0, 9)) {
    for (const tier of rules.tiers) {
      const state = start();
      assert.ok(deck.tasks.some(card => card.tags.includes(id) && card.tier === tier));
      assert.equal(selectTier(state, tier), null);
      assert.equal(spin(state, id, tier, 0.999), null);
      assert.equal(state.task.tier, tier);
      assert.equal(rules.limit(state, 'light'), tier !== 'light');
      assert.equal(state.currentPlayer, 0);
      if (tier !== 'light') assert.equal(state.task, null);
    }
  }
});

test('chain gives at most one extra spin and it may be declined', () => {
  const state = start();
  assert.equal(spin(state, 'chain'), null);
  assert.equal(move(state, 'complete'), null);
  assert.equal(state.canChain, true);
  assert.equal(state.turns[0], 0);
  assert.equal(spin(state, 'chain'), null);
  assert.equal(move(state, 'complete'), null);
  assert.equal(state.canChain, false);
  assert.equal(state.turns[0], 1);
  assert.equal(spin(state, 'chain'), null);
  assert.equal(move(state, 'complete'), null);
  assert.equal(move(state, 'pass_bonus', 2), 'g_not_your_turn');
  assert.equal(move(state, 'pass_bonus'), null);
  assert.equal(state.currentPlayer, 2);
});

test('transfer supports both confirming and cancelling swap, and both players can skip', () => {
  for (const action of ['complete', 'skip']) {
    const state = start();
    spin(state, 'transfer');
    assert.equal(state.task.actor, 0);
    assert.ok(move(state, 'complete'));
    assert.ok(move(state, 'confirm_transfer', 1));
    assert.ok(move(state, 'cancel_transfer', 1));
    assert.equal(move(state, 'confirm_transfer'), null);
    assert.equal(state.task.actor, 1);
    assert.equal(state.task.partner, 0);
    assert.equal(game.getCurrentActor(state), 1);
    assert.deepEqual(game.getPendingActors(state), [1, 0]);
    assert.equal(move(state, 'complete', 0), 'g_not_your_turn');
    assert.equal(move(state, 'skip', 2), 'g_not_your_turn');
    assert.equal(move(state, action, 1, 0), 'g_invalid_action');
    assert.equal(move(state, action, action === 'complete' ? 1 : 0), null);
    assert.equal(state.currentPlayer, 1);
    assert.equal(state.turns[0], 1);
  }
  const cancelled = start();
  spin(cancelled, 'transfer');
  assert.equal(cancelled.task.pendingTransfer, true);
  assert.equal(move(cancelled, 'cancel_transfer', 1), 'g_invalid_action');
  assert.equal(move(cancelled, 'cancel_transfer', 0), null);
  assert.equal(cancelled.task.pendingTransfer, undefined);
  assert.equal(cancelled.task.actor, 0);
  assert.equal(cancelled.task.partner, 1);
  assert.equal(move(cancelled, 'complete', 1), 'g_not_your_turn');
  assert.equal(move(cancelled, 'complete', 0), null);
  assert.equal(cancelled.currentPlayer, 1);
  assert.equal(cancelled.turns[0], 1);
});

test('pass sector offers a skippable task and expired transfer seats cannot deadlock', () => {
  const state = start(4);
  spin(state, 'pass');
  assert.equal(state.task.special, 'pass');
  assert.equal(move(state, 'skip', 1), null);
  spin(state, 'transfer');
  rules.leave(state, 2);
  assert.equal(state.task, null);
  assert.equal(state.currentPlayer, 1);
  spin(state, 'transfer');
  assert.equal(move(state, 'confirm_transfer'), null);
  assert.equal(state.task.actor, 3);
  rules.leave(state, 1);
  assert.equal(state.currentPlayer, 3);
  rules.leave(state, 3);
  assert.equal(state.winner, -1);
});

test('2–4 players finish after three turns each', () => {
  for (const seats of [2, 3, 4]) {
    const state = start(seats);
    for (let turn = 0; turn < seats * 3; turn++) {
      assert.equal(state.currentPlayer, turn % seats);
      assert.equal(spin(state, 'warm'), null);
      assert.equal(move(state, 'complete'), null);
    }
    assert.deepEqual(state.turns, Array(seats).fill(3));
    assert.equal(state.winner, -1);
    assert.deepEqual(game.getPendingActors(state), []);
  }
});

test('same-device role preview, twelve labels and Freeze share the actual renderer', async () => {
  const button = { dataset: { action: 'spin' } };
  const actorSkip = { dataset: { action: 'skip', skipSeat: '0' } };
  const partnerSkip = { dataset: { action: 'skip', skipSeat: '1' } };
  const random = [0, 0, 0.999, 0];
  let tick;
  const close = {};
  const dialog = {
    showModal() { this.open = true; },
    close() { this.open = false; },
    append() {}, before() {},
    querySelector: selector => selector === '[data-close]' ? close : {},
  };
  const settings = { '[data-night]': {} };
  const muteButton = { setAttribute(key, value) { this[key] = value; } };
  const stored = new Map();
  let audioStarts = 0;
  const panel = { classList: { toggle() {} }, querySelector: selector => settings[selector] };
  const controls = {
    '.pw-full': dialog, '.pw-panel': panel, '.pw-result': { classList: { remove() {} } },
    '#pwCount': { value: '3' }, '#pwRoles': {}, '#pwCap': { value: 'light' }, '.ps-primary': {},
  };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll: selector => selector === '[data-action]' ? [button, actorSkip, partnerSkip] : [],
  };
  const elements = { pwLocal: root, pwFreeze: {}, pwMute: muteButton, pwPaused: { showModal() {} } };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) },
    window: {
      matchMedia: () => ({ matches: true }),
      AudioContext: class { constructor() { audioStarts++; } },
    },
    setInterval(callback) { tick = callback; },
    clearInterval() { tick = null; },
    document: { getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
    Math: Object.create(Math, { random: { value: () => random.shift() } }),
  };
  for (const script of ['party-roles', 'party-freeze', 'partywheel', 'renderers/partywheel']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls['#pwRoles'].textContent, '丈夫 · 妻子 · 单男');
  controls['#pwCount'].value = '4';
  controls['#pwCount'].onchange();
  assert.match(controls['#pwRoles'].textContent, /夫妻B妻/);
  settings['[data-night]'].onclick({ currentTarget: { setAttribute() {} } });
  assert.doesNotMatch(root.innerHTML, /data-mute/);
  muteButton.onclick();
  assert.equal(muteButton['aria-pressed'], true);
  assert.equal(stored.get('pwNight'), '1');
  assert.equal(stored.get('gn_muted'), '1');
  controls['.ps-primary'].onclick();
  assert.match(root.innerHTML, /轮到 夫妻A夫/);
  assert.doesNotMatch(root.innerHTML, /data-mute/);
  assert.equal(muteButton['aria-pressed'], true);
  assert.equal(root.innerHTML.match(/class="pw-label/g).length, 12);
  elements.pwFreeze.onclick();
  button.onclick();
  assert.match(root.innerHTML, /转动转盘/);
  elements.pwPaused.onclose();
  button.onclick();
  assert.match(root.innerHTML, /双方已完成/);
  assert.match(root.innerHTML, /pw-spin/);
  assert.equal(audioStarts, 0);
  assert.match(root.innerHTML, /夫妻A妻 跳过/);
  assert.equal(dialog.open, true);
  close.onclick();
  assert.equal(dialog.open, false);
  assert.equal(tick, null);
  partnerSkip.onclick();
  assert.match(root.innerHTML, /跳过次数 · 夫妻A夫 0 \/ 夫妻A妻 1/);
  button.dataset.action = 'spin';
  button.onclick();
  assert.match(root.innerHTML, /跳过（免记）/);
  assert.equal(dialog.open, true);
  for (let i = 0; i < 15; i++) tick();
  assert.equal(dialog.open, false);
  assert.equal(tick, null);
  actorSkip.onclick();
  assert.match(root.innerHTML, /跳过次数 · 夫妻A夫 0 \/ 夫妻A妻 1/);
});

function wheelControls() {
  return {
    '.pw-panel': { classList: { toggle() {} }, querySelector: () => ({}) },
    '.pw-dial': {},
    '.ps-primary': {},
  };
}

test('local refresh restores wheel progress, restart keeps settings, and 4p avatars distinguish 夫/妻', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };

  async function localPage(random = () => 0) {
    const actions = ['spin', 'complete', 'cancel_transfer'].map(action => ({ dataset: { action } }));
    const controls = { '#pwCount': { value: '3' }, '#pwRoles': {}, '#pwCap': { value: 'light' }, ...wheelControls(), '[data-again]': {} };
    const root = {
      querySelector: selector => controls[selector],
      querySelectorAll: selector => selector === '[data-action]' ? actions : [],
    };
    const elements = { pwLocal: root, pwFreeze: {}, pwPaused: {
      showModal() { this.open = true; },
      close() { this.open = false; this.onclose?.(); },
    } };
    const context = {
      clearInterval() {},
      matchMedia: () => ({ matches: false }),
      localStorage: storage,
      location: { pathname: '/partywheel.html', search: '' },
      URLSearchParams,
      addEventListener() {},
      document: { addEventListener() {}, getElementById: id => elements[id] },
      fetch: async () => ({ json: () => deck }),
      Math: Object.assign(Object.create(Math), { random }),
    };
    context.window = context;
    for (const script of ['ui/avatar', 'party-ui', 'party-roles', 'party-freeze', 'partywheel', 'renderers/partywheel']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
    }
    await new Promise(resolve => setImmediate(resolve));
    return { controls, elements, root, spinBtn: actions[0], completeBtn: actions[1], cancelBtn: actions[2] };
  }

  const page = await localPage();
  page.controls['#pwCount'].value = '4';
  page.controls['#pwCap'].value = 'heavy';
  page.controls['#pwCap'].onchange();
  page.controls['.ps-primary'].onclick();
  assert.ok(page.root.innerHTML.includes('aria-hidden="true">夫</span><span>夫妻A夫</span>'));
  page.spinBtn.onclick();
  assert.ok(page.root.innerHTML.includes('aria-hidden="true">夫</span><span>夫妻A夫</span>'));
  assert.ok(page.root.innerHTML.includes('aria-hidden="true">妻</span><span>夫妻A妻</span>'));

  const old = JSON.parse(storage.getItem('partywheel.local.v1')).state;
  page.elements.pwFreeze.onclick();
  const resumed = await localPage();
  assert.equal(resumed.elements.pwPaused.open, true);
  assert.deepEqual(JSON.parse(storage.getItem('partywheel.local.v1')).pause, { frozen: true, condition: 'explicit_resume' });
  resumed.completeBtn.onclick();
  assert.deepEqual(JSON.parse(storage.getItem('partywheel.local.v1')).state, old);
  resumed.elements.pwPaused.close();
  assert.equal(JSON.parse(storage.getItem('partywheel.local.v1')).pause, null);
  assert.match(resumed.root.innerHTML, /双方已完成/);
  assert.doesNotMatch(resumed.root.innerHTML, /pw-spin/);
  assert.equal(resumed.elements.pwFreeze.hidden, false);
  resumed.completeBtn.onclick();
  assert.ok(resumed.root.innerHTML.includes('轮到 <span class="party-avatar-label"><span class="gn-av fallback " aria-hidden="true">妻</span><span>夫妻A妻</span>'));

  // Finish all remaining turns (4 seats * 3 rounds = 12 turns; 1 done, 11 left).
  for (let i = 0; i < 11; i++) {
    resumed.spinBtn.onclick();
    resumed.completeBtn.onclick();
  }
  assert.match(resumed.root.innerHTML, /本局结束/);
  const finalState = JSON.parse(storage.getItem('partywheel.local.v1')).state;
  const finished = await localPage();
  assert.match(finished.root.innerHTML, /本局结束/);
  assert.equal(finished.elements.pwFreeze.hidden, true);
  assert.deepEqual(JSON.parse(storage.getItem('partywheel.local.v1')).state, finalState);
  finished.controls['[data-again]'].onclick();
  const setup = await localPage();
  assert.equal(setup.controls['#pwCount'].value, '4');
  assert.equal(setup.controls['#pwCap'].value, 'heavy');
  storage.setItem('partywheel.local.v1', '{');
  assert.match((await localPage()).root.innerHTML, /开始轮玩/);
});

test('online wheel renderer synchronizes task, authoritative angle and cancel_transfer across clients', async () => {
  function onlineClient() {
    const sent = [];
    const controls = wheelControls();
    const root = { querySelector: selector => controls[selector], querySelectorAll: () => [] };
    const window = {
      matchMedia: () => ({ matches: false }),
      roomCommon: { frozen: false, seats: [{ index: 0, nickname: '甲', label: '丈夫' }, { index: 1, nickname: '乙', label: '妻子' }] },
      getPlayerName: i => ['甲', '乙'][i],
      makeGameMove: move => sent.push(move),
    };
    const context = {
      clearInterval() {},
      window,
      PartyUI: { avatarLabel: (seat, name, label) => label },
      PartyWheel: rules,
      document: { getElementById: () => null },
      fetch: async () => ({ json: async () => deck }),
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/partywheel'), 'utf8'), context);
    return { renderer: window.gameRenderers.get('partywheel'), root, sent };
  }

  const host = onlineClient();
  const guest = onlineClient();
  const state = start(2);
  host.renderer.render(structuredClone(state), host.root, 0);
  guest.renderer.render(structuredClone(state), guest.root, 1);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(spin(state, 'transfer'), null);
  assert.equal(state.angle % 360, (360 - state.sector * 30) % 360);
  assert.ok(state.angle >= 1080);

  host.renderer.render(structuredClone(state), host.root, 0);
  guest.renderer.render(structuredClone(state), guest.root, 1);
  const anglePattern = new RegExp(`--from:${state.prevAngle}deg;--to:${state.angle}deg`);
  assert.match(host.root.innerHTML, anglePattern);
  assert.match(guest.root.innerHTML, anglePattern);
  assert.ok(host.root.innerHTML.includes(state.task.text));
  assert.ok(guest.root.innerHTML.includes(state.task.text));
  assert.match(host.root.innerHTML, /data-action="cancel_transfer"/);
});

test('partywheel hides pause on settlement, preserves 2p count on replay, and stays inline online', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };
  const actions = ['spin', 'complete'].map(action => ({ dataset: { action } }));
  const controls = { '#pwCount': { value: '3' }, '#pwRoles': {}, '#pwCap': { value: 'light' }, ...wheelControls(), '[data-again]': {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll: selector => selector === '[data-action]' ? actions : [],
  };
  const elements = { pwLocal: root, pwFreeze: {}, pwPaused: { showModal() {} } };
  const context = {
    clearInterval() {},
    window: { matchMedia: () => ({ matches: false }) },
    localStorage: storage,
    PartyUI: { avatarLabel: (seat, name, label) => label },
    document: { getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
  };
  for (const script of ['party-roles', 'party-freeze', 'partywheel', 'renderers/partywheel']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  controls['#pwCount'].value = '2';
  controls['#pwCount'].onchange();
  controls['.ps-primary'].onclick();
  assert.equal(elements.pwFreeze.hidden, false);
  for (let i = 0; i < 6; i++) {
    actions[0].onclick();
    actions[1].onclick();
  }
  assert.match(root.innerHTML, /本局结束/);
  assert.equal(elements.pwFreeze.hidden, true);
  assert.equal(root.innerHTML.match(/data-again/g).length, 1);
  controls['[data-again]'].onclick();
  assert.equal(controls['#pwCount'].value, '2');
  assert.match(root.innerHTML, /<option value="2" selected>2<\/option>/);

  // Online syncGameActions hides pause on partywheel settlement without showing duplicate buttons.
  const source = fs.readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  const section = (a, b) => source.slice(source.indexOf(a), source.indexOf(b));
  const freezeBtn = { hidden: false };
  const box = { style: {}, querySelector: () => ({ style: {} }) };
  const ctx = {
    game: 'partywheel',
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
});

test('wheel renders original bet outcome separately and accepts the exact four-chip stake', async () => {
  const state = start();
  state.chips[0] = 4;
  const data = new Map([['partywheel.local.v1', JSON.stringify({ count: 3, cap: 'light', state, skips: [0, 0, 0] })]]);
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  const target = { dataset: { betTarget: 'talk' } };
  const stake = { dataset: { betStake: '4' } };
  const actions = ['spin', 'redraw'].map(action => ({ dataset: { action } }));
  const controls = { '#pwCount': { value: '3' }, '#pwRoles': {}, '#pwCap': { value: 'light' }, ...wheelControls(),
    '.pw-result': { classList: { remove() {} } },
    '.pw-full': { append() {}, showModal() {}, querySelector() { return {}; } },
  };
  const page = {
    querySelector: s => controls[s],
    querySelectorAll: s => s === '[data-bet-target]' ? [target] : s === '[data-bet-stake]' ? [stake] : s === '[data-action]' ? actions : [],
  };
  const elements = { pwLocal: page, pwFreeze: {}, pwPaused: { showModal() {} } };
  let random = 0;
  const ctx = {
    PartyUI: { avatarLabel: (_seat, _name, label) => label },
    localStorage: storage, clearInterval() {}, setInterval() {},
    window: { matchMedia: () => ({ matches: false }) },
    document: { getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
    Math: Object.assign(Object.create(Math), { random: () => random }),
  };
  for (const script of ['party-roles', 'party-freeze', 'partywheel', 'renderers/partywheel']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), ctx);
  }
  await new Promise(resolve => setImmediate(resolve));
  target.onclick();
  assert.match(page.innerHTML, /data-bet-stake="4">梭哈\(4\)/);
  stake.onclick();
  actions[0].onclick();
  const initial = JSON.parse(storage.getItem('partywheel.local.v1')).state;
  assert.equal(initial.lastBetResults[0].stake, 4);
  const label = deck.sectors[initial.sector].label;
  random = .99;
  actions[1].onclick();
  const redrawn = JSON.parse(storage.getItem('partywheel.local.v1')).state;
  assert.notEqual(redrawn.sector, initial.sector);
  assert.deepEqual(redrawn.lastBetResults, initial.lastBetResults);
  assert.ok(page.innerHTML.includes('首次转盘落点：' + label));
  assert.match(page.innerHTML, /换题结果/);
});
