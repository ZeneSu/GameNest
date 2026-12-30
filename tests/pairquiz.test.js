const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const game = require('../games/pairquiz');
const rules = require('../public/js/pairquiz');
const deck = require('../public/pairquiz.json');

function start(count) {
  const state = game.createState();
  game.initGame(state, count);
  return state;
}

test('36 questions and 12 light replacements have three options and balanced dimensions', () => {
  assert.equal(deck.length, 48);
  assert.equal(new Set(deck.map(q => q.id)).size, 48);
  assert.equal(new Set(deck.map(q => q.text)).size, 48);
  for (const q of deck) {
    assert.equal(new Set(q.options).size, 3);
    assert.equal(q.options.length, 3);
    assert.equal(typeof q.allow_free_text, 'boolean');
  }
  for (const [i, group] of [1, 2, 3, 3].entries()) {
    const batch = deck.slice(12 * i, 12 * (i + 1));
    assert.ok(batch.every(q => q.stage === group));
    for (const d of rules.dimensions) assert.equal(batch.filter(q => q.dimension === d).length, 3);
  }
});

test('scores use 1, 0.7, 0.2 and exclude either skip from both denominators', () => {
  assert.deepEqual(rules.score(deck.slice(0, 5), [0, 1, 2, null, 1], [0, 2, 0, 2, null]),
    { count: 3, percent: 63, dimensions: [100, 70, 20, null] });
  assert.equal(rules.score(deck, [], []).percent, null);
});

for (const n of [3, 4]) test(n + ' seats answer privately in three blocks and score every pair', () => {
  const state = start(n);
  state.light = n === 4;
  assert.equal(state.mode, n === 3 ? 'triangle' : 'all_pairs');
  for (let stage = 1; stage <= 3; stage++) {
    for (let seat = 0; seat < n; seat++) {
      for (let i = 0; i < 12; i++) {
        const view = game.playerView(state, seat);
        assert.equal(view.stage, stage);
        assert.deepEqual(game.getPendingActors(view), [seat]);
        assert.equal(view.results, undefined);
        assert.equal(view.answers, undefined);
        assert.equal(view.question.id.startsWith('light'), stage === 3 && n === 4);
        const move = { action: 'answer', id: view.question.id, choice: seat % 3 };
        assert.ok(game.handleMove({ ...move, choice: '0' }, state, seat));
        assert.equal(game.handleMove(move, state, seat), null);
        assert.ok(game.handleMove(move, state, seat));
      }
      if (seat < n - 1) {
        assert.equal(game.playerView(state, seat).question, null);
        assert.deepEqual(game.getPendingActors(game.playerView(state, seat)), []);
      }
    }
  }
  assert.equal(state.phase, 'over');
  assert.equal(state.results.length, n === 3 ? 3 : 6);
  assert.equal(state.results[0].percent, 70);
  assert.equal(state.results[1].percent, 20);
  assert.ok(state.answers.every(row => !row.length));
  assert.equal(game.playerView(state, -1).results, undefined);
  assert.equal(game.handleMove({ action: 'certificate', ticket: 32 }, state, 0), null);
  assert.equal(game.playerView(state, 0).ticket, 32);
  assert.equal(game.playerView(state, 1).ticket, undefined);
});

test('expired seat releases the stage barrier and fewer than three end without results', () => {
  const state = start(4);
  for (let seat = 0; seat < 3; seat++) {
    for (const { id } of deck.slice(0, 12)) game.handleMove({ action: 'answer', id, choice: 0 }, state, seat);
  }
  game.onPlayerLeft(state, 3);
  assert.equal(state.stage, 2);
  assert.deepEqual(rules.pending(state), [0, 1, 2]);
  game.onPlayerLeft(state, 0);
  assert.deepEqual(state.results, []);
  assert.ok(game.handleMove({ action: 'certificate', ticket: 32 }, state, 1));
});

test('same-screen handoffs are once per seat per stage and never expose another answer', async () => {
  const ROLE_PRESETS = require('../public/js/party-roles');
  for (const preset of Object.keys(ROLE_PRESETS)) {
    let unlock, button, choices, skip, confirm;
    const count = Object.keys(ROLE_PRESETS[preset]).length;
    const pause = {};
    const root = {
      set innerHTML(html) {
        this.page = html;
        button = { isConnected: true };
        skip = {};
        confirm = {};
        choices = { children: [], append(child) { this.children.push(child); } };
      },
      querySelector: key => ({ button, select: { value: preset }, input: {}, h2: {}, '.pq-choices': choices })[key],
      querySelectorAll: () => [skip, confirm],
    };
    const document = {
      getElementById: id => id === 'localPair' ? root : pause,
      createElement: () => ({ setAttribute() {} }),
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/pairquiz'), 'utf8'), {
    PartyUI: { avatar: () => '' },
      window: { PairQuiz: rules }, document, ROLE_PRESETS, fetch: async () => ({ json: async () => deck }),
      clearTimeout() {}, setTimeout(fn, ms) { assert.equal(ms, 800); unlock = fn; },
    });
    await new Promise(resolve => setImmediate(resolve));
    button.onclick();
    for (let block = 0; block < count * 3; block++) {
      assert.match(root.page, /交接保护中/);
      assert.equal(button.onclick, undefined);
      assert.ok(root.page.includes(Object.values(ROLE_PRESETS[preset])[block % count]));
      unlock();
      button.onclick();
      for (let i = 0; i < 12; i++) {
        assert.equal(choices.children.length, 3);
        assert.doesNotMatch(root.page, /总分/);
        choices.children[block % 3].onclick();
        confirm.onclick();
      }
    }
    assert.match(root.page, /确认全员同意/);
    assert.doesNotMatch(root.page, /总分/);
    assert.equal(pause.hidden, true);
    unlock();
    button.onclick();
    assert.match(root.page, /生成默契证书/);
    assert.equal(pause.hidden, true);
  }
});

test('a Freeze cancels a certificate in flight and thaw returns directly without handoff reset', () => {
  let unlock, ticket, image;
  const button = {};
  const lines = [];
  const root = { querySelector: selector => selector === 'button' ? button : { replaceChildren(canvas) { image = canvas; } } };
  const context = { fillRect() {}, strokeRect() {}, fillText(value) { lines.push(value); } };
  const window = { PairQuiz: rules, makeGameMove(move) { ticket = move.ticket; } };
  const document = {
    getElementById: () => null,
    createElement: () => ({ getContext: () => context, toDataURL: () => 'data:image/png' }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/pairquiz'), 'utf8'), {
    PartyUI: { avatar: () => '' },
    window, document, clearTimeout() {}, setTimeout(fn, ms) { assert.equal(ms, 800); unlock = fn; },
  });
  const ui = window.gameRenderers.get('pairquiz');
  const view = { phase: 'over', stage: 3, results: [{ a: 0, b: 1, percent: 70, dimensions: [null, 70, 70, 70], name: '私密昵称' }] };
  ui.render(view, root, 0);
  unlock();
  button.isConnected = true;
  button.onclick();
  button.onclick();
  assert.ok(ticket);
  ui.onSafety({ frozen: true });
  ui.render({ ...view, ticket }, root, 0);
  assert.equal(image, undefined);
  ui.onSafety({ frozen: false });
  assert.match(root.innerHTML, /生成默契证书/);
  assert.doesNotMatch(root.innerHTML, /交接保护中/);
  button.onclick();
  ui.render({ ...view, ticket }, root, 0);
  assert.equal(image.width, 1080);
  assert.doesNotMatch(lines.join(''), /私密昵称/);
});

test('local refresh restores pairquiz progress behind handoff, restart keeps settings', async () => {
  const ROLE_PRESETS = require('../public/js/party-roles');
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) };

  async function localPage() {
    let unlock, button, again, select, input, choices, skip, confirm;
    const pause = {};
    const root = {
      set innerHTML(html) {
        this.page = html;
        button = { isConnected: true };
        again = { isConnected: true };
        select = { value: '3p_hwb' };
        input = { checked: false };
        skip = {};
        confirm = {};
        choices = { children: [], append(child) { this.children.push(child); } };
      },
      querySelector: key => ({ button, '[data-again]': again, select, input, h2: {}, '.pq-choices': choices })[key],
      querySelectorAll: () => [skip, confirm],
      replaceChildren() { this.page = ''; },
    };
    const document = {
      getElementById: id => id === 'localPair' ? root : pause,
      createElement: () => ({ setAttribute() {} }),
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/pairquiz'), 'utf8'), {
      PartyUI: { avatar: () => '' },
      localStorage: storage,
      window: { PairQuiz: rules }, document, ROLE_PRESETS, fetch: async () => ({ json: async () => deck }),
      clearTimeout() {}, setTimeout(fn, ms) { assert.equal(ms, 800); unlock = fn; },
    });
    await new Promise(resolve => setImmediate(resolve));
    return {
      root, pause,
      get button() { return button; },
      get again() { return again; },
      get select() { return select; },
      get input() { return input; },
      get choices() { return choices; },
      get confirm() { return confirm; },
      get unlock() { return unlock; },
    };
  }

  const first = await localPage();
  first.select.value = '4p_swap';
  first.input.checked = true;
  first.select.onchange();
  first.button.onclick();
  first.unlock();
  first.button.onclick();
  for (let i = 0; i < 3; i++) {
    first.choices.children[0].onclick();
    first.confirm.onclick();
  }

  const refreshed = await localPage();
  assert.match(refreshed.root.page, /交接保护中/);
  assert.equal(refreshed.pause.hidden, false);
  refreshed.unlock();
  refreshed.button.onclick();
  assert.match(refreshed.root.page, /A 席 · 4 \/ 12/);

  // Complete all 3 stages for 4 seats (remaining 9 for seat 0, then 11 more blocks of 12).
  for (let i = 0; i < 9; i++) {
    refreshed.choices.children[0].onclick();
    refreshed.confirm.onclick();
  }
  for (let block = 1; block < 12; block++) {
    refreshed.unlock();
    refreshed.button.onclick();
    for (let i = 0; i < 12; i++) {
      refreshed.choices.children[0].onclick();
      refreshed.confirm.onclick();
    }
  }
  refreshed.unlock();
  refreshed.button.onclick();
  assert.match(refreshed.root.page, /生成默契证书/);

  refreshed.again.onclick();
  const restarted = await localPage();
  assert.equal(restarted.select.value, '4p_swap');
  assert.equal(restarted.input.checked, true);
  assert.match(restarted.root.page, /开始交接/);

  storage.setItem('pairquiz.local.v1', '{');
  assert.match((await localPage()).root.page, /开始交接/);
});

test('pairquiz progress uses answered/total, unpause returns to question, online skip debounces with feedback and settlement hides pause', () => {
  let unlock, button, skipBtn, confirmBtn, choicesBox, statusEl;
  const moves = [];
  const root = {
    set innerHTML(html) {
      this.page = html;
      button = { isConnected: true };
      skipBtn = { disabled: false, textContent: '跳过', setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; } };
      confirmBtn = { disabled: true, textContent: '确认答案', setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; } };
      statusEl = { textContent: '' };
      choicesBox = { children: [], append(c) { this.children.push(c); } };
    },
    querySelector: key => ({ button, h2: {}, '.pq-choices': choicesBox, '.pq-submit-status': statusEl })[key],
    querySelectorAll: () => [skipBtn, confirmBtn],
  };
  const window = { PairQuiz: rules, makeGameMove: m => moves.push(m) };
  const document = {
    getElementById: () => null,
    createElement: () => ({ setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; } }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/pairquiz'), 'utf8'), {
    PartyUI: { avatar: () => '' },
    window, document, clearTimeout() {}, setTimeout(fn, ms) { if (ms === 800) unlock = fn; },
  });
  const ui = window.gameRenderers.get('pairquiz');
  // Stage 1 Q1 (index 0): answered/total = 0 / 36.
  ui.render({ phase: 'answer', stage: 1, index: 0, seat: 1, question: deck[0], remaining: 3 }, root, 1);
  unlock();
  button.onclick();
  assert.match(root.page, /B 席 · 1 \/ 12/);
  assert.match(root.page, /总进度 0 \/ 36/);
  assert.match(root.page, /<progress value="0" max="36"/);

  // Pause and unpause on question page returns directly to the same question, not handoff.
  ui.onSafety({ frozen: true });
  assert.match(root.page, /已暂停/);
  ui.onSafety({ frozen: false });
  assert.doesNotMatch(root.page, /交接保护中/);
  assert.match(root.page, /B 席 · 1 \/ 12/);
  assert.match(root.page, /总进度 0 \/ 36/);

  // Online non-host skip prevents double-click and shows processing feedback.
  skipBtn.onclick();
  skipBtn.onclick();
  assert.equal(moves.length, 1);
  assert.deepEqual({ ...moves[0] }, { action: 'answer', id: deck[0].id, choice: null });
  assert.equal(skipBtn.disabled, true);
  assert.equal(skipBtn.textContent, '跳过中…');
  assert.equal(skipBtn['aria-busy'], 'true');
  assert.match(statusEl.textContent, /正在跳过/);
  // Error unlocks cleanly for retry.
  ui.onError();
  assert.equal(skipBtn.disabled, false);
  assert.equal(skipBtn.textContent, '跳过');
  assert.equal(statusEl.textContent, '');

  // Stage 2 Q1 (index 12): answered/total = 12 / 36.
  ui.render({ phase: 'answer', stage: 2, index: 12, seat: 0, question: deck[12], remaining: 3 }, root, 0);
  unlock();
  button.onclick();
  assert.match(root.page, /A 席 · 1 \/ 12/);
  assert.match(root.page, /总进度 12 \/ 36/);
  assert.match(root.page, /<progress value="12" max="36"/);

  // Short-table settlement matches "返回房间" button and syncGameActions hides restart & freeze.
  ui.render({ phase: 'over', stage: 2, index: 12, seat: 0, results: [] }, root, 0);
  assert.match(root.page, /点「查看默契」/);
  unlock();
  assert.equal(button.textContent, '查看默契');
  button.onclick();
  assert.match(root.page, /请点「返回房间」/);

  const source = fs.readFileSync('public/js/room-client.js', 'utf8');
  const section = (a, b) => source.slice(source.indexOf(a), source.indexOf(b));
  const restartBtn = { style: {}, textContent: '' };
  const toRoomBtn = { style: {} };
  const freezeBtn = { hidden: false };
  const gameActions = { style: {}, querySelector: () => restartBtn };
  const ctx = {
    game: 'pairquiz',
    players: [{ isHost: true }, { isHost: false }],
    state: { phase: 'over', results: [] },
    pendingRestart: false, restartAcknowledged: false,
    isHost: false,
    spectating: false,
    el: { overlay: { style: {} }, gameActions },
    document: {
      getElementById: id => id === 'stageToRoomBtn' ? toRoomBtn : null,
      querySelector: sel => sel === '#roomSafety .freeze' ? freezeBtn : null,
    },
    _t: k => k,
  };
  const { syncGameActions } = vm.runInNewContext(
    section('function isGameFinished(', 'function showGame(') + '({ syncGameActions })', ctx);
  syncGameActions();
  assert.equal(gameActions.style.display, '');
  assert.equal(restartBtn.style.display, 'none');
  assert.equal(restartBtn.textContent, 'request_play_again');
  assert.equal(toRoomBtn.style.display, '');
  assert.equal(freezeBtn.hidden, true);
  ctx.state = { phase: 'answer', results: undefined };
  syncGameActions();
  assert.equal(freezeBtn.hidden, false);
});
