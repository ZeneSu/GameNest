const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { LAUNCHED_GAMES } = require('../games/lib/launch');
const catalog = require('../public/js/party-catalog');
const truth = require('../games/truthdare');
const crown = require('../games/crown');

test('standalone pages load PartyUI once before inline calls and game renderers', () => {
  const read = path => readFileSync(require.resolve('../public/' + path), 'utf8');
  const ui = runInNewContext(read('js/party-ui.js') + '\nPartyUI', {
    location: { pathname: '/greenhat.html', search: '' },
    URLSearchParams,
    document: { addEventListener() {} },
    window: { addEventListener() {} },
  });
  for (const id of LAUNCHED_GAMES) {
    const page = id === 'partyludo' ? 'party-ludo.html' : id + '.html';
    const renderer = id === 'truthdare' ? 'truthdare-local' : id;
    const html = read(page).replace(/<!--[\s\S]*?-->/g, '');
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    const imports = scripts.map(([, attrs]) => attrs.match(/\bsrc=["']([^"']+)["']/)?.[1]);
    const shared = imports.indexOf('/js/party-ui.js');
    assert.ok(shared >= 0, page + ' must load /js/party-ui.js');
    assert.equal(imports.lastIndexOf('/js/party-ui.js'), shared, page + ' loads PartyUI twice');
    assert.doesNotMatch(scripts[shared][1], /\b(async|defer|module)\b/i, page);
    const src = '/js/renderers/' + renderer + '.js';
    assert.ok(imports.indexOf(src) > shared, page + ' must load PartyUI before ' + src);
    const beforeUI = scripts.slice(0, shared).map(script => script[2]).join('\n');
    assert.doesNotMatch(beforeUI, /\bPartyUI\./, page + ' calls PartyUI too early');
    for (const [, method] of read(src.slice(1)).matchAll(/\bPartyUI\.(\w+)\s*\(/g)) {
      assert.equal(typeof ui[method], 'function', page + ' requires PartyUI.' + method);
    }
  }
});

test('every launched game uses its registered room limits, vibe, and swapPlayers', () => {
  const legacyCategories = new Set(['问答', '棋盘', '转盘与抽奖', '牌类', '骰子', '推理', '拍卖']);
  for (const id of LAUNCHED_GAMES) {
    const { minPlayers, maxPlayers } = require('../games/' + id);
    const entry = catalog.describe({ id }, { [id]: { minPlayers, maxPlayers } });
    assert.ok(catalog.VIBES.includes(entry.vibe), `${id} should have a Scheme A vibe`);
    assert.equal(entry.category, entry.vibe);
    assert.equal(legacyCategories.has(entry.category), false, `${id} should not use legacy category`);
    const expectedSwap = [3, 4].filter(n => minPlayers <= n && maxPlayers >= n);
    assert.deepEqual(entry.swapPlayers, expectedSwap, `${id} swapPlayers should match player limits`);
    assert.equal(entry.players, minPlayers === maxPlayers ? minPlayers + ' 人' : minPlayers + '–' + maxPlayers + ' 人');
  }
});

test('name, aliases and Scheme A filters combine without exposing unrelated games', () => {
  const game = catalog.describe({ id: 'lovedice', name: '吹牛骰' });
  assert.ok(catalog.matches(game, '吹牛', '棋盘博弈'));
  assert.ok(catalog.matches(game, '大 话 骰', '棋盘博弈'));
  assert.ok(catalog.matches(game, 'LoveDice', ''));
  assert.ok(!catalog.matches(game, '大话骰', '轻松破冰'));
  assert.ok(!catalog.matches(game, '大话骰', '骰子'));
  assert.ok(!catalog.matches(game, '大话骰', '棋盘'));
  assert.ok(!catalog.matches(game, '飞行棋', '亲密升温'));
  assert.ok(catalog.matches(catalog.describe({ id: 'permission' }), '授权指令', '亲密升温'));
  assert.ok(catalog.matches(catalog.describe({ id: 'ledgeraffair' }), '密室帐本', '棋盘博弈'));
  assert.ok(catalog.matches(catalog.describe({ id: 'redline' }), '找伪装者', '棋盘博弈'));
  assert.ok(catalog.matches(game, '吹牛', '3人局', '', 'swap'));
  assert.ok(catalog.matches(game, '吹牛', '4人局', '', 'swap'));
  assert.ok(!catalog.matches(catalog.describe({ id: 'greenhat', name: '心动试探' }), '', '3人局', '', 'swap'));
  assert.ok(!catalog.matches(catalog.describe({ id: 'greenhat', name: '心动试探' }), '', '4人局', '', 'swap'));
  assert.ok(catalog.matches(catalog.describe({ id: 'greenhat', name: '心动试探' }), '', '全部', '', 'swap'));
});

test('same-device truth uses the selected deck and advances once per card', () => {
  const state = truth.createState();
  state._options = { intensity: 'medium' };
  truth.initGame(state, 2);
  for (const kind of ['truth', 'dare']) {
    const seat = state.currentPlayer;
    assert.equal(truth.handleMove({ action: 'draw', kind }, state, seat), null);
    assert.equal(state.currentCard.deck, 'party');
    truth.advance(state);
    truth.advance(state);
    assert.equal(state.currentCard, null);
    assert.equal(state.currentPlayer, 1 - seat);
  }
});

test('skipping a crown order redeals once without disclosing private identities', () => {
  const state = crown.createState();
  crown.initGame(state, 3);
  const move = { action: 'skip', revision: state.revision };
  assert.equal(crown.handleMove(move, state, 1), null);
  assert.ok(crown.handleMove(move, state, 1));
  const view = crown.playerView(state, -1);
  assert.equal(view.phase, 'command');
  assert.equal(view.round, 2);
  assert.equal(view.mine, null);
  assert.deepEqual(view.skippedRounds, [1]);
});

test('ready sheet names and title have readable contrast in the global light theme', () => {
  const css = readFileSync(require.resolve('../public/style.css'), 'utf8');
  const [, background] = css.match(/html\[data-theme="light"\] #readySheet \.ui-sheet \{ background: (#[0-9a-f]{6});/);
  const [, ink] = css.match(/html\[data-theme="light"\] #readySheet :is\(\.ready-missing-names, \.ui-sheet-title\) \{ color: (#[0-9a-f]{6});/);
  function luminance(hex) {
    const channels = hex.slice(1).match(/../g).map(channel => {
      const srgb = parseInt(channel, 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  assert.ok((luminance(background) + 0.05) / (luminance(ink) + 0.05) >= 4.5);
});

test('host ready count, seat card badge, ready button, and waiting room info stay consistent globally', () => {
  const source = readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  // Waiting room safety panel deduplicates effectiveCap line and hides seat roster until started.
  const safetyBlock = source.slice(source.indexOf('function renderSafety(c)'), source.indexOf('function i18nStatic()'));
  assert.doesNotMatch(safetyBlock, /<p>生效上限/);
  assert.match(safetyBlock, /\$\{c\.started \? c\.seats\.map/);

  // Seat card badge and seatSummary both follow countsAsReady(player), matching syncReadyProgress.
  const waitingBlock = source.slice(source.indexOf('function updateWaitingRoom()'), source.indexOf('function setInlineHint('));
  assert.match(waitingBlock, /else if \(countsAsReady\(player\)\)\s*\{\s*tagsHtml \+= '<span class="waiting-slot-badge ready">✓ ' \+ _t\('ready_status'\)/);
  assert.match(waitingBlock, /const hideHostReady = isHost && game !== 'truthdare';\s*readyBtn\.style\.display = hideHostReady \? 'none' : '';/);
  assert.match(source, /meta\.push\(countsAsReady\(player\) \? _t\('ready_status'\) : _t\('not_ready'\)\)/);

  // Verify count / card / button consistency across both implicit-host-ready games and truthdare.
  const counts = source.slice(source.indexOf('function countsAsReady('), source.indexOf('function updateWaitingRoom('));
  for (const game of ['partyludo', 'crown', 'pairquiz', 'posedice', 'partywheel', 'peachslots', 'truthdare']) {
    const fn = runInNewContext(counts + 'countsAsReady', { game });
    const hostUnready = { isHost: true, ready: false };
    const hostReady = { isHost: true, ready: true };
    const guestUnready = { isHost: false, ready: false };
    const guestReady = { isHost: false, ready: true };
    const implicit = game !== 'truthdare';
    assert.equal(fn(hostUnready), implicit, game + ' unready host');
    assert.equal(fn(hostReady), true, game + ' ready host');
    assert.equal(fn(guestUnready), false, game + ' unready guest');
    assert.equal(fn(guestReady), true, game + ' ready guest');
  }
});

test('waiting room disables start until all ready, intensity has default selected state, pause button is subtle and stays below overlays', () => {
  const roomClient = readFileSync(require.resolve('../public/js/room-client'), 'utf8');
  const gameHtml = readFileSync(require.resolve('../public/game.html'), 'utf8');
  const ludoCss = readFileSync(require.resolve('../public/party-ludo.css'), 'utf8');

  // Waiting room start button disables whenever any seated player is not ready.
  assert.match(roomClient, /const canStart = enoughSeats && waiting\.length === 0;/);

  // Intensity select has explicit default selected option and boundary buttons show default selected state.
  assert.match(roomClient, /const selectedColor = c\.calibration \|\| 'green';/);
  assert.match(roomClient, /option value="\$\{key\}"\$\{key === c\.intensity \? ' selected' : ''\}/);
  assert.match(roomClient, /data-color="\$\{color\}" aria-pressed="\$\{selectedColor === color\}"/);

  // Pause button is unobtrusive (transparent/muted, not wine primary) and does not float above modal masks.
  assert.doesNotMatch(gameHtml, /#roomSafety button\[aria-pressed=true\],\s*#roomSafety \.freeze/);
  assert.match(gameHtml, /#roomSafety \.freeze\s*\{[^}]*background:\s*transparent;/);
  assert.doesNotMatch(gameHtml, /body\.gn-in-play:has\(\.pl-dialog\[open\]\) #roomSafety/);
  const safetyZ = Number(gameHtml.match(/#roomSafety\s*\{[^}]*z-index:\s*(\d+)/)?.[1]);
  const maskZ = Number(ludoCss.match(/\.pl-root:has\(\.pl-dialog\[open\]\)::before[^{]*\{[^}]*z-index:\s*(\d+)/)?.[1]);
  const localFreezeZ = Number(ludoCss.match(/#localFreeze\s*\{[^}]*z-index:\s*(\d+)/)?.[1]);
  assert.ok(safetyZ > 0 && safetyZ < maskZ, `roomSafety z-index (${safetyZ}) should stay below dialog mask (${maskZ})`);
  assert.ok(localFreezeZ > 0 && localFreezeZ < maskZ, `localFreeze z-index (${localFreezeZ}) should stay below dialog mask (${maskZ})`);
});
