const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { LAUNCHED_GAMES } = require('../games/lib/launch');
const PartyMode = require('../public/js/party-mode');
const PairQuiz = require('../public/js/pairquiz');
const pairQuizDeck = require('../public/pairquiz.json');
const permGame = require('../games/permission');
const CoupleQuiz = require('../public/js/couplequiz');
const CoupleBomb = require('../public/js/couplebomb');

const rootDir = path.resolve(__dirname, '..');

function makeNode(tag, attrs = {}) {
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      dataset[camel] = v;
    }
  }
  let innerHtml = '';
  const node = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    attrs: { ...attrs },
    dataset,
    value: attrs.value ?? '',
    placeholder: attrs.placeholder ?? '',
    disabled: Object.hasOwn(attrs, 'disabled'),
    isConnected: true,
    textContent: '',
    get innerHTML() { return innerHtml; },
    set innerHTML(val) {
      innerHtml = String(val);
      this.children = parseNodes(innerHtml);
    },
    style: {},
    children: [],
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    setPointerCapture() {},
    closest(sel) {
      if (sel === 'button[data-action]' && this.tagName === 'BUTTON' && this.dataset.action) return this;
      return null;
    },
    querySelector(sel) {
      return this.children.find(c => matchSel(c, sel)) || null;
    },
    querySelectorAll(sel) {
      return this.children.filter(c => matchSel(c, sel));
    },
  };
  return node;
}

function matchSel(node, sel) {
  for (const part of sel.split(',').map(s => s.trim())) {
    if (part.startsWith('#') && node.id === part.slice(1)) return true;
    if (part.startsWith('.') && node.classList.contains(part.slice(1))) return true;
    if (part === 'button' && node.tagName === 'BUTTON') return true;
    if (part === 'input' && node.tagName === 'INPUT') return true;
    const attrMatch = part.match(/^([a-z]+)?\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && node.tagName !== tag.toUpperCase()) continue;
      if (!Object.hasOwn(node.attrs, attr)) continue;
      if (val !== undefined && node.attrs[attr] !== val) continue;
      return true;
    }
  }
  return false;
}

function parseNodes(html) {
  const nodes = [];
  const re = /<(button|input|select|div|span|strong|p)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html))) {
    const [, tag, rawAttrs] = m;
    const attrs = {};
    const attrRe = /([a-z0-9-]+)(?:="([^"]*)")?/gi;
    let am;
    while ((am = attrRe.exec(rawAttrs))) {
      attrs[am[1]] = am[2] ?? '';
    }
    if (tag.toLowerCase() === 'select') {
      const rest = html.slice(m.index + m[0].length);
      const end = rest.indexOf('</select>');
      const body = end >= 0 ? rest.slice(0, end) : '';
      const opts = [...body.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gi)];
      const selected = opts.find(o => /\bselected\b/i.test(o[1])) || opts[0];
      if (selected) {
        const valMatch = selected[1].match(/\bvalue="([^"]*)"/i);
        attrs.value = valMatch ? valMatch[1] : selected[2].trim();
      }
    }
    nodes.push(makeNode(tag, attrs));
  }
  return nodes;
}

function flattenNodes(list) {
  const out = [];
  for (const n of list) {
    out.push(n);
    if (n.children?.length) out.push(...flattenNodes(n.children));
  }
  return out;
}

function makeInteractiveContainer() {
  let html = '';
  let nodes = [];
  return {
    get innerHTML() { return html; },
    set innerHTML(val) {
      html = String(val);
      nodes = parseNodes(html);
      // Attach nested spans inside .perm-hold-btn for progress updates
      const holdBtn = nodes.find(n => n.classList.contains('perm-hold-btn'));
      if (holdBtn) {
        holdBtn.children = nodes.filter(n => n.classList.contains('perm-hold-fill') || n.classList.contains('perm-hold-label'));
      }
    },
    replaceChildren() { this.innerHTML = ''; },
    querySelector(sel) { return flattenNodes(nodes).find(n => matchSel(n, sel)) || null; },
    querySelectorAll(sel) { return flattenNodes(nodes).filter(n => matchSel(n, sel)); },
  };
}

test('preserves 20 launched games, dual couple/swap modes, and pairquiz question counts', () => {
  assert.equal(LAUNCHED_GAMES.size, 20);
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.match(indexHtml, /data-mode="couple"/);
  assert.match(indexHtml, /data-mode="swap"/);
  assert.equal(pairQuizDeck.length, 48);
  const pqState = PairQuiz.createState();
  PairQuiz.initGame(pqState, 2, pairQuizDeck, 'swap');
  assert.equal(pqState.questions.length, 36);
  assert.equal(pqState.reserve.length, 12);
});

test('1. couplebomb local 2p uses same-screen range slider and two-finger confirmation with zero handoff masks', () => {
  const root = makeInteractiveContainer();
  const ctx = {
    PartyMode: {
      readMode: () => 'couple',
      withMode: u => u,
      isCouple: m => m === 'couple',
      coupleRoles: n => PartyMode.coupleRoles(n),
      filterList: list => list,
      filterTextPool: list => list,
    },
    PartyUI: { avatarLabel: (_s, _n, l) => l },
    document: { getElementById: id => id === 'coupleBombLocal' ? root : null, addEventListener() {} },
    window: { addEventListener() {} },
    location: { href: '/couplebomb.html?mode=couple' },
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/ghostcard'), 'utf8'), ctx);
  const bombLib = vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/couplebomb'), 'utf8') + '\nCoupleBomb', ctx);
  // Deterministic bomb at 75 by wrapping initGame's random arg
  const origInit = bombLib.initGame;
  bombLib.initGame = (state, count, cap, _rand, mode) => origInit(state, count, cap, () => 74, mode);
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/couplebomb'), 'utf8'), ctx);

  // Start a 2-player local game
  root.querySelector('#cbCount').value = '2';
  root.querySelector('#cbCount').onchange();
  root.querySelector('#cbCap').value = 'light';
  root.querySelector('button').onclick();

  // Immediately shows the game board with NO handoff mask ("请把设备交给")
  assert.doesNotMatch(root.innerHTML, /请把设备交给/);
  assert.match(root.innerHTML, /1–100/);
  const slider = root.querySelector('#cbSlider');
  assert.ok(slider, 'must render range slider');
  assert.equal(slider.attrs.type, 'range');
  assert.equal(slider.attrs.min, '1');
  assert.equal(slider.attrs.max, '100');
  assert.equal(slider.value, '50');

  // Adjust slider via +1 and direct drag
  root.querySelector('button[data-step="1"]').onclick();
  assert.equal(root.querySelector('#cbPicked').textContent, '51');
  slider.value = '60';
  slider.oninput();
  assert.equal(root.querySelector('#cbPicked').textContent, '60');

  // Single-finger touch on left pad alone must NOT submit
  const leftPad = root.querySelector('button[data-pad="left"]');
  const rightPad = root.querySelector('button[data-pad="right"]');
  leftPad.onpointerdown({ pointerType: 'touch', pointerId: 1, preventDefault() {} });
  assert.equal(leftPad.classList.contains('is-held'), true);
  assert.match(root.innerHTML, /1–100/);
  leftPad.onpointerup({ pointerType: 'touch', pointerId: 1 });
  assert.equal(leftPad.classList.contains('is-held'), false);

  // Two-finger simultaneous touch (left + right) submits 60 -> range narrows to 61–100, still zero handoff mask
  leftPad.onpointerdown({ pointerType: 'touch', pointerId: 11, preventDefault() {} });
  rightPad.onpointerdown({ pointerType: 'touch', pointerId: 12, preventDefault() {} });
  assert.doesNotMatch(root.innerHTML, /请把设备交给/);
  assert.match(root.innerHTML, /61–100/);
  const nextSlider = root.querySelector('#cbSlider');
  assert.equal(nextSlider.attrs.min, '61');
  assert.equal(nextSlider.attrs.max, '100');

  // Single-pointer mouse fallback: pressing same pad twice does NOT submit; left then right submits 75 -> bomb hit
  nextSlider.value = '75';
  nextSlider.oninput();
  const l2 = root.querySelector('button[data-pad="left"]');
  const r2 = root.querySelector('button[data-pad="right"]');
  l2.onpointerdown({ pointerType: 'mouse', pointerId: 1, preventDefault() {} });
  l2.onpointerup({ pointerType: 'mouse', pointerId: 1 });
  l2.onpointerdown({ pointerType: 'mouse', pointerId: 1, preventDefault() {} });
  l2.onpointerup({ pointerType: 'mouse', pointerId: 1 });
  assert.match(root.innerHTML, /61–100/, 'clicking same pad twice must not confirm');
  r2.onpointerdown({ pointerType: 'mouse', pointerId: 1, preventDefault() {} });
  assert.match(root.innerHTML, /引爆数字 75/);
});

test('2. permission shared mode removes handoffs: oral read + 800ms long-press authorization', async () => {
  const board = makeInteractiveContainer();
  const status = { textContent: '' };
  const freeze = { hidden: true, disabled: false };
  const leave = { hidden: false };
  const sent = [];
  const socket = { readyState: 1, close() {}, send: raw => sent.push(JSON.parse(raw)) };
  const timers = [];
  let now = 1000;

  const renderer = fs.readFileSync(require.resolve('../public/js/renderers/permission'), 'utf8');
  vm.runInNewContext(renderer, {
    PartyMode: { readMode: () => 'couple', isValid: () => true, syncUrl() {}, withMode: u => u },
    PartyUI: { begin: () => true, end() {}, notice() {}, seatLabel: i => (i + 1) + ' 号', range: () => '2–4 人', countOptions: () => [[2, 2]] },
    document: { getElementById: id => ({ board, status, freeze, leave })[id] || null, addEventListener() {}, hidden: false },
    window: { addEventListener() {}, partyLimits: { permission: { minPlayers: 2, maxPlayers: 4 } } },
    location: { search: '?room=123456', replace() {} },
    sessionStorage: { getItem: () => 'token', removeItem() {} },
    WebSocket: class { static OPEN = 1; constructor() { return socket; } },
    URLSearchParams,
    performance,
    Date: { now: () => now },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout(fn, ms) {
      const entry = { fn, ms, cleared: false };
      timers.push(entry);
      return entry;
    },
    clearTimeout(entry) {
      if (entry) entry.cleared = true;
    },
  });

  const state = permGame.createState();
  state._mode = 'couple';
  state._options = { shared: true, level: 1, mode: 'couple' };
  permGame.initGame(state, 2);
  assert.equal(state.handoff, false);
  assert.ok(permGame.playerView(state, 0).card, 'shared screen sees drawn card immediately for oral reading');

  const pushState = (type = 'game_state') => socket.onmessage({
    data: JSON.stringify({
      type,
      mode: 'couple',
      playerIndex: 0,
      players: [{ index: 0, isHost: true }],
      options: { shared: true, count: 2, level: 1 },
      state: permGame.playerView(state, 0),
    }),
  });

  // Join and receive active apply state (not concealed when game_started)
  socket.onmessage({
    data: JSON.stringify({
      type: 'room_joined',
      mode: 'couple',
      playerIndex: 0,
      players: [{ index: 0, isHost: true }],
      options: { shared: true, count: 2, level: 1 },
    }),
  });
  pushState('game_started');
  assert.match(board.innerHTML, /一人抽卡 · 口头宣读/);
  assert.match(board.innerHTML, /已口头宣读，请对方许可/);
  assert.doesNotMatch(board.innerHTML, /请交给/);

  // Advance to authorize phase -> NO handoff mask, card stays visible, long-press button rendered
  assert.equal(permGame.handleMove({ action: 'apply', revision: state.revision }, state, 0), null);
  assert.equal(state.handoff, false);
  pushState();
  assert.match(board.innerHTML, /对方长按许可/);
  assert.match(board.innerHTML, new RegExp(state.card.text.slice(0, 6)));
  const holdBtn = board.querySelector('.perm-hold-btn');
  assert.ok(holdBtn, 'authorize phase must render long-press grant button');

  // Short click or premature release must NOT send grant
  holdBtn.onclick({ preventDefault() {} });
  assert.equal(sent.filter(m => m.type === 'game_move').length, 0);
  holdBtn.onpointerdown({ pointerId: 1, preventDefault() {} });
  assert.equal(holdBtn.classList.contains('is-holding'), true);
  holdBtn.onpointerup({ pointerId: 1 });
  assert.equal(holdBtn.classList.contains('is-holding'), false);
  assert.match(board.querySelector('#permHoldHint').textContent, /松手过早/);
  // Firing the cleared timer does nothing
  for (const t of timers) if (!t.cleared) t.fn();
  assert.equal(sent.filter(m => m.type === 'game_move').length, 0);

  // Full 800ms hold fires exactly one grant move
  timers.length = 0;
  holdBtn.onpointerdown({ pointerId: 2, preventDefault() {} });
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 800);
  now += 800;
  timers[0].fn();
  const moves = sent.filter(m => m.type === 'game_move');
  assert.equal(moves.length, 1);
  assert.deepEqual(moves[0].data, { action: 'grant', revision: state.revision });

  // Freezing mid-hold cancels timer so stale grant never sends
  assert.equal(permGame.handleMove({ action: 'grant', revision: state.revision }, state, 0), null);
  assert.equal(permGame.handleMove({ action: 'execute', revision: state.revision }, state, 0), null);
  assert.equal(permGame.handleMove({ action: 'report', revision: state.revision }, state, 0), null);
  assert.equal(permGame.handleMove({ action: 'apply', revision: state.revision }, state, 0), null);
  pushState();
  timers.length = 0;
  board.querySelector('.perm-hold-btn').onpointerdown({ pointerId: 3, preventDefault() {} });
  freeze.onclick();
  assert.equal(timers[0].cleared, true, 'freeze must cancel in-flight long-press timer');
});

test('3. couplequiz local 2p pre-fills 5 questions per player with 1 handoff and batch reveals all 5 together', () => {
  const root = makeInteractiveContainer();
  const ctx = {
    PartyMode: {
      readMode: () => 'couple',
      withMode: u => u,
      isCouple: m => m === 'couple',
      coupleRoles: n => PartyMode.coupleRoles(n),
      filterList: (list, mode, ext) => PartyMode.filterList(list, mode, ext),
    },
    PartyUI: { avatarLabel: (_s, _n, l) => l },
    document: { getElementById: id => id === 'coupleQuizLocal' ? root : null, addEventListener() {} },
    window: { addEventListener() {} },
    location: { href: '/couplequiz.html?mode=couple' },
    crypto: require('node:crypto').webcrypto,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/ghostcard'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/couplequiz-deck'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/couplequiz'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/couplequiz'), 'utf8'), ctx);

  // Start a 5-question 2-player game (1 batch of 5)
  root.querySelector('#cqCount').value = '2';
  root.querySelector('#cqCount').onchange();
  root.querySelector('#cqTotal').value = '5';
  root.querySelector('#cqCap').value = 'light';
  root.querySelector('button').onclick();

  // Seat 0 starts immediately with NO handoff mask and sees 5 step pills
  assert.doesNotMatch(root.innerHTML, /请把设备交给/);
  assert.equal(root.querySelectorAll('.cq-pill').length, 5);
  assert.equal(root.querySelector('button[data-action="batch"]'), null, 'cannot submit before all 5 are pre-filled');

  // Seat 0 pre-fills 5 questions in a row without any handoff
  for (let i = 0; i < 5; i++) {
    root.querySelector('button[data-draft-choice="0"]').onclick();
    assert.doesNotMatch(root.innerHTML, /请把设备交给/);
  }
  const submit0 = root.querySelector('button[data-action="batch"]');
  assert.ok(submit0, 'submit button appears once all 5 are pre-filled');
  assert.match(root.innerHTML, /锁定这 5 题，交给下一位/);
  submit0.onclick();

  // Exactly ONE handoff mask between Seat 0 and Seat 1 for the whole 5-question batch
  assert.match(root.innerHTML, /请把设备交给/);
  assert.match(root.innerHTML, /前一位已完成 5 题预填/);
  root.querySelector('button[data-ui="show"]').onclick();

  // Seat 1 pre-fills 4 matching + 1 skipped, then locks -> batch reveal of all 5 questions!
  for (let i = 0; i < 4; i++) {
    root.querySelector('button[data-draft-choice="0"]').onclick();
  }
  root.querySelector('button[data-draft-skip="1"]').onclick();
  const submit1 = root.querySelector('button[data-action="batch"]');
  assert.ok(submit1);
  assert.match(root.innerHTML, /锁定这 5 题，批量揭晓/);
  submit1.onclick();

  // Batch reveal displays all 5 questions + batch summary at once
  assert.match(root.innerHTML, /批量揭晓（共 5 题）/);
  assert.match(root.innerHTML, /本批同选 <strong>4\/5<\/strong> 题/);
  const reviewMatches = root.innerHTML.match(/class="cq-review"/g) || [];
  assert.equal(reviewMatches.length, 5, 'must reveal all 5 questions in one batch');
});

test('3b. couplequiz online renderer preserves player 0 draft while player 1 submits', () => {
  const root = makeInteractiveContainer();
  const sentMoves = [];
  const ctx = {
    PartyMode: { readMode: () => 'couple', withMode: u => u, isCouple: () => true },
    PartyUI: { avatarLabel: (_s, _n, l) => l },
    document: { getElementById: () => null, addEventListener() {} },
    window: {
      addEventListener() {},
      roomCommon: { mode: 'couple', host: true, seats: [{ index: 0, nickname: '小A' }, { index: 1, nickname: '小B' }] },
      makeGameMove: m => sentMoves.push(m),
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/couplequiz'), 'utf8'), ctx);
  const renderer = ctx.window.gameRenderers.get('couplequiz');

  const state = CoupleQuiz.initGame ? {} : null;
  CoupleQuiz.initGame(state, 2, 'light', 5, 'couple');
  renderer.render(CoupleQuiz.playerView(state, 0), root, 0);

  // Seat 0 pre-fills 2 questions
  root.querySelector('button[data-draft-choice="0"]').onclick();
  root.querySelector('button[data-draft-choice="1"]').onclick();

  // Seat 1 submits all 5 online -> server broadcasts updated submitted=[false, true]
  assert.equal(CoupleQuiz.handleMove({ action: 'batch', choices: [0, 1, 0, 1, 0], revision: state.revision }, state, 1, false), null);
  renderer.render(CoupleQuiz.playerView(state, 0), root, 0);

  // Seat 0's first 2 pre-filled choices must still be preserved (progress shows 2 / 5)
  assert.match(root.innerHTML, /已预填 2 \/ 5 题/);
  // Complete remaining 3 and submit
  root.querySelector('button[data-draft-choice="0"]').onclick();
  root.querySelector('button[data-draft-choice="1"]').onclick();
  root.querySelector('button[data-draft-choice="0"]').onclick();
  root.querySelector('button[data-action="batch"]').onclick();
  assert.equal(sentMoves.length, 1);
  assert.deepEqual([...sentMoves[0].choices], [0, 1, 0, 1, 0]);
});
