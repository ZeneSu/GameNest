const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const game = require('../games/permission');

function table(count = 2, level = 1) {
  const state = game.createState();
  state._options = { level };
  game.initGame(state, count);
  function move(action, seat = state.currentPlayer) {
    assert.equal(game.handleMove({ action, revision: state.revision }, state, seat), null, action);
  }
  function reject(action, seat = state.currentPlayer, revision = state.revision) {
    const before = structuredClone(state);
    assert.equal(game.handleMove({ action, revision }, state, seat), 'g_invalid_action');
    assert.deepEqual(state, before);
  }
  return { state, move, reject };
}

test('60 unique graded instructions, filtered before drawing', () => {
  assert.equal(game.cards.length, 60);
  assert.equal(new Set(game.cards.map(c => c.id)).size, 60);
  assert.equal(new Set(game.cards.map(c => c.text)).size, 60);
  assert.ok(game.cards.every(c => c.id && c.text && [1, 2, 3].includes(c.level)));
  for (const level of [1, 2, 3]) {
    const { state } = table(2, level);
    const eligible = [state.card, ...state.deck];
    assert.equal(eligible.length, 20 * level);
    assert.ok(eligible.every(c => c.level <= level));
  }
});

test('ten complete rounds rotate both roles, draw without replacement and settle ties', () => {
  for (const count of [2, 3, 4]) {
    const { state, move, reject } = table(count);
    const ids = new Set();
    for (let i = 0; i < 10; i++) {
      assert.equal(state.round, i + 1);
      assert.equal(state.applicant, i % count);
      assert.equal(state.authorizer, (i + 1) % count);
      ids.add(state.card.id);
      for (const [phase, action] of [['apply', 'apply'], ['authorize', 'grant'], ['execute', 'execute'], ['report', 'report']]) {
        assert.equal(state.phase, phase);
        assert.equal(state.currentPlayer, phase === 'authorize' ? state.authorizer : state.applicant);
        move(action);
      }
    }
    assert.equal(ids.size, 10);
    assert.equal(state.phase, 'finished');
    assert.deepEqual(state.players.map(p => p.score), { 2: [5, 5], 3: [4, 3, 3], 4: [3, 3, 2, 2] }[count]);
    assert.deepEqual(state.winners, count === 3 ? [0] : [0, 1]);
    reject('freeze', 0);
  }
});

test('denial and skips preserve points and require each phase', () => {
  const { state, move, reject } = table();
  for (const action of ['apply', 'grant', 'execute', 'report']) move(action);
  for (const actions of [['skip', 'ack', 'ack'], ['apply', 'deny', 'ack'],
    ['apply', 'skip', 'ack'], ['apply', 'grant', 'skip']]) {
    for (const action of actions) move(action);
    assert.equal(state.phase, 'report');
    assert.equal(state.card, null);
    reject('execute');
    move('report');
  }
  state.deck = [];
  for (const action of ['apply', 'grant', 'execute', 'skip']) move(action);
  assert.equal(state.phase, 'finished');
  assert.deepEqual(state.players.map(p => p.score), [1, 0]);
});

test('rejects forged phases, actors, repeat submissions and stale revisions', () => {
  const { move, reject, state } = table();
  reject('apply', 1);
  reject('grant');
  reject('freeze', -1);
  const revision = state.revision;
  move('apply');
  reject('apply', 0, revision);
  reject('grant', 1, revision);
  reject('grant', 0);
  reject('report');
  move('grant');
  reject('report');
  reject('execute', 1);
});

test('Freeze masks every view and stops time and moves during all four phases', () => {
  const { move, reject, state } = table(4);
  for (const action of ['apply', 'grant', 'execute', 'report']) {
    const phase = state.phase;
    const card = state.card;
    move('freeze', 3);
    const elapsed = state.pausedAt - state.startedAt;
    for (const seat of [-1, 0, 1, 2, 3]) {
      const view = game.playerView(state, seat);
      assert.equal(view.elapsed, elapsed);
      assert.equal(view.card, null);
      assert.ok(!JSON.stringify(view).includes(card.text));
      assert.equal(view.deck, undefined);
    }
    reject(action);
    reject('freeze', 2);
    reject('resume', 0);
    reject('end', 0);
    move('resume', 3);
    assert.equal(state.phase, phase);
    assert.equal(game.playerView(state, state.currentPlayer).card.id, card.id);
    move(action);
  }
  move('freeze', 0);
  move('end', 0);
  assert.equal(state.phase, 'finished');
  assert.equal(state.players[0].score, 1);
  assert.equal(state.card, null);
});

test('the leave link stays available to both seats during Freeze', () => {
  const fs = require('node:fs');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/permission'), 'utf8');
  const { state, move } = table();
  move('freeze', 0);
  for (const seat of [0, 1]) {
    let confirmLeave;
    const elements = { board: {}, status: {}, freeze: {}, leave: { hidden: false } };
    const sent = [];
    const socket = { readyState: 1, close() {}, send: raw => sent.push(JSON.parse(raw)) };
    require('node:vm').runInNewContext(renderer, {
      PartyUI: { begin: () => true, end() {}, seatLabel: i => (i + 1) + ' 号', dialog(title, hint, accept) { confirmLeave = accept; } },
      document: { getElementById: id => elements[id], addEventListener() {} },
      window: { addEventListener() {} }, location: { search: '?room=123456', replace() {} },
      sessionStorage: { getItem: () => 'token', removeItem() {} },
      WebSocket: class { static OPEN = 1; constructor() { return socket; } },
      URLSearchParams, performance, setInterval() {}
    });
    socket.onmessage({ data: JSON.stringify({
      type: 'room_joined', playerIndex: seat, players: [{ index: 0 }, { index: 1 }],
      state: game.playerView(state, seat)
    }) });
    assert.equal(elements.freeze.disabled, true);
    assert.equal(elements.leave.hidden, false);
    elements.leave.onclick({ preventDefault() {} });
    assert.equal(sent.length, 0);
    confirmLeave();
    assert.equal(sent.at(-1).type, 'leave_room');
  }
});

async function startServer(t) {
  const probe = require('node:net').createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening', () => process.send('ready'))"], {
    env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.02' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  t.after(() => server.kill());
  await once(server, 'message');
  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    t.after(() => ws.terminate());
    await once(ws, 'open');
    return ws;
  }
  async function request(ws, type, data, expected, revision) {
    const events = on(ws, 'message');
    ws.send(JSON.stringify({ type, data }));
    for await (const [raw] of events) {
      const msg = JSON.parse(raw);
      if (msg.type === 'game_state' && msg.state.revision !== revision) continue;
      if ([expected, 'error', 'kicked', 'room_joined'].includes(msg.type)) {
        assert.equal(msg.type, expected);
        return msg;
      }
    }
  }

  return { port, connect, request };
}

test('a frozen host keeps the room past the idle threshold and a guest can leave', { timeout: 10000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const guest = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'permission' }, 'room_created');
  await request(guest, 'join_room', { roomId }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  const { state } = await request(host, 'start_game', {}, 'game_started');
  const { revision } = state;
  const transfers = [];
  host.on('message', raw => {
    const msg = JSON.parse(raw);
    if (msg.type === 'host_changed') transfers.push(msg.hostIndex);
  });
  await request(host, 'game_move', { action: 'freeze', revision }, 'game_state', revision + 1);
  // 50 simulated seconds exceeds the two 20-second idle windows.
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.deepEqual(transfers, []);
  const events = on(host, 'message');
  await request(guest, 'leave_room', {}, 'left_room');
  for await (const [raw] of events) {
    const msg = JSON.parse(raw);
    if (msg.type !== 'game_state') continue;
    assert.equal(msg.state.phase, 'finished');
    assert.equal(msg.state.card, null);
    break;
  }
});

test('permission rooms enforce seats, tokens, Freeze and shared handoffs', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'permission', mode: 'swap' }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  await request(host, 'start_game', {}, 'error');
  const extra = await connect();
  const missing = roomId === '000000' ? '000001' : '000000';
  assert.equal((await request(extra, 'join_room', { roomId: missing }, 'error')).code, 'ROOM_NOT_FOUND');
  const guests = [];
  for (let i = 1; i <= 3; i++) {
    const ws = await connect();
    const joined = await request(ws, 'join_room', { roomId }, 'room_joined');
    assert.equal(joined.playerIndex, i);
    guests.push({ ws, token: joined.resumeToken });
    await request(ws, 'player_ready', {}, 'room_update');
  }
  await request(extra, 'join_room', { roomId }, 'error');
  await request(host, 'set_option', { key: 'level', value: 2 }, 'room_update');
  let { state } = await request(host, 'start_game', {}, 'game_started');
  assert.equal(state.level, 2);
  assert.ok(state.card.text);
  const move = (ws, action, expected = 'game_state', revision = state.revision) =>
    request(ws, 'game_move', { action, revision }, expected, state.revision + 1);
  await move(guests[0].ws, 'apply', 'error');
  await move(host, 'report', 'error');
  const first = state.revision;
  ({ state } = await move(host, 'apply'));
  assert.equal(state.card, null);
  await move(host, 'apply', 'error', first);
  ({ state } = await move(guests[0].ws, 'freeze'));
  assert.equal(state.card, null);
  await request(host, 'return_to_room', {}, 'error');
  await request(host, 'game_restart', {}, 'error');
  guests[0].ws.close();
  await once(guests[0].ws, 'close');
  const resumed = await connect();
  const joined = await request(resumed, 'join_room', { roomId, resumeToken: guests[0].token }, 'room_joined');
  assert.equal(joined.playerIndex, 1);
  assert.equal(joined.state.frozenBy, 1);
  assert.equal(joined.state.card, null);
  await move(resumed, 'grant', 'error');
  ({ state } = await move(resumed, 'resume'));
  assert.ok(state.card.text);
  assert.equal(state.phase, 'authorize');
  const events = on(resumed, 'message');
  await request(host, 'leave_room', {}, 'left_room');
  for await (const [raw] of events) {
    const msg = JSON.parse(raw);
    if (msg.type !== 'game_state') continue;
    assert.equal(msg.state.phase, 'finished');
    assert.ok(msg.players.some(p => p.isHost));
    break;
  }

  const shared = await connect();
  const local = await request(shared, 'create_room', { game: 'permission', mode: 'swap', shared: true }, 'room_created');
  await request(extra, 'join_room', { roomId: local.roomId }, 'error');
  await request(shared, 'set_option', { key: 'count', value: 5 }, 'error');
  await request(shared, 'set_option', { key: 'count', value: 3 }, 'room_update');
  ({ state } = await request(shared, 'start_game', {}, 'game_started'));
  assert.equal(state.players.length, 3);
  assert.equal(state.handoff, false);
  const card = state.card;
  assert.ok(card && card.text);
  ({ state } = await move(shared, 'apply'));
  assert.equal(state.currentPlayer, 1);
  assert.equal(state.phase, 'authorize');
  assert.equal(state.handoff, false);
  assert.deepEqual(state.card, card);
  ({ state } = await move(shared, 'freeze'));
  assert.equal(state.card, null);
  ({ state } = await move(shared, 'resume'));
  assert.deepEqual(state.card, card);
  assert.equal(state.handoff, false);
});

test('MCP switches rooms via create and join without bypassing the current phase', { timeout: 15000 }, async t => {
  const path = require('node:path');
  const mcp = path.resolve(__dirname, '../mcp');
  if (!require('node:fs').existsSync(path.join(mcp, 'node_modules/@modelcontextprotocol/client'))) {
    return t.skip('run npm ci in mcp/ first');
  }
  const mcpRequire = require('node:module').createRequire(path.join(mcp, 'package.json'));
  const { Client } = mcpRequire('@modelcontextprotocol/client');
  const { StdioClientTransport } = mcpRequire('@modelcontextprotocol/client/stdio');
  const { port, connect, request } = await startServer(t);
  const client = new Client({ name: 'permission-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [path.join(mcp, 'server.js')],
    env: { ...process.env, GAMENEST_URL: 'ws://127.0.0.1:' + port }
  }));
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }

  const first = await call('create_room', { game: 'permission' });
  const guest = await connect();
  await request(guest, 'join_room', { roomId: first.roomId }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  const { state } = await call('start_game');
  const illegal = await call('make_move', { move: { action: 'grant', revision: state.revision } });
  assert.equal(illegal.code, 'g_invalid_action');

  const events = on(guest, 'message');
  const second = await call('create_room', { game: 'permission' });
  assert.notEqual(second.roomId, first.roomId);
  for await (const [raw] of events) {
    const msg = JSON.parse(raw);
    if (msg.type !== 'game_state') continue;
    assert.equal(msg.state.phase, 'finished');
    assert.equal(msg.players.length, 1);
    break;
  }
  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'truthdare' }, 'room_created');
  const joined = await call('join_room', { roomId });
  assert.equal(joined.roomId, roomId);
  assert.equal(joined.mySeat, 1);
  const probe = await connect();
  const missing = await request(probe, 'join_room', { roomId: second.roomId }, 'error');
  assert.equal(missing.code, 'ROOM_NOT_FOUND');
  await call('leave_room');
});
