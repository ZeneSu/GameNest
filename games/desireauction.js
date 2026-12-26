const { randomInt } = require('node:crypto');
const rules = require('../public/js/desireauction');

module.exports = {
  name: 'desireauction',
  minPlayers: 2,
  maxPlayers: 4,
  createState: rules.createState,
  initGame: rules.initGame,
  playerView: rules.playerView,
  handleMove(move, state, seat) {
    return rules.handleMove(move, state, seat, randomInt);
  },
  getCurrentActor(state) {
    if (state.frozenBy !== null) return state.frozenBy;
    return state.currentPlayer ?? -1;
  },
  getPendingActors(state) {
    if (state.frozenBy !== null) return [state.frozenBy];
    if (state.phase === 'consent') {
      return state.players.flatMap((player, index) => player.agreed ? [] : [index]);
    }
    return [state.currentPlayer];
  },
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    rules.finish(state, '有玩家离席，本局和平结束');
    state.revision++;
  }
};
