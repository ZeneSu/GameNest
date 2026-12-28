const test = require('node:test');
const assert = require('node:assert/strict');

for (const id of ['ledgeraffair', 'redline']) {
  const game = require('../games/' + id);

  test(id + ' discloses only the confirming seat role', () => {
    const state = game.createState();
    game.initGame(state, 4);
    for (const player of state.players) {
      const view = game.playerView(state, player.seat);
      assert.deepEqual(view.mine, { role: player.role });
      assert.ok(view.players.every(p => !('role' in p)));
      for (const other of state.players) {
        if (other !== player) assert.ok(!JSON.stringify(view).includes(other.role));
      }
      assert.equal(game.handleMove({ action: 'agree', revision: state.revision }, state, player.seat), null);
      if (player.seat < 3) assert.equal(game.playerView(state, player.seat).mine, null);
    }
    assert.ok(game.playerView(state, 0).players.every(p => !('role' in p)));
  });

  test(id + ' hides roles between shared turns and during a pause', () => {
    const state = game.createState();
    state._options = { shared: true };
    game.initGame(state, 2);
    function move(action) {
      assert.equal(game.handleMove({ action, revision: state.revision }, state, 0), null);
    }
    for (const player of state.players) {
      const hidden = game.playerView(state, 0);
      assert.equal(hidden.mine, null);
      assert.ok(hidden.players.every(p => !('role' in p)));
      move('accept');
      assert.equal(game.playerView(state, 0).mine.role, player.role);
      assert.equal(game.playerView(state, 1).mine, null);
      move('freeze');
      assert.equal(game.playerView(state, 0).mine, null);
      move('resume');
      move('accept');
      move('agree');
    }
  });
}
