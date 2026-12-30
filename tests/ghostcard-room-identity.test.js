'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('live Ghost Card keeps scores and names across departure, restart, replacement and reconnect', { timeout: 30000 }, async t => {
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
    const w = new WebSocket('ws://127.0.0.1:' + port);
    sockets.push(w);
    const msgs = [];
    w.on('message', raw => msgs.push(JSON.parse(raw)));
    await once(w, 'open');
    return { w, msgs, send: (type, data = {}) => w.send(JSON.stringify({ type, data })) };
  }
  async function until(client, predicate, start = 0) {
    for (let i = 0; i < 400; i++) {
      const message = client.msgs.slice(start).find(predicate);
      if (message) return message;
      await delay(10);
    }
    throw new Error('Timed out waiting for Ghost Card room message');
  }
  async function request(client, type, data, expected) {
    const start = client.msgs.length;
    client.send(type, data);
    return until(client, m => m.type === expected, start);
  }
  const host = await connect(), g1 = await connect(), g2 = await connect();
  const created = await request(host, 'create_room', { game: 'ghostcard', mode: 'swap', name: '甲' }, 'room_created');
  for (const [guest, name] of [[g1, '乙'], [g2, '丙']]) {
    guest.join = await request(guest, 'join_room', { roomId: created.roomId, name }, 'room_joined');
    await request(guest, 'player_ready', {}, 'room_update');
  }
  let msg = await request(host, 'start_game', {}, 'game_started');
  assert.deepEqual(msg.state.seatNames, ['甲', '乙', '丙']);
  const clients = [host, g1, g2];
  // Complete a real round so the score is earned by the ordinary rules, not injected.
  for (let i = 0; i < 1000 && msg.state.winner === null; i++) {
    const state = msg.state, cursor = host.msgs.length;
    clients[state.currentPlayer].send('game_move', { action: state.task ? 'complete' : 'draw', revision: state.revision, source: state.source, index: 0 });
    msg = await until(host, m => m.type === 'game_state' && m.state.revision > state.revision, cursor);
  }
  const settled = msg.state;
  assert.equal(settled.phase, 'over');
  assert.equal(settled.scores.reduce((a, b) => a + b, 0), 1);
  const leavingIndex = settled.winner === 1 ? 2 : 1;
  const leaving = clients[leavingIndex], remaining = clients[3 - leavingIndex];
  const cursor = host.msgs.length;
  await request(leaving, 'leave_room', {}, 'left_room');
  // Simulate the leaving player starting another room (immediate seat release).
  const release = await connect();
  release.send('release_seat', { roomId: created.roomId, resumeToken: leaving.join.resumeToken });
  const departed = await until(host, m => m.type === 'player_left' && m.players.length === 2, cursor);
  assert.equal(departed.name, settled.seatNames[leavingIndex]);
  const expected = settled.scores.filter((_, i) => i !== leavingIndex);
  const round2 = await request(host, 'game_restart', {}, 'game_state');
  assert.equal(round2.state.round, 2);
  if (round2.state.phase === 'over') expected[round2.state.winner]++; // opening pairs may finish a round
  assert.deepEqual(round2.state.scores, expected);
  assert.deepEqual(round2.state.seatNames, settled.seatNames.filter((_, i) => i !== leavingIndex));
  await request(host, 'return_to_room', round2.state.phase === 'over' ? { regroup: true } : {}, 'room_update');
  const newcomer = await connect();
  const joined = await request(newcomer, 'join_room', { roomId: created.roomId, name: departed.name }, 'room_joined');
  await request(remaining, 'player_ready', {}, 'room_update');
  await request(newcomer, 'player_ready', {}, 'room_update');
  const round3 = await request(host, 'start_game', {}, 'game_started');
  assert.equal(round3.state.round, 3);
  const expanded = expected.concat([0]);
  if (round3.state.phase === 'over') expanded[round3.state.winner]++;
  assert.deepEqual(round3.state.scores, expanded);
  assert.equal(round3.state.seatNames[2], departed.name);
  const reconnect = await connect();
  newcomer.w.close();
  await delay(50);
  const resumed = await request(reconnect, 'join_room', { roomId: created.roomId, resumeToken: joined.resumeToken }, 'room_joined');
  assert.equal(resumed.playerIndex, 2);
  assert.deepEqual(resumed.state.scores, round3.state.scores);
  assert.deepEqual(resumed.state.seatNames, round3.state.seatNames);
  if (round3.state.winner === null) {
    const afterJoin = host.msgs.length;
    await request(reconnect, 'common:set_nickname', { nickname: '小丁' }, 'room_update');
    const rename = await until(host, m => m.type === 'game_state' && m.state.seatNames[2] === '小丁', afterJoin);
    assert.deepEqual(rename.state.scores, round3.state.scores);
    assert.deepEqual(rename.state.seatNames.slice(0, 2), round3.state.seatNames.slice(0, 2));
  }
  assert.ok(!JSON.stringify(resumed.state).includes(joined.resumeToken));
});
