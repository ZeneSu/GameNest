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
    if (state.phase !== 'playing' || state.frozenBy !== null) return -1;
    if (state.step === 'vote' && state.vote) {
      if (state.vote.pair) return state.vote.pair.find(i => state.vote.ballots[i] == null) ?? state.currentPlayer;
      const pending = state.players.findIndex((_, i) => state.vote.ballots[i] == null);
      if (pending >= 0) return state.vote.ballots[state.currentPlayer] == null ? state.currentPlayer : pending;
    }
    return state.currentPlayer;
  },
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    state.phase = 'finished';
    state.notice = '有玩家离席，本局结束';
    state.frozenBy = null;
    state.step = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.winner = -1;
    state.revision++;
  }
};
