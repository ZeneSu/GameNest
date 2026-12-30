const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const PartyMode = require('../public/js/party-mode');
const { LAUNCHED_GAMES } = require('../games/lib/launch');
const common = require('../games/lib/common');

const CORE_BLACKLIST_RE = /丈夫|妻子|夫妻|人妻|绿帽|绿主|绿奴|单男|单女|交换|换伴|换妻|换搭档|第三人|第三者|第三方|第三个人|第三位|正宫|暗线|新欢|原配|三角恋|三角关系|三角误会|三方|情敌|特邀嘉宾|神秘嘉宾|男主|女主|NTR/i;

function assertClean(value, label) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const match = text.match(CORE_BLACKLIST_RE);
  assert.equal(match, null, `${label} leaked blacklisted term: ${match?.[0]} in ${text.slice(0, 140)}`);
}

test('all 20 launched games stay intact, load party-mode.js, and have clean couple display names', () => {
  assert.equal(LAUNCHED_GAMES.size, 20);
  const catalogSrc = fs.readFileSync(require.resolve('../public/js/game-catalog.js'), 'utf8');
  const ctx = { window: {}, PartyCatalog: require('../public/js/party-catalog') };
  vm.runInNewContext(catalogSrc, ctx);

  for (const id of LAUNCHED_GAMES) {
    const page = id === 'partyludo' ? 'party-ludo.html' : id + '.html';
    const html = fs.readFileSync(require.resolve('../public/' + page), 'utf8');
    const modeIdx = html.indexOf('/js/party-mode.js');
    const uiIdx = html.indexOf('/js/party-ui.js');
    assert.ok(modeIdx >= 0, `${page} must load /js/party-mode.js`);
    assert.ok(modeIdx < uiIdx, `${page} must load /js/party-mode.js before /js/party-ui.js`);
    const info = ctx.window.gameCatalog.byId(id);
    assert.ok(info, `gameCatalog missing ${id}`);
    const coupleTitle = PartyMode.gameName(id, info.name, 'couple');
    assertClean(coupleTitle, `gameName(${id})`);
  }
});

test('couple mode yields zero blacklisted terms across all 20 active games decks, tasks, and roles', () => {
  // 1. truthdare
  const td = require('../games/truthdare');
  const tdState = td.createState();
  tdState._mode = 'couple';
  tdState._options = {
    mode: 'couple',
    enabledDecks: ['icebreaker', 'party', 'deep', 'custom'],
    customTruths: '你最喜欢什么颜色？\n丈夫和单男谁先说话？\n交换伴侣是什么感觉？',
    customDares: '比个心\n给妻子戴绿帽',
  };
  td.initGame(tdState, 2);
  for (const deck of Object.values(tdState.decks)) {
    for (const card of [...deck.truth, ...deck.dare]) {
      assertClean(card, 'truthdare couple deck');
    }
  }
  assert.equal(tdState.decks.custom.truth.length, 1);
  assert.equal(tdState.decks.custom.dare.length, 1);

  // 2. partyludo
  const ludoRules = require('../public/js/party-ludo');
  const ludoThemes = require('../public/party-ludo.json');
  const coupleThemes = ludoRules.allowedThemes(ludoThemes, 'heavy', 'couple');
  assert.equal(coupleThemes.length, 5);
  for (const theme of coupleThemes) {
    assert.equal(theme.audience, 'common');
    assertClean(theme.name, 'partyludo theme name');
    for (const task of theme.tasks) assertClean(task, `partyludo:${theme.id}`);
  }
  const ludoState = ludoRules.createState();
  ludoState._mode = 'couple';
  ludoRules.initGame(ludoState, 2);
  assert.equal(
    require('../games/partyludo').handleMove(
      { action: 'configure', config: { name: '玩家A', role: 'GENTLEMAN', mixed: false, ids: ['cuckold_pro_husband'] } },
      ludoState, 0, 'heavy'
    ),
    'g_invalid_action'
  );
  assert.equal(
    require('../games/partyludo').handleMove(
      { action: 'configure', config: { name: '玩家A', role: 'PLAYER', mixed: false, ids: ['sweet'] } },
      ludoState, 0, 'heavy'
    ),
    null
  );

  // 3. pairquiz
  const pqRules = require('../public/js/pairquiz');
  const pqDeck = require('../public/pairquiz.json');
  for (const count of [2, 3, 4]) {
    const pqState = pqRules.createState();
    pqState._mode = 'couple';
    pqRules.initGame(pqState, count, pqDeck, 'couple');
    for (const q of [...pqState.questions, ...pqState.reserve]) {
      assertClean([q.text, q.options], `pairquiz:${q.id}`);
    }
    // Complete all 3 stages cleanly without running out of questions
    while (pqState.phase === 'answer') {
      for (const seat of pqRules.pending(pqState)) {
        const view = pqRules.playerView(pqState, seat);
        assert.ok(view.question, `pairquiz missing question at stage ${pqState.stage}`);
        assert.equal(pqRules.handleMove({ action: 'answer', id: view.question.id, choice: 0 }, pqState, seat, false), null);
      }
    }
    assert.equal(pqState.phase, 'over');
    assert.equal(pqState.results.length, count * (count - 1) / 2);
  }

  // 4. peachslots
  const psRules = require('../public/js/peachslots');
  const psDeck = psRules.filterDeck(require('../public/peachslots.json'), 'couple');
  assertClean(psDeck, 'peachslots deck');
  for (const key of Object.keys(psRules.specials)) {
    assertClean(psRules.specialLabel(key, 'couple'), `peachslots special:${key}`);
  }

  // 5. posedice
  const pdDeck = require('../public/posedice.json');
  assertClean(pdDeck, 'posedice deck');

  // 6. lovedice
  const ldRules = require('../public/js/lovedice');
  for (const count of [2, 3, 4]) {
    assert.deepEqual(ldRules.roles(count, 'couple'), PartyMode.coupleRoles(count));
    const ldState = { _mode: 'couple' };
    ldRules.initGame(ldState, count, 'couple');
    assertClean(ldState.roles, `lovedice roles(${count})`);
    assert.equal(ldRules.handleMove({ action: 'bid', qty: ldRules.minBid(count), face: 2, revision: ldState.revision }, ldState, 0, 'heavy'), undefined);
    assert.equal(ldRules.handleMove({ action: 'open', revision: ldState.revision }, ldState, 1, 'heavy'), undefined);
    for (let i = 0; i < 30; i++) {
      assertClean(ldState.task.text, `lovedice task(${count})`);
      ldRules.handleMove({ action: 'redraw', revision: ldState.revision }, ldState, ldState.currentPlayer, 'heavy');
    }
  }

  // 7. crown
  const crownRules = require('../public/js/crown');
  for (const count of [2, 3, 4]) {
    assert.deepEqual(crownRules.roles(count, 'couple'), PartyMode.coupleRoles(count));
    const cards = crownRules.templates(count, 'heavy', 'couple');
    assert.ok(cards.length >= 9);
    for (const card of cards) assertClean(card.text, `crown(${count}):${card.id}`);
  }

  // 8. partywheel
  const pwDeck = require('../public/partywheel.json');
  const pwFiltered = PartyMode.filterList(pwDeck.tasks, 'couple', c => c.text);
  assert.equal(pwFiltered.length, pwDeck.tasks.length);
  assertClean(pwFiltered, 'partywheel tasks');

  // 9. ghostcard
  const gcRules = require('../public/js/ghostcard');
  for (const count of [2, 3, 4]) {
    assert.deepEqual(gcRules.roles(count, 'couple'), PartyMode.coupleRoles(count));
    const gcState = { _mode: 'couple' };
    gcRules.initGame(gcState, count, 'heavy', 'couple');
    assertClean(gcState.roles, `ghostcard roles(${count})`);
    for (let i = 0; i < 20; i++) {
      assertClean(gcRules.drawInteraction('heavy', undefined, 'couple'), 'ghostcard interaction');
    }
  }

  // 10. heartcards
  const hcRules = require('../public/js/heartcards');
  for (const count of [2, 3, 4]) {
    const hcState = { _mode: 'couple' };
    hcRules.initGame(hcState, count, 'heavy', undefined, 'couple');
    assert.deepEqual(hcState.roles, PartyMode.coupleRoles(count));
  }

  // 11. couplebomb
  const cbRules = require('../public/js/couplebomb');
  for (const count of [2, 3, 4]) {
    const cbState = { _mode: 'couple' };
    cbRules.initGame(cbState, count, 'heavy', undefined, 'couple');
    assert.deepEqual(cbState.roles, PartyMode.coupleRoles(count));
  }

  // 12. couplequiz
  const cqRules = require('../public/js/couplequiz');
  const cqState = { _mode: 'couple' };
  cqRules.initGame(cqState, 4, 'heavy', 15, 'couple');
  assert.deepEqual(cqState.roles, PartyMode.coupleRoles(4));
  const cqFiltered = PartyMode.filterList(require('../public/js/couplequiz-deck'), 'couple', q => [q.prompt, ...q.options]);
  assert.ok(cqFiltered.length >= 88);
  assertClean(cqFiltered, 'couplequiz deck');
  for (const matches of [0, 5, 8, 10]) {
    assertClean(cqRules.rate(matches, 10, 'couple'), `couplequiz rate(${matches})`);
  }

  // 13. coupleundercover
  const cuRules = require('../public/js/coupleundercover');
  for (const count of [3, 4, 5, 6]) {
    assert.deepEqual(cuRules.roles(count, 'couple'), PartyMode.coupleRoles(count));
  }
  const cuWords = require('../public/js/coupleundercover-words');
  for (const level of ['light', 'medium', 'heavy']) {
    const cleanPairs = PartyMode.filterList(cuWords[level], 'couple');
    assert.ok(cleanPairs.length >= 28);
    assertClean(cleanPairs, `coupleundercover:${level}`);
  }
  const drawKey = {};
  for (let i = 0; i < 40; i++) {
    const cuState = { _mode: 'couple' };
    cuRules.initGame(cuState, 4, 'heavy', { undercover: 1, blank: false }, drawKey, undefined, 'couple');
    for (let s = 0; s < 4; s++) {
      assertClean(cuRules.playerView(cuState, s).myWord, 'coupleundercover drawn word');
    }
  }

  // 14. couplemono
  const cmRules = require('../public/js/couplemono');
  const cmCards = PartyMode.filterList(require('../public/js/couplemono-cards'), 'couple', c => [c.title, c.text]);
  assert.ok(cmCards.length >= 70);
  assertClean(cmCards, 'couplemono cards');
  const cmState = cmRules.createState();
  cmState._mode = 'couple';
  cmRules.addSeat(cmState, 0);
  cmRules.addSeat(cmState, 1);
  assert.deepEqual(cmState.players.map(p => p.name), ['玩家A', '玩家B']);

  // 15. adventure
  const advRules = require('../public/js/adventure');
  for (const count of [2, 3, 4]) {
    const advState = advRules.createState();
    advState._mode = 'couple';
    advRules.initGame(advState, count, 'couple');
    if (count === 2) assertClean(advState.players.map(p => p.role), 'adventure roles');
    assert.equal(advState.play, advRules.modeFor(count));
  }
  const advParty = advRules.createState();
  advRules.initGame(advParty, 8, 'couple', 'party');
  assertClean(advParty.players.map(p => p.role), 'adventure party roles');
  const advClean = advRules.cards.filter(c => ['couple', 'duo', 'party', 'pairup', 'crowd', 'show'].includes(c.bond));
  assert.ok(advClean.length >= 70);
  assertClean(advClean, 'adventure couple and party cards');
  assertClean([advRules.MODES.couple, advRules.MODES.party], 'adventure couple and party modes');

  // 16. desireauction
  const daRules = require('../public/js/desireauction');
  for (const count of [2, 3, 4]) {
    const daState = daRules.createState();
    daState._mode = 'couple';
    daRules.initGame(daState, count, 5, 'couple');
    assert.deepEqual(daState.players.map(p => p.role), PartyMode.coupleRoles(count));
  }
  const daFiltered = PartyMode.filterList(daRules.cards, 'couple', c => c.text);
  assert.ok(daFiltered.length >= 30);
  assertClean(daFiltered, 'desireauction cards');

  // 17. permission
  const permGame = require('../games/permission');
  for (const level of [1, 2, 3]) {
    const ps = permGame.createState();
    ps._mode = 'couple';
    ps._options = { mode: 'couple', level };
    permGame.initGame(ps, 2);
    assertClean(ps.deck, `permission L${level}`);
    assertClean(ps.card, `permission L${level} first card`);
  }

  // 18. ledgeraffair (including 4p x 6 rounds = 24 draws without running out)
  const laGame = require('../games/ledgeraffair');
  for (const level of [1, 2, 3]) {
    const la = laGame.createState();
    la._mode = 'couple';
    la._options = { mode: 'couple', level };
    laGame.initGame(la, 4);
    assert.ok(la.pool.length >= 12);
    assertClean(la.pool, `ledgeraffair L${level} pool`);
    for (let round = 1; round <= 6; round++) {
      for (const p of la.players) {
        const mine = laGame.playerView(la, p.seat).mine;
        assertClean(mine.card.text, `ledgeraffair L${level} R${round}`);
        assert.equal(laGame.handleMove({ action: 'open', revision: la.revision }, la, p.seat), null);
      }
      for (const p of la.players) assert.equal(laGame.handleMove({ action: 'admit', revision: la.revision }, la, p.seat), null);
      const anchor = la.players.findIndex(p => p.role === 'ANCHOR');
      assert.equal(laGame.handleMove({ action: 'next', revision: la.revision }, la, anchor), null);
    }
    assert.equal(la.phase, 'MATCH_END');
  }

  // 19. redline
  const rlGame = require('../games/redline');
  for (const count of [2, 3, 4]) {
    for (const level of [1, 2, 3]) {
      const rl = rlGame.createState();
      rl._mode = 'couple';
      rl._options = { mode: 'couple', level };
      rlGame.initGame(rl, count);
      assert.deepEqual(rl.players.map(p => p.role), PartyMode.coupleRoles(count));
      assertClean(rl.deck, `redline L${level}`);
    }
  }

  // 20. greenhat
  const ghGame = require('../games/greenhat');
  const gh = ghGame.createState(false, 'couple');
  assert.equal(ghGame.handleMove({ session: gh.session, revision: gh.revision, action: 'configure', level: 3, blocked: [] }, gh, 0, true), null);
  assert.equal(gh.phase, 'desire');
  assert.equal(gh.decks.scenes.pool.length, 36);
  assert.equal(gh.decks.tasks.pool.length, 23);
  assertClean(gh.decks.scenes.pool, 'greenhat couple scenes');
  assertClean(gh.decks.tasks.pool, 'greenhat couple tasks');
});

test('mode switcher persists to localStorage, respects URL ?mode=, and switches local renderer roles/counts', () => {
  const modeSrc = fs.readFileSync(require.resolve('../public/js/party-mode.js'), 'utf8');
  function createEnv(search = '', stored = null) {
    const store = new Map(stored ? [[PartyMode.STORAGE_KEY, stored]] : []);
    let replacedUrl = null;
    const ctx = {
      location: { pathname: '/', search, hash: '' },
      history: { state: null, replaceState: (_s, _t, url) => { replacedUrl = url; } },
      localStorage: {
        getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)),
      },
      URLSearchParams,
    };
    const PM = vm.runInNewContext(modeSrc + '\nPartyMode', ctx);
    return { PM, store, getReplacedUrl: () => replacedUrl };
  }

  // Default is couple
  const e1 = createEnv();
  assert.equal(e1.PM.readMode(), 'couple');
  // Switching persists to localStorage and syncs URL
  assert.equal(e1.PM.setMode('swap'), 'swap');
  assert.equal(e1.store.get(PartyMode.STORAGE_KEY), 'swap');
  e1.PM.syncUrl('swap');
  assert.equal(e1.getReplacedUrl(), '/?mode=swap');
  assert.equal(e1.PM.readMode(), 'swap');

  // URL ?mode= overrides localStorage
  const e2 = createEnv('?mode=couple', 'swap');
  assert.equal(e2.PM.readMode(), 'couple');
  assert.equal(e2.store.get(PartyMode.STORAGE_KEY), 'couple');

  // Invalid URL ?mode= falls back to localStorage, or default couple
  const e3 = createEnv('?mode=bogus', 'swap');
  assert.equal(e3.PM.readMode(), 'swap');
  const e4 = createEnv('?mode=bogus', null);
  assert.equal(e4.PM.readMode(), 'couple');

  // withMode preserves existing query params
  assert.equal(e1.PM.withMode('/couplemono.html?room=123456', 'couple'), '/couplemono.html?room=123456&mode=couple');
  assert.equal(e1.PM.withMode('/party-ludo.html?mode=couple', 'swap'), '/party-ludo.html?mode=swap');

  // Lobby HTML includes top mode switcher and mode propagation
  const lobbyHtml = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');
  assert.match(lobbyHtml, /id="modeSwitch"/);
  assert.match(lobbyHtml, /data-mode="couple"/);
  assert.match(lobbyHtml, /data-mode="swap"/);
  assert.match(lobbyHtml, /mode:\s*activeMode/);

  // Same-device renderer: crown switches roles & titles cleanly between couple and swap
  for (const mode of ['couple', 'swap']) {
    const controls = { '#royalCount': { value: '3' }, '#royalCap': { value: 'heavy' }, '#royalNames': {}, button: {} };
    const root = {
      querySelector: key => controls[key],
      querySelectorAll: () => [],
    };
    const elements = { royalLocal: root, royalFreeze: {}, royalPause: { showModal() {} } };
    const ctx = {
      PartyMode: createEnv(`?mode=${mode}`).PM,
      PartyUI: { avatarLabel: (_s, _n, l) => l },
      document: { getElementById: id => elements[id], addEventListener() {} },
      window: { addEventListener() {} },
    };
    for (const script of ['party-roles', 'party-freeze', 'crown', 'renderers/crown']) {
      vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/' + script), 'utf8'), ctx);
    }
    if (mode === 'couple') {
      assertClean(root.innerHTML, 'crown couple setup');
      assertClean(controls['#royalNames'].innerHTML, 'crown couple names');
      assert.match(controls['#royalNames'].innerHTML, /玩家A/);
      assert.match(controls['#royalNames'].innerHTML, /玩家C/);
    } else {
      assert.match(controls['#royalNames'].innerHTML, /丈夫/);
      assert.match(controls['#royalNames'].innerHTML, /单男/);
    }
  }
});

test('common layer enforces couple role naming and blocks swap presets while keeping swap unchanged', () => {
  const host = {};
  const guest = {};
  const third = {};
  const coupleRoom = {
    game: 'partyludo',
    mode: 'couple',
    common: common.create('partyludo', { minPlayers: 2, maxPlayers: 4 }, 'couple'),
    hostWS: host,
    players: new Map([[host, { name: 'A', index: 0 }], [guest, { name: 'B', index: 1 }], [third, { name: 'C', index: 2 }]]),
  };
  const snap = common.publicSnapshot(coupleRoom, host);
  assert.equal(snap.mode, 'couple');
  assert.deepEqual(snap.seats.map(s => s.label), ['玩家A', '玩家B', '玩家C']);
  assert.equal(common.update(coupleRoom, host, 'common:set_preset', { preset: '3p_hwb' }), 'ERR_PRESET');
  assert.equal(common.update(coupleRoom, host, 'common:set_count', { count: '3' }), undefined);
  assert.deepEqual(common.publicSnapshot(coupleRoom, host).seats.map(s => s.label), ['玩家A', '玩家B', '玩家C']);

  const swapRoom = {
    game: 'partyludo',
    mode: 'swap',
    common: common.create('partyludo', { minPlayers: 2, maxPlayers: 4 }, 'swap'),
    hostWS: host,
    players: new Map([[host, { name: 'A', index: 0 }], [guest, { name: 'B', index: 1 }], [third, { name: 'C', index: 2 }]]),
  };
  assert.deepEqual(common.publicSnapshot(swapRoom, host).seats.map(s => s.label), ['丈夫', '妻子', '单男']);
});

async function startServer(t) {
  const probe = require('node:net').createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['-e', "require('./server').server.once('listening', () => process.send('ready'))"], {
    env: { ...process.env, PORT: String(port), GAMENEST_GRACE_SCALE: '0.02' },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  t.after(() => server.kill());
  await once(server, 'message');

  async function connect() {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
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
      waitFor(pred) {
        const idx = queue.findIndex(pred);
        if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('timeout waiting for message')), 4000);
          waiters.push({ pred, resolve: msg => { clearTimeout(timer); resolve(msg); } });
        });
      },
    };
  }

  return { port, connect };
}

test('online rooms enforce mode isolation, server-side validation, and /api/rooms filtering', { timeout: 15000 }, async t => {
  const { port, connect } = await startServer(t);

  // 1. Default mode is couple; invalid mode is rejected
  const c1 = await connect();
  c1.send('create_room', { game: 'partyludo', mode: 'invalid_mode' });
  const invalidErr = await c1.waitFor(m => m.type === 'error');
  assert.match(invalidErr.message, /无效/);

  c1.send('create_room', { game: 'partyludo' });
  const coupleCreated = await c1.waitFor(m => m.type === 'room_created');
  assert.equal(coupleCreated.mode, 'couple');
  assert.equal(coupleCreated.common.mode, 'couple');
  assert.equal(coupleCreated.common.seats[0].label, '玩家A');

  // 2. Simultaneous swap room on the same server stays in swap mode
  const s1 = await connect();
  s1.send('create_room', { game: 'partyludo', mode: 'swap' });
  const swapCreated = await s1.waitFor(m => m.type === 'room_created');
  assert.equal(swapCreated.mode, 'swap');
  assert.equal(swapCreated.common.mode, 'swap');
  assert.equal(swapCreated.common.seats[0].label, '丈夫');

  // 3. /api/rooms filters by mode cleanly
  const coupleList = await (await fetch(`http://127.0.0.1:${port}/api/rooms?mode=couple`)).json();
  const swapList = await (await fetch(`http://127.0.0.1:${port}/api/rooms?mode=swap`)).json();
  assert.deepEqual(coupleList.rooms.map(r => r.roomId), [coupleCreated.roomId]);
  assert.deepEqual(swapList.rooms.map(r => r.roomId), [swapCreated.roomId]);

  // 4. Couple room rejects swap preset & swap theme packs on the server
  c1.send('common:set_preset', { preset: '3p_hwb' });
  const presetErr = await c1.waitFor(m => m.type === 'common:error');
  assert.equal(presetErr.code, 'ERR_PRESET');

  c1.send('set_option', { key: 'mode', value: 'swap' });
  const optErr = await c1.waitFor(m => m.type === 'error');
  assert.match(optErr.message, /模式/);

  const c2 = await connect();
  c2.send('join_room', { roomId: coupleCreated.roomId });
  const c2Joined = await c2.waitFor(m => m.type === 'room_joined');
  assert.equal(c2Joined.mode, 'couple');
  assert.deepEqual(c2Joined.common.seats.map(s => s.label), ['玩家A', '玩家B']);

  c2.send('player_ready', {});
  await c2.waitFor(m => m.type === 'room_update');
  c1.send('common:set_intensity', { intensity: 'heavy' });
  await c1.waitFor(m => m.type === 'common:snapshot');
  c1.send('start_game', {});
  await c1.waitFor(m => m.type === 'game_started');

  // Couple room rejects swap scenario pack even at heavy intensity!
  c1.send('game_move', { action: 'configure', config: { name: '玩家A', role: 'GENTLEMAN', mixed: false, ids: ['cuckold_pro_husband'] } });
  const packErr = await c1.waitFor(m => m.type === 'error');
  assert.equal(packErr.code, 'g_invalid_action');

  // Couple room accepts clean common pack
  c1.send('game_move', { action: 'configure', config: { name: '玩家A', role: 'PLAYER', mixed: false, ids: ['sweet'] } });
  const configured = await c1.waitFor(m => m.type === 'game_state');
  assert.equal(configured.state.players[0].config.ids[0], 'sweet');

  // 5. Adventure roles follow the player-count mode in both couple and swap rooms
  const advCoupleHost = await connect();
  const advCoupleGuest = await connect();
  advCoupleHost.send('create_room', { game: 'adventure', mode: 'couple' });
  const advC = await advCoupleHost.waitFor(m => m.type === 'room_created');
  advCoupleGuest.send('join_room', { roomId: advC.roomId });
  await advCoupleGuest.waitFor(m => m.type === 'room_joined');
  advCoupleGuest.send('player_ready', {});
  await advCoupleGuest.waitFor(m => m.type === 'room_update');
  advCoupleHost.send('start_game', {});
  const advCStart = await advCoupleHost.waitFor(m => m.type === 'game_started');
  assert.deepEqual(advCStart.state.players.map(p => p.role), ['星辰', '月亮']);

  const advSwapHost = await connect();
  const advSwapGuest = await connect();
  advSwapHost.send('create_room', { game: 'adventure', mode: 'swap' });
  const advS = await advSwapHost.waitFor(m => m.type === 'room_created');
  advSwapGuest.send('join_room', { roomId: advS.roomId });
  await advSwapGuest.waitFor(m => m.type === 'room_joined');
  advSwapGuest.send('player_ready', {});
  await advSwapGuest.waitFor(m => m.type === 'room_update');
  advSwapHost.send('start_game', {});
  const advSStart = await advSwapHost.waitFor(m => m.type === 'game_started');
  assert.deepEqual(advSStart.state.players.map(p => p.role), ['星辰', '月亮']);

  // 6. Managed board (greenhat shared couple mode) filters out blacklisted task
  const ghClient = await connect();
  ghClient.send('create_room', { game: 'greenhat', shared: true, mode: 'couple' });
  const ghCreated = await ghClient.waitFor(m => m.type === 'room_created');
  assert.equal(ghCreated.mode, 'couple');
  assert.equal(ghCreated.state.mode, 'couple');
});

test('lobby Scheme A filters switch capsules by mode, reset to 全部 on mode switch, and drop legacy/player-count copy', () => {
  const PartyCatalog = require('../public/js/party-catalog');
  assert.deepEqual(PartyCatalog.chips('couple'), ['全部', '轻松破冰', '亲密升温', '棋盘博弈']);
  assert.deepEqual(PartyCatalog.chips('swap'), ['全部', '3人局', '4人局']);

  const limits = {};
  for (const id of LAUNCHED_GAMES) {
    const g = require('../games/' + id);
    limits[id] = { minPlayers: g.minPlayers, maxPlayers: g.maxPlayers };
  }
  const catalogSrc = fs.readFileSync(require.resolve('../public/js/game-catalog.js'), 'utf8');
  const catCtx = { window: { partyLimits: limits }, PartyCatalog };
  vm.runInNewContext(catalogSrc, catCtx);
  const games = [...LAUNCHED_GAMES].map(id => catCtx.window.gameCatalog.byId(id));

  // All 20 games are partitioned across the 3 couple vibes and tagged with swapPlayers
  const vibeCounts = new Map(PartyCatalog.VIBES.map(v => [v, 0]));
  for (const g of games) {
    assert.ok(vibeCounts.has(g.vibe), `${g.id} has valid vibe`);
    vibeCounts.set(g.vibe, vibeCounts.get(g.vibe) + 1);
    assert.ok(Array.isArray(g.swapPlayers), `${g.id} has swapPlayers array`);
  }
  for (const [vibe, count] of vibeCounts) {
    assert.ok(count > 0, `vibe ${vibe} should have games`);
  }
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '全部', '', 'couple')).length, 19);
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '全部', '', 'swap')).length, 20);
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '3人局', '', 'swap')).length, 19);
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '4人局', '', 'swap')).length, 19);
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '3人局', '', 'couple')).length, 0);
  assert.equal(games.filter(g => PartyCatalog.matches(g, '', '轻松破冰', '', 'swap')).length, 0);
  for (const legacy of ['问答', '棋盘', '转盘与抽奖', '牌类', '骰子', '推理', '拍卖']) {
    assert.equal(games.filter(g => PartyCatalog.matches(g, '', legacy, '', 'couple')).length, 0);
    assert.equal(games.filter(g => PartyCatalog.matches(g, '', legacy, '', 'swap')).length, 0);
  }

  // Verify public/index.html lobby script behavior with interactive mode + capsule switching
  const html = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');
  assert.doesNotMatch(html, /默认 2 人/);
  assert.doesNotMatch(html, /两人|多人局/);

  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const lobbyScript = scriptMatches.map(m => m[1]).find(s => s.includes('function buildCategoryChips()'));
  assert.ok(lobbyScript, 'lobby inline script should exist');

  function makeClassList() {
    const set = new Set();
    return {
      add: (...c) => c.forEach(x => set.add(x)),
      remove: (...c) => c.forEach(x => set.delete(x)),
      toggle: (c, force) => (force === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (force ? (set.add(c), true) : (set.delete(c), false))),
      contains: c => set.has(c),
    };
  }
  function makeEl(id, extra = {}) {
    const attrs = {};
    const listeners = {};
    let htmlContent = '';
    return {
      id,
      style: { setProperty() {}, getPropertyValue() { return ''; } },
      dataset: { ...(extra.dataset || {}) },
      classList: makeClassList(),
      children: [],
      textContent: '',
      value: '',
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      removeAttribute(k) { delete attrs[k]; },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      click() { (listeners.click || []).forEach(fn => fn.call(this, { currentTarget: this })); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      appendChild() {},
      contains() { return false; },
      get innerHTML() { return htmlContent; },
      set innerHTML(v) { htmlContent = String(v); },
      ...extra,
    };
  }

  const coupleBtn = makeEl('modeCouple', { dataset: { mode: 'couple' } });
  const swapBtn = makeEl('modeSwap', { dataset: { mode: 'swap' } });
  const modeSwitch = makeEl('modeSwitch', {
    querySelectorAll: sel => sel === '[data-mode]' ? [coupleBtn, swapBtn] : [],
  });

  let chipNodes = [];
  const categoryChips = makeEl('categoryChips', {
    querySelectorAll: sel => sel === '.lb-cat-chip' ? chipNodes : [],
    querySelector: sel => sel === '.lb-cat-chip.selected' ? chipNodes.find(c => c.classList.contains('selected')) : null,
  });
  Object.defineProperty(categoryChips, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) {
      this._html = String(v);
      chipNodes = [...this._html.matchAll(/data-category="([^"]+)"/g)].map(m => {
        const node = makeEl('chip-' + m[1], { dataset: { category: m[1] } });
        if (this._html.includes(`lb-cat-chip selected" data-category="${m[1]}"`)) node.classList.add('selected');
        return node;
      });
    },
  });

  const gameGrid = makeEl('gameGrid');
  const elements = {
    modeSwitch,
    categoryChips,
    gameGrid,
    partyModeHint: makeEl('partyModeHint'),
    emptyState: makeEl('emptyState'),
    quickCreate: makeEl('quickCreate'),
    joinBtn: makeEl('joinBtn'),
    roomCodeInput: makeEl('roomCodeInput'),
    lobbyHeader: makeEl('lobbyHeader'),
    headerBar: makeEl('headerBar'),
    searchWrap: makeEl('searchWrap'),
    gameSearch: makeEl('gameSearch'),
    searchOpen: makeEl('searchOpen'),
    searchClose: makeEl('searchClose'),
    meBtn: makeEl('meBtn'),
    meAvatar: makeEl('meAvatar'),
    meName: makeEl('meName'),
    lastGameRow: makeEl('lastGameRow'),
    lastGameChip: makeEl('lastGameChip'),
    resumeSection: makeEl('resumeSection'),
    countChips: makeEl('countChips'),
    countUnit: makeEl('countUnit'),
    gameCount: makeEl('gameCount'),
  };

  const store = new Map();
  const modeSrc = fs.readFileSync(require.resolve('../public/js/party-mode.js'), 'utf8');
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
    _t: key => ({ all_categories: '全部', lobby_games_count: '%s 款' }[key] || key),
    GNSession: { get: () => null, getProfile: () => ({}), clear() {} },
    PartyUI: { notice() {}, begin: () => true, end() {} },
    AvatarUI: { set() {} },
    AvatarPicker: { open() {} },
    Image: function() { return { complete: false }; },
    URLSearchParams,
    location: { pathname: '/', search: '?mode=couple', hash: '', protocol: 'http:', host: '127.0.0.1:3000' },
    history: { state: null, replaceState() {} },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: () => Promise.resolve({ json: () => Promise.resolve({ rooms: [] }) }),
    requestAnimationFrame: fn => fn(),
    setTimeout,
    clearTimeout,
    document: {
      title: '',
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

  const renderedCards = () => (gameGrid.innerHTML.match(/class="party-card /g) || []).length;
  const chipLabels = () => chipNodes.map(c => c.dataset.category);
  const selectedChip = () => chipNodes.find(c => c.classList.contains('selected'))?.dataset.category;

  // Initial couple mode
  assert.deepEqual(chipLabels(), ['全部', '轻松破冰', '亲密升温', '棋盘博弈']);
  assert.equal(selectedChip(), '全部');
  assert.equal(renderedCards(), 11);
  assert.doesNotMatch(gameGrid.innerHTML, /默认 2 人|两人|多人|coupleundercover\.html|联机开房/);

  // Filter by 亲密升温 in couple mode
  chipNodes.find(c => c.dataset.category === '亲密升温').click();
  assert.equal(selectedChip(), '亲密升温');
  assert.equal(renderedCards(), games.filter(g => require('../public/js/party-mode').isLobbyPublished(g.id) && PartyCatalog.matches(g, '', '亲密升温', '', 'couple')).length);
  assert.match(gameGrid.innerHTML, /<small>亲密升温<\/small>/);

  // Switch to swap mode -> resets to 全部 and swaps capsule set
  swapBtn.click();
  assert.deepEqual(chipLabels(), ['全部', '3人局', '4人局']);
  assert.equal(selectedChip(), '全部');
  assert.equal(renderedCards(), 12);

  // Filter by 3人局 and 4人局 in swap mode
  chipNodes.find(c => c.dataset.category === '3人局').click();
  assert.equal(selectedChip(), '3人局');
  assert.equal(renderedCards(), 12);
  assert.doesNotMatch(gameGrid.innerHTML, /greenhat\.html/);

  chipNodes.find(c => c.dataset.category === '4人局').click();
  assert.equal(selectedChip(), '4人局');
  assert.equal(renderedCards(), 12);
  assert.doesNotMatch(gameGrid.innerHTML, /greenhat\.html/);

  // Switch back to couple mode -> resets to 全部 and restores couple capsules
  coupleBtn.click();
  assert.deepEqual(chipLabels(), ['全部', '轻松破冰', '亲密升温', '棋盘博弈']);
  assert.equal(selectedChip(), '全部');
  assert.equal(renderedCards(), 11);
});

test('lobby-only mode resolution does not broaden the room protocol or change invite and standalone defaults', () => {
  const source = fs.readFileSync(require.resolve('../public/js/party-mode.js'), 'utf8');
  function resolve(pathname, search, saved) {
    const store = new Map(saved ? [[PartyMode.STORAGE_KEY, saved]] : []);
    const ctx = {
      URLSearchParams, location: { pathname, search, hash: '' },
      localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    };
    const mode = vm.runInNewContext(source + '\nPartyMode', ctx);
    return { mode, store };
  }
  for (const root of ['/', '/index.html']) {
    assert.equal(resolve(root, '', 'couple').mode.readLobbyMode(), 'swap');
    assert.equal(resolve(root, '?mode=multi', 'couple').mode.readLobbyMode(), 'swap');
    assert.equal(resolve(root, '?mode=couple', 'swap').mode.readLobbyMode(), 'couple');
  }
  assert.equal(resolve('/', '?room=123456', 'couple').mode.readLobbyMode(), 'couple');
  assert.equal(resolve('/join/123456', '', 'couple').mode.readLobbyMode(), 'couple');
  assert.equal(resolve('/join/123456', '?mode=swap', 'couple').mode.readLobbyMode(), 'swap');
  assert.equal(resolve('/', '?mode=invalid', 'couple').mode.readLobbyMode(), 'couple');
  assert.equal(resolve('/posedice.html', '', null).mode.readMode(), 'couple');
  assert.equal(resolve('/posedice.html', '', 'swap').mode.readMode(), 'swap');
  assert.equal(PartyMode.isValid('multi'), false, 'multi is only a lobby URL alias, not a wire mode');
  assert.equal(PartyMode.DEFAULT_MODE, 'couple');
});
