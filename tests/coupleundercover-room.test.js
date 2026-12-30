'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const renderer = readFileSync(require.resolve('../public/js/renderers/coupleundercover'), 'utf8');

function render({ state, players }) {
  // Start a fresh renderer for each snapshot, as if a surviving player reloaded.
  const window = { gamePlayers: players, addEventListener() {} };
  const document = { getElementById: () => null, addEventListener() {} };
  const root = { contains: () => false, querySelector: () => null, querySelectorAll: () => [] };
  vm.runInNewContext(renderer, { window, document, PartyUI: { avatarLabel: (_, __, label) => label } });
  window.gameRenderers.get('coupleundercover').render(state, root, 0);
  return root.innerHTML;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('live undercover retains a disconnected seat but removes permanent departures from ballots and aborts below three', { timeout: 30000 }, async t => {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening',()=>process.send('ready'))"], {
    env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.04' },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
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
  async function until(peer, predicate, mark = 0) {
    for (let i = 0; i < 900; i++) {
      const result = peer.msgs.slice(mark).find(predicate);
      if (result) return result;
      await delay(10);
    }
    throw Error('Timed out waiting for room message');
  }
  const byType = (peer, type, mark = 0) => until(peer, msg => msg.type === type, mark);
  async function start(n) {
    const peers = await Promise.all(Array.from({ length: n }, connect));
    const host = peers[0];
    host.send('create_room', { game: 'coupleundercover', mode: 'swap', name: '甲' });
    const { roomId } = await byType(host, 'room_created');
    const tokens = [];
    for (let i = 1; i < n; i++) {
      peers[i].send('join_room', { roomId, name: '访客' + i });
      tokens[i] = (await byType(peers[i], 'room_joined')).resumeToken;
      const mark = host.msgs.length;
      peers[i].send('player_ready');
      await until(host, m => m.type === 'room_update' && m.players.some(p => p.index === i && p.ready), mark);
    }
    host.send('start_game');
    const deals = await Promise.all(peers.map(p => byType(p, 'game_started')));
    let view = deals[0].state;
    async function move(seat, action, fields = {}) {
      const mark = host.msgs.length;
      peers[seat].send('game_move', { action, revision: view.revision, ...fields });
      view = (await byType(host, 'game_state', mark)).state;
      return view;
    }
    await move(0, 'force');
    for (let i = 0; i < n; i++) await move(i, 'describe', { text: 'dot2 线索 ' + i });
    return { peers, host, roomId, tokens, deals, move, getView: () => view, setView: next => { view = next; } };
  }

  const four = await start(4);
  const { peers, host, roomId, tokens, deals, move } = four;
  const words = deals.map(d => d.state.myWord);
  const undercover = words.findIndex(word => words.filter(w => w === word).length === 1);
  const leaving = [1, 2, 3].find(i => i !== undercover);
  const voter = [1, 2, 3].find(i => i !== leaving);
  await move(0, 'vote', { target: leaving });
  await move(voter, 'vote', { target: leaving });
  await move(leaving, 'vote', { target: 0 });

  const old = peers[voter];
  old.w.close();
  await once(old.w, 'close');
  const resumed = peers[voter] = await connect();
  resumed.send('join_room', { roomId, resumeToken: tokens[voter] });
  const joined = await byType(resumed, 'room_joined');
  assert.equal(joined.playerIndex, voter);
  assert.equal(joined.state.myWord, words[voter]);
  assert.equal(joined.state.revision, four.getView().revision);
  assert.equal(joined.state.submitted[voter], true);
  assert.ok(joined.state.alive[voter]);

  const nickname = '离场小鹿';
  let mark = host.msgs.length;
  peers[leaving].send('common:set_nickname', { nickname });
  const renamed = await until(host, m => m.type === 'room_update' && m.players.some(p => p.index === leaving && p.name === nickname), mark);
  const clue = `<strong>${nickname}</strong> · dot2 线索 ${leaving}`;
  assert.ok(render({ state: four.getView(), players: renamed.players }).includes(clue));

  mark = host.msgs.length;
  peers[leaving].send('leave_room', { release: true });
  await until(host, m => m.type === 'player_left' && !m.players.some(p => p.index === leaving), mark);
  const afterMessage = await byType(host, 'game_state', mark);
  const after = afterMessage.state;
  assert.ok(!afterMessage.players.some(p => p.index === leaving));
  assert.ok(render(afterMessage).includes(clue), 'leaving must not replace the nickname on an earlier clue with a role');
  assert.ok(render(afterMessage).includes(`座位 ${leaving + 1} · ${nickname}<br>已离场`));
  for (const token of tokens.filter(Boolean)) assert.ok(!JSON.stringify(after).includes(token));
  four.setView(after);
  assert.equal(after.alive[leaving], false);
  assert.equal(after.departed[leaving], true);
  assert.equal(after.submitted[leaving], false);
  assert.equal(after.eliminated[leaving], null);
  assert.equal(after.submitted[0], false);
  assert.equal(after.submitted[voter], false);
  assert.doesNotMatch(JSON.stringify(after), /assignments|votes/);
  mark = host.msgs.length;
  host.send('game_move', { action: 'vote', revision: after.revision, target: leaving });
  assert.equal((await byType(host, 'error', mark)).code, 'g_invalid_action');
  const oldSeat = await connect();
  oldSeat.send('join_room', { roomId, resumeToken: tokens[leaving] });
  assert.match((await byType(oldSeat, 'error')).message, /座位已失效/);
  oldSeat.w.terminate();

  const active = [0, 1, 2, 3].filter(i => i !== leaving);
  for (const i of active) await move(i, 'vote', { target: i === undercover ? active.find(j => j !== i) : undercover });
  let view = four.getView();
  assert.equal(view.history[0].counts[leaving], null);
  assert.equal(view.history[0].out, undercover);
  await move(0, 'next');
  assert.notEqual(four.getView().task.partner, leaving);
  await move(0, 'skip');
  view = four.getView();
  assert.equal(view.winner, 'civilian');
  assert.equal(view.history[0].votes[leaving], null);
  assert.equal(view.assignments[leaving], null);
  const finalPage = render({ state: view, players: afterMessage.players });
  assert.ok(finalPage.includes(clue) && finalPage.includes(`<li>${nickname} · 已离场</li>`));

  // A different player may reuse the vacated nickname; logs remain seat-bound.
  mark = host.msgs.length;
  peers[voter].send('set_name', { name: nickname });
  await until(host, m => m.type === 'room_update' && m.players.some(p => p.index === voter && p.name === nickname), mark);
  const recover = await connect();
  recover.send('join_room', { roomId, resumeToken: tokens[voter] });
  const reloaded = await byType(recover, 'room_joined');
  assert.equal(reloaded.playerIndex, voter);
  assert.ok(render(reloaded).includes(clue));
  assert.ok(render(reloaded).includes(`<strong>${nickname}</strong> · dot2 线索 ${voter}`));
  peers.forEach(p => p.w.terminate());

  // A lost connection stays reserved briefly. Once that grace actually expires,
  // an initially three-person game ends neutrally, not as a fictitious two-player win.
  const three = await start(3);
  // A paused insufficient-seat round should not remain trapped behind the
  // pause modal after the owner has expired and the table is aborted.
  mark = three.host.msgs.length;
  three.peers[1].send('common:freeze');
  await until(three.host, m => m.type === 'common:snapshot' && m.common.frozen, mark);
  mark = three.host.msgs.length;
  three.peers[1].w.close();
  await once(three.peers[1].w, 'close');
  assert.equal(three.getView().alive[1], true);
  await until(three.host, m => m.type === 'player_left' && !m.players.some(p => p.index === 1), mark);
  const aborted = (await byType(three.host, 'game_state', mark)).state;
  assert.equal(aborted.phase, 'over');
  assert.equal(aborted.winner, -1);
  assert.equal(aborted.task, null);
  assert.equal(Object.hasOwn(aborted, 'assignments'), false);
  assert.equal(Object.hasOwn(aborted, 'myWord'), false);
  assert.equal(aborted.departed[1], true);
  await until(three.host, m => m.type === 'common:snapshot' && m.common.frozen === false, mark);
});

test('waiting room and game menu can open public undercover rules before the board exists or after settlement', () => {
  let sheet;
  const window = { addEventListener() {} };
  const document = { getElementById: () => null, addEventListener() {} };
  const ctx = { window, document, PartyUI: { dialog: (title, text) => { sheet = { title, text }; } } };
  vm.runInNewContext(renderer, ctx);
  vm.runInNewContext(readFileSync(require.resolve('../public/js/tutorials'), 'utf8'), ctx);
  window.showGameTutorial('coupleundercover');
  assert.ok(sheet, 'the room rules button must not silently do nothing');
  assert.match(sheet.title, /规则/);
  assert.match(sheet.text, /3–6 人/);
  assert.match(sheet.text, /私密|各投一票/);
  assert.doesNotMatch(sheet.text, /全员身份与词语|逐票回顾/);
});

test('the leave preview uses the same public seat thresholds as a real neutral table abort', () => {
  const game = require('../public/js/coupleundercover');
  const table = n => { const s = {}; game.initGame(s, n, 'light', {}, {}, () => 0); return s; };
  const preview = (s, seat) => !!game.playerView(s, seat)?.leaveAbortsTable;
  const three = table(3), four = table(4);
  assert.equal(preview(three, -1), false, 'spectator');
  assert.equal(preview(three), false, 'public handoff view');
  for (const i of [0, 1, 2]) assert.equal(preview(three, i), true);
  for (const i of [0, 1, 2, 3]) assert.equal(preview(four, i), false);
  game.onPlayerLeft(four, 2); // a remaining civilian seat
  assert.equal(four.winner, null);
  assert.equal(preview(four, 2), false, 'freed seat');
  assert.equal(preview(four, 0), true);
  game.onPlayerLeft(four, 0);
  assert.equal(four.winner, -1);
  assert.equal(preview(four, 1), false, 'already settled');

  // Four seats are still occupied, but only three are alive. Only a living
  // departure here aborts; exiting as the eliminated player is not an abort.
  const reveal = table(4);
  const move = (seat, action, data = {}) =>
    assert.equal(game.handleMove({ revision: reveal.revision, action, ...data }, reveal, seat, seat === 0), null);
  move(0, 'force');
  while (reveal.phase === 'describe') move(0, 'force');
  [2, 2, 1, 2].forEach((target, i) => move(i, 'vote', { target }));
  assert.equal(reveal.phase, 'reveal');
  assert.equal(preview(reveal, 2), false);
  assert.equal(preview(reveal, 1), true);
  game.onPlayerLeft(reveal, 1);
  assert.equal(reveal.winner, -1);
  assert.doesNotMatch(JSON.stringify(game.playerView(reveal, 0)), /assignments|myWord|votes/);
});
