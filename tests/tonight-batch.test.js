const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { LAUNCHED_GAMES } = require('../games/lib/launch');
const Adventure = require('../public/js/adventure');
const OldMaid = require('../public/js/ghostcard');
const PeachSlots = require('../public/js/peachslots');
const peachDeck = require('../public/peachslots.json');
const ledgerGame = require('../games/ledgeraffair');

const rootDir = path.resolve(__dirname, '..');

test('1. lobby preserves all 20 games in dual-module mode with requested front ordering', () => {
  assert.equal(LAUNCHED_GAMES.size, 20);
  const html = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  const match = html.match(/const __allGames = \[([\s\S]*?)\];/);
  assert.ok(match, '__allGames should exist in public/index.html');
  const ids = [...match[1].matchAll(/window\.gameCatalog\.byId\('([^']+)'\)/g)].map(m => m[1]);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, 20);
  const expectedPrefix = [
    'partyludo',
    'adventure',
    'lovedice',
    'posedice',
    'desireauction',
    'couplemono',
    'ghostcard',
    'crown',
    'peachslots',
    'truthdare',
    'partywheel',
  ];
  assert.deepEqual(ids.slice(0, expectedPrefix.length), expectedPrefix);
  assert.deepEqual([...ids].sort(), [...LAUNCHED_GAMES].sort());
  assert.match(html, /data-mode="couple"/);
  assert.match(html, /data-mode="swap"/);
});

test('2. six covers use compressed WebP assets and replace single-char placeholders', () => {
  const catalogSrc = fs.readFileSync(path.join(rootDir, 'public/js/game-catalog.js'), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(catalogSrc, ctx);
  const expectedCovers = {
    adventure: '/assets/party/adventure.webp',
    permission: '/assets/party/permission.webp',
    ledgeraffair: '/assets/party/ledgeraffair.webp',
    redline: '/assets/party/redline.webp',
    greenhat: '/assets/party/greenhat.webp',
    partyludo: '/assets/party/partyludo-gemini.webp',
  };
  for (const [id, coverPath] of Object.entries(expectedCovers)) {
    const entry = ctx.window.gameCatalog.byId(id);
    assert.equal(entry.cover, coverPath, `${id} should reference ${coverPath}`);
    const fullPath = path.join(rootDir, 'public', coverPath.slice(1));
    assert.ok(fs.existsSync(fullPath), `${coverPath} must exist on disk`);
    const size = fs.statSync(fullPath).size;
    assert.ok(size > 1000 && size < 150 * 1024, `${coverPath} should be compressed (got ${size} bytes)`);
  }
  const html = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  const iconSetMatch = html.match(/const iconGames = new Set\(\[([^\]]*)\]\);/);
  assert.ok(iconSetMatch);
  for (const id of ['adventure', 'permission', 'ledgeraffair', 'redline', 'greenhat']) {
    assert.ok(!iconSetMatch[1].includes(`'${id}'`), `${id} should no longer use single-char icon placeholder`);
  }
});

test('3. light/dark theme toggle persists selection and defines exact light palette', () => {
  const themeSrc = fs.readFileSync(path.join(rootDir, 'public/js/theme.js'), 'utf8');
  const store = new Map();
  function bootTheme() {
    const metas = new Map();
    const docEl = { dataset: {}, classList: { add() {} } };
    const events = [];
    const ctx = {
      localStorage: {
        getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)),
      },
      document: {
        documentElement: docEl,
        head: { appendChild(node) { metas.set(node.name, node); } },
        createElement() {
          return {
            name: '',
            attrs: {},
            setAttribute(k, v) { this.attrs[k] = v; },
          };
        },
        querySelector(sel) {
          const m = sel.match(/meta\[name="([^"]+)"\]/);
          return m ? metas.get(m[1]) || null : null;
        },
        getElementById: () => null,
        addEventListener() {},
      },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
      dispatchEvent(ev) { events.push(ev); },
      addEventListener() {},
      location: { pathname: '/' },
    };
    ctx.window = ctx;
    vm.runInNewContext(themeSrc, ctx);
    return { GNTheme: ctx.GNTheme, docEl, metas, events };
  }

  // First visit defaults to dark
  const first = bootTheme();
  assert.equal(first.GNTheme.get(), 'dark');
  assert.equal(first.docEl.dataset.theme, 'dark');

  // Toggle switches to light and remembers choice in localStorage
  assert.equal(first.GNTheme.toggle(), 'light');
  assert.equal(first.docEl.dataset.theme, 'light');
  assert.equal(store.get('gn_theme'), 'light');
  assert.equal(first.metas.get('theme-color')?.attrs.content, '#F7F2EB');

  // Reloading restores remembered light theme
  const reloaded = bootTheme();
  assert.equal(reloaded.GNTheme.get(), 'light');
  assert.equal(reloaded.docEl.dataset.theme, 'light');

  // Toggle back to dark persists dark
  assert.equal(reloaded.GNTheme.toggle(), 'dark');
  assert.equal(store.get('gn_theme'), 'dark');
  assert.equal(bootTheme().GNTheme.get(), 'dark');

  // CSS tokens & visibility checks
  const partyCss = fs.readFileSync(path.join(rootDir, 'public/party.css'), 'utf8');
  const hiddenRule = partyCss.match(/^[^{]*display:\s*none !important;/m)?.[0] || '';
  assert.ok(!hiddenRule.includes('#themeBtn'), '#themeBtn must not be hidden in party.css');
  const lightBlock = partyCss.match(/:root\[data-theme="light"\]\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.match(lightBlock, /#F7F2EB/i);
  assert.match(lightBlock, /#FFFCF7/i);
  assert.match(lightBlock, /#6B1829/i);
  assert.match(lightBlock, /#261016/i);

  // Every lobby, room, and standalone game page loads /js/theme.js
  for (const file of ['index.html', 'game.html', ...[...LAUNCHED_GAMES].map(id => id === 'partyludo' ? 'party-ludo.html' : id + '.html')]) {
    const html = fs.readFileSync(path.join(rootDir, 'public', file), 'utf8');
    assert.ok(html.includes('/js/theme.js'), `${file} must load /js/theme.js`);
  }
});

test('4a. adventure level 2 never draws level 1 cards (and level 3 draws only level 3)', () => {
  const consent = { adult: true, willing: true, canSkip: true };
  for (const mode of ['couple', 'swap']) {
    for (const targetLevel of [1, 2, 3]) {
      for (const [die, expectedType] of [[2, '真心'], [4, '事件'], [5, '挑战']]) {
        for (let pickIdx = 0; pickIdx < 16; pickIdx++) {
          const state = Adventure.createState();
          Adventure.initGame(state, 2, mode);
          assert.equal(Adventure.handleMove({ revision: state.revision, action: 'level', level: targetLevel }, state, 0), null);
          assert.equal(Adventure.handleMove({ revision: state.revision, action: 'agree', ...consent }, state, 0), null);
          assert.equal(Adventure.handleMove({ revision: state.revision, action: 'agree', ...consent }, state, 1), null);
          const err = Adventure.handleMove(
            { revision: state.revision, action: 'roll' },
            state,
            0,
            n => n === 6 ? die - 1 : pickIdx % n
          );
          assert.equal(err, null);
          if (state.step === 'choice') {
            assert.equal(Adventure.handleMove({ revision: state.revision, action: 'choose', option: 'outer' }, state, 0, n => pickIdx % n), null);
          }
          assert.equal(state.card.type, expectedType);
          assert.equal(state.card.level, targetLevel, `mode=${mode} L${targetLevel} drew L${state.card.level} ${expectedType}`);
        }
      }
    }
  }
  const advRenderer = fs.readFileSync(path.join(rootDir, 'public/js/renderers/adventure.js'), 'utf8');
  assert.doesNotMatch(advRenderer, /及以下/);
});

test('4b. ghostcard provides live scoreboard, draw/task feedback and round settlement feedback', () => {
  const state = {};
  OldMaid.initGame(state, 2, 'light', 'couple');
  assert.doesNotMatch(JSON.stringify(state), /"kind"|"hands"|"mine"/);

  let sawDrawOrPairFeedback = false;
  let sawTaskFeedback = false;
  while (state.winner === null) {
    if (state.phase === 'draw') {
      assert.equal(OldMaid.handleMove({ action: 'draw', source: state.source, index: 0, revision: state.revision }, state, state.currentPlayer), undefined);
      if (state.feedback && ['draw', 'pair', 'over'].includes(state.feedback.event)) sawDrawOrPairFeedback = true;
    } else if (state.task) {
      assert.equal(OldMaid.handleMove({ action: 'complete', revision: state.revision }, state, state.currentPlayer), undefined);
      if (state.feedback && ['complete', 'over'].includes(state.feedback.event)) sawTaskFeedback = true;
    }
    assert.doesNotMatch(JSON.stringify(state), /"kind"|"hands"|"mine"/);
  }
  assert.ok(sawDrawOrPairFeedback);
  assert.ok(sawTaskFeedback);
  assert.equal(state.feedback.event, 'over');
  assert.equal(state.feedback.winner, state.winner);
  assert.equal(state.feedback.delta, 1);

  const view = OldMaid.playerView(state, 0);
  const root = { innerHTML: '', querySelectorAll: () => [] };
  const ctx = {
    PartyUI: { avatarLabel: (_s, _n, l) => l },
    window: { addEventListener() {}, roomCommon: { seats: [{ index: 0, nickname: '小月' }, { index: 1, nickname: '小星' }] } },
    document: { getElementById: () => null, addEventListener() {} },
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/ghostcard.js'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'public/js/renderers/ghostcard.js'), 'utf8'), ctx);
  ctx.window.gameRenderers.get('ghostcard').render(view, root, 0);
  assert.match(root.innerHTML, /当前比分/);
  assert.match(root.innerHTML, /比分反馈/);
  assert.match(root.innerHTML, /\+1 分/);
});

test('4c. peachslots scoring engine and UI stay consistent across normal, double, skip and swap', () => {
  assert.equal(PeachSlots.WIN_SCORE, 100);
  assert.equal(PeachSlots.pointsFor({ special: null }), 10);
  assert.equal(PeachSlots.pointsFor({ special: 'wild' }), 10);
  assert.equal(PeachSlots.pointsFor({ special: 'swap' }), 10);
  assert.equal(PeachSlots.pointsFor({ special: 'double' }), 20);

  // Normal spin -> complete -> +10 & lastScore feedback
  const s1 = PeachSlots.createState();
  PeachSlots.initGame(s1, 2);
  assert.equal(PeachSlots.handleMove({ action: 'spin', revision: 0 }, s1, 0, peachDeck, 'light', () => 0.9), null);
  assert.equal(PeachSlots.handleMove({ action: 'complete', revision: s1.revision }, s1, 0, peachDeck, 'light'), null);
  assert.equal(s1.scores[0], 10);
  assert.deepEqual(s1.lastScore, { seat: 0, action: 'complete', delta: 10, planned: 10, total: 10, double: false });

  // Skip -> +0 & lastScore feedback
  assert.equal(PeachSlots.handleMove({ action: 'spin', revision: s1.revision }, s1, 1, peachDeck, 'light', () => 0.9), null);
  assert.equal(PeachSlots.handleMove({ action: 'skip', revision: s1.revision }, s1, 1, peachDeck, 'light'), null);
  assert.equal(s1.scores[1], 0);
  assert.equal(s1.lastScore.action, 'skip');
  assert.equal(s1.lastScore.delta, 0);

  // Double at 90 -> capped at 100 with delta 10, winner = 0
  s1.scores[0] = 90;
  const draws = [0.99, 0, 0, 0, 0, Object.keys(PeachSlots.specials).indexOf('double') / 4];
  assert.equal(PeachSlots.handleMove({ action: 'spin', revision: s1.revision }, s1, 0, peachDeck, 'light', () => draws.shift()), null);
  assert.equal(s1.task.special, 'double');
  assert.equal(PeachSlots.handleMove({ action: 'complete', revision: s1.revision }, s1, 0, peachDeck, 'light'), null);
  assert.equal(s1.scores[0], 100);
  assert.equal(s1.winner, 0);
  assert.equal(s1.lastScore.delta, 10);
  assert.equal(s1.lastScore.planned, 20);
  assert.equal(s1.lastScore.double, true);

  // Renderer UI shows consistent +10/+20, / 100, and score feedback
  const psRenderer = fs.readFileSync(path.join(rootDir, 'public/js/renderers/peachslots.js'), 'utf8');
  assert.match(psRenderer, /rules\.pointsFor\(task\)/);
  assert.match(psRenderer, /双倍加 \$\{rules\.DOUBLE_POINTS\}/);
  assert.match(psRenderer, /ps-feedback/);
});

test('5. ledgeraffair scoring explanation clearly distinguishes 明账/暗账, 认账/对冲/揭账, 总分 and 余额', () => {
  for (const mode of ['couple', 'swap']) {
    const state = ledgerGame.createState();
    state._mode = mode;
    state._options = { shared: true, level: 1, mode };
    ledgerGame.initGame(state, 2);

    const elements = { board: {}, status: {}, freeze: {}, leave: {} };
    const socket = { readyState: 1, send() {} };
    const src = fs.readFileSync(path.join(rootDir, 'public/js/renderers/ledgeraffair.js'), 'utf8');
    vm.runInNewContext(src, {
      PartyMode: { readMode: () => mode, isValid: () => true, syncUrl() {}, withMode: u => u },
      PartyUI: { begin: () => true, end() {}, seatLabel: i => (i + 1) + ' 号' },
      document: { getElementById: id => elements[id], addEventListener() {} },
      window: { addEventListener() {} },
      location: { search: '?room=123456&mode=' + mode },
      sessionStorage: { getItem: () => 'token' },
      WebSocket: class { static OPEN = 1; constructor() { return socket; } },
      URLSearchParams,
    });

    const push = () => socket.onmessage({
      data: JSON.stringify({
        type: 'game_state',
        playerIndex: 0,
        players: [{ index: 0, isHost: true }],
        state: ledgerGame.playerView(state, 0),
      }),
    });
    socket.onmessage({
      data: JSON.stringify({
        type: 'room_joined',
        mode,
        playerIndex: 0,
        players: [{ index: 0, isHost: true }],
        state: ledgerGame.playerView(state, 0),
      }),
    });

    const guide = elements.board.innerHTML;
    assert.match(guide, /玩法与得分说明/);
    assert.match(guide, /明账（公开坦白）/);
    assert.match(guide, /暗账（私下保留）/);
    assert.match(guide, /认账（稳拿）/);
    assert.match(guide, /对冲（猜同账）/);
    assert.match(guide, /揭账（猜独账）/);
    assert.match(guide, /终局只按总分排名/);
    assert.match(guide, /余额.*不影响名次/);

    // Advance to BLIND_CALL and REVEAL_SETTLE to verify inline prompts & settlement reasons
    for (const action of ['accept', 'agree', 'accept', 'agree', 'accept', 'open', 'accept', 'open', 'accept']) {
      assert.equal(ledgerGame.handleMove({ action, revision: state.revision }, state, 0), null);
      push();
    }
    assert.match(elements.board.innerHTML, /认账（稳拿 \+1 分）/);
    assert.match(elements.board.innerHTML, /对冲（猜有同伴同选 → \+2 分）/);
    assert.match(elements.board.innerHTML, /揭账（猜没人同选 → \+2 分）/);

    assert.equal(ledgerGame.handleMove({ action: 'hedge', revision: state.revision }, state, 0), null);
    assert.equal(ledgerGame.handleMove({ action: 'accept', revision: state.revision }, state, 0), null);
    assert.equal(ledgerGame.handleMove({ action: 'expose', revision: state.revision }, state, 0), null);
    push();
    assert.match(elements.board.innerHTML, /对冲（猜中） · 得分 \+2 · 余额 \+2/);
    assert.match(elements.board.innerHTML, /揭账（猜错） · 得分 \+0 · 余额 -1/);
  }
});
