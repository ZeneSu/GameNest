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
    const view = { roles, cap, phase, currentPlayer, low, high, revision, history, loser, winner, task, log, seatNames: state.seatNames };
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

  // The same-screen browser must keep the secret over a reload. It stays
  // separate from the public reducer state and playerView, and is never sent
  // on a room socket or rendered before a hit.
  function exportLocalSecret(state) {
    return state.phase === 'guess' ? (bombs.get(state) ?? null) : null;
  }

  function restoreLocal(state, secret, mode) {
    if (!state || state._mode !== mode || !['couple', 'swap'].includes(mode) || !levels.includes(state.cap) ||
        !Array.isArray(state.roles) || !(mode === 'couple' ? [2] : [2, 3, 4]).includes(state.roles.length) ||
        !Number.isSafeInteger(state.revision) || state.revision < 1 || state.revision > Number.MAX_SAFE_INTEGER - 1000 ||
        !Array.isArray(state.history) || state.history.length > 100 || !Array.isArray(state.log) ||
        !['guess', 'task', 'over'].includes(state.phase)) return false;
    const n = state.roles.length;
    if (maid.roles(n, mode).some((role, index) => role !== state.roles[index])) return false;
    // Recompute every public turn against the saved private target (or the
    // already revealed final guess), rather than trusting arbitrary bounds.
    const target = state.phase === 'guess' ? secret : state.history.at(-1)?.guess;
    if (!Number.isInteger(target) || target < 1 || target > 100 || (state.phase !== 'guess' && secret !== null)) return false;
    const cursor = { low: 1, high: 100, currentPlayer: 0, roles: state.roles, phase: 'guess', loser: null };
    for (const entry of state.history) {
      if (!entry || cursor.phase !== 'guess' || entry.seat !== cursor.currentPlayer) return false;
      const next = resolveGuess(cursor, entry.guess, target);
      if (!next) return false;
      Object.assign(cursor, next);
      if (entry.low !== cursor.low || entry.high !== cursor.high || entry.hit !== (cursor.phase === 'task')) return false;
    }
    if (state.low !== cursor.low || state.high !== cursor.high || state.currentPlayer !== cursor.currentPlayer ||
        state.loser !== cursor.loser || state.revision <= state.history.length) return false;
    const partner = (cursor.loser + n - 1) % n;
    const validTask = task => task && task.seat === cursor.loser && task.partner === partner && levels.includes(task.level) &&
      levels.indexOf(task.level) <= levels.indexOf(state.cap) && ['part', 'action'].every(key =>
        typeof task[key] === 'string' && task[key].length > 0 && task[key].length <= 64);
    if (state.phase === 'guess') {
      if (cursor.phase !== 'guess' || state.winner !== null || state.task !== null || state.log.length) return false;
      bombs.set(state, target);
    } else if (cursor.phase !== 'task') return false;
    else if (state.phase === 'task') {
      if (state.winner !== null || !validTask(state.task) || state.log.length) return false;
    } else if (state.winner !== partner || state.task !== null || state.log.length !== 1 ||
        !validTask(state.log[0]) || typeof state.log[0].skipped !== 'boolean') return false;
    revision = Math.max(revision, state.revision);
    return true;
  }

  return { initGame, resolveGuess, handleMove, playerView, limit, onPlayerLeft, exportLocalSecret, restoreLocal };
})();
if (typeof module === 'object') module.exports = CoupleBomb;
