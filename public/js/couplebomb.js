// Loaded only by the server and the pass-and-play page.
const CoupleBomb = (() => {
  const maid = typeof module === 'object' ? require('./ghostcard') : OldMaid;
  const randomInt = typeof module === 'object' ? require('node:crypto').randomInt :
    max => Math.floor(Math.random() * max);
  const bombs = new WeakMap();
  const levels = ['light', 'medium', 'heavy'];
  const invalid = 'g_invalid_action';
  // Fresh states after room restarts must also reject earlier moves.
  let revision = 0;

  function initGame(state, count, cap = 'light', random = randomInt, mode = state._mode || 'swap') {
    const roles = maid.roles(count, mode);
    bombs.set(state, random(100) + 1);
    Object.assign(state, {
      _mode: mode,
      roles, cap, phase: 'guess', currentPlayer: 0, low: 1, high: 100,
      revision: ++revision, history: [], loser: null, winner: null, task: null, log: []
    });
  }

  function resolveGuess({ low, high, currentPlayer, roles }, guess, bomb) {
    if (!Number.isInteger(guess) || guess < low || guess > high) return null;
    if (guess === bomb) return { phase: 'task', loser: currentPlayer };
    return {
      low: guess < bomb ? guess + 1 : low,
      high: guess > bomb ? guess - 1 : high,
      currentPlayer: (currentPlayer + 1) % roles.length
    };
  }

  function drawTask(state) {
    const seat = state.loser;
    const partner = (seat + state.roles.length - 1) % state.roles.length;
    return { seat, partner, ...maid.drawInteraction(state.cap, state.task, state._mode, state) };
  }

  function handleMove(move, state, seat) {
    if (!move || move.revision !== state.revision || !Number.isInteger(seat) || !state.roles?.[seat]) return invalid;
    const { action, guess } = move;
    if (state.phase === 'guess') {
      if (action !== 'guess' || seat !== state.currentPlayer || !bombs.has(state)) return invalid;
      const result = resolveGuess(state, guess, bombs.get(state));
      if (!result) return invalid;
      Object.assign(state, result);
      if (state.phase === 'task') {
        bombs.delete(state);
        state.task = drawTask(state);
      }
      state.history.push({ seat, guess, low: state.low, high: state.high, hit: state.phase === 'task' });
    } else if (state.phase === 'task') {
      const task = state.task;
      if (seat !== task.seat && !(seat === task.partner && action === 'skip')) return invalid;
      if (action === 'replace') state.task = drawTask(state);
      else if (action === 'complete' || action === 'skip') {
        state.log.push({ ...task, skipped: action === 'skip' });
        state.task = null;
        state.phase = 'over';
        state.winner = task.partner;
      } else return invalid;
    } else return invalid;
    state.revision = ++revision;
  }

  function playerView(state) {
    if (!state.roles) return null;
    const { roles, cap, phase, currentPlayer, low, high, revision, history, loser, winner, task, log } = state;
    const view = { roles, cap, phase, currentPlayer, low, high, revision, history, loser, winner, task, log };
    if (loser != null) view.bomb = history[history.length - 1].guess;
    return view;
  }

  function limit(state, cap) {
    if (!levels.includes(cap) || levels.indexOf(cap) >= levels.indexOf(state.cap)) return false;
    state.cap = cap;
    if (state.task && levels.indexOf(state.task.level) > levels.indexOf(cap)) state.task = drawTask(state);
    state.revision = ++revision;
    return true;
  }

  function onPlayerLeft(state) {
    bombs.delete(state);
    state.task = null;
    state.phase = 'stopped';
    state.winner = -1;
    state.revision = ++revision;
  }

  return { initGame, resolveGuess, handleMove, playerView, limit, onPlayerLeft };
})();
if (typeof module === 'object') module.exports = CoupleBomb;
