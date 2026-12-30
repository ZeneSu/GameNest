'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'public/peachslots.html'), 'utf8');
const css = fs.readFileSync(path.join(rootDir, 'public/peachslots.css'), 'utf8');
const deck = require('../public/peachslots.json');
const PeachSlots = require('../public/js/peachslots');

function makeClassList() {
  const set = new Set();
  return {
    add(name) { set.add(name); },
    remove(name) { set.delete(name); },
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) set.delete(name);
        else set.add(name);
      } else if (force) {
        set.add(name);
      } else {
        set.delete(name);
      }
    },
    has(name) { return set.has(name); },
  };
}

async function createLocalHarness({ random = () => 0.9, withAnimations = false,
  localStorage, reducedMotion = false, withDeck = false } = {}) {
  const bodyClasses = makeClassList();
  const machineClasses = makeClassList();
  const controls = {
    '#psCount': { value: '3' },
    '#psSeats': { textContent: '' },
    '#psCap': { value: 'light' },
    button: {},
    '[data-again]': {},
    '.ps-result': { hidden: false },
    '.ps-progress': { textContent: '' },
    '.ps-machine': { classList: machineClasses },
    '.ps-effect': { textContent: '' },
    '[data-wild]': null,
    select: { value: '0-1' },
  };

  const reelAnimations = [null, null, null];
  const reelClassLists = [makeClassList(), makeClassList(), makeClassList()];
  const strips = reelClassLists.map((cl, column) => ({
    innerHTML: '',
    parentElement: { classList: cl },
    ...(withAnimations
      ? {
          animate(_kf, _opts) {
            let resolveFinished;
            const finished = new Promise(res => { resolveFinished = res; });
            return reelAnimations[column] = {
              finished,
              currentTime: 0,
              playState: 'running',
              plays: 0,
              pause() { this.playState = 'paused'; },
              play() { this.playState = 'running'; this.plays++; },
              finish() {
                this.currentTime = _opts.duration;
                this.playState = 'finished';
                resolveFinished();
              },
              cancel() {},
            };
          },
        }
      : {}),
  }));

  const actionButtons = new Map();
  for (const act of ['spin', 'complete', 'skip', 'confirm_swap']) {
    actionButtons.set(act, { dataset: { action: act }, isConnected: true });
  }
  const holdButtons = [0, 1, 2].map(col => ({ dataset: { hold: String(col) } }));

  const root = {
    innerHTML: '',
    querySelector(sel) { return controls[sel] || null; },
    querySelectorAll(sel) {
      if (sel === '[data-action]') return [...actionButtons.values()];
      if (sel === '[data-hold]') return holdButtons;
      if (sel === '.ps-strip') return strips;
      return [];
    },
  };

  const elements = {
    psLocal: root,
    psFreeze: { hidden: true },
    psPaused: { open: false, showModal() { this.open = true; }, oncancel: null, onclose: null },
  };

  const context = {
    Math: Object.assign(Object.create(Math), { random }),
    localStorage,
    matchMedia: () => ({ matches: reducedMotion }),
    location: { pathname: '/peachslots.html', search: '' },
    URLSearchParams,
    addEventListener() {},
    document: {
      body: { classList: bodyClasses },
      addEventListener() {},
      getElementById: id => elements[id] || null,
    },
    fetch: async () => ({ json: () => deck }),
  };
  context.window = context;

  for (const script of ['ui/avatar', 'party-ui', 'party-roles', ...(withDeck ? ['party-deck'] : []), 'peachslots', 'renderers/peachslots']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), context);
  }
  await new Promise(resolve => setImmediate(resolve));

  return {
    root,
    controls,
    elements,
    bodyClasses,
    machineClasses,
    reelClassLists,
    actionButtons,
    holdButtons,
    reelAnimations,
    finishReels: async (columns = [0, 1, 2]) => {
      for (const column of columns) reelAnimations[column]?.finish();
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

test('HTML and CSS enforce deep black/wine fine-gold palette, 3D reel feel, gold bottom CTA, and zero-scroll layout', () => {
  // Standalone page shell & single-row topbar
  assert.match(html, /<body class="ps-local ps-slots-page">/);
  assert.match(html, /<nav class="ps-topbar">/);
  assert.match(html, /class="ps-nav-link" href="\/"/);
  assert.match(html, /<strong class="ps-nav-title">桃色老虎机<\/strong>/);
  assert.match(html, /<button id="psFreeze" hidden>/);

  // Deep black + burgundy wine + fine gold hairline variables
  assert.match(css, /--ps-void:\s*#080507;/);
  assert.match(css, /--ps-wine:\s*#5e1326;/);
  assert.match(css, /--ps-gold-line:\s*rgba\(228,\s*193,\s*122/);
  assert.match(css, /--ps-gold-btn:\s*linear-gradient/);

  // Zero-scroll viewport shell in both standalone and online room
  assert.match(css, /body\.ps-slots-page\s*\{[\s\S]*?height:\s*100dvh;[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /body\.ps-slots-page #psLocal\s*\{[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /body\.gn-in-play:has\(\.ps-slots-play\)\s*\{[\s\S]*?height:\s*100dvh;[\s\S]*?overflow:\s*hidden;/);

  // Single-row topbar never wraps
  assert.match(css, /body\.ps-slots-page nav\.ps-topbar\s*\{[\s\S]*?flex-wrap:\s*nowrap;/);

  // Tactile 3D drum reel shading + center payline + triangular payline pointers
  assert.match(css, /--ps-reel-drum:\s*linear-gradient\(180deg/);
  assert.match(css, /\.ps-reel::before\s*\{[\s\S]*?linear-gradient/);
  assert.match(css, /\.ps-reel::after\s*\{[\s\S]*?top:\s*50%;/);
  assert.match(css, /\.ps-machine::before,\s*\.ps-machine::after\s*\{[\s\S]*?clip-path:/);

  // Bottom dock & metallic gold primary CTA
  assert.match(css, /\.ps-dock\s*\{[\s\S]*?display:\s*flex;/);
  assert.match(css, /\.ps-panel\.ps-slots button\.ps-gold-btn,[\s\S]*?background:\s*var\(--ps-gold-btn\);/);

  // Light theme overrides preserve PeachSlots and shared party-game compatibility
  assert.match(css, /:root\[data-theme="light"\]\s*\{[\s\S]*?--ps-gold-btn:/);
  assert.match(css, /:root\[data-theme="light"\]\s*\{[\s\S]*?--ps-reel-icon:/);
  assert.match(css, /:root\[data-theme="light"\] \.ps-local nav button:hover\s*\{[^}]*color:\s*#6B1829;/);

  // Reel icon & mobile 375px layout rules
  assert.match(css, /\.ps-reel-icon\s*\{/);
  assert.match(css, /\.ps-reel-svg\s*\{/);
  assert.match(css, /\.ps-reel-word\s*\{/);
  assert.match(css, /@media \(max-width:\s*390px\)/);
});

test('local setup and play views render luxury cabinet, 3 reels, bottom gold dock, and toggle ps-in-game', async () => {
  const h = await createLocalHarness({ random: () => 0.9 });

  // Setup state: not yet in game, gold CTA docked at bottom
  assert.equal(h.bodyClasses.has('ps-in-game'), false);
  assert.match(h.root.innerHTML, /class="ps-panel ps-slots ps-slots-setup"/);
  assert.match(h.root.innerHTML, /<footer class="ps-dock"><button class="ps-primary ps-gold-btn">开始轮玩<\/button><\/footer>/);

  // Start game -> enters play view & marks body ps-in-game
  h.controls.button.onclick();
  assert.equal(h.bodyClasses.has('ps-in-game'), true);
  assert.equal(h.elements.psFreeze.hidden, false);
  assert.match(h.root.innerHTML, /class="ps-panel ps-slots ps-slots-play"/);
  assert.match(h.root.innerHTML, /class="ps-scores" style="--ps-players:3"/);
  assert.match(h.root.innerHTML, /class="ps-cabinet"/);
  assert.match(h.root.innerHTML, /class="ps-marquee"/);

  // Exactly 3 reel columns labeled 地点 / 动作 / 部位 with idle inline SVG icons (no ✦ placeholder)
  const cols = [...h.root.innerHTML.matchAll(/<div class="ps-col"><small>([^<]+)<\/small>/g)].map(m => m[1]);
  assert.deepEqual(cols, ['地点', '动作', '部位']);
  assert.equal((h.root.innerHTML.match(/class="ps-reel"/g) || []).length, 3);
  const idleIcons = [...h.root.innerHTML.matchAll(/<svg class="ps-reel-svg"[^>]*data-icon="([^"]+)"/g)].map(m => m[1]);
  assert.equal(idleIcons.length, 3, 'idle state renders 3 inline SVG column icons');
  assert.match(idleIcons[0], /^place-/);
  assert.match(idleIcons[1], /^action-/);
  assert.match(idleIcons[2], /^part-/);
  assert.doesNotMatch(h.root.innerHTML, /ps-idle-mark[^>]*>✦</);
  assert.match(h.root.innerHTML, /<footer class="ps-dock"><button class="ps-primary ps-gold-btn" data-action="spin">✦ 转动三列<\/button><\/footer>/);

  // Spin -> reveals 3 SVG icons + readable words in reels, readout, gold complete CTA, and ghost skip CTA
  h.actionButtons.get('spin').onclick();
  const spunIcons = [...h.root.innerHTML.matchAll(/<svg class="ps-reel-svg"[^>]*data-icon="([^"]+)"/g)].map(m => m[1]);
  const spunWords = [...h.root.innerHTML.matchAll(/<span class="ps-reel-word">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.equal(spunIcons.length, 3, 'spun reels render 3 inline SVG icons');
  assert.equal(spunWords.length, 3, 'spun reels still display all 3 task words');
  assert.match(spunIcons[0], /^place-/);
  assert.match(spunIcons[1], /^action-/);
  assert.match(spunIcons[2], /^part-/);
  assert.ok(h.root.innerHTML.includes(spunWords.join(' · ')), 'reel words match readout phrase');
  assert.match(h.root.innerHTML, /stroke="currentColor"/);
  assert.match(h.root.innerHTML, /class="ps-readout"/);
  assert.match(h.root.innerHTML, /class="ps-readout-phrase"/);
  assert.match(h.root.innerHTML, /<button class="ps-ghost-btn" data-action="skip">跳过<\/button><button class="ps-primary ps-gold-btn" data-action="complete">已完成（丈夫 \+10）<\/button>/);

  // Complete -> feedback toast inside cabinet, idle SVG icons return, dock returns to gold spin CTA
  h.actionButtons.get('complete').onclick();
  assert.equal((h.root.innerHTML.match(/<svg class="ps-reel-svg"/g) || []).length, 3);
  assert.match(h.root.innerHTML, /class="ps-feedback"/);
  assert.match(h.root.innerHTML, /data-action="spin">✦ 转动三列<\/button>/);
});

test('reel icon mapping is deterministic and spin tape renders inline SVGs with words', async () => {
  const h1 = await createLocalHarness({ random: () => 0.25, withAnimations: true });
  h1.controls.button.onclick();
  h1.actionButtons.get('spin').onclick();
  const icons1 = [...h1.root.innerHTML.matchAll(/data-icon="([^"]+)"/g)].map(m => m[1]);
  const words1 = [...h1.root.innerHTML.matchAll(/<span class="ps-reel-word">([^<]+)<\/span>/g)].map(m => m[1]);

  const h2 = await createLocalHarness({ random: () => 0.25 });
  h2.controls.button.onclick();
  h2.actionButtons.get('spin').onclick();
  const icons2 = [...h2.root.innerHTML.matchAll(/data-icon="([^"]+)"/g)].map(m => m[1]);
  const words2 = [...h2.root.innerHTML.matchAll(/<span class="ps-reel-word">([^<]+)<\/span>/g)].map(m => m[1]);

  assert.deepEqual(words1, words2);
  assert.deepEqual(icons1, icons2, 'same words deterministically map to identical SVG icons');
  await h1.finishReels();
});

test('spin animation toggles is-spinning, settles reels with is-landed, and reveals result dock after completion', async () => {
  const h = await createLocalHarness({ random: () => 0.9, withAnimations: true });
  h.controls.button.onclick();
  h.actionButtons.get('spin').onclick();

  // While spinning: machine is-spinning, result hidden, progress populated
  assert.equal(h.machineClasses.has('is-spinning'), true);
  assert.equal(h.controls['.ps-result'].hidden, true);
  assert.match(h.controls['.ps-progress'].textContent, /转动中 · 已停 0 \/ 3 列/);

  // Finish animations -> clears is-spinning, marks reels landed, shows result dock
  await h.finishReels();
  assert.equal(h.machineClasses.has('is-spinning'), false);
  assert.equal(h.controls['.ps-result'].hidden, false);
  assert.equal(h.controls['.ps-progress'].textContent, '');
  assert.ok(h.reelClassLists.every(cl => cl.has('is-landed')));
});

test('online renderer renders special cabinet state, waiting pill for non-active seat, and cleans up ps-in-game on lobby return', async () => {
  const bodyClasses = makeClassList();
  const container = {
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const context = {
    PeachSlots,
    PartyMode: { readMode: () => 'couple' },
    PartyUI: { avatarLabel: (_i, _n, l) => l, notice() {}, dialog() {} },
    roomCommon: { mode: 'couple', frozen: false, seats: [{ index: 0, nickname: '小桃', label: '位1' }, { index: 1, nickname: '阿辰', label: '位2' }] },
    getPlayerName: i => '玩家' + (i + 1),
    makeGameMove() {},
    document: {
      body: { classList: bodyClasses },
      getElementById: () => null,
      addEventListener() {},
    },
    fetch: async () => ({ json: () => deck }),
    location: { pathname: '/game.html', search: '' },
    URLSearchParams,
    addEventListener() {},
  };
  context.window = context;

  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/peachslots'), 'utf8'), context);
  const renderer = context.window.gameRenderers.get('peachslots');
  assert.ok(renderer);

  // Build state with a 'hold' special task on seat 0
  const state = PeachSlots.createState();
  state._mode = 'couple';
  PeachSlots.initGame(state, 2);
  const draws = [0.99, 0, 0, 0, 0, Object.keys(PeachSlots.specials).indexOf('hold') / 4];
  assert.equal(PeachSlots.handleMove({ action: 'spin', revision: 0 }, state, 0, deck, 'light', () => draws.shift()), null);

  // Render as active seat 0
  renderer.render(state, container, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bodyClasses.has('ps-in-game'), true);
  assert.match(container.innerHTML, /class="ps-cabinet" data-special="hold"/);
  assert.match(container.innerHTML, /class="ps-special-bar"/);
  assert.match(container.innerHTML, /data-hold="0"/);
  assert.match(container.innerHTML, /class="ps-primary ps-gold-btn" data-action="complete"/);

  // Render as partner seat 1 -> sees ghost skip + waiting pill, not gold complete button
  renderer.render(state, container, 1);
  assert.match(container.innerHTML, /class="ps-ghost-btn" data-action="skip"/);
  assert.match(container.innerHTML, /class="ps-waiting-pill"/);
  assert.doesNotMatch(container.innerHTML, /data-action="complete"/);

  // Returning to lobby removes ps-in-game
  renderer.onReturnToLobby();
  assert.equal(bodyClasses.has('ps-in-game'), false);
});


const storageKey = 'peachslots.local.v1';
function memoryStorage(initial = null) {
  const data = new Map(initial ? [[storageKey, JSON.stringify(initial)]] : []);
  return {
    setItem: (k, v) => data.set(k, v),
    getItem: k => data.get(k),
    removeItem: k => data.delete(k),
    snapshot: () => JSON.parse(data.get(storageKey)),
  };
}

async function spinningPage(localStorage) {
  const h = await createLocalHarness({ localStorage, withAnimations: true, withDeck: true });
  h.controls.button.onclick();
  h.actionButtons.get('spin').onclick();
  return h;
}

function resume(h) {
  h.elements.psPaused.returnValue = 'resume';
  h.elements.psPaused.open = false;
  h.elements.psPaused.onclose();
}

test('paused refresh after two reels stop resumes only the final reel from its saved elapsed time', async () => {
  const localStorage = memoryStorage();
  const first = await spinningPage(localStorage);
  await first.finishReels([0, 1]);
  first.reelAnimations[2].currentTime = 1100;
  first.elements.psFreeze.onclick();
  const saved = localStorage.snapshot();
  assert.deepEqual(saved.pausedSpin, { revision: saved.state.revision, reels: [null, null, { from: null, elapsed: 1100 }] });
  assert.equal(first.controls['.ps-result'].hidden, true);

  // New RNG cannot change a task whose random outcome was committed before the pause.
  const restored = await createLocalHarness({ localStorage, random: () => 0.1, withAnimations: true, withDeck: true });
  assert.deepEqual(localStorage.snapshot(), saved);
  assert.equal(restored.elements.psPaused.open, true);
  assert.equal(restored.controls['.ps-result'].hidden, true);
  assert.match(restored.controls['.ps-progress'].textContent, /2 \/ 3 列/);
  assert.equal(restored.reelAnimations[0], null);
  assert.equal(restored.reelAnimations[1], null);
  assert.equal(restored.reelAnimations[2].playState, 'paused');
  assert.equal(restored.reelAnimations[2].currentTime, 1100);
  restored.actionButtons.get('complete').onclick();
  assert.deepEqual(localStorage.snapshot(), saved);
  resume(restored);
  assert.equal(restored.reelAnimations[2].playState, 'running');
  assert.equal(restored.reelAnimations[2].currentTime, 1100);
  assert.equal(restored.controls['.ps-result'].hidden, true);
  restored.actionButtons.get('complete').onclick(); // Still cannot score until animation completes.
  assert.deepEqual(localStorage.snapshot().state, saved.state);
  await restored.finishReels([2]);
  assert.equal(restored.controls['.ps-result'].hidden, false);
  const settled = localStorage.snapshot();
  assert.equal(settled.pause, null);
  assert.equal(settled.pausedSpin, undefined);
  assert.deepEqual(settled.state, saved.state);
  assert.deepEqual(settled.deckHistory, saved.deckHistory);
  restored.actionButtons.get('complete').onclick();
  restored.actionButtons.get('complete').onclick();
  assert.deepEqual(localStorage.snapshot().state.scores, [10, 0, 0]);
  assert.equal(localStorage.snapshot().state.currentPlayer, 1);
  assert.equal(localStorage.snapshot().deckHistory.round, 1);
});

test('same-page resume never rewinds landed reels; repeated pause saves only remaining playback', async () => {
  const localStorage = memoryStorage();
  const h = await spinningPage(localStorage);
  await h.finishReels([0]);
  h.reelAnimations[1].currentTime = 800;
  h.reelAnimations[2].currentTime = 800;
  h.elements.psFreeze.onclick();
  assert.deepEqual(localStorage.snapshot().pausedSpin.reels, [null, { from: null, elapsed: 800 }, { from: null, elapsed: 800 }]);
  resume(h);
  assert.equal(h.reelAnimations[0].plays, 0);
  assert.equal(h.reelAnimations[1].plays, 1);
  await h.finishReels([1]);
  h.reelAnimations[2].currentTime = 1300;
  h.elements.psFreeze.onclick();
  assert.deepEqual(localStorage.snapshot().pausedSpin.reels, [null, null, { from: null, elapsed: 1300 }]);
  resume(h);
  assert.equal(h.reelAnimations[1].plays, 1);
  assert.equal(h.reelAnimations[2].plays, 2);
  await h.finishReels([2]);
  assert.equal(h.controls['.ps-result'].hidden, false);
});

test('active reloads, legacy or malformed animation records, and reduced motion settle without changing the outcome or pause', async () => {
  const localStorage = memoryStorage();
  const first = await spinningPage(localStorage);
  const active = localStorage.snapshot();
  first.reelAnimations[2].currentTime = 450;
  first.elements.psFreeze.onclick();
  const valid = localStorage.snapshot();
  const legacy = structuredClone(valid);
  delete legacy.pausedSpin;
  const stale = structuredClone(valid);
  stale.pausedSpin.revision++;
  const malformed = structuredClone(valid);
  malformed.pausedSpin.reels[2].elapsed = 2000;
  for (const [snapshot, reducedMotion] of [[active, false], [legacy, false], [stale, false], [malformed, false], [valid, true]]) {
    const storage = memoryStorage(snapshot);
    const h = await createLocalHarness({ localStorage: storage, withAnimations: true, withDeck: true, reducedMotion });
    assert.ok(h.reelAnimations.every(a => a === null));
    assert.equal(h.controls['.ps-result'].hidden, false);
    assert.equal(h.elements.psPaused.open, !!snapshot.pause);
    assert.equal(storage.snapshot().pausedSpin, undefined);
    assert.deepEqual(storage.snapshot().pause, snapshot.pause);
    assert.deepEqual(storage.snapshot().state, snapshot.state);
    assert.deepEqual(storage.snapshot().deckHistory, snapshot.deckHistory);
  }
});

test('a paused hold reroll preserves the prior strip words and held column on restore', async () => {
  const localStorage = memoryStorage();
  // Supply a valid already-settled hold task to exercise the actual local hold action.
  const first = await spinningPage(localStorage);
  await first.finishReels();
  const beforeHold = localStorage.snapshot();
  beforeHold.state.task.special = 'hold';
  const storage = memoryStorage(beforeHold);
  const h = await createLocalHarness({ localStorage: storage, withAnimations: true, withDeck: true, random: () => 0.2 });
  h.holdButtons[1].onclick();
  h.reelAnimations[0].currentTime = 300;
  h.reelAnimations[2].currentTime = 300;
  h.elements.psFreeze.onclick();
  const saved = storage.snapshot();
  assert.equal(saved.state.task.used, true);
  assert.equal(saved.state.task.words[1], beforeHold.state.task.words[1]);
  assert.deepEqual(saved.pausedSpin.reels, [
    { from: beforeHold.state.task.words[0], elapsed: 300 }, null,
    { from: beforeHold.state.task.words[2], elapsed: 300 },
  ]);
  const restored = await createLocalHarness({ localStorage: storage, withAnimations: true, withDeck: true, random: () => 0.99 });
  assert.deepEqual(storage.snapshot(), saved);
  assert.equal(restored.reelAnimations[1], null);
  assert.equal(restored.reelAnimations[0].currentTime, 300);
  assert.equal(restored.reelAnimations[2].currentTime, 300);
  resume(restored);
  await restored.finishReels([0, 2]);
  assert.deepEqual(storage.snapshot().state, saved.state);
  assert.equal(restored.controls['.ps-result'].hidden, false);
});
