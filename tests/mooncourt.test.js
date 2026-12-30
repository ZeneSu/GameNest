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
  for (const file of ['party/mooncourt', 'mooncourt/court', 'mooncourt/court-hd', 'mooncourt/court-mobile', 'mooncourt/palace-room', ...Array.from({ length: 9 }, (_, i) =>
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
    assert.deepEqual(views[king].state.customModes, ['roles', 'opposite', 'rest', 'all']);
    assert.equal(views[1 - king].state.customModes, undefined);
    const tokens = [created.resumeToken, joined.resumeToken];
    const draft = { action: 'custom', revision: views[king].state.revision, mode: 'all', title: '暗号', text: '{全员} 拍手' };
    await request([host, guest][king], 'game_move', draft, 'game_state');
    const error = await request(third, 'join_room', { roomId, resumeToken: 'expired' }, 'error');
    assert.doesNotMatch(JSON.stringify(error), /暗号|拍手/);
    const resumed = await request(third, 'join_room', { roomId, resumeToken: tokens[1 - king] }, 'room_joined');
    assert.doesNotMatch(JSON.stringify(resumed), /暗号|拍手|"hand"|"library"|"sex"/);
    const royalSocket = await connect();
    const royal = await request(royalSocket, 'join_room', { roomId, resumeToken: tokens[king] }, 'room_joined');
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

    const disconnect = receive(royalSocket, 'player_left');
    third.terminate();
    const gone = (await disconnect).players.find(p => p.index === 1 - king);
    assert.equal(gone.connected, false);
    assert.ok(gone.rejoinMs > 0 && gone.rejoinMs <= 120000);
    const returning = await connect();
    const recovered = await request(returning, 'join_room', { roomId, resumeToken: tokens[1 - king] }, 'room_joined');
    assert.equal(recovered.players.find(p => p.index === 1 - king).connected, true);
    assert.equal(recovered.state.card, undefined);
    const ending = receive(royalSocket, 'game_state', 'ended');
    await request(returning, 'leave_room', {}, 'left_room');
    const ended = (await ending).state;
    assert.deepEqual(ended.endReason, { seat: 1 - king, kind: 'player_left' });
    assert.equal(ended.card, undefined);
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
      location: { search: '?room=123456' },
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
    assert.match(elements.board.innerHTML, /palace-room\.webp/);
    assert.match(elements.board.innerHTML, /class="royal-dock"/);
    assert.doesNotMatch(elements.board.innerHTML, /<aside/); // no permanent side rail
    if (shared) assert.doesNotMatch(elements.board.innerHTML, /panel-invite/);
    else assert.match(elements.board.innerHTML, /panel-invite/);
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
    assert.doesNotMatch(elements.board.innerHTML, /颁布敕令/);
    elements.board.onclick({ target: { closest: () => ({ dataset: { action: 'show' } }) } });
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

test('seating picker previews a selected character and submits only editable seats without losing the profile', () => {
  const source = ['mooncourt-seats', 'renderers/mooncourt']
    .map(file => readFileSync('public/js/' + file + '.js', 'utf8')).join('\n');
  const page = readFileSync('public/mooncourt.html', 'utf8');
  assert.doesNotMatch(page, /type=["']file|avatar-file/);
  for (const shared of [true, false]) {
    const mySeat = shared ? 0 : 1;
    const elements = { board: { querySelector: () => ({ focus() {} }) }, status: {}, freeze: {}, leave: {},
      'avatar-title': {}, 'avatar-choices': {}, 'avatar-picker': {
        addEventListener(_, fn) { this.pick = fn; }, showModal() { this.open = true; },
        close() { this.open = false; }, querySelector: () => ({ focus() {} })
      } };
    let ws, sent;
    runInNewContext(source, { window: { innerWidth: 1200, addEventListener() {} },
      document: { getElementById: id => elements[id], addEventListener() {} },
      localStorage: { getItem: () => '1' }, sessionStorage: { getItem: () => 'token', setItem() {} },
      location: { search: '?room=123456' }, history: { replaceState() {} }, URLSearchParams, clearTimeout,
      PartyMode: { readMode: () => 'couple' }, PartyUI: { enterRoom() {}, end() {}, syncBoardSwitch() {} },
      WebSocket: class { static OPEN = 1; constructor() { this.readyState = 1; ws = this; } send(raw) { sent = JSON.parse(raw); } }
    });
    const state = game.createState();
    state._options = { shared, mode: 'couple' };
    game.initGame(state, 2);
    if (!shared) move(state, 'setup', { profiles: [profile(0)] });
    const receive = msg => ws.onmessage({ data: JSON.stringify(msg) });
    receive({ type: 'room_joined', roomId: '123456', playerIndex: mySeat, mode: 'couple',
      players: [{ index: mySeat, connected: true }], options: { shared }, state: game.playerView(state, mySeat) });
    const i = 1;
    const board = elements.board, picker = elements['avatar-picker'];
    const action = (action, seat) => board.onclick({ target: { closest: () => ({ dataset: { action, seat } }) } });
    const change = (value, tag) => ({ target: { value, dataset: {}, matches: s => s === tag,
      closest: () => ({ dataset: { seat: i } }) } });
    board.oninput(change('云杉', 'input'));
    board.onchange(change('f', 'select'));
    action('avatar', i);
    assert.equal(picker.open, true);
    assert.equal((elements['avatar-choices'].innerHTML.match(/data-choice=/g) || []).length, 9);
    picker.pick({ target: { closest: () => ({ dataset: { choice: '7' } }) } });
    assert.equal(picker.open, false);
    assert.match(board.innerHTML, /seat-7\.webp/);
    assert.match(board.innerHTML, /value="云杉"/);
    assert.match(board.innerHTML, /value="f" selected/);
    action('setup');
    assert.equal(sent.type, 'game_move');
    assert.equal(sent.data.profiles.length, shared ? 2 : 1);
    assert.deepEqual(sent.data.profiles.at(-1), { name: '云杉', sex: 'f', avatar: 7 });
    move(state, 'setup', { profiles: sent.data.profiles });
    assert.equal(game.playerView(state, mySeat).players[i].avatar, 7);
  }
});

test('wide seats leave a horizontal gutter and front/back rows have separate height budgets', () => {
  const source = readFileSync('public/js/mooncourt-seats.js', 'utf8');
  const seats = runInNewContext(source + '\nMoonSeats;');
  for (const narrow of [false, true]) {
    for (let count = 2; count <= 14; count++) {
      const points = Array.from({ length: count }, (_, i) => seats.seatPoint(i, count, narrow));
      for (const point of points) {
        assert.ok(point.left - point.maxWidth/2 >= 0 && point.left + point.maxWidth/2 <= 100);
        const hand = seats.handPoint(point, narrow);
        assert.equal(hand.left, point.left);
        assert.ok(hand.top < point.top);
      }
      for (const row of ['single', 'back', 'front']) {
        const same = points.filter(p => p.row === row).sort((a,b) => a.left-b.left);
        for (let i = 1; i < same.length; i++) {
          const gap = same[i].left - same[i-1].left;
          assert.ok(gap - (same[i].maxWidth + same[i-1].maxWidth)/2 > 0, row + ' ' + count);
        }
      }
      const back = points.filter(p => p.row === 'back');
      const front = points.filter(p => p.row === 'front');
      if (back.length && front.length) {
        assert.ok(Math.min(...front.map(p => p.top - p.maxHeight)) > Math.max(...back.map(p => p.top)));
      }
    }
  }
});

test('crowded phones use one accessible scroll region without dropping seats, and reveal the public king', () => {
  let socket, html = '', gallery = null, revealedSeat = null;
  const board = {
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      gallery = value.includes('class="court-pan"') ? {
        scrollLeft: 0, scrollWidth: 1000, clientWidth: 390,
        querySelector: selector => ({ scrollIntoView() { revealedSeat = selector; } })
      } : null;
    },
    querySelector(selector) { return selector === '.court-pan' ? gallery : null; }
  };
  const elements = { board, status: {}, freeze: {}, leave: {} };
  const source = ['mooncourt-seats', 'renderers/mooncourt']
    .map(file => readFileSync('public/js/' + file + '.js', 'utf8')).join('\n');
  const window = { innerWidth: 390, addEventListener() {} };
  runInNewContext(source, {
    window, document: { getElementById: id => elements[id], addEventListener() {} },
    localStorage: { getItem: () => '1' }, sessionStorage: { getItem: () => 'token', setItem() {} },
    location: { search: '?room=123456' }, history: { replaceState() {} }, URLSearchParams, clearTimeout,
    WebSocket: class { constructor() { socket = this; } }, PartyMode: { readMode: () => 'swap' },
    PartyUI: { enterRoom() {}, end() {}, syncBoardSwitch() {} }
  });
  const receive = msg => socket.onmessage({ data: JSON.stringify(msg) });
  const options = count => ({ shared: true, count });
  receive({ type: 'room_joined', mode: 'swap', roomId: '123456', playerIndex: 0,
    options: options(4), phase: 'lobby', players: [{ index: 0, connected: true, isHost: true, name: 'Guest' }] });
  assert.equal(gallery, null); // Preserve the original four-seat phone scene.
  for (const count of [7, 14]) {
    receive({ type: 'room_update', options: options(count) });
    assert.ok(gallery);
    assert.match(html, /aria-label="宫殿座位，可左右滑动查看" tabindex="0"/);
    assert.equal((html.match(/data-guest=/g) || []).length, count);
    assert.match(html, /class="pan-stage"/);
    assert.match(html, /palace-room\.webp/);
    assert.match(html, /class="royal-dock"/);
  }
  gallery.scrollLeft = 300;
  receive({ type: 'room_update', options: options(14) });
  assert.equal(gallery.scrollLeft, 300);
  const state = table(14, { shared: true });
  const update = () => receive({ type: 'game_state', state: game.playerView(state, 0) });
  update();
  move(state, 'deal'); update();
  assert.equal((html.match(/class="court-card is-flying/g) || []).length, 14);
  assert.doesNotMatch(html, /class="court-card is-flying is-royal/);
  game.advance(state); update();
  assert.equal(revealedSeat, `[data-guest="${state.king}"]`);
  assert.equal((html.match(/data-guest=/g) || []).length, 14);
  window.innerWidth = 1440;
  update();
  assert.equal(gallery, null); // The desktop keeps its original two arcs.
  assert.match(html, /class="guest.*is-back/);
});

test('local custom decree draft survives layout and concealment, but never leaks to another round', () => {
  const elements = { board: {}, status: {}, freeze: {}, leave: {} };
  const listeners = {};
  let socket;
  const source = ['mooncourt-seats', 'renderers/mooncourt']
    .map(file => readFileSync('public/js/' + file + '.js', 'utf8')).join('\n');
  runInNewContext(source, {
    window: { innerWidth: 1440, addEventListener(k, fn) { listeners[k] = fn; },
      matchMedia() { return { addEventListener(k, fn) { listeners.resize = fn; } }; } },
    document: { getElementById: key => elements[key], addEventListener() {} },
    localStorage: { getItem: () => '1' }, sessionStorage: { getItem: () => 'token', setItem() {} },
    location: { search: '?room=123456' }, history: { replaceState() {} }, URLSearchParams, clearTimeout,
    WebSocket: class { constructor() { socket = this; } },
    PartyMode: { readMode: () => 'couple' },
    PartyUI: { enterRoom() {}, end() {}, syncBoardSwitch() {} }
  });
  const state = table(2, { shared: true });
  deal(state); move(state, 'accept');
  const receive = msg => socket.onmessage({ data: JSON.stringify(msg) });
  const update = () => receive({ type: 'game_state', state: game.playerView(state, 0) });
  receive({ type: 'room_joined', mode: 'couple', roomId: '123456', playerIndex: 0,
    options: { shared: true, count: 2 }, players: [{ index: 0, connected: true, isHost: true }],
    state: game.playerView(state, 0) });
  const type = (id, value) => elements.board.oninput({ target: { id, value, closest: () => null } });
  type('custom-mode', 'all'); type('title', '私密草稿'); type('text', '{全员} 拍手 <测试>');
  listeners.resize();
  assert.match(elements.board.innerHTML, /value="私密草稿"/);
  assert.match(elements.board.innerHTML, /拍手 &lt;测试&gt;/);
  assert.match(elements.board.innerHTML, /value="all" selected/);
  listeners.blur();
  assert.doesNotMatch(elements.board.innerHTML, /私密草稿|拍手/);
  update(); // incoming private state must not reveal the covered draft
  assert.doesNotMatch(elements.board.innerHTML, /私密草稿|拍手/);
  elements.board.onclick({ target: { closest: () => ({ dataset: { action: 'show' } }) } });
  assert.match(elements.board.innerHTML, /私密草稿/);
  move(state, 'freeze'); update();
  assert.doesNotMatch(elements.board.innerHTML, /私密草稿/);
  move(state, 'resume'); update(); move(state, 'accept'); update();
  assert.match(elements.board.innerHTML, /私密草稿/);
  move(state, 'choose', { id: state.hand[0].id }); update();
  move(state, 'back'); update();
  assert.match(elements.board.innerHTML, /私密草稿/);
  move(state, 'choose', { id: state.hand[0].id }); update();
  move(state, 'publish'); update();
  assert.doesNotMatch(elements.board.innerHTML, /私密草稿/);
  while (state.phase === 'drawing') game.advance(state);
  move(state, 'complete'); update();
  deal(state); move(state, 'accept'); update();
  assert.doesNotMatch(elements.board.innerHTML, /私密草稿|拍手 &lt;测试&gt;/);
});

test('expired and departed seats end the game with a public reason but no private hand', () => {
  for (const gaveUp of [false, true]) {
    const state = table(4);
    deal(state);
    const departed = (state.king + 1) % state.players.length;
    game.onPlayerLeft(state, departed, gaveUp);
    for (const seat of [0, 1, 2, 3]) {
      const view = game.playerView(state, seat);
      assert.equal(view.phase, 'ended');
      assert.deepEqual(view.endReason, { seat: departed, kind: gaveUp ? 'player_left' : 'reconnect_expired' });
      assert.equal(view.hand, undefined);
      assert.equal(view.card, undefined);
    }
  }
  const state = table(2);
  move(state, 'end');
  assert.equal(game.playerView(state, 0).endReason, undefined);
});

test('single replacement King game uses the original lobby cover and board link', () => {
  const ctx = { window: {} };
  runInNewContext(readFileSync('public/js/game-catalog.js', 'utf8'), ctx);
  const catalog = ctx.window.gameCatalog;
  assert.equal(catalog.byId('crown'), null);
  assert.equal(catalog.byId('mooncourt').name, '国王游戏');
  assert.equal(catalog.byId('mooncourt').cover, '/assets/party/crown.webp');
  assert.equal(catalog.list().filter(g => g.name === '国王游戏').length, 1);
  const lobby = readFileSync('public/index.html', 'utf8');
  assert.doesNotMatch(lobby, /byId\('crown'\)/);
  assert.equal((lobby.match(/byId\('mooncourt'\)/g) || []).length, 1);
  const switches = readFileSync('public/js/party-ui.js', 'utf8');
  assert.doesNotMatch(switches, /id: 'crown'/);
  assert.match(switches, /id: 'mooncourt', name: '国王游戏'/);
  assert.match(readFileSync('public/mooncourt.html', 'utf8'), /<title>国王游戏/);
});

test('custom decree template options reflect this table without exposing seat preferences', () => {
  const source = ['mooncourt-seats', 'renderers/mooncourt']
    .map(file => readFileSync('public/js/' + file + '.js', 'utf8')).join('\n');
  const custom = { mode: 'opposite', title: '测试敕令', text: '{A} 和 {B} 拍手' };
  for (const shared of [false, true]) {
    for (const [mode, sexes, opposite] of [
      ['couple', ['any', 'any'], false],
      ['couple', ['m', 'm'], false],
      ['couple', ['m', 'any'], false],
      ['couple', ['m', 'f'], true],
      ['swap', ['any', 'f', 'f'], false],
      ['swap', ['any', 'm', 'f'], true],
    ]) {
      const state = game.createState();
      state._options = { shared, mode };
      game.initGame(state, sexes.length);
      const profiles = sexes.map((sex, i) => ({ ...profile(i), sex }));
      if (shared) move(state, 'setup', { profiles });
      else for (const p of profiles) move(state, 'setup', { profiles: [p] });
      deal(state);
      if (shared) move(state, 'accept');
      const seat = game.getCurrentActor(state);
      if (!opposite) reject(state, 'custom', custom);

      const elements = { board: {}, status: {}, freeze: {}, leave: {} };
      let socket;
      runInNewContext(source, {
        window: { innerWidth: shared ? 375 : 1440, addEventListener() {} },
        document: { getElementById: key => elements[key], addEventListener() {} },
        localStorage: { getItem: () => '1' }, sessionStorage: { getItem: () => 'token', setItem() {} },
        location: { search: '?room=123456' }, history: { replaceState() {} }, URLSearchParams, clearTimeout,
        WebSocket: class { constructor() { socket = this; } },
        PartyMode: { readMode: () => mode },
        PartyUI: { enterRoom() {}, end() {}, syncBoardSwitch() {} },
      });
      const snapshot = game.playerView(state, seat);
      socket.onmessage({ data: JSON.stringify({ type: 'room_joined', roomId: '123456', playerIndex: seat,
        mode, players: [{ index: seat, connected: true }], options: { shared }, state: snapshot }) });
      const html = elements.board.innerHTML;
      const option = value => html.match(new RegExp('<option value="' + value + '"[^>]*>[^<]*</option>'))?.[0];
      assert.equal(/disabled/.test(option('opposite')), !opposite, JSON.stringify({ shared, mode, sexes }));
      assert.equal(html.includes('异性对席需要'), !opposite);
      for (const value of ['roles', 'rest', 'all']) {
        assert.ok(option(value) && !option(value).includes('disabled'));
      }
      assert.equal(snapshot.customModes.includes('opposite'), opposite);
      assert.doesNotMatch(JSON.stringify(snapshot.players), /"sex"/);
      if (!shared) {
        const other = game.playerView(state, (seat + 1) % sexes.length);
        assert.equal(other.customModes, undefined);
      }
      if (opposite) {
        move(state, 'custom', custom);
        assert.equal(state.phase, 'confirm');
      }
    }
  }
});
