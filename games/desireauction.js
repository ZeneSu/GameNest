const { randomInt } = require('node:crypto');
const rules = require('../public/js/desireauction');

module.exports = {
  name: 'desireauction',
  minPlayers: 2,
  maxPlayers: 4,
  createState: rules.createState,
  initGame(state, count) {
    return rules.initGame(state, count, state._options?.rounds, state._mode || state._options?.mode || 'swap', randomInt);
  },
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
    if (state.phase === 'finished' || state.currentPlayer < 0) return [];
    return [state.currentPlayer];
  },
  onPlayerLeft(state, seat) {
    if (state.phase === 'finished') return;
    const validSeat = Number.isInteger(seat) && !!state.players[seat];
    state.endReason = 'player_left';
    state.departedSeat = validSeat ? seat : null;
    state.winners = [];
    rules.finish(state, (validSeat ? (seat + 1) + ' 号玩家' : '有玩家') + '已离场，本桌拍卖已结束，不判胜负。');
    state.revision++;
  }
};
