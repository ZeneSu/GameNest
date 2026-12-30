'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('live Number Bomb history keeps the departed player name, and restart/reconnect preserve correct identities', { timeout: 20000 }, async t => {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening',()=>process.send('ready'))"], {
    env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.1' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const sockets = [];
  t.after(() => { sockets.forEach(w => w.terminate()); server.kill(); });
  await once(server, 'message');
  async function connect() {
    const w = new WebSocket('ws://127.0.0.1:' + port), msgs = [];
    sockets.push(w);
    w.on('message', raw => msgs.push(JSON.parse(raw)));
    await once(w, 'open');
    return { w, msgs, send: (type, data = {}) => w.send(JSON.stringify({ type, data })) };
  }
  async function until(c, predicate, cursor = 0) {
    for (let n = 0; n < 400; n++) {
      const msg = c.msgs.slice(cursor).find(predicate);
      if (msg) return msg;
      await delay(10);
    }
    throw new Error('Timed out waiting for Number Bomb room message');
  }
  async function request(c, type, data, expected) {
    const start = c.msgs.length;
    c.send(type, data);
    return until(c, m => m.type === expected, start);
  }
  const host = await connect(), b = await connect(), c = await connect();
  const room = await request(host, 'create_room', { game: 'couplebomb', mode: 'swap', name: '甲' }, 'room_created');
  const bJoin = await request(b, 'join_room', { roomId: room.roomId, name: '乙' }, 'room_joined');
  await request(b, 'player_ready', {}, 'room_update');
  const cJoin = await request(c, 'join_room', { roomId: room.roomId, name: '丙' }, 'room_joined');
  await request(c, 'player_ready', {}, 'room_update');
  const started = await request(host, 'start_game', {}, 'game_started');
  assert.deepEqual(started.state.seatNames, ['甲', '乙', '丙']);
  assert.equal(Object.hasOwn(started.state, 'bomb'), false);
  let cursor = b.msgs.length;
  host.send('game_move', { action: 'guess', guess: 50, revision: started.state.revision });
  const played = await until(b, m => m.type === 'game_state' && m.state.history.length === 1, cursor);
  assert.equal(played.state.history[0].seat, 0);
  if (played.state.phase === 'guess') assert.equal(Object.hasOwn(played.state, 'bomb'), false);
  cursor = b.msgs.length;
  await request(host, 'common:set_nickname', { nickname: '原昵称甲' }, 'room_update');
  const renamed = await until(b, m => m.type === 'game_state' && m.state.seatNames[0] === '原昵称甲', cursor);
  assert.deepEqual(renamed.state.history, played.state.history);
  // Ordinary reconnect must keep revision, public range, turn and history exactly.
  c.w.close();
  await delay(40);
  const resumedClient = await connect();
  const resumed = await request(resumedClient, 'join_room', { roomId: room.roomId, resumeToken: cJoin.resumeToken }, 'room_joined');
  assert.equal(resumed.playerIndex, 2);
  assert.deepEqual(resumed.state, renamed.state);
  cursor = b.msgs.length;
  await request(host, 'leave_room', {}, 'left_room');
  const releaseClient = await connect();
  releaseClient.send('release_seat', { roomId: room.roomId, resumeToken: room.resumeToken });
  const stopped = await until(b, m => m.type === 'game_state' && m.state.phase === 'stopped', cursor);
  assert.deepEqual(stopped.state.seatNames, ['原昵称甲', '乙', '丙']);
  assert.equal(stopped.state.history[0].seat, 0);
  const liveRoster = await until(b, m => m.type === 'common:snapshot' && m.common.seats.length === 2, cursor);
  assert.ok(!liveRoster.common.seats.some(s => s.index === 0));
  for (const token of [room.resumeToken, bJoin.resumeToken, cJoin.resumeToken]) assert.ok(!JSON.stringify(stopped.state).includes(token));
  const switchedHost = stopped.players.find(p => p.isHost);
  const nextHost = switchedHost?.index === 2 ? resumedClient : b;
  const restarted = await request(nextHost, 'game_restart', {}, 'game_state');
  assert.deepEqual(restarted.state.seatNames, ['乙', '丙']);
  assert.deepEqual(restarted.state.history, []);
  assert.equal(Object.hasOwn(restarted.state, 'bomb'), false);
});
