const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/couplequiz');
const deck = require('../public/js/couplequiz-deck');
const common = require('../games/lib/common');

function start(count = 2, cap = 'light', total) {
  const state = game.createState();
  game.initGame(state, count, cap, total);
  return state;
}

function play(state, seat, action, payload) {
  const move = { revision: state.revision, action };
  if (action === 'batch') move.choices = payload;
  else if (payload !== undefined) move.choice = payload;
  assert.equal(game.handleMove(move, state, seat, seat === 0), null);
}

test('90 unique prompts, two or four options, no repeats within the effective cap across 5-question batches', () => {
  const levels = ['light', 'medium', 'heavy'];
  assert.equal(game.BATCH_SIZE, 5);
  assert.equal(new Set(deck.map(q => q.prompt)).size, deck.length);
  for (const q of deck) {
    assert.ok([2, 4].includes(q.options.length));
    assert.equal(new Set(q.options).size, q.options.length);
  }
  for (const cap of levels) {
    assert.ok(deck.filter(q => q.level === cap).length >= 30);
    const state = start(2, cap, 15);
    assert.equal(state.batchSize, 5);
    assert.equal(state.batchTotal, 3);
    const seen = new Set();
    for (let b = 0; b < 3; b++) {
      assert.equal(state.batchIndex, b + 1);
      assert.equal(state.batch.length, 5);
      for (const q of state.batch) {
        assert.ok(levels.slice(0, levels.indexOf(cap) + 1).includes(q.level));
        assert.ok(!seen.has(q.prompt));
        seen.add(q.prompt);
      }
      play(state, 0, 'batch', [1, 1, 1, 1, 1]);
      play(state, 1, 'batch', [1, 1, 1, 1, 1]);
      assert.equal(state.phase, 'reveal');
      assert.equal(state.lastRevealCount, 5);
      play(state, 0, 'next');
    }
    assert.equal(seen.size, 15);
    assert.equal(state.phase, 'over');
    assert.equal(state.pairs[0].rating, '每一次都想到一起');
    assert.equal(state.pairs[0].points, 29);
  }
});

test('broadcast, reconnect, spectator and raw room snapshots expose only submission status', () => {
  const state = start(3);
  assert.equal(state.total, 10);
  assert.equal(state.batch.length, 5);
  const expected = structuredClone(game.playerView(state, 1));
  expected.submitted[0] = true;
  play(state, 0, 'batch', [1, 0, 1, 0, 1]);
  for (const seat of [0, 1, 2, -1]) {
    const broadcast = JSON.parse(JSON.stringify(game.playerView(state, seat)));
    const reconnect = game.playerView(state, seat);
    assert.deepEqual(broadcast, expected);
    assert.deepEqual(reconnect, expected);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(state)), expected);
  play(state, 1, 'batch', [0, 0, 1, 1, 0]);
  assert.equal(state.phase, 'answer');
  assert.deepEqual(game.getPendingActors(state), [2]);
  play(state, 2, 'batch', [1, 1, 1, 0, 0]);
  assert.equal(state.phase, 'reveal');
  assert.equal(state.lastRevealCount, 5);
  assert.equal(state.history.length, 5);
  assert.deepEqual(game.playerView(state, 1).history[0].answers, [1, 0, 1]);
  assert.deepEqual(state.history[0].gains, [0, 1]);
  assert.deepEqual(state.history[2].gains, [2, 1]);
});

test('reject invalid seats, stale revisions, invalid batch options, double clicks and unauthorized transitions', () => {
  const state = start();
  const validChoices = [0, 0, 0, 0, 0];
  const base = { action: 'batch', choices: validChoices, revision: state.revision };
  const reject = (seat, fields) => {
    assert.equal(game.handleMove({ ...base, ...fields }, state, seat, seat === 0), 'g_invalid_action');
  };
  for (const seat of [-1, 2, '0', 0.5]) reject(seat);
  reject(0, { choices: [0, 0, 0, 0] });
  reject(0, { choices: [0, 0, 0, 0, 0, 0] });
  reject(0, { choices: '00000' });
  for (const bad of [-1, '1', 0.5, undefined, state.batch[0].options.length]) {
    reject(0, { choices: [bad, 0, 0, 0, 0] });
  }
  reject(0, { action: 'answer', choice: 0 });
  reject(0, { revision: state.revision - 1 });
  reject(0, { action: 'next' });
  reject(1, { action: 'force', host: true });
  play(state, 0, 'batch', [0, 1, null, 0, 1]);
  reject(0, { choices: [1, 1, 1, 1, 1] });
  play(state, 0, 'force');
  assert.equal(state.history.length, 5);
  assert.deepEqual(state.history[0].answers, [0, null]);
  assert.deepEqual(state.history[2].answers, [null, null]);
  reject(1, { revision: state.revision });
  reject(1, { action: 'next', revision: state.revision });
  play(state, 0, 'next');
  reject(0);
  assert.equal(state.history.length, 5);
  assert.equal(state.phase, 'answer');
  assert.equal(state.batchIndex, 2);
});

test('independent streaks, skipped and missing answers, final rating and batch review', () => {
  const state = start(4, 'medium', 5);
  const perQuestion = [[0, 0, 1, 0], [1, 1, 0, 0], [null, null, 1, 1], [1, 1, null, null], [0, 0, 0, 1]];
  for (let seat = 0; seat < 4; seat++) {
    const choices = perQuestion.map(row => row[seat]);
    play(state, seat, 'batch', choices);
  }
  assert.equal(state.phase, 'reveal');
  assert.equal(state.lastRevealCount, 5);
  play(state, 0, 'next');
  assert.equal(state.phase, 'over');
  assert.deepEqual(state.history.map(h => h.gains), [[1, 0], [2, 1], [0, 2], [1, 0], [2, 0]]);
  assert.deepEqual(state.pairs.map(p => p.matches), [4, 2]);
  assert.deepEqual(state.pairs.map(p => p.rating), ['一个眼神就懂', '还有好多故事可以交换']);
  assert.equal(game.rate(5, 10), '常常不谋而合');
  assert.equal(game.handleMove({ action: 'next', revision: state.revision }, state, 0, true), 'g_invalid_action');
});

test('lowering the cap discards private batch submissions when any question exceeds the cap', () => {
  const state = start(2, 'heavy');
  state.batch[2] = deck.find(q => q.level === 'heavy');
  play(state, 0, 'batch', [0, 0, 0, 0, 0]);
  const revision = state.revision;
  assert.ok(game.limit(state, 'light'));
  assert.ok(state.batch.every(q => q.level === 'light'));
  assert.equal(state.question.level, 'light');
  assert.ok(state.revision > revision);
  assert.deepEqual(state.submitted, [false, false]);
  play(state, 0, 'force');
  assert.equal(state.history.length, 5);
  assert.ok(state.history.every(h => h.answers[0] === null && h.answers[1] === null));
});

test('only the host can configure quiz length before start', () => {
  const host = {}, guest = {};
  const room = { game: 'couplequiz', hostWS: host, common: common.create(),
    players: new Map([[host, { index: 0 }], [guest, { index: 1 }]]) };
  const set = (ws, total) => common.update(room, ws, 'common:quiz_total', { total });
  assert.equal(set(guest, 15), 'ERR_HOST_ONLY');
  assert.equal(set(host, 12), 'ERR_COUNT');
  assert.equal(set(host, 5), undefined);
  common.start(room, 2);
  assert.equal(set(host, 10), 'ERR_PRESET_LOCKED');
  assert.equal(common.publicSnapshot(room, room.players.get(guest)).quizTotal, 5);
});
