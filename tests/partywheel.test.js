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

test('transfer gives the next player completion rights and both players can skip', () => {
  for (const action of ['complete', 'skip']) {
    const state = start();
    spin(state, 'transfer');
    assert.equal(state.task.actor, 0);
    assert.ok(move(state, 'complete'));
    assert.ok(move(state, 'confirm_transfer', 1));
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
  const controls = { '#pwCount': { value: '3' }, '#pwRoles': {}, '#pwCap': { value: 'light' }, button: {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll: selector => selector === '[data-action]' ? [button, actorSkip, partnerSkip] : [],
  };
  const elements = { pwLocal: root, pwFreeze: {}, pwPaused: { showModal() {} } };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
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
  controls.button.onclick();
  assert.match(root.innerHTML, /轮到 夫妻A夫/);
  assert.equal(root.innerHTML.match(/class="pw-label/g).length, 12);
  elements.pwFreeze.onclick();
  button.onclick();
  assert.match(root.innerHTML, /转动转盘/);
  elements.pwPaused.onclose();
  button.onclick();
  assert.match(root.innerHTML, /双方已完成/);
  assert.match(root.innerHTML, /pw-spin/);
  assert.match(root.innerHTML, /夫妻A妻 跳过/);
  partnerSkip.onclick();
  assert.match(root.innerHTML, /跳过次数 · 夫妻A夫 0 \/ 夫妻A妻 1/);
  button.dataset.action = 'spin';
  button.onclick();
  assert.match(root.innerHTML, /跳过（免记）/);
  actorSkip.onclick();
  assert.match(root.innerHTML, /跳过次数 · 夫妻A夫 0 \/ 夫妻A妻 1/);
});
