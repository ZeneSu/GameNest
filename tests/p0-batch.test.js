'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once, on } = require('node:events');
const WebSocket = require('ws');

const PartyDeck = require('../public/js/party-deck');
const PartyMode = require('../public/js/party-mode');
const truthdare = require('../games/truthdare');

async function startServer(t) {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(
    process.execPath,
    ['-e', "require('./server').server.once('listening', () => process.send('ready'))"],
    {
      env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.02' },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    }
  );
  t.after(() => server.kill());
  await once(server, 'message');

  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    t.after(() => ws.terminate());
    await once(ws, 'open');
    return ws;
  }

  function waitForType(ws, types, timeoutMs = 4000) {
    const wanted = new Set(Array.isArray(types) ? types : [types]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.off('message', onMsg);
        reject(new Error('Timed out waiting for ' + [...wanted].join('/')));
      }, timeoutMs);
      function onMsg(raw) {
        const msg = JSON.parse(raw.toString());
        if (wanted.has(msg.type)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(msg);
        }
      }
      ws.on('message', onMsg);
    });
  }

  async function request(ws, type, data, expected) {
    const p = waitForType(ws, expected ? [expected, 'error'] : ['error']);
    ws.send(JSON.stringify({ type, data }));
    const msg = await p;
    if (expected) assert.equal(msg.type, expected, `expected ${expected}, got ${JSON.stringify(msg)}`);
    return msg;
  }

  return { port, connect, waitForType, request };
}

test('party-deck avoids short-term repeats, respects cooldown across pool resets, and resets when exhausted', () => {
  const pool = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'];
  const tracker = PartyDeck.createTracker({ cooldown: 4, icebreakerRounds: 0 });

  // Full first cycle: all 8 items drawn once with zero duplicates.
  const firstCycle = [];
  for (let i = 0; i < pool.length; i++) {
    firstCycle.push(PartyDeck.pick(pool, { tracker, namespace: 'demo' }));
  }
  assert.equal(new Set(firstCycle).size, pool.length);

  // Continue for 2 more full cycles (24 draws total): pool resets smoothly and
  // no item repeats within the cooldown window of 4 draws, even right after reset.
  const history = firstCycle.slice();
  for (let i = 0; i < pool.length * 2; i++) {
    const picked = PartyDeck.pick(pool, { tracker, namespace: 'demo' });
    assert.ok(pool.includes(picked));
    const recentWindow = history.slice(-4);
    assert.ok(
      !recentWindow.includes(picked),
      `draw #${history.length + 1} repeated "${picked}" within cooldown window [${recentWindow.join(', ')}]`
    );
    history.push(picked);
  }
  assert.equal(history.length, 24);

  // Small pool smaller than cooldown resets without deadlocking or repeating back-to-back.
  const smallPool = ['a', 'b', 'c'];
  const smallTracker = PartyDeck.createTracker({ cooldown: 6, icebreakerRounds: 0 });
  const smallHistory = [];
  for (let i = 0; i < 12; i++) {
    const picked = PartyDeck.pick(smallPool, { tracker: smallTracker, namespace: 'small' });
    if (smallHistory.length >= 2) {
      assert.ok(!smallHistory.slice(-2).includes(picked), `small pool repeated "${picked}" too soon`);
    }
    smallHistory.push(picked);
  }
  assert.equal(new Set(smallHistory).size, 3);
});

test('party-deck pickMany respects icebreaker fallback and strictExclude without duplicate draws', () => {
  const pool = [
    { id: 'l1', level: 1, text: 'light-1' },
    { id: 'm1', level: 2, text: 'med-1' },
    { id: 'm2', level: 2, text: 'med-2' },
  ];
  const state = {};
  const tracker = PartyDeck.createTracker({ cooldown: 2, icebreakerRounds: 2 });
  PartyDeck.bindState(state, tracker);

  // Even when icebreakerRounds=2 has only 1 light card, pickMany(3) fills all 3 distinct items.
  const batch = PartyDeck.pickMany(pool, 3, {
    state,
    namespace: 'mix',
    keyOf: c => c.id,
    tierOf: c => c.level,
    roundFor: i => i + 1,
  });
  assert.equal(batch.length, 3);
  assert.equal(batch[0].id, 'l1');
  assert.equal(new Set(batch.map(c => c.id)).size, 3);

  // Asking for more items than exist stops cleanly without recording extra draws.
  const drawsBefore = tracker.draws('strict');
  const over = PartyDeck.pickMany(pool, 5, {
    state,
    namespace: 'strict',
    keyOf: c => c.id,
  });
  assert.equal(over.length, 3);
  assert.equal(tracker.draws('strict') - drawsBefore, 3);
});

test('truthdare deal -> limitDecks -> pick works during icebreaker rounds without repeating cards', () => {
  const state = truthdare.createState();
  const tracker = PartyDeck.createTracker({ cooldown: 6, icebreakerRounds: 2 });
  state._mode = 'couple';
  state._options = { mode: 'couple', intensity: 'medium' };
  PartyDeck.bindState(state, tracker);
  truthdare.initGame(state, 2);

  // Rounds 1-2: icebreaker cards are dealt and must survive limitDecks('medium') before pick.
  const seenTexts = new Set();
  for (let round = 1; round <= 4; round++) {
    const actor = state.currentPlayer;
    truthdare.limitDecks(state, 'medium');
    assert.equal(truthdare.handleMove({ action: 'deal', kind: 'truth' }, state, actor, 'P' + actor), null);
    assert.equal(state.pendingChoices.length, 2);
    if (round <= 2) {
      assert.ok(state.pendingChoices.every(c => c.deck === 'icebreaker'));
    } else {
      assert.ok(state.pendingChoices.every(c => c.deck === 'party'));
    }
    for (const c of state.pendingChoices) {
      assert.ok(!seenTexts.has(c.text), `duplicate truthdare card drawn: ${c.text}`);
      seenTexts.add(c.text);
    }
    // Simulate server calling limitDecks again right before the pick move.
    truthdare.limitDecks(state, 'medium');
    assert.equal(truthdare.handleMove({ action: 'pick', index: 0 }, state, actor, 'P' + actor), null);
    assert.ok(state.currentCard);
    assert.equal(truthdare.handleMove({ action: 'complete' }, state, actor, 'P' + actor), null);
  }
});

test('random room creation respects candidates, excludeGame, and couple/swap mode isolation', { timeout: 15000 }, async t => {
  const { connect, request } = await startServer(t);

  // Respects candidates + excludeGame deterministically when 2 candidates & 1 excluded.
  const ws1 = await connect();
  const r1 = await request(ws1, 'create_room', {
    random: true,
    candidates: ['truthdare', 'lovedice'],
    excludeGame: 'truthdare',
    mode: 'couple',
  }, 'room_created');
  assert.equal(r1.game, 'lovedice');
  assert.equal(r1.randomPicked, true);
  assert.equal(r1.mode, 'couple');
  assert.ok(!PartyMode.containsBlacklisted(r1.common.seats), 'couple seats must not leak swap roles');

  // Couple mode without candidates never picks 3+-only games (pairquiz / coupleundercover).
  let prevGame = 'lovedice';
  for (let i = 0; i < 8; i++) {
    const ws = await connect();
    const msg = await request(ws, 'create_room', {
      random: true,
      mode: 'couple',
      excludeGame: prevGame,
    }, 'room_created');
    assert.equal(msg.mode, 'couple');
    assert.notEqual(msg.game, prevGame, 'excludeGame should avoid repeating the previous random game');
    assert.ok(msg.minPlayers <= 2, `couple random picked ${msg.game} with minPlayers=${msg.minPlayers}`);
    assert.ok(!PartyMode.containsBlacklisted(msg.common.seats));
    prevGame = msg.game;
  }

  // Invalid or mode-incompatible candidate lists are rejected rather than silently ignored.
  const wsErr = await connect();
  const errInvalid = await request(wsErr, 'create_room', {
    random: true,
    candidates: ['chess', 'not_a_game'],
    mode: 'couple',
  }, 'error');
  assert.equal(errInvalid.type, 'error');

  const errCoupleOnly3p = await request(wsErr, 'create_room', {
    random: true,
    candidates: ['coupleundercover'],
    mode: 'couple',
  }, 'error');
  assert.equal(errCoupleOnly3p.type, 'error');

  const errSwapOnly2p = await request(wsErr, 'create_room', {
    random: true,
    candidates: ['greenhat'],
    mode: 'swap',
  }, 'error');
  assert.equal(errSwapOnly2p.type, 'error');
});

test('unpublished games cannot be randomly discovered but direct creation and invite joining still work', { timeout: 15000 }, async t => {
  const { port, connect, request } = await startServer(t);
  const hidden = ['couplequiz', 'couplemono', 'heartcards', 'pairquiz', 'permission', 'ledgeraffair', 'redline', 'greenhat'];
  const host = await connect();
  await request(host, 'create_room', { random: true, candidates: hidden, mode: 'swap' }, 'error');
  const direct = await request(host, 'create_room', { game: 'heartcards', mode: 'swap' }, 'room_created');
  assert.equal(direct.game, 'heartcards');
  const listed = await (await fetch('http://127.0.0.1:' + port + '/api/rooms?mode=swap')).json();
  assert.ok(!listed.rooms.some(room => room.roomId === direct.roomId));
  const guest = await connect();
  const joined = await request(guest, 'join_room', { roomId: direct.roomId }, 'room_joined');
  assert.equal(joined.game, 'heartcards');
  await request(host, 'switch_game', { game: 'random', candidates: hidden }, 'error');
  const visible = await request(host, 'switch_game', { game: 'random', candidates: ['truthdare', ...hidden] }, 'game_switched');
  assert.equal(visible.game, 'truthdare');
});

test('switch_game allows under-minPlayers waiting room switches and enforces host-only, maxPlayers, freeze, state reset, broadcast, and couple isolation', { timeout: 15000 }, async t => {
  const { connect, waitForType, request } = await startServer(t);
  const host = await connect();

  const created = await request(host, 'create_room', { game: 'truthdare', mode: 'couple' }, 'room_created');
  const roomId = created.roomId;
  const hostToken = created.resumeToken;

  // 1. 1-player waiting room can switch to a minPlayers=2 game (minPlayers is checked on start, not switch).
  const soloSwitched = await request(host, 'switch_game', { game: 'lovedice' }, 'game_switched');
  assert.equal(soloSwitched.roomId, roomId);
  assert.equal(soloSwitched.previousGame, 'truthdare');
  assert.equal(soloSwitched.game, 'lovedice');
  assert.equal(soloSwitched.mode, 'couple');
  assert.equal(soloSwitched.phase, 'lobby');
  assert.equal(soloSwitched.minPlayers, 2);
  assert.equal(soloSwitched.players.length, 1);
  assert.equal(soloSwitched.resumeToken, hostToken);
  assert.ok(!PartyMode.containsBlacklisted(soloSwitched.common.seats), 'couple mode seats must not leak swap roles');

  // 2. 1-player waiting room random switch works (filters by maxPlayers & mode, excludes current game).
  const soloRand = await request(host, 'switch_game', { game: 'random' }, 'game_switched');
  assert.equal(soloRand.roomId, roomId);
  assert.notEqual(soloRand.game, 'lovedice');
  assert.equal(soloRand.mode, 'couple');
  assert.equal(soloRand.players.length, 1);
  assert.ok(soloRand.minPlayers <= 2 && soloRand.maxPlayers >= 1);
  assert.ok(!PartyMode.containsBlacklisted(soloRand.common.seats));

  if (soloRand.game !== 'truthdare') {
    await request(host, 'switch_game', { game: 'truthdare' }, 'game_switched');
  }

  const guest1 = await connect();
  const joined1 = await request(guest1, 'join_room', { roomId }, 'room_joined');
  const guest1Token = joined1.resumeToken;
  assert.equal(joined1.roomId, roomId);

  // Host sets intensity to heavy and guest readies up so we can verify state reset + intensity preservation.
  await request(host, 'common:set_intensity', { intensity: 'heavy' }, 'common:snapshot');
  await request(guest1, 'player_ready', {}, 'room_update');

  // 3. Non-host is rejected.
  const nonHostErr = await request(guest1, 'switch_game', { game: 'lovedice' }, 'error');
  assert.match(nonHostErr.message, /房主/);

  // 4. Successful switch keeps roomId, players, tokens, mode & intensity, resets ready/phase, and broadcasts to all.
  const hostSwitchP = waitForType(host, 'game_switched');
  const guestSwitchP = waitForType(guest1, 'game_switched');
  host.send(JSON.stringify({ type: 'switch_game', data: { game: 'lovedice' } }));
  const [hostSwitched, guestSwitched] = await Promise.all([hostSwitchP, guestSwitchP]);

  assert.equal(hostSwitched.roomId, roomId);
  assert.equal(guestSwitched.roomId, roomId);
  assert.equal(hostSwitched.previousGame, 'truthdare');
  assert.equal(hostSwitched.game, 'lovedice');
  assert.equal(guestSwitched.game, 'lovedice');
  assert.equal(hostSwitched.mode, 'couple');
  assert.equal(guestSwitched.mode, 'couple');
  assert.equal(hostSwitched.phase, 'lobby');
  assert.equal(hostSwitched.players.length, 2);
  assert.equal(guestSwitched.players.length, 2);
  assert.equal(hostSwitched.resumeToken, hostToken);
  assert.equal(guestSwitched.resumeToken, guest1Token);
  assert.equal(hostSwitched.common.intensity, 'heavy');
  assert.ok(hostSwitched.players.every(p => !p.ready), 'ready state must reset on switch_game');
  assert.ok(!PartyMode.containsBlacklisted(hostSwitched.common.seats), 'couple mode seats must not leak swap roles');

  // 5. Random switch excludes current game and keeps couple mode & 2-player fit.
  const randHostP = waitForType(host, 'game_switched');
  const randGuestP = waitForType(guest1, 'game_switched');
  host.send(JSON.stringify({ type: 'switch_game', data: { game: 'random' } }));
  const [randHost, randGuest] = await Promise.all([randHostP, randGuestP]);
  assert.equal(randHost.roomId, roomId);
  assert.equal(randGuest.roomId, roomId);
  assert.notEqual(randHost.game, 'lovedice');
  assert.equal(randHost.game, randGuest.game);
  assert.ok(randHost.minPlayers <= 2 && randHost.maxPlayers >= 2);
  assert.ok(!PartyMode.containsBlacklisted(randHost.common.seats));

  // 6. Switch to standalone couplemono in couple mode uses couple labels (玩家A/玩家B) and marks standalone: true.
  const monoHostP = waitForType(host, 'game_switched');
  const monoGuestP = waitForType(guest1, 'game_switched');
  host.send(JSON.stringify({ type: 'switch_game', data: { game: 'couplemono' } }));
  const [monoHost, monoGuest] = await Promise.all([monoHostP, monoGuestP]);
  assert.equal(monoHost.standalone, true);
  assert.equal(monoGuest.standalone, true);
  assert.equal(monoHost.game, 'couplemono');
  assert.equal(monoHost.roomId, roomId);
  assert.deepEqual(monoHost.state.players.map(p => p.name), ['玩家A', '玩家B']);
  assert.ok(!PartyMode.containsBlacklisted(monoHost.state));

  // Switch back from couplemono to truthdare (resets isPrivate and keeps roomId/players).
  const backHostP = waitForType(host, 'game_switched');
  const backGuestP = waitForType(guest1, 'game_switched');
  host.send(JSON.stringify({ type: 'switch_game', data: { game: 'truthdare' } }));
  const [backHost, backGuest] = await Promise.all([backHostP, backGuestP]);
  assert.equal(backHost.game, 'truthdare');
  assert.equal(backGuest.game, 'truthdare');
  assert.equal(backHost.isPrivate, false);
  assert.equal(backHost.standalone, false);

  // 7. After repeated switches the couple room is still locked: neither a third guest nor a 3-player game can enter.
  const guest2 = await connect();
  assert.equal((await request(guest2, 'join_room', { roomId }, 'error')).code, 'ROOM_FULL');
  assert.match((await request(host, 'switch_game', { game: 'coupleundercover' }, 'error')).message, /双人/);

  // 8. Frozen room rejects switch_game until unfrozen.
  await request(host, 'common:freeze', {}, 'common:snapshot');
  const frozenErr = await request(host, 'switch_game', { game: 'lovedice' }, 'error');
  assert.match(frozenErr.message, /暂停/);
});

test('all published couple rooms keep two seats through invites, resume, settings and switches; multiplayer stays independent', { timeout: 20000 }, async t => {
  const { connect, request } = await startServer(t);
  const host = await connect(), guest = await connect(), extra = await connect();
  const games = [...require('../games/lib/launch').LAUNCHED_GAMES]
    .filter(id => PartyMode.isLobbyPublished(id) && id !== 'coupleundercover');
  assert.equal(games.length, 11);
  for (const game of games) {
    const host = await connect(), guest = await connect();
    const made = await request(host, 'create_room', { game, mode: 'couple' }, 'room_created');
    assert.match(made.roomId, /^\d{6}$/);
    assert.equal(made.mode, 'couple');
    assert.equal(made.maxPlayers, 2, game);
    if (made.common.limits) assert.deepEqual(made.common.limits, { min: 2, max: 2 }, game);
    const joined = await request(guest, 'join_room', { roomId: made.roomId, invite: true, expectedMode: 'couple' }, 'room_joined');
    assert.equal(joined.maxPlayers, 2);
    assert.deepEqual(joined.common.seats.map(s => s.label), ['玩家A', '玩家B']);
    assert.equal((await request(extra, 'join_room', { roomId: made.roomId, invite: true }, 'error')).code, 'ROOM_FULL');
  }
  const room = await request(host, 'create_room', { game: 'adventure', mode: 'couple' }, 'room_created');
  const { roomId } = room;
  await request(host, 'common:set_count', { count: '4' }, 'common:error');
  await request(host, 'set_option', { key: 'count', value: 4 }, 'error');
  await request(host, 'set_option', { key: 'play', value: 'party' }, 'error');
  await request(host, 'common:set_count', { count: 'auto' }, 'common:snapshot');
  const join = await request(guest, 'join_room', { roomId }, 'room_joined');
  const resumed = await request(extra, 'join_room', { roomId, resumeToken: join.resumeToken }, 'room_joined');
  assert.equal(resumed.playerIndex, join.playerIndex);
  assert.equal(resumed.resumeToken, join.resumeToken);
  assert.equal(resumed.maxPlayers, 2);
  assert.equal((await request(host, 'switch_game', { game: 'random', candidates: ['truthdare', 'coupleundercover'] }, 'game_switched')).game, 'truthdare');
  const another = await connect();
  assert.equal((await request(another, 'join_room', { roomId }, 'error')).code, 'ROOM_FULL');
  await request(another, 'create_room', { game: 'coupleundercover', mode: 'couple' }, 'error');
  const multi = await request(another, 'create_room', { game: 'coupleundercover', mode: 'swap' }, 'room_created');
  assert.ok(multi.maxPlayers >= 3);
  assert.equal((await request(await connect(), 'join_room', { roomId: multi.roomId, expectedMode: 'couple' }, 'error')).code, 'ROOM_MODE_MISMATCH');
  for (let i = 1; i < 3; i++) {
    const accepted = await request(await connect(), 'join_room', { roomId: multi.roomId, invite: true }, 'room_joined');
    assert.equal(accepted.playerIndex, i);
    assert.equal(accepted.mode, 'swap');
  }
});
