const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

const PORT = 43185;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(predicate, label, timeout = 4000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const found = predicate();
    if (found) return found;
    await sleep(10);
  }
  assert.fail('timed out: ' + label);
}

async function withServer(run) {
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(PORT), GAMENEST_GRACE_SCALE: '0.02' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errors = '';
  server.stderr.on('data', data => errors += data);
  const clients = [];
  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const messages = [];
    ws.on('message', raw => messages.push(JSON.parse(raw)));
    ws.on('error', () => {});
    await once(ws, 'open', { signal: AbortSignal.timeout(4000) });
    const peer = {
      ws, messages,
      send: (type, data) => ws.send(JSON.stringify({ type, data })),
      latest: predicate => messages.findLast(predicate),
      since: (index, predicate, label) => waitFor(() => messages.slice(index).find(predicate), label),
    };
    clients.push(peer);
    return peer;
  }
  try {
    // A cold server loads every game module; allow a slow CI runner to
    // start without relaxing any of the timer/reconnect assertions.
    const startupDeadline = Date.now() + 30000;
    for (;;) {
      try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/room-exists/test')).ok) break; } catch {}
      if (server.exitCode !== null || Date.now() >= startupDeadline) assert.fail('server failed to start: ' + errors);
      await sleep(50);
    }
    await run(connect);
  } finally {
    clients.forEach(peer => peer.ws.terminate());
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit').catch(() => {});
      server.kill();
      await exit;
    }
  }
}

const type = value => m => m.type === value;
const timedState = m => m.type === 'game_state' && m.state?.phase === 'play';
const config = seat => ({ action: 'configure', config: { name: 'Test' + seat, role: 'LADY', ids: ['sweet'], mixed: false } });

async function startRoom(connect, count = 2) {
  const peers = [await connect()];
  peers[0].send('create_room', { game: 'partyludo', mode: 'swap' });
  const created = await peers[0].since(0, type('room_created'), 'room created');
  const tokens = [created.resumeToken];
  for (let i = 1; i < count; i++) {
    const peer = await connect();
    peers.push(peer);
    peer.send('join_room', { roomId: created.roomId });
    const joined = await peer.since(0, type('room_joined'), 'room joined');
    tokens.push(joined.resumeToken);
    peer.send('player_ready');
    await peer.since(0, m => m.type === 'room_update' && m.players.some(p => p.index === i && p.ready), 'ready');
  }
  const marks = peers.map(p => p.messages.length);
  peers[0].send('start_game');
  await Promise.all(peers.map((p, i) => p.since(marks[i], type('game_started'), 'game started')));
  for (let i = 0; i < count; i++) {
    const marks = peers.map(p => p.messages.length);
    peers[i].send('game_move', config(i));
    // Drain each client's configuration snapshot before the first move. A
    // slower guest's setup ack must not be mistaken for its dice result.
    await Promise.all(peers.map((p, seat) => p.since(marks[seat], type('game_state'), 'configuration')));
  }
  const state = peers[0].latest(timedState).state;
  return { peers, tokens, state, roomId: created.roomId };
}

async function move(peers, seat, data) {
  const marks = peers.map(p => p.messages.length);
  peers[seat].send('game_move', data);
  const updates = await Promise.all(peers.map((p, i) => p.since(marks[i], type('game_state'), 'game move')));
  for (const update of updates) assert.deepEqual(update.state, updates[0].state);
  return updates[0].state;
}

const decision = state => ({ currentPlayer: state.currentPlayer, card: state.card, roll: state.roll,
  players: state.players, rollCount: state.rollCount, lastItem: state.lastItem });

test('real online whole-room freeze holds pending task past original deadline and resumes with only saved time', async () => {
  await withServer(async connect => {
    const { peers, state, roomId, tokens } = await startRoom(connect);
    const rolled = await move(peers, state.currentPlayer, { action: 'roll', item: 'shield' });
    assert.ok(rolled.card);
    await sleep(500);
    const mark = peers.map(p => p.messages.length);
    const freezeAt = Date.now();
    peers[0].send('common:freeze');
    const frozen = await Promise.all(peers.map((p, i) => p.since(mark[i], m => timedState(m) && m.state.deadline === 0, 'frozen game snapshot')));
    for (const m of frozen) {
      assert.deepEqual(decision(m.state), decision(rolled));
      assert.equal(m.yourTurn, false);
    }
    await sleep(Math.max(0, rolled.deadline - Date.now()) + 150);
    assert.deepEqual(decision(peers[0].latest(timedState).state), decision(rolled), 'old phase timeout must not fire while paused');
    const rejected = peers[rolled.card.executor];
    const rejectMark = rejected.messages.length;
    rejected.send('game_move', { action: 'accept' });
    assert.equal((await rejected.since(rejectMark, type('common:error'), 'blocked task')).code, 'ERR_ROOM_FROZEN');
    // A socket reconnect while manually frozen must not thaw the clock.
    const gone = peers[1];
    gone.ws.terminate();
    const waitMark = peers[0].messages.length;
    await peers[0].since(waitMark, m => timedState(m) && m.state.waitingForPlayers, 'wait on disconnect');
    peers[1] = await connect();
    peers[1].send('join_room', { roomId, resumeToken: tokens[1] });
    const rejoin = await peers[1].since(0, type('room_joined'), 'resume while frozen');
    assert.equal(rejoin.common.frozen, true);
    assert.equal(rejoin.state.deadline, 0);
    assert.deepEqual(decision(rejoin.state), decision(rolled));
    const marks = peers.map(p => p.messages.length);
    const thawAt = Date.now();
    peers[0].send('common:unfreeze');
    const [resumed] = await Promise.all(peers.map((p, i) => p.since(marks[i], m => timedState(m) && m.state.deadline > 0, 'resumed task snapshot')));
    assert.deepEqual(decision(resumed.state), decision(rolled));
    assert.ok(Math.abs((resumed.state.deadline - thawAt) - (rolled.deadline - freezeAt)) < 250,
      'only pre-pause remaining milliseconds are restored');
    const next = await move(peers, rolled.card.executor, { action: 'accept' });
    assert.equal(next.card, null);
    assert.equal(next.currentPlayer, 1 - rolled.currentPlayer);
  });
});

test('real online missing second player holds current decision until reconnect, then permanent release returns to lobby', async () => {
  await withServer(async connect => {
    const { peers, state, roomId, tokens } = await startRoom(connect);
    const pending = await move(peers, state.currentPlayer, { action: 'roll', preview: true });
    assert.ok(pending.roll.pending);
    const mark = peers[0].messages.length;
    peers[1].ws.terminate();
    const waiting = await peers[0].since(mark, m => timedState(m) && m.state.waitingForPlayers, 'one connected player waits');
    assert.equal(waiting.state.deadline, 0);
    assert.equal(waiting.yourTurn, false);
    assert.deepEqual(decision(waiting.state), decision(pending));
    const errMark = peers[0].messages.length;
    peers[0].send('game_move', { action: 'roll' });
    const error = await peers[0].since(errMark, type('error'), 'solo action rejected');
    assert.equal(error.code, 'min_players_two_no_ai');
    await sleep(250);
    peers[1] = await connect();
    peers[1].send('join_room', { roomId, resumeToken: tokens[1] });
    const rejoin = await peers[1].since(0, type('room_joined'), 'reserved seat rejoined');
    assert.equal(rejoin.playerIndex, 1);
    assert.equal(rejoin.state.waitingForPlayers, false);
    assert.ok(rejoin.state.deadline > pending.deadline);
    assert.deepEqual(decision(rejoin.state), decision(pending));
    await Promise.all(peers.map(p => p.since(0, m => timedState(m) && m.state.waitingForPlayers === false && m.state.deadline === rejoin.state.deadline, 'rejoined game update')));
    const landed = await move(peers, pending.currentPlayer, { action: 'fly', number: pending.roll.number });
    assert.ok(landed.card);
    // The pause owner's permanent departure must not strand a frozen waiting room.
    const frozenAt = peers[0].messages.length;
    peers[1].send('common:freeze');
    await peers[0].since(frozenAt, m => timedState(m) && m.state.deadline === 0, 'guest freezes');
    const leftAt = peers[0].messages.length;
    peers[1].send('leave_room', { release: true });
    const lobby = await peers[0].since(leftAt, m => m.type === 'room_update' && m.phase === 'lobby', 'permanent release returns to waiting room');
    assert.equal(lobby.players.length, 1);
    const common = await peers[0].since(leftAt, m => m.type === 'common:snapshot' && m.phase === 'lobby', 'waiting room is unpaused');
    assert.equal(common.common.frozen, false);
    assert.equal(common.common.started, false);
    const endMark = peers[0].messages.length;
    peers[0].send('game_move', { action: 'roll' });
    assert.equal((await peers[0].since(endMark, type('error'), 'no solo play in lobby')).code, 'game_not_playing');
    const newcomer = await connect();
    newcomer.send('join_room', { roomId });
    const joined = await newcomer.since(0, type('room_joined'), 'new player can take a fresh seat');
    assert.equal(joined.phase, 'lobby');
    assert.equal(joined.spectator, false);
  });
});

test('real online reconnect grace expiry ends a two-person round, but three-person departure leaves two playing', async () => {
  await withServer(async connect => {
    const { peers } = await startRoom(connect, 3);
    let before = peers[0].latest(timedState).state;
    // Exercise the actual departing current actor, not only the easy case in
    // which a non-actor leaves and the existing deadline is unchanged.
    while (before.currentPlayer !== 2) {
      const rolled = await move(peers, before.currentPlayer, { action: 'roll' });
      before = await move(peers, rolled.card.executor, { action: 'accept' });
    }
    const mark = peers[0].messages.length;
    peers[2].send('leave_room', { release: true });
    const after = await peers[0].since(mark, m => timedState(m) && m.state.players[2].left, 'three-to-two departure');
    assert.equal(after.state.phase, 'play');
    assert.ok(after.state.deadline > Date.now());
    assert.equal(after.state.waitingForPlayers, undefined);
    assert.equal(after.state.players.filter(p => !p.left).length, 2);
    assert.ok([0, 1].includes(after.state.currentPlayer));
    assert.equal(after.state.players[0].step, before.players[0].step);
    const waitMark = peers[0].messages.length;
    peers[1].ws.terminate();
    await peers[0].since(waitMark, m => timedState(m) && m.state.waitingForPlayers, 'pause while seat reserved');
    const lobby = await peers[0].since(waitMark, m => m.type === 'room_update' && m.phase === 'lobby', 'grace expiration ends round');
    assert.equal(lobby.players.length, 1);
    assert.equal(lobby.players[0].ready, false);
  });
});

test('a departed pause owner cannot silently thaw a still-playable room', async () => {
  await withServer(async connect => {
    const { peers } = await startRoom(connect, 3);
    const mark = peers[0].messages.length;
    peers[2].send('common:freeze');
    await peers[0].since(mark, m => timedState(m) && m.state.deadline === 0, 'three players frozen');
    const leftAt = peers[0].messages.length;
    peers[2].send('leave_room', { release: true });
    const after = await peers[0].since(leftAt, m => timedState(m) && m.state.players[2].left, 'two seats remain frozen');
    assert.equal(after.state.deadline, 0);
    assert.equal(after.yourTurn, false);
    const common = await peers[0].since(leftAt, m => m.type === 'common:snapshot' && m.common.frozen, 'explicit freeze retained');
    assert.ok(common.common.hostWait > 0);
    const early = peers[0].messages.length;
    peers[0].send('common:unfreeze');
    assert.equal((await peers[0].since(early, type('common:error'), 'existing override delay retained')).code, 'ERR_FREEZE_OWNER');
  });
});

test('terminal Ludo snapshot, winner and original seat survive a transport disconnect and page rejoin', async () => {
  await withServer(async connect => {
    const { peers, tokens, roomId, state: first } = await startRoom(connect);
    let state = first;
    for (let i = 0; i < 250 && state.winner === null; i++) {
      state = await move(peers, state.card?.executor ?? state.currentPlayer,
        { action: state.card ? 'accept' : 'roll' });
    }
    assert.notEqual(state.winner, null, 'round completed through legal moves');
    const mark = peers[0].messages.length;
    peers[1].ws.terminate();
    await peers[0].since(mark, m => m.type === 'player_left' && m.phase === 'playing', 'temporary disconnect');
    const rejoined = await connect();
    rejoined.send('join_room', { roomId, resumeToken: tokens[1] });
    const reply = await rejoined.since(0, type('room_joined'), 'terminal rejoin');
    assert.equal(reply.spectator, false);
    assert.equal(reply.playerIndex, 1);
    assert.equal(reply.state.winner, state.winner);
    assert.deepEqual(decision(reply.state), decision(state));
    assert.equal(reply.state.packs, undefined);
    assert.equal(reply.state.bags, undefined);
  });
});
