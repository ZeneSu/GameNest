const rules = require('../public/js/pairquiz');
const deck = require('../public/pairquiz.json');

exports.name = 'pairquiz';
exports.minPlayers = 3;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = (state, count) => rules.initGame(state, count, deck, state._mode || 'swap');
exports.handleMove = (move, state, seat) => rules.handleMove(move, state, seat, state.light);
exports.playerView = rules.playerView;
exports.getPendingActors = rules.pending;
exports.onPlayerLeft = (state, seat) => rules.leave(state, seat, state.light);
