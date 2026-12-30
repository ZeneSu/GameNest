const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/coupleundercover');
const deck = require('../public/js/coupleundercover-words');
const common = require('../games/lib/common');
const catalog = require('../public/js/party-catalog');

test('undercover uses the shared category filters and seat presets without exposing identities', () => {
  const id = game.name;
  const entry = catalog.describe({ id }, { [id]: game });
  assert.equal(entry.players, '3–6 人');
  assert.equal(entry.vibe, '轻松破冰');
  assert.deepEqual(entry.swapPlayers, [3, 4]);
  assert.ok(!catalog.matches(entry, '白板', '轻松破冰', '', 'couple'));
  assert.ok(!catalog.matches(entry, '', '全部', '', 'couple'));
  assert.ok(catalog.matches(entry, '白板', '3人局', '', 'swap'));
  assert.ok(!catalog.matches(entry, '白板', '推理'));
  const host = {};
  const player = { index: 0, name: 'A' };
  const room = { game: id, common: common.create(), players: new Map([[host, player]]), hostWS: host };
  for (const count of ['2', '3', '4', 'many', 'auto']) {
    assert.equal(common.update(room, host, 'common:set_count', { count }), undefined);
    const view = common.publicSnapshot(room, player);
    assert.equal(view.autoCount, count === 'auto');
    if (!view.autoCount) assert.equal(view.count, count);
    assert.equal(room.maxPlayers, Number(count) || 6);
    assert.equal(view.seats[0].label, game.roles(room.common.target || 2)[0]);
    assert.doesNotMatch(JSON.stringify(view.seats), /myWord|votes|assignments/);
  }
});

function start(count = 3, settings = {}, key = {}, cap = 'light', random = () => 0) {
  const state = game.createState();
  game.initGame(state, count, cap, settings, key, random);
  return state;
}

function move(state, seat, action, fields = {}, host = seat === 0) {
  return game.handleMove({ action, revision: state.revision, ...fields }, state, seat, host);
}

function play(state, seat, action, fields, host) {
  assert.equal(move(state, seat, action, fields, host), null);
}

function toVote(state) {
  if (state.phase === 'deal') play(state, 0, 'force');
  while (state.phase === 'describe') play(state, 0, 'force');
  assert.equal(state.phase, 'vote');
}

test('valid seat configurations, distribution and independently capped word draws', () => {
  const { light, medium, heavy } = deck;
  for (const tier of [light, medium, heavy]) assert.ok(tier.length >= 30);
  const all = [...light, ...medium, ...heavy].flat();
  assert.equal(new Set(all).size, all.length);
  assert.throws(() => start(2), RangeError);
  assert.throws(() => start(4, { undercover: 2 }), RangeError);
  assert.throws(() => start(3, { blank: true }), RangeError);
  assert.throws(() => start(5, { undercover: 2, blank: true }), RangeError);

  const key = {};
  const draws = [];
  for (let i = 0; i < light.length + 1; i++) {
    const state = start(6, { undercover: 2, blank: true }, key);
    const drawn = state.roles.map((_, seat) => game.playerView(state, seat).myWord);
    assert.deepEqual(drawn, [light[i % light.length][0], light[i % light.length][1],
      light[i % light.length][1], null, light[i % light.length][0], light[i % light.length][0]]);
    draws.push(drawn[0]);
  }
  assert.equal(new Set(draws.slice(0, -1)).size, light.length);
  assert.notEqual(draws.at(-2), draws.at(-1));

  const heavyStart = start(3, {}, {}, 'heavy', max => max - 1);
  assert.ok(heavy.at(-1).includes(game.playerView(heavyStart, 0).myWord));
  const revision = heavyStart.revision;
  assert.equal(game.limit(heavyStart, 'light'), true);
  assert.equal(heavyStart.phase, 'deal');
  assert.ok(heavyStart.revision > revision);
  assert.ok(light.at(-1).includes(game.playerView(heavyStart, 0).myWord));
});

test('views and reloaded snapshots hide assignments and keep only vote submission status', () => {
  const state = start();
  toVote(state);
  const [civilianWord, undercoverWord] = deck.light[0];
  const before = state.roles.map((_, seat) => structuredClone(game.playerView(state, seat)));
  play(state, 1, 'vote', { target: 0 });
  for (const [seat, expected] of before.entries()) {
    expected.submitted[1] = true;
    expected.revision = state.revision;
    const serialized = JSON.stringify(game.playerView(state, seat));
    assert.deepEqual(JSON.parse(serialized), expected);
    assert.equal(serialized.includes(seat === 1 ? civilianWord : undercoverWord), false);
    assert.doesNotMatch(serialized, /assignments|votes|target|undercover|civilian|blank/);
  }
  for (const snapshot of [JSON.stringify(state), JSON.stringify(game.playerView(state, -1))]) {
    assert.ok(!snapshot.includes(civilianWord) && !snapshot.includes(undercoverWord));
    assert.doesNotMatch(snapshot, /myWord|assignments|votes|target/);
  }
  play(state, 0, 'vote', { target: 2 });
  play(state, 2, 'vote', { target: 0 });
  assert.deepEqual(state.history[0].counts, [2, 0, 1]);
  assert.equal(state.eliminated[0], 'civilian');
  assert.equal(Object.hasOwn(game.playerView(state, 2).history[0], 'votes'), false);
});

test('validates descriptions, actions, seats and revisions and allows host to skip missing turns', () => {
  const state = start();
  assert.equal(move(state, 1, 'force'), 'g_invalid_action');
  play(state, 0, 'ready');
  assert.equal(move(state, 0, 'ready'), 'g_invalid_action');
  play(state, 0, 'force');
  const stale = state.revision;
  const clue = '它更适合两个人一起做。';
  assert.equal(move(state, 1, 'describe', { text: clue }), 'g_invalid_action');
  for (const text of ['', '双\n人', '字'.repeat(81)]) {
    assert.equal(move(state, 0, 'describe', { text }), 'coupleundercover_description');
  }
  for (const word of deck.light[0]) {
    assert.equal(move(state, 0, 'describe', { text: [...word].join('、') }), 'coupleundercover_word');
  }
  play(state, 0, 'describe', { text: clue });
  assert.equal(move(state, 1, 'describe', { text: clue, revision: stale }), 'g_invalid_action');
  play(state, 0, 'force');
  play(state, 2, 'describe', { text: clue });
  assert.equal(move(state, -1, 'vote', { target: 1 }), 'g_invalid_action');
  assert.equal(move(state, 1, 'vote', { target: 1 }), 'g_invalid_action');
  assert.equal(move(state, 1, 'vote', { target: '0' }), 'g_invalid_action');
  assert.equal(move(state, 1, 'force'), 'g_invalid_action');
  play(state, 1, 'vote', { target: 2 });
  assert.equal(move(state, 1, 'vote', { target: 0 }), 'g_invalid_action');
  play(state, 0, 'force');
  assert.deepEqual(state.history[0].counts, [0, 0, 1]);
  assert.deepEqual(state.history[0].descriptions.map(d => d.text), [clue, null, clue]);
  assert.equal(state.history[0].out, 2);
});

test('ties and all-abstention rounds return to description without any elimination or task', () => {
  const state = start();
  toVote(state);
  [1, 2, 0].forEach((target, seat) => play(state, seat, 'vote', { target }));
  assert.equal(state.history[0].out, null);
  assert.equal(move(state, 2, 'next'), 'g_invalid_action');
  play(state, 0, 'next');
  assert.equal(state.round, 2);
  assert.equal(state.task, null);
  toVote(state);
  play(state, 0, 'force');
  assert.deepEqual(state.history[1].counts, [0, 0, 0]);
  play(state, 0, 'next');
  assert.equal(state.round, 3);
  assert.deepEqual(state.alive, [true, true, true]);
});

test('elimination leads to a task, then civilian victory with assignments, ballots and a finale', () => {
  const state = start();
  toVote(state);
  [1, 0, 1].forEach((target, seat) => play(state, seat, 'vote', { target }));
  assert.equal(state.phase, 'reveal');
  assert.equal(state.eliminated[1], 'undercover');
  assert.equal(state.winner, null);
  play(state, 0, 'next');
  assert.equal(state.phase, 'task');
  assert.deepEqual([state.task.seat, state.task.partner], [1, 0]);
  assert.equal(move(state, 2, 'skip'), 'g_invalid_action');
  play(state, 1, 'complete');
  const final = game.playerView(state, -1);
  assert.equal(final.winner, 'civilian');
  assert.deepEqual(final.assignments.map(a => a.side), ['civilian', 'undercover', 'civilian']);
  assert.deepEqual(final.history[0].votes, [1, 0, 1]);
  assert.equal(final.task.seat, 1);
  play(state, 0, 'skip');
  assert.equal(state.task, null);
  assert.deepEqual(state.log.map(entry => entry.outcome), ['complete', 'skip']);
});

test('blank counts toward the undercover side and eliminated players cannot describe or vote', () => {
  const state = start(5, { blank: true });
  toVote(state);
  [1, 2, 1, 1, 1].forEach((target, seat) => play(state, seat, 'vote', { target }));
  play(state, 0, 'next');
  play(state, 0, 'skip');
  assert.equal(state.winner, null); // The blank is still in play.
  assert.equal(move(state, 1, 'describe', { text: '它让人想起夏天。' }), 'g_invalid_action');
  toVote(state);
  assert.equal(move(state, 1, 'vote', { target: 0 }), 'g_invalid_action');
  assert.equal(move(state, 0, 'vote', { target: 1 }), 'g_invalid_action');
  play(state, 2, 'vote', { target: 0 });
  play(state, 0, 'force');
  play(state, 0, 'next');
  play(state, 2, 'skip');
  toVote(state);
  play(state, 2, 'vote', { target: 3 });
  play(state, 0, 'force');
  play(state, 0, 'next');
  play(state, 0, 'skip');
  assert.equal(state.winner, 'undercover');
  for (const seat of [0, 3, 4]) {
    assert.equal(state.task.seat, seat);
    play(state, 0, 'skip');
  }
  assert.equal(state.task, null);
});

test('same-screen snapshot round-trips private roles, pending ballots, phase and revision without publishing hidden words', () => {
  let state = start(4);
  function restore() {
    const before = state.roles.map((_, seat) => structuredClone(game.playerView(state, seat)));
    const saved = JSON.parse(JSON.stringify({ state, secret: game.exportTable(state) }));
    assert.equal(game.restoreTable(saved.state, saved.secret, {}), true);
    state = saved.state;
    assert.deepEqual(state.roles.map((_, seat) => game.playerView(state, seat)), before);
    if (state.phase !== 'over') {
      const publicText = JSON.stringify(game.playerView(state, -1));
      for (const a of saved.secret.assignments) if (a.word) assert.ok(!publicText.includes(a.word));
      assert.doesNotMatch(publicText, /myWord|assignments|votes/);
    }
  }
  play(state, 0, 'ready');
  restore();
  play(state, 0, 'force');
  play(state, 0, 'describe', { text: '它有独特的特点。' });
  restore();
  while (state.phase === 'describe') play(state, 0, 'force');
  play(state, 0, 'vote', { target: 1 });
  restore();
  assert.deepEqual(game.getPendingActors(state), [1, 2, 3]);
  play(state, 1, 'vote', { target: 0 });
  play(state, 2, 'vote', { target: 1 });
  play(state, 3, 'vote', { target: 1 });
  restore();
  assert.equal(state.history[0].out, 1);
  play(state, 0, 'next');
  restore();
  play(state, 0, 'skip');
  restore();
  assert.equal(state.winner, 'civilian');
  assert.deepEqual(game.playerView(state, -1).history[0].votes, [1, 0, 1, 1]);
  assert.equal(game.restoreTable(structuredClone(state), { assignments: [] }), false);
  const broken = game.exportTable(state);
  broken.assignments[0].side = 'undercover';
  assert.equal(game.restoreTable(structuredClone(state), broken), false);
});

test('formal departure discards both directions of pending votes, lets affected voters choose again and never tallies a departed seat', () => {
  const state = start(4);
  toVote(state);
  play(state, 0, 'vote', { target: 2 });
  play(state, 1, 'vote', { target: 0 });
  play(state, 2, 'vote', { target: 1 });
  const revision = state.revision;
  assert.equal(game.onPlayerLeft(state, 2), true);
  assert.ok(state.revision > revision);
  assert.deepEqual(state.alive, [true, true, false, true]);
  assert.deepEqual(state.departed, [false, false, true, false]);
  assert.deepEqual(state.submitted, [false, true, false, false]);
  assert.deepEqual(game.getPendingActors(state), [0, 3]);
  assert.equal(state.eliminated[2], null, 'departure does not disclose a hidden role');
  assert.equal(Object.hasOwn(game.playerView(state, 2), 'myWord'), false);
  assert.equal(move(state, 0, 'vote', { target: 2 }), 'g_invalid_action');
  assert.equal(move(state, 2, 'vote', { target: 1 }), 'g_invalid_action');
  play(state, 0, 'vote', { target: 1 });
  play(state, 3, 'vote', { target: 1 });
  assert.deepEqual(state.history[0].counts, [1, 2, null, 0]);
  assert.equal(state.history[0].out, 1);
  play(state, 0, 'next');
  assert.deepEqual([state.task.seat, state.task.partner], [1, 0]);
  play(state, 0, 'skip');
  assert.equal(state.winner, 'civilian');
  assert.equal(game.playerView(state, -1).assignments[2], null);
  assert.deepEqual(game.playerView(state, -1).history[0].votes, [1, 0, null, 1]);
});

test('leaving a three-person table aborts without declaring a winner or disclosing assignments', () => {
  const state = start(3);
  toVote(state);
  play(state, 0, 'vote', { target: 1 });
  assert.equal(game.onPlayerLeft(state, 1), true);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, -1);
  assert.equal(state.task, null);
  assert.deepEqual(game.getPendingActors(state), []);
  assert.equal(Object.hasOwn(game.playerView(state, -1), 'assignments'), false);
  assert.equal(move(state, 0, 'force'), 'g_invalid_action');
});

test('confirmation, description, reveal and task transitions do not wait for departed players or create departed tasks', () => {
  const state = start(4);
  for (const i of [0, 1, 3]) play(state, i, 'ready');
  assert.equal(game.onPlayerLeft(state, 2), true);
  assert.equal(state.phase, 'describe');
  assert.equal(state.speaker, 0);
  // First departure of a living speaker from a larger table skips to the next surviving seat.
  const described = start(5);
  play(described, 0, 'force');
  assert.equal(game.onPlayerLeft(described, 0), true);
  assert.equal(described.speaker, 1);
  assert.equal(move(described, 0, 'describe', { text: '它有独特的特点。' }), 'g_invalid_action');
  play(described, 1, 'force', {}, true);
  assert.equal(described.speaker, 2);

  const settled = start(5);
  toVote(settled);
  [1, 0, 1, 1, 1].forEach((target, seat) => play(settled, seat, 'vote', { target }));
  assert.equal(settled.phase, 'reveal');
  assert.equal(game.onPlayerLeft(settled, 0), true); // the first voter of out leaves
  play(settled, 2, 'next', {}, true);
  assert.equal(settled.task.seat, 1);
  assert.equal(settled.task.partner, 2);
  assert.equal(game.onPlayerLeft(settled, 1), true); // already-eliminated task actor leaves
  assert.equal(settled.phase, 'over');
  assert.equal(settled.winner, 'civilian');
  assert.equal(settled.task, null);
  assert.equal(settled.log.at(-1).outcome, 'left');
});

test('a safety cap redeal retains departed seats and valid remaining role configuration', () => {
  const state = start(6, { undercover: 2, blank: true }, {}, 'heavy', max => max - 1);
  assert.equal(game.onPlayerLeft(state, 5), true);
  assert.equal(game.limit(state, 'light'), true);
  assert.equal(state.phase, 'deal');
  assert.equal(state.departed[5], true);
  assert.equal(state.alive[5], false);
  assert.equal(Object.hasOwn(game.playerView(state, 5), 'myWord'), false);
  assert.deepEqual(game.getPendingActors(state), [0, 1, 2, 3, 4]);
});
