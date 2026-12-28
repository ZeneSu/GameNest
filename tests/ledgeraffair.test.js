const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const fs = require('node:fs');
const game = require('../games/ledgeraffair');

function table(count = 2, shared = false) {
  const state = game.createState();
  assert.equal(state.phase, 'LOBBY_READY');
  state._options = { shared, level: 2 };
  game.initGame(state, count);
  function move(action, seat = shared ? 0 : state.currentPlayer) {
    assert.equal(game.handleMove({ action, revision: state.revision }, state, seat), null, action);
  }
  function reject(action, seat = 0, extra = {}) {
    const before = structuredClone(state);
    assert.equal(game.handleMove({ action, revision: state.revision, ...extra }, state, seat), 'g_invalid_action');
    assert.deepEqual(state, before);
  }
  return { state, move, reject };
}

test('120 distinct draft cards in three levels', () => {
  assert.equal(game.cards.length, 120);
  for (const key of ['id', 'text']) assert.equal(new Set(game.cards.map(c => c[key])).size, 120);
  for (const level of [1, 2, 3]) {
    assert.equal(game.cards.filter(c => c.level === level && c.type === 'draft' && c.text).length, 40);
  }
});

for (const count of [2, 3, 4]) {
  test(count + ' seats rotate roles, settle once per round and finish', () => {
    const { state, move, reject } = table(count);
    assert.equal(state.phase, 'SETUP');
    const roles = ['ANCHOR', 'CONFIDANT', 'AUDITOR', 'WILDCARD'].slice(0, count);
    const rounds = count === 2 ? 4 : 6;
    assert.equal(state.totalRounds, rounds);
    const seen = new Set();
    for (const p of state.players) move('agree', p.seat);
    for (let round = 1; round <= rounds; round++) {
      assert.equal(state.round, round);
      assert.equal(state.phase, 'LEDGER_DRAFT');
      assert.deepEqual(state.players.map(p => p.role), roles);
      for (const { seat } of state.players) {
        const { card } = game.playerView(state, seat).mine;
        assert.equal(card.level, 2);
        assert.ok(!seen.has(card.id));
        seen.add(card.id);
        move('open', seat);
      }
      assert.equal(state.phase, 'BLIND_CALL');
      for (const { seat } of state.players) move(seat ? 'admit' : 'hedge', seat);
      assert.equal(state.phase, 'REVEAL_SETTLE');
      assert.equal(state.ledger.length, round);
      assert.equal(state.players[0].score, 2 * round);
      assert.equal(state.players[1].balance, round);
      reject('next', roles.indexOf('CONFIDANT'));
      move('next', roles.indexOf('ANCHOR'));
      roles.unshift(roles.pop());
    }
    assert.equal(state.phase, 'MATCH_END');
    assert.deepEqual(state.winners, [0]);
    reject('next');
    reject('freeze');
    game.initGame(state, count);
    assert.equal(state.ledger.length, 0);
    assert.equal(state.players[0].score, 0);
  });
}

test('invalid actions are atomic and private submissions never enter public history', () => {
  for (const count of [1, 5]) assert.throws(() => table(count), RangeError);
  const { state, move, reject } = table(3);
  reject('open');
  for (const seat of [-1, '0', 0.5, 3]) reject('agree', seat);
  reject('agree', 0, { revision: -1 });
  reject('agree', 0, { seat: 1 });
  move('agree');
  reject('agree');
  move('agree');
  move('agree');
  reject('admit');
  const secrets = state.privateBySeat.map(entry => entry.card.text);
  function checkViews() {
    for (const seat of [-1, 0, 1, 2, 3]) {
      const view = game.playerView(state, seat);
      assert.ok(!('deck' in view || 'privateBySeat' in view));
      secrets.forEach((text, i) => {
        if (seat !== i || state.phase === 'REVEAL_SETTLE') assert.ok(!JSON.stringify(view).includes(text));
      });
    }
  }
  checkViews();
  move('secret');
  reject('open');
  assert.ok(!JSON.stringify(game.playerView(state, 1)).includes('"secret"'));
  move('open');
  move('skip');
  assert.equal(state.phase, 'BLIND_CALL');
  const blind = game.playerView(state, 1);
  assert.equal(blind.currentPlayer, -1);
  assert.deepEqual(game.getPendingActors(state), [0, 1]);
  assert.deepEqual(game.getPendingActors(blind), [1]);
  assert.deepEqual(game.getPendingActors(game.playerView(state, 2)), []);
  assert.deepEqual(blind.players.map(p => p.submitted), [undefined, false, undefined]);
  assert.equal(game.playerView(state, 2).players[2].submitted, true);
  reject('admit', 2);
  move('expose');
  reject('hedge');
  checkViews();
  assert.ok(!JSON.stringify(game.playerView(state, 1)).includes('"expose"'));
  move('hedge');
  checkViews();
  assert.deepEqual(state.ledger[0].entries.map(e => [e.points, e.delta]), [[2, 2], [0, -1], [0, 0]]);
  move('next');
  move('open');
  move('skip');
  move('skip');
  move('skip');
  assert.equal(state.ledger[1].entries[0].draft, null);
  move('next');
  for (const p of state.players) move('skip', p.seat);
  assert.equal(state.phase, 'REVEAL_SETTLE');
});

test('one global Freeze, only its initiator controls it, shared handoff hides before and after submission', () => {
  const html = fs.readFileSync(require.resolve('../public/ledgeraffair.html'), 'utf8');
  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/ledgeraffair'), 'utf8');
  assert.equal((html + renderer).match(/id="freeze"/g).length, 1);
  const online = table();
  online.move('freeze', 1);
  online.reject('resume');
  online.reject('end');
  online.reject('agree', 1);
  online.move('end', 1);
  assert.equal(online.state.phase, 'MATCH_END');
  const { state, move, reject } = table(2, true);
  for (const p of state.players) {
    reject('agree');
    reject('accept', 1);
    move('accept');
    move('agree');
  }
  for (const action of ['open', 'secret', 'admit', 'expose']) {
    assert.equal(game.playerView(state, 0).mine, null);
    move('accept');
    reject('accept');
    assert.ok(game.playerView(state, 0).mine.card);
    assert.equal(game.playerView(state, 1).mine, null);
    move('freeze');
    assert.equal(game.playerView(state, 0).mine, null);
    reject(action);
    move('resume');
    reject(action);
    move('accept');
    move(action);
    assert.equal(game.playerView(state, 0).mine, null);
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

test('six-digit rooms reject fifth seat, spectators, stale tokens and bypasses', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect();
  const extra = await connect();
  const { roomId } = await request(host, 'create_room', { game: game.name }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  for (let i = 1; i < 4; i++) {
    const guest = await connect();
    await request(guest, 'join_room', { roomId }, 'room_joined');
  }
  await request(extra, 'join_room', { roomId }, 'error');
  const owner = await connect();
  const guest = await connect();
  const room = await request(owner, 'create_room', { game: game.name }, 'room_created');
  const join = { roomId: room.roomId };
  await request(extra, 'join_room', { ...join, resumeToken: 'expired' }, 'error');
  const joined = await request(guest, 'join_room', join, 'room_joined');
  await request(guest, 'player_ready', {}, 'room_update');
  const changed = await request(owner, 'set_option', { key: 'level', value: 3 }, 'room_update');
  assert.equal(changed.players.find(p => p.index === 1).ready, false);
  await request(owner, 'start_game', {}, 'error');
  await request(guest, 'player_ready', {}, 'room_update');
  const { state } = await request(owner, 'start_game', {}, 'game_started');
  assert.equal(state.level, 3);
  await request(extra, 'join_room', join, 'error');
  await request(owner, 'game_restart', {}, 'error');
  await request(owner, 'common:freeze', {}, 'error');
  const revision = state.revision;
  await request(owner, 'game_move', { action: 'agree', revision }, 'game_state', revision);
  const draft = await request(guest, 'game_move', { action: 'agree', revision }, 'game_state', revision + 1);
  const own = await request(owner, 'game_move', { action: 'secret', revision: revision + 1 }, 'game_state', revision + 1);
  assert.ok(!JSON.stringify(own).includes(draft.state.mine.card.text));
  const resumed = await request(extra, 'join_room', { ...join, resumeToken: joined.resumeToken }, 'room_joined');
  assert.deepEqual(resumed.state.mine, draft.state.mine);
  assert.ok(!JSON.stringify(resumed).includes('"secret"'));
  const local = await connect();
  const shared = await request(local, 'create_room', { game: game.name, shared: true }, 'room_created');
  await request(await connect(), 'join_room', { roomId: shared.roomId }, 'error');
  await request(local, 'set_option', { key: 'count', value: 4 }, 'room_update');
  const started = await request(local, 'start_game', {}, 'game_started');
  assert.equal(started.state.players.length, 4);
  assert.equal(started.state.handoff, true);
});

test('shared renderer removes the secret synchronously and waits for confirmation after handoff', () => {
  const { state, move } = table(2, true);
  const elements = { board: {}, status: {}, freeze: {}, leave: {} };
  const sent = [];
  const socket = { readyState: 1, send: raw => sent.push(JSON.parse(raw)) };
  const source = fs.readFileSync(require.resolve('../public/js/renderers/ledgeraffair'), 'utf8');
  require('node:vm').runInNewContext(source, {
    PartyUI: { begin: () => true, end() {}, seatLabel: i => (i + 1) + ' 号' },
    document: { getElementById: id => elements[id], addEventListener() {} },
    window: { addEventListener() {} }, location: { search: '?room=123456' },
    sessionStorage: { getItem: () => 'token' },
    WebSocket: class { static OPEN = 1; constructor() { return socket; } },
    URLSearchParams
  });
  function receive(type) {
    socket.onmessage({ data: JSON.stringify({
      type, playerIndex: 0, players: [{ index: 0, isHost: true }], state: game.playerView(state, 0)
    }) });
  }
  receive('room_joined');
  assert.doesNotMatch(elements.board.innerHTML.split('class="seats"')[1], /正宫|暗线|账房|变量席|undefined/);
  for (const action of ['accept', 'agree', 'accept', 'agree', 'accept']) {
    move(action);
    receive('game_state');
    if (state.phase === 'SETUP' && !state.handoff) assert.match(elements.board.innerHTML, /进阶/);
  }
  const first = state.privateBySeat[0].card.text;
  assert.ok(elements.board.innerHTML.includes(first));
  elements.board.onclick({ target: { dataset: { action: 'open' } } });
  assert.match(elements.board.textContent, /遮蔽/);
  assert.equal(sent.at(-1).data.action, 'open');
  move('open');
  receive('game_state');
  assert.match(elements.board.innerHTML, /请把设备交给 2 号/);
  assert.ok(!elements.board.innerHTML.includes(first));
  assert.ok(!elements.board.innerHTML.includes(state.privateBySeat[1].card.text));
  assert.ok(!elements.freeze.hidden);
});
