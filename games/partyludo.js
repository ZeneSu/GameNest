const rules = require('../public/js/party-ludo');
const themes = require('../public/party-ludo.json');

exports.name = 'partyludo';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
exports.handleMove = (move, state, seat) => rules.handleMove(move, state, seat, themes);
exports.playerView = ({ bags, packs, ...visible }) => visible;
exports.getPendingActors = state => {
  if (state.winner !== null) return [];
  if (state.phase === 'setup') return state.players.flatMap((p, i) => p.config ? [] : [i]);
  return [state.card?.executor ?? state.currentPlayer];
};

// The other plane's owner decides a collision. GameNest holds the decision
// through its reconnect grace period, then skips an abandoned seat.
exports.getCurrentActor = state => state.card?.executor ?? state.currentPlayer;
exports.setCurrentActor = (state, next) => {
  state.card = null;
  state.currentPlayer = next;
};
