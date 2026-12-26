const { randomInt } = require('node:crypto');
const rules = require('../public/js/desireauction');

module.exports = {
  name: 'desireauction',
  minPlayers: 2,
  maxPlayers: 4,
  createState: rules.createState,
  initGame: rules.initGame,
  playerView: rules.playerView,
  handleMove(move, state, seat, isHost) {
    return rules.handleMove(move, state, seat, randomInt, isHost);
  },
  getCurrentActor(state) {
    return state.frozenBy === null ? state.currentPlayer ?? -1 : -1;
  },
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    rules.finish(state, '有玩家离席，本局和平结束');
    state.revision++;
  }
};
