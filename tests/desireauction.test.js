const test = require('node:test');
const assert = require('node:assert/strict');
const { once, on } = require('node:events');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const game = require('../games/desireauction');
const rules = require('../public/js/desireauction');

function table(count = 2, rounds = 5, options = {}) {
  const state = game.createState();
  state._options = { rounds, level: 3, disabled: [], ...options };
  rules.initGame(state, count, rounds, 'swap', () => 0);
  const move = (seat, action, extra = {}, isHost = seat === 0) =>
    rules.handleMove({ action, revision: state.revision, ...extra }, state, seat, () => 0, isHost);
  return { state, move };
}

const invalid = 'g_invalid_action';

test('starts directly in bidding using room level and disabled tag filters', () => {
  for (const level of [1, 2, 3]) assert.equal(rules.cards.filter(c => c.level === level).length, 12);
  assert.equal(new Set(rules.cards.map(c => c.text)).size, 36);
  const { state } = table(3, 5, { level: 1, disabled: ['告白', '吃醋'] });
  assert.equal(state.phase, 'bidding');
  assert.equal(state.round, 1);
  assert.equal(state.card.level, 1);
  assert.ok([state.card, ...state.deck].every(c =>
    c.level === 1 && !c.tags.includes('告白') && !c.tags.includes('吃醋')));
  const view = game.playerView(state, 0);
  assert.equal(view.card, null);
  assert.equal(view.deck, undefined);
  assert.ok(view.players.every(p => p.level === undefined && p.disabled === undefined));
});

test('an empty shared card pool ends peacefully', () => {
  const { state } = table(2, 5, { disabled: rules.tags });
  assert.equal(state.phase, 'finished');
  assert.equal(state.round, 0);
  assert.deepEqual(state.winners, []);
});

test('bids validate phase, revision, turn, minimum, balance and standing passes', () => {
  const { state, move } = table(4);
  assert.equal(move(1, 'bid', { amount: 10 }), invalid);
  assert.equal(move(0, 'bid', { amount: 9 }), invalid);
  assert.equal(move(0, 'bid', { amount: 10, revision: state.revision - 1 }), invalid);
  assert.equal(move(0, 'bid', { amount: 10 }), null);
  assert.equal(move(1, 'pass'), null);
  assert.equal(move(2, 'bid', { amount: 19 }), invalid);
  assert.equal(move(2, 'bid', { amount: 101 }), invalid);
  assert.equal(move(2, 'bid', { amount: 20.5 }), invalid);
  assert.equal(move(2, 'bid', { amount: 20 }), null);
  assert.equal(move(3, 'bid', { amount: 30 }), null);
  assert.equal(move(0, 'bid', { amount: 40 }), null);
  assert.equal(state.currentPlayer, 2);
  assert.equal(move(1, 'bid', { amount: 50 }), invalid);
});

test('buyer pays the closing price and earns a star only after unveiling the private task', () => {
  const { state, move } = table();
  move(0, 'bid', { amount: 20 });
  move(1, 'pass');
  assert.equal(state.phase, 'settlement');
  assert.deepEqual(state.players.map(p => p.coins), [80, 100]);
  assert.equal(game.playerView(state, 0).card, null);
  assert.equal(move(1, 'reveal'), invalid);
  assert.equal(move(0, 'complete'), invalid);
  assert.equal(move(0, 'reveal'), null);
  assert.equal(state.phase, 'task');
  const privateView = game.playerView(state, 0);
  assert.equal(privateView.card.actor, '伴侣甲');
  assert.equal(privateView.card.target, '伴侣乙');
  for (const seat of [1, -1]) {
    const view = game.playerView(state, seat);
    assert.equal(view.card, null);
    assert.ok(!JSON.stringify(view).includes(privateView.card.text));
  }
  assert.equal(move(1, 'skip'), invalid);
  assert.equal(move(0, 'complete'), null);
  assert.equal(state.players[0].stars, 1);
  assert.equal(state.round, 2);
});

test('skipping costs up to ten coins and an unsold round never charges anyone', () => {
  const { state, move } = table();
  move(0, 'bid', { amount: 15 });
  move(1, 'pass');
  assert.equal(move(0, 'skip'), null);
  assert.equal(state.players[0].coins, 75);
  move(1, 'bid', { amount: 95 });
  move(0, 'pass');
  assert.equal(move(1, 'skip'), null);
  assert.deepEqual(state.players.map(p => p.stars), [0, 0]);
  assert.deepEqual(state.players.map(p => p.coins), [75, 0]);
  move(0, 'pass');
  move(1, 'pass');
  assert.equal(state.phase, 'settlement');
  assert.equal(state.leader, null);
  assert.equal(move(state.currentPlayer, 'next'), null);
  assert.deepEqual(state.players.map(p => p.coins), [75, 0]);
});

test('Freeze masks all cards and only the trigger or verified host can resolve it', () => {
  const { state, move } = table(3);
  move(0, 'bid', { amount: 10 });
  move(1, 'pass');
  move(2, 'pass');
  move(0, 'reveal');
  assert.equal(move(1, 'freeze'), null);
  assert.deepEqual(game.getPendingActors(state), [1]);
  assert.equal(game.getCurrentActor(state), 1);
  assert.equal(game.playerView(state, 0).lot, null);
  assert.equal(game.playerView(state, 0).card, null);
  assert.equal(move(0, 'complete'), invalid);
  assert.equal(move(2, 'freeze'), invalid);
  assert.equal(move(2, 'resume'), invalid);
  assert.equal(move(0, 'resume'), null);
  assert.equal(game.playerView(state, 0).card, null);
  assert.equal(move(0, 'reveal'), null);
  assert.equal(move(2, 'freeze'), null);
  assert.equal(move(2, 'end'), null);
  assert.equal(state.phase, 'finished');
  assert.deepEqual(state.winners, []);
});

test('final ranking breaks star ties by remaining coins', () => {
  const { state, move } = table();
  for (const [seat, amount] of [[0, 20], [1, 10]]) {
    move(seat, 'bid', { amount });
    move(1 - seat, 'pass');
    move(seat, 'reveal');
    move(seat, 'complete');
  }
  for (let round = 3; round <= 5; round++) {
    assert.equal(state.round, round);
    move(state.currentPlayer, 'pass');
    move(state.currentPlayer, 'pass');
    move(state.currentPlayer, 'next');
  }
  assert.equal(state.phase, 'finished');
  assert.deepEqual(state.players.map(p => p.stars), [1, 1]);
  assert.deepEqual(state.winners, [1]);
});

test('a six-digit room resumes valid tokens, rejects removed tokens, and filters cards by seat', { timeout: 15000 }, async t => {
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

  const host = await connect();
  const { roomId } = await request(host, 'create_room', { game: 'desireauction' }, 'room_created');
  assert.match(roomId, /^\d{6}$/);
  const guest = await connect();
  const { resumeToken, playerIndex } = await request(guest, 'join_room', { roomId }, 'room_joined');
  guest.close();
  await once(guest, 'close');
  const resumed = await connect();
  const joined = await request(resumed, 'join_room', { roomId, resumeToken, game: 'desireauction' }, 'room_joined');
  assert.equal(joined.playerIndex, playerIndex);
  assert.equal(joined.resumeToken, resumeToken);
  resumed.close();
  await once(resumed, 'close');
  await request(host, 'kick_player', { playerIndex }, 'room_update');
  const stale = await connect();
  await request(stale, 'join_room', { roomId, resumeToken, invite: true }, 'error');
  const next = await connect();
  const replacement = await request(next, 'join_room', { roomId }, 'room_joined');
  assert.equal(replacement.playerIndex, playerIndex);
  assert.notEqual(replacement.resumeToken, resumeToken);

  await request(host, 'set_option', { key: 'rounds', value: 15 }, 'room_update');
  await request(next, 'player_ready', {}, 'room_update');
  let { state } = await request(host, 'start_game', {}, 'game_started');
  assert.equal(state.phase, 'bidding');
  assert.equal(state.rounds, 15);
  const sendMove = (ws, move, expected = 'game_state') =>
    request(ws, 'game_move', { revision: state.revision, ...move }, expected, state.revision + 1);
  await sendMove(next, { action: 'bid', amount: 10 }, 'error');
  ({ state } = await sendMove(host, { action: 'bid', amount: 10 }));
  ({ state } = await sendMove(next, { action: 'pass' }));
  assert.equal(state.phase, 'settlement');
  assert.equal(state.card, null);
  assert.equal(state.deck, undefined);

  const guestStates = on(next, 'message');
  const buyer = await sendMove(host, { action: 'reveal' });
  assert.ok(buyer.state.card.text);
  for await (const [raw] of guestStates) {
    const msg = JSON.parse(raw);
    if (msg.state?.revision !== buyer.state.revision) continue;
    assert.equal(msg.state.card, null);
    assert.equal(msg.state.deck, undefined);
    break;
  }
});

test('MCP get_rules returns confirmation and move formats for desireauction', { timeout: 15000 }, async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const mcp = path.resolve(__dirname, '../mcp');
  if (!fs.existsSync(path.join(mcp, 'node_modules/@modelcontextprotocol/client'))) {
    return t.skip('run npm ci in mcp/ first');
  }
  const mcpRequire = require('node:module').createRequire(path.join(mcp, 'package.json'));
  const { Client } = mcpRequire('@modelcontextprotocol/client');
  const { StdioClientTransport } = mcpRequire('@modelcontextprotocol/client/stdio');
  const client = new Client({ name: 'desireauction-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(mcp, 'server.js')] }));
  const result = await client.callTool({ name: 'get_rules', arguments: { game: 'desireauction' } });
  assert.ok(!result.isError);
  const { game: id, moveGuide } = JSON.parse(result.content[0].text);
  assert.equal(id, 'desireauction');
  assert.match(moveGuide, /action:"bid",amount:10/);
  assert.match(moveGuide, /revision:state\.revision/);
});

test('MCP actor hints track the current bidder and only the Freeze initiator', () => {
  const { state, move } = table(3);
  assert.deepEqual(game.getPendingActors(state), [0]);
  move(0, 'bid', { amount: 10 });
  assert.deepEqual(game.getPendingActors(state), [1]);
  move(2, 'freeze');
  assert.deepEqual(game.getPendingActors(state), [2]);
  assert.equal(game.getCurrentActor(state), 2);
  move(2, 'resume');
  assert.deepEqual(game.getPendingActors(state), [1]);
});

test('same-screen snapshots restore exact private deck, round, bidder, pause, task and draw cooldown without a visible task', () => {
  const deckLib = require('../public/js/party-deck');
  const { state, move } = table(3, 5);
  move(0, 'bid', { amount: 20 });
  move(1, 'pass');
  const snapshot1 = JSON.parse(JSON.stringify(rules.exportLocal(state)));
  let restored = rules.restoreLocal(snapshot1, 'swap');
  assert.ok(restored);
  assert.deepEqual(restored, { ...state, revealed: false });
  assert.deepEqual(deckLib.getTracker(restored).recentKeys('desireauction'), deckLib.getTracker(state).recentKeys('desireauction'));
  const apply = (s, seat, action) => rules.handleMove({ revision: s.revision, action }, s, seat, () => 0, true);
  assert.equal(apply(restored, 2, 'pass'), null);
  assert.equal(restored.phase, 'settlement');
  assert.deepEqual(restored.players.map(p => p.coins), [80, 100, 100]);
  assert.equal(apply(restored, 0, 'reveal'), null);
  assert.ok(rules.playerView(restored, 0).card.text);
  const snapshot2 = JSON.parse(JSON.stringify(rules.exportLocal(restored)));
  const resumed = rules.restoreLocal(snapshot2, 'swap');
  assert.equal(resumed.phase, 'task');
  assert.equal(resumed.revision, restored.revision);
  assert.deepEqual(resumed.card, restored.card);
  assert.equal(rules.playerView(resumed, 0).card, null, 'reload must not auto-reveal the task');
  assert.equal(apply(resumed, 0, 'reveal'), null);
  assert.equal(apply(resumed, 0, 'freeze'), null);
  const paused = rules.restoreLocal(JSON.parse(JSON.stringify(rules.exportLocal(resumed))), 'swap');
  assert.equal(paused.frozenBy, 0);
  assert.equal(rules.playerView(paused, 0).lot, null);
  assert.equal(apply(paused, 0, 'complete'), invalid);
  assert.equal(apply(paused, 0, 'resume'), null);
  assert.equal(apply(paused, 0, 'reveal'), null);
  assert.equal(apply(paused, 0, 'complete'), null);
  assert.equal(paused.round, 2);
  assert.equal(paused.players[0].stars, 1);
  assert.notEqual(paused.card.text, restored.card.text);
  assert.equal(rules.playerView(paused, 0).deck, undefined);
  const malformed = JSON.parse(JSON.stringify(snapshot1));
  malformed.state.deck[0].text = 'invalid card';
  assert.equal(rules.restoreLocal(malformed, 'swap'), null);
  assert.equal(rules.restoreLocal(snapshot1, 'couple'), null);
});

test('formal auction departure ends the entire table neutrally with an explicit reason and no private task', () => {
  const { state, move } = table(3);
  move(0, 'bid', { amount: 10 });
  move(1, 'pass');
  move(2, 'pass');
  move(0, 'reveal');
  move(0, 'freeze');
  game.onPlayerLeft(state, 1);
  const ended = game.playerView(state, 0);
  assert.equal(ended.phase, 'finished');
  assert.equal(ended.winner, -1);
  assert.deepEqual(ended.winners, []);
  assert.equal(ended.endReason, 'player_left');
  assert.equal(ended.departedSeat, 1);
  assert.match(ended.notice, /2 号玩家.*离场.*本桌.*结束/);
  assert.equal(ended.frozenBy, null);
  assert.equal(ended.card, null);
  assert.equal(ended.lot, null);
  rules.initGame(state, 3, 5, 'swap', () => 0);
  assert.equal(game.playerView(state, 0).endReason, undefined);
  assert.equal(state.round, 1);
});
