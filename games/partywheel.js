const rules = require('../public/js/partywheel');
const deck = require('../public/partywheel.json');

exports.name = 'partywheel';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
exports.handleMove = (move, state, seat, cap = 'light') => rules.handleMove(move, state, seat, deck, cap);
exports.limit = rules.limit;
exports.onPlayerLeft = rules.leave;
exports.getCurrentActor = state => state.task?.actor ?? state.currentPlayer;
exports.getPendingActors = state => state.winner !== null ? [] :
  state.task ? [state.task.actor, state.task.partner] : [state.currentPlayer];
