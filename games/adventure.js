const { randomInt } = require('node:crypto');
const rules = require('../public/js/adventure');

module.exports = {
  name: 'adventure',
  minPlayers: 2,
  maxPlayers: 4,
  createState: rules.createState,
  initGame: rules.initGame,
  playerView: rules.playerView,
  handleMove(move, state, seat) {
    return rules.handleMove(move, state, seat, randomInt);
  },
  getCurrentActor(state) {
    return state.phase === 'playing' && state.frozenBy === null ? state.currentPlayer : -1;
  },
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    state.phase = 'finished';
    state.notice = '有玩家离席，本局结束';
    state.frozenBy = null;
    state.step = null;
    state.card = null;
    state.winner = -1;
    state.revision++;
  }
};
