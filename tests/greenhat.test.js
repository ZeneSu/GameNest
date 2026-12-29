const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const game = require('../games/greenhat');
const cards = require('../games/greenhat-cards');
const PartyMode = require('../public/js/party-mode');

const limits = { level: 3, blocked: [] };
const consent = { ...limits, adult: true, voluntary: true };

function packet(s, action, extra = {}) {
  return { session: s.session, revision: s.revision, action, ...extra };
}

function move(s, seat, action, extra) {
  assert.equal(game.handleMove(packet(s, action, extra), s, seat, seat === 0), null);
}

function reject(s, seat, action, extra) {
  const before = JSON.stringify(s);
  assert.equal(game.handleMove(packet(s, action, extra), s, seat, seat === 0), 'g_invalid_action');
  assert.equal(JSON.stringify(s), before);
}

function table(room = limits, first = consent, second = consent) {
  const s = game.createState();
  move(s, 0, 'configure', room);
  move(s, 0, 'agree', first);
  move(s, 1, 'agree', second);
  assert.equal(s.phase, 'desire');
  return s;
}

function scene(s) {
  const tested = (s.round - 1) % 2;
  move(s, tested, 'wish', { choice: '吃醋叫停' });
  move(s, 1 - tested, 'wish', { choice: '明确拒绝' });
  assert.equal(s.phase, 'reply');
  return tested;
}

function resolve(s, reply, reaction) {
  const tested = scene(s);
  move(s, tested, 'reply', { choice: reply });
  move(s, 1 - tested, 'react', { choice: reaction });
}

test('房主设置、成年自愿与双人就绪自动开局校验', () => {
  const s = game.createState();
  reject(s, 1, 'configure', limits);
  reject(s, 0, 'configure', { level: 4, blocked: [] });
  reject(s, 0, 'configure', { level: 1, blocked: ['未知'] });
  reject(s, 0, 'configure', { ...limits, adult: false, voluntary: true });
  move(s, 0, 'configure', limits);
  reject(s, 0, 'agree', { ...consent, adult: false });
  reject(s, 1, 'agree', { ...consent, voluntary: false });
  move(s, 1, 'agree', consent);
  reject(s, 0, 'start');
  // When partner is offline (together=false), second agree waits in lobby until start is called.
  assert.equal(game.handleMove(packet(s, 'agree', consent), s, 0, true, false), null);
  assert.equal(s.phase, 'lobby');
  reject(s, 1, 'start');
  assert.ok(game.handleMove(packet(s, 'start'), s, 0, true, false));
  move(s, 0, 'configure', { ...limits, level: 1 });
  assert.deepEqual(s.consent, [null, null]);
  // Host configure with adult+voluntary records host consent immediately; second agree auto-starts.
  move(s, 0, 'configure', { ...limits, adult: true, voluntary: true });
  assert.deepEqual(s.consent.map(Boolean), [true, false]);
  move(s, 1, 'agree', consent);
  assert.equal(s.phase, 'desire');
  assert.equal(s.round, 1);
});

test('阶段与操作者、选项、心愿隐藏和重复提交', () => {
  const s = table();
  reject(s, 2, 'skip');
  reject(s, 0, 'reply', { choice: '明确拒绝' });
  reject(s, 0, 'wish', { choice: '明确拒绝' });
  reject(s, 0, 'wish', { choice: '反客为主', scores: [100, 100, 100] });
  move(s, 0, 'wish', { choice: '反客为主' });
  reject(s, 0, 'wish', { choice: '吃醋叫停' });
  assert.equal(game.playerView(s, 0).chosen, true);
  assert.equal(game.playerView(s, 1).chosen, false);
  move(s, 1, 'wish', { choice: '顺势推进' });
  assert.equal(s.phase, 'reply');
  reject(s, 1, 'reply', { choice: '明确拒绝' });
  move(s, 0, 'reply', { choice: '顺势推进' });
  for (const seat of [0, 1, -1]) {
    const view = game.playerView(s, seat);
    for (const key of ['consent', 'wishes', 'decks']) assert.ok(!(key in view));
    assert.deepEqual(view.history, []);
  }
  reject(s, 0, 'react', { choice: '反客为主' });
  reject(s, 1, 'react', { choice: '未知' });
  move(s, 1, 'react', { choice: '反客为主' });
  assert.deepEqual(s.history[0].hits, [true, true]);
  assert.deepEqual(s.scores, [27, 34, 58]);
  move(s, 0, 'skip');
  reject(s, 0, 'done');
  move(s, 1, 'done');
  assert.equal(s.round, 2);
  assert.equal(scene(s), 1);
  reject(s, 0, 'reply', { choice: '明确拒绝' });
});

test('强度取最低值，禁区取并集，牌库用完前不重复', () => {
  const s = table({ level: 3, blocked: ['独处'] }, { ...consent, level: 2, blocked: ['旧情'] },
    { ...consent, blocked: ['昵称', '公开示好'] });
  assert.equal(s.level, 2);
  assert.equal(cards.scenes.length, 36);
  assert.equal(cards.tasks.length, 24);
  for (const deck of Object.values(s.decks)) {
    assert.ok(deck.pool.every(card => card.level <= 2 && !card.tags.length));
  }
  const scenes = new Set();
  const tasks = new Set();
  for (let i = 0; i < 10; i++) {
    resolve(s, '暧昧拉扯', '默许观察');
    scenes.add(s.scene);
    if (i < 8) tasks.add(s.task);
    assert.ok(s.task);
    move(s, 0, 'done');
    move(s, 1, 'skip');
  }
  assert.equal(scenes.size, 10);
  assert.equal(tasks.size, 8);
  assert.equal(s.outcome, '心动失控');
  assert.deepEqual(s.scores, [60, 80, 70]);
});

test('矩阵、未命中无罚、上下限与三种提前结局', () => {
  for (const [before, reply, reaction, after, outcome] of [
    [[99, 1, 1], '顺势推进', '吃醋叫停', [100, 5, 0], '嫉妒爆表'],
    [[0, 99, 1], '顺势推进', '主动放行', [6, 100, 3], '心动失控'],
    [[1, 0, 99], '明确拒绝', '默许观察', [0, 3, 100], '信任升温']
  ]) {
    const s = table();
    s.scores = before;
    resolve(s, reply, reaction);
    assert.deepEqual(s.scores, after);
    assert.equal(s.outcome, outcome);
    assert.equal(s.phase, 'ending');
    assert.equal(s.task, null);
    assert.deepEqual(s.history[0].delta, after.map((v, i) => v - before[i]));
  }
});

test('跳过零变化，旧请求不会跳过下一轮，重开重新确认', () => {
  const s = table();
  const old = packet(s, 'skip');
  move(s, 1, 'skip');
  assert.ok(game.handleMove(old, s, 1));
  while (s.phase !== 'ending') move(s, 0, 'skip');
  assert.equal(s.history.length, 10);
  assert.equal(s.outcome, '默契守界');
  assert.deepEqual(s.scores, [20, 20, 50]);
  reject(s, 1, 'restart');
  move(s, 0, 'restart');
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.history, []);
  assert.equal(s.round, 0);
  assert.notEqual(s.session, old.session);
  reject(s, 0, 'start');
});

test('安全词优先于跨阶段结算，清空记录和私密状态，不能跨局重放', () => {
  const s = table();
  const stop = packet(s, 'stop');
  s.scores[0] = 99;
  resolve(s, '顺势推进', '吃醋叫停');
  assert.equal(game.handleMove(stop, s, 1), null);
  assert.equal(s.outcome, '已安全停止');
  assert.deepEqual(s.history, []);
  assert.deepEqual(s.decks, {});
  assert.deepEqual(s.wishes, [null, null]);
  assert.deepEqual(s.consent, [null, null]);
  move(s, 0, 'restart');
  assert.ok(game.handleMove(stop, s, 1));
});

test('同屏仅私选心愿传机，公开阶段免传机且一键结算', () => {
  const s = game.createState(true);
  move(s, 0, 'configure', { ...limits, adult: true, voluntary: true });
  assert.equal(s.handoff, false);
  assert.equal(s.currentPlayer, 1);
  move(s, 0, 'agree', consent);
  assert.equal(s.phase, 'desire');
  assert.equal(s.handoff, true);
  reject(s, 0, 'wish', { choice: '主动放行' });
  move(s, 0, 'accept');
  move(s, 0, 'wish', { choice: '主动放行' });
  assert.equal(s.handoff, true);
  assert.equal(s.currentPlayer, 1);
  assert.equal(game.playerView(s, 0).chosen, false);
  reject(s, 0, 'wish', { choice: '明确拒绝' });
  reject(s, 1, 'accept');
  move(s, 0, 'accept');
  move(s, 0, 'wish', { choice: '明确拒绝' });
  // Directly enters reply without handoff mask or read step
  assert.equal(s.phase, 'reply');
  assert.equal(s.handoff, false);
  move(s, 0, 'reply', { choice: '明确拒绝' });
  assert.equal(s.phase, 'reaction');
  assert.equal(s.handoff, false);
  move(s, 0, 'react', { choice: '主动放行' });
  assert.equal(s.phase, 'settle');
  assert.equal(s.handoff, false);
  // 1-tap settle advances directly to round 2
  move(s, 0, 'done');
  assert.equal(s.round, 2);
  assert.equal(s.phase, 'desire');
  assert.equal(s.handoff, true);
  move(s, 0, 'stop');
  assert.equal(s.phase, 'ending');
});

test('全局安全暂停遮蔽双方，仅发起人能继续，任一方可立即停止', () => {
  const s = table();
  scene(s);
  move(s, 1, 'freeze');
  for (const seat of [0, 1]) {
    const view = game.playerView(s, seat);
    assert.equal(view.phase, 'frozen');
    assert.equal(view.canResume, seat === 1);
    assert.equal(view.scene, undefined);
    reject(s, seat, 'skip');
  }
  reject(s, 0, 'resume');
  move(s, 1, 'resume');
  move(s, 0, 'reply', { choice: '明确拒绝' });
  move(s, 0, 'freeze');
  move(s, 1, 'stop');
  assert.equal(s.outcome, '已安全停止');
  assert.equal(s.frozenBy, null);
});

test('greenhat renderer UI structure, tabletop board styles, and multiplayer clean naming', () => {
  const rendererPath = path.join(__dirname, '..', 'public/js/renderers/greenhat.js');
  const cssPath = path.join(__dirname, '..', 'public/css/desireauction.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  function renderMode(mode, inPlay = false) {
    let socketInst = null;
    class FakeWS {
      constructor() { this.readyState = 1; socketInst = this; }
      send() {}
      close() {}
    }
    FakeWS.OPEN = 1;
    FakeWS.CONNECTING = 0;

    const board = {
      innerHTML: '',
      dataset: {},
      querySelector: () => null,
      querySelectorAll: () => [],
      replaceChildren() { this.innerHTML = ''; },
    };
    const noopEl = { hidden: true, textContent: '', onclick: null };
    const ctx = {
      PartyMode,
      PartyUI: { end() {}, notice() {}, syncBoardSwitch() {} },
      AvatarUI: { isId: () => true, html: () => '<i class="av"></i>' },
      showGameTutorial() {},
      closeGameTutorial() {},
      URLSearchParams,
      WebSocket: FakeWS,
      sessionStorage: { getItem: () => 'tok', setItem() {}, removeItem() {} },
      location: { search: `?room=654321&mode=${mode}`, protocol: 'http:', host: 'localhost', pathname: '/greenhat.html', hash: '' },
      history: { state: null, replaceState() {} },
      document: {
        title: '情侣绿帽·心动试探 | 烛光小聚',
        hidden: false,
        getElementById: (id) => ({ board, status: { textContent: '' }, error: { textContent: '' }, freeze: { hidden: true }, stop: { hidden: true }, rules: noopEl, leave: noopEl }[id] || noopEl),
        createElement: () => ({ _t: '', set textContent(v) { this._t = String(v); }, get innerHTML() { return this._t; } }),
        querySelector: () => null,
        addEventListener() {},
      },
      setTimeout() { return 1; },
      clearTimeout() {},
      addEventListener() {},
    };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(rendererPath, 'utf8'), ctx);

    const s = game.createState(false, mode);
    if (inPlay) {
      move(s, 0, 'configure', limits);
      move(s, 0, 'agree', consent);
      move(s, 1, 'agree', consent);
      resolve(s, '暧昧拉扯', '默许观察');
    }
    socketInst.onmessage({
      data: JSON.stringify({
        type: 'room_joined',
        playerIndex: 0,
        mode,
        players: [
          { index: 0, name: '小星', avatar: 'a01', isHost: true, connected: true },
          { index: 1, name: '阿辰', avatar: 'a02', isHost: false, connected: true },
        ],
        state: game.playerView(s, 0),
      }),
    });
    return { html: board.innerHTML, title: ctx.document.title };
  }

  // Multiplayer (swap) mode never leaks 绿帽 or 情侣版 in lobby, play, or title
  const swapLobby = renderMode('swap', false);
  assert.match(swapLobby.html, /心动试探 · 多人模式/);
  assert.doesNotMatch(swapLobby.html, /绿帽|情侣版/);
  assert.doesNotMatch(swapLobby.title, /绿帽|情侣版/);

  const swapPlay = renderMode('swap', true);
  assert.doesNotMatch(swapPlay.html, /绿帽|情侣版/);
  assert.match(swapPlay.html, /class="gh-board-shell"/);
  assert.equal((swapPlay.html.match(/class="gh-track-tile/g) || []).length, 10, '10-step tabletop round track');
  assert.match(swapPlay.html, /gh-track-tile[^"]*is-current/);
  assert.match(swapPlay.html, /class="gh-seats"/);
  assert.equal((swapPlay.html.match(/class="gh-meter-card/g) || []).length, 3, '3 deed-style meter cards');
  assert.match(swapPlay.html, /class="gh-deed-card gh-task-card"/);

  // Couple mode preserves couple heading & task card isolation
  const coupleLobby = renderMode('couple', false);
  assert.match(coupleLobby.html, /心动试探 · 情侣模式/);
  assert.doesNotMatch(coupleLobby.html, /绿帽|情侣版/);

  // desireauction.css preserves existing base rules and adds isolated .gh-* dark & light styles
  assert.match(css, /\.perm-hold-btn\s*\{/);
  assert.match(css, /\.gh-board-shell\s*\{/);
  assert.match(css, /\.gh-track\s*\{/);
  assert.match(css, /\.gh-seat-card\.is-active\s*\{/);
  assert.match(css, /\.gh-meter-card\s*\{/);
  assert.match(css, /:root\[data-theme="light"\] \.gh-track\s*\{/);
});
