const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { webcrypto } = require('node:crypto');
const PartyMode = require('../public/js/party-mode');
const PartyDeck = require('../public/js/party-deck');
const { build } = require('../games/lib/local-board-bundle');
const ids = ['mooncourt', 'permission', 'ledgeraffair', 'redline', 'greenhat'];

function harness() {
  const storage = new Map(), timers = new Map();
  let id = 0;
  const ctx = vm.createContext({
    PartyMode, PartyDeck, PartyUI: { consumeFreshLocal: () => false },
    crypto: webcrypto, queueMicrotask,
    setTimeout(fn) { timers.set(++id, fn); return id; },
    clearTimeout(i) { timers.delete(i); },
    sessionStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    WebSocket: class { constructor() { assert.fail('local boards must not construct WebSocket'); } }
  });
  vm.runInContext(build(), ctx);
  vm.runInContext(fs.readFileSync(require.resolve('../public/js/local-board'), 'utf8'), ctx);
  let latest;
  const open = (game, mode = 'couple', fresh = true) => {
    const board = vm.runInContext('GNLocalBoard', ctx).open(game, mode, v => latest = v, { fresh });
    board.start();
    return {
      board, get value() { return latest; },
      async send(type, data) { board.send(type, data); await new Promise(queueMicrotask); assert.equal(latest.error, null); return latest; },
      async move(action, extra = {}) {
        const { revision, session } = latest.state;
        return this.send('game_move', { action, revision, ...(session && { session }), ...extra });
      },
      advance() { const [key, cb] = timers.entries().next().value; timers.delete(key); cb(); }
    };
  };
  return { ctx, open, storage };
}

test('the browser bundle is built from only the five existing authoritative reducer modules', () => {
  const { ctx } = harness();
  assert.deepEqual([...Object.keys(ctx.GNBoardEngines)].sort(), ids.slice().sort());
  for (const game of ids) {
    const browser = ctx.GNBoardEngines[game];
    const server = require('../games/' + game);
    assert.equal(browser.name, server.name);
    assert.equal(browser.handleMove.toString(), server.handleMove.toString());
    assert.equal(browser.playerView.toString(), server.playerView.toString());
  }
  assert.doesNotMatch(build(), /require\(['"](?:fs|node:fs|http|express)['"]\)/);
});

test('all five direct boards initialize and play through their existing reducers without any socket', async () => {
  for (const game of ids) {
    const h = harness(), local = h.open(game);
    assert.equal(local.value.options.shared, true);
    assert.equal(local.value.options.count, 2);
    assert.equal(local.value.players[0].isHost, true);
    if (game === 'greenhat') {
      assert.equal(local.value.state.phase, 'lobby');
      await local.move('configure', { level: 1, blocked: [] });
      assert.equal(local.value.state.phase, 'desire');
      await local.move('accept');
      await local.move('wish', { choice: local.value.state.reactions[0] });
    } else {
      assert.equal(local.value.state, null);
      await local.send('start_game');
      if (game === 'mooncourt') {
        assert.equal(local.value.state.phase, 'setup');
        await local.move('setup', { profiles: [{ name: '甲', avatar: 0, sex: 'any' }, { name: '乙', avatar: 1, sex: 'any' }] });
        assert.equal(local.value.state.phase, 'waiting');
        await local.move('deal');
        assert.equal(local.value.state.phase, 'dealing');
        local.advance(); local.advance();
        assert.equal(local.value.state.phase, 'handoff');
        assert.equal(local.value.state.customModes, undefined);
        await local.move('accept');
        assert.equal(local.value.state.phase, 'pick');
        assert.ok(local.value.state.hand.length);
        assert.deepEqual([...local.value.state.customModes], ['roles', 'rest', 'all']);
      } else if (game === 'permission') {
        assert.equal(local.value.state.phase, 'apply');
        await local.move('apply');
        assert.equal(local.value.state.phase, 'authorize');
      } else if (game === 'ledgeraffair') {
        assert.equal(local.value.state.phase, 'LEDGER_DRAFT');
        await local.move('accept'); assert.ok(local.value.state.mine);
        await local.move('open'); assert.equal(local.value.state.mine, null);
      } else {
        assert.equal(local.value.state.phase, 'draft');
        await local.move('accept'); assert.ok(local.value.state.mine);
        await local.move('submit', { draft: '测试供词' }); assert.equal(local.value.state.mine, null);
      }
    }
    const before = local.value.state;
    local.board.close();
    const resumed = h.open(game, 'couple', false);
    assert.equal(resumed.value.restored, true);
    assert.equal(resumed.value.state.shared, true);
    if (game !== 'mooncourt') assert.equal(resumed.value.state.phase, before.phase);
    else assert.equal(resumed.value.state.phase, 'handoff'); // concealed private hand on reload
    resumed.board.close();
    const other = h.open(game, 'swap', false);
    assert.equal(other.value.options.mode, 'swap');
    assert.equal(other.value.restored, false);
    other.board.close();
    const fresh = h.open(game, 'couple', true);
    assert.equal(fresh.value.restored, false);
    assert.equal(fresh.value.state?.phase || 'lobby', 'lobby');
    fresh.board.close();
  }
});

test('direct multiplayer-style same screen unchanged: King can configure fourteen seats; couple count stays two', async () => {
  const h = harness();
  const local = h.open('mooncourt', 'swap');
  await local.send('set_option', { key: 'count', value: 14 });
  await local.send('start_game');
  assert.equal(local.value.state.players.length, 14);
  local.board.close();
  const couple = h.open('mooncourt', 'couple');
  couple.board.send('set_option', { key: 'count', value: 14 });
  await new Promise(queueMicrotask);
  assert.equal(couple.value.error, 'g_invalid_action');
  assert.equal(couple.value.options.count, 2);
  couple.board.close();
});
