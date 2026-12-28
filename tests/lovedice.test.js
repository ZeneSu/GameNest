const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../public/js/lovedice');
const game = require('../games/lovedice');

test('ones are wild, counted once for an ace bid, and ties favor the bidder', () => {
  const hands = [[1, 1, 2, 3, 4], [1, 5, 6, 6, 6]];
  const tie = rules.resolve(hands, { seat: 0, qty: 6, face: 6 }, 1);
  assert.deepEqual(tie.counts, [2, 4]);
  assert.equal(tie.loser, 1);
  const bluff = rules.resolve(hands, { seat: 0, qty: 4, face: 1 }, 1);
  assert.deepEqual(bluff.counts, [2, 1]);
  assert.equal(bluff.loser, 0);
});

test('bids increase by quantity then 2 through 6 then 1', () => {
  const bid = { qty: 3, face: 5 };
  for (const [qty, face] of [[3, 6], [3, 1], [4, 2]]) assert.ok(rules.legal(bid, qty, face, 10));
  for (const [qty, face] of [[2, 6], [3, 5], [3, 4], [11, 1], [3.5, 2], [4, 7], [4, '6']]) {
    assert.equal(rules.legal(bid, qty, face, 10), false);
  }
  assert.equal(rules.legal({ qty: 3, face: 1 }, 3, 6, 10), false);
});

test('roles, private projections, revision checks, task redraw and loser starts', () => {
  assert.throws(() => rules.roles(5));
  for (const roles of [['恋人 A', '恋人 B'], ['女主', '男主', '第三者'], ['女主', '男主', '第三者', '旁白']]) {
    const state = game.createState();
    game.initGame(state, roles.length);
    assert.deepEqual(state.roles, roles);
    const hands = roles.map((_, seat) => game.playerView(state, seat).mine);
    assert.ok(hands.every(hand => hand.length === 5));
    assert.equal(game.playerView(state, -1).mine, null);
    const bid = { action: 'bid', qty: 1, face: 3, revision: 0 };
    assert.equal(game.handleMove(bid, state, 1), 'g_not_your_turn');
    assert.equal(game.handleMove({ action: 'open', revision: 0 }, state, 0), 'g_invalid_action');
    assert.equal(game.handleMove(bid, state, 0), undefined);
    assert.equal(game.handleMove(bid, state, 1), 'g_invalid_action');
    assert.equal(game.handleMove({ action: 'open', revision: 1 }, state, 1), undefined);
    assert.deepEqual(state.result.hands, hands);
    const loser = state.result.loser;
    const first = state.task;
    assert.equal(first.level, 'light');
    const retry = { action: 'redraw', revision: 2 };
    assert.equal(game.handleMove(retry, state, loser), undefined);
    assert.notEqual(state.task.text, first.text);
    assert.equal(game.handleMove(retry, state, loser), 'g_invalid_action');
    assert.equal(game.handleMove({ action: 'skip', revision: 3 }, state, loser), undefined);
    assert.equal(state.round, 2);
    assert.equal(state.losses[loser], 1);
    assert.equal(state.currentPlayer, loser);
    assert.equal(state.result, null);
    assert.notEqual(game.playerView(state, 0).mine, hands[0]);
    game.onPlayerLeft(state, 1);
    assert.equal(game.playerView(state, 0).mine, null);
    assert.equal(state.winner, -1);
  }
});

test('host can set an exact capacity or use the number present', () => {
  const common = require('../games/lib/common');
  const host = {}, guest = {};
  const room = {
    game: 'lovedice', common: common.create(), hostWS: host,
    players: new Map([[host, { index: 0 }], [guest, { index: 1 }]])
  };
  assert.equal(common.update(room, guest, 'common:set_count', { count: '3' }), 'ERR_HOST_ONLY');
  assert.equal(common.update(room, host, 'common:set_count', { count: 'many' }), 'ERR_COUNT');
  assert.equal(common.update(room, host, 'common:set_count', { count: '3' }), undefined);
  assert.equal(room.maxPlayers, 3);
  assert.equal(common.publicSnapshot(room, guest).seats[1].label, '男主');
  common.update(room, host, 'common:set_count', { count: 'auto' });
  assert.equal(room.maxPlayers, 4);
  assert.equal(common.publicSnapshot(room, guest).seats[1].label, '恋人 B');
});

test('local handoff, hold to peek, blur and global pause never leave dice visible', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const listeners = {};
  const cup = { isConnected: true };
  const tray = { replaceChildren() { this.innerHTML = ''; } };
  const bid = { dataset: { action: 'bid' }, isConnected: true };
  const controls = {
    '#ldCount': { value: '2' }, '#ldNames': {}, '#ldCap': { value: 'light' },
    button: {}, '#ldStop': {}, '.ld-hold': cup, '.ld-secret': tray,
    '#ldQty': { value: '1' }, '#ldFace': { value: '2' }
  };
  const root = {
    querySelector: key => controls[key],
    querySelectorAll: key => key === 'input' ? [{ value: 'Alice' }, { value: 'Bob' }] : [bid]
  };
  const pause = {};
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    window: { addEventListener(type, fn) { listeners[type] = fn; } },
    document: { getElementById: id => id === 'ldLocal' ? root : pause, addEventListener() {} }
  };
  for (const file of ['lovedice', 'renderers/lovedice']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
  }
  controls.button.onclick();
  assert.match(root.innerHTML, /请把设备交给 Alice/);
  assert.doesNotMatch(root.innerHTML, /ld-die|ld-hold/);
  controls.button.onclick();
  for (const hide of [cup.onpointerup, cup.onpointerleave, cup.onpointercancel, listeners.blur]) {
    cup.onpointerdown({ button: 0, isPrimary: true });
    assert.equal(tray.innerHTML.match(/ld-die/g).length, 5);
    hide();
    assert.equal(tray.innerHTML, '');
  }
  pause.onclick();
  bid.onclick();
  assert.match(root.innerHTML, /全桌已暂停/);
  controls.button.onclick();
  assert.match(root.innerHTML, /请把设备交给 Alice/);
  controls.button.onclick();
  bid.onclick();
  assert.match(root.innerHTML, /请把设备交给 Bob/);
  assert.doesNotMatch(root.innerHTML, /ld-die|ld-hold/);
});
