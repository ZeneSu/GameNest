// Shared by same-device play and the room server.
const PartyWheel = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const tiers = ['light', 'medium', 'heavy'];
  const rounds = 3;
  const START_CHIPS = 10;
  const MAX_STAKE = 5;
  const specials = new Set(['chain', 'transfer', 'pass']);
  const BET_GROUPS = {
    talk: { id: 'talk', label: '言语撩心', mult: 2, sectors: ['warm', 'story', 'thanks', 'memory'], hint: '暖场/故事/赞赏/回忆' },
    action: { id: 'action', label: '互动升温', mult: 2, sectors: ['choice', 'mime', 'rhythm', 'voice', 'wish'], hint: '二选一/默演/节奏/耳语/心愿' },
    special: { id: 'special', label: '奇迹格', mult: 4, sectors: ['chain', 'transfer', 'pass'], hint: '连锁/转移/免罚' },
  };

  function pickSector(sectors, random = Math.random) {
    const total = sectors.reduce((sum, sector) => sum + sector.weight, 0);
    let ticket = random() * total;
    return sectors.findIndex(sector => (ticket -= sector.weight) < 0);
  }

  function ensureBetState(state) {
    const count = Array.isArray(state.turns) ? state.turns.length : 0;
    if (!Array.isArray(state.chips) || state.chips.length !== count) {
      state.chips = Array(count).fill(START_CHIPS);
    }
    if (!state.bets || typeof state.bets !== 'object' || Array.isArray(state.bets)) {
      state.bets = {};
    }
    if (!Array.isArray(state.lastBetResults)) {
      state.lastBetResults = [];
    }
  }

  function betMatches(target, sectorId) {
    if (typeof target !== 'string') return false;
    if (Object.hasOwn(BET_GROUPS, target)) return BET_GROUPS[target].sectors.includes(sectorId);
    if (target.startsWith('sector:')) return target.slice(7) === sectorId;
    return false;
  }

  function parseBet(raw, seat, state, deck) {
    if (!raw || raw.target === 'none' || raw.stake === 0) return { clear: true };
    const target = raw.target;
    let mult = 0;
    let label = '';
    if (Object.hasOwn(BET_GROUPS, target)) {
      mult = BET_GROUPS[target].mult;
      label = BET_GROUPS[target].label;
    } else if (typeof target === 'string' && target.startsWith('sector:')) {
      const sectorId = target.slice(7);
      const found = deck?.sectors?.find(s => s.id === sectorId);
      if (!found) return null;
      mult = 6;
      label = '独押·' + found.label;
    } else {
      return null;
    }
    const maxAllowed = Math.min(MAX_STAKE, state.chips[seat] || 0);
    if (!Number.isInteger(raw.stake) || raw.stake < 1 || raw.stake > maxAllowed) return null;
    return { target, stake: raw.stake, mult, label };
  }

  function createState() {
    return {
      turns: [], left: [], chips: [], bets: {}, lastBetResults: [],
      currentPlayer: 0, task: null, sector: null,
      angle: 0, prevAngle: 0,
      tier: tiers[0], bags: {},
      revision: 0, spins: 0, bonus: false, canChain: false, winner: null,
    };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), {
      turns: Array(count).fill(0),
      left: Array(count).fill(false),
      chips: Array(count).fill(START_CHIPS),
    });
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
    state.bets = {};
    state.lastBetResults = [];
    state.canChain = state.bonus = false;
  }

  function leave(state, seat) {
    if (state.winner !== null || state.left[seat] !== false) return;
    ensureBetState(state);
    state.left[seat] = true;
    delete state.bets[seat];
    if (seat === state.currentPlayer || state.left.filter(left => !left).length < 2) advance(state);
    else if (state.task?.actor === seat || state.task?.partner === seat) state.task = null;
    state.revision++;
  }

  function limit(state, cap) {
    if (!tiers.includes(cap) || tiers.indexOf(state.tier ?? state.task?.tier) <= tiers.indexOf(cap)) return false;
    state.tier = cap;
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

  function settleBets(state, landedId, sectors) {
    const results = [];
    for (const [seatKey, bet] of Object.entries(state.bets)) {
      const betSeat = Number(seatKey);
      if (!Number.isInteger(betSeat) || state.left[betSeat] !== false) continue;
      const stake = Math.min(bet.stake, state.chips[betSeat] || 0);
      if (stake <= 0) continue;
      // A tier change can make a previously placed side bet impossible.
      if (!sectors.some(sector => betMatches(bet.target, sector.id))) {
        results.push({ seat: betSeat, label: bet.label, voided: true, delta: 0 });
        continue;
      }
      const won = betMatches(bet.target, landedId);
      const delta = won ? stake * (bet.mult - 1) : -stake;
      state.chips[betSeat] = Math.max(0, state.chips[betSeat] + delta);
      results.push({
        seat: betSeat,
        target: bet.target,
        label: bet.label,
        stake,
        mult: bet.mult,
        won,
        delta,
        chips: state.chips[betSeat],
      });
    }
    state.lastBetResults = results;
    state.bets = {};
    return results;
  }

  // Shuffle lazily: choose among sectors still represented in the bag, then
  // remove one random matching card. Special sectors share the same inventory.
  function draw(state, deck, random) {
    const previousTask = state.task;
    const round = previousTask ? state.spins : state.spins + 1;
    if (deckLib) state.tier = deckLib.effectiveTierForRound(state.tier, round, state);
    const { tier, currentPlayer } = state;
    const bag = state.bags[tier] ??= { remaining: [], last: null };
    if (!bag.remaining.length) {
      const tasks = modeLib && modeLib.isCouple(state._mode)
        ? modeLib.filterList(deck.tasks, state._mode, card => card.text)
        : deck.tasks;
      bag.remaining = tasks.filter(card => card.tier === tier).map(card => card.id);
    }
    const available = deck.tasks.filter(card => bag.remaining.includes(card.id) &&
      (bag.remaining.length === 1 || card.id !== bag.last));
    const sectors = deck.sectors.filter(({ id }) => specials.has(id) ||
      available.some(card => card.tags.includes(id)));
    const sector = sectors[pickSector(sectors, random)];
    state.sector = deck.sectors.indexOf(sector);
    const special = specials.has(sector.id) ? sector.id : null;
    const matches = special ? available : available.filter(card => card.tags.includes(sector.id));
    const card = deckLib
      ? deckLib.pick(matches, { state, namespace: 'partywheel', keyOf: card => card.id, round, random })
      : matches[Math.floor(random() * matches.length)];
    bag.remaining.splice(bag.remaining.indexOf(card.id), 1);
    bag.last = card.id;
    const neighbor = next(state, false);
    const betMissed = state.task?.betMissed ?? false;
    // Free redraw replaces the task/landing sector, not the settled spin.
    // A legacy task without its original sector cannot reconstruct that result.
    state.task = { id: card.id, tier, text: card.text, special, actor: currentPlayer, partner: neighbor, betMissed,
      originalSector: previousTask ? (previousTask.originalSector ?? null) : state.sector, redrawn: !!previousTask };
    if (special === 'transfer') state.task.pendingTransfer = true;
    state.spins = round;
    const prev = Number.isFinite(state.angle) ? state.angle : 0;
    const target = (360 - state.sector * 30) % 360;
    const currentMod = ((prev % 360) + 360) % 360;
    const delta = (target - currentMod + 360) % 360;
    state.prevAngle = prev;
    state.angle = prev + 1080 + delta;
    return sectors;
  }

  function handleMove(move, state, seat, deck, cap, random = Math.random) {
    if (state.winner !== null || state.left[seat] !== false) return 'g_not_your_turn';
    if (move?.revision !== state.revision || !tiers.includes(cap)) return 'g_invalid_action';
    ensureBetState(state);
    state.tier ??= state.task?.tier ?? tiers[0];
    state.bags ??= {};
    if (tiers.indexOf(state.tier) > tiers.indexOf(cap)) return 'g_invalid_action';
    const { task, currentPlayer } = state;
    if (!task) {
      if (move.action === 'bet') {
        const parsed = parseBet(move, seat, state, deck);
        if (!parsed) return 'g_invalid_action';
        if (parsed.clear) delete state.bets[seat];
        else state.bets[seat] = parsed;
        return null;
      }
      if (seat !== currentPlayer) return 'g_not_your_turn';
      if (move.action === 'set_tier') {
        if (!tiers.includes(move.tier) || tiers.indexOf(move.tier) > tiers.indexOf(cap)) return 'g_invalid_action';
        state.tier = move.tier;
      } else if (state.canChain && move.action === 'pass_bonus') finishTurn(state);
      else if (move.action === 'spin') {
        if (move.bet !== undefined) {
          const parsed = parseBet(move.bet, seat, state, deck);
          if (!parsed) return 'g_invalid_action';
          if (parsed.clear) delete state.bets[seat];
          else state.bets[seat] = parsed;
        }
        state.bonus ||= state.canChain;
        state.canChain = false;
        const sectors = draw(state, deck, random);
        const results = settleBets(state, deck.sectors[state.sector].id, sectors);
        state.task.betMissed = results.some(result => result.seat === seat && result.won === false);
      } else return 'g_invalid_action';
    } else if (move.action === 'redraw' && canSkip(state, seat)) {
      state.tier = tiers[Math.max(0, tiers.indexOf(state.tier) - 1)];
      draw(state, deck, random);
    } else if (move.action === 'skip' && canSkip(state, seat)) {
      if (task.special !== 'pass') state.chips[seat] = Math.max(0, state.chips[seat] - 1);
      finishTurn(state);
    } else if (move.action === 'set_tier' || move.action === 'redraw') {
      return 'g_not_your_turn';
    } else if (task.pendingTransfer) {
      if (seat !== currentPlayer || !['confirm_transfer', 'cancel_transfer'].includes(move.action)) return 'g_invalid_action';
      if (move.action === 'confirm_transfer') [task.actor, task.partner] = [task.partner, task.actor];
      delete task.pendingTransfer;
    } else if (move.action === 'complete' && seat === task.actor) {
      state.chips[task.actor] += task.betMissed ? 2 : 1;
      if (task.special === 'chain' && !state.bonus) {
        state.task = null;
        state.lastBetResults = [];
        state.canChain = true;
      } else finishTurn(state);
    } else return 'g_not_your_turn';
    state.revision++;
    return null;
  }

  return { tiers, rounds, START_CHIPS, MAX_STAKE, BET_GROUPS, betMatches, createState, initGame, pickSector, handleMove, canSkip, limit, leave };
})();
if (typeof module === 'object') module.exports = PartyWheel;
