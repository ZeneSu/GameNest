const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/ghostcard');

function move(state, action, seat = state.currentPlayer) {
  const revision = state.revision;
  assert.equal(game.handleMove({ action, revision, index: 0 }, state, seat), undefined);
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
    while (state.task) move(state, 'complete');
    assert.equal(dealt.flat().length + state.log.length * 2, 21);
    while (state.winner === null) {
      assert.ok(state.revision < 2000);
      const before = hands();
      assert.equal(before.flat().filter(card => card.kind === 'ghost').length, 1);
      const { source, currentPlayer, revision } = state;
      assert.notEqual(source, currentPlayer);
      assert.ok(game.handleMove({ action: 'draw', revision, index: -1 }, state, currentPlayer));
      assert.ok(game.handleMove({ action: 'draw', revision, index: 0 }, state, source));
      move(state, 'draw');
      const after = hands();
      assert.equal(before[source].length, after[source].length + 1);
      const drawn = before[source].find(card => !after[source].some(c => c.key === card.key));
      const paired = before[currentPlayer].find(card => card.key === drawn.key);
      if (paired) {
        assert.notEqual(drawn.kind, 'ghost');
        assert.equal(after[currentPlayer].length, before[currentPlayer].length - 1);
        assert.equal(state.task[drawn.kind], drawn.text);
        assert.equal(state.task[paired.kind], paired.text);
        const original = state.task.action;
        move(state, 'replace');
        assert.notEqual(state.task.action, original);
        move(state, 'skip', state.task.partner);
      } else {
        assert.deepEqual(after[currentPlayer].at(-1), drawn);
        move(state, 'next');
      }
    }
    assert.equal(state.log.length, 10);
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

test('local handoff masks the hand immediately and freezes the whole table', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const listeners = {};
  const controls = { '#gcCount': { value: '2' }, '#gcNames': {}, '#gcCap': { value: 'light' }, button: {} };
  let buttons = [];
  const root = {
    set innerHTML(value) {
      this.html = value;
      buttons = Array.from(value.matchAll(/<button[^>]*data-ui="([^"]+)"[^>]*>/g),
        ([, ui]) => ({ dataset: { ui }, isConnected: true }));
    },
    get innerHTML() { return this.html; },
    querySelector: key => controls[key],
    querySelectorAll: key => key === 'input' ? [{ value: '阿月' }, { value: '阿星' }] : buttons
  };
  const context = {
    window: { addEventListener(event, fn) { listeners[event] = fn; } },
    document: { getElementById: () => root, addEventListener() {} }
  };
  for (const file of ['ghostcard', 'renderers/ghostcard']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + file), 'utf8'), context);
  }
  const click = ui => buttons.find(button => button.dataset.ui === ui).onclick();
  controls.button.onclick();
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
