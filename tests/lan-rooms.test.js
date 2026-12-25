// tests/lan-rooms.test.js
// 验证 GET /api/rooms 局域网房间列表与 set_private 私密房间功能。
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const vm = require('node:vm');
const WebSocket = require('ws');
const errors = require('../lang/server-zh');

const PORT = 3193;
const delay = ms => new Promise(r => setTimeout(r, ms));

async function withServer(entry, fn) {
  const srv = spawn(process.execPath, [entry], {
    env: { ...process.env, PORT: String(PORT), GAMENEST_DEBUG: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  srv.stderr.on('data', d => { err += d; });
  try {
    await new Promise((res, rej) => {
      const t = setInterval(() => {
        const w = new WebSocket(`ws://127.0.0.1:${PORT}`);
        w.on('open', () => { w.close(); clearInterval(t); res(); });
        w.on('error', () => {});
      }, 150);
      setTimeout(() => rej(new Error('server not listening: ' + err.slice(-200))), 8000);
    });
    await fn();
  } finally {
    srv.kill();
  }
}

async function client() {
  const msgs = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  ws.on('message', raw => msgs.push(JSON.parse(raw.toString())));
  await new Promise(r => ws.on('open', r));
  return { ws, msgs, send: o => ws.send(JSON.stringify(o)) };
}

async function fetchRooms() {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/rooms`);
  return res.json();
}

async function requestRoom(host, game) {
  host.send({ type: 'create_room', data: { game } });
  const [raw] = await once(host.ws, 'message', { signal: AbortSignal.timeout(3000) });
  return JSON.parse(raw.toString());
}

test('launch server creates a Truth or Dare room', async () => {
  await withServer('server.js', async () => {
    const host = await client();
    const created = await requestRoom(host, 'truthdare');
    assert.equal(created.type, 'room_created');
    assert.equal(created.game, 'truthdare');
    const { rooms } = await fetchRooms();
    assert.deepEqual(rooms.map(room => room.roomId), [created.roomId]);
    host.ws.close();
  });
});

// Run the served lobby's invite handler and Join button against a real socket.
async function openInvite(path, saved, name) {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, { redirect: 'error' });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /id="roomCodeInput"/);
  const join = html.slice(html.indexOf('function joinRoom('), html.indexOf('function fetchLanRooms('));
  const start = html.indexOf('(function() {\n  const params = new URLSearchParams');
  const init = html.slice(start, html.indexOf('})();', start) + 5);
  let seat = saved;
  let profileOpened = false;
  const elements = {
    roomCodeInput: { addEventListener() {} },
    joinBtn: { addEventListener(event, handler) { this.click = handler; } },
    meBtn: { click() { profileOpened = true; } },
  };
  const joined = new Promise((resolve, reject) => {
    vm.runInNewContext(join + '\n' + init, {
      location: new URL(response.url), URLSearchParams,
      history: { replaceState() { assert.ok(saved, 'keep the invite URL during profile setup'); } },
      document: {
        getElementById: id => elements[id],
        addEventListener(event, handler) { if (event === 'DOMContentLoaded') handler(); },
      },
      __isMobileData: false, __saved: saved, window: {}, WebSocket,
      getSocketURL: () => `ws://127.0.0.1:${PORT}`,
      GNSession: {
        getProfile: () => ({ name }), get: () => seat,
        set(value) { seat = value; }, sendProfile() {},
      },
      releaseOldSeat() {}, rememberLastGame() {},
      goToRoom: () => resolve(seat), toast: reject,
    });
  });
  return { elements, profileOpened, joined };
}

test('GET /join/:code opens profile setup and Join enters the invited room', { timeout: 8000 }, async () => {
  await withServer('server.js', async () => {
    const host = await client();
    const { roomId } = await requestRoom(host, 'truthdare');
    const invite = await openInvite('/join/' + roomId.toLowerCase(), null, null);
    assert.equal(invite.profileOpened, true);
    assert.equal(invite.elements.roomCodeInput.value, roomId);
    invite.elements.joinBtn.click();
    assert.equal((await invite.joined).roomId, roomId);
    host.ws.close();
  });
});

test('an invite overrides a different saved seat and query links reuse the matching seat', { timeout: 8000 }, async () => {
  await withServer('server.js', async () => {
    const host = await client();
    const { roomId } = await requestRoom(host, 'truthdare');
    const old = { roomId: 'OTHER', resumeToken: 'old' };
    const invite = await openInvite('/join/' + roomId, old, '小林');
    const seat = await invite.joined;
    assert.equal(seat.roomId, roomId);
    assert.notEqual(seat.resumeToken, old.resumeToken);
    const again = await openInvite('/?room=' + roomId, seat, '小林');
    assert.equal(await again.joined, seat);
    host.ws.close();
  });
});

for (const game of ['flightchess', 'gomoku']) {
  test(`launch server rejects ${game} without allocating a room`, async () => {
    await withServer('server.js', async () => {
      const host = await client();
      const reply = await requestRoom(host, game);
      assert.deepEqual(reply, { type: 'error', message: errors.invalid_game_type });
      // The debug list includes even private, full and abandoned rooms.
      const response = await fetch(`http://127.0.0.1:${PORT}/api/debug/rooms`);
      assert.deepEqual(await response.json(), { rooms: [] });
      host.ws.close();
    });
  });
}

test('GET /api/rooms returns public waiting rooms and filters private/playing/full rooms', async () => {
  await withServer('tests/fixtures/upstream-server.js', async () => {
    // 1. Initially no rooms
    let data = await fetchRooms();
    assert.deepEqual(data.rooms, []);

    // 2. Client A creates a room (gomoku, 2 players)
    const a = await client();
    a.send({ type: 'create_room', data: { game: 'gomoku', lang: 'zh' } });
    await delay(150);
    const createMsg = a.msgs.find(m => m.type === 'room_created');
    assert(createMsg, 'room_created should arrive');
    const roomIdA = createMsg.roomId;
    assert.equal(createMsg.isPrivate, false);

    // 3. /api/rooms now lists roomIdA
    data = await fetchRooms();
    assert.equal(data.rooms.length, 1);
    assert.equal(data.rooms[0].roomId, roomIdA);
    assert.equal(data.rooms[0].game, 'gomoku');
    assert.equal(data.rooms[0].playerCount, 1);
    assert.equal(data.rooms[0].maxPlayers, 2);

    // 4. Host sets room to private
    a.send({ type: 'set_private', data: { isPrivate: true } });
    await delay(150);
    const updateMsg = a.msgs.filter(m => m.type === 'room_update').pop();
    assert(updateMsg && updateMsg.isPrivate === true, 'room_update should report isPrivate: true');

    // 5. Room disappears from /api/rooms
    data = await fetchRooms();
    assert.deepEqual(data.rooms, [], 'Private room must not appear in /api/rooms');

    // 6. Host sets room back to public
    a.send({ type: 'set_private', data: { isPrivate: false } });
    await delay(150);
    data = await fetchRooms();
    assert.equal(data.rooms.length, 1);
    assert.equal(data.rooms[0].roomId, roomIdA);

    // 7. Client B joins the room
    const b = await client();
    b.send({ type: 'join_room', data: { roomId: roomIdA } });
    await delay(150);
    const joinMsg = b.msgs.find(m => m.type === 'room_joined');
    assert(joinMsg, 'client B joined');
    assert.equal(joinMsg.isPrivate, false);

    // Non-host B tries to set private -> error
    b.send({ type: 'set_private', data: { isPrivate: true } });
    await delay(150);
    const bErr = b.msgs.find(m => m.type === 'error');
    assert(bErr, 'non-host set_private must return error');

    // Room is now full (2/2) -> should not appear in /api/rooms
    data = await fetchRooms();
    assert.equal(data.rooms.length, 0, 'Full room must not appear in /api/rooms');

    // Close connections
    a.ws.close();
    b.ws.close();
    await delay(100);
  });
});
