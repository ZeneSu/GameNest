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

test('opening bid minimum scales with player count (2p>=2, 3p>=4, 4p>=5)', () => {
  for (const [count, min] of [[2, 2], [3, 4], [4, 5]]) {
    assert.equal(rules.minBid(count), min);
    const max = count * 5;
    assert.equal(rules.legal(null, min - 1, 1, max), false);
    assert.equal(rules.legal(null, min, 2, max), true);
    const state = game.createState();
    game.initGame(state, count);
    assert.equal(game.handleMove({ action: 'bid', qty: min - 1, face: 6, revision: 0 }, state, 0), 'g_invalid_action');
    assert.equal(game.handleMove({ action: 'bid', qty: min, face: 2, revision: 0 }, state, 0), undefined);
  }
});

test('roles, private projections, revision checks, task redraw, leave continuation and loser starts', () => {
  assert.throws(() => rules.roles(5));
  for (const roles of [['恋人 A', '恋人 B'], ['女主', '男主', '第三者'], ['女主', '男主', '第三者', '旁白']]) {
    const state = game.createState();
    game.initGame(state, roles.length);
    assert.deepEqual(state.roles, roles);
    const hands = roles.map((_, seat) => game.playerView(state, seat).mine);
    assert.ok(hands.every(hand => hand.length === 5));
    assert.equal(game.playerView(state, -1).mine, null);
    const min = rules.minBid(roles.length);
    const bid = { action: 'bid', qty: min, face: 3, revision: 0 };
    assert.equal(game.handleMove(bid, state, 1), 'g_not_your_turn');
    assert.equal(game.handleMove({ action: 'open', revision: 0 }, state, 0), 'g_invalid_action');
    assert.equal(game.handleMove({ action: 'bid', qty: min - 1, face: 3, revision: 0 }, state, 0), 'g_invalid_action');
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

    // Host/seat departure continues when >= 2 active players remain, ends when < 2.
    game.onPlayerLeft(state, 0);
    if (roles.length === 2) {
      assert.equal(game.playerView(state, 1).mine, null);
      assert.equal(state.winner, -1);
    } else {
      assert.equal(state.winner, null);
      assert.equal(state.left[0], true);
      assert.equal(game.playerView(state, 0).mine, null);
      assert.equal(game.playerView(state, 1).mine.length, 5);
      const remaining = roles.length - 1;
      const actor = state.currentPlayer;
      assert.notEqual(actor, 0);
      assert.equal(game.handleMove({ action: 'bid', qty: rules.minBid(remaining) - 1, face: 2, revision: state.revision }, state, actor), 'g_invalid_action');
      assert.equal(game.handleMove({ action: 'bid', qty: rules.minBid(remaining), face: 2, revision: state.revision }, state, actor), undefined);
      assert.notEqual(state.currentPlayer, 0);
      for (let s = 1; s < roles.length - 1; s++) game.onPlayerLeft(state, s);
      assert.equal(state.winner, -1);
    }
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
    '#ldQty': { value: '2' }, '#ldFace': { value: '2' }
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
  assert.match(root.innerHTML, /请把设备交给 1号·Alice/);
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
  // Unpausing from the bidding page returns directly to the bidding page, not handoff, with dice concealed.
  controls.button.onclick();
  assert.match(root.innerHTML, /轮到 1号·Alice/);
  assert.match(root.innerHTML, /ld-hold/);
  assert.doesNotMatch(root.innerHTML, /请把设备交给 1号·Alice/);
  assert.equal(tray.innerHTML, '');
  bid.onclick();
  assert.match(root.innerHTML, /请把设备交给 2号·Bob/);
  assert.doesNotMatch(root.innerHTML, /ld-die|ld-hold/);
  // Pausing while on handoff returns to handoff after unpausing.
  controls['#ldStop'].onclick();
  assert.match(root.innerHTML, /全桌已暂停/);
  controls.button.onclick();
  assert.match(root.innerHTML, /请把设备交给 2号·Bob/);
});

test('local refresh restores lovedice round and hands behind handoff, restart keeps settings', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };

  function localPage(customInputs = [{ value: '阿明' }, { value: '阿美' }, { value: '阿华' }]) {
    const cup = { isConnected: true };
    const tray = { replaceChildren() { this.innerHTML = ''; } };
    const bid = { dataset: { action: 'bid' }, isConnected: true };
    const again = {};
    const controls = {
      '#ldCount': { value: '2' }, '#ldNames': {}, '#ldCap': { value: 'light' },
      button: {}, '#ldStop': {}, '.ld-hold': cup, '.ld-secret': tray,
      '#ldQty': { value: '4' }, '#ldFace': { value: '5' }, '[data-again]': again,
    };
    const root = {
      querySelector: key => controls[key],
      querySelectorAll: key => key === 'input' ? customInputs : [bid],
    };
    const pause = {};
    const context = {
      localStorage: storage,
      PartyUI: { avatarLabel: (seat, name, label) => label },
      window: { addEventListener() {} },
      document: { getElementById: id => id === 'ldLocal' ? root : pause, addEventListener() {} },
    };
    for (const file of ['lovedice', 'renderers/lovedice']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
    }
    return { controls, root, pause, cup, tray, bid, again };
  }

  const first = localPage();
  first.controls['#ldCount'].value = '3';
  first.controls['#ldCap'].value = 'heavy';
  first.controls['#ldCount'].onchange();
  first.controls.button.onclick();
  // Enter turn 0, bid 4x5, advance to seat 1.
  first.controls.button.onclick();
  assert.match(first.root.innerHTML, /至少叫 4 个/);
  first.bid.onclick();
  assert.match(first.root.innerHTML, /请把设备交给 2号·阿美/);

  const resumed = localPage();
  assert.match(resumed.root.innerHTML, /请把设备交给 2号·阿美/);
  assert.doesNotMatch(resumed.root.innerHTML, /ld-die|ld-hold/);
  assert.equal(resumed.pause.hidden, false);
  resumed.controls.button.onclick();
  assert.match(resumed.root.innerHTML, /上一叫 · 1号·阿明 叫 4 个 5 点/);
  resumed.cup.onpointerdown({ button: 0, isPrimary: true });
  assert.equal(resumed.tray.innerHTML.match(/ld-die/g).length, 5);

  resumed.again.onclick();
  const setup = localPage();
  assert.equal(setup.controls['#ldCount'].value, '3');
  assert.equal(setup.controls['#ldCap'].value, 'heavy');
  assert.match(setup.controls['#ldNames'].innerHTML, /value="阿明"/);
  assert.match(setup.controls['#ldNames'].innerHTML, /value="阿美"/);
  assert.match(setup.controls['#ldNames'].innerHTML, /value="阿华"/);

  storage.setItem('lovedice.local.v1', '{');
  assert.match(localPage().root.innerHTML, /全员同意，摇骰/);
});

test('local lovedice persists pause across refresh, distinguishes duplicate names, and confirms restart without losing history on next round', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };
  let lastDialog = null;

  function mount(inputs = [{ value: '小林' }, { value: '小林' }]) {
    const cup = { isConnected: true };
    const tray = { replaceChildren() { this.innerHTML = ''; } };
    const actions = {
      bid: { dataset: { action: 'bid' }, isConnected: true },
      open: { dataset: { action: 'open' }, isConnected: true },
      next: { dataset: { action: 'next' }, isConnected: true },
    };
    const again = {};
    const controls = {
      '#ldCount': { value: '2' }, '#ldNames': {}, '#ldCap': { value: 'light' },
      button: {}, '#ldStop': {}, '.ld-hold': cup, '.ld-secret': tray,
      '#ldQty': { value: '2' }, '#ldFace': { value: '2' }, '[data-again]': again,
    };
    const root = {
      querySelector: key => controls[key],
      querySelectorAll: key => key === 'input' ? inputs : Object.values(actions),
    };
    const pause = {};
    const context = {
      localStorage: storage,
      PartyUI: {
        avatarLabel: (seat, name, label) => label,
        dialog(title, content, confirm) { lastDialog = { title, content, confirm }; },
      },
      window: { addEventListener() {} },
      document: { getElementById: id => id === 'ldLocal' ? root : pause, addEventListener() {} },
    };
    for (const file of ['lovedice', 'renderers/lovedice']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
    }
    return { controls, root, pause, cup, tray, actions, again };
  }

  const p1 = mount();
  p1.controls.button.onclick();
  assert.match(p1.root.innerHTML, /请把设备交给 1号·小林/);
  // Take turn and pause during bidding.
  p1.controls.button.onclick();
  assert.match(p1.root.innerHTML, /轮到 1号·小林/);
  p1.pause.onclick();
  assert.match(p1.root.innerHTML, /全桌已暂停/);
  assert.equal(JSON.parse(data.get('lovedice.local.v1')).pause.frozen, true);

  // Refresh while paused: must stay on 全桌已暂停, NOT handoff/已接手, and bidding controls are not rendered.
  const p2 = mount();
  assert.match(p2.root.innerHTML, /全桌已暂停/);
  assert.match(p2.root.innerHTML, /全员同意解除暂停/);
  assert.doesNotMatch(p2.root.innerHTML, /已接手|data-action="bid"/);
  assert.equal(p2.actions.bid.onclick, undefined);
  assert.equal(JSON.parse(data.get('lovedice.local.v1')).state.bid, null);

  // Explicitly resume -> returns to bidding screen and allows bidding & opening.
  p2.controls.button.onclick();
  assert.match(p2.root.innerHTML, /轮到 1号·小林/);
  p2.actions.bid.onclick();
  assert.match(p2.root.innerHTML, /请把设备交给 2号·小林/);
  p2.controls.button.onclick();
  assert.match(p2.root.innerHTML, /上一叫 · 1号·小林 叫 2 个 2 点/);
  p2.actions.open.onclick();
  assert.match(p2.root.innerHTML, /2号·小林 开盅/);
  assert.match(p2.root.innerHTML, /输家 · [12]号·小林/);
  assert.match(p2.root.innerHTML, /1号·小林/);
  assert.match(p2.root.innerHTML, /2号·小林/);

  // Next round preserves cumulative losses history.
  const lossesBeforeNext = JSON.parse(data.get('lovedice.local.v1')).state.losses.slice();
  assert.equal(lossesBeforeNext.reduce((a, b) => a + b, 0), 1);
  p2.actions.next.onclick();
  const afterNext = JSON.parse(data.get('lovedice.local.v1')).state;
  assert.equal(afterNext.round, 2);
  assert.deepEqual(afterNext.losses, lossesBeforeNext);

  // Enter round 2 play screen and test 重新开局 confirmation (cancel keeps history, confirm resets).
  p2.controls.button.onclick();
  lastDialog = null;
  p2.again.onclick();
  assert.ok(lastDialog && lastDialog.title === '重新开局');
  // Cancel (do not invoke confirm): losses and round remain intact.
  assert.deepEqual(JSON.parse(data.get('lovedice.local.v1')).state.losses, lossesBeforeNext);
  assert.equal(JSON.parse(data.get('lovedice.local.v1')).state.round, 2);
  // Confirm: clears match state and returns to setup.
  lastDialog.confirm();
  assert.equal(JSON.parse(data.get('lovedice.local.v1')).state, null);
  assert.match(p2.root.innerHTML, /全员同意，摇骰/);
});

test('lovedice ends the online bid UI when a departure leaves only one player', () => {
  const vm = require('node:vm'), fs = require('node:fs');
  const win = { getPlayerName: i => ['阿明', '阿美'][i], addEventListener() {}, doLeaveRoom() {} };
  const leave = {};
  const root = { querySelector: key => key === '#ldLeave' ? leave : null, querySelectorAll: () => [] };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/lovedice'), 'utf8'), {
    LoveDice: rules, window: win, document: { getElementById: () => null, addEventListener() {} },
    PartyUI: { avatarLabel: (_i, _name, label) => label },
  });
  const renderer = win.gameRenderers.get('lovedice');
  for (const mode of ['couple', 'swap']) {
    for (const revealed of [false, true]) {
      const state = game.createState();
      win.roomCommon = { mode, frozen: false };
      game.initGame(state, 2, mode);
      const render = () => renderer.render(game.playerView(state, 0), root, 0);
      render();
      assert.match(root.innerHTML, /进行中/);
      assert.match(root.innerHTML, /至少叫 2 个/);
      if (revealed) {
        game.handleMove({ action: 'bid', qty: 2, face: 2, revision: 0 }, state, 0);
        game.handleMove({ action: 'open', revision: 1 }, state, 1);
        render();
        assert.match(root.innerHTML, /上一叫/);
        assert.match(root.innerHTML, /合计/);
      }
      game.onPlayerLeft(state, 1);
      render();
      for (const frozen of [false, true]) {
        renderer.onSafety({ frozen });
        assert.match(root.innerHTML, /1 人 · 已结束/);
        assert.match(root.innerHTML, /玩家已离开，本局结束/);
        assert.match(root.innerHTML, /查看战绩/);
        if (revealed) assert.match(root.innerHTML, /输 1 局/);
        assert.doesNotMatch(root.innerHTML, /进行中|已暂停|首叫|至少叫|轮到|data-action=|ld-hold/);
        assert.equal(leave.onclick, win.doLeaveRoom);
      }
    }
  }
});
