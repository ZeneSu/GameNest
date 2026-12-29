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

function createHarness(fixedRolls = []) {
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
    adult: { checked: true },
    willing: { checked: true },
    canSkip: { checked: true },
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

  vm.runInNewContext(rendererSrc, ctx);

  function clickAction(action, opts = {}) {
    const target = {
      dataset: { action, ...(opts.seat !== undefined ? { seat: String(opts.seat) } : {}) },
      disabled: !!opts.disabled,
      closest(sel) { return sel === '[data-action]' ? this : null; },
    };
    const eventTarget = opts.nested
      ? { dataset: {}, closest(sel) { return sel === '[data-action]' ? target : null; } }
      : target;
    board.onclick({ target: eventTarget });
  }

  return { board, status, freeze, fields, bodyClasses, listeners, clickAction };
}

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
  assert.match(css, /\.adv-board\s*\{[\s\S]*?repeat\(8,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.adv-center\s*\{[\s\S]*?grid-area:\s*2 \/ 2 \/ 8 \/ 8;/);

  // Light theme overrides remain intact
  assert.match(css, /:root\[data-theme="light"\]/);
});

test('renderer renders 28 perimeter cells with ONLY index + icon, player badges, dice tray, and zero-scroll class', () => {
  const h = createHarness([2, 5]);
  assert.equal(h.bodyClasses.has('adv-in-game'), false);

  // Lobby -> Setup -> Level 1 -> Agree both players
  h.clickAction('setup');
  assert.equal(h.bodyClasses.has('adv-in-game'), false);
  h.clickAction('level');
  h.clickAction('agree');
  h.clickAction('agree');

  // Now in playing phase -> zero-scroll active
  assert.equal(h.bodyClasses.has('adv-in-game'), true);

  // Exactly 28 cells around the 8x8 perimeter (no interior coordinates)
  const cellRegex = /<div class="adv-cell[^"]*" data-pos="(\d+)" data-kind="([^"]+)" style="grid-area:(\d+)\/(\d+)"[^>]*>([\s\S]*?)<\/div>/g;
  const cells = [...h.board.innerHTML.matchAll(cellRegex)];
  assert.equal(cells.length, 28);

  const seenCoords = new Set();
  for (let i = 0; i < cells.length; i++) {
    const [, posStr, _kind, rStr, cStr, inner] = cells[i];
    const pos = Number(posStr);
    const r = Number(rStr);
    const c = Number(cStr);
    assert.equal(pos, i + 1);
    assert.ok(r === 1 || r === 8 || c === 1 || c === 8, `pos ${pos} must lie on 8x8 perimeter, got ${r}/${c}`);
    assert.ok(!seenCoords.has(`${r}/${c}`), `duplicate coordinate ${r}/${c}`);
    seenCoords.add(`${r}/${c}`);

    // Cell contains index span + SVG icon, and ONLY its index numeral as visible text
    assert.match(inner, new RegExp(`<span class="adv-cell-num">${pos}</span>`));
    assert.match(inner, /<span class="adv-cell-icon" aria-hidden="true"><svg /);
    const visibleText = inner.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim();
    assert.equal(visibleText, String(pos), `tile ${pos} should display only index numeral, got "${visibleText}"`);
  }

  // Start dock shows both player piece badges at pos 0, and HUD shows both players
  assert.match(h.board.innerHTML, /class="adv-hud"/);
  assert.match(h.board.innerHTML, /class="adv-start-dock"/);
  assert.match(h.board.innerHTML, /data-seat="0"/);
  assert.match(h.board.innerHTML, /data-seat="1"/);

  // Center dice tray + bottom gold roll button exist
  assert.match(h.board.innerHTML, /class="adv-dice-tray is-clickable" data-action="roll"/);
  assert.match(h.board.innerHTML, /class="adv-die" data-face="6"/);
  assert.match(h.board.innerHTML, /<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="roll"/);
});

test('rolling via nested button click updates dice tray face/pips, moves badge, and pops up task modal with peek & reveal', () => {
  const h = createHarness([2, 5]);
  h.clickAction('setup');
  h.clickAction('level');
  h.clickAction('agree');
  h.clickAction('agree');

  // Click nested icon inside roll button -> rolls 2 -> lands on pos 2 (真心)
  h.clickAction('roll', { nested: true });

  // Die tray shows face 2 with exactly 2 pips and rolling class
  const dieMatch = h.board.innerHTML.match(/<div class="adv-die is-rolling" data-face="(\d+)"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(dieMatch, 'die should roll and show face');
  assert.equal(dieMatch[1], '2');
  assert.equal((dieMatch[2].match(/<i><\/i>/g) || []).length, 2);

  // Seat 0 badge moved onto cell 2
  const cell2 = h.board.innerHTML.match(/data-pos="2"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.match(cell2, /adv-token" data-seat="0"/);

  // Task modal popped up with privacy shield before reveal
  assert.match(h.board.innerHTML, /class="adv-modal-backdrop"/);
  assert.match(h.board.innerHTML, /role="dialog" aria-modal="true"/);
  assert.match(h.board.innerHTML, /请把手机交给/);
  assert.doesNotMatch(h.board.innerHTML, /class="adv-task-card"/);

  // Minimize modal to inspect board, then reopen via bottom dock button
  h.clickAction('minimize-task');
  assert.doesNotMatch(h.board.innerHTML, /class="adv-modal-backdrop"/);
  assert.match(h.board.innerHTML, /data-action="open-task"/);
  h.clickAction('open-task');
  assert.match(h.board.innerHTML, /class="adv-modal-backdrop"/);

  // Reveal card text in modal, then complete -> closes modal, advances seat 0 to pos 3 (+1)
  h.clickAction('reveal');
  assert.match(h.board.innerHTML, /class="adv-task-card"/);
  h.clickAction('complete');
  assert.doesNotMatch(h.board.innerHTML, /class="adv-modal-backdrop"/);
  const cell3 = h.board.innerHTML.match(/data-pos="3"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.match(cell3, /adv-token" data-seat="0"/);

  // Seat 1 rolls 5 -> lands on pos 5 (捷径 +2 -> pos 7); state.die is null but renderer infers die face 5!
  h.clickAction('roll');
  const dieMatch2 = h.board.innerHTML.match(/<div class="adv-die is-rolling" data-face="(\d+)"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(dieMatch2, 'shortcut roll should still animate die tray');
  assert.equal(dieMatch2[1], '5');
  assert.equal((dieMatch2[2].match(/<i><\/i>/g) || []).length, 5);
  const cell7 = h.board.innerHTML.match(/data-pos="7"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.match(cell7, /adv-token" data-seat="1"/);

  // Freeze removes zero-scroll class and hides board; resume restores it
  h.freeze.onclick();
  assert.equal(h.bodyClasses.has('adv-in-game'), false);
  assert.match(h.board.innerHTML, /游戏已暂停/);
  h.freeze.onclick();
  assert.equal(h.bodyClasses.has('adv-in-game'), true);
  assert.match(h.board.innerHTML, /class="adv-board"/);
});
