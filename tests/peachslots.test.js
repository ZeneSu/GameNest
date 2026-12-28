const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../public/js/peachslots');
const deck = require('../public/peachslots.json');

function spin(special, count = 3, cap = 'light') {
  const state = rules.createState();
  rules.initGame(state, count);
  const draws = [0.99, 0, 0, 0, 0, Object.keys(rules.specials).indexOf(special) / 4];
  assert.equal(rules.handleMove({ action: 'spin', revision: 0 }, state, 0, deck, cap, () => draws.shift()), null);
  assert.equal(state.task.special, special);
  if (special === 'swap') {
    assert.equal(state.task.actor, 0);
    assert.equal(state.task.partner, 1);
    assert.ok(rules.handleMove({ action: 'complete', revision: 1 }, state, 0, deck, cap));
    assert.equal(rules.handleMove({ action: 'confirm_swap', revision: 1 }, state, 0, deck, cap), null);
  }
  return state;
}

test('wild only accepts one replacement from the same tier and column', () => {
  const state = spin('wild');
  const change = word => rules.handleMove({ action: 'wild', revision: state.revision, column: 1, word }, state, 0, deck, 'light');
  assert.ok(change(deck.heavy[1][0]));
  assert.ok(change(deck.light[0][0]));
  assert.equal(change(deck.light[1][2]), null);
  assert.equal(state.task.words[1], deck.light[1][2]);
  assert.ok(change(deck.light[1][3]));
});

test('hold keeps one reel and changes the others once', () => {
  const state = spin('hold');
  const original = state.task.words.slice();
  const hold = column => rules.handleMove({ action: 'hold', column, revision: state.revision }, state, 0, deck, 'light');
  assert.ok(hold(3));
  assert.equal(hold(1), null);
  assert.deepEqual(state.task.words.map((w, i) => w === original[i]), [false, true, false]);
  assert.ok(hold(2));
});

test('partner swap reverses two players or picks an alternate, expired seats cannot block a turn', () => {
  const pair = spin('swap', 2);
  assert.deepEqual([pair.task.actor, pair.task.partner], [1, 0]);
  const state = spin('swap', 4);
  assert.equal(state.task.partner, 2);
  rules.leave(state, 2);
  assert.equal(state.task, null);
  rules.leave(state, 0);
  assert.equal(state.currentPlayer, 1);
  rules.leave(state, 3);
  assert.equal(state.winner, -1);
});

test('double caps at 100 and rejects stale, wrong-seat and post-win moves', () => {
  const state = spin('double');
  state.scores[0] = 90;
  const complete = (seat, revision) => rules.handleMove({ action: 'complete', revision }, state, seat, deck, 'light');
  assert.ok(complete(1, 1));
  assert.ok(complete(0, 0));
  assert.equal(complete(0, 1), null);
  assert.equal(state.winner, 0);
  assert.equal(state.scores[0], 100);
  assert.ok(complete(0, 2));
  const fresh = spin('double');
  rules.handleMove({ action: 'complete', revision: 1 }, fresh, 0, deck, 'light');
  assert.equal(fresh.scores[0], 20);
});

test('lowering the cap cancels out-of-bounds tasks without changing the turn', () => {
  for (const cap of rules.levels) {
    const state = spin('wild', 3, cap);
    assert.equal(state.task.tier, cap);
    assert.equal(rules.limit(state, cap), false);
    assert.equal(rules.limit(state, 'light'), cap !== 'light');
    assert.equal(state.currentPlayer, 0);
    if (cap !== 'light') assert.equal(state.task, null);
  }
});

test('same-device setup assigns roles and the single Freeze blocks play until resumed', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const spinButton = { dataset: { action: 'spin' } };
  const controls = { '#psCount': { value: '3' }, '#psSeats': {}, '#psCap': { value: 'light' }, button: {} };
  const root = {
    querySelector: selector => controls[selector],
    querySelectorAll(selector) {
      if (selector === '[data-action]') return [spinButton];
      if (selector === '.ps-strip') return [{}];
      return [];
    },
  };
  const elements = { psLocal: root, psFreeze: {}, psPaused: { showModal() {} } };
  const context = {
    location: { pathname: '/peachslots.html', search: '' },
    URLSearchParams,
    addEventListener() {},
    document: { addEventListener() {}, getElementById: id => elements[id] },
    fetch: async () => ({ json: () => deck }),
  };
  context.window = context;
  for (const script of ['ui/avatar', 'party-ui', 'party-roles', 'peachslots', 'renderers/peachslots']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls['#psSeats'].textContent, '丈夫 · 妻子 · 单男');
  controls['#psCount'].value = '4';
  controls['#psCount'].onchange();
  assert.match(controls['#psSeats'].textContent, /夫妻B妻/);
  controls.button.onclick();
  const title = root.innerHTML.match(/<h2>(.*?)<\/h2>/)?.[1];
  assert.equal(title, '轮到 <span class="party-avatar-label">' +
    '<span class="gn-av fallback " aria-hidden="true">夫</span><span>夫妻A夫</span></span>');
  elements.psFreeze.onclick();
  spinButton.onclick();
  assert.match(root.innerHTML, /转动三列/);
  elements.psPaused.onclose();
  spinButton.onclick();
  assert.match(root.innerHTML, /双方已完成|确认换搭档/);
});

test('either participant can decline after swap, while only the spinner can score', () => {
  for (const count of [2, 3, 4]) {
    const state = spin('swap', count);
    const move = (seat, action) => rules.handleMove({ action, revision: state.revision }, state, seat, deck, 'light');
    const other = count === 2 ? 1 : 2;
    if (count > 2) assert.ok(move(1, 'skip'));
    assert.ok(move(other, 'complete'));
    assert.equal(move(other, 'skip'), null);
    assert.equal(state.currentPlayer, 1);
    assert.equal(state.task, null);
    assert.ok(state.scores.every(score => score === 0));
  }
});
