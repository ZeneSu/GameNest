const assert = require('assert');
const truthdare = require('../games/truthdare');

function createStartedState(options, playerCount) {
  const state = truthdare.createState();
  state._options = options || {};
  truthdare.initGame(state, playerCount || 3);
  return state;
}

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('not ok - ' + name);
    throw err;
  }
}

test('host intensity limits both draw types even with saved legacy options', () => {
  const prompts = require('../games/truthdare.json');
  assert.ok(prompts.length >= 60);
  assert.strictEqual(new Set(prompts.map(card => card.id)).size, prompts.length);
  for (const intensity of ['light', 'medium', 'heavy']) {
    const state = createStartedState({ intensity, enabledDecks: ['party', 'deep'] }, 2);
    for (const kind of ['truth', 'dare']) {
      const expected = prompts.filter(card => card.type === kind && card.intensity === intensity);
      assert.ok(expected.length > 0);
      assert.strictEqual(truthdare.handleMove({ action: 'draw', kind }, state, state.currentPlayer), null);
      assert.ok(expected.some(card => card.text === state.currentCard.text));
      truthdare.advance(state);
    }
  }
});

test('legacy challenge selection stays within the heavy prompts', () => {
  const state = createStartedState({ enabledDecks: ['challenge'] });
  assert.deepStrictEqual(state.enabledDecks, ['deep']);
});

test('initializes enabled built-in decks and player count', () => {
  const state = createStartedState({ enabledDecks: ['icebreaker', 'party'] }, 4);

  assert.strictEqual(state.players, 4);
  assert.deepStrictEqual(state.enabledDecks, ['icebreaker', 'party']);
  assert.ok(state.decks.icebreaker.truth.length > 0);
  assert.ok(state.decks.party.dare.length > 0);
});

test('draws a truth card from selected decks and records history', () => {
  const state = createStartedState({ enabledDecks: ['icebreaker'] }, 3);

  const err = truthdare.handleMove({ action: 'draw', kind: 'truth' }, state, 0);

  assert.strictEqual(err, null);
  assert.strictEqual(state.currentCard.kind, 'truth');
  assert.strictEqual(state.currentCard.player, 0);
  assert.strictEqual(state.currentCard.deck, 'icebreaker');
  assert.strictEqual(state.history.length, 1);
  assert.strictEqual(state.history[0].text, state.currentCard.text);
});

test('merges custom truth and dare cards into the custom deck', () => {
  const state = createStartedState({
    enabledDecks: ['custom'],
    customTruths: '你今天最开心的一件事是什么？\n最近一次心动是什么时候？',
    customDares: '给右手边的人一个夸夸\n模仿一种动物 10 秒',
  }, 2);

  assert.deepStrictEqual(state.decks.custom.truth, [
    '你今天最开心的一件事是什么？',
    '最近一次心动是什么时候？',
  ]);
  assert.deepStrictEqual(state.decks.custom.dare, [
    '给右手边的人一个夸夸',
    '模仿一种动物 10 秒',
  ]);
});

test('falls back to default decks when selected cards are empty', () => {
  const state = createStartedState({
    enabledDecks: ['custom'],
    customTruths: '',
    customDares: '',
  }, 2);

  const err = truthdare.handleMove({ action: 'draw', kind: 'random' }, state, 0);

  assert.strictEqual(err, null);
  assert.ok(['truth', 'dare'].includes(state.currentCard.kind));
  assert.ok(state.currentCard.text.length > 0);
});

test('only the current seat can draw once and complete or skip a pending card', () => {
  const state = createStartedState({}, 2);
  const move = (action, index, drawCount = state.drawCount) =>
    truthdare.handleMove({ action, kind: 'truth', drawCount }, state, index);
  assert.ok(move('skip', 0));
  assert.ok(move('draw', 1));
  assert.equal(move('draw', 0), null);
  const first = state.currentCard;
  assert.ok(move('draw', 0));
  assert.ok(move('complete', 1));
  assert.equal(state.currentCard, first);
  assert.equal(state.history.length, 1);
  assert.equal(move('complete', 0), null);
  assert.equal(state.currentPlayer, 1);
  assert.equal(state.currentCard, null);
  assert.equal(move('draw', 1), null);
  assert.equal(move('skip', 1), null);
  assert.equal(state.currentPlayer, 0);
  assert.ok(move('draw', 0, 0));
  assert.equal(state.drawCount, 2);
});

test('MCP pending seats pause and resume with the online player count', () => {
  const state = createStartedState({}, 2);
  assert.deepEqual(truthdare.getPendingActors(state), [0]);
  state._absentSeats = [1];
  assert.deepEqual(truthdare.getPendingActors(state), []);
  state._absentSeats = [];
  assert.deepEqual(truthdare.getPendingActors(state), [0]);
});
