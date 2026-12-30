'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('actual auction keeps a temporary reconnect but a released seat sends an explicit neutral whole-table ending', { timeout: 20000 }, async t => {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening',()=>process.send('ready'))"], {
    env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const sockets = [];
  t.after(() => { sockets.forEach(ws => ws.terminate()); server.kill(); });
  await once(server, 'message');
  async function connect() {
    const w = new WebSocket('ws://127.0.0.1:' + port);
    sockets.push(w);
    const msgs = [];
    w.on('message', raw => msgs.push(JSON.parse(raw)));
    await once(w, 'open');
    return { w, msgs, send: (type, data) => w.send(JSON.stringify({ type, data })) };
  }
  async function until(peer, predicate, mark = 0) {
    for (let n = 0; n < 450; n++) {
      const found = peer.msgs.slice(mark).find(predicate);
      if (found) return found;
      await delay(10);
    }
    throw new Error('Auction room message not received');
  }
  const host = await connect(), guest = await connect();
  host.send('create_room', { game: 'desireauction', mode: 'swap' });
  const created = await until(host, m => m.type === 'room_created');
  guest.send('join_room', { roomId: created.roomId });
  const joined = await until(guest, m => m.type === 'room_joined');
  let mark = host.msgs.length;
  guest.send('player_ready');
  await until(host, m => m.type === 'room_update' && m.players.some(p => p.index === 1 && p.ready), mark);
  host.send('start_game');
  const started = await until(host, m => m.type === 'game_started');
  mark = host.msgs.length;
  host.send('game_move', { action: 'bid', amount: 10, revision: started.state.revision });
  const bidding = (await until(host, m => m.type === 'game_state', mark)).state;
  assert.equal(bidding.phase, 'bidding');
  assert.equal(bidding.price, 10);

  guest.w.close();
  await once(guest.w, 'close');
  const resumed = await connect();
  resumed.send('join_room', { roomId: created.roomId, resumeToken: joined.resumeToken, game: 'desireauction' });
  const rejoin = await until(resumed, m => m.type === 'room_joined');
  assert.equal(rejoin.playerIndex, 1);
  assert.equal(rejoin.state.revision, bidding.revision);
  assert.equal(rejoin.state.price, 10);
  assert.equal(rejoin.state.phase, 'bidding');
  assert.equal(rejoin.state.endReason, undefined);

  // A formal departure while paused must also finish, not leave the room
  // stuck waiting for an offline auction bidder or freeze initiator.
  mark = host.msgs.length;
  resumed.send('game_move', { action: 'freeze', revision: rejoin.state.revision });
  const paused = (await until(host, m => m.type === 'game_state', mark)).state;
  assert.equal(paused.frozenBy, 1);
  mark = host.msgs.length;
  resumed.send('leave_room', { release: true });
  await until(host, m => m.type === 'player_left' && !m.players.some(p => p.index === 1), mark);
  const ended = (await until(host, m => m.type === 'game_state' && m.state.phase === 'finished', mark)).state;
  assert.equal(ended.endReason, 'player_left');
  assert.equal(ended.departedSeat, 1);
  assert.match(ended.notice, /2 号玩家.*离场.*本桌.*结束/);
  assert.equal(ended.frozenBy, null);
  assert.equal(ended.winner, -1);
  assert.deepEqual(ended.winners, []);
  assert.equal(ended.card, null);
  assert.equal(ended.lot, null);
  assert.equal(ended.deck, undefined);
});
