// Shared by same-device play and the room server.
const PartyWheel = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const tiers = ['light', 'medium', 'heavy'];
  const rounds = 3;
  const specials = new Set(['chain', 'transfer', 'pass']);

  function pickSector(sectors, random = Math.random) {
    const total = sectors.reduce((sum, sector) => sum + sector.weight, 0);
    let ticket = random() * total;
    return sectors.findIndex(sector => (ticket -= sector.weight) < 0);
  }

  function createState() {
    return {
      turns: [], left: [], currentPlayer: 0, task: null, sector: null,
      angle: 0, prevAngle: 0,
      revision: 0, spins: 0, bonus: false, canChain: false, winner: null,
    };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), { turns: Array(count).fill(0), left: Array(count).fill(false) });
  }

  function next(state, needsTurn) {
    for (let offset = 1; offset <= state.left.length; offset++) {
      const index = (state.currentPlayer + offset) % state.left.length;
      if (!state.left[index] && (!needsTurn || state.turns[index] < rounds)) return index;
    }
    return -1;
  }

  function advance(state) {
    const nextSeat = next(state, true);
    if (nextSeat < 0 || state.left.filter(left => !left).length < 2) state.winner = -1;
    else state.currentPlayer = nextSeat;
    state.task = null;
    state.canChain = state.bonus = false;
  }

  function leave(state, seat) {
    if (state.winner !== null || state.left[seat] !== false) return;
    state.left[seat] = true;
    if (seat === state.currentPlayer || state.left.filter(left => !left).length < 2) advance(state);
    else if (state.task?.actor === seat || state.task?.partner === seat) state.task = null;
    state.revision++;
  }

  function limit(state, cap) {
    if (!state.task || tiers.indexOf(state.task.tier) <= tiers.indexOf(cap)) return false;
    state.task = null;
    state.revision++;
    return true;
  }

  function canSkip(state, seat) {
    return !!state.task && (seat === state.task.actor || seat === state.task.partner);
  }

  function finishTurn(state) {
    state.turns[state.currentPlayer]++;
    advance(state);
  }

  function handleMove(move, state, seat, deck, cap, random = Math.random) {
    if (state.winner !== null || state.left[seat] !== false) return 'g_not_your_turn';
    if (move?.revision !== state.revision || !tiers.includes(cap)) return 'g_invalid_action';
    const { task, currentPlayer } = state;
    if (!task) {
      if (seat !== currentPlayer) return 'g_not_your_turn';
      if (state.canChain && move.action === 'pass_bonus') finishTurn(state);
      else if (move.action === 'spin') {
        state.bonus ||= state.canChain;
        state.canChain = false;
        state.sector = pickSector(deck.sectors, random);
        const prev = Number.isFinite(state.angle) ? state.angle : 0;
        const target = (360 - state.sector * 30) % 360;
        const currentMod = ((prev % 360) + 360) % 360;
        const delta = (target - currentMod + 360) % 360;
        state.prevAngle = prev;
        state.angle = prev + 1080 + delta;
        const id = deck.sectors[state.sector].id;
        const special = specials.has(id) ? id : null;
        const cleanTasks = modeLib && modeLib.isCouple(state._mode)
          ? modeLib.filterList(deck.tasks, state._mode, card => card.text)
          : deck.tasks;
        const matches = cleanTasks.filter(card => tiers.indexOf(card.tier) <= tiers.indexOf(cap) &&
          (special || card.tags.includes(id)));
        const card = matches[Math.floor(random() * matches.length)];
        const neighbor = next(state, false);
        state.task = { id: card.id, tier: card.tier, text: card.text, special, actor: seat, partner: neighbor };
        if (special === 'transfer') state.task.pendingTransfer = true;
        state.spins++;
      } else return 'g_invalid_action';
    } else if (move.action === 'skip' && canSkip(state, seat)) {
      finishTurn(state);
    } else if (task.pendingTransfer) {
      if (seat !== currentPlayer || !['confirm_transfer', 'cancel_transfer'].includes(move.action)) return 'g_invalid_action';
      if (move.action === 'confirm_transfer') [task.actor, task.partner] = [task.partner, task.actor];
      delete task.pendingTransfer;
    } else if (move.action === 'complete' && seat === task.actor) {
      if (task.special === 'chain' && !state.bonus) {
        state.task = null;
        state.canChain = true;
      } else finishTurn(state);
    } else return 'g_not_your_turn';
    state.revision++;
    return null;
  }

  return { tiers, rounds, createState, initGame, pickSector, handleMove, canSkip, limit, leave };
})();
if (typeof module === 'object') module.exports = PartyWheel;
