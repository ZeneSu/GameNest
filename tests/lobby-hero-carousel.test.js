'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { LAUNCHED_GAMES } = require('../games/lib/launch');
const PartyCatalog = require('../public/js/party-catalog');
const PartyMode = require('../public/js/party-mode');

const rootDir = path.resolve(__dirname, '..');

function makeClassList(initial = []) {
  const set = new Set(initial.filter(Boolean));
  return {
    add: (...c) => c.forEach(x => x && set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c);
        return true;
      }
      if (force) { set.add(c); return true; }
      set.delete(c);
      return false;
    },
    contains: c => set.has(c),
  };
}

function parseAttrs(attrStr) {
  const attrs = {};
  const dataset = {};
  let classList = makeClassList();
  for (const m of attrStr.matchAll(/([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g)) {
    const [, k, v = ''] = m;
    attrs[k] = v;
    if (k === 'class') classList = makeClassList(v.split(/\s+/));
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      dataset[camel] = v;
    }
  }
  return { attrs, dataset, classList };
}

function makeMiniEl(tag, attrs = {}, dataset = {}, classList = makeClassList(), textContent = '') {
  const listeners = {};
  const style = {
    transform: '',
    display: '',
    setProperty() {},
    getPropertyValue() { return ''; },
  };
  if (attrs.style) {
    const tm = attrs.style.match(/transform:\s*([^;]+)/);
    if (tm) style.transform = tm[1].trim();
  }
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    attrs,
    dataset,
    classList,
    style,
    children,
    parentElement: null,
    textContent,
    value: '',
    complete: true,
    naturalWidth: 640,
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        dataset[camel] = String(v);
      }
    },
    getAttribute(k) { return Object.hasOwn(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatch(type, event = {}) {
      const ev = { preventDefault() {}, currentTarget: el, ...event };
      (listeners[type] || []).forEach(fn => fn.call(el, ev));
    },
    click() { el.dispatch('click'); },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      return child;
    },
    contains() { return false; },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const selectors = sel.split(',').map(s => s.trim()).filter(Boolean);
      function walk(node) {
        if (!node || !Array.isArray(node.children)) return;
        for (const ch of node.children) {
          if (selectors.some(s => matchesSelector(ch, s))) out.push(ch);
          walk(ch);
        }
      }
      walk(el);
      return out;
    },
  };
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!sel) return false;
  let rest = sel;
  const attrMatches = [...rest.matchAll(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g)];
  rest = rest.replace(/\[[^\]]+\]/g, '');
  const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m => m[1]);
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
  const tag = rest.trim().toUpperCase();
  if (tag && el.tagName !== tag) return false;
  for (const cls of classMatches) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const [, k, v] of attrMatches) {
    if (!Object.hasOwn(el.attrs, k)) return false;
    if (v !== undefined && el.attrs[k] !== v) return false;
  }
  return true;
}

function matchesSelector(el, sel) {
  const parts = sel.trim().split(/\s+/);
  if (!matchesSimpleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (cur && !matchesSimpleSelector(cur, parts[i])) cur = cur.parentElement;
    if (!cur) return false;
    cur = cur.parentElement;
  }
  return true;
}

function parseMiniDom(root, html) {
  root.children.length = 0;
  const stack = [root];
  const voidTags = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);
  const tokenRe = /<\/([a-zA-Z0-9]+)>|<([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  for (const m of html.matchAll(tokenRe)) {
    const [, closeTag, openTag, attrStr = '', text] = m;
    if (closeTag) {
      if (stack.length > 1) stack.pop();
    } else if (openTag) {
      const { attrs, dataset, classList } = parseAttrs(attrStr);
      const node = makeMiniEl(openTag, attrs, dataset, classList);
      stack[stack.length - 1].appendChild(node);
      if (!voidTags.has(openTag.toLowerCase()) && !attrStr.trim().endsWith('/')) {
        stack.push(node);
      }
    } else if (text) {
      stack[stack.length - 1].textContent += text;
    }
  }
}

function makeHtmlContainer(id, extra = {}) {
  const el = makeMiniEl('div', { id });
  let raw = '';
  Object.defineProperty(el, 'innerHTML', {
    get() { return raw; },
    set(v) {
      raw = String(v);
      parseMiniDom(el, raw);
    },
  });
  return Object.assign(el, extra);
}

function bootLobbyEnv(mode = 'couple', restoreUnpublished = false, storedMode = null) {
  const html = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const lobbyScript = scriptMatches.map(m => m[1]).find(s => s.includes('function renderFeatureCarousel()'));
  assert.ok(lobbyScript, 'lobby inline script with renderFeatureCarousel should exist');

  const limits = {};
  for (const id of LAUNCHED_GAMES) {
    const mod = require('../games/' + id);
    limits[id] = { minPlayers: mod.minPlayers, maxPlayers: mod.maxPlayers };
  }

  const catalogSrc = fs.readFileSync(path.join(rootDir, 'public/js/game-catalog.js'), 'utf8');
  const catCtx = { window: { partyLimits: limits }, PartyCatalog };
  vm.runInNewContext(catalogSrc, catCtx);

  const coupleBtn = makeMiniEl('button', { 'data-mode': 'couple' }, { mode: 'couple' });
  const swapBtn = makeMiniEl('button', { 'data-mode': 'swap' }, { mode: 'swap' });
  const modeSwitch = makeHtmlContainer('modeSwitch');
  modeSwitch.appendChild(coupleBtn);
  modeSwitch.appendChild(swapBtn);

  const categoryChips = makeHtmlContainer('categoryChips');
  const featureCarousel = makeHtmlContainer('featureCarousel');
  const gameGrid = makeHtmlContainer('gameGrid');
  const gameSearch = makeHtmlContainer('gameSearch');

  const elements = {
    modeSwitch,
    categoryChips,
    featureCarousel,
    gameGrid,
    gameSearch,
    partyModeHint: makeHtmlContainer('partyModeHint'),
    emptyState: makeHtmlContainer('emptyState'),
    joinPanel: makeHtmlContainer('joinPanel'),
    quickCreate: makeHtmlContainer('quickCreate'),
    randomStartBtn: makeHtmlContainer('randomStartBtn'),
    joinBtn: makeHtmlContainer('joinBtn'),
    roomCodeInput: makeHtmlContainer('roomCodeInput'),
    lobbyHeader: makeHtmlContainer('lobbyHeader'),
    headerBar: makeHtmlContainer('headerBar'),
    searchWrap: makeHtmlContainer('searchWrap'),
    searchOpen: makeHtmlContainer('searchOpen'),
    searchClose: makeHtmlContainer('searchClose'),
    meBtn: makeHtmlContainer('meBtn'),
    meAvatar: makeHtmlContainer('meAvatar'),
    meName: makeHtmlContainer('meName'),
    lastGameRow: makeHtmlContainer('lastGameRow'),
    lastGameChip: makeHtmlContainer('lastGameChip'),
    resumeSection: makeHtmlContainer('resumeSection'),
    countChips: makeHtmlContainer('countChips'),
    countUnit: makeHtmlContainer('countUnit'),
    gameCount: makeHtmlContainer('gameCount'),
  };

  const sentWsPayloads = [];
  class FakeWebSocket {
    constructor() {
      this._listeners = {};
      queueMicrotask(() => {
        if (typeof this.onopen === 'function') this.onopen();
      });
    }
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
    send(raw) { sentWsPayloads.push(JSON.parse(raw)); }
    close() {}
  }

  let nextTimerId = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  const fakeClearTimeout = id => { timers.delete(id); };

  const store = new Map(storedMode ? [[PartyMode.STORAGE_KEY, storedMode]] : []);
  const session = new Map();
  let currentUrl = '';
  const defaultModeSrc = fs.readFileSync(path.join(rootDir, 'public/js/party-mode.js'), 'utf8');
  const modeSrc = restoreUnpublished ? defaultModeSrc.replace('const SHOW_UNPUBLISHED_LOBBY_GAMES = false;', 'const SHOW_UNPUBLISHED_LOBBY_GAMES = true;') : defaultModeSrc;
  const win = {
    partyLimits: limits,
    gameCatalog: catCtx.window.gameCatalog,
    SOLO_GAMES: [],
    addEventListener() {},
    scrollY: 0,
    scrollTo() {},
  };
  const sandbox = {
    window: win,
    PartyCatalog,
    WebSocket: FakeWebSocket,
    _t: key => ({ all_categories: '全部', lobby_games_count: '%s 款' }[key] || key),
    GNSession: { get: () => null, getProfile: () => ({}), clear() {} },
    PartyUI: { notice() {}, begin: () => true, end() {}, enterRoom: () => true },
    AvatarUI: { set() {} },
    AvatarPicker: { open() {} },
    Image: function() {
      const img = makeMiniEl('img');
      img.complete = false;
      return img;
    },
    URLSearchParams,
    location: { pathname: '/', search: mode === null ? '' : '?mode=' + mode, hash: '', protocol: 'http:', host: '127.0.0.1:3000' },
    history: { state: null, replaceState(_state, _title, url) { if (url) currentUrl = url; } },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    sessionStorage: { getItem: key => session.get(key) ?? null, setItem: (key, value) => session.set(key, String(value)), removeItem: key => session.delete(key) },
    fetch: () => Promise.resolve({ json: () => Promise.resolve({ rooms: [] }) }),
    requestAnimationFrame: fn => fn(),
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    document: {
      title: '',
      hidden: false,
      documentElement: { dataset: {}, classList: makeClassList() },
      getElementById: id => elements[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  sandbox.PartyMode = vm.runInNewContext(modeSrc + '\nPartyMode', sandbox);
  win.PartyMode = sandbox.PartyMode;
  vm.runInNewContext(lobbyScript, sandbox);

  return {
    html,
    elements,
    coupleBtn,
    swapBtn,
    featureCarousel,
    categoryChips,
    gameGrid,
    gameSearch,
    timers,
    sentWsPayloads,
    getMode: () => sandbox.document.documentElement.dataset.partyMode,
    getStoredMode: () => store.get(PartyMode.STORAGE_KEY),
    getCurrentUrl: () => currentUrl,
    session,
  };
}

test('1. CSS configures lobby hero card as left-image / right-text without legacy right-image override', () => {
  const css = fs.readFileSync(path.join(rootDir, 'public/party.css'), 'utf8');
  assert.doesNotMatch(
    css,
    /\.party-feature\s+:is\(img,\s*\.party-art\)\s*\{[^}]*grid-area:\s*1\s*\/\s*2/,
    'legacy right-column image override must be removed'
  );
  assert.match(css, /\.party-feature-slide\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*43%\)\s*minmax\(0,\s*57%\)/);
  assert.match(css, /\.party-feature-media\s*\{[^}]*grid-column:\s*1;/);
  assert.match(css, /\.party-feature-body\s*\{[^}]*grid-column:\s*2;[^}]*text-align:\s*left;/);
  assert.match(css, /@media\s*\(min-width:\s*680px\)\s*\{[\s\S]*?\.party-feature-slide\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*46%\)\s*minmax\(0,\s*54%\)/);
  assert.match(css, /\.party-feature-prev\s*\{\s*left:\s*14px;\s*\}/);
  assert.match(css, /\.party-feature-next\s*\{\s*right:\s*14px;\s*\}/);
  assert.match(css, /:root\[data-theme="light"\]\s+\.party-feature-arrow\s*\{/);
});

test('2. hero carousel renders 3-5 featured games with left media, right text, real covers, and 11 published couple grid cards below', () => {
  const { html, featureCarousel, gameGrid } = bootLobbyEnv();

  const idsMatch = html.match(/const FEATURED_HERO_IDS = \[([^\]]+)\];/);
  assert.ok(idsMatch, 'FEATURED_HERO_IDS should be defined in public/index.html');
  const heroIds = [...idsMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.ok(heroIds.length >= 3 && heroIds.length <= 5, `expected 3-5 hero games, got ${heroIds.length}`);
  assert.equal(new Set(heroIds).size, heroIds.length, 'hero game IDs must be unique');
  for (const id of heroIds) {
    assert.ok(LAUNCHED_GAMES.has(id), `${id} must be a launched game`);
  }

  const slides = featureCarousel.querySelectorAll('.party-feature-slide');
  assert.equal(slides.length, heroIds.length);

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    assert.equal(slide.dataset.game, heroIds[i]);
    // DOM order: image container on the left (child 0), text container on the right (child 1)
    assert.ok(slide.children[0].classList.contains('party-feature-media'), 'media must be first (left)');
    assert.ok(slide.children[1].classList.contains('party-feature-body'), 'body must be second (right)');

    const img = slide.querySelector('.party-feature-media img');
    assert.ok(img && img.getAttribute('src'), `${heroIds[i]} slide must render a cover image`);
    const coverFile = path.join(rootDir, 'public', img.getAttribute('src').replace(/^\//, ''));
    assert.ok(fs.existsSync(coverFile), `cover asset ${img.getAttribute('src')} must exist on disk`);

    const title = slide.querySelector('.party-feature-title');
    assert.ok(title && title.textContent.trim().length > 0);
    assert.equal(slide.querySelector('button.party-cta[data-game]').dataset.game, heroIds[i]);
    assert.ok(slide.querySelector('a.party-cta[href]'), 'slide must have 同屏轮玩 link');
    assert.ok(!PartyMode.containsBlacklisted(slide.textContent), `couple-mode hero slide ${heroIds[i]} must not leak swap copy`);
  }

  const dots = featureCarousel.querySelectorAll('.party-feature-dot');
  assert.equal(dots.length, heroIds.length);
  assert.equal(featureCarousel.querySelector('.party-feature-counter').textContent.trim(), `1 / ${heroIds.length}`);
  assert.equal(gameGrid.querySelectorAll('.party-card.party-plane').length, 11);
  assert.doesNotMatch(gameGrid.innerHTML, /coupleundercover\.html/);
});

test('3. left/right arrows, dots, keyboard, touch swipe, and autoplay switch carousel slides cleanly', async () => {
  const { featureCarousel, timers, sentWsPayloads } = bootLobbyEnv('swap');

  const carousel = featureCarousel.querySelector('.party-feature-carousel');
  const track = featureCarousel.querySelector('.party-feature-track');
  const prevBtn = featureCarousel.querySelector('.party-feature-prev');
  const nextBtn = featureCarousel.querySelector('.party-feature-next');
  const dots = featureCarousel.querySelectorAll('.party-feature-dot');
  const slides = featureCarousel.querySelectorAll('.party-feature-slide');
  const counter = featureCarousel.querySelector('.party-feature-counter');
  const total = slides.length;

  assert.equal(carousel.dataset.activeIndex, '0');
  assert.equal(track.style.transform, 'translateX(-0%)');
  assert.equal(slides[0].getAttribute('aria-hidden'), 'false');
  assert.equal(slides[1].getAttribute('aria-hidden'), 'true');
  assert.equal(slides[0].querySelector('button.party-cta').getAttribute('tabindex'), '0');
  assert.equal(slides[1].querySelector('button.party-cta').getAttribute('tabindex'), '-1');

  // Click Next -> index 1
  nextBtn.click();
  assert.equal(carousel.dataset.activeIndex, '1');
  assert.equal(carousel.dataset.activeGame, 'adventure');
  assert.equal(track.style.transform, 'translateX(-100%)');
  assert.equal(counter.textContent.trim(), `2 / ${total}`);
  assert.equal(dots[1].getAttribute('aria-selected'), 'true');
  assert.equal(dots[0].getAttribute('aria-selected'), 'false');
  assert.equal(slides[1].querySelector('button.party-cta').getAttribute('tabindex'), '0');
  assert.equal(slides[0].querySelector('button.party-cta').getAttribute('tabindex'), '-1');

  // Click Prev twice -> wraps from 1 -> 0 -> total - 1
  prevBtn.click();
  assert.equal(carousel.dataset.activeIndex, '0');
  prevBtn.click();
  assert.equal(carousel.dataset.activeIndex, String(total - 1));
  assert.equal(track.style.transform, `translateX(-${(total - 1) * 100}%)`);
  assert.equal(counter.textContent.trim(), `${total} / ${total}`);

  // Click Next from last -> wraps back to 0
  nextBtn.click();
  assert.equal(carousel.dataset.activeIndex, '0');
  assert.equal(track.style.transform, 'translateX(-0%)');

  // Click dot #3 (index 2) -> jumps directly to slide 2 (lovedice)
  dots[2].click();
  assert.equal(carousel.dataset.activeIndex, '2');
  assert.equal(carousel.dataset.activeGame, 'lovedice');
  assert.equal(track.style.transform, 'translateX(-200%)');

  // Keyboard ArrowRight / ArrowLeft
  carousel.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(carousel.dataset.activeIndex, '3');
  carousel.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(carousel.dataset.activeIndex, '2');

  // Touch swipe left -> next (2 -> 3); swipe right -> prev (3 -> 2); vertical scroll ignored
  carousel.dispatch('touchstart', { touches: [{ clientX: 240, clientY: 100 }] });
  carousel.dispatch('touchend', { changedTouches: [{ clientX: 160, clientY: 105 }] });
  assert.equal(carousel.dataset.activeIndex, '3');

  carousel.dispatch('touchstart', { touches: [{ clientX: 120, clientY: 100 }] });
  carousel.dispatch('touchend', { changedTouches: [{ clientX: 200, clientY: 104 }] });
  assert.equal(carousel.dataset.activeIndex, '2');

  carousel.dispatch('touchstart', { touches: [{ clientX: 150, clientY: 100 }] });
  carousel.dispatch('touchend', { changedTouches: [{ clientX: 100, clientY: 220 }] });
  assert.equal(carousel.dataset.activeIndex, '2', 'vertical scroll must not switch slides');

  // Autoplay timer advances slide and pauses on mouseenter
  const autoEntries = [...timers.values()].filter(t => t.ms === 6000);
  assert.equal(autoEntries.length, 1, 'should schedule a single 6s autoplay timer');
  autoEntries[0].fn();
  assert.equal(carousel.dataset.activeIndex, '3');

  carousel.dispatch('mouseenter');
  assert.equal([...timers.values()].filter(t => t.ms === 6000).length, 0, 'hover should pause autoplay');
  carousel.dispatch('mouseleave');
  assert.equal([...timers.values()].filter(t => t.ms === 6000).length, 1, 'mouseleave should resume autoplay');

  // Clicking 联机开房 on the active slide creates a room for that game
  slides[3].querySelector('button.party-cta[data-game]').click();
  await new Promise(resolve => queueMicrotask(resolve));
  assert.equal(sentWsPayloads.length, 1);
  assert.equal(sentWsPayloads[0].type, 'create_room');
  assert.equal(sentWsPayloads[0].data.game, slides[3].dataset.game);
});

test('4. hero carousel syncs with couple/swap mode switch and hides during category filter or search', () => {
  const { featureCarousel, categoryChips, gameSearch, swapBtn, coupleBtn } = bootLobbyEnv();

  // Move to slide 1 (adventure) and switch to swap mode
  featureCarousel.querySelector('.party-feature-next').click();
  assert.equal(featureCarousel.querySelector('.party-feature-carousel').dataset.activeIndex, '1');

  swapBtn.click();
  const swapCarousel = featureCarousel.querySelector('.party-feature-carousel');
  assert.equal(swapCarousel.dataset.activeIndex, '1', 'active slide index should persist across mode toggle');
  assert.match(featureCarousel.innerHTML, /href="\/adventure\.html\?mode=swap"/);
  assert.match(featureCarousel.querySelectorAll('.party-feature-meta')[1].textContent, /2–8 人/);

  // Switch back to couple mode
  coupleBtn.click();
  assert.match(featureCarousel.innerHTML, /href="\/adventure\.html\?mode=couple"/);
  assert.ok(!PartyMode.containsBlacklisted(featureCarousel.textContent));

  // Selecting a non-ALL category hides the hero carousel
  const vibeChip = categoryChips.querySelectorAll('.lb-cat-chip').find(c => c.dataset.category === '亲密升温');
  vibeChip.click();
  assert.equal(featureCarousel.style.display, 'none');

  // Returning to ALL restores the hero carousel
  const allChip = categoryChips.querySelectorAll('.lb-cat-chip').find(c => c.dataset.category === '全部');
  allChip.click();
  assert.equal(featureCarousel.style.display, '');
  assert.ok(featureCarousel.querySelectorAll('.party-feature-slide').length >= 3);

  // Typing a search query hides the hero carousel; clearing restores it
  gameSearch.value = '国王';
  gameSearch.dispatch('input');
  assert.equal(featureCarousel.style.display, 'none');

  gameSearch.value = '';
  gameSearch.dispatch('input');
  assert.equal(featureCarousel.style.display, '');
});


test('unpublished games stay out of both lobby modes and search; one switch restores all eight', () => {
  const hidden = ['couplequiz', 'couplemono', 'heartcards', 'pairquiz', 'permission', 'ledgeraffair', 'redline', 'greenhat'];
  const ordered = ['partyludo', 'adventure', 'lovedice', 'posedice', 'mooncourt', 'ghostcard', 'coupleundercover', 'desireauction', 'peachslots', 'truthdare', 'partywheel', 'couplebomb'];
  for (const id of hidden) {
    assert.ok(LAUNCHED_GAMES.has(id));
    assert.ok(fs.existsSync(path.join(rootDir, 'public', id + '.html')));
    assert.equal(PartyMode.isLobbyPublished(id), false);
  }
  const cardIds = grid => Array.from(grid.innerHTML.matchAll(/href="\/([^"/]+)\.html\?mode=/g), m => m[1] === 'party-ludo' ? 'partyludo' : m[1]);
  for (const mode of ['couple', 'swap']) {
    const expected = ordered.filter(id => mode !== 'couple' || id !== 'coupleundercover');
    const { gameGrid, gameSearch, featureCarousel } = bootLobbyEnv(mode);
    assert.deepEqual(cardIds(gameGrid), expected);
    assert.ok(!hidden.some(id => featureCarousel.innerHTML.includes(`data-game="${id}"`)));
    for (const id of hidden) {
      gameSearch.value = id;
      gameSearch.dispatch('input');
      assert.ok(!cardIds(gameGrid).includes(id));
    }
    const restored = bootLobbyEnv(mode, true);
    assert.deepEqual(cardIds(restored.gameGrid), expected.concat(hidden));
  }
});

test('plain homepage and mode=multi reach the published multiplayer lobby even with a saved couple preference', () => {
  for (const saved of [null, 'couple']) {
    for (const [query, mode, count] of [[null, 'swap', 12], ['multi', 'swap', 12], ['swap', 'swap', 12], ['couple', 'couple', 11]]) {
      const lobby = bootLobbyEnv(query, false, saved);
      assert.equal(lobby.getMode(), mode);
      assert.equal(lobby.getStoredMode(), mode);
      assert.equal(lobby.getCurrentUrl(), '/?mode=' + mode);
      assert.equal((lobby.gameGrid.innerHTML.match(/class="party-card /g) || []).length, count);
      assert.equal((lobby.gameGrid.innerHTML.match(/联机开房/g) || []).length, count);
      assert.equal(lobby.gameGrid.innerHTML.includes('coupleundercover.html'), mode === 'swap');
      assert.ok(!lobby.gameGrid.innerHTML.includes('permission.html'));
      assert.notEqual(lobby.swapBtn.style.display, 'none');
      assert.notEqual(lobby.coupleBtn.style.display, 'none');
      assert.equal(lobby.coupleBtn.getAttribute('aria-selected'), mode === 'couple' ? 'true' : 'false');
    }
  }
  const restored = bootLobbyEnv('multi', true, 'couple');
  assert.equal(restored.getMode(), 'swap');
  assert.equal((restored.gameGrid.innerHTML.match(/class="party-card /g) || []).length, 20);
});


test('mode tabs stay reachable on a multiplayer → couple → multiplayer round trip', () => {
  const lobby = bootLobbyEnv('multi');
  for (const [tab, other, mode] of [[lobby.coupleBtn, lobby.swapBtn, 'couple'], [lobby.swapBtn, lobby.coupleBtn, 'swap']]) {
    assert.notEqual(tab.style.display, 'none', 'the next mode must be reachable before clicking');
    tab.click();
    assert.notEqual(tab.style.display, 'none');
    assert.notEqual(other.style.display, 'none');
    assert.equal(tab.getAttribute('aria-selected'), 'true');
    assert.equal(other.getAttribute('aria-selected'), 'false');
    assert.equal(lobby.getCurrentUrl(), '/?mode=' + mode);
    const multi = mode === 'swap';
    assert.equal(lobby.elements.joinPanel.style.display === 'none', false);
    assert.equal(lobby.elements.quickCreate.style.display === 'none', false);
    assert.equal(lobby.gameGrid.querySelectorAll('button[data-game]').length, multi ? 12 : 11);
    assert.equal(lobby.gameGrid.innerHTML.includes('coupleundercover.html'), multi);
  }
});

test('published same-screen games resume from grid and featured links without changing unreleased games', () => {
  const resumed = ['party-ludo', 'adventure', 'lovedice', 'posedice', 'mooncourt', 'ghostcard',
    'coupleundercover', 'desireauction', 'peachslots', 'truthdare', 'partywheel', 'couplebomb'];
  for (const mode of ['couple', 'swap']) {
    const lobby = bootLobbyEnv(mode);
    const links = lobby.gameGrid.querySelectorAll('a[href]');
    for (const id of resumed.filter(id => mode !== 'couple' || id !== 'coupleundercover')) {
      const link = links.find(a => a.getAttribute('href').startsWith('/' + id + '.html?'));
      assert.ok(link, id);
      assert.equal(link.getAttribute('href'), '/' + id + '.html?mode=' + mode);
      lobby.session.set('gn_local_fresh', '1'); // discard stale navigation intent, not the game save
      link.onclick({ preventDefault() {} });
      assert.equal(lobby.session.has('gn_local_fresh'), false, id);
    }
    const restoredCatalog = bootLobbyEnv(mode, true);
    const unreleased = restoredCatalog.gameGrid.querySelectorAll('a[href]').find(a => a.getAttribute('href').startsWith('/pairquiz.html?'));
    assert.equal(unreleased.getAttribute('href'), '/pairquiz.html?mode=' + mode + '&fresh=1');
    unreleased.onclick({ preventDefault() {} });
    assert.equal(restoredCatalog.session.get('gn_local_fresh'), '1');
    const feature = lobby.featureCarousel.querySelectorAll('a[href]').find(a => a.getAttribute('href').startsWith('/desireauction.html?'));
    assert.ok(feature);
    assert.equal(feature.getAttribute('href'), '/desireauction.html?mode=' + mode);
    feature.onclick({ preventDefault() {} });
    assert.equal(lobby.session.has('gn_local_fresh'), false);
  }
});

test('couple lobby controls send two-player creation, filtered random and mode-aware code join intents', async () => {
  const hidden = ['coupleundercover', 'couplequiz', 'couplemono', 'heartcards', 'pairquiz', 'permission', 'ledgeraffair', 'redline', 'greenhat'];
  for (const button of ['quickCreate', 'randomStartBtn', 'joinBtn']) {
    const lobby = bootLobbyEnv('couple');
    lobby.elements.roomCodeInput.value = '012345';
    lobby.elements[button].click();
    await Promise.resolve();
    assert.equal(lobby.sentWsPayloads.length, 1);
    const { type, data } = lobby.sentWsPayloads[0];
    if (button === 'joinBtn') {
      assert.equal(type, 'join_room');
      assert.equal(data.expectedMode, 'couple');
      assert.equal(data.roomId, '012345');
    } else {
      assert.equal(type, 'create_room');
      assert.equal(data.mode, 'couple');
      if (button === 'quickCreate') assert.equal(data.game, 'truthdare');
      else {
        assert.equal(data.random, true);
        assert.equal(data.candidates.length, 11);
        assert.ok(!data.candidates.some(id => hidden.includes(id)));
      }
    }
  }
});
