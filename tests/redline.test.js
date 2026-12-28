const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const WebSocket = require('ws');
const game = require('../games/redline');
const { LAUNCHED_GAMES } = require('../games/lib/launch');

function table(count, shared = false) {
  const state = game.createState();
  assert.equal(state.phase, 'lobby');
  state._options = { shared, level: 2 };
  game.initGame(state, count);
  function move(action, seat = 0, payload = {}) {
    assert.equal(game.handleMove({ action, revision: state.revision, ...payload }, state, seat), null, action);
  }
  function reject(action, seat = 0, payload = {}) {
    const before = structuredClone(state);
    assert.equal(game.handleMove({ action, revision: state.revision, ...payload }, state, seat), 'g_invalid_action');
    assert.deepEqual(state, before);
  }
  return { state, move, reject };
}

test('20 launched games, 36 original templates and roles assigned for every player count', () => {
  assert.equal(LAUNCHED_GAMES.size, 20);
  const context = { window: {} };
  runInNewContext(readFileSync(require.resolve('../public/js/game-catalog'), 'utf8'), context);
  assert.equal(context.window.gameCatalog.byId('redline').name, '红线供词');
  const lobby = readFileSync(require.resolve('../public/index.html'), 'utf8');
  const catalog = lobby.match(/const __allGames = \[([\s\S]*?)\];/)[1];
  assert.equal(catalog.match(/window\.gameCatalog\.byId\('[^']+'\)/g).length, 20);
  assert.equal(new Set(game.cards.map(card => card.text)).size, 36);
  for (const level of [1, 2, 3]) {
    assert.equal(game.cards.filter(card => card.level === level && card.hint && card.cover).length, 12);
  }
  for (const roles of [
    ['守线者', '试探者'], ['核心伴侣', '掩护者', '质询者'], ['核心伴侣A', '核心伴侣B', '搅局者', '仲裁者']
  ]) {
    const { state, move } = table(roles.length);
    assert.equal(state.phase, 'consent');
    assert.deepEqual(state.players.map(p => p.role), roles);
    roles.forEach((_, seat) => move('agree', seat));
    assert.equal(state.phase, 'draft');
    assert.equal(state.totalRounds, 6);
  }
});

test('drafts and votes stay private, correct identification earns two points, Skip earns zero', () => {
  const { state, move, reject } = table(4);
  state.players.forEach(p => move('agree', p.seat));
  const impostor = state.privateBySeat.findIndex(p => p.roleSecret === '伪装者');
  const others = state.players.filter(p => p.seat !== impostor).map(p => p.seat);
  assert.equal(game.playerView(state, impostor).mine.roleSecret, '伪装者');
  assert.equal(game.playerView(state, others[0]).mine.roleSecret, '守约者');
  assert.equal(game.playerView(state, -1).mine, null);
  reject('submit', impostor, { draft: ' ' });
  reject('submit', impostor, { draft: '甲'.repeat(101) });
  move('submit', impostor, { draft: '伪装供词测试' });
  assert.ok(!JSON.stringify(game.playerView(state, others[0])).includes('伪装供词测试'));
  assert.ok(!JSON.stringify(game.playerView(state, others[0])).includes('伪装者'));
  move('submit', others[0], { draft: '供词甲' });
  move('submit', others[1], { draft: '供词乙' });
  move('skip', others[2]);
  assert.equal(state.phase, 'vote');
  assert.equal(game.playerView(state, others[2]).mine, null);
  const view = game.playerView(state, others[0]);
  assert.deepEqual([...view.statements].sort(), ['供词乙', '供词甲', '伪装供词测试'].sort());
  reject('vote', others[0], { voteTarget: view.mine.ownIndex });
  move('vote', others[0], { voteTarget: view.statements.indexOf('伪装供词测试') });
  const otherView = game.playerView(state, others[1]);
  assert.equal(otherView.players[others[0]].submitted, undefined);
  assert.ok(!JSON.stringify(otherView).includes('"voteTarget"'));
  move('skip', others[1]);
  move('skip', impostor);
  assert.equal(state.phase, 'settle');
  assert.equal(state.players[others[0]].score, 2);
  assert.equal(state.players.filter(p => p.score === 0).length, 3);
});

test('six rounds end, including undetected disguise and all-skip rounds', () => {
  const { state, move } = table(2);
  move('agree');
  move('agree', 1);
  const impostor = state.privateBySeat.findIndex(p => p.roleSecret === '伪装者');
  move('submit', 0, { draft: '甲' });
  move('submit', 1, { draft: '乙' });
  assert.equal(state.statements.length, 3);
  const decoy = state.statements.findIndex(s => s.seat === null);
  move('vote', 0, { voteTarget: decoy });
  move('vote', 1, { voteTarget: decoy });
  assert.equal(state.players[impostor].score, 2);
  for (let round = 2; round <= 6; round++) {
    move('next');
    assert.equal(state.round, round);
    move('skip');
    move('skip', 1);
    assert.ok(state.players.every(p => p.points === 0));
  }
  move('next');
  assert.equal(state.phase, 'ended');
  assert.equal(state.winner, impostor);
});

test('one global Freeze pauses and restores each active phase', () => {
  const { state, move, reject } = table(2);
  function cycle(phase) {
    assert.equal(state.phase, phase);
    move('freeze', 1);
    assert.equal(state.phase, 'frozen');
    assert.equal(state.frozenBy, 1);
    assert.equal(game.playerView(state, 1).mine, null);
    assert.deepEqual(game.playerView(state, 1).statements, []);
    reject('freeze', 1);
    reject('resume', 0);
    reject('skip', 1);
    move('resume', 1);
    assert.equal(state.phase, phase);
  }
  cycle('consent');
  move('agree');
  move('agree', 1);
  cycle('draft');
  move('submit', 0, { draft: '甲' });
  move('submit', 1, { draft: '乙' });
  cycle('vote');
  move('skip');
  move('skip', 1);
  cycle('settle');
  const declined = table(2);
  declined.move('skip', 1);
  assert.equal(declined.state.phase, 'ended');
  assert.equal(game.playerView(declined.state, 0).winner, -1);
  assert.deepEqual(game.playerView(declined.state, 0).winners, []);
  assert.ok(declined.state.players.every(p => p.score === 0));
});

test('server handoff and renderer hide private content until the next seat confirms', () => {
  const { state, move, reject } = table(2, true);
  const elements = { board: { querySelector: () => ({}) }, status: {}, freeze: {}, leave: {} };
  const sent = [];
  const socket = { readyState: 1, send: raw => sent.push(JSON.parse(raw)) };
  runInNewContext(readFileSync(require.resolve('../public/js/renderers/redline'), 'utf8'), {
    PartyUI: { begin: () => true, end() {}, seatLabel: i => (i + 1) + ' 号' },
    document: { getElementById: id => elements[id], addEventListener() {} },
    window: { addEventListener() {} }, location: { search: '?room=123456' },
    sessionStorage: { getItem: () => 'token' },
    WebSocket: class { static OPEN = 1; constructor() { return socket; } },
    URLSearchParams
  });
  function receive(type = 'game_state') {
    socket.onmessage({ data: JSON.stringify({
      type, playerIndex: 0, players: [{ index: 0, isHost: true }], state: game.playerView(state, 0)
    }) });
  }
  receive('room_joined');
  assert.doesNotMatch(elements.board.innerHTML.split('class="seats"')[1], /守线者|试探者|undefined/);
  reject('agree');
  reject('accept', 1);
  for (const action of ['accept', 'agree', 'accept', 'agree']) move(action);
  receive();
  const template = state.card.text;
  assert.ok(!elements.board.innerHTML.includes(template));
  move('accept');
  receive();
  assert.ok(elements.board.innerHTML.includes(template));
  const unsent = '未送出的供词';
  elements.board.oninput({ target: { id: 'draft', value: unsent } });
  move('freeze');
  receive();
  assert.ok(!elements.board.innerHTML.includes(template));
  assert.ok(!elements.board.innerHTML.includes(unsent));
  move('resume');
  receive();
  assert.ok(!elements.board.innerHTML.includes(unsent));
  reject('skip');
  move('accept');
  receive();
  assert.ok(elements.board.innerHTML.includes(unsent));
  elements.board.onclick({ target: { dataset: { action: 'skip' } } });
  assert.match(elements.board.textContent, /遮蔽/);
  assert.equal(sent.at(-1).data.action, 'skip');
  move('skip');
  receive();
  assert.match(elements.board.innerHTML, /请把设备交给 2 号/);
  assert.ok(!elements.board.innerHTML.includes(unsent));
  assert.equal(game.playerView(state, 0).mine, null);
  assert.equal(game.playerView(state, 1).mine, null);
  assert.ok(!elements.board.innerHTML.includes(template));
  move('accept');
  receive();
  assert.ok(elements.board.innerHTML.includes(template));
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

test('six-digit rooms reject fifth seat and spectators, and send seat-filtered state', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const extra = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'redline' }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  const guests = [];
  for (let i = 1; i < 4; i++) {
    const guest = await connect();
    const joined = await request(guest, 'join_room', { roomId }, 'room_joined');
    guests.push({ guest, token: joined.resumeToken });
    await request(guest, 'player_ready', {}, 'room_update');
  }
  await request(extra, 'join_room', { roomId }, 'error');
  const { state } = await request(host, 'start_game', {}, 'game_started');
  assert.equal(state.players.length, 4);
  await request(extra, 'join_room', { roomId }, 'error');
  await request(host, 'common:freeze', {}, 'error');
  const action = { action: 'agree', revision: state.revision };
  await request(host, 'game_move', action, 'game_state', state.revision);
  for (const { guest } of guests.slice(0, -1)) await request(guest, 'game_move', action, 'game_state', state.revision);
  const { state: draft } = await request(guests.at(-1).guest, 'game_move', action, 'game_state', state.revision + 1);
  assert.ok(draft.mine.text);
  await request(host, 'game_move', { action: 'submit', revision: draft.revision, draft: '<b>密封甲</b>' }, 'game_state', draft.revision);
  const resumed = await request(extra, 'join_room', { roomId, resumeToken: guests.at(-1).token }, 'room_joined');
  assert.deepEqual(resumed.state.mine, draft.mine);
  assert.ok(!JSON.stringify(resumed).includes('密封甲'));
  assert.ok(!JSON.stringify(resumed).includes('privateBySeat'));
  const local = await connect();
  const shared = await request(local, 'create_room', { game: 'redline', shared: true }, 'room_created');
  await request(await connect(), 'join_room', { roomId: shared.roomId }, 'error');
  await request(local, 'set_option', { key: 'count', value: 3 }, 'room_update');
  const started = await request(local, 'start_game', {}, 'game_started');
  assert.equal(started.state.players.length, 3);
  assert.equal(started.state.handoff, true);
});
