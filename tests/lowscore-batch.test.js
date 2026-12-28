const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { LAUNCHED_GAMES } = require('../games/lib/launch');
const PairQuiz = require('../public/js/pairquiz');
const pairQuizDeck = require('../public/pairquiz.json');
const truthdare = require('../games/truthdare');
const PartyWheel = require('../public/js/partywheel');
const wheelDeck = require('../public/partywheel.json');
const PartyLudo = require('../public/js/party-ludo');
const ludoGame = require('../games/partyludo');
const ludoThemes = require('../public/party-ludo.json');
const greenhat = require('../games/greenhat');

const rootDir = path.resolve(__dirname, '..');

test('preserves 20 launched games, dual couple/swap modules, and pairquiz question counts', () => {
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

test('1. truthdare 2-choice card selection works in engine, online renderer, cap limit, and disconnect', () => {
  const state = truthdare.createState();
  state._options = { intensity: 'medium', mode: 'couple' };
  truthdare.initGame(state, 3);

  // Deal 2 distinct truth cards
  assert.equal(truthdare.handleMove({ action: 'deal', kind: 'truth', drawCount: 0 }, state, 0, '小林'), null);
  assert.equal(state.currentCard, null);
  assert.equal(state.pendingChoices.length, 2);
  assert.notEqual(state.pendingChoices[0].text, state.pendingChoices[1].text);
  assert.ok(state.pendingChoices.every(c => c.kind === 'truth' && c.player === 0 && c.playerName === '小林'));
  assert.equal(state.history.length, 0);

  // Double deal or wrong seat pick rejected
  assert.equal(truthdare.handleMove({ action: 'deal', kind: 'dare', drawCount: state.drawCount }, state, 0), 'td_finish_first');
  assert.equal(truthdare.handleMove({ action: 'pick', index: 0, drawCount: state.drawCount }, state, 1), 'g_not_your_turn');
  assert.equal(truthdare.handleMove({ action: 'pick', index: 2, drawCount: state.drawCount }, state, 0), 'g_invalid_action');

  // Pick second card -> becomes currentCard and recorded in history
  const chosenText = state.pendingChoices[1].text;
  assert.equal(truthdare.handleMove({ action: 'pick', index: 1, drawCount: state.drawCount }, state, 0), null);
  assert.equal(state.pendingChoices, null);
  assert.equal(state.currentCard.text, chosenText);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].text, chosenText);
  assert.equal(truthdare.handleMove({ action: 'complete', drawCount: state.drawCount }, state, 0), null);
  assert.equal(state.currentPlayer, 1);

  // Random deal returns 1 truth + 1 dare
  assert.equal(truthdare.handleMove({ action: 'deal', kind: 'random', drawCount: state.drawCount }, state, 1, '小叶'), null);
  assert.deepEqual(state.pendingChoices.map(c => c.kind).sort(), ['dare', 'truth']);
  // Skip during pendingChoices advances turn without recording history
  assert.equal(truthdare.handleMove({ action: 'skip', drawCount: state.drawCount }, state, 1), null);
  assert.equal(state.pendingChoices, null);
  assert.equal(state.currentPlayer, 2);
  assert.equal(state.history.length, 1);

  // Lowering cap clears out-of-cap pendingChoices; onPlayerLeft clears pendingChoices
  assert.equal(truthdare.handleMove({ action: 'deal', kind: 'dare', drawCount: state.drawCount }, state, 2), null);
  assert.equal(state.pendingChoices.length, 2);
  truthdare.limitDecks(state, 'light');
  assert.equal(state.pendingChoices, null);
  assert.equal(truthdare.handleMove({ action: 'deal', kind: 'truth', drawCount: state.drawCount }, state, 2), null);
  truthdare.onPlayerLeft(state, 2);
  assert.equal(state.pendingChoices, null);

  // Online renderer renders 2 choice cards and sends pick move
  const sent = [];
  const choiceButtons = [];
  const actionButtons = [];
  const makeBox = list => ({
    hidden: false,
    classList: { toggle() {} },
    replaceChildren() { list.length = 0; },
    appendChild(el) { list.push(el); },
  });
  const elements = {
    tdCard: {}, tdCardType: {}, tdCardText: {}, tdCardDeck: { insertAdjacentHTML() {} },
    tdChoices: makeBox(choiceButtons),
    tdTurn: {}, tdActions: makeBox(actionButtons), tdHint: {}, tdHistory: {},
  };
  const win = {
    gamePlayers: [{ index: 0, name: '小林' }, { index: 1, name: '小叶' }],
    makeGameMove: m => sent.push(m),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/truthdare'), 'utf8'), {
    window: win,
    document: { getElementById: id => elements[id], createElement: () => ({}) },
    _t: k => k,
    PartyUI: { avatar: () => '' },
    setTimeout() {},
  });
  const renderer = win.gameRenderers.get('truthdare');
  const onlineState = truthdare.createState();
  onlineState._options = { intensity: 'light' };
  truthdare.initGame(onlineState, 2);
  renderer.render(onlineState, null, 0);
  actionButtons[0].onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0])), { action: 'deal', kind: 'truth', drawCount: 0 });

  truthdare.handleMove(sent[0], onlineState, 0, '小林');
  renderer.render(onlineState, null, 1);
  assert.equal(elements.tdChoices.hidden, false);
  assert.equal(choiceButtons.length, 2);
  assert.ok(choiceButtons.every(b => b.disabled));

  renderer.render(onlineState, null, 0);
  assert.ok(choiceButtons.every(b => !b.disabled));
  choiceButtons[1].onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent[1])), { action: 'pick', index: 1, drawCount: onlineState.drawCount });
});

test('2. partywheel betting mechanics support zone/special/exact wagers, side bets, comeback bonus, and UI controls', async () => {
  const total = wheelDeck.sectors.reduce((s, x) => s + x.weight, 0);
  const spinFor = (state, sectorId, bet) => {
    const idx = wheelDeck.sectors.findIndex(s => s.id === sectorId);
    const first = wheelDeck.sectors.slice(0, idx).reduce((s, x) => s + x.weight, 0);
    const vals = [(first + 0.5) / total, 0];
    return PartyWheel.handleMove(
      { action: 'spin', revision: state.revision, ...(bet ? { bet } : {}) },
      state, state.currentPlayer, wheelDeck, 'light', () => vals.shift()
    );
  };

  const state = PartyWheel.createState();
  PartyWheel.initGame(state, 3);
  assert.deepEqual(state.chips, [10, 10, 10]);

  // Invalid stakes / targets rejected
  assert.equal(PartyWheel.handleMove({ action: 'bet', revision: 0, target: 'bogus', stake: 1 }, state, 1, wheelDeck, 'light'), 'g_invalid_action');
  assert.equal(PartyWheel.handleMove({ action: 'bet', revision: 0, target: 'talk', stake: 6 }, state, 1, wheelDeck, 'light'), 'g_invalid_action');

  // Seat 1 places online side-bet on special (4x) without bumping revision
  assert.equal(PartyWheel.handleMove({ action: 'bet', revision: 0, target: 'special', stake: 2 }, state, 1, wheelDeck, 'light'), null);
  assert.equal(state.revision, 0);
  assert.equal(state.bets[1].target, 'special');

  // Seat 2 places exact-sector side-bet on chain (6x)
  assert.equal(PartyWheel.handleMove({ action: 'bet', revision: 0, target: 'sector:chain', stake: 1 }, state, 2, wheelDeck, 'light'), null);

  // Seat 0 spins with inline bet on 'talk' (2x), stake 3, lands on 'chain' (special)
  assert.equal(spinFor(state, 'chain', { target: 'talk', stake: 3 }), null);
  // Seat 0 lost 3 (10 -> 7), Seat 1 won 2*(4-1)=+6 (10 -> 16), Seat 2 won 1*(6-1)=+5 (10 -> 15)
  assert.deepEqual(state.chips, [7, 16, 15]);
  assert.equal(state.lastBetResults.length, 3);
  assert.equal(state.task.betMissed, true);

  // Completing task after missed bet awards +2 comeback chips (7 -> 9)
  assert.equal(PartyWheel.handleMove({ action: 'complete', revision: state.revision }, state, 0, wheelDeck, 'light'), null);
  assert.equal(state.chips[0], 9);
  assert.equal(state.canChain, true);

  // Bonus spin with winning bet on 'talk' (2x), stake 2 -> +2 (9 -> 11)
  assert.equal(spinFor(state, 'warm', { target: 'talk', stake: 2 }), null);
  assert.equal(state.chips[0], 11);
  // Skipping non-pass task deducts 1 chip from skipper (seat 1: 16 -> 15)
  assert.equal(PartyWheel.handleMove({ action: 'skip', revision: state.revision }, state, 1, wheelDeck, 'light'), null);
  assert.equal(state.chips[1], 15);

  // Renderer exposes betting panel and sends bet on spin
  const targetBtns = [];
  const stakeBtns = [];
  const actionBtns = [];
  let html = '';
  const root = {
    set innerHTML(val) {
      html = val;
      targetBtns.length = 0;
      stakeBtns.length = 0;
      actionBtns.length = 0;
      for (const [, target] of val.matchAll(/data-bet-target="([^"]+)"/g)) targetBtns.push({ dataset: { betTarget: target } });
      for (const [, stake] of val.matchAll(/data-bet-stake="(\d+)"/g)) stakeBtns.push({ dataset: { betStake: stake } });
      for (const [, action] of val.matchAll(/data-action="([^"]+)"/g)) actionBtns.push({ dataset: { action } });
    },
    get innerHTML() { return html; },
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel === '[data-bet-target]') return targetBtns;
      if (sel === '[data-bet-stake]') return stakeBtns;
      if (sel === '[data-action]') return actionBtns;
      return [];
    },
  };
  const sent = [];
  const win = {
    roomCommon: { frozen: false, seats: [{ index: 0, nickname: '甲', label: '丈夫' }, { index: 1, nickname: '乙', label: '妻子' }] },
    getPlayerName: i => ['甲', '乙'][i],
    makeGameMove: m => sent.push(m),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/partywheel'), 'utf8'), {
    window: win,
    PartyUI: { avatarLabel: (s, n, l) => l },
    PartyWheel,
    document: { getElementById: () => null },
    fetch: async () => ({ json: async () => wheelDeck }),
  });
  const renderer = win.gameRenderers.get('partywheel');
  const online = PartyWheel.createState();
  PartyWheel.initGame(online, 2);
  renderer.render(online, root, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(html, /下注博弈/);
  assert.match(html, /10 筹码/);
  targetBtns.find(b => b.dataset.betTarget === 'special').onclick();
  stakeBtns.find(b => b.dataset.betStake === '3').onclick();
  assert.match(html, /下注并转动转盘/);
  actionBtns.find(b => b.dataset.action === 'spin').onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0])), { action: 'spin', revision: 0, bet: { target: 'special', stake: 3 } });

  // Waiting player online sees side-bet button
  renderer.render(online, root, 1);
  assert.match(html, /观战下注/);
  targetBtns.find(b => b.dataset.betTarget === 'talk').onclick();
  actionBtns.find(b => b.dataset.action === 'bet').onclick();
  assert.equal(sent[1].action, 'bet');
  assert.equal(sent[1].target, 'talk');
});

test('3. partyludo prop selection supports boost, shield (pre-armed & task-modal), swap, and star refill', async () => {
  const cfg = { name: '小云', role: 'GENTLEMAN', mixed: false, ids: ['sweet'] };
  const state = ludoGame.createState();
  ludoGame.initGame(state, 2);
  PartyLudo.handleMove({ action: 'configure', config: cfg }, state, 0, ludoThemes, () => 0);
  PartyLudo.handleMove({ action: 'configure', config: { ...cfg, name: '小月', role: 'LADY' } }, state, 1, ludoThemes, () => 0);
  assert.deepEqual(state.players[0].items, { boost: 1, shield: 1, swap: 1 });
  assert.equal(state.currentPlayer, 0);

  // Boost adds +2 steps to roll (face 3 + bonus 2 = 5)
  assert.equal(PartyLudo.handleMove({ action: 'roll', item: 'boost' }, state, 0, ludoThemes, () => 2 / 6), null);
  assert.equal(state.players[0].step, 5);
  assert.equal(state.roll.face, 3);
  assert.equal(state.roll.bonus, 2);
  assert.equal(state.players[0].items.boost, 0);
  // Reject with task-modal shield keeps step at 5 instead of moving back to 3
  assert.equal(PartyLudo.handleMove({ action: 'reject', useShield: true }, state, 0, ludoThemes), null);
  assert.equal(state.players[0].step, 5);
  assert.equal(state.players[0].items.shield, 0);
  assert.equal(state.currentPlayer, 1);

  // Player 1 swaps with Player 0 (0 <-> 5); step 5 on seat 1's path is ring[16] (a star tile!) so swap refills to 1
  assert.equal(PartyLudo.handleMove({ action: 'use_item', item: 'swap', target: 1 }, state, 1, ludoThemes), 'g_invalid_action');
  assert.equal(PartyLudo.handleMove({ action: 'use_item', item: 'swap', target: 0 }, state, 1, ludoThemes, () => 0), null);
  assert.equal(state.players[1].step, 5);
  assert.equal(state.players[0].step, 0);
  assert.equal(state.card.lucky, true);
  assert.equal(state.card.rewardItem, 'swap');
  assert.equal(state.players[1].items.swap, 1);
  assert.ok(state.card && state.card.executor === 1);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 1, ludoThemes), null);

  // Star landing refills missing item (seat 0 has boost=0 -> refills boost to 1)
  state.players[0].step = 6;
  assert.equal(PartyLudo.handleMove({ action: 'roll' }, state, 0, ludoThemes, () => 0), null); // lands on step 7 (star!)
  assert.equal(state.card.lucky, true);
  assert.equal(state.card.rewardItem, 'boost');
  assert.equal(state.players[0].items.boost, 1);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 0, ludoThemes), null);

  // Non-star swap consumes swap without refilling (step 5 <-> step 2)
  state.players[0].step = 2;
  assert.equal(PartyLudo.handleMove({ action: 'use_item', item: 'swap', target: 0 }, state, 1, ludoThemes, () => 0), null);
  assert.equal(state.players[1].step, 2);
  assert.equal(state.players[0].step, 5);
  assert.equal(state.players[1].items.swap, 0);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 1, ludoThemes), null);
  assert.equal(PartyLudo.handleMove({ action: 'roll' }, state, 0, ludoThemes, () => 0), null);
  assert.equal(PartyLudo.handleMove({ action: 'accept' }, state, 0, ludoThemes), null);

  // Pre-armed shield protects against rejection penalty on own roll (non-star step 10 -> 12)
  state.players[1].step = 10;
  assert.equal(PartyLudo.handleMove({ action: 'roll', item: 'shield' }, state, 1, ludoThemes, () => 1 / 6), null);
  assert.equal(state.players[1].step, 12);
  assert.equal(state.card.shielded, true);
  assert.equal(state.players[1].items.shield, 0);
  assert.equal(PartyLudo.handleMove({ action: 'reject' }, state, 1, ludoThemes), null);
  assert.equal(state.players[1].step, 12); // no -2 penalty!

  // Renderer displays prop bar and sends armed item with roll
  const sent = [];
  let html = '';
  const itemBtns = [];
  let rollBtn;
  const win = {};
  const boardRoot = {
    classList: { add() {} },
    set innerHTML(v) {
      html = v;
      itemBtns.length = 0;
      for (const [, id] of v.matchAll(/data-item="([^"]+)"/g)) itemBtns.push({ dataset: { item: id } });
      rollBtn = { classList: { add() {}, remove() {} } };
    },
    get innerHTML() { return html; },
    querySelector: sel => sel === '#rollFlight' ? rollBtn : ({}),
    querySelectorAll: sel => sel === '[data-item]' ? itemBtns : [],
  };
  win.makeGameMove = m => sent.push(m);
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/renderers/partyludo'), 'utf8'), {
    PartyUI: { avatar: () => '' },
    PartyLudo,
    window: win,
    document: { getElementById: () => null },
    fetch: async () => ({ json: async () => structuredClone(ludoThemes) }),
    clearTimeout,
    setTimeout() {},
  });
  win.gameRenderers.get('partyludo').render(state, boardRoot, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(html, /疾风卡/);
  assert.match(html, /护盾卡/);
  assert.match(html, /换位卡/);
  itemBtns.find(b => b.dataset.item === 'boost').onclick();
  assert.match(html, /疾风掷骰/);
  rollBtn.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0])), { action: 'roll', item: 'boost' });
});

test('4. greenhat reduces confirmation steps in lobby, direct reply, 1-tap renderer choices, and shared settle', () => {
  // Verify state machine step reduction on shared screen
  const s = greenhat.createState(true, 'couple');
  const send = (action, extra = {}) => greenhat.handleMove(
    { session: s.session, revision: s.revision, action, ...extra }, s, 0, true, true
  );
  // Lobby: 2 actions total (host configure+consent -> player2 agree auto-starts), zero handoff masks
  assert.equal(send('configure', { level: 2, blocked: [], adult: true, voluntary: true }), null);
  assert.equal(s.handoff, false);
  assert.equal(send('agree', { level: 2, blocked: [], adult: true, voluntary: true }), null);
  assert.equal(s.phase, 'desire');
  assert.equal(s.round, 1);
  assert.equal(s.handoff, true); // privacy kept for desire

  // Round 1: desire (handoff kept) -> reply directly (no scene/read, no handoff) -> reaction (no handoff) -> 1-tap settle
  assert.equal(send('accept'), null);
  assert.equal(send('wish', { choice: '默许观察' }), null);
  assert.equal(s.handoff, true);
  assert.equal(send('accept'), null);
  assert.equal(send('wish', { choice: '暧昧拉扯' }), null);
  assert.equal(s.phase, 'reply');
  assert.equal(s.handoff, false);
  assert.ok(s.scene);
  assert.equal(send('reply', { choice: '暧昧拉扯' }), null);
  assert.equal(s.phase, 'reaction');
  assert.equal(s.handoff, false);
  assert.equal(send('react', { choice: '默许观察' }), null);
  assert.equal(s.phase, 'settle');
  assert.equal(s.handoff, false);
  assert.equal(send('done'), null);
  assert.equal(s.round, 2);

  // Verify renderer submits wish/reply/react directly without calling PartyUI.dialog
  const rendererSrc = fs.readFileSync(require.resolve('../public/js/renderers/greenhat'), 'utf8');
  assert.doesNotMatch(rendererSrc, /PartyUI\.dialog\(/);
  assert.doesNotMatch(rendererSrc, /已读，选择回复/);
  assert.match(rendererSrc, /id="consentBoth"/);
  assert.match(rendererSrc, /已完成 · 下一轮/);
});
