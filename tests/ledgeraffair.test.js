const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const game = require('../games/ledgeraffair');
const { words, pool, SOFT, BOLD } = require('../games/ledgeraffair-words');

function table(count = 2, options = {}) {
  const state = game.createState();
  assert.equal(state.phase, 'LOBBY_READY');
  state._options = options;
  game.initGame(state, count);
  assert.equal(state.phase, 'SETUP');
  return state;
}

function move(state, seat, action, params = {}) {
  const version = state.version;
  const data = { action, seq: state.seq[seat], ...params };
  assert.equal(game.handleMove(data, state, seat), null, action);
  assert.equal(state.version, version + 1);
  return data;
}

function reject(state, seat, data) {
  const before = structuredClone(state);
  assert.equal(game.handleMove({ seq: state.seq[seat], ...data }, state, seat), 'g_invalid_action');
  assert.deepEqual(state, before);
}

function assignment({ topics, notes, targets }) {
  return { topic: topics[0].id, notes: Object.fromEntries(targets.map((i, n) => [i, notes[n].id])) };
}

function privateFree(view) {
  for (const key of ['draftForMe', 'mySecretNote', 'myPendingChoice', 'topic', 'notes', 'choices', 'draft', 'rngSeed', 'seatToken']) {
    assert.ok(!(key in view), key);
  }
}

test('120 unique graded entries, soft unless explicitly enabled', () => {
  assert.equal(words.length, 120);
  assert.equal(new Set(words.map(w => w.text.trim())).size, 120);
  assert.ok(words.every(w => w.text.trim() && [SOFT, BOLD].includes(w.level)));
  for (const [kind, count] of Object.entries({ topic: 30, note: 35, aside: 25, comment: 30 })) {
    assert.equal(pool(kind, BOLD).length, count);
    assert.ok(pool(kind).length && pool(kind).length < count);
    assert.ok(pool(kind).every(w => w.level === SOFT));
    assert.deepEqual(pool(kind, 'invalid'), pool(kind));
  }
  assert.equal(table().level, SOFT);
  assert.throws(() => table(2, { level: true }));
  assert.throws(() => table(5));
});

test('roles, round limits, clockwise rotation, ties and idempotent settlement', () => {
  for (const count of [2, 3, 4]) {
    const s = table(count);
    assert.deepEqual(s.players.map(p => p.role), ['ANCHOR', 'CONFIDANT', 'AUDITOR', 'WILDCARD'].slice(0, count));
    move(s, 0, 'setup');
    for (let round = 1; round <= (count === 2 ? 4 : 6); round++) {
      assert.equal(s.phase, 'LEDGER_DRAFT');
      assert.equal(s.round, round);
      assert.equal(s.keeper, (round - 1) % count);
      const { targets } = s.draft;
      move(s, s.keeper, 'deal', assignment(s.draft));
      assert.equal(s.phase, 'BLIND_CALL');
      for (const i of targets) {
        const data = move(s, i, 'call', { choice: 'blank' });
        reject(s, i, data);
      }
      assert.equal(s.phase, 'REVEAL_SETTLE');
      assert.equal(s.summary.blank, count - 1);
      move(s, s.keeper, 'next');
    }
    assert.equal(s.phase, 'MATCH_END');
    assert.deepEqual(s.winners, s.players.map((_, i) => i));
    assert.ok(s.players.every(p => !p.rapport && !p.tension));
    reject(s, 0, { action: 'freeze' });
  }
});

test('seat isolation, strict actions and both scoring tracks', () => {
  const s = table(3);
  reject(s, 1, { action: 'setup' });
  reject(s, 0, { action: 'next' });
  reject(s, -1, { action: 'freeze' });
  reject(s, 0, { action: 'setup', role: 'ANCHOR' });
  move(s, 0, 'setup');
  s.rngSeed = s.seatToken = 'private';
  privateFree(game.playerView(s, -1));
  privateFree(game.playerView(s, 1));
  const draft = game.playerView(s, 0).draftForMe;
  const data = assignment(draft);
  reject(s, 1, { action: 'deal', ...data });
  reject(s, 0, { action: 'deal', ...data, notes: { 1: 999 } });
  reject(s, 0, { action: 'deal', ...data, topic: '1' });
  move(s, 0, 'deal', data);
  privateFree(game.playerView(s, -1));
  reject(s, 0, { action: 'call', choice: 'blank' });
  reject(s, 1, { action: 'call', choice: 'other' });
  move(s, 2, 'call', { choice: 'revise' });
  reject(s, 2, { action: 'call', choice: 'attend' });
  const view = game.playerView(s, 1);
  assert.equal(view.mySecretNote, draft.notes[0].text);
  assert.equal(view.myPendingChoice, null);
  assert.equal(game.playerView(s, 2).myPendingChoice, 'revise');
  assert.ok(!JSON.stringify(view).includes(draft.notes[1].text));
  assert.doesNotMatch(JSON.stringify(view), /private|revise|draftForMe/);
  const last = move(s, 1, 'call', { choice: 'attend' });
  reject(s, 1, last);
  assert.deepEqual(s.players.map(p => [p.rapport, p.tension]), [[1, 1], [1, 0], [0, 1]]);
  privateFree(game.playerView(s, 1));
  assert.ok(!JSON.stringify(s.summary).includes(draft.notes[0].text));
});

test('shared handoffs gate each seat, including after freeze', () => {
  const s = table(3, { shared: true });
  move(s, 0, 'setup');
  const see = () => game.playerView(s, 0);
  for (const i of [0, 1, 2]) {
    assert.equal(see().target, i);
    privateFree(see());
    reject(s, 1, { action: 'accept' });
    move(s, 0, 'accept');
    move(s, 0, 'freeze');
    privateFree(see());
    move(s, 0, 'resume');
    privateFree(see());
    move(s, 0, 'accept');
    if (!i) move(s, 0, 'deal', assignment(see().draftForMe));
    else {
      assert.equal(see().mySecretNote, s.notes[i]);
      move(s, 0, 'call', { choice: 'blank' });
    }
  }
  assert.equal(see().phase, 'REVEAL_SETTLE');
});

test('departures skip vacant seats, suspend below two and never settle partial ballots', () => {
  const s = table(4);
  move(s, 0, 'setup');
  game.onPlayerLeft(s, 1);
  move(s, 0, 'skip');
  move(s, 0, 'next');
  assert.equal(s.keeper, 2);
  move(s, 2, 'deal', assignment(s.draft));
  move(s, 0, 'call', { choice: 'attend' });
  game.onPlayerLeft(s, 2);
  assert.equal(s.keeper, 3);
  assert.equal(s.phase, 'LEDGER_DRAFT');
  assert.equal(s.players[0].rapport, 0);
  game.syncPresence(s, new Set([3]));
  assert.ok(s.suspended);
  reject(s, 3, { action: 'skip' });
  game.syncPresence(s, new Set([0, 3]));
  move(s, 3, 'deal', assignment(s.draft));
  game.onPlayerLeft(s, 3);
  reject(s, 0, { action: 'call', choice: 'attend' });
  assert.ok(s.suspended);
  assert.equal(s.phase, 'BLIND_CALL');
  assert.equal(s.summary, null);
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
  async function request(ws, type, data, expected, version) {
    const events = on(ws, 'message');
    ws.send(JSON.stringify({ type, data }));
    for await (const [raw] of events) {
      const msg = JSON.parse(raw);
      if (msg.type === 'game_state' && msg.state.version !== version) continue;
      if ([expected, 'error', 'kicked', 'room_joined'].includes(msg.type)) {
        assert.equal(msg.type, expected);
        return msg;
      }
    }
  }

  return { port, connect, request };
}

async function waitForState(ws, predicate) {
  for await (const [raw] of on(ws, 'message')) {
    const msg = JSON.parse(raw);
    if (msg.type === 'game_state' && predicate(msg.state)) return msg;
  }
}

test('six-digit room, four seats, no spectators, private broadcasts and seatToken resume', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const { roomId, seatToken } = await request(host, 'create_room', { game: 'ledgeraffair' }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  assert.ok(seatToken);
  const guests = [];
  for (let i = 1; i <= 3; i++) {
    const ws = await connect();
    const joined = await request(ws, 'join_room', { roomId }, 'room_joined');
    assert.deepEqual(joined.spectators, []);
    assert.ok(joined.seatToken);
    guests.push({ ws, token: joined.seatToken });
    await request(ws, 'player_ready', {}, 'room_update');
  }
  const extra = await connect();
  await request(extra, 'join_room', { roomId }, 'error');
  await request(host, 'set_option', { key: 'level', value: BOLD }, 'room_update');
  const { state } = await request(host, 'start_game', {}, 'game_started');
  assert.equal(state.level, BOLD);
  await request(extra, 'join_room', { roomId, spectator: true }, 'error');
  const first = guests[0];
  const other = waitForState(first.ws, s => s.phase === 'LEDGER_DRAFT');
  const { state: draft } = await request(host, 'game_move', { action: 'setup', seq: state.seq }, 'game_state', state.version + 1);
  const packet = await other;
  privateFree(packet.state);
  assert.doesNotMatch(JSON.stringify(packet), /seatToken|resumeToken|rngSeed/);
  assert.ok(!JSON.stringify(packet).includes(seatToken));
  const dealt = waitForState(first.ws, s => s.phase === 'BLIND_CALL');
  await request(host, 'game_move', { action: 'deal', seq: draft.seq, ...assignment(draft.draftForMe) }, 'game_state', draft.version + 1);
  const call = await dealt;
  assert.equal(call.state.mySecretNote, draft.draftForMe.notes[0].text);
  assert.ok(!JSON.stringify(call).includes(draft.draftForMe.notes[1].text));
  await request(first.ws, 'game_move', { action: 'call', seq: call.state.seq, choice: 'attend' }, 'game_state', call.state.version + 1);
  first.ws.close();
  await once(first.ws, 'close');
  const resumed = await connect();
  const joined = await request(resumed, 'join_room', { roomId, seatToken: first.token }, 'room_joined');
  assert.equal(joined.playerIndex, 1);
  assert.equal(joined.state.mySecretNote, call.state.mySecretNote);
  assert.equal(joined.state.myPendingChoice, 'attend');
});

test('Freeze stops time, preserves host, permits leaving and suspends a lone seat', { timeout: 12000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const guest = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'ledgeraffair' }, 'room_created');
  await request(guest, 'join_room', { roomId }, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  const { state } = await request(host, 'start_game', {}, 'game_started');
  const { state: draft } = await request(host, 'game_move', { action: 'setup', seq: state.seq }, 'game_state', state.version + 1);
  assert.ok(draft.draftForMe);
  const transfers = [];
  host.on('message', raw => {
    const msg = JSON.parse(raw);
    if (msg.type === 'host_changed') transfers.push(msg.hostIndex);
  });
  const { state: frozen } = await request(host, 'game_move', { action: 'freeze', seq: draft.seq }, 'game_state', draft.version + 1);
  privateFree(frozen);
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.deepEqual(transfers, []);
  const left = waitForState(host, s => s.suspended);
  await request(guest, 'leave_room', {}, 'left_room');
  const { state: paused } = await left;
  assert.equal(paused.elapsed, frozen.elapsed);
  assert.equal(paused.phase, 'LEDGER_DRAFT');
  await request(host, 'return_to_room', {}, 'room_update');
});

test('shared reconnect requires a fresh handoff before the server sends private content', { timeout: 10000 }, async t => {
  const { connect, request } = await startServer(t);
  const ws = await connect();
  const { roomId, seatToken } = await request(ws, 'create_room', { game: 'ledgeraffair', shared: true }, 'room_created');
  await request(await connect(), 'join_room', { roomId }, 'error');
  await request(ws, 'set_option', { key: 'count', value: 3 }, 'room_update');
  const { state } = await request(ws, 'start_game', {}, 'game_started');
  assert.equal(state.players.length, 3);
  const { state: mask } = await request(ws, 'game_move', { action: 'setup', seq: state.seq }, 'game_state', state.version + 1);
  privateFree(mask);
  const { state: open } = await request(ws, 'game_move', { action: 'accept', seq: mask.seq }, 'game_state', mask.version + 1);
  assert.ok(open.draftForMe);
  const next = await connect();
  const { state: resumed } = await request(next, 'join_room', { roomId, seatToken }, 'room_joined');
  assert.ok(resumed.handoff);
  privateFree(resumed);
  const { state: confirmed } = await request(next, 'game_move', { action: 'accept', seq: resumed.seq }, 'game_state', resumed.version + 1);
  assert.deepEqual(confirmed.draftForMe, open.draftForMe);
});
