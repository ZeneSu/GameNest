const test = require('node:test');
const assert = require('node:assert/strict');
const { LAUNCHED_GAMES } = require('../games/lib/launch');
const adventure = require('../games/adventure');

test('adventure is registered for 2–4 player rooms', () => {
  assert.equal(adventure.name, 'adventure');
  assert.ok(LAUNCHED_GAMES.has(adventure.name));
  assert.equal(adventure.minPlayers, 2);
  assert.equal(adventure.maxPlayers, 4);
  for (const method of ['createState', 'initGame', 'handleMove', 'playerView']) {
    assert.equal(typeof adventure[method], 'function');
  }
});
