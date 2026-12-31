'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'public/adventure.html'), 'utf8');
const css = fs.readFileSync(path.join(rootDir, 'public/css/adventure.css'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(rootDir, 'public/js/renderers/adventure.js'), 'utf8');
const AdventureCards = require('../public/js/adventure-data');
const Adventure = require('../public/js/adventure');

function createHarness(fixedRolls = [], online = false, home = '', storage = new Map([['adventure-123456', 'seat-token']])) {
  const rollQueue = [...fixedRolls];
  const bodyClasses = new Set();
  const body = {
    classList: {
      toggle(name, force) {
        if (force === undefined) {
          if (bodyClasses.has(name)) bodyClasses.delete(name);
          else bodyClasses.add(name);
        } else if (force) {
          bodyClasses.add(name);
        } else {
          bodyClasses.delete(name);
        }
      },
      remove(name) { bodyClasses.delete(name); },
      has(name) { return bodyClasses.has(name); },
    },
  };

  const fields = {
    count: { value: '2' },
    level: { value: '1' },
    'map-rules': { innerHTML: '' },
  };
  const board = {
    innerHTML: '',
    replaceChildren() { this.innerHTML = ''; },
    querySelector() { return null; },
  };
  const status = { textContent: '' };
  const freeze = { hidden: true, disabled: false, textContent: '暂停' };
  const listeners = new Map();

  // Wrap Adventure.handleMove so tests can deterministically control dice rolls.
  const StubAdventure = {
    ...Adventure,
    handleMove(move, state, seat) {
      return Adventure.handleMove(move, state, seat, n => {
        if (n === 6 && rollQueue.length) return rollQueue.shift() - 1;
        return 0;
      });
    },
  };

  const ctx = {
    Adventure: StubAdventure,
    AdventureCards,
    PartyMode: {
      ...require('../public/js/party-mode'),
      readMode: () => 'swap',
      isValid: m => m === 'couple' || m === 'swap',
      syncUrl() {},
      applyDocumentTitle() {},
    },
    PartyUI: {
      redirecting: false,
      avatar: (i, n) => `<span class="av">${n || i}</span>`,
      avatarLabel: (_i, _n, l) => l,
      range: () => '2–4 人',
      begin: () => true,
      bindBoard() {},
      syncBoardSwitch() {},
    },
    URLSearchParams,
    location: { search: '', protocol: 'http:', host: 'localhost:3000' },
    matchMedia: () => ({ matches: true }),
    window: {
      localStorage: {
        getItem: key => key === 'gn_name' ? home : null,
        setItem: () => assert.fail('adventure must not write the home name'),
      },
      addEventListener(type, fn) { listeners.set('window:' + type, fn); },
    },
    document: {
      body,
      hidden: false,
      getElementById(id) {
        if (id === 'board') return board;
        if (id === 'status') return status;
        if (id === 'freeze') return freeze;
        return fields[id] || null;
      },
      addEventListener(type, fn) { listeners.set('document:' + type, fn); },
    },
    setTimeout,
    clearTimeout,
  };

  const sent = [];
  let socket;
  if (online) {
    ctx.crypto = require('node:crypto').webcrypto;
    ctx.location.search = '?room=123456';
    ctx.sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
    ctx.matchMedia = () => ({ matches: false });
    ctx.WebSocket = class {
      static OPEN = 1;
      constructor() { socket = this; this.readyState = 1; }
      send(raw) { sent.push(JSON.parse(raw)); }
    };
    StubAdventure.handleMove = () => assert.fail('online renderer executed local rules');
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/session-store'), 'utf8'), ctx);
  vm.runInNewContext(rendererSrc, ctx);

  function clickAction(action, opts = {}) {
    const target = {
      dataset: { action, ...(opts.data || {}), ...(opts.seat !== undefined ? { seat: String(opts.seat) } : {}) },
      disabled: !!opts.disabled,
      closest(sel) { return sel === '[data-action]' ? this : null; },
    };
    const eventTarget = opts.nested
      ? { dataset: {}, closest(sel) { return sel === '[data-action]' ? target : null; } }
      : target;
    board.onclick({ target: eventTarget });
  }

  return { board, status, freeze, fields, bodyClasses, listeners, clickAction, socket, sent };
}

test('online moves are intents and a newer snapshot cancels the unfinished roll animation', () => {
  const h = createHarness([], true);
  let cancelled = 0;
  h.board.querySelector = () => ({
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
    animate: () => ({ cancel() { cancelled++; } }),
  });
  const state = Adventure.createState();
  Adventure.initGame(state, 2);
  function advance(action, extra = {}) {
    const intent = { action, revision: state.revision, ...extra };
    assert.equal(Adventure.handleMove(intent, state, 0, n => n === 6 ? 1 : 0), null);
  }
  advance('level', { level: 1 });
  const snapshot = (type = 'game_state') => JSON.stringify({
    type, playerIndex: 0, game: 'adventure', resumeToken: 'seat-token',
    players: [{ index: 0, isHost: true }, { index: 1 }], state: Adventure.playerView(state, 0),
  });
  h.socket.onmessage({ data: snapshot('room_joined') });
  h.clickAction('roll');
  h.clickAction('roll');
  assert.equal(h.sent.length, 1);
  const move = h.sent[0].data;
  assert.ok(move.clientActionId);
  assert.deepEqual(move, { action: 'roll', revision: state.revision, clientActionId: move.clientActionId });
  advance('roll');
  const old = snapshot();
  h.socket.onmessage({ data: old });
  assert.match(h.board.innerHTML, /data-action="redrawTask"/);
  h.clickAction('complete');
  assert.equal(h.sent[1].data.action, 'completeTask');
  advance('complete');
  h.socket.onmessage({ data: snapshot() });
  assert.ok(cancelled > 0);
  const latest = h.board.innerHTML;
  assert.doesNotMatch(latest, /data-action="redrawTask"/);
  h.socket.onmessage({ data: old });
  assert.equal(h.board.innerHTML, latest);
  assert.equal(h.sent.length, 2);
});

test('HTML and CSS enforce deep black/wine gold theme, single-row topbar, zero-scroll board, and gold bottom roll button', () => {
  // Single-row topbar with back link, title, rules modal trigger, and pause button
  assert.match(html, /<nav class="adv-topbar">/);
  assert.match(html, /class="adv-nav-link" href="\/"/);
  assert.match(html, /<strong class="adv-nav-title">/);
  assert.match(html, /<details class="adv-nav-rules" data-rules>/);
  assert.match(html, /<button id="freeze" hidden>/);
  assert.match(html, /\/js\/theme\.js/);
  assert.match(html, /\/js\/party-ui\.js/);

  // Deep black + burgundy wine base with fine gold hairline borders
  assert.match(css, /--adv-void:\s*#080507;/);
  assert.match(css, /--adv-wine:\s*#5e1326;/);
  assert.match(css, /--adv-gold-line:\s*rgba\(228,\s*193,\s*122/);
  assert.match(css, /--adv-gold-btn:\s*linear-gradient/);

  // Single-row topbar never wraps
  assert.match(css, /nav\.adv-topbar\s*\{[\s\S]*?flex-wrap:\s*nowrap;/);
  assert.match(css, /\.adv-nav-title\s*\{[\s\S]*?white-space:\s*nowrap;[\s\S]*?text-overflow:\s*ellipsis;/);

  // Zero-scroll viewport shell during gameplay
  assert.match(css, /body\.adv-in-game\s*\{[\s\S]*?height:\s*100dvh;[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.adv-stage\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?container-type:\s*size;/);
  assert.match(css, /\.adv-board\s*\{[\s\S]*?repeat\(11, minmax\(0, 1fr\)\) \/ repeat\(8, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.adv-inner\s*\{[\s\S]*?repeat\(5, minmax\(0, 1fr\)\)/);

  // Light theme overrides remain intact
  assert.match(css, /:root\[data-theme="light"\]/);
});

function begin(h) {
  h.clickAction('setup');
  h.clickAction('level');
}

test('renderer draws an outer ring, two inner shortcuts and the crown, with labeled icon cells', () => {
  const h = createHarness([2, 5]);
  assert.equal(h.bodyClasses.has('adv-in-game'), false);
  h.clickAction('setup');
  assert.equal(h.bodyClasses.has('adv-in-game'), false);
  h.clickAction('level');
  assert.equal(h.bodyClasses.has('adv-in-game'), true);

  const cellRegex = /<div class="adv-cell[^"]*" data-pos="(\d+)" data-kind="([^"]+)" data-ring="(outer|inner)"[^>]*style="grid-area:(\d+)\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  const cells = [...h.board.innerHTML.matchAll(cellRegex)];
  assert.equal(cells.length, 50);
  const seen = new Set();
  cells.forEach(([, posStr, , ring, rStr, cStr, inner], i) => {
    const pos = Number(posStr);
    const [r, c] = [Number(rStr), Number(cStr)];
    assert.equal(pos, i + 1);
    if (ring === 'outer') assert.ok(r === 1 || r === 11 || c === 1 || c === 8, `pos ${pos} on outer ring`);
    else assert.ok(r === 1 || r === 5 || c === 1 || c === 5, `pos ${pos} on inner ring`);
    assert.ok(!seen.has(`${ring}/${r}/${c}`));
    seen.add(`${ring}/${r}/${c}`);
    const label = Adventure.board[pos - 1].label;
    assert.match(inner, /<span class="adv-cell-icon" aria-hidden="true"><svg /);
    const visibleText = inner.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim();
    const type = Adventure.board[pos - 1].type;
    assert.match(inner, new RegExp(`<span class="adv-cell-name" aria-hidden="true">${type}</span>`));
    const hint = inner.match(/<span class="adv-cell-hint" aria-hidden="true">([^<]+)<\/span>/)[1];
    assert.equal(visibleText.replace(/\s+/g, ''), `${label}${type}${hint}`.replace(/\s+/g, ''));
  });
  assert.match(h.board.innerHTML, new RegExp(`data-pos="${Adventure.GOAL}" data-kind="goal"`));
  assert.equal((h.board.innerHTML.match(/class="adv-bridge"/g) || []).length, 4);
  assert.match(h.board.innerHTML, /class="adv-hud"/);
  assert.match(h.board.innerHTML, /class="adv-start-dock"/);
  assert.match(h.board.innerHTML, /class="adv-dice-tray is-clickable" data-action="roll"/);
  assert.match(h.board.innerHTML, /<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="roll"/);
});

test('rolling shows the linked partner card, then route choice and paired moves', () => {
  const h = createHarness([2, 3]);
  begin(h);
  h.clickAction('roll', { nested: true });

  const dieMatch = h.board.innerHTML.match(/<div class="adv-die is-rolling" data-face="(\d+)"[^>]*>([\s\S]*?)<\/div>/);
  assert.equal(dieMatch[1], '2');
  assert.equal((dieMatch[2].match(/<i><\/i>/g) || []).length, 2);
  assert.match(h.board.innerHTML.match(/data-pos="2"[^>]*>([\s\S]*?)<\/div>/)[1], /adv-token" data-seat="0"/);
  assert.match(h.board.innerHTML, /请把手机交给/);
  assert.doesNotMatch(h.board.innerHTML, /class="adv-task-card"/);

  h.clickAction('minimize-task');
  assert.doesNotMatch(h.board.innerHTML, /class="adv-modal-backdrop"/);
  h.clickAction('open-task');
  h.clickAction('reveal');
  assert.match(h.board.innerHTML, /class="adv-task-card"/);
  assert.match(h.board.innerHTML, /class="adv-stake"/);
  h.clickAction('complete');
  assert.doesNotMatch(h.board.innerHTML, /class="adv-modal-backdrop"/);
  assert.match(h.board.innerHTML.match(/data-pos="3"[^>]*>([\s\S]*?)<\/div>/)[1], /adv-token" data-seat="0"/);
  assert.match(h.board.innerHTML.match(/data-pos="1"[^>]*>([\s\S]*?)<\/div>/)[1], /adv-token" data-seat="1"/);

  // Seat 1 rolls 3 from cell 1, stopping at the gate with one step left.
  h.clickAction('roll');
  assert.match(h.board.innerHTML, /<div class="adv-die is-rolling" data-face="3"/);
  assert.match(h.board.innerHTML, /adv-route-btn" data-action="choose" data-option="inner"/);
  assert.match(h.board.innerHTML, /data-option="outer" data-route="outer" role="button"/);
  h.clickAction('choose', { data: { option: 'inner' } });
  const entry = Adventure.branches[0].entry;
  assert.match(h.board.innerHTML, new RegExp(`data-pos="${entry}"[^<]*>[\\s\\S]*?adv-token" data-seat="1"`));

  h.freeze.onclick();
  assert.equal(h.bodyClasses.has('adv-in-game'), false);
  assert.match(h.board.innerHTML, /游戏已暂停/);
  h.freeze.onclick();
  assert.equal(h.bodyClasses.has('adv-in-game'), true);
  assert.match(h.board.innerHTML, /class="adv-board"/);
});

test('pass-and-play voting hands each voter their own turn', () => {
  const h = createHarness([4]);
  h.board.onchange({ target: { id: 'count', value: '3' } });
  editName(h, 0, '青');
  editName(h, 1, '橙');
  editName(h, 2, '青');
  begin(h);
  h.clickAction('roll');
  h.clickAction('choose', { data: { option: 'outer' } });
  assert.match(h.board.innerHTML, /青（1 号）和青（3 号）碰杯对饮，橙负责倒酒/);
  h.clickAction('complete');
  assert.match(h.board.innerHTML, /投票 · 助推/);
  h.clickAction('vote', { data: { target: '1' } });
  assert.match(h.board.innerHTML, /橙 投票/);
  h.clickAction('vote', { data: { target: '2' } });
  assert.match(h.board.innerHTML, /青 投票/);
  h.clickAction('vote', { data: { target: '1' } });
  assert.match(h.board.innerHTML, /投票结果：橙 \+2 格/);
  assert.match(h.board.innerHTML, /data-action="roll"/);
});

test('map picker starts each map on its own board', () => {
  for (const map of Adventure.maps) {
    const h = createHarness([3]);
    h.clickAction('setup');
    assert.equal((h.board.innerHTML.match(/data-action="pick-map"/g) || []).length, Adventure.maps.length);
    h.clickAction('pick-map', { data: { map: map.id } });
    assert.match(h.board.innerHTML, new RegExp('进入' + map.name));
    h.clickAction('level');
    const hidden = map.homes ? 8 : map.paths ? map.cells.filter(c => c.home >= 2).length : 0;
    assert.equal((h.board.innerHTML.match(/<div class="adv-cell/g) || []).length, map.cells.length - hidden);
    if (map.layout === 'free') assert.match(h.board.innerHTML, new RegExp(`data-map="${map.id}"`));
    assert.doesNotMatch(h.board.innerHTML, /undefined|NaN/);
    h.clickAction('roll');
    assert.doesNotMatch(h.board.innerHTML, /undefined|NaN/);
  }
});

test('lobby offers four play modes and party mode lets the host pick up to eight players', () => {
  const h = createHarness([2]);
  for (const name of ['情侣', '情侣+单', '2对情侣', '聚会玩法']) assert.ok(h.board.innerHTML.includes(name), name);
  h.board.onchange({ target: { id: 'count', value: '4' } });
  assert.match(h.board.innerHTML, /蓝妻/);
  h.board.onchange({ target: { id: 'count', value: 'party' } });
  assert.match(h.board.innerHTML, /id="party-count"/);
  h.board.onchange({ target: { id: 'party-count', value: '8' } });
  begin(h);
  assert.equal((h.board.innerHTML.match(/class="adv-player-chip/g) || []).length, 8);
  assert.match(h.board.innerHTML, /adv-hud is-compact is-crowd/);
  h.clickAction('roll');
  assert.doesNotMatch(h.board.innerHTML, /undefined|NaN/);
});

test('pass-and-play lets the linked player decline a task', () => {
  const h = createHarness([2]);
  h.board.onchange({ target: { id: 'count', value: '3' } });
  begin(h);
  h.clickAction('roll');
  h.clickAction('reveal');
  assert.match(h.board.innerHTML, /偷情时刻/);
  assert.match(h.board.innerHTML, /单男婉拒/);
  assert.match(h.board.innerHTML, /绿帽夫婉拒/);
  h.clickAction('decline', { data: { seat: '1' } });
  assert.match(h.board.innerHTML, /绿帽夫 婉拒了这张卡/);
});

function editName(h, index, value) {
  h.board.oninput({ target: { dataset: { nameSeat: String(index) }, value } });
}

test('adventure edits 2/3/4/8 local names, preserving drafts when seats disappear', () => {
  for (const count of [2, 3, 4, 8]) {
    const h = createHarness([], false, ' 主\u200b页 ');
    assert.match(h.board.innerHTML, /value="主页"/);
    editName(h, 0, ' 一 ');
    editName(h, 1, '二');
    const select = (id, value) => h.board.onchange({ target: { id, value } });
    select('count', 'party');
    select('party-count', '8');
    editName(h, 7, '八');
    select('count', '2');
    if (count === 8) {
      select('count', 'party');
      select('party-count', '8');
      assert.match(h.board.innerHTML, /value="八"/);
    } else select('count', String(count));
    assert.equal((h.board.innerHTML.match(/data-name-seat=/g) || []).length, count);
    for (let i = 2; i < count; i++) editName(h, i, '同名');
    begin(h);
    assert.match(h.board.innerHTML, /轮到 · 一/);
    assert.match(h.board.innerHTML, /title="二"/);
    if (count > 2) assert.match(h.board.innerHTML, /title="同名"/);
    assert.doesNotMatch(h.board.innerHTML, /data-name-seat/);
  }
});

test('adventure inherits only seat one, falls back on blanks and renders safe code points', () => {
  const h = createHarness([], false, '  \u0001\u200b ');
  assert.match(h.board.innerHTML, /value="星辰"/);
  editName(h, 1, '   ');
  begin(h);
  assert.match(h.board.innerHTML, /轮到 · 星辰/);
  assert.match(h.board.innerHTML, /title="月亮"/);
  const long = createHarness([2], false, '🌟'.repeat(25));
  editName(long, 1, '<script>alert(1)</script>');
  begin(long);
  assert.ok(long.board.innerHTML.includes('title="' + '🌟'.repeat(20) + '"'));
  long.clickAction('roll');
  long.clickAction('reveal');
  assert.doesNotMatch(long.board.innerHTML, /<script|�/i);
  assert.match(long.board.innerHTML, /scriptalert/);
});

test('online adventure edits only the current seat and uses the room snapshot', () => {
  const h = createHarness([], true, '主页');
  const players = [{ index: 0, name: '甲', isHost: true }, { index: 1, name: '乙' }];
  h.socket.onmessage({ data: JSON.stringify({ type: 'room_joined', game: 'adventure',
    resumeToken: 'seat-token', playerIndex: 1, players }) });
  assert.doesNotMatch(h.board.innerHTML, /主页|data-name-seat="0"/);
  assert.match(h.board.innerHTML, /value="乙"/);
  editName(h, 1, ' 新\u200b名 ');
  h.clickAction('rename');
  assert.deepEqual(h.sent, [{ type: 'common:set_nickname', data: { nickname: '新名' } }]);
});

test('lobby passes the home nickname to adventure creation and code entry', () => {
  const html = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  const messages = [];
  const socket = { send(raw) { messages.push(JSON.parse(raw)); } };
  const ctx = {
    PartyMode: require('../public/js/party-mode'),
    localStorage: { getItem: key => key === 'gn_name' ? ' 小\u200b星 ' : null },
    roomSocket: () => socket, releaseOldSeat() {}, activeMode: 'swap', networkLobby: () => true, visibleGame: () => true,
  };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/session-store'), 'utf8'), ctx);
  vm.runInNewContext(html.slice(html.indexOf('function createRoom('), html.indexOf('function randomHistoryKey(')), ctx);
  vm.runInNewContext(html.slice(html.indexOf('function joinRoom('), html.indexOf("document.getElementById('joinBtn').addEventListener")), ctx);
  ctx.createRoom('adventure');
  socket.onopen();
  ctx.joinRoom('123456');
  socket.onopen();
  assert.equal(messages[0].data.name, '小星');
  assert.equal(ctx.PartyMode.cleanPlayerName(messages[1].data.name), '小星');
});

test('local adventure persists roll, route, score and turn across refresh, separates fresh entry and explicit replay', () => {
  const store = new Map();
  const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };

  function mountLocal({ rolls = [], fresh = false } = {}) {
    const rollQueue = [...rolls];
    const fields = { count: { value: '2' }, level: { value: '1' } };
    const board = { innerHTML: '', replaceChildren() { this.innerHTML = ''; }, querySelector() { return null; } };
    const status = { textContent: '' };
    const freeze = { hidden: true, disabled: false, textContent: '暂停' };
    let freshFlag = fresh;
    const StubAdventure = {
      ...Adventure,
      handleMove(move, state, seat) {
        return Adventure.handleMove(move, state, seat, n => (n === 6 && rollQueue.length ? rollQueue.shift() - 1 : 0));
      },
    };
    const ctx = {
      Adventure: StubAdventure,
      AdventureCards,
      localStorage,
      PartyMode: { ...require('../public/js/party-mode'), readMode: () => 'swap', isValid: () => true, syncUrl() {} },
      PartyUI: {
        redirecting: false,
        consumeFreshLocal: () => { const was = freshFlag; freshFlag = false; return was; },
        avatar: (i, n) => `<span class="av">${n || i}</span>`,
        avatarLabel: (_i, _n, l) => l,
        range: () => '2–4 人',
      },
      URLSearchParams,
      location: { search: fresh ? '?fresh=1' : '', protocol: 'http:', host: 'localhost:3000' },
      matchMedia: () => ({ matches: true }),
      window: { localStorage: { getItem: () => null }, addEventListener() {} },
      document: {
        body: { classList: { toggle() {}, remove() {} } },
        hidden: false,
        getElementById: id => id === 'board' ? board : id === 'status' ? status : id === 'freeze' ? freeze : fields[id] || null,
        addEventListener() {},
      },
      setTimeout,
      clearTimeout,
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/session-store'), 'utf8'), ctx);
    vm.runInNewContext(rendererSrc, ctx);
    const click = (action, data = {}) => board.onclick({
      target: { dataset: { action, ...data }, disabled: false, closest: sel => sel === '[data-action]' ? { dataset: { action, ...data }, disabled: false } : null },
    });
    return { board, click };
  }

  // First entry with fresh=1 starts on setup lobby, consumes fresh, then starts playing.
  const first = mountLocal({ rolls: [4], fresh: true });
  assert.match(first.board.innerHTML, /分配角色/);
  first.click('setup');
  first.click('level');
  first.click('roll');
  // Roll 4 passes fork on race map -> route choice.
  first.click('choose', { option: 'inner' });
  first.click('reveal');
  first.click('complete');
  const savedAfterTurn = JSON.parse(store.get('adventure.local.v1')).state;
  assert.equal(savedAfterTurn.phase, 'playing');
  assert.equal(savedAfterTurn.currentPlayer, 1);
  assert.ok(savedAfterTurn.players[0].position > 0);
  assert.ok(savedAfterTurn.players[0].score > 0);

  // Refresh without fresh=1 restores exact currentPlayer, positions and scores without double-scoring.
  const resumed = mountLocal();
  assert.doesNotMatch(resumed.board.innerHTML, /分配角色/);
  assert.match(resumed.board.innerHTML, /轮到 · 月亮/);
  const afterReload = JSON.parse(store.get('adventure.local.v1')).state;
  assert.deepEqual(afterReload.players.map(p => [p.position, p.score]), savedAfterTurn.players.map(p => [p.position, p.score]));
  assert.equal(afterReload.currentPlayer, 1);

  // Explicit replay clears the match snapshot back to lobby.
  resumed.click('replay');
  assert.equal(JSON.parse(store.get('adventure.local.v1')).state, null);
  assert.match(resumed.board.innerHTML, /分配角色/);
});

test('adventure chase tile value stays consistent across board label, modal, rules help and settlement', () => {
  const clashMap = Adventure.maps.find(m => m.id === 'clash');
  const cell18 = clashMap.cellAt(18);
  assert.equal(cell18.type, '追击');
  const spec = Adventure.chaseSpec(clashMap, cell18);
  assert.equal(spec.self, 3);
  assert.equal(spec.foeBack, 2);

  // Board label, rules help, target modal, task card stakeText, and actual settlement all report/apply +3.
  const h = createHarness([], false);
  const rulesBox = { innerHTML: '' };
  h.board.onchange({ target: { id: 'count', value: '3' } });
  h.clickAction('setup');
  h.clickAction('pick-map', { data: { map: 'clash' } });
  h.clickAction('level');
  assert.match(h.board.innerHTML, /data-pos="18"[^>]*>[\s\S]*?<span class="adv-cell-hint"[^>]*>\+3格<\/span>/);

  // Run engine directly on clash map (4p party mode so team B has 2 foes -> opens chase target modal).
  const state = Adventure.createState();
  Adventure.initGame(state, 4, 'swap', 'party');
  Adventure.handleMove({ action: 'level', level: 1, map: 'clash', revision: state.revision }, state, 0);
  state.players[0].position = 15;
  state.players[1].position = 35;
  state.players[2].position = 5;
  state.players[3].position = 38;
  // On clash, stride for 4 players is 2, so face=1 moves 3 steps (15 -> 18).
  assert.equal(Adventure.handleMove({ action: 'roll', revision: state.revision }, state, 0, n => n === 6 ? 0 : 0), null);
  assert.equal(state.players[0].position, 18);
  assert.equal(state.step, 'choice');
  assert.equal(state.choice.purpose, 'chase');
  assert.match(state.choice.text, /你前进 3 格/);
  assert.doesNotMatch(state.choice.text, /你前进 2 格/);
  assert.equal(Adventure.handleMove({ action: 'choose', option: 1, revision: state.revision }, state, 0, () => 0), null);
  assert.equal(Adventure.handleMove({ action: 'complete', revision: state.revision }, state, 0, () => 0), null);
  assert.equal(state.players[0].position, 21);
  assert.match(state.notice, /自己 \+3 格/);

  // Escape map chase tile uses +1格 consistently too.
  const escapeMap = Adventure.maps.find(m => m.id === 'escape');
  const escChase = escapeMap.cells.find(c => c.type === '追击');
  assert.equal(Adventure.chaseSpec(escapeMap, escChase).self, 1);
  assert.equal(Adventure.chaseSpec(escapeMap, escChase).foeBack, 1);
  void rulesBox;
});

function showOnline(h, state, seat, type = 'room_joined', token = 'seat-token') {
  h.socket.onmessage({ data: JSON.stringify({
    type, game: 'adventure', resumeToken: token, playerIndex: seat,
    players: state.players.map((p, index) => ({ index, name: p.name, isHost: index === 0, connected: true })),
    state: Adventure.playerView(state, seat),
  }) });
}

test('攻城点名：选人的奖励预告、任务卡和实际格数/积分一致', () => {
  for (const target of [1, 2]) {
    const h = createHarness([], true);
    const state = Adventure.createState();
    Adventure.initGame(state, 3, 'swap', 'party', ['甲', '乙', '丙']);
    const act = (action, extra = {}) => assert.equal(Adventure.handleMove(
      { action, revision: state.revision, ...extra }, state, 0, () => 0), null);
    act('level', { level: 1, map: 'clash' });
    state.players[0].position = 6;
    act('roll'); // 第一张点名格同时可选对方和队友
    assert.equal(state.choice.purpose, 'call');
    showOnline(h, state, 0);
    assert.match(state.choice.text, /对手[^；。]*\+2 格[^；。]*\+1 分/);
    assert.match(state.choice.text, /队友[^；。]*\+2 格[^；。]*\+1 格/);
    assert.ok(h.board.innerHTML.includes(state.choice.text));
    act('choose', { option: target });
    showOnline(h, state, 0, 'game_state');
    assert.match(h.board.innerHTML.match(/<p class="adv-stake">([^<]*)/)[1],
      target === 1 ? /你 \+2 格，乙 \+1 分/ : /你 \+2 格，.*丙.*\+1 格/);
    const [actor, other] = [state.players[0], state.players[target]];
    const before = [actor.position, other.position, other.score];
    act('complete');
    assert.deepEqual([actor.position - before[0], other.position - before[1], other.score - before[2]],
      target === 1 ? [2, 0, 1] : [2, 1, 2]); // 队友另有同盟积分，不改玩法。
  }
});

test('冒险棋结算：访客和房主个人返回不重置别人，房主可明确开启下一局', () => {
  const host = createHarness([], true), guest = createHarness([], true);
  const state = Adventure.createState();
  Adventure.initGame(state, 2);
  Object.assign(state, { phase: 'finished', winner: 0, notice: '本局已结束' });
  showOnline(host, state, 0);
  showOnline(guest, state, 1);
  const hostResult = host.board.innerHTML;
  assert.match(hostResult, /获胜/);
  guest.clickAction('lobby');
  assert.deepEqual(guest.sent, [{ type: 'return_to_room', data: { personal: true } }]);
  const openRoom = h => h.socket.onmessage({ data: JSON.stringify({ type: 'adventure:personal_room' }) });
  openRoom(guest);
  assert.match(guest.board.innerHTML, /房间 123456/);
  assert.match(guest.board.innerHTML, /等待房主/);
  assert.doesNotMatch(guest.board.innerHTML, /data-action="restart"|data-action="regroup"|获胜/);
  assert.equal(host.board.innerHTML, hostResult);
  guest.clickAction('results');
  assert.match(guest.board.innerHTML, /获胜/);
  assert.equal(guest.sent.length, 1);
  host.clickAction('lobby');
  assert.deepEqual(host.sent, [{ type: 'return_to_room', data: { personal: true } }]);
  openRoom(host);
  assert.match(host.board.innerHTML, /data-action="restart"/);
  assert.match(host.board.innerHTML, /全员返回等待房/);
  guest.clickAction('lobby'); openRoom(guest);
  host.clickAction('restart');
  assert.deepEqual(host.sent.at(-1), { type: 'game_restart' });
  Adventure.initGame(state, 2);
  showOnline(host, state, 0, 'game_state');
  showOnline(guest, state, 1, 'game_state');
  for (const h of [host, guest]) assert.doesNotMatch(h.board.innerHTML, /查看本局结算|获胜/);
});

test('个人返回在同一结算刷新时保留；重新查看、新局以及不同座位都不会继承', () => {
  const saved = new Map([['adventure-123456', 'seat-token']]);
  const state = Adventure.createState();
  Adventure.initGame(state, 2);
  Object.assign(state, { phase: 'finished', winner: 0, notice: '本局结束', revision: 24 });
  const reload = () => {
    const h = createHarness([], true, '', saved);
    showOnline(h, state, 1);
    return h;
  };
  let guest = reload();
  const enter = h => {
    h.clickAction('lobby');
    h.socket.onmessage({ data: JSON.stringify({ type: 'adventure:personal_room' }) });
  };
  enter(guest);
  guest = reload();
  assert.match(guest.board.innerHTML, /查看本局结算/);
  const host = createHarness([], true);
  showOnline(host, state, 0);
  assert.match(host.board.innerHTML, /获胜/);
  guest.clickAction('results');
  guest = reload();
  assert.match(guest.board.innerHTML, /获胜/);
  enter(guest);
  Adventure.initGame(state, 2);
  showOnline(guest, state, 1, 'game_state');
  assert.doesNotMatch(guest.board.innerHTML, /查看本局结算/);
  // A browser left behind for the entire next game must not dismiss the new result.
  Object.assign(state, { phase: 'finished', winner: 1, revision: 30 });
  guest = reload();
  assert.match(guest.board.innerHTML, /获胜/);
  enter(guest);
  Object.assign(state, { winner: 0, revision: 39 });
  guest = reload();
  assert.match(guest.board.innerHTML, /获胜/);
  enter(guest);
  // A new seat in a reused room must not inherit the previous seat's preference,
  // even if its revision happens to match.
  saved.set('adventure-123456', 'replacement-token');
  const replacement = createHarness([], true, '', saved);
  showOnline(replacement, state, 1, 'room_joined', 'replacement-token');
  assert.match(replacement.board.innerHTML, /获胜/);
});

test('攻城玩法说明明确真心话/点名对手不移动、队友同行', () => {
  const h = createHarness([], true);
  const state = Adventure.createState();
  Adventure.initGame(state, 3, 'swap', 'party');
  assert.equal(Adventure.handleMove({ action: 'level', level: 1, map: 'clash', revision: state.revision }, state, 0, () => 0), null);
  showOnline(h, state, 0);
  const text = h.fields['map-rules'].innerHTML;
  assert.match(text, /真心话或点名[^<]*对象是对手时，[^；]*你 \+2 格，[^；]*对手 \+1 分[^；]*位置不变/);
  assert.match(text, /对象是队友时，[^；]*你 \+2 格，[^；]*队友 \+1 格/);
});

test('攻城当前人数即时列出实际 A/B 队；其他地图保留各自为战说明', () => {
  for (const [count, play] of [[2, 'couple'], [3, 'trio'], [4, 'quad'], [3, 'party'], [4, 'party'], [5, 'party'], [6, 'party'], [7, 'party'], [8, 'party']]) {
    const h = createHarness([], true);
    const state = Adventure.createState();
    Adventure.initGame(state, count, count === 2 ? 'couple' : 'swap', play);
    const viewRules = () => h.fields['map-rules'].innerHTML;
    showOnline(h, state, 0);
    h.clickAction('pick-map', { data: { map: 'clash' } });
    const teams = [[], []];
    const assertTeams = html => {
      assert.doesNotMatch(html, /各自为战/);
      for (const [team, seats] of teams.entries()) assert.ok(html.includes((team ? 'B 队：' : 'A 队：') + seats.join('、') + ' 号'));
      if (count % 2) assert.ok(html.includes('每次掷骰额外前进 ' + (count === 3 ? 2 : 1) + ' 步'));
      else assert.doesNotMatch(html, /人数较少的/);
    };
    // Let the actual authoritative game state tell us the expected camps.
    assert.equal(Adventure.handleMove({ action: 'level', level: 1, map: 'clash', revision: state.revision }, state, 0, () => 0), null);
    state.players.forEach((player, i) => teams[player.team].push(i + 1));
    assertTeams(viewRules());
    assertTeams(h.board.innerHTML);
    showOnline(h, state, 0, 'game_state');
    assertTeams(viewRules());
    const guest = createHarness([], true);
    showOnline(guest, state, count - 1);
    assertTeams(guest.fields['map-rules'].innerHTML);
  }
  const ordinary = createHarness();
  ordinary.board.onchange({ target: { id: 'count', value: 'party' } });
  ordinary.clickAction('setup');
  ordinary.clickAction('pick-map', { data: { map: 'clash' } });
  assert.doesNotMatch(ordinary.fields['map-rules'].innerHTML, /各自为战/);
  ordinary.clickAction('pick-map', { data: { map: 'race' } });
  assert.match(ordinary.fields['map-rules'].innerHTML, /各自为战/);
});

test('攻城房间调整同一聚会玩法人数时，规则缓存与配置预览随之变化', () => {
  const h = createHarness([], true);
  const state = Adventure.createState();
  Adventure.initGame(state, 5, 'swap', 'party');
  showOnline(h, state, 0);
  h.clickAction('pick-map', { data: { map: 'clash' } });
  const players = [{ index: 0, name: '甲', isHost: true, connected: true }];
  const lobby = count => h.socket.onmessage({ data: JSON.stringify({
    type: 'room_update', phase: 'lobby', players, options: { play: 'party', count },
  }) });
  lobby(5);
  for (const html of [h.fields['map-rules'].innerHTML, h.board.innerHTML]) {
    assert.match(html, /A 队：1、3、5 号/);
    assert.match(html, /B 队：2、4 号/);
  }
  lobby(8);
  for (const html of [h.fields['map-rules'].innerHTML, h.board.innerHTML]) {
    assert.match(html, /A 队：1、3、5、7 号/);
    assert.match(html, /B 队：2、4、6、8 号/);
    assert.doesNotMatch(html, /人数较少的/);
  }
});
