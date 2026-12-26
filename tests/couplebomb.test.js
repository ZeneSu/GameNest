const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/couplebomb');

function start(bomb, count = 2) {
  const state = game.createState();
  game.initGame(state, count, 'light', max => {
    assert.equal(max, 100);
    return bomb - 1;
  });
  return state;
}

function move(state, action, guess, seat = state.currentPlayer) {
  return game.handleMove({ revision: state.revision, action, guess }, state, seat);
}

test('all 100 possible draws are inclusive and first hit pairs with last seat', () => {
  for (let bomb = 1; bomb <= 100; bomb++) {
    const state = start(bomb, 4);
    assert.deepEqual([state.low, state.high], [1, 100]);
    assert.equal(move(state, 'guess', bomb), undefined);
    assert.equal(game.playerView(state, 1).bomb, bomb);
    assert.equal(state.loser, 0);
    assert.equal(state.task.partner, 3);
  }
});

test('both bounds shrink, seats wrap, and a singleton still requires a guess', () => {
  const state = start(32, 3);
  for (const [guess, low, high, next] of [[30, 31, 100, 1], [33, 31, 32, 2], [31, 32, 32, 0]]) {
    assert.equal(move(state, 'guess', guess), undefined);
    assert.deepEqual([state.low, state.high, state.currentPlayer], [low, high, next]);
    assert.equal(state.phase, 'guess');
  }
  assert.equal(move(state, 'guess', 32), undefined);
  assert.equal(state.phase, 'task');
  assert.equal(state.task.partner, 2);
  assert.equal(move(state, 'guess', 32), 'g_invalid_action');
  assert.equal(move(state, 'complete', undefined, 2), 'g_invalid_action');
  assert.equal(move(state, 'replace'), undefined);
  assert.equal(state.task.level, 'light');
  assert.equal(move(state, 'complete'), undefined);
  assert.equal(state.phase, 'over');
  assert.equal(state.log[0].skipped, false);
  assert.equal(move(state, 'complete'), 'g_invalid_action');
});

test('partner may skip and old revisions cannot affect a new round', () => {
  const state = start(70);
  const first = { action: 'guess', guess: 30, revision: state.revision };
  assert.equal(game.handleMove(first, state, 0), undefined);
  assert.equal(move(state, 'guess', 70), undefined);
  assert.equal(state.loser, 1);
  assert.equal(move(state, 'skip', undefined, 0), undefined);
  assert.equal(state.log[0].skipped, true);
  assert.equal(state.phase, 'over');
  const next = start(30);
  assert.equal(game.handleMove(first, next, 0), 'g_invalid_action');
  assert.equal(next.history.length, 0);
});

test('invalid, out-of-turn and repeated submissions cannot mutate state', () => {
  const state = start(81);
  const first = { revision: state.revision, action: 'guess', guess: 50 };
  assert.equal(game.handleMove(first, state, 0), undefined);
  const before = JSON.stringify(state);
  for (const guess of [0, 50, 101, 51.5, NaN, '81', null, true]) {
    assert.equal(move(state, 'guess', guess), 'g_invalid_action');
  }
  assert.equal(move(state, 'guess', 81, 0), 'g_invalid_action');
  assert.equal(game.handleMove(first, state, 0), 'g_invalid_action');
  assert.equal(game.handleMove({ ...first, guess: 81 }, state, 1), 'g_invalid_action');
  assert.equal(JSON.stringify(state), before);
});

test('raw state, broadcast and reconnect views omit the bomb until a hit', () => {
  const state = start(67, 3);
  const other = start(62, 3);
  function checkHidden() {
    assert.equal(Object.hasOwn(state, 'bomb'), false);
    for (const seat of [-1, 0, 1, 2]) {
      for (const type of ['game_started', 'game_state', 'room_joined']) {
        const snapshot = game.playerView(state, seat);
        const payload = JSON.stringify({ type, state: snapshot });
        assert.doesNotMatch(payload, /"bomb":/i);
        // Different secrets with identical public guesses must be indistinguishable.
        assert.deepEqual(snapshot, { ...game.playerView(other, seat), revision: snapshot.revision });
      }
    }
  }
  checkHidden();
  for (const round of [state, other]) {
    move(round, 'guess', 30);
    move(round, 'guess', 70);
  }
  checkHidden();
  assert.equal(move(state, 'guess', 67), undefined);
  assert.equal(game.playerView(state, 0).bomb, 67);
  const abandoned = start(67);
  game.onPlayerLeft(abandoned);
  assert.equal(Object.hasOwn(game.playerView(abandoned, 0), 'bomb'), false);
});
