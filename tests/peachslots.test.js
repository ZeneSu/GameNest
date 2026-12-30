const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../public/js/peachslots');
const deck = require('../public/peachslots.json');

function spin(special, count = 3, cap = 'light') {
  const state = rules.createState();
  rules.initGame(state, count);
  const draws = [0.99, 0, 0, 0, 0, Object.keys(rules.specials).indexOf(special) / 4];
  assert.equal(rules.handleMove({ action: 'spin', revision: 0 }, state, 0, deck, cap, () => draws.shift()), null);
  assert.equal(state.task.special, special);
  if (special === 'swap') {
    assert.equal(state.task.actor, 0);
    assert.equal(state.task.partner, 1);
    assert.ok(rules.handleMove({ action: 'complete', revision: 1 }, state, 0, deck, cap));
    assert.equal(rules.handleMove({ action: 'confirm_swap', revision: 1 }, state, 0, deck, cap), null);
  }
  return state;
}

test('wild only accepts one replacement from the same tier and column', () => {
  const state = spin('wild');
  const change = word => rules.handleMove({ action: 'wild', revision: state.revision, column: 1, word }, state, 0, deck, 'light');
  assert.ok(change(deck.heavy[1][0]));
  assert.ok(change(deck.light[0][0]));
  assert.equal(change(deck.light[1][2]), null);
  assert.equal(state.task.words[1], deck.light[1][2]);
  assert.ok(change(deck.light[1][3]));
});

test('hold keeps one reel and changes the others once', () => {
  const state = spin('hold');
  const original = state.task.words.slice();
  const hold = column => rules.handleMove({ action: 'hold', column, revision: state.revision }, state, 0, deck, 'light');
  assert.ok(hold(3));
  assert.equal(hold(1), null);
  assert.deepEqual(state.task.words.map((w, i) => w === original[i]), [false, true, false]);
  assert.ok(hold(2));
});

test('partner swap reverses two players or picks an alternate, expired seats cannot block a turn', () => {
  const pair = spin('swap', 2);
  assert.deepEqual([pair.task.actor, pair.task.partner], [1, 0]);
  const state = spin('swap', 4);
  assert.equal(state.task.partner, 2);
  rules.leave(state, 2);
  assert.equal(state.task, null);
  rules.leave(state, 0);
  assert.equal(state.currentPlayer, 1);
  rules.leave(state, 3);
  assert.equal(state.winner, -1);
});

test('double caps at 100 and rejects stale, wrong-seat and post-win moves', () => {
  const state = spin('double');
  state.scores[0] = 90;
  const complete = (seat, revision) => rules.handleMove({ action: 'complete', revision }, state, seat, deck, 'light');
  assert.ok(complete(1, 1));
  assert.ok(complete(0, 0));
  assert.equal(complete(0, 1), null);
  assert.equal(state.winner, 0);
  assert.equal(state.scores[0], 100);
  assert.ok(complete(0, 2));
  const fresh = spin('double');
  rules.handleMove({ action: 'complete', revision: 1 }, fresh, 0, deck, 'light');
  assert.equal(fresh.scores[0], 20);
});

test('lowering the cap cancels out-of-bounds tasks without changing the turn', () => {
  for (const cap of rules.levels) {
    const state = spin('wild', 3, cap);
    assert.equal(state.task.tier, cap);
    assert.equal(rules.limit(state, cap), false);
    assert.equal(rules.limit(state, 'light'), cap !== 'light');
    assert.equal(state.currentPlayer, 0);
    if (cap !== 'light') assert.equal(state.task, null);
  }
});

async function localPage(localStorage, random = () => 0.9, options = {}) {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const actions = ['spin', 'complete', 'confirm_swap'].map(action => ({ dataset: { action } }));
  const controls = { '#psCount': { value: '3' }, '#psSeats': {}, '#psCap': { value: 'light' }, button: {}, '[data-again]': {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll(selector) {
      if (selector === '[data-action]') return actions;
      if (selector === '.ps-strip') return [{}];
      return [];
    },
  };
  const elements = { psLocal: root, psFreeze: {}, psPaused: { open: false, showModal() { this.open = true; } }, psLeavePaused: {} };
  const listeners = {};
  const context = {
    localStorage,
    Math: Object.assign(Object.create(Math), { random }),
    location: { pathname: '/peachslots.html', search: options.fresh ? '?fresh=1' : '', href: '/peachslots.html' },
    URLSearchParams,
    addEventListener() {},
    document: { addEventListener(event, fn) { listeners[event] = fn; }, getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
  };
  context.window = context;
  for (const script of ['ui/avatar', 'party-ui', 'party-roles', ...(options.withDeck ? ['party-deck'] : []), 'peachslots', 'renderers/peachslots']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  return { controls, elements, root, spinButton: actions[0], complete: actions[1], context, listeners };
}

test('same-device setup assigns roles and the single Freeze blocks play until resumed', async () => {
  const { controls, elements, root, spinButton } = await localPage(undefined, () => 0.3);
  assert.equal(controls['#psSeats'].textContent, '丈夫 · 妻子 · 单男');
  controls['#psCount'].value = '4';
  controls['#psCount'].onchange();
  assert.equal(controls['#psSeats'].textContent, 'A1（夫） · A2（妻） · B1（夫） · B2（妻）');
  controls.button.onclick();
  const title = root.innerHTML.match(/<h2>(.*?)<\/h2>/)?.[1];
  assert.equal(title, '轮到 <span class="party-avatar-label">' +
    '<span class="gn-av fallback " aria-hidden="true">夫</span><span>A1</span></span>');
  for (const [avatar, name] of [['夫', 'A1'], ['妻', 'A2'], ['夫', 'B1'], ['妻', 'B2']]) {
    assert.ok(root.innerHTML.includes('aria-hidden="true">' + avatar + '</span><span>' + name + '</span>'));
  }
  elements.psFreeze.onclick();
  spinButton.onclick();
  assert.match(root.innerHTML, /转动三列/);
  elements.psPaused.returnValue = 'resume';
  elements.psPaused.open = false;
  elements.psPaused.onclose();
  spinButton.onclick();
  assert.match(root.innerHTML, /A1 → A2/);
  assert.match(root.innerHTML, /待确认：本轮改由 A1 执行，搭档为 B1。/);
});

test('either participant can decline after swap, while only the spinner can score', () => {
  for (const count of [2, 3, 4]) {
    const state = spin('swap', count);
    const move = (seat, action) => rules.handleMove({ action, revision: state.revision }, state, seat, deck, 'light');
    const other = count === 2 ? 1 : 2;
    if (count > 2) assert.ok(move(1, 'skip'));
    assert.ok(move(other, 'complete'));
    assert.equal(move(other, 'skip'), null);
    assert.equal(state.currentPlayer, 1);
    assert.equal(state.task, null);
    assert.ok(state.scores.every(score => score === 0));
  }
});

test('local refresh restores the pending task and turn, restart keeps only settings', async () => {
  const data = new Map();
  const storage = { setItem: (key, value) => data.set(key, value), getItem: key => data.get(key) };
  const page = await localPage(storage);
  page.controls['#psCount'].value = '4';
  page.controls['#psCap'].value = 'heavy';
  page.controls['#psCap'].onchange();
  page.controls.button.onclick();
  page.spinButton.onclick();
  const [key] = data.keys();
  page.complete.onclick();
  const second = await localPage(storage);
  assert.match(second.root.innerHTML, /<h2>轮到 .*>A2<\/span>/);
  assert.match(second.root.innerHTML, /<b>10<\/b>/);
  second.spinButton.onclick();
  assert.match(second.root.innerHTML, /A2 → B1/);
  const resumed = await localPage(storage);
  assert.equal(resumed.root.innerHTML, second.root.innerHTML);
  resumed.complete.onclick();
  // First seat reaches 100 on turn 37.
  for (let turn = 3; turn <= 37; turn++) {
    resumed.spinButton.onclick();
    resumed.complete.onclick();
  }
  assert.match(resumed.root.innerHTML, /<h2>.*>A1<\/span><\/span> 获胜/);
  assert.doesNotMatch(resumed.root.innerHTML, /夫妻[AB]/);
  const completedReload = await localPage(storage);
  assert.match(completedReload.root.innerHTML, /<h2>.*>A1<\/span><\/span> 获胜/);
  completedReload.controls['[data-again]'].onclick();
  const setup = await localPage(storage);
  assert.equal(setup.controls['#psCount'].value, '4');
  assert.equal(setup.controls['#psCap'].value, 'heavy');
  setup.controls.button.onclick();
  assert.deepEqual(JSON.parse(data.get(key)).state.scores, [0, 0, 0, 0]);
  storage.setItem(key, '{');
  assert.match((await localPage(storage)).root.innerHTML, /开始轮玩/);
});

test('departure compares the final pair and only equal scores draw', () => {
  for (const [host, guest, winner] of [[10, 20, 1], [30, 10, 0], [20, 20, -1]]) {
    const state = spin('double');
    state.scores = [host, guest, 90];
    rules.leave(state, 2);
    assert.equal(state.winner, null);
    rules.leave(state, 0);
    assert.equal(state.winner, winner);
    assert.equal(state.task, null);
  }
});

test('peach room follows selected seats and moves return between menu, result and board', () => {
  const source = require('node:fs').readFileSync('public/js/room-client.js', 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
  const box = { classList: { toggle() {} }, style: {}, querySelector() { return this; } };
  const context = {
    game: 'peachslots', players: [{ isHost: true }, { ready: true }], state: { winner: null },
    isHost: true, spectating: false, el: { overlay: { style: {} }, gameActions: box },
    document: { getElementById: () => box }, _t: () => '%a/%b',
  };
  const room = require('node:vm').runInNewContext(
    section('function countsAsReady(', 'function updateWaitingRoom(') +
    section('function syncReadyProgress(', 'var startPending') +
    section('function isGameFinished(', 'function showGame(') +
    '({ syncReadyProgress, syncGameActions, peachReturnLocation })', context);
  for (const target of [4, 3, 2, undefined]) {
    room.syncReadyProgress(target);
    assert.equal(box.textContent, '2/' + (target || 2));
  }
  assert.equal(room.peachReturnLocation(), 'menu');
  context.state.winner = 1;
  context.el.overlay.style.display = 'flex';
  room.syncGameActions();
  assert.equal(room.peachReturnLocation(), 'result');
  assert.equal(box.style.display, 'none');
  context.el.overlay.style.display = 'none';
  room.syncGameActions();
  assert.equal(room.peachReturnLocation(), 'stage');
  assert.equal(box.style.display, '');
});


test('paused local reload keeps the exact task, score, deck history and turn until explicit resume; fresh is a separate reset', async () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k), removeItem: k => data.delete(k) };
  const first = await localPage(storage, () => 0.9, { withDeck: true });
  first.controls['#psCount'].value = '4';
  first.controls['#psCap'].value = 'heavy';
  first.controls['#psCap'].onchange();
  first.controls.button.onclick();
  first.spinButton.onclick();
  first.elements.psFreeze.onclick();
  const key = 'peachslots.local.v1';
  const saved = JSON.parse(data.get(key));
  assert.equal(saved.version, 1);
  assert.equal(saved.mode, 'swap');
  assert.deepEqual(saved.pause, { frozen: true, condition: 'explicit_resume' });
  assert.equal(saved.deckHistory.round, 1);
  assert.equal(saved.deckHistory.buckets.length, 3);
  const restored = await localPage(storage, () => 0.75, { withDeck: true });
  assert.equal(restored.elements.psPaused.open, true);
  assert.deepEqual(JSON.parse(data.get(key)), saved);
  restored.complete.onclick();
  assert.deepEqual(JSON.parse(data.get(key)), saved);
  // Closing the pause dialog in any other way must not unfreeze the game.
  restored.elements.psPaused.returnValue = '';
  restored.elements.psPaused.open = false;
  restored.elements.psPaused.onclose();
  assert.equal(restored.elements.psPaused.open, true);
  assert.deepEqual(JSON.parse(data.get(key)), saved);
  restored.elements.psPaused.returnValue = 'resume';
  restored.elements.psPaused.open = false;
  restored.elements.psPaused.onclose();
  restored.complete.onclick();
  const completed = JSON.parse(data.get(key));
  assert.equal(completed.pause, null);
  assert.equal(completed.state.currentPlayer, 1);
  assert.equal(completed.state.scores[0], 10);
  restored.spinButton.onclick();
  const next = JSON.parse(data.get(key));
  assert.equal(next.deckHistory.round, 2);
  assert.equal(next.state.currentPlayer, 1);
  assert.equal(next.state.scores[0], 10);
  const fresh = await localPage(storage, () => 0.9, { withDeck: true, fresh: true });
  assert.match(fresh.root.innerHTML, /开始轮玩/);
  assert.equal(JSON.parse(data.get(key)).state, null);
  assert.equal(JSON.parse(data.get(key)).pause, null);
});

test('same-game reconnect drops superseded party result but preserves a still-finished round', () => {
  const source = require('node:fs').readFileSync('public/js/room-client.js', 'utf8');
  const start = source.indexOf('function isGameFinished('), end = source.indexOf('function shouldHideFreeze(');
  const calls = [];
  const ctx = {
    partyResultOverlays: new Set(['peachslots', 'partyludo']),
    game: 'peachslots', state: { winner: 0 }, currentRenderer: {}, currentRendererKey: 'peachslots',
    el: { boardArea: { innerHTML: 'finished board' } },
    clearRestartRequest() { calls.push('request'); }, hideResultOverlay() { calls.push('overlay'); },
    resetResultWaitState() { calls.push('wait'); }, unregisterAllActions() { calls.push('actions'); },
  };
  const reset = require('node:vm').runInNewContext(source.slice(start, end) + 'resetRejoinedPartyResult', ctx);
  reset({ winner: 0 }); reset(null);
  assert.deepEqual(calls, []);
  assert.equal(ctx.el.boardArea.innerHTML, 'finished board');
  reset({ winner: null });
  assert.deepEqual(calls, ['request', 'overlay', 'wait', 'actions']);
  assert.equal(ctx.currentRenderer, null);
  assert.equal(ctx.currentRendererKey, null);
  assert.equal(ctx.el.boardArea.innerHTML, '');
  calls.length = 0; ctx.game = 'unpublished-nonparty';
  reset({ winner: null });
  assert.deepEqual(calls, []);
  assert.match(source, /else if \(msg.phase === 'playing'\) \{\s*resetRejoinedPartyResult\(msg.state\)/);
});
