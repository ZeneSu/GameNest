const test = require('node:test');
const assert = require('node:assert/strict');

for (const id of ['ledgeraffair', 'redline']) {
  const game = require('../games/' + id);

  test(id + ' discloses only the active seat private info without public role leakage', () => {
    const state = game.createState();
    game.initGame(state, 4);
    for (const player of state.players) {
      const view = game.playerView(state, player.seat);
      assert.ok(view.mine);
      assert.ok(view.players.every(p => !('role' in p)));
      const move = id === 'redline'
        ? { action: 'submit', draft: '供词' + player.seat, revision: state.revision }
        : { action: 'open', revision: state.revision };
      assert.equal(game.handleMove(move, state, player.seat), null);
      if (player.seat < 3) assert.equal(game.playerView(state, player.seat).mine, null);
    }
    assert.ok(game.playerView(state, 0).players.every(p => !('role' in p)));
  });

  test(id + ' hides roles and secrets between shared turns and during a pause', () => {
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
      assert.ok(game.playerView(state, 0).mine);
      assert.equal(game.playerView(state, 1).mine, null);
      move('freeze');
      assert.equal(game.playerView(state, 0).mine, null);
      move('resume');
      move('accept');
      move('skip');
    }
  });
}
