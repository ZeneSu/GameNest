const rules = require('../public/js/ghostcard');

exports.name = 'ghostcard';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = () => ({ winner: null });
exports.initGame = rules.initGame;
exports.playerView = rules.playerView;
exports.handleMove = rules.handleMove;
exports.limit = rules.limit;
exports.onPlayerLeft = rules.leave;
exports.getCurrentActor = state => state.currentPlayer;
