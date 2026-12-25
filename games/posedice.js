const rules = require('../public/js/posedice');

exports.name = 'posedice';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
exports.handleMove = (move, state, seat, cap = 'light') => rules.handleMove(move, state, seat, cap);
exports.limit = rules.limit;
exports.onPlayerLeft = rules.leave;
exports.getPendingActors = state => {
  if (state.winner !== null) return [];
  return state.task ? [state.currentPlayer, state.task.partner] : [state.currentPlayer];
};
