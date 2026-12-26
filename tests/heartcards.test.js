const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/heartcards');
const [rose, mint, blue] = game.colors;
const card = (face, color = rose) => ({ face, color });
const view = (s, seat = 0) => game.playerView(s, seat);

// Supply a tiny ordered stock for recycling tests. Seats are dealt from the end.
function deal(first, count = 3, stock = []) {
  const state = game.createState();
  const pile = [...stock, card(0)];
  for (let i = count - 1; i > 0; i--) pile.push(...Array(7).fill(card(i, blue)));
  pile.push(...first);
  game.initGame(state, count, 'light', pile);
  return state;
}

function move(s, seat, action, fields = {}, host = false) {
  const request = { action, revision: s.revision, ...fields };
  assert.equal(game.handleMove(request, s, seat, host), undefined);
  assert.notEqual(s.revision, request.revision);
  assert.equal(game.handleMove(request, s, seat, host), 'g_invalid_action');
}

function reject(s, seat, action, fields = {}) {
  const before = JSON.stringify(view(s));
  assert.equal(game.handleMove({ action, revision: s.revision, ...fields }, s, seat), 'g_invalid_action');
  assert.equal(JSON.stringify(view(s)), before);
}

test('108 cards, 7 per seat and a numeric opener', () => {
  const cards = game.deck();
  assert.equal(cards.length, 108);
  for (const color of game.colors) {
    const suit = cards.filter(c => c.color === color);
    assert.equal(suit.filter(c => c.face === 0).length, 1);
    for (const face of [1, 2, 3, 4, 5, 6, 7, 8, 9, 'pair', 'reverse', 'skip']) {
      assert.equal(suit.filter(c => c.face === face).length, 2);
    }
  }
  for (const face of ['wild', 'four']) assert.equal(cards.filter(c => !c.color && c.face === face).length, 4);
  const s = game.createState();
  for (const n of [2, 3, 4]) {
    game.initGame(s, n);
    assert.equal(typeof s.top.face, 'number');
    assert.deepEqual(view(s).counts, Array(n).fill(7));
  }
});

test('seat snapshots and resume serialization keep other faces, pile and discard history private', () => {
  const s = deal(Array(7).fill(card(9)), 3, [card(8, mint)]);
  const resume = JSON.parse(JSON.stringify(view(s, 1)));
  assert.deepEqual(resume.mine, Array(7).fill(card(1, blue)));
  assert.deepEqual(resume.counts, [7, 7, 7]);
  assert.doesNotMatch(JSON.stringify(resume), /"face":(2|8|9)|"pile"|"hands"|"discards"/);
  assert.deepEqual(view(s, -1).mine, []);
  assert.doesNotMatch(JSON.stringify(s), /"face":[1-9]/);
  move(s, 0, 'play', { index: 0 });
  assert.doesNotMatch(JSON.stringify(view(s, 2)), /"face":(0|1|8)/);
});

test('match by color, number, symbol or wild and reject invalid intents atomically', () => {
  const s = deal([card(7, mint), card(0, mint), card('wild', null), ...Array(4).fill(card(3))]);
  assert.deepEqual(view(s).legal, [false, true, true, true, true, true, true]);
  assert.ok(game.playable(card('skip', mint), { color: rose, top: card('skip') }));
  for (const i of [-1, 1, 3, '0']) reject(s, i, 'play', { index: 1 });
  for (const index of [-1, 0, 2, 7, '1']) reject(s, 0, 'play', { index });
  reject(s, 0, 'play', { index: 2, color: 'unknown' });
  reject(s, 0, 'draw');
  reject(s, 1, 'force', { host: true });
  move(s, 0, 'play', { index: 2, color: blue });
  assert.equal(s.color, blue);
});

test('skip, reverse and non-stacking draw two skip exactly one target where applicable', () => {
  for (const [face, n, next] of [['skip', 3, 2], ['reverse', 4, 3], ['reverse', 2, 0], ['pair', 4, 2]]) {
    const s = deal([card(face), ...Array(6).fill(card(2))], n, [card(4), card(5)]);
    move(s, 0, 'play', { index: 0 });
    assert.equal(s.currentPlayer, next);
    assert.equal(s.direction, face === 'reverse' ? -1 : 1);
    assert.equal(view(s).counts[1], face === 'pair' ? 9 : 7);
    assert.equal(s.phase, 'play');
  }
});

test('draw one, immediately play or keep, recycle everything except the top', () => {
  for (const action of ['play', 'keep']) {
    const s = deal(Array(7).fill(card(3, mint)), 3, [card(5)]);
    move(s, 0, 'draw');
    assert.equal(s.phase, 'drawn');
    reject(s, 0, 'draw');
    reject(s, 0, 'play', { index: 1 });
    move(s, 0, action, { index: 7 });
    assert.equal(view(s).counts[0], action === 'play' ? 7 : 8);
    if (action === 'play') {
      move(s, 1, 'draw');
      assert.deepEqual(view(s, 1).mine.at(-1), card(0));
      assert.deepEqual(s.top, card(5));
      assert.equal(s.currentPlayer, 2);
    }
  }
});

test('only the next actor can catch, once, before acting; calls close the window', () => {
  for (const mode of ['call', 'late', 'catch', 'draw']) {
    const s = deal(Array(7).fill(card(6)), 3, [card(3, mint), card(4, mint)]);
    for (let i = 0; i < 6; i++) {
      const fields = { index: 0 };
      if (i === 5 && mode === 'call') fields.call = true;
      move(s, 0, 'play', fields);
      if (i < 5) {
        move(s, 0, 'force', {}, true);
        move(s, 0, 'force', {}, true);
      }
    }
    reject(s, 2, 'catch');
    if (mode === 'late') move(s, 0, 'call');
    if (mode === 'catch') move(s, 1, 'catch');
    if (mode === 'draw') move(s, 1, 'draw');
    reject(s, 1, 'catch');
    assert.equal(view(s).counts[0], mode === 'catch' ? 3 : 1);
  }
});

test('draw four suspends advancement once, including the winning play and settlement', () => {
  for (const action of ['skip', 'complete', 'force']) {
    const s = deal([...Array(6).fill(card('skip')), card('four', null)], 2, Array(4).fill(card(5)));
    for (let i = 0; i < 6; i++) move(s, 0, 'play', { index: 0 });
    move(s, 0, 'play', { index: 0, color: mint });
    assert.equal(s.winner, null);
    assert.equal(s.task.seat, 1);
    assert.deepEqual(view(s).counts, [0, 11]);
    reject(s, 0, 'complete');
    reject(s, 1, 'draw');
    move(s, action === 'complete' ? 1 : 0, action, {}, action === 'force');
    assert.equal(s.log.length, 1);
    assert.equal(s.log[0].skipped, action !== 'complete');
    assert.deepEqual(s.order, [0, 1]);
    assert.equal(s.reward.seat, 0);
    assert.equal(s.penalty.seat, 1);
    move(s, 1, 'skip');
    assert.ok(s.penalty.skipped);
  }
});

test('four-player task resumes at the seat after the target and ranks ties in seat order', () => {
  const s = deal([card('four', null), ...Array(6).fill(card(7))], 4, Array(4).fill(card(5)));
  move(s, 0, 'play', { index: 0, color: rose });
  move(s, 1, 'complete');
  assert.equal(s.currentPlayer, 2);
  for (let i = 0; i < 6; i++) {
    while (s.currentPlayer !== 0) move(s, 0, 'force', {}, true);
    move(s, 0, 'play', { index: 0 });
  }
  assert.deepEqual(s.order, [0, 2, 3, 1]);
});
