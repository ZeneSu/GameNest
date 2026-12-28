const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const game = require('../games/crown');

for (const roles of [
  ['恋人甲', '恋人乙'],
  ['丈夫', '妻子', '单男'],
  ['夫妻A夫', '夫妻A妻', '夫妻B夫', '夫妻B妻']
]) {
  test('crown blind order and safety cap for ' + roles.length + ' seats', () => {
    const state = game.createState();
    game.initGame(state, roles.length, 'medium');
    assert.deepEqual(state.roles, roles);
    const views = () => roles.map((_, i) => game.playerView(state, i).mine);
    const king = views().findIndex(mine => mine.crowned);
    const other = (king + 1) % roles.length;
    assert.equal(views().filter(mine => mine.crowned).length, 1);
    assert.equal(views()[king].number, null);
    assert.equal(game.playerView(state, -1).mine, null);
    assert.doesNotMatch(JSON.stringify(state), /king|number|crowned/);
    const order = { action: 'issue', id: 'medium0', a: 1, b: 2, revision: state.revision };
    assert.ok(game.handleMove(order, state, other));
    for (const bad of [{ id: 'heavy0' }, { id: 'unknown' }, { a: 2 }, { a: '1' }, { b: 5 }, { b: 1.1 }]) {
      assert.ok(game.handleMove({ ...order, ...bad }, state, king));
    }
    assert.equal(game.handleMove({ ...order, text: 'forged' }, state, king), null);
    assert.match(state.command.text, /1号.*2号/);
    assert.doesNotMatch(state.command.text, /forged/);
    assert.deepEqual(views().map(m => m.number).sort(), roles.map((_, i) => i + 1));
    assert.ok(game.handleMove(order, state, king));
    assert.ok(game.limit(state, 'light'));
    assert.equal(state.command, null);
    assert.equal(state.phase, 'cancelled');
    assert.equal(game.limit(state, 'heavy'), false);
    assert.equal(game.handleMove({ action: 'next', revision: state.revision }, state, other), null);
    assert.equal(state.round, 2);
    assert.equal(state.cap, 'light');
    assert.ok(game.handleMove(order, state, king));
    game.onPlayerLeft(state, other);
    assert.equal(game.playerView(state, king).mine, null);
    assert.equal(state.winner, -1);
  });
}

test('crown ready progress and restart actions follow the target and current host', () => {
  const source = fs.readFileSync('public/js/room-client.js', 'utf8');
  const counts = source.slice(source.indexOf('function countsAsReady('), source.indexOf('function updateWaitingRoom('));
  const progress = source.slice(source.indexOf('function syncReadyProgress('), source.indexOf('var startPending'));
  const label = source.slice(source.indexOf('function restartLabel('), source.indexOf('function syncGameActions('));
  const box = { classList: { toggle() {} }, style: {}, querySelector() { return this; } };
  const context = {
    game: 'crown', players: [{ isHost: true }, { ready: true }, { ready: false }],
    document: { getElementById: () => box }, _t: key => key === 'ready_progress' ? '%a/%b' : key,
    isHost: false, pendingRestart: false
  };
  const { syncReadyProgress, restartLabel } = vm.runInNewContext(
    counts + progress + label + '({ syncReadyProgress, restartLabel })', context);
  syncReadyProgress(4);
  assert.equal(box.textContent, '2/4');
  syncReadyProgress(3);
  assert.equal(box.textContent, '2/3');
  context.players[2].ready = true;
  syncReadyProgress(3);
  assert.equal(box.textContent, '3/3');
  assert.equal(restartLabel(), '请求房主重新开始');
  context.pendingRestart = true;
  assert.equal(restartLabel(), '等待房主重新开始');
  context.isHost = true;
  assert.equal(restartLabel(), 'restart');
});

test('crown themes use original numbered invitations at each allowed level', () => {
  for (const count of [1, 5]) assert.throws(() => game.roles(count));
  const levels = ['light', 'medium', 'heavy'];
  const texts = new Set();
  for (const count of [2, 3]) {
    for (const [i, cap] of levels.entries()) {
      const cards = game.templates(count, cap);
      assert.deepEqual([...new Set(cards.map(c => c.level))], levels.slice(0, i + 1));
      assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
      for (const card of cards.filter(c => c.level === cap)) {
        assert.match(card.text, /\{A\}.*\{B\}/);
        assert.ok(!texts.has(card.text));
        texts.add(card.text);
      }
    }
  }
});

test('crown handoff removes private markup on hide, background and Freeze', () => {
  const listeners = {};
  const controls = { '#royalCount': { value: '2' }, '#royalCap': { value: 'light' },
    '#royalNames': {}, '#royalA': { value: '1' }, '#royalB': { value: '2' }, button: {} };
  const root = {
    querySelector: key => controls[key],
    querySelectorAll(key) {
      if (key === 'input') return [{ value: '甲' }, { value: '乙' }];
      this.buttons = Array.from(this.innerHTML.matchAll(/data-action="(\w+)"/g),
        ([, action]) => ({ dataset: { action, id: 'light0' }, isConnected: true }));
      return this.buttons;
    }
  };
  const elements = { royalLocal: root, royalFreeze: {}, royalPause: { showModal() {} } };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    document: { getElementById: id => elements[id], addEventListener() {} },
    window: { addEventListener(event, fn) { listeners[event] = fn; } }
  };
  for (const script of ['party-roles', 'party-freeze', 'crown', 'renderers/crown']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  const click = action => root.buttons.find(btn => btn.dataset.action === action).onclick();
  controls.button.onclick();
  for (const label of ['甲', '乙']) {
    assert.ok(root.innerHTML.includes(label + ' · 恋人'));
    assert.doesNotMatch(root.innerHTML, /仅自己可见|你是国王|\d 号/);
    click('show');
    assert.match(root.innerHTML, /仅自己可见/);
    listeners.blur();
    assert.doesNotMatch(root.innerHTML, /仅自己可见/);
    click('show');
    elements.royalFreeze.onclick();
    assert.equal(root.innerHTML, '');
    elements.royalPause.onclose();
    assert.match(root.innerHTML, /本人确认/);
    click('show');
    click('hide');
  }
  assert.match(root.innerHTML, /抽到王冠的人/);
  click('show');
  assert.doesNotMatch(root.innerHTML, /恋人甲|恋人乙/);
  click('issue');
  assert.match(root.innerHTML, /揭晓时刻/);
  assert.match(root.innerHTML, /恋人甲/);
  click('complete');
  click('next');
  assert.match(root.innerHTML, /第 2 轮/);
  click('skip');
  assert.match(root.innerHTML, /第 2 轮已跳过/);
  assert.match(root.innerHTML, /第 3 轮/);
});

test('crown preserves typed player names across count changes and clarifies single-click completion', () => {
  let inputs = [];
  const namesBox = {
    set innerHTML(html) {
      this.html = html;
      inputs = [...html.matchAll(/value="([^"]*)"/g)].map(([, value]) => ({ value }));
    },
    get innerHTML() { return this.html; },
  };
  const controls = { '#royalCount': { value: '2' }, '#royalCap': { value: 'light' }, '#royalNames': namesBox, button: {} };
  const root = {
    querySelector: key => controls[key],
    querySelectorAll: key => key === '#royalNames input' ? inputs : [],
  };
  const elements = { royalLocal: root, royalFreeze: {}, royalPause: { showModal() {} } };
  const context = {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    document: { getElementById: id => elements[id], addEventListener() {} },
    window: { addEventListener() {} },
  };
  for (const script of ['party-roles', 'party-freeze', 'crown', 'renderers/crown']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  inputs[0].value = '小林';
  inputs[1].value = '小叶';
  controls['#royalCount'].value = '3';
  controls['#royalCount'].onchange();
  assert.equal(inputs.length, 3);
  assert.deepEqual(inputs.map(i => i.value), ['小林', '小叶', '']);
  inputs[2].value = '小周';
  controls['#royalCount'].value = '4';
  controls['#royalCount'].onchange();
  assert.deepEqual(inputs.map(i => i.value), ['小林', '小叶', '小周', '']);
  controls['#royalCount'].value = '2';
  controls['#royalCount'].onchange();
  assert.deepEqual(inputs.map(i => i.value), ['小林', '小叶']);
  controls['#royalCount'].value = '3';
  controls['#royalCount'].onchange();
  assert.deepEqual(inputs.map(i => i.value), ['小林', '小叶', '小周']);

  // Online execute phase explains in-person confirmation and avoids implying dual-device clicks.
  const onlineWin = {};
  const onlineRoot = { querySelector: () => null, querySelectorAll: () => [] };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/crown'), 'utf8'), {
    PartyUI: { avatarLabel: (seat, name, label) => label },
    Crown: require('../public/js/crown'),
    document: { getElementById: () => null },
    window: onlineWin,
  });
  const renderer = onlineWin.gameRenderers.get('crown');
  renderer.render({
    roles: ['恋人甲', '恋人乙'], cap: 'light', phase: 'execute', round: 1, revision: 1, skippedRounds: [],
    command: { level: 'light', targets: [1, 2], text: '1号与2号互动' },
    mine: { crowned: false, number: 1 },
  }, onlineRoot);
  assert.match(onlineRoot.innerHTML, /任一被点中者点击即可结束本轮/);
  assert.match(onlineRoot.innerHTML, /确认本轮完成/);
  assert.doesNotMatch(onlineRoot.innerHTML, /双方确认完成/);
});

test('ready progress denominator follows selected room count for crown and other party rooms', () => {
  const source = fs.readFileSync('public/js/room-client.js', 'utf8');
  const counts = source.slice(source.indexOf('function countsAsReady('), source.indexOf('function updateWaitingRoom('));
  const progress = source.slice(source.indexOf('function syncReadyProgress('), source.indexOf('var startPending'));
  const box = { classList: { toggle() {} }, style: {}, querySelector() { return this; } };
  for (const game of ['crown', 'partyludo', 'pairquiz']) {
    const context = {
      game,
      players: [{ isHost: true }],
      document: { getElementById: () => box },
      _t: () => '%a/%b',
    };
    const sync = vm.runInNewContext(counts + progress + 'syncReadyProgress', context);
    sync(4);
    assert.equal(box.hidden, false);
    assert.equal(box.textContent, '1/4');
    context.players.push({ isHost: false, ready: true });
    sync(3);
    assert.equal(box.textContent, '2/3');
  }
});
