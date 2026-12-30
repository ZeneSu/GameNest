'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

const { LAUNCHED_GAMES } = require('../games/lib/launch');
const common = require('../games/lib/common');
const PartyLudo = require('../public/js/party-ludo');
const ludoGame = require('../games/partyludo');
const ludoThemes = require('../public/party-ludo.json');
const pairquizGame = require('../games/pairquiz');
const PairQuiz = require('../public/js/pairquiz');
const pairquizDeck = require('../public/pairquiz.json');
const Crown = require('../public/js/crown');
const PartyMode = require('../public/js/party-mode');

const rootDir = path.resolve(__dirname, '..');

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
      env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.05' },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    }
  );
  t.after(() => server.kill());
  await once(server, 'message');

  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    t.after(() => ws.terminate());
    await once(ws, 'open');
    const queue = [];
    const waiters = [];
    ws.on('message', raw => {
      const msg = JSON.parse(raw.toString());
      const idx = waiters.findIndex(w => w.pred(msg));
      if (idx >= 0) waiters.splice(idx, 1)[0].resolve(msg);
      else queue.push(msg);
    });
    return {
      ws,
      send(type, data) { ws.send(JSON.stringify({ type, data })); },
      waitFor(pred, timeoutMs = 4000) {
        const idx = queue.findIndex(pred);
        if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('timeout waiting for message')), timeoutMs);
          waiters.push({ pred, resolve: msg => { clearTimeout(timer); resolve(msg); } });
        });
      },
    };
  }

  return { port, connect };
}

test('invariants: keeps 20 launched games, dual couple/swap modules, and unchanged pairquiz question count', () => {
  assert.equal(LAUNCHED_GAMES.size, 20);
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.match(indexHtml, /data-mode="couple"/);
  assert.match(indexHtml, /data-mode="swap"/);
  assert.equal(pairquizDeck.length, 48);
  const s = PairQuiz.createState();
  PairQuiz.initGame(s, 2, pairquizDeck, 'swap');
  assert.equal(s.questions.length, 36);
  assert.equal(s.reserve.length, 12);
});

test('1 & 11. couple copy/seats stay consistent and pairquiz allows 2 players online and locally', () => {
  // pairquiz minPlayers = 2 (no longer contradicts 2-player label)
  assert.equal(pairquizGame.minPlayers, 2);
  assert.equal(pairquizGame.maxPlayers, 4);
  const state = pairquizGame.createState();
  pairquizGame.initGame(state, 2);
  assert.equal(state.mode, 'couple');
  assert.equal(state.minActive, 2);
  while (state.phase === 'answer') {
    for (const seat of pairquizGame.getPendingActors(state)) {
      const view = pairquizGame.playerView(state, seat);
      assert.equal(pairquizGame.handleMove({ action: 'answer', id: view.question.id, choice: 0 }, state, seat), null);
    }
  }
  assert.equal(state.phase, 'over');
  assert.equal(state.results.length, 1);

  // common.publicSnapshot respects minPlayers=3 for coupleundercover with 1 player seated
  const host = {};
  const cuRoom = {
    game: 'coupleundercover',
    mode: 'couple',
    common: common.create('coupleundercover', { minPlayers: 3, maxPlayers: 6 }, 'couple'),
    hostWS: host,
    players: new Map([[host, { name: 'A', index: 0 }]]),
  };
  const snap = common.publicSnapshot(cuRoom, host);
  assert.equal(snap.count, '3');

  // CoupleBomb setup copy no longer contradicts 2-4 player selector with "双人"
  const cbSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/couplebomb.js'), 'utf8');
  assert.doesNotMatch(cbSrc, /情侣模式 · 双人同屏不传机/);
  // CoupleQuiz rules do not leak blacklisted term "第三位"
  const cqSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/couplequiz.js'), 'utf8');
  assert.doesNotMatch(cqSrc, /第三位/);
  // PairQuiz renderer and tutorial do not say "不足三人" / "三人或四人参加"
  const pqRenderer = fs.readFileSync(path.join(rootDir, 'public/js/renderers/pairquiz.js'), 'utf8');
  assert.doesNotMatch(pqRenderer, /参与人数不足三人/);
  const tutorials = fs.readFileSync(path.join(rootDir, 'public/js/tutorials.js'), 'utf8');
  assert.doesNotMatch(tutorials, /三人或四人参加/);
  // PartyMode cleans lovedice 2-4 role copy in couple mode
  const cleaned = PartyMode.cleanText('两人情侣对局，三到四人自愿扮演虚构成年角色。逐次加叫或开盅，输家抽任务。', 'couple');
  assert.doesNotMatch(cleaned, /两人情侣对局/);
});

test('2. pause and resume preserves in-progress inputs in couplemono, coupleundercover, and pairquiz', () => {
  // PairQuiz preserves free-text note and chosen option across freeze/unfreeze
  let unlock, button, skipBtn, confirmBtn, choicesBox, noteInput;
  const root = {
    set innerHTML(html) {
      this.page = html;
      button = { isConnected: true };
      skipBtn = { disabled: false, textContent: '跳过', setAttribute() {}, removeAttribute() {} };
      confirmBtn = { disabled: true, textContent: '确认答案', setAttribute() {}, removeAttribute() {} };
      noteInput = { value: '' };
      choicesBox = { children: [], append(c) { this.children.push(c); } };
    },
    querySelector: key => ({ button, h2: {}, input: noteInput, '.pq-choices': choicesBox, '.pq-submit-status': {} })[key],
    querySelectorAll: () => [skipBtn, confirmBtn],
  };
  const win = { PairQuiz, makeGameMove() {} };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/renderers/pairquiz.js'), 'utf8'), {
    PartyUI: { avatar: () => '' },
    window: win,
    document: { getElementById: () => null, createElement: () => ({ setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; } }) },
    clearTimeout() {},
    setTimeout(fn, ms) { if (ms === 800) unlock = fn; },
  });
  const pqUI = win.gameRenderers.get('pairquiz');
  const freeQ = pairquizDeck.find(q => q.allow_free_text);
  pqUI.render({ phase: 'answer', stage: 1, index: 0, seat: 0, question: freeQ, remaining: 2 }, root, 0);
  unlock();
  button.onclick();
  noteInput.value = '先保留我的想法';
  noteInput.oninput();
  choicesBox.children[1].onclick();
  assert.equal(confirmBtn.disabled, false);

  pqUI.onSafety({ frozen: true });
  assert.match(root.page, /已暂停/);
  pqUI.onSafety({ frozen: false });
  assert.equal(noteInput.value, '先保留我的想法');
  assert.equal(choicesBox.children[1]['aria-pressed'], 'true');
  assert.equal(confirmBtn.disabled, false);

  // CoupleMono does not wipe draft on freeze/resume
  const cmSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/couplemono.js'), 'utf8');
  assert.doesNotMatch(cmSrc, /if \(frozen\)\s*\{\s*revealed = false;\s*draft = null;/);
  assert.match(cmSrc, /\!\['consent', 'lobby', 'resolving', 'freeze'\]\.includes\(view\.phase\)/);

  // CoupleUndercover preserves clueDraft across freeze/unfreeze
  const cuSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/coupleundercover.js'), 'utf8');
  assert.match(cuSrc, /let clueDraft = '';/);
  assert.match(cuSrc, /clueField\.oninput/);
});

test('3. couplemono rapid consecutive clicks (event.detail > 1) are not dropped', () => {
  const cmSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/couplemono.js'), 'utf8');
  assert.doesNotMatch(cmSrc, /event\.detail\s*>\s*1/);
});

test('4. same-screen entry from lobby (?fresh=1 / gn_local_fresh) clears old finished results instead of exposing them', async () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.match(indexHtml, /RESUME_LOCAL_GAMES\.has\(gameId\) \? '' : '&fresh=1'/);
  assert.match(indexHtml, /gn_local_fresh/);

  // PartyUI.consumeFreshLocal strips ?fresh=1 so subsequent reloads still restore new games
  let replacedUrl = null;
  const uiCtx = {
    location: { pathname: '/pairquiz.html', search: '?mode=couple&fresh=1', hash: '' },
    history: { state: null, replaceState: (_s, _t, u) => { replacedUrl = u; } },
    sessionStorage: { getItem: () => null, removeItem() {} },
    URLSearchParams,
    document: { addEventListener() {} },
    window: { addEventListener() {} },
  };
  const PartyUI = vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/party-ui.js'), 'utf8') + '\nPartyUI', uiCtx);
  assert.equal(PartyUI.consumeFreshLocal(), true);
  assert.equal(replacedUrl, '/pairquiz.html?mode=couple');

  // PairQuiz with finished localStorage state opens setup on fresh entry (does not expose old results)
  const store = new Map([
    ['pairquiz.local.couple.v1', JSON.stringify({
      preset: '2p_couple',
      light: false,
      state: {
        phase: 'over', stage: 3, mode: 'couple', startedAt: Date.now(),
        answers: [[], []],
        results: [{ a: 0, b: 1, count: 36, percent: 88, dimensions: [90, 80, 90, 90] }],
      },
    })],
  ]);
  let page = '';
  const root = {
    set innerHTML(v) { page = v; },
    get innerHTML() { return page; },
    querySelector: () => ({ value: '2p_couple', checked: false }),
    querySelectorAll: () => [],
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/renderers/pairquiz.js'), 'utf8'), {
    PartyUI: { avatar: () => '', consumeFreshLocal: () => true },
    PartyMode: { readMode: () => 'couple' },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    window: { PairQuiz },
    document: { getElementById: id => id === 'localPair' ? root : {} },
    fetch: async () => ({ json: async () => pairquizDeck }),
    clearTimeout() {},
    setTimeout() {},
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(page, /开始交接/);
  assert.doesNotMatch(page, /我们的默契|88%|查看默契/);
});

test('5, 6, 8. partyludo swap keeps turn, star zones cannot farm shields/cards, and both shield entries only consume on reject', () => {
  const cfg = { name: '小云', role: 'GENTLEMAN', mixed: false, ids: ['sweet'] };
  const state = ludoGame.createState();
  ludoGame.initGame(state, 2);
  PartyLudo.handleMove({ action: 'configure', config: cfg }, state, 0, ludoThemes, () => 0);
  PartyLudo.handleMove({ action: 'configure', config: { ...cfg, name: '小月', role: 'LADY' } }, state, 1, ludoThemes, () => 0);

  // #5 Swap with opponent at step 0 or ahead does NOT swallow turn; player still rolls!
  state.players[0].step = 5;
  state.players[1].step = 0;
  assert.equal(PartyLudo.handleMove({ action: 'use_item', item: 'swap', target: 1 }, state, 0, ludoThemes), null);
  assert.equal(state.players[0].step, 0);
  assert.equal(state.players[1].step, 5);
  assert.equal(state.players[0].items.swap, 0);
  assert.equal(state.currentPlayer, 0);
  assert.equal(state.card, null);
  assert.equal(state.swappedTurn, true);
  // Cannot swap twice in one turn
  state.players[0].items.swap = 1;
  assert.equal(PartyLudo.handleMove({ action: 'use_item', item: 'swap', target: 1 }, state, 0, ludoThemes), 'g_invalid_action');
  // Now seat 0 rolls normally on the same turn
  assert.equal(PartyLudo.handleMove({ action: 'roll' }, state, 0, ludoThemes, () => 2 / 6), null);
  assert.equal(state.players[0].step, 3);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 0, ludoThemes), null);
  assert.equal(state.currentPlayer, 1);

  // #6 Star zone cannot be farmed by rejecting & re-entering, nor can pre-armed shield refill itself on a star tile
  state.players[1].step = 10; // non-star
  state.players[1].items = { boost: 1, shield: 1, swap: 1 };
  // Seat 1 lands on star zone near ring[16] (step 5 on seat 1's path is ring[16]) with pre-armed shield
  state.players[1].step = 4;
  assert.equal(PartyLudo.handleMove({ action: 'roll', item: 'shield' }, state, 1, ludoThemes, () => 0), null); // face=1 -> step 5 (star!)
  assert.equal(state.card.lucky, true);
  assert.equal(state.card.shielded, true);
  assert.notEqual(state.card.rewardItem, 'shield', 'pre-armed shield must not be refilled by star tile on the same roll');
  // #8 Accepting a task with pre-armed shield refunds the unused shield (not unconditionally wasted!)
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 1, ludoThemes), null);
  assert.equal(state.players[1].items.shield, 1, 'unused pre-armed shield is refunded on accept');

  // Seat 0 turn: pass quickly
  assert.equal(PartyLudo.handleMove({ action: 'roll' }, state, 0, ludoThemes, () => 0), null);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 0, ludoThemes), null);

  // Seat 1 tries to step back onto the SAME star zone (ring[16]) to farm another card -> blocked by claimedStars!
  state.players[1].step = 4;
  assert.equal(PartyLudo.handleMove({ action: 'roll' }, state, 1, ludoThemes, () => 0), null);
  assert.equal(state.card.lucky, true);
  assert.equal(state.card.rewardItem, undefined, 'same star zone cannot grant a second item supply');
  // Reject with modal entry consumes shield and prevents -2 penalty
  assert.equal(PartyLudo.handleMove({ action: 'reject', useShield: true }, state, 1, ludoThemes), null);
  assert.equal(state.players[1].step, 5);
  assert.equal(state.players[1].items.shield, 0);

  // Seat 0 turn: pre-armed shield + reject consumes shield and prevents -2 penalty
  state.players[0].step = 10;
  state.players[0].items.shield = 1;
  assert.equal(PartyLudo.handleMove({ action: 'roll', item: 'shield' }, state, 0, ludoThemes, () => 1 / 6), null);
  assert.equal(state.players[0].step, 12);
  assert.equal(state.card.shielded, true);
  assert.equal(state.players[0].items.shield, 0);
  assert.equal(PartyLudo.handleMove({ action: 'reject' }, state, 0, ludoThemes), null);
  assert.equal(state.players[0].step, 12);
  assert.equal(state.players[0].items.shield, 0);
});

test('10. crown execute reveal exposes called target numbers and seats in online view without leaking during command', () => {
  const state = { _mode: 'couple' };
  Crown.initGame(state, 3, 'light', 'couple');
  const commandViews = [0, 1, 2].map(seat => Crown.playerView(state, seat));
  assert.ok(commandViews.every(v => v.revealed === null), 'numbers must remain hidden during command phase');
  const king = commandViews.findIndex(v => v.mine.crowned);
  assert.equal(Crown.handleMove({ action: 'issue', id: 'light0', a: 1, b: 3, revision: state.revision }, state, king), null);

  const execView = Crown.playerView(state, (king + 1) % 3);
  assert.equal(execView.phase, 'execute');
  assert.equal(execView.revealed.length, 2);
  assert.deepEqual(execView.revealed.map(r => r.target), [1, 3]);
  assert.ok(execView.revealed.every(r => Number.isInteger(r.seat) && r.seat >= 0 && r.seat < 3));

  // Online crown renderer renders BOTH called numbers + player names during 揭晓时刻
  const onlineWin = {
    roomCommon: {
      mode: 'couple',
      seats: [
        { index: 0, nickname: '小星' },
        { index: 1, nickname: '小月' },
        { index: 2, nickname: '小阳' },
      ],
    },
  };
  const onlineRoot = { querySelector: () => null, querySelectorAll: () => [] };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/renderers/crown.js'), 'utf8'), {
    PartyUI: { avatarLabel: (_s, _n, l) => l },
    Crown,
    document: { getElementById: () => null },
    window: onlineWin,
  });
  onlineWin.gameRenderers.get('crown').render(execView, onlineRoot);
  assert.match(onlineRoot.innerHTML, /揭晓时刻/);
  assert.match(onlineRoot.innerHTML, /1 号 · /);
  assert.match(onlineRoot.innerHTML, /3 号 · /);
  const revealedNames = execView.revealed.map(r => ['小星', '小月', '小阳'][r.seat]);
  for (const nick of revealedNames) assert.ok(onlineRoot.innerHTML.includes(nick), `expected revealed nickname ${nick}`);
});

test('7 & 9. joining preserves custom nickname (up to 12 chars) and online disconnect recovers seat & switched game', { timeout: 15000 }, async t => {
  const { connect } = await startServer(t);

  // #7 Host creates room with nickname, guest joins with 10-char nickname -> neither overwritten by Player 1/2
  const host = await connect();
  host.send('create_room', { game: 'truthdare', mode: 'couple', name: '夜航船长小明', avatar: 'a03' });
  const created = await host.waitFor(m => m.type === 'room_created');
  assert.equal(created.players[0].name, '夜航船长小明');
  assert.equal(created.players[0].avatar, 'a03');

  const guest = await connect();
  guest.send('join_room', { roomId: created.roomId, invite: true, name: '星光伴侣小红花', avatar: 'a05' });
  const joined = await guest.waitFor(m => m.type === 'room_joined');
  assert.equal(joined.players.find(p => p.index === joined.playerIndex).name, '星光伴侣小红花');
  assert.equal(joined.players.find(p => p.index === joined.playerIndex).avatar, 'a05');
  const guestToken = joined.resumeToken;

  // #9 Guest disconnects briefly, host switches game while guest is away, guest reconnects with resumeToken
  guest.ws.close();
  await host.waitFor(m => m.type === 'player_left');

  host.send('switch_game', { game: 'pairquiz' });
  const switched = await host.waitFor(m => m.type === 'game_switched');
  assert.equal(switched.game, 'pairquiz');
  assert.equal(switched.minPlayers, 2);

  const guest2 = await connect();
  guest2.send('join_room', { roomId: created.roomId, resumeToken: guestToken });
  const resumed = await guest2.waitFor(m => m.type === 'room_joined');
  assert.equal(resumed.game, 'pairquiz');
  assert.equal(resumed.resumeToken, guestToken);
  assert.equal(resumed.players.find(p => p.index === resumed.playerIndex).name, '星光伴侣小红花');
  assert.equal(resumed.standalone, false);

  // room-client.js does not invoke PartyUI.enterRoom() on reconnect and listens to window online
  const roomClientSrc = fs.readFileSync(path.join(rootDir, 'public/js/room-client.js'), 'utf8');
  assert.match(roomClientSrc, /if \(!hasJoinedOnce\) PartyUI\.enterRoom\(\);/);
  assert.match(roomClientSrc, /window\.addEventListener\('online', reconnectIfClosed\);/);
  const partyUiSrc = fs.readFileSync(path.join(rootDir, 'public/js/party-ui.js'), 'utf8');
  assert.match(partyUiSrc, /const isReconnect = !!\(opts && opts\.reconnecting\) \|\| boardBound;/);
});

test('12 & 13. light theme switch-game buttons and topbars have high-contrast backgrounds and dark text', () => {
  const partyUiCss = fs.readFileSync(path.join(rootDir, 'public/party-ui.css'), 'utf8');
  const partyCss = fs.readFileSync(path.join(rootDir, 'public/party.css'), 'utf8');
  const crownCss = fs.readFileSync(path.join(rootDir, 'public/crown.css'), 'utf8');
  const peachCss = fs.readFileSync(path.join(rootDir, 'public/peachslots.css'), 'utf8');

  // #12 Light mode switch-game button explicitly sets light background + dark burgundy text
  assert.match(partyUiCss, /:root\[data-theme="light"\] body > nav \.party-switch-nav,[\s\S]*?background:\s*#FFFCF7;[\s\S]*?color:\s*#6B1829;/);
  assert.match(partyUiCss, /:root\[data-theme="light"\] #switchGameBtn,[\s\S]*?background:\s*#FFFCF7;[\s\S]*?color:\s*#6B1829;/);

  // #13 Light mode topbars (game-topbar, lb-top, standalone nav, crown/peach hover) have dark ink, never white on light
  assert.match(partyCss, /:root\[data-theme="light"\] \.game-topbar,[\s\S]*?color:\s*#261016;/);
  assert.match(partyCss, /:root\[data-theme="light"\] \.game-topbar \.mute-btn,[\s\S]*?color:\s*#6B1829;/);
  assert.match(partyCss, /:root\[data-theme="light"\] \.lb-top\s*\{[^}]*background:\s*#F7F2EB;[^}]*color:\s*#261016;/);
  assert.match(partyUiCss, /:root\[data-theme="light"\] body > nav\s*\{[^}]*background:\s*#F7F2EB;[^}]*color:\s*#261016;/);
  assert.match(crownCss, /:root\[data-theme="light"\] #royalFreeze:hover\s*\{[^}]*color:\s*#6B1829;/);
  assert.match(peachCss, /:root\[data-theme="light"\] \.ps-local nav button:hover\s*\{[^}]*color:\s*#6B1829;/);
});
