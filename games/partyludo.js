const rules = require('../public/js/party-ludo');
const themes = require('../public/party-ludo.json');

exports.name = 'partyludo';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = rules.createState;
exports.initGame = rules.initGame;
const TURN_MS = 15000;
const hasMinimumSeats = state => state.players.filter(p => !p.left).length >= exports.minPlayers;
const canTime = state => state.phase === 'play' && state.winner === null && hasMinimumSeats(state);

exports.handleMove = (move, state, seat, cap = 'heavy') => {
  if (state._clockPause) return 'g_invalid_action';
  const mode = state._mode || 'swap';
  const error = rules.handleMove(move, state, seat, rules.allowedThemes(themes, cap, mode), Math.random, mode);
  if (!error) {
    state.deadline = 0;
    exports.getPhaseDeadline(state);
  }
  return error;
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
      if (state._clockPause) state._clockPause.remaining = canTime(state) ? TURN_MS : null;
    }
  }
  return changed;
};
exports.playerView = ({ bags, packs, _clockPause, ...visible }) => visible;
exports.getPendingActors = state => {
  if (state.winner !== null || state._clockPause || !hasMinimumSeats(state)) return [];
  if (state.phase === 'setup') return state.players.flatMap((p, i) => p.config || p.left ? [] : [i]);
  return [state.card?.executor ?? state.currentPlayer];
};

// Each decision has its own clock, including a collision task. The private
// pause marker holds the remaining milliseconds, not a new 15-second turn.
exports.getPhaseDeadline = state => {
  if (!canTime(state) || state._clockPause) return 0;
  return state.deadline ||= Date.now() + TURN_MS;
};
exports.setClockPaused = (state, paused, now = Date.now()) => {
  if (paused) {
    if (state._clockPause) return false; // repeated freezes cannot extend the clock
    state._clockPause = { remaining: canTime(state) ? Math.max(0, (state.deadline || now + TURN_MS) - now) : null };
    state.deadline = 0;
    return true;
  }
  if (!state._clockPause) return false;
  const { remaining } = state._clockPause;
  delete state._clockPause;
  state.deadline = canTime(state) ? now + (remaining ?? TURN_MS) : 0;
  return true;
};
exports.onTimeout = state => {
  if (state._clockPause || !canTime(state) || !state.deadline || state.deadline > Date.now()) return;
  // Skip without accepting a task or applying a rejection penalty.
  if (state.card?.shielded) {
    const items = state.players[state.card.executor].items;
    items.shield = Math.min(2, items.shield + 1);
  }
  rules.advanceTurn(state);
  exports.getPhaseDeadline(state);
};
exports.getCurrentActor = state => state.card?.executor ?? state.currentPlayer;
exports.onPlayerLeft = (state, seat) => {
  const oldPhase = state.phase, oldActor = state.currentPlayer, oldCard = state.card, oldRoll = state.roll;
  rules.leave(state, seat);
  // Only an actual turn/phase change (e.g. the task executor permanently
  // leaving) starts a fresh decision. Other departures keep the saved clock.
  if (state._clockPause && (oldPhase !== state.phase || oldActor !== state.currentPlayer ||
      oldCard !== state.card || oldRoll !== state.roll)) {
    state._clockPause.remaining = canTime(state) ? TURN_MS : null;
  }
  // The departure snapshot is broadcast before the generic timer is armed.
  // Publish the new decision's real deadline immediately (if not paused).
  exports.getPhaseDeadline(state);
};
