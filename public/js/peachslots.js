// Shared by pass-and-play and the authoritative room server.
const PeachSlots = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const levels = ['light', 'medium', 'heavy'];
  const WIN_SCORE = 100;
  const BASE_POINTS = 10;
  const DOUBLE_POINTS = 20;
  const specials = { wild: '万能', swap: '换搭档', double: '双倍', hold: '定格' };
  const coupleSpecials = { wild: '万能', swap: '换位', double: '双倍', hold: '定格' };

  function pointsFor(task) {
    return task?.special === 'double' ? DOUBLE_POINTS : BASE_POINTS;
  }

  function filterDeck(deck, mode) {
    if (!modeLib || !modeLib.isCouple(mode)) return deck;
    const out = {};
    for (const lv of levels) {
      out[lv] = (deck[lv] || []).map(col => modeLib.filterTextPool(col, mode));
    }
    return out;
  }

  function specialLabel(key, mode) {
    return (modeLib && modeLib.isCouple(mode) ? coupleSpecials : specials)[key] || specials[key];
  }

  function createState() {
    return { scores: [], left: [], currentPlayer: 0, winner: null, task: null, lastScore: null, revision: 0 };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), { scores: Array(count).fill(0), left: Array(count).fill(false) });
  }

  function next(state, seat) {
    for (let offset = 1; offset <= state.left.length; offset++) {
      const index = (seat + offset) % state.left.length;
      if (!state.left[index]) return index;
    }
    return -1;
  }

  function leave(state, seat) {
    if (state.winner !== null || state.left[seat] !== false) return;
    state.left[seat] = true;
    if (state.currentPlayer === seat) state.currentPlayer = next(state, seat);
    const remaining = state.currentPlayer;
    if (remaining === -1) state.winner = -1;
    else if (next(state, remaining) === remaining) {
      // Compare the final pair, excluding seats that left in earlier rounds.
      const difference = state.scores[remaining] - state.scores[seat];
      state.winner = difference === 0 ? -1 : difference > 0 ? remaining : seat;
    }
    if (state.winner !== null || state.task?.swap?.partner === seat || state.task?.partner === seat || state.task?.actor === seat) state.task = null;
    state.revision++;
  }

  function limit(state, cap) {
    if (!state.task || levels.indexOf(state.task.tier) <= levels.indexOf(cap)) return false;
    state.task = null;
    state.revision++;
    return true;
  }

  function pick(items, random) {
    return items[Math.floor(random() * items.length)];
  }

  function participates(task, seat) {
    return !!task && (seat === task.actor || seat === task.partner);
  }

  function handleMove(move, state, seat, deck, cap, random = Math.random) {
    const canSkip = move?.action === 'skip' && participates(state.task, seat);
    if (state.winner !== null || state.left[seat] !== false ||
        (seat !== state.currentPlayer && !canSkip)) return 'g_not_your_turn';
    if (move?.revision !== state.revision || !levels.includes(cap)) return 'g_invalid_action';
    const task = state.task;
    const activeDeck = filterDeck(deck, state._mode);
    if (!task) {
      if (move.action !== 'spin') return 'g_invalid_action';
      state.lastScore = null;
      const round = deckLib ? deckLib.nextLocalDraw(state, 'peachslots:round') : 1;
      const drawCap = deckLib ? deckLib.effectiveTierForRound(cap, round, state) : cap;
      const tier = pick(levels.slice(0, levels.indexOf(drawCap) + 1), random);
      const words = activeDeck[tier].map((column, colIdx) => deckLib
        ? deckLib.pick(column, { state, namespace: 'peachslots:' + tier + ':' + colIdx, random })
        : pick(column, random));
      const special = random() < 0.4 ? pick(Object.keys(specials), random) : null;
      const partner = next(state, seat);
      state.task = { words, tier, special, partner, actor: seat, used: false };
      if (special === 'swap') {
        const alternate = next(state, partner);
        state.task.swap = alternate === seat ? { actor: partner, partner: seat } : { actor: seat, partner: alternate };
      }
    } else if (task.swap && move.action === 'confirm_swap') {
      Object.assign(task, task.swap);
      delete task.swap;
    } else if (task.swap && move.action !== 'skip') {
      return 'g_invalid_action';
    } else if (move.action === 'wild' || move.action === 'hold') {
      const col = move.column;
      if (task.used || move.action !== task.special || !Number.isInteger(col) || col < 0 || col > 2) return 'g_invalid_action';
      const columns = activeDeck[task.tier];
      if (move.action === 'wild') {
        if (!columns[col].includes(move.word) || move.word === task.words[col]) return 'g_invalid_action';
        task.words[col] = move.word;
      } else {
        columns.forEach((items, i) => {
          if (i !== col) task.words[i] = pick(items.filter(word => word !== task.words[i]), random);
        });
      }
      task.used = true;
    } else if (move.action === 'complete' || move.action === 'skip') {
      if (move.action === 'complete') {
        const gain = pointsFor(task);
        const before = state.scores[seat];
        state.scores[seat] = Math.min(WIN_SCORE, before + gain);
        state.lastScore = {
          seat,
          action: 'complete',
          delta: state.scores[seat] - before,
          planned: gain,
          total: state.scores[seat],
          double: task.special === 'double',
        };
        if (state.scores[seat] === WIN_SCORE) state.winner = seat;
      } else {
        state.lastScore = {
          seat: state.currentPlayer,
          by: seat,
          action: 'skip',
          delta: 0,
          planned: 0,
          total: state.scores[state.currentPlayer],
          double: false,
        };
      }
      state.task = null;
      if (state.winner === null) state.currentPlayer = next(state, state.currentPlayer);
    } else return 'g_invalid_action';
    state.revision++;
    return null;
  }

  return {
    levels, WIN_SCORE, BASE_POINTS, DOUBLE_POINTS, pointsFor,
    specials, specialLabel, filterDeck, createState, initGame, handleMove, participates, limit, leave
  };
})();
if (typeof module === 'object') module.exports = PeachSlots;
