const test = require('node:test');
const { once, on } = require('node:events');
const assert = require('node:assert/strict');
const { LAUNCHED_GAMES } = require('../games/lib/launch');
const adventure = require('../games/adventure');

test('adventure is registered for 2–8 player rooms', () => {
  assert.equal(adventure.name, 'adventure');
  assert.ok(LAUNCHED_GAMES.has(adventure.name));
  assert.equal(adventure.minPlayers, 2);
  assert.equal(adventure.maxPlayers, 8);
  for (const method of ['createState', 'initGame', 'handleMove', 'playerView']) {
    assert.equal(typeof adventure[method], 'function');
  }
});

async function startServer(t, deterministic = false) {
  const { spawn } = require('node:child_process');
  const WebSocket = require('ws');
  const probe = require('node:net').createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  // Force the race board's private task on cell 2 in the child process only.
  const setup = deterministic ? `
    const crypto = require('node:crypto');
    const randomInt = crypto.randomInt;
    crypto.randomInt = (...args) => args.length === 1 && args[0] === 6 ? 1 : randomInt(...args);
  ` : '';
  const server = spawn(process.execPath, ['-e', setup + "require('./server').server.once('listening', () => process.send('ready'))"], {
    env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: deterministic ? '0.02' : '1' },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  t.after(() => server.kill());
  await once(server, 'message');

  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    t.after(() => ws.terminate());
    await once(ws, 'open');
    return ws;
  }

  async function receive(ws, expected, afterRevision = -1) {
    const messages = on(ws, 'message');
    for await (const [raw] of messages) {
      const msg = JSON.parse(raw);
      if (msg.type === 'game_state' && msg.state.revision <= afterRevision) continue;
      if (msg.type === expected || ['error', 'room_joined'].includes(msg.type)) {
        assert.equal(msg.type, expected, msg.message);
        return msg;
      }
    }
  }

  function request(ws, type, data, expected) {
    const response = receive(ws, expected);
    ws.send(JSON.stringify({ type, data }));
    return response;
  }
  return { connect, request, receive };
}

test('adventure resumes a valid seat and rejects removed tokens without reserving a new seat', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'adventure', mode: 'swap' }, 'room_created');
  const guest = await connect();
  const { resumeToken, playerIndex } = await request(guest, 'join_room', { roomId }, 'room_joined');
  guest.close();
  await once(guest, 'close');
  const resumed = await connect();
  const data = { roomId, game: 'adventure', resumeToken };
  const joined = await request(resumed, 'join_room', data, 'room_joined');
  assert.equal(joined.playerIndex, playerIndex);
  assert.equal(joined.resumeToken, resumeToken);
  resumed.close();
  await once(resumed, 'close');
  await request(host, 'kick_player', { playerIndex }, 'room_update');
  const stale = await connect();
  await request(stale, 'join_room', data, 'error');
  await request(stale, 'join_room', { roomId, resumeToken: 'expired', invite: true }, 'error');
  const second = await connect();
  const replacement = await request(second, 'join_room', { roomId }, 'room_joined');
  assert.equal(replacement.players.length, 2);
  assert.equal(replacement.playerIndex, playerIndex);

  // The party mode seats up to eight players in one room.
  await request(host, 'set_option', { key: 'play', value: 'party' }, 'room_update');
  await request(host, 'set_option', { key: 'count', value: 8 }, 'room_update');
  const guests = [second];
  while (guests.length < 7) {
    const ws = await connect();
    await request(ws, 'join_room', { roomId }, 'room_joined');
    guests.push(ws);
  }
  await request(host, 'set_option', { key: 'count', value: 7 }, 'error');
  await request(host, 'common:set_count', { count: '7' }, 'common:error');
  await request(await connect(), 'join_room', { roomId }, 'error');
  for (const ws of guests) await request(ws, 'player_ready', {}, 'room_update');
  const started = await request(host, 'start_game', {}, 'game_started');
  assert.equal(started.state.play, 'party');
  assert.equal(started.state.players.length, 8);
});

test('adventure synchronizes private tasks, retries, spectators, timeouts and new rounds', { timeout: 20000 }, async t => {
  const { connect, request, receive } = await startServer(t, true);
  let host = await connect();
  const { roomId, resumeToken } = await request(host, 'create_room', { game: 'adventure', mode: 'swap', name: '主页甲' }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  const guest = await connect();
  const joined = await request(guest, 'join_room', { roomId, name: ' 主页乙 ' }, 'room_joined');
  assert.deepEqual(joined.players.map(p => p.name), ['主页甲', '主页乙']);
  await request(guest, 'start_game', {}, 'error');
  await request(guest, 'player_ready', {}, 'room_update');
  await request(guest, 'common:set_nickname', { nickname: '冒名', seat: 0 }, 'common:error');
  await request(host, 'set_name', { name: '冒名', playerIndex: 1 }, 'error');
  const sync = receive(host, 'room_update');
  const renamed = await request(guest, 'common:set_nickname', { nickname: ' 自定义乙 ' }, 'room_update');
  assert.deepEqual((await sync).players, renamed.players);
  assert.deepEqual(renamed.players.map(p => p.name), ['主页甲', '自定义乙']);
  await request(host, 'set_name', { name: '自定义甲' }, 'room_update');
  const setup = await request(host, 'start_game', {}, 'game_started');
  assert.deepEqual(setup.state.players.map(p => p.name), ['自定义甲', '自定义乙']);
  await request(guest, 'set_name', { name: '迟到' }, 'error');
  const move = (ws, data, expected = 'game_state') => request(ws, 'game_move', data, expected);
  const level = { action: 'level', level: 1, revision: setup.state.revision, clientActionId: 'setup' };
  await move(guest, level, 'error');
  const start = await move(host, level);
  await request(host, 'common:set_nickname', { nickname: '迟到' }, 'common:error');
  const roll = { action: 'roll', revision: start.state.revision, clientActionId: 'roll' };
  for (const extra of [{ die: 6 }, { face: 5 }, { card: {} }, { position: 42 }, { clientActionId: '' }]) {
    await move(host, { ...roll, ...extra }, 'error');
  }
  await move(guest, roll, 'error');
  const other = receive(guest, 'game_state', roll.revision);
  const { state } = await move(host, roll);
  assert.equal(state.step, 'card');
  assert.ok(state.card.id);
  assert.deepEqual(state.lastRoll, { seat: 0, from: 0, to: 2, die: 2, revision: state.revision });
  const hidden = (await other).state;
  assert.deepEqual(hidden, { ...state, card: null });
  const spectator = await connect();
  const watching = await request(spectator, 'join_room', { roomId }, 'room_joined');
  assert.equal(watching.spectator, true);
  assert.deepEqual(watching.state, hidden);
  const redraw = { action: 'redrawTask', revision: state.revision, clientActionId: 'redraw' };
  await move(spectator, redraw, 'error');
  await move(guest, redraw, 'error');
  const changed = await move(host, redraw);
  assert.notEqual(changed.state.card.id, state.card.id);
  assert.equal(changed.state.link, state.link);
  host.terminate();
  host = await connect();
  const resumed = await request(host, 'join_room', { roomId, resumeToken, game: 'adventure', name: '主页甲' }, 'room_joined');
  assert.equal(resumed.state.players[0].name, '自定义甲');
  assert.equal(resumed.players[0].name, '自定义甲');
  assert.equal(resumed.playerIndex, 0);
  assert.deepEqual(resumed.state, changed.state);
  for (const intent of [roll, redraw]) {
    const retry = await move(host, intent);
    assert.equal(retry.appliedRevision, intent.revision + 1);
    assert.deepEqual(retry.state, resumed.state);
  }
  const complete = { action: 'completeTask', revision: resumed.state.revision, clientActionId: 'complete' };
  await move(host, { ...complete, clientActionId: 'redraw' }, 'error');
  const advanced = await move(host, complete);
  assert.equal(advanced.state.currentPlayer, 1);
  assert.deepEqual((await move(host, complete)).state, advanced.state);
  const autoRoll = (await receive(guest, 'game_state', advanced.state.revision)).state;
  assert.equal(autoRoll.lastRoll.seat, 1);
  assert.match(autoRoll.notice, /自定义乙 超时托管/);
  assert.equal(autoRoll.step, 'card');
  const autoSkip = (await receive(guest, 'game_state')).state;
  assert.equal(autoSkip.step, 'roll');
  assert.equal(autoSkip.currentPlayer, 0);
  assert.equal(autoSkip.revision, autoRoll.revision + 1);
  const finished = receive(guest, 'game_state');
  await request(host, 'leave_room', { release: true }, 'left_room');
  const end = (await finished).state;
  assert.equal(end.phase, 'finished');
  await move(guest, { ...roll, revision: end.revision }, 'error');
  const restart = await request(guest, 'game_restart', {}, 'game_state');
  assert.equal(restart.state.phase, 'setup');
  assert.ok(restart.state.revision > end.revision);
  await move(guest, level, 'error');
  await move(guest, { ...level, revision: restart.state.revision });
  await move(guest, roll, 'error');
  const lobby = receive(spectator, 'room_update');
  await request(guest, 'return_to_room', {}, 'room_update');
  assert.equal((await lobby).phase, 'lobby');
  const ready = await request(spectator, 'player_ready', {}, 'room_update');
  assert.equal(ready.phase, 'ready');
  const next = await request(guest, 'start_game', {}, 'game_started');
  assert.ok(next.state.revision > restart.state.revision);
});

test('adventure freezes deadlines, lowers boundaries and ends a pending task on departure', { timeout: 15000 }, async t => {
  const { connect, request, receive } = await startServer(t, true);
  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'adventure' }, 'room_created');
  const guest = await connect();
  await request(guest, 'join_room', { roomId }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  const { state } = await request(host, 'start_game', {}, 'game_started');
  const start = await request(host, 'game_move',
    { action: 'level', level: 3, revision: state.revision, clientActionId: 'level' }, 'game_state');
  const task = await request(host, 'game_move',
    { action: 'roll', revision: start.state.revision, clientActionId: 'roll' }, 'game_state');
  assert.equal(task.state.step, 'card');
  const frozen = await request(host, 'common:freeze', {}, 'game_state');
  assert.equal(frozen.state.deadline, 0);
  assert.equal(frozen.state.card, null);
  const lowered = receive(host, 'game_state', frozen.state.revision);
  guest.send(JSON.stringify({ type: 'common:calibration', data: { color: 'red' } }));
  assert.equal((await lowered).state.level, 1);
  const resumed = await request(host, 'common:unfreeze', {}, 'game_state');
  assert.equal(resumed.state.level, 1);
  assert.equal(resumed.state.card.level, 1);
  assert.ok(resumed.state.deadline > Date.now());
  const result = receive(host, 'game_state');
  await request(guest, 'leave_room', { release: true }, 'left_room');
  const end = (await result).state;
  assert.equal(end.phase, 'finished');
  assert.equal(end.card, null);
  assert.equal(end.deadline, 0);
  await request(host, 'game_restart', {}, 'error');
  await request(host, 'return_to_room', {}, 'room_update');
});

test('adventure validates room names, permits duplicates and tracks unnamed seats', { timeout: 15000 }, async t => {
  const { connect, request, receive } = await startServer(t);
  const host = await connect();
  const { roomId, players } = await request(host, 'create_room', { game: 'adventure', name: ' ', mode: 'swap' }, 'room_created');
  assert.equal(players[0].name, '星辰');
  const guest = await connect();
  const joined = await request(guest, 'join_room', { roomId }, 'room_joined');
  assert.equal(joined.players[1].name, '月亮');
  const configUpdate = receive(guest, 'room_update');
  const configured = await request(host, 'set_option', { key: 'count', value: 3 }, 'room_update');
  await configUpdate;
  assert.deepEqual(configured.players.map(p => p.name), ['娇妻', '绿帽夫']);
  const name = '🌟'.repeat(20);
  const firstUpdate = receive(guest, 'room_update');
  const changed = await request(host, 'set_name', { name: '\u200b\u0000' + name + '<script>' }, 'room_update');
  assert.equal(changed.players[0].name, name);
  await firstUpdate;
  const secondUpdate = receive(host, 'room_update');
  const duplicate = await request(guest, 'common:set_nickname', { nickname: name }, 'room_update');
  assert.deepEqual(duplicate.players.map(p => p.name), [name, name]);
  await secondUpdate;
  const cleared = await request(host, 'set_name', { name: '  ' }, 'room_update');
  assert.equal(cleared.players[0].name, '娇妻');
});

test('adventure admits players while a high seat is occupied and lower seats are vacant', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'adventure', mode: 'swap' }, 'room_created');
  const swapped = await request(host, 'swap_seat', { fromIndex: 0, toIndex: 7 }, 'room_update');
  assert.equal(swapped.players[0].name, 'DJ');
  const guest = await connect();
  const joined = await request(guest, 'join_room', { roomId }, 'room_joined');
  assert.deepEqual(joined.players.map(p => [p.index, p.name]), [[0, '麦霸'], [7, 'DJ']]);
});

test('adventure personal result returns preserve the other clients and room until an explicit host restart', { timeout: 10000 }, async t => {
  const { connect, request, receive } = await startServer(t);
  const host = await connect(), guest = await connect(), third = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'adventure', mode: 'swap' }, 'room_created');
  await request(host, 'set_option', { key: 'count', value: 3 }, 'room_update');
  const { resumeToken } = await request(guest, 'join_room', { roomId }, 'room_joined');
  await request(third, 'join_room', { roomId }, 'room_joined');
  for (const player of [guest, third]) await request(player, 'player_ready', {}, 'room_update');
  await request(host, 'start_game', {}, 'game_started');
  const ended = receive(guest, 'game_state');
  await request(third, 'leave_room', { release: true }, 'left_room');
  const result = (await ended).state;
  assert.equal(result.phase, 'finished');
  const spectator = await connect(); // Replaces the leaving seat on the next game.
  await request(spectator, 'join_room', { roomId }, 'room_joined');
  const hostMessages = [];
  host.on('message', raw => hostMessages.push(JSON.parse(raw)));
  await request(guest, 'return_to_room', { personal: true }, 'adventure:personal_room');
  // A guest from the previous release uses the original button, with no extra fields.
  await request(guest, 'return_to_room', {}, 'adventure:personal_room');
  assert.ok(!hostMessages.some(m => m.phase === 'lobby' || m.type === 'adventure:personal_room'));
  await request(host, 'return_to_room', { personal: true }, 'adventure:personal_room');
  guest.close(); await once(guest, 'close');
  const rejoined = await connect();
  const snapshot = await request(rejoined, 'join_room', { roomId, game: 'adventure', resumeToken }, 'room_joined');
  assert.deepEqual(snapshot.state, result);
  const next = receive(rejoined, 'game_state');
  const restart = await request(host, 'game_restart', {}, 'game_state');
  assert.equal(restart.state.phase, 'setup');
  assert.equal((await next).state.phase, 'setup');
});

test('finished Peach Slots: return and reopen are seat-local across reconnect; only host starts the next game', { timeout: 30000 }, async t => {
  const { connect, request, receive } = await startServer(t);
  const host = await connect(), guest = await connect();
  const room = await request(host, 'create_room', { game: 'peachslots', mode: 'swap' }, 'room_created');
  const roomId = room.roomId;
  const joined = await request(guest, 'join_room', { roomId, name: '乙' }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  let { state } = await request(host, 'start_game', {}, 'game_started');
  // Play the public actions to 100, with or without a swap/bonus reel.
  while (state.winner == null) {
    const actor = [host, guest][state.currentPlayer];
    const move = action => {
      const advanced = receive(actor, 'game_state', state.revision);
      actor.send(JSON.stringify({ type: 'game_move', data: { action, revision: state.revision } }));
      return advanced;
    };
    ({ state } = await move('spin'));
    if (state.task.swap) ({ state } = await move('confirm_swap'));
    ({ state } = await move('complete'));
  }
  const score = state.scores;
  const requested = receive(host, 'restart_requested');
  await request(guest, 'request_restart', {}, 'restart_request_sent');
  assert.equal((await requested).by, '乙');
  const inbox = [];
  host.on('message', raw => inbox.push(JSON.parse(raw)));
  assert.equal((await request(guest, 'return_to_room', {}, 'result_room')).open, true);
  await request(host, 'heartbeat', {}, 'heartbeat_ack');
  assert.ok(!inbox.some(m => m.type === 'result_room' || m.phase === 'lobby'));
  assert.equal((await request(host, 'return_to_room', { personal: true }, 'result_room')).open, true);
  // Guest regroup cannot discard the table's results, even if sent by an old or stale UI.
  guest.send(JSON.stringify({ type: 'return_to_room', data: { regroup: true } }));
  await request(guest, 'heartbeat', {}, 'heartbeat_ack');
  assert.ok(!inbox.some(m => m.phase === 'lobby'));
  assert.equal((await request(host, 'view_result', {}, 'result_room')).open, false);
  guest.close(); await once(guest, 'close');
  const back = await connect();
  const rejoined = await request(back, 'join_room', { roomId, resumeToken: joined.resumeToken }, 'room_joined');
  assert.equal(rejoined.personalResultRoom, true);
  assert.deepEqual(rejoined.state.scores, score);
  assert.equal(rejoined.phase, 'playing');
  const hostRejoin = await request(host, 'join_room', { roomId, resumeToken: room.resumeToken }, 'room_joined');
  assert.deepEqual(hostRejoin.state.scores, score);
  assert.equal(hostRejoin.personalResultRoom, undefined);

  // Requesting/removing the personal view never starts a new game. Actual host
  // restart clears every viewer's preference, including clients still in that view.
  const guestNext = receive(back, 'game_state');
  const next = await request(host, 'game_restart', {}, 'game_state');
  assert.equal(next.state.winner, null);
  assert.deepEqual(next.state.scores, [0, 0]);
  assert.equal((await guestNext).personalResultRoom, undefined);
  host.send(JSON.stringify({ type: 'return_to_room', data: { personal: true } }));
  host.send(JSON.stringify({ type: 'return_to_room', data: { regroup: true } }));
  assert.equal((await request(host, 'join_room', { roomId, resumeToken: room.resumeToken }, 'room_joined')).phase, 'playing');
});

test('auction host return preserves guest settlement and only explicit host regroup clears the table', { timeout: 15000 }, async t => {
  const { connect, request, receive } = await startServer(t);
  const host = await connect(), guest = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'desireauction', mode: 'swap' }, 'room_created');
  const join = await request(guest, 'join_room', { roomId }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  let { state } = await request(host, 'start_game', {}, 'game_started');
  ({ state } = await request(host, 'game_move', { action: 'freeze', revision: state.revision }, 'game_state'));
  ({ state } = await request(host, 'game_move', { action: 'end', revision: state.revision }, 'game_state'));
  assert.equal(state.phase, 'finished');
  assert.equal((await request(host, 'return_to_room', {}, 'result_room')).open, true);
  const guestView = await request(guest, 'join_room', { roomId, resumeToken: join.resumeToken }, 'room_joined');
  assert.equal(guestView.personalResultRoom, undefined);
  assert.deepEqual(guestView.state, state);
  const regroupped = receive(guest, 'room_update');
  await request(host, 'return_to_room', { regroup: true }, 'room_update');
  assert.equal((await regroupped).phase, 'lobby');
});
