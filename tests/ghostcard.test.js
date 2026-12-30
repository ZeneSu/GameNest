const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/ghostcard');

function move(state, action, seat = state.currentPlayer) {
  const revision = state.revision;
  assert.equal(game.handleMove({ action, revision, source: state.source, index: 0 }, state, seat), undefined);
  assert.equal(state.revision, revision + 1);
}

const roles = [
  ['恋人甲', '恋人乙'],
  ['女主', '男主', '第三者'],
  ['女主', '男主', '第三者', '舞会主持']
];

for (const expected of roles) {
  test('ghostcard deals, pairs and ranks ' + expected.length + ' seats', () => {
    const state = game.createState();
    const count = expected.length;
    game.initGame(state, count, 'light');
    assert.deepEqual(state.roles, expected);
    const hands = () => expected.map((_, seat) => game.playerView(state, seat).mine);
    const dealt = hands();
    for (const hand of dealt) {
      assert.equal(new Set(hand.map(card => card.key)).size, hand.length);
    }
    assert.deepEqual(game.playerView(state, -1).mine, []);
    assert.doesNotMatch(JSON.stringify(state), /"kind"|"hands"|"mine"/);
    assert.equal(state.task, null);
    assert.equal(state.log.length, 0);
    while (state.winner === null) {
      assert.ok(state.revision < 2000);
      const before = hands();
      assert.equal(before.flat().filter(card => card.kind === 'ghost').length, 1);
      const { source, currentPlayer, revision } = state;
      assert.notEqual(source, currentPlayer);
      const draw = { action: 'draw', revision, source, index: 0 };
      assert.ok(game.handleMove({ ...draw, index: -1 }, state, currentPlayer));
      assert.ok(game.handleMove(draw, state, source));
      move(state, 'draw');
      assert.ok(game.handleMove(draw, state, currentPlayer));
      const after = hands();
      assert.equal(before[source].length, after[source].length + 1);
      const drawn = before[source].find(card => !after[source].some(c => c.key === card.key));
      const paired = before[currentPlayer].find(card => card.key === drawn.key);
      if (paired) {
        assert.notEqual(drawn.kind, 'ghost');
        assert.equal(after[currentPlayer].length, before[currentPlayer].length - 1);
        assert.equal(state.task[drawn.kind], drawn.text);
        assert.equal(state.task[paired.kind], paired.text);
        assert.ok(game.handleMove({ ...draw, revision: state.revision }, state, currentPlayer));
        const original = state.task.action;
        move(state, 'replace');
        assert.notEqual(state.task.action, original);
        move(state, 'skip', state.task.partner);
      } else {
        assert.deepEqual(after[currentPlayer].at(-1), drawn);
        assert.equal(state.phase, 'draw');
      }
    }
    assert.equal(state.log.length * 2 + 1, dealt.flat().length);
    assert.ok(game.handleMove({ action: 'draw', revision: state.revision, source: state.source, index: 0 }, state, state.currentPlayer));
    assert.ok(state.log.every(t => t.part && t.action && t.level === 'light'));
    assert.equal(state.reward.level, 'light');
    assert.equal(state.penalty.level, 'light');
    assert.equal(new Set(state.order).size, count);
    assert.equal(state.winner, state.order[0]);
    assert.equal(state.loser, state.order.at(-1));
    assert.deepEqual(hands()[state.loser], [{ kind: 'ghost' }]);
    const winner = state.winner;
    move(state, 'skip', state.loser);
    assert.ok(state.penalty.skipped);
    game.initGame(state, count, 'heavy');
    assert.equal(state.scores[winner], 1);
    assert.equal(state.first, 1);
    assert.equal(state.round, 2);
    assert.ok(game.limit(state, 'light'));
    assert.ok(!game.limit(state, 'heavy'));
    game.onPlayerLeft(state, 1);
    assert.equal(state.phase, 'stopped');
    assert.equal(state.winner, -1);
  });
}

function renderer(local) {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const listeners = {};
  const controls = { '#gcCount': { value: '2' }, '#gcNames': {}, '#gcCap': { value: 'light' }, button: {} };
  let buttons = [];
  const root = {
    set innerHTML(value) {
      this.html = value;
      for (const button of buttons) button.isConnected = false;
      buttons = Array.from(value.matchAll(/<button[^>]*>/g), ([tag]) => ({
        dataset: Object.fromEntries(Array.from(tag.matchAll(/data-(\w+)="([^"]+)"/g),
          ([, key, entry]) => [key, entry])),
        isConnected: true, disabled: tag.includes('disabled')
      }));
    },
    get innerHTML() { return this.html; },
    querySelector: key => controls[key],
    querySelectorAll: key => key === 'input' ? [{ value: '阿月' }, { value: '阿星' }] : buttons
  };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    window: { addEventListener(event, fn) { listeners[event] = fn; } },
    document: { getElementById: () => local ? root : null, addEventListener() {} }
  };
  // Two pairs followed by an unpaired ghost when choosing the first back.
  vm.runInNewContext('Math.random = () => 0.2', context);
  for (const file of ['ghostcard', 'renderers/ghostcard']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
  }
  const click = action => {
    const button = buttons.find(({ dataset }) => (dataset.ui || dataset.action) === action);
    assert.ok(button && !button.disabled, action);
    button.onclick();
    return button;
  };
  if (local) controls.button.onclick();
  return { root, click, listeners, window: context.window, rules: vm.runInNewContext('OldMaid', context) };
}

test('local handoff masks the hand immediately and freezes the whole table', () => {
  const { root, click, listeners } = renderer(true);
  assert.match(root.innerHTML, /请把设备交给/);
  assert.doesNotMatch(root.innerHTML, /gc-card|data-action/);
  click('show');
  click('freeze');
  assert.match(root.innerHTML, /全桌已暂停/);
  assert.doesNotMatch(root.innerHTML, /gc-card|data-action/);
  click('thaw');
  assert.match(root.innerHTML, /请把设备交给/);
  click('show');
  listeners.blur();
  assert.match(root.innerHTML, /请把设备交给/);
  assert.doesNotMatch(root.innerHTML, /gc-card|data-action/);
});

for (const local of [true, false]) {
  test(`ghostcard ${local ? 'local' : 'online'} backs, completion, skip and immediate unpaired turn`, () => {
    const { root, click, window, rules } = renderer(local);
    const online = window.gameRenderers?.get('ghostcard');
    const state = {};
    const sent = [];
    window.makeGameMove = move => sent.push(move);
    function show(seat) {
      if (local) {
        assert.ok(root.innerHTML.includes('请把设备交给<br>' + ['阿月', '阿星'][seat]));
        assert.doesNotMatch(root.innerHTML, /gc-card/);
        click('show');
      } else {
        assert.equal(state.currentPlayer, seat);
        online.render(rules.playerView(state, seat), root, seat);
      }
    }
    function play(action) {
      const button = click(action);
      if (action === 'draw') button.onclick();
      if (local) return;
      assert.equal(sent.length, 1);
      const move = sent.shift();
      const seat = state.currentPlayer;
      if (action === 'draw') {
        assert.deepEqual({ ...move }, { action, source: 1 - seat, index: 0, revision: state.revision });
        assert.doesNotMatch(root.innerHTML, /data-action="draw"/);
      }
      assert.equal(rules.handleMove(move, state, seat), undefined);
      online.render(rules.playerView(state, seat), root, seat);
    }
    if (online) {
      rules.initGame(state, 2);
      online.render(rules.playerView(state, 1), root, 1);
      assert.doesNotMatch(root.innerHTML, /data-action="draw"/);
    }
    show(0);
    if (online) {
      online.onSafety({ frozen: true });
      assert.doesNotMatch(root.innerHTML, /data-action="draw"/);
      online.onSafety({ frozen: false });
    }
    assert.match(root.innerHTML, /请抽一张牌/);
    assert.match(root.innerHTML, /抽第 8 张牌背/);
    assert.match(root.innerHTML, /我的手牌 · 7 张/);
    play('draw');
    assert.match(root.innerHTML, /我的手牌 · 6 张/);
    assert.doesNotMatch(root.innerHTML, /data-action="draw"/);
    play('replace');
    play('complete');
    show(1);
    assert.match(root.innerHTML, /已完成/);
    assert.match(root.innerHTML, /抽第 6 张牌背/);
    play('draw');
    play('skip');
    show(0);
    assert.match(root.innerHTML, /已跳过/);
    assert.match(root.innerHTML, /配对日志 · 2/);
    play('draw');
    show(1);
    assert.match(root.innerHTML, /抽第 6 张牌背/);
    assert.match(root.innerHTML, /我的手牌 · 5 张/);
  });
}

test('local ghostcard persists round 2 deal, custom names, hands and scores across refresh without resetting or double-scoring', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const store = new Map();
  const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };

  function mount({ fresh = false, inputs = [{ value: '小岚' }, { value: '小舟' }] } = {}) {
    let freshFlag = fresh;
    const controls = { '#gcCount': { value: '2' }, '#gcNames': {}, '#gcCap': { value: 'light' }, button: {} };
    let buttons = [];
    const root = {
      set innerHTML(value) {
        this.html = value;
        for (const button of buttons) button.isConnected = false;
        buttons = Array.from(value.matchAll(/<button[^>]*>/g), ([tag]) => ({
          dataset: Object.fromEntries(Array.from(tag.matchAll(/data-(\w+)="([^"]+)"/g),
            ([, key, entry]) => [key, entry])),
          isConnected: true, disabled: tag.includes('disabled'),
        }));
      },
      get innerHTML() { return this.html; },
      querySelector: key => controls[key],
      querySelectorAll: key => key === 'input' ? inputs : buttons,
    };
    const context = {
      localStorage,
      PartyUI: {
        avatarLabel: (seat, name, label) => label,
        consumeFreshLocal: () => { const was = freshFlag; freshFlag = false; return was; },
      },
      window: { addEventListener() {} },
      document: { getElementById: () => root, addEventListener() {} },
    };
    vm.runInNewContext('Math.random = () => 0.2', context);
    for (const file of ['ghostcard', 'renderers/ghostcard']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
    }
    const click = action => {
      const button = buttons.find(({ dataset }) => (dataset.ui || dataset.action) === action);
      assert.ok(button && !button.disabled, action);
      button.onclick();
    };
    return { root, controls, click };
  }

  // Round 1: play to completion so a score is awarded, then deal Round 2.
  const first = mount({ fresh: true });
  first.controls.button.onclick();
  for (let steps = 0; steps < 200; steps++) {
    const snap = JSON.parse(store.get('ghostcard.local.v1'));
    if (snap.table.winner !== null) break;
    if (first.root.innerHTML.includes('data-ui="show"')) first.click('show');
    else if (first.root.innerHTML.includes('data-action="complete"')) first.click('complete');
    else if (first.root.innerHTML.includes('data-action="draw"')) first.click('draw');
  }
  const settled = JSON.parse(store.get('ghostcard.local.v1'));
  assert.equal(settled.table.phase, 'over');
  assert.equal(settled.table.scores.reduce((a, b) => a + b, 0), 1);

  // Deal round 2, then refresh immediately.
  first.click('again');
  const round2BeforeReload = JSON.parse(store.get('ghostcard.local.v1'));
  assert.equal(round2BeforeReload.table.round, 2);
  assert.deepEqual(round2BeforeReload.names, ['小岚', '小舟']);
  assert.deepEqual(round2BeforeReload.table.scores, settled.table.scores);

  const resumed = mount();
  assert.doesNotMatch(resumed.root.innerHTML, /全员同意，洗牌开局/);
  assert.match(resumed.root.innerHTML, /请把设备交给/);
  resumed.click('show');
  assert.match(resumed.root.innerHTML, /第 2 局/);
  assert.match(resumed.root.innerHTML, /小岚/);
  assert.match(resumed.root.innerHTML, /小舟/);
  const round2AfterReload = JSON.parse(store.get('ghostcard.local.v1'));
  assert.deepEqual(round2AfterReload.table.scores, round2BeforeReload.table.scores);
  assert.deepEqual(round2AfterReload.secret.hands, round2BeforeReload.secret.hands);

  // Fresh entry clears previous match back to setup.
  const freshPage = mount({ fresh: true });
  assert.match(freshPage.root.innerHTML, /全员同意，洗牌开局/);
  assert.equal(JSON.parse(store.get('ghostcard.local.v1')).table, null);
});


test('scores follow stable participant identities through count changes, compaction, and a waiting-room return', () => {
  const a = { index: 0, resumeToken: 'A-secret', name: '苹果' };
  const b = { index: 1, resumeToken: 'B-secret', name: '山竹' };
  const c = { index: 2, resumeToken: 'C-secret', name: '葡萄' };
  const room = { state: { _mode: 'swap' }, players: new Map([[1, a], [2, b], [3, c]]) };
  game.initRoomRound(room, 3, 'light');
  room.state.scores = [2, 5, 3];
  room.state.winner = null;
  b.name = '新山竹';
  assert.equal(game.updateRoundName(room, b), true);
  room.players.delete(2);
  game.onPlayerLeft(room.state, 1);
  assert.deepEqual(game.playerView(room.state, 0).seatNames, ['苹果', '新山竹', '葡萄']);
  assert.doesNotMatch(JSON.stringify(game.playerView(room.state, 0)), /-secret/);
  c.index = 1;
  game.initRoomRound(room, 2, 'light');
  const round2Scores = [2, 3];
  if (room.state.phase === 'over') round2Scores[room.state.winner]++;
  assert.deepEqual(room.state.scores, round2Scores);
  assert.equal(room.state.round, 2);
  assert.equal(room.state.first, 1); // skip the departed former next opener
  assert.deepEqual(room.state.seatNames, ['苹果', '葡萄']);
  game.rememberRound(room);
  room.state = { _mode: 'swap' };
  const d = { index: 2, resumeToken: 'D-secret', name: '新山竹' }; // same name is not the same person
  room.players.set(4, d);
  game.initRoomRound(room, 3, 'light');
  const round3Scores = round2Scores.concat([0]);
  if (room.state.phase === 'over') round3Scores[room.state.winner]++;
  assert.deepEqual(room.state.scores, round3Scores);
  assert.equal(room.state.round, 3);
  // A reconnect has the same token, even if it uses a new socket.
  room.players.delete(3);
  room.players.set(5, { ...c });
  game.initRoomRound(room, 3, 'light');
  if (room.state.phase === 'over') round3Scores[room.state.winner]++;
  assert.deepEqual(room.state.scores, round3Scores);
});

test('online render keeps departed seat labels instead of placeholders and new occupants', () => {
  const { root, window } = renderer(false);
  const state = game.createState();
  game.initGame(state, 3, 'light');
  state.seatNames = ['苹果', '山竹', '葡萄'];
  game.onPlayerLeft(state, 1);
  window.roomCommon = { seats: [{ index: 0, nickname: '苹果' }, { index: 1, nickname: '替代者' }], frozen: false };
  window.gameRenderers.get('ghostcard').render(game.playerView(state, 0), root, 0);
  assert.match(root.innerHTML, /山竹/);
  assert.match(root.innerHTML, /葡萄/);
  assert.doesNotMatch(root.innerHTML, /替代者|玩家2|玩家3/);
});

test('local ongoing leave requires confirmation on the board and shared lounge back link', () => {
  const vm = require('node:vm'); const fs = require('node:fs');
  const controls = { '#gcCount': { value: '2' }, '#gcNames': {}, '#gcCap': { value: 'light' }, button: {} };
  let buttons = [], confirmation, saves = 0, headerClick;
  const root = { set innerHTML(value) { this.html = value; buttons = Array.from(value.matchAll(/<button[^>]*>/g), ([tag]) => ({
    dataset: Object.fromEntries(Array.from(tag.matchAll(/data-(\w+)="([^"]+)"/g), ([, key, value]) => [key, value])), isConnected: true,
  })); }, get innerHTML() { return this.html; }, querySelector: key => controls[key], querySelectorAll: key => key === 'input' ? [{ value: '甲' }, { value: '乙' }] : buttons };
  const location = { href: '/ghostcard.html' }, storage = new Map();
  const context = { location, PartyUI: { avatarLabel: (i, n, label) => label, dialog: (title, body, cb) => { confirmation = cb; assert.match(body, /尚未结束/); } },
    document: { getElementById: () => root, addEventListener: (event, fn) => { if (event === 'click') headerClick = fn; } },
    window: { addEventListener() {} }, localStorage: { getItem: k => storage.get(k), setItem: (k, v) => { storage.set(k, v); saves++; } } };
  vm.runInNewContext('Math.random = () => 0.2', context);
  for (const file of ['ghostcard', 'renderers/ghostcard']) vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
  controls.button.onclick();
  const before = storage.get('ghostcard.local.v1'), priorSaves = saves;
  buttons.find(b => b.dataset.ui === 'leave').onclick();
  assert.equal(typeof confirmation, 'function'); assert.equal(location.href, '/ghostcard.html');
  // Cancel means the dialog never invokes its callback.
  confirmation = null;
  assert.equal(storage.get('ghostcard.local.v1'), before); assert.equal(saves, priorSaves);
  let prevented = false;
  headerClick({ target: { closest: selector => selector === 'a.gn-nav-back' }, preventDefault: () => { prevented = true; } });
  assert.ok(prevented); assert.equal(location.href, '/ghostcard.html');
  confirmation(); assert.equal(location.href, '/'); assert.equal(storage.get('ghostcard.local.v1'), before);
});
