// Shared by same-device play and the room server. Face numbers are 1–6.
const PoseDice = (() => {
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const tiers = ['light', 'medium', 'heavy'];
  const rounds = 3;

  function createState() {
    return { round: 1, turns: [], left: [], currentPlayer: 0, task: null, revision: 0, winner: null };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), { turns: Array(count).fill(0), left: Array(count).fill(false) });
  }

  function next(state, seat, needsTurn) {
    for (let offset = 1; offset <= state.left.length; offset++) {
      const index = (seat + offset) % state.left.length;
      if (!state.left[index] && (!needsTurn || state.turns[index] < rounds)) return index;
    }
    return -1;
  }

  function advance(state) {
    const nextSeat = next(state, state.currentPlayer, true);
    if (nextSeat < 0 || state.left.filter(left => !left).length < 2) state.winner = -1;
    else {
      state.currentPlayer = nextSeat;
      const activeTurns = state.turns.filter((_, index) => !state.left[index]);
      state.round = 1 + Math.min(...activeTurns);
    }
    state.task = null;
  }

  function leave(state, seat) {
    if (state.winner !== null || state.left[seat] !== false) return;
    state.left[seat] = true;
    if (seat === state.currentPlayer || state.left.filter(left => !left).length < 2) advance(state);
    else if (state.task?.partner === seat) state.task = null;
    state.revision++;
  }

  function limit(state, cap) {
    if (!state.task || tiers.indexOf(state.task.tier) <= tiers.indexOf(cap)) return false;
    state.task = null;
    state.revision++;
    return true;
  }

  function describeTask(tier, faces, deck) {
    if (!deck || !deck[tier]) return {};
    const words = deck[tier].map((column, i) => column[faces[i] - 1]);
    if (faces.includes(6)) return { words, text: null };
    const [action, part, pose, time] = words;
    const interaction = tier === 'light' ? `对着搭档的${part}${action}` : `${action}搭档的${part}`;
    return { words, text: `${pose} · ${interaction} · ${time}` };
  }

  function handleMove(move, state, seat, cap, random = Math.random, deck = null) {
    const task = state.task;
    const partnerSkip = move?.action === 'skip' && seat === task?.partner;
    if (state.winner !== null || state.left[seat] !== false ||
        (seat !== state.currentPlayer && !partnerSkip)) return 'g_not_your_turn';
    if (move?.revision !== state.revision || !tiers.includes(cap)) return 'g_invalid_action';

    if (!task) {
      if (move.action !== 'roll') return 'g_invalid_action';
      const drawCap = deckLib ? deckLib.effectiveTierForRound(cap, state.round || 1, state) : cap;
      const tier = tiers[Math.floor(random() * (tiers.indexOf(drawCap) + 1))];
      const faces = Array.from({ length: 4 }, () => Math.floor(random() * 6) + 1);
      state.task = { tier, faces, partner: next(state, seat, false), ...describeTask(tier, faces, deck) };
    } else if (move.action === 'choose') {
      const { die, face } = move;
      if (!Number.isInteger(die) || task.faces[die] !== 6 ||
          !Number.isInteger(face) || face < 1 || face > 5) return 'g_invalid_action';
      task.faces[die] = face;
      Object.assign(task, describeTask(task.tier, task.faces, deck));
    } else if (move.action === 'skip' || (move.action === 'complete' && !task.faces.includes(6))) {
      state.turns[state.currentPlayer]++;
      advance(state);
    } else return 'g_invalid_action';
    state.revision++;
    return null;
  }

  return { tiers, rounds, createState, initGame, describeTask, handleMove, limit, leave };
})();
if (typeof module === 'object') module.exports = PoseDice;
