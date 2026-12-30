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

test('validated same-screen snapshot retains the exact hidden target, bounds, turn and history', () => {
  const table = start(67, 3);
  move(table, 'guess', 30); move(table, 'guess', 70);
  const saved = JSON.parse(JSON.stringify(table));
  const secret = game.exportLocalSecret(table);
  assert.equal(secret, 67);
  const resumed = JSON.parse(JSON.stringify(saved));
  assert.ok(game.restoreLocal(resumed, secret, 'swap'));
  assert.deepEqual(game.playerView(resumed), game.playerView(table));
  assert.doesNotMatch(JSON.stringify(game.playerView(resumed)), /"bomb":/);
  assert.doesNotMatch(JSON.stringify(resumed), /"bomb":/);
  assert.equal(game.restoreLocal({ ...saved, low: 10 }, secret, 'swap'), false);
  assert.equal(game.restoreLocal(JSON.parse(JSON.stringify(saved)), 95, 'swap'), false);
  assert.equal(game.restoreLocal({ ...saved, currentPlayer: 0 }, secret, 'swap'), false);
  assert.equal(game.restoreLocal(JSON.parse(JSON.stringify(saved)), secret, 'couple'), false);
  assert.equal(game.restoreLocal({ ...saved, history: [{ ...saved.history[0], hit: true }] }, secret, 'swap'), false);
  const priorRevision = resumed.revision;
  assert.equal(move(resumed, 'guess', 67), undefined);
  assert.equal(resumed.phase, 'task');
  assert.ok(resumed.revision > priorRevision);
  assert.equal(game.exportLocalSecret(resumed), null);
  const task = JSON.parse(JSON.stringify(resumed));
  assert.ok(game.restoreLocal(task, null, 'swap'));
  assert.deepEqual(game.playerView(task), game.playerView(resumed));
  assert.equal(move(task, 'skip', undefined, task.task.partner), undefined);
  const finished = JSON.parse(JSON.stringify(task));
  assert.ok(game.restoreLocal(finished, null, 'swap'));
  assert.deepEqual(game.playerView(finished), game.playerView(task));
  assert.equal(game.restoreLocal({ ...finished, winner: 0 }, null, 'swap'), false);
});

test('online historical labels come from authoritative round identities and not the current seat roster', () => {
  const players = [
    { index: 0, name: '甲', resumeToken: 'private-a' },
    { index: 1, name: '乙', resumeToken: 'private-b' },
    { index: 2, name: '丙', resumeToken: 'private-c' },
  ];
  const room = { state: { _mode: 'swap' }, players: new Map(players.map((p, i) => [i, p])) };
  game.initRoomRound(room, 3, 'light');
  assert.deepEqual(game.playerView(room.state).seatNames, ['甲', '乙', '丙']);
  players[0].name = '原昵称甲';
  assert.equal(game.updateRoundName(room, players[0]), true);
  assert.equal(game.updateRoundName(room, { index: 0, name: '替代人', resumeToken: 'private-new' }), false);
  move(room.state, 'guess', 50);
  room.players.delete(0);
  game.onPlayerLeft(room.state);
  assert.deepEqual(game.playerView(room.state).seatNames, ['原昵称甲', '乙', '丙']);
  assert.equal(game.playerView(room.state).history[0].seat, 0);
  assert.doesNotMatch(JSON.stringify(game.playerView(room.state)), /private-/);
});

test('online renderer displays historical round names after roster removal, not a placeholder or new occupant', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const root = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const window = { roomCommon: { mode: 'swap', seats: [{ index: 1, nickname: '新玩家' }], frozen: false } };
  const ctx = { window, document: { getElementById: () => null }, PartyUI: { avatarLabel: (i, n, text) => text }, setTimeout, clearTimeout };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/couplebomb'), 'utf8'), ctx);
  const state = start(67, 3);
  state.seatNames = ['原昵称甲', '乙', '丙'];
  move(state, 'guess', 30);
  move(state, 'guess', 40);
  game.onPlayerLeft(state);
  window.gameRenderers.get('couplebomb').render(game.playerView(state), root, 2);
  assert.match(root.innerHTML, /原昵称甲.*猜 30/);
  assert.match(root.innerHTML, /乙.*猜 40/);
  assert.doesNotMatch(root.innerHTML, /玩家1|新玩家/);
});

test('online help works before the board exists and describes the same single-button guess as the board', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const window = { roomCommon: { mode: 'swap', seats: [] } };
  let help;
  const ctx = {
    window, document: { getElementById: () => null, createElement: () => ({}) },
    PartyUI: { avatarLabel: (_i, _n, label) => label, dialog: (_title, content) => { help = content.innerHTML; } },
    setTimeout, clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/couplebomb'), 'utf8'), ctx);
  const renderer = window.gameRenderers.get('couplebomb');
  renderer.showRules();
  assert.match(help, /确认猜数/);
  assert.doesNotMatch(help, /双指|同屏/);
  const board = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  for (const seat of [0, 1]) {
    renderer.render(game.playerView(start(67)), board, seat);
    assert.ok(board.innerHTML.includes(help), 'waiting and playing rules must not drift');
    assert.doesNotMatch(board.innerHTML, /双指|同屏/);
    assert.equal(/data-action="guess" disabled/.test(board.innerHTML), seat !== 0);
  }
});
