const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/snakes');
const rules = require('../public/js/snakes');
const deck = require('../public/snakes.json');
const setup = { action: 'setup', diy: ['DIY {actor}'], finish: ['奖惩'], level: 'light' };

function start(config = setup) {
  const state = game.createState();
  assert.equal(game.handleMove(config, state, 0), null);
  return state;
}

function land(t, pos, cap = 'heavy', config = setup) {
  const state = start(config);
  state.positions[1] = pos - 1;
  const random = t.mock.method(Math, 'random', () => 0);
  assert.equal(game.handleMove({ action: 'roll', die: 6 }, state, 1, cap), null);
  random.mock.restore();
  assert.equal(state.die, 1);
  return state;
}

test('55 spaces and 42 role-filtered tasks cover all levels', () => {
  const counts = {};
  for (const type of rules.cells.slice(1)) counts[type] = (counts[type] || 0) + 1;
  assert.deepEqual(counts, { normal_task: 26, move_back: 5, rest: 5, roll_again: 5,
    designated_player: 5, all_players: 4, diy_card: 4, finish: 1 });
  assert.deepEqual([1,18,19,37,38,55].map(rules.tier), [0,0,1,1,2,2]);
  assert.equal(new Set(deck.map(c => c.id)).size, 42);
  assert.equal(new Set(deck.map(c => c.text)).size, 42);
  for (const level of rules.levels) {
    const cards = deck.filter(c => c.tier === level);
    assert.equal(cards.length, 14);
    assert.ok(cards.some(c => !c.roles.length));
    for (const role of ['husband', 'wife', 'single']) assert.ok(cards.some(c => c.roles.includes(role)));
  }
});

test('setup requires both pools and turns rotate wife, single, husband', t => {
  const state = game.createState();
  assert.ok(game.handleMove({ ...setup, diy: [] }, state, 0));
  assert.ok(game.handleMove({ ...setup, finish: [] }, state, 0));
  assert.ok(game.handleMove(setup, state, 1));
  assert.equal(game.handleMove(setup, state, 0), null);
  assert.equal(game.playerView(state).pools, undefined);
  t.mock.method(Math, 'random', () => 0.99);
  for (const seat of [1, 2, 0]) {
    assert.equal(state.currentPlayer, seat);
    assert.ok(game.handleMove({ action: 'roll' }, state, (seat + 1) % 3, 'heavy'));
    assert.equal(game.handleMove({ action: 'roll' }, state, seat, 'heavy'), null);
    assert.equal(state.positions[seat], 6);
  }
  assert.equal(state.currentPlayer, 1);
});

test('retreat does not chain, extra roll retains seat and group needs each response', t => {
  for (const pos of [10,23,32,44,52]) assert.equal(land(t, pos).positions[1], pos - 3);
  for (const pos of [3,14,27,35,49]) assert.equal(land(t, pos).currentPlayer, 1);
  const group = land(t, 8);
  assert.equal(game.handleMove({ action: 'skip' }, group, 0), null);
  assert.ok(game.handleMove({ action: 'done' }, group, 0));
  assert.deepEqual(group.pending, [1,2]);
  for (const seat of [2,1]) assert.equal(game.handleMove({ action: 'done' }, group, seat), null);
  assert.equal(group.currentPlayer, 2);
});

test('designation delegates once, caps apply to drawn and custom cards', t => {
  const state = land(t, 40);
  assert.ok(game.handleMove({ action: 'choose', target: 1 }, state, 1, 'light'));
  assert.equal(game.handleMove({ action: 'choose', target: 0 }, state, 1, 'light'), null);
  assert.ok(deck.some(c => c.tier === 'light' && c.text === state.card.text));
  assert.ok(game.handleMove({ action: 'done' }, state, 1));
  assert.equal(game.handleMove({ action: 'skip' }, state, 0), null);
  assert.equal(state.currentPlayer, 2);
  assert.equal(rules.format(land(t, 12), ['甲','乙','丙']), 'DIY 乙');
  assert.notEqual(land(t, 53, 'medium', { ...setup, level: 'heavy' }).card.text, setup.diy[0]);
});

test('overshoot stops at 55 and resolves finish pool even when skipped', t => {
  const state = start();
  state.positions[1] = 54;
  t.mock.method(Math, 'random', () => 0.99);
  game.handleMove({ action: 'roll' }, state, 1, 'light');
  assert.equal(state.positions[1], 55);
  assert.equal(state.card.text, '奖惩');
  assert.equal(game.handleMove({ action: 'skip' }, state, 1), null);
  assert.equal(state.winner, 1);
  assert.deepEqual(state.pending, []);
});
