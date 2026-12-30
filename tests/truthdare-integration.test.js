const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('not ok - ' + name);
    throw err;
  }
}

test('truthdare is registered in lobby and game shell', () => {
  const catalog = read('public/js/game-catalog.js');
  assert.match(catalog, /truthdare:\s*\{/);
  assert.match(catalog, /'truthdare',/); // registered in the `order` array
  assert.match(read('public/game.html'), /\/js\/renderers\/truthdare\.js/);
  assert.ok(fs.existsSync(path.join(root, 'public/js/renderers/truthdare.js')));
});

test('truthdare has waiting-room options and disables AI', () => {
  const catalog = read('public/js/game-catalog.js');
  assert.match(catalog, /truthdare:\s*\{[\s\S]*?supportsAI:\s*false/);
  const roomClient = read('public/js/room-client.js');
  assert.match(roomClient, /game === 'truthdare'/);
  assert.doesNotMatch(roomClient, /tdIntensity|_tdCollectDecks/);
  assert.match(roomClient, /common:set_intensity/);
});

test('truthdare has a tutorial entry for the game rules button', () => {
  const tutorials = read('public/js/tutorials.js');
  assert.match(tutorials, /truthdare:\s*\{/);
  assert.match(tutorials, /每人每轮只能抽一题/);
  assert.match(tutorials, /自定义牌库/);
});

test('ready progress counts the host only after an explicit ready action', () => {
  const client = read('public/js/room-client.js');
  const counts = client.slice(client.indexOf('function countsAsReady('), client.indexOf('function updateWaitingRoom('));
  const progress = client.slice(client.indexOf('function syncReadyProgress('), client.indexOf('var startPending'));
  const players = [{ isHost: true, ready: false }, { ready: true }];
  const box = { classList: { toggle() {} }, style: {}, querySelector() { return this; } };
  const sync = require('node:vm').runInNewContext(counts + progress + 'syncReadyProgress', {
    game: 'truthdare', players, document: { getElementById: () => box }, _t: () => '%a/%b'
  });
  sync();
  assert.equal(box.textContent, '1/2');
  players[0].ready = true;
  sync();
  assert.equal(box.textContent, '2/2');
});

test('an empty restart snapshot clears the previously rendered question and player', () => {
  const elements = {
    tdCard: {}, tdCardType: {}, tdCardText: {}, tdCardDeck: { insertAdjacentHTML() {} }, tdHistory: {}
  };
  const window = { getPlayerName: () => '小叶' };
  require('node:vm').runInNewContext(read('public/js/renderers/truthdare.js'), {
    window, document: { getElementById: id => elements[id] }, PartyUI: { avatar: () => '' }, setTimeout() {}
  });
  const renderer = window.gameRenderers.get('truthdare');
  const card = { kind: 'truth', text: '上一题', player: 1 };
  renderer.render({ currentCard: card, history: [card] });
  assert.match(elements.tdCardDeck.textContent, /小叶/);
  assert.equal(elements.tdCardText.textContent, card.text);
  renderer.render({ currentCard: null, history: [] });
  assert.equal(elements.tdCard.className, 'td-card');
  assert.equal(elements.tdCardType.textContent, '待翻牌');
  assert.equal(elements.tdCardText.textContent, 'td_card_prompt');
  assert.equal(elements.tdCardDeck.textContent, 'td_card_deck');
  assert.doesNotMatch(elements.tdHistory.innerHTML, /小叶|上一题/);
});

test('online controls lock on draw and keep the departed author in history', () => {
  const moves = [];
  const buttons = [];
  const elements = {
    tdTurn: {}, tdHistory: {},
    tdActions: {
      classList: { toggle() {} },
      replaceChildren() { buttons.length = 0; },
      appendChild(button) { buttons.push(button); }
    }
  };
  const window = {
    gamePlayers: [{ index: 0, name: '小林' }, { index: 1, name: '小叶' }],
    makeGameMove: move => moves.push(move)
  };
  require('node:vm').runInNewContext(read('public/js/renderers/truthdare.js'), {
    window, document: { getElementById: id => elements[id], createElement: () => ({}) },
    _t: key => key === 'td_turn' ? '当前轮到 %s' : key,
    PartyUI: { avatar: () => '' }, setTimeout() {}
  });
  const renderer = window.gameRenderers.get('truthdare');
  const state = { players: 2, currentPlayer: 0, drawCount: 0, history: [] };
  renderer.render(state, null, 1);
  assert.equal(elements.tdTurn.textContent, '当前轮到 小林');
  assert.ok(buttons.every(b => b.disabled));
  renderer.render(state, null, 0);
  buttons[0].onclick();
  buttons[0].onclick();
  assert.equal(moves.length, 1);
  assert.ok(buttons.every(b => b.disabled));
  const card = { player: 0, playerName: '小林', text: '题目', kind: 'truth' };
  renderer.render({ ...state, currentCard: card, drawCount: 1 }, null, 0);
  assert.deepEqual(buttons.map(b => b.textContent), ['td_complete', 'td_skip']);
  window.gamePlayers.shift();
  renderer.render({ ...state, currentPlayer: 1, _absentSeats: [0], _rejoinableSeats: [0], history: [card] }, null, 1);
  assert.equal(elements.tdTurn.textContent, 'td_wait_reconnect');
  assert.ok(buttons.every(b => b.disabled));
  renderer.render({ ...state, currentPlayer: 1, _absentSeats: [0], _rejoinableSeats: [], history: [card] }, null, 1);
  assert.equal(elements.tdTurn.textContent, 'td_wait_insufficient');
  assert.ok(buttons.every(b => b.disabled));
  assert.match(elements.tdHistory.innerHTML, /小林/);
  assert.doesNotMatch(elements.tdHistory.innerHTML, /小叶/);
});

test('leaving notice includes player name and empty nickname input is rejected and restored', () => {
  const client = read('public/js/room-client.js');
  // Verify player_left formatting includes departing player's name (from server or roster diff).
  const fnStart = client.indexOf('function handlePlayerChange(msg, type)');
  const fnEnd = client.indexOf('// Server message type -> handler.', fnStart);
  const fnCode = client.slice(fnStart, fnEnd);
  const notices = [];
  const ctx = {
    players: [{ index: 0, name: '小林' }, { index: 1, name: '小叶' }],
    prevPlayerCount: 2,
    playerIndex: 0,
    roomPhase: 'lobby',
    el: { status: {} },
    notify: msg => notices.push(msg),
    _t: k => k === 'left_room' ? '离开了房间' : k,
    syncHost() {},
    showGame() {},
    updatePlayerBar() {},
    renderGame() {},
    updateWaitingRoom() {},
    isGameFinished() { return false; },
    resetResultWaitState() {},
    hideResultOverlay() {},
  };
  const handlePlayerChange = require('node:vm').runInNewContext(fnCode + '\nhandlePlayerChange', ctx);
  handlePlayerChange({ players: [{ index: 0, name: '小林' }], name: '小叶' }, 'player_left');
  assert.equal(notices[0], '🚪 小叶 离开了房间');

  // Verify server.js broadcastSeatChange attaches departing player's name to player_left.
  const serverSrc = read('server.js');
  const bStart = serverSrc.indexOf('function broadcastSeatChange(');
  const bEnd = serverSrc.indexOf('function armSeatTimer(', bStart);
  const sentRoom = [];
  const broadcastSeatChange = require('node:vm').runInNewContext(
    serverSrc.slice(bStart, bEnd) + '\nbroadcastSeatChange',
    {
      broadcastRoom: (room, payload) => sentRoom.push(payload),
      roomPlayersList: () => [{ index: 0, name: '小林' }],
      roomSpectatorsList: () => [],
      announceAbsentSeats() {},
    }
  );
  broadcastSeatChange({ phase: 'playing' }, { name: '小叶', spectator: false }, false);
  assert.equal(sentRoom[0].type, 'player_left');
  assert.equal(sentRoom[0].name, '小叶');

  // Verify empty / whitespace / stripped nickname validation in waiting room.
  assert.match(client, /名字不能为空，已恢复原昵称/);
  assert.match(client, /ERR_NICKNAME[\s\S]*名字不能为空，请输入有效昵称/);
  const nickStart = client.indexOf('nameInput.onchange = function()');
  const nickEnd = client.indexOf('};', nickStart) + 2;
  const sent = [];
  const saved = [];
  const nickNotices = [];
  const nameInput = { value: '   ' };
  require('node:vm').runInNewContext(client.slice(nickStart, nickEnd), {
    nameInput,
    syncHost: () => ({ name: '小林' }),
    notify: m => nickNotices.push(m),
    send: (t, d) => sent.push([t, d]),
    GNSession: { saveName: v => saved.push(v) },
  });
  nameInput.onchange();
  assert.equal(nameInput.value, '小林');
  assert.equal(sent.length, 0);
  assert.equal(saved.length, 0);
  assert.match(nickNotices[0], /名字不能为空/);

  nameInput.value = ' <> ';
  nameInput.onchange();
  assert.equal(nameInput.value, '小林');
  assert.equal(sent.length, 0);

  nameInput.value = ' 新昵称 ';
  nameInput.onchange();
  assert.equal(nameInput.value, '新昵称');
  assert.deepEqual(sent, [['common:set_nickname', { nickname: '新昵称' }]]);
  assert.deepEqual(saved, ['新昵称']);
});
