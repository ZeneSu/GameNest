const rules = require('../public/js/snakes');
const deck = require('../public/snakes.json');

exports.name = 'snakes';
exports.minPlayers = exports.maxPlayers = 3;
exports.createState = rules.createState;
exports.initGame = state => Object.assign(state, rules.createState());
exports.handleMove = (move, state, seat, cap) => rules.handleMove(move, state, seat, deck, cap);
exports.playerView = ({ pools, ...view }) => view;
exports.getPendingActors = state => state.pending;
exports.getCurrentActor = state => state.pending[0] ?? -1;
exports.onPlayerLeft = state => {
  // All three roles are required. Keep the seat until GameNest's grace period expires.
  state.phase = 'over';
  state.pending = [];
  state.card = null;
  delete state.pools;
};
