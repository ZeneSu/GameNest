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

function createHarness(fixedRolls = [], online = false) {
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
    ctx.sessionStorage = { getItem: () => 'seat-token' };
    ctx.matchMedia = () => ({ matches: false });
    ctx.WebSocket = class {
      static OPEN = 1;
      constructor() { socket = this; this.readyState = 1; }
      send(raw) { sent.push(JSON.parse(raw)); }
    };
    StubAdventure.handleMove = () => assert.fail('online renderer executed local rules');
  }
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
  begin(h);
  h.clickAction('roll');
  h.clickAction('choose', { data: { option: 'outer' } });
  h.clickAction('complete');
  assert.match(h.board.innerHTML, /投票 · 助推/);
  h.clickAction('vote', { data: { target: '1' } });
  assert.match(h.board.innerHTML, /绿帽夫 投票/);
  h.clickAction('vote', { data: { target: '2' } });
  assert.match(h.board.innerHTML, /单男 投票/);
  h.clickAction('vote', { data: { target: '1' } });
  assert.match(h.board.innerHTML, /投票结果：绿帽夫 \+2 格/);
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
