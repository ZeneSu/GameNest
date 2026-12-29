const test = require('node:test');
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

test('adventure resumes a valid seat and rejects removed tokens without reserving a new seat', { timeout: 15000 }, async t => {
  const { once, on } = require('node:events');
  const { spawn } = require('node:child_process');
  const WebSocket = require('ws');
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

  async function request(ws, type, data, expected) {
    const messages = on(ws, 'message');
    ws.send(JSON.stringify({ type, data }));
    for await (const [raw] of messages) {
      const msg = JSON.parse(raw);
      if (msg.type === expected || ['error', 'room_joined'].includes(msg.type)) {
        assert.equal(msg.type, expected);
        return msg;
      }
    }
  }

  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'adventure' }, 'room_created');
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
  await request(await connect(), 'join_room', { roomId }, 'error');
  for (const ws of guests) await request(ws, 'player_ready', {}, 'room_update');
  const started = await request(host, 'start_game', {}, 'game_started');
  assert.equal(started.state.play, 'party');
  assert.equal(started.state.players.length, 8);
});
