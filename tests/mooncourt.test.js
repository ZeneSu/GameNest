'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const WebSocket = require('ws');
const game = require('../games/mooncourt');

function profile(id) {
  return { name: '客人' + id, avatar: id % 9, sex: id % 2 ? 'm' : 'f' };
}

function move(state, action, data = {}, seat = game.getCurrentActor(state)) {
  assert.equal(game.handleMove({ action, revision: state.revision, ...data }, state, seat), null, action);
}

function reject(state, action, data = {}, seat = game.getCurrentActor(state)) {
  const before = JSON.stringify(state);
  assert.equal(game.handleMove({ action, revision: state.revision, ...data }, state, seat), 'g_invalid_action');
  assert.equal(JSON.stringify(state), before);
}

function table(count, options = {}) {
  const state = game.createState();
  state._options = { mode: count === 2 ? 'couple' : 'swap', ...options };
  game.initGame(state, count);
  const profiles = state.players.map(p => profile(p.id));
  if (options.shared) move(state, 'setup', { profiles });
  else for (const p of profiles) move(state, 'setup', { profiles: [p] });
  return state;
}

function deal(state) {
  move(state, 'deal', { king: 99, round: 999, hand: [] });
  assert.equal(game.playerView(state, 0).king, null);
  assert.equal(game.getCurrentActor(state), -1);
  game.advance(state);
  game.advance(state);
}

test('king rotation, chapter weighting and server-only outcomes across all table sizes', () => {
  for (let count = 2; count <= 14; count++) {
    const state = table(count, { level: 1 });
    const kings = new Set();
    for (let round = 1; round <= Math.max(count, 9); round++) {
      deal(state);
      assert.equal(state.round, round);
      assert.equal(state.chapter, Math.min(3, Math.ceil(round / 4)));
      if ([5, 9].includes(round)) move(state, 'accept');
      kings.add(state.king);
      if (round === count) assert.equal(kings.size, count);
      const mine = game.playerView(state, state.king);
      assert.equal(new Set(mine.hand.map(c => c.id)).size, 3);
      assert.ok(mine.hand.every(card => card.tier === 1 && card.minPlayers <= count));
      const other = (state.king + 1) % count;
      const waiting = game.playerView(state, other);
      for (const key of ['hand', 'library', 'bag', 'cast', 'card']) assert.ok(!(key in waiting));
      assert.equal(game.playerView(state, -1), null);
      reject(state, 'choose', { id: mine.hand[0].id }, other);
      reject(state, 'choose', { id: 'not-in-hand' });
      reject(state, 'publish');
      reject(state, 'skip', { revision: state.revision - 1 });
      move(state, 'choose', { id: mine.hand[0].id });
      assert.ok(!game.playerView(state, other).card);
      move(state, 'publish', { cast: { A: ['forged'] } });
      assert.deepEqual(game.playerView(state, other).cast, {});
      reject(state, 'complete');
      while (state.phase === 'drawing') game.advance(state);
      move(state, 'complete', { winner: other, score: 9999, text: 'forged' });
      assert.equal(state.winner, null);
      assert.equal(state.history.at(-1).completed, true);
      assert.doesNotMatch(state.history.at(-1).text, /forged|[{}]/);
    }
  }
});

test('custom choices stay private until publication, with no carryover on skip or cross-table history', () => {
  const state = table(2, { autoDraw: false });
  const second = table(2);
  deal(state);
  const other = 1 - state.king;
  const custom = { title: '私密草稿', text: '{A} 问 {B}', mode: 'roles' };
  reject(state, 'custom', { ...custom, text: '{A}' });
  reject(state, 'custom', { ...custom, title: '第三者' });
  move(state, 'custom', custom);
  assert.doesNotMatch(JSON.stringify(game.playerView(state, other)), /私密草稿|"sex"/);
  move(state, 'skip');
  assert.doesNotMatch(JSON.stringify(game.playerView(state, other)), /私密草稿/);
  deal(state);
  move(state, 'custom', custom);
  move(state, 'publish');
  assert.equal(state.phase, 'ready');
  move(state, 'draw');
  game.advance(state);
  assert.deepEqual(Object.keys(game.playerView(state, other).cast), ['A']);
  game.advance(state);
  move(state, 'complete');
  assert.equal(state.history.at(-1).title, custom.title);
  assert.doesNotMatch(JSON.stringify(game.playerView(second, 0)), /私密草稿/);
});

test('shared screen requires handoff and conceals private choices again after pause and resync', () => {
  const state = table(4, { shared: true });
  deal(state);
  assert.equal(game.playerView(state, 1), null);
  assert.equal(state.phase, 'handoff');
  assert.ok(!game.playerView(state, 0).hand);
  move(state, 'accept');
  const hand = game.playerView(state, 0).hand;
  move(state, 'freeze');
  assert.ok(!game.playerView(state, 0).hand);
  move(state, 'resume');
  assert.equal(state.phase, 'handoff');
  move(state, 'accept');
  assert.deepEqual(game.playerView(state, 0).hand, hand);
  move(state, 'choose', { id: hand[0].id });
  game.conceal(state);
  assert.ok(!game.playerView(state, 0).card);
  move(state, 'accept');
  assert.equal(game.playerView(state, 0).card.id, hand[0].id);
  move(state, 'skip');
  assert.ok(!game.playerView(state, 0).hand);
});

test('direct entry defers to the homepage gate and assets use WebP', () => {
  const source = readFileSync('public/js/renderers/mooncourt.js', 'utf8');
  const page = readFileSync('public/mooncourt.html', 'utf8');
  assert.doesNotMatch(page + source, /21\+|21 岁|AGE_KEY|\.(png|jpg)/);
  let redirect;
  runInNewContext(source, {
    PartyUI: {}, localStorage: { getItem(key) { assert.equal(key, 'gn_adult_confirmed_v1'); } },
    location: { search: '?mode=couple', replace(url) { redirect = url; } }
  });
  assert.equal(redirect, '/?mode=couple');
  for (const file of ['party/mooncourt', 'mooncourt/court', ...Array.from({ length: 9 }, (_, i) =>
    ['mooncourt/face-' + i, 'mooncourt/seat-' + i]).flat()]) {
    assert.equal(readFileSync('public/assets/' + file + '.webp').toString('ascii', 8, 12), 'WEBP');
  }
});

test('live rooms isolate hands on reconnect, reject stale moves and block spectator and cross-room access',
  { timeout: 20000 }, async t => {
    const probe = require('node:net').createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address();
    await new Promise(resolve => probe.close(resolve));
    const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening', () => process.send('ready'))"], {
      env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
    });
    t.after(() => server.kill());
    await once(server, 'message');
    async function connect() {
      const ws = new WebSocket('ws://127.0.0.1:' + port);
      t.after(() => ws.terminate());
      await once(ws, 'open');
      return ws;
    }
    async function receive(ws, expected, phase) {
      for await (const [raw] of on(ws, 'message')) {
        const msg = JSON.parse(raw);
        if (msg.type === 'error') assert.equal(expected, 'error', JSON.stringify(msg));
        if (msg.type === expected && (!phase || msg.state?.phase === phase)) return msg;
      }
    }
    function request(ws, type, data, expected) {
      const result = receive(ws, expected);
      ws.send(JSON.stringify({ type, data }));
      return result;
    }
    const host = await connect();
    const guest = await connect();
    const third = await connect();
    const created = await request(host, 'create_room', { game: 'mooncourt', mode: 'couple' }, 'room_created');
    const { roomId } = created;
    assert.match(roomId, /^\d{6}$/);
    assert.equal(created.maxPlayers, 2);
    const rooms = await (await fetch('http://127.0.0.1:' + port + '/api/rooms')).text();
    assert.ok(!rooms.includes(roomId));
    const joined = await request(guest, 'join_room', { roomId }, 'room_joined');
    assert.equal(joined.state, null);
    await request(third, 'join_room', { roomId }, 'error');
    await request(host, 'start_game', {}, 'error');
    await request(guest, 'player_ready', {}, 'room_update');
    const { state } = await request(host, 'start_game', {}, 'game_started');
    const setup = { action: 'setup', revision: state.revision, profiles: [profile(0)] };
    await request(guest, 'game_move', setup, 'error');
    const next = await request(host, 'game_move', setup, 'game_state');
    await request(host, 'game_move', setup, 'error');
    const waiting = await request(guest, 'game_move', { ...setup, revision: next.state.revision, profiles: [profile(1)] }, 'game_state');
    await request(host, 'game_move', { action: 'deal', revision: waiting.state.revision }, 'game_state');
    const views = await Promise.all([host, guest].map(ws => receive(ws, 'game_state', 'pick')));
    const king = views[0].state.king;
    assert.equal(views[king].state.hand.length, 3);
    assert.equal(views[1 - king].state.hand, undefined);
    const tokens = [created.resumeToken, joined.resumeToken];
    const draft = { action: 'custom', revision: views[king].state.revision, mode: 'all', title: '暗号', text: '{全员} 拍手' };
    await request([host, guest][king], 'game_move', draft, 'game_state');
    const error = await request(third, 'join_room', { roomId, resumeToken: 'expired' }, 'error');
    assert.doesNotMatch(JSON.stringify(error), /暗号|拍手/);
    const resumed = await request(third, 'join_room', { roomId, resumeToken: tokens[1 - king] }, 'room_joined');
    assert.doesNotMatch(JSON.stringify(resumed), /暗号|拍手|"hand"|"library"|"sex"/);
    const royal = await request(await connect(), 'join_room', { roomId, resumeToken: tokens[king] }, 'room_joined');
    assert.equal(royal.state.card.title, '暗号');
    const publicRoom = await request(await connect(), 'create_room', {
      game: 'mooncourt', mode: 'swap', name: 'PrivateName'
    }, 'room_created');
    const listing = await (await fetch('http://127.0.0.1:' + port + '/api/rooms')).json();
    assert.ok(listing.rooms.some(room => room.roomId === publicRoom.roomId));
    assert.doesNotMatch(JSON.stringify(listing), /PrivateName|暗号|拍手|resumeToken/);
    const local = await connect();
    const shared = await request(local, 'create_room', { game: 'mooncourt', shared: true, mode: 'swap' }, 'room_created');
    await request(await connect(), 'join_room', { roomId: shared.roomId, resumeToken: tokens[king] }, 'error');
    await request(await connect(), 'join_room', { roomId: shared.roomId }, 'error');
    await request(local, 'set_option', { key: 'count', value: 14 }, 'room_update');
    const started = await request(local, 'start_game', {}, 'game_started');
    assert.equal(started.state.players.length, 14);
    assert.doesNotMatch(JSON.stringify(started), /暗号|拍手/);
  });

test('board renders online and shared room snapshots and hides private cards on blur', () => {
  for (const shared of [false, true]) {
    const elements = { board: {}, status: {}, freeze: {}, leave: {} };
    const listeners = {};
    let socket;
    const context = {
      window: { innerWidth: shared ? 375 : 1440, addEventListener(key, fn) { listeners[key] = fn; } },
      document: { getElementById: key => elements[key], addEventListener() {} },
      localStorage: { getItem: () => '1' },
      sessionStorage: { getItem: () => 'token', setItem() {} },
      location: { search: shared ? '' : '?room=123456' },
      history: { replaceState() {} },
      URLSearchParams, clearTimeout,
      WebSocket: class { constructor() { socket = this; } },
      PartyMode: { readMode: () => 'couple' },
      PartyUI: { enterRoom() {}, end() {}, syncBoardSwitch() {}, seatLabel: i => String(i) }
    };
    const source = ['mooncourt-seats', 'renderers/mooncourt']
      .map(file => readFileSync('public/js/' + file + '.js', 'utf8')).join('\n');
    runInNewContext(source, context);
    const state = table(2, { shared });
    deal(state);
    const seat = game.getCurrentActor(state);
    const receive = msg => socket.onmessage({ data: JSON.stringify(msg) });
    receive({
      type: 'room_joined', mode: 'couple', roomId: '123456', playerIndex: seat,
      options: { shared, count: 2 }, phase: 'lobby',
      players: [{ index: seat, connected: true, isHost: true, name: 'Guest' }]
    });
    assert.match(elements.status.textContent, shared ? /同屏轮玩/ : /房间 123456 · 我是/);
    assert.match(elements.board.innerHTML, /开始游戏/);
    const update = () => receive({ type: 'game_state', state: game.playerView(state, seat) });
    if (shared) {
      update();
      assert.doesNotMatch(elements.board.innerHTML, /data-action="choose"/);
      move(state, 'accept');
    }
    update();
    assert.match(elements.board.innerHTML, /data-action="choose"/);
    listeners.blur();
    assert.doesNotMatch(elements.board.innerHTML, /data-action="choose"/);
    move(state, 'choose', { id: state.hand[0].id });
    update();
    assert.match(elements.board.innerHTML, /颁布敕令/);
    move(state, 'publish');
    while (state.phase === 'drawing') {
      update();
      game.advance(state);
    }
    update();
    assert.match(elements.board.innerHTML, /data-action="complete"/);
  }
});

test('ending marks every seated view as finished for MCP', () => {
  const state = table(2);
  move(state, 'end');
  for (const seat of [0, 1]) {
    const view = game.playerView(state, seat);
    assert.equal(view.winner, -1);
    assert.equal(view.active, false);
  }
});

test('skipping after publication records only the public text and consumes the decree', () => {
  for (const phase of ['ready', 'drawing']) {
    const state = table(4, { autoDraw: false });
    deal(state);
    const card = state.library.find(card => card.roles.length >= 2);
    move(state, 'library', { id: card.id });
    move(state, 'publish');
    if (phase === 'drawing') {
      move(state, 'draw');
      game.advance(state);
    }
    const publicText = game.playerView(state, 0).text;
    assert.match(publicText, /\{B\}/);
    move(state, 'skip');
    assert.equal(state.history[0].text, publicText);
    assert.equal(state.history[0].title, card.title);
    assert.ok(state.used.includes(card.id));
  }
});

test('MCP waits for the king through both server-timed deal phases', () => {
  const source = readFileSync('mcp/server.js', 'utf8');
  const S = { game: 'mooncourt', phase: 'playing', mySeat: 0 };
  const actorInfo = runInNewContext(source.slice(source.indexOf('const isOver ='), source.indexOf('function snapshot('))
    + '\nactorInfo', { S, gameMod: () => game });
  const state = table(2);
  move(state, 'deal');
  for (const phase of ['dealing', 'revealing']) {
    S.state = game.playerView(state, 0);
    assert.equal(S.state.phase, phase);
    assert.equal(actorInfo().isMyTurn, false);
    game.advance(state);
  }
  S.mySeat = state.king;
  S.state = game.playerView(state, S.mySeat);
  assert.equal(actorInfo().isMyTurn, true);
});

test('refresh can reuse older cards when only the current hand is fresh', () => {
  const state = table(4);
  deal(state);
  const previous = state.hand.map(card => card.id);
  state.used = state.library.map(card => card.id).filter(id => !previous.includes(id));
  move(state, 'refresh');
  assert.equal(state.hand.length, 3);
  assert.ok(state.hand.every(card => !previous.includes(card.id)));
});

test('lobby count filters respect the two-seat couple limit', () => {
  const html = readFileSync('public/index.html', 'utf8');
  const source = html.slice(html.indexOf('function matches(game)'), html.indexOf('function updateSelectionUI()'));
  const context = {
    window: {}, PartyCatalog: { matches: () => true }, searchText: '', activeCategory: '',
    pinyinKeys: () => '', activeCount: 3, activeMode: 'couple'
  };
  const matches = runInNewContext(source + '\nmatches', context);
  const entry = { id: 'mooncourt', players: '2–14 人' };
  assert.equal(matches(entry), false);
  context.activeMode = 'swap';
  assert.equal(matches(entry), true);
  context.activeMode = 'couple';
  context.activeCount = 2;
  assert.equal(matches(entry), true);
});
