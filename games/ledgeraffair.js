'use strict';

const { randomInt } = require('node:crypto');
const { SOFT, BOLD, pool } = require('./ledgeraffair-words');

const roles = ['ANCHOR', 'CONFIDANT', 'AUDITOR', 'WILDCARD'];
const invalid = 'g_invalid_action';

function createState() {
  return { phase: 'LOBBY_READY', version: 0, players: [], frozenBy: null, winner: null };
}

function initGame(state, count) {
  if (![2, 3, 4].includes(count)) throw new RangeError('需要 2–4 席');
  const { shared, level = SOFT } = state._options || {};
  if (![SOFT, BOLD].includes(level)) throw new RangeError('无效分级');
  const players = roles.slice(0, count).map(role => ({ role, rapport: 0, tension: 0, active: true }));
  Object.assign(state, {
    phase: 'SETUP', version: state.version + 1, players, shared: shared === true, level,
    round: 1, rounds: count === 2 ? 4 : 6, keeper: 0, suspended: false,
    seq: players.map(() => randomInt(2 ** 32)), startedAt: Date.now(),
    handoff: false, frozenBy: null, winners: [], winner: null, summary: null
  });
}

function active(state) {
  return state.players.flatMap((player, seat) => player.active ? [seat] : []);
}

// Seat 0 opens. Scan clockwise from the previous keeper, wrapping over vacant seats.
function successor(state) {
  const seats = active(state);
  return seats.find(i => i > state.keeper) ?? seats[0];
}

function sample(state, kind, count) {
  const cards = pool(kind, state.level);
  return Array.from({ length: count }, () => cards.splice(randomInt(cards.length), 1)[0]);
}

function draft(state) {
  state.phase = 'LEDGER_DRAFT';
  state.summary = null;
  state.draft = { topics: sample(state, 'topic', 3), notes: sample(state, 'note', 5),
    targets: active(state).filter(i => i !== state.keeper) };
  state.handoff = state.shared;
}

function deal(state, move) {
  const { topics, notes, targets } = state.draft;
  const topic = topics.find(card => card.id === move.topic);
  if (!topic || !move.notes || typeof move.notes !== 'object' || Array.isArray(move.notes) ||
      Object.keys(move.notes).length !== targets.length) return false;
  const assigned = {};
  for (const seat of targets) {
    const note = notes.find(card => card.id === move.notes[seat]);
    if (!note) return false;
    assigned[seat] = note.text;
  }
  Object.assign(state, { phase: 'BLIND_CALL', topic: topic.text, notes: assigned,
    choices: {}, draft: null, handoff: state.shared, aside: sample(state, 'aside', 1)[0].text });
  return true;
}

function pending(state) {
  return active(state).filter(i => i !== state.keeper && !state.choices[i]);
}

function clearPrivate(state) {
  Object.assign(state, { draft: null, topic: null, notes: null, choices: null, aside: null, handoff: false });
}

function settle(state, skipped = false) {
  const totals = { attend: 0, revise: 0, blank: 0 };
  if (!skipped) {
    for (const seat of active(state)) {
      if (seat === state.keeper) continue;
      const choice = state.choices[seat];
      totals[choice]++;
      if (choice === 'blank') continue;
      const track = choice === 'attend' ? 'rapport' : 'tension';
      state.players[seat][track]++;
      state.players[state.keeper][track]++;
    }
  }
  state.summary = { skipped, ...totals, comment: sample(state, 'comment', 1)[0].text };
  state.phase = 'REVEAL_SETTLE';
  clearPrivate(state);
}

function next(state) {
  if (state.round < state.rounds) {
    state.round++;
    state.keeper = successor(state);
    draft(state);
    return;
  }
  const total = i => state.players[i].rapport + state.players[i].tension;
  const seats = active(state);
  const best = Math.max(...seats.map(total));
  state.winners = seats.filter(i => total(i) === best);
  state.winner = state.winners.length === 1 ? state.winners[0] : -1;
  state.phase = 'MATCH_END';
}

function actor(state) {
  return state.phase === 'BLIND_CALL' ? pending(state)[0] : state.keeper;
}

function paused(state) {
  return state.frozenBy !== null || state.suspended;
}

function updateClock(state) {
  if (paused(state)) state.pausedAt ??= Date.now();
  else if (state.pausedAt != null) {
    state.startedAt += Date.now() - state.pausedAt;
    state.pausedAt = null;
  }
}

function advance(state, seat, move) {
  const { action } = move;
  if (state.frozenBy !== null) {
    if (action !== 'resume' || (!state.shared && state.frozenBy !== seat)) return false;
    state.frozenBy = null;
  } else if (action === 'freeze') {
    state.frozenBy = seat;
    if (state.shared && (state.draft || state.notes)) state.handoff = true;
  } else if (state.handoff) {
    if (action !== 'accept') return false;
    state.handoff = false;
  } else if (state.phase === 'BLIND_CALL') {
    if (action !== 'call' || !pending(state).includes(seat) ||
        !['attend', 'revise', 'blank'].includes(move.choice)) return false;
    state.choices[seat] = move.choice;
    if (!pending(state).length) settle(state);
    else state.handoff = state.shared;
  } else if (seat !== state.keeper) return false;
  else if (state.phase === 'SETUP' && action === 'setup') draft(state);
  else if (state.phase === 'LEDGER_DRAFT' && action === 'deal') return deal(state, move);
  else if (state.phase === 'LEDGER_DRAFT' && action === 'skip') settle(state, true);
  else if (state.phase === 'REVEAL_SETTLE' && action === 'next') next(state);
  else return false;
  return true;
}

function handleMove(move, state, seat) {
  if (!Number.isInteger(seat) || !state.players[seat]?.active || state.suspended ||
      state.phase === 'MATCH_END' || (state.shared && seat !== 0) ||
      !move || move.seq !== state.seq[seat]) return invalid;
  const fields = ['action', 'seq'];
  if (move.action === 'deal') fields.push('topic', 'notes');
  if (move.action === 'call') fields.push('choice');
  if (Object.keys(move).some(key => !fields.includes(key))) return invalid;
  if (!advance(state, state.shared ? actor(state) : seat, move)) return invalid;
  updateClock(state);
  // Independent sequences allow simultaneous calls from the same broadcast.
  state.seq[seat]++;
  state.version++;
  return null;
}

function onResume(state) {
  if (!state?.shared || state.handoff || !(state.draft || state.notes)) return;
  state.handoff = true;
  state.seq[0]++;
  state.version++;
}

function syncPresence(state, here) {
  if (!state.players.length || state.phase === 'MATCH_END' || state.shared) return false;
  const suspended = active(state).filter(i => here.has(i)).length < 2;
  if (state.suspended !== suspended) {
    state.suspended = suspended;
    updateClock(state);
    state.version++;
  }
  return true;
}

function onPlayerLeft(state, seat) {
  if (!state.players[seat]?.active || state.phase === 'MATCH_END') return;
  state.players[seat].active = false;
  if (state.frozenBy === seat) state.frozenBy = null;
  if (active(state).length < 2) state.suspended = true;
  else {
    if (seat === state.keeper) state.keeper = successor(state);
    // Void an incomplete deal on permanent departure. Never score a partial ballot.
    if (state.draft || state.notes) {
      clearPrivate(state);
      // A delayed call for the abandoned deal must not count against a new note.
      state.seq = state.seq.map(value => value + 1);
      draft(state);
    }
  }
  updateClock(state);
  state.version++;
}

function playerView(state, seat) {
  const { phase, version, players, shared, level, round, rounds, keeper, frozenBy,
    suspended, handoff, summary, winners, winner } = state;
  const view = { phase, version, players, shared, level, round, rounds, keeper,
    frozenBy, suspended, handoff, summary, winners, winner };
  if (!Number.isInteger(seat) || !players[seat]?.active || (shared && seat !== 0) || phase === 'MATCH_END') return view;
  view.seq = state.seq[seat];
  view.elapsed = (state.pausedAt ?? Date.now()) - state.startedAt;
  if (paused(state)) return view;
  const me = shared ? actor(state) : seat;
  if (handoff) return { ...view, target: me };
  if (phase === 'LEDGER_DRAFT' && me === keeper) view.draftForMe = state.draft;
  if (phase === 'BLIND_CALL') {
    view.topic = state.topic;
    if (me !== keeper) {
      view.mySecretNote = state.notes[me];
      view.myPendingChoice = state.choices[me] ?? null;
      view.aside = state.aside;
    }
  }
  return view;
}

function allows(room, ws, type, data) {
  const info = room.players.get(ws);
  if (!info || info.spectator) return false;
  if (type === 'create_room' || type === 'join_room') return true;
  if (room.phase === 'playing') {
    return type === 'game_move' || (type === 'return_to_room' && ws === room.hostWS &&
      (room.state.phase === 'MATCH_END' || active(room.state).length < 2));
  }
  if (type === 'set_option') {
    return (data?.key === 'level' && [SOFT, BOLD].includes(data.value)) ||
      (room.options.shared && data?.key === 'count' && [2, 3, 4].includes(data.value));
  }
  if (type === 'start_game') return [...room.players.values()].every(p => !p.disconnectedAt);
  return ['player_ready', 'kick_player', 'set_name'].includes(type);
}

module.exports = {
  name: 'ledgeraffair', minPlayers: 2, maxPlayers: 4, usesAbsentSeats: true,
  createState, initGame, handleMove, playerView, syncPresence, onResume, onPlayerLeft, allows,
  getCurrentActor: state => paused(state) ? -1 : state.shared ? 0 : actor(state) ?? -1,
  getPendingActors(state) {
    if (paused(state) || state.phase === 'MATCH_END' || !state.players.length) return [];
    if (state.shared) return [0];
    return state.phase === 'BLIND_CALL' ? pending(state) : [state.keeper];
  }
};
