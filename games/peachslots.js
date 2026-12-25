const rules = require('../public/js/peachslots');
const deck = require('../public/peachslots.json');

exports.name = 'peachslots';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
exports.handleMove = (move, state, seat, cap = 'light') => rules.handleMove(move, state, seat, deck, cap);
exports.limit = rules.limit;
exports.onPlayerLeft = rules.leave;
exports.getPendingActors = state => state.winner === null ? [state.currentPlayer] : [];
