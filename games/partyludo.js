const rules = require('../public/js/party-ludo');
const themes = require('../public/party-ludo.json');

exports.name = 'partyludo';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
exports.handleMove = (move, state, seat, cap = 'heavy') => {
  const mode = state._mode || 'swap';
  return rules.handleMove(move, state, seat, rules.allowedThemes(themes, cap, mode), Math.random, mode);
};

exports.limit = (state, cap) => {
  const mode = state._mode || 'swap';
  const allowed = rules.allowedThemes(themes, cap, mode);
  const allowedIds = new Set(allowed.map(theme => theme.id));
  let changed = false;
  state.packs.forEach((packs, seat) => {
    const remaining = packs.filter(pack => allowedIds.has(pack.id));
    if (remaining.length === packs.length) return;
    changed = true;
    const player = state.players[seat];
    if (state.phase === 'setup') {
      player.config = null;
      state.packs[seat] = [];
      return;
    }
    // Preserve board positions and continue with the lowest tier if needed.
    if (!remaining.length) remaining.push(allowed.find(theme => theme.id === 'sweet'));
    state.packs[seat] = remaining;
    player.config.ids = remaining.map(theme => theme.id);
    player.config.mixed = remaining.length === 2;
  });
  if (changed) {
    if (state.card && !allowed.some(theme => theme.name === state.card.source)) {
      if (state.card.shielded && state.players[state.card.executor]?.items) {
        state.players[state.card.executor].items.shield = Math.min(2, (state.players[state.card.executor].items.shield || 0) + 1);
      }
      rules.advanceTurn(state);
    }
  }
  return changed;
};
exports.playerView = ({ bags, packs, ...visible }) => visible;
exports.getPendingActors = state => {
  if (state.winner !== null) return [];
  if (state.phase === 'setup') return state.players.flatMap((p, i) => p.config || p.left ? [] : [i]);
  return [state.card?.executor ?? state.currentPlayer];
};

// The other plane's owner decides a collision. GameNest holds the decision
// through its reconnect grace period, then skips an abandoned seat.
exports.getCurrentActor = state => state.card?.executor ?? state.currentPlayer;
exports.onPlayerLeft = rules.leave;
