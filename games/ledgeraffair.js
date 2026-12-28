'use strict';

const { randomInt } = require('node:crypto');
const PartyMode = require('../public/js/party-mode');
const PartyDeck = require('../public/js/party-deck');
const cards = require('./ledgeraffair-words');
const roles = ['ANCHOR', 'CONFIDANT', 'AUDITOR', 'WILDCARD'];
const invalid = 'g_invalid_action';

function createState() {
  return { phase: 'LOBBY_READY', revision: randomInt(2 ** 32), players: [], ledger: [],
    privateBySeat: [], frozenBy: null, winner: null, currentPlayer: -1 };
}

function initGame(state, count) {
  const level = state._options?.level ?? 1;
  if (![2, 3, 4].includes(count) || ![1, 2, 3].includes(level)) throw new RangeError('人数或等级无效');
  const mode = state._mode || state._options?.mode || 'swap';
  const levelCards = cards.filter(card => card.level === level);
  const pool = PartyMode.filterList(levelCards, mode, card => card.text);
  const icebreakerPool = PartyMode.filterList(cards.filter(card => card.level === 1), mode, card => card.text);
  Object.assign(state, createState(), {
    _mode: mode,
    shared: state._options?.shared === true, level, round: 0, totalRounds: count === 2 ? 4 : 6,
    players: Array.from({ length: count }, (_, seat) => ({
      seat, role: roles[seat], score: 0, balance: 0, submitted: false
    })),
    pool,
    icebreakerPool,
    deck: pool.slice(), winners: [], notice: ''
  });
  enter(state, 'SETUP');
}

function enter(state, phase) {
  state.phase = phase;
  for (const player of state.players) {
    player.submitted = phase === 'BLIND_CALL' && state.privateBySeat[player.seat].draft === 'skip';
  }
  state.currentPlayer = state.players.findIndex(p => !p.submitted);
  state.handoff = state.shared;
}

function deal(state) {
  const count = state.players.length;
  const nextRoundNum = state.round + 1;
  const useIcebreaker = PartyDeck.isIcebreakerRound(state, nextRoundNum) && state.icebreakerPool?.length;
  state.privateBySeat = state.players.map(player => {
    player.role = roles[(player.seat - state.round % count + count) % count];
    if (useIcebreaker) {
      const card = PartyDeck.pick(state.icebreakerPool, {
        state,
        namespace: 'ledgeraffair',
        keyOf: c => c.id || c.text,
        tierOf: c => c.level,
        round: nextRoundNum,
        randomInt,
      });
      return { card };
    }
    if (!state.deck.length && state.pool?.length) state.deck = state.pool.slice();
    const picked = PartyDeck.pick(state.deck, {
      state,
      namespace: 'ledgeraffair',
      keyOf: c => c.id || c.text,
      randomInt,
    });
    const idx = state.deck.indexOf(picked);
    return { card: idx >= 0 ? state.deck.splice(idx, 1)[0] : state.deck.splice(randomInt(state.deck.length), 1)[0] };
  });
  state.round++;
  enter(state, 'LEDGER_DRAFT');
}

function settle(state) {
  const entries = state.players.map(player => {
    const { draft, call } = state.privateBySeat[player.seat];
    const skipped = draft === 'skip' || call === 'skip';
    const others = state.privateBySeat.filter((entry, i) =>
      i !== player.seat && entry.draft !== 'skip' && entry.call !== 'skip');
    let points = 0;
    let delta = 0;
    if (!skipped) {
      const sharedDraft = others.some(entry => entry.draft === draft);
      const hit = call === 'admit' || (call === 'hedge' ? sharedDraft : others.length > 0 && !sharedDraft);
      points = hit ? (call === 'admit' ? 1 : 2) : 0;
      delta = hit ? points : -1;
    }
    player.score += points;
    player.balance += delta;
    return { seat: player.seat, role: player.role, draft: skipped ? null : draft,
      call: skipped ? 'skip' : call, points, delta, balance: player.balance };
  });
  state.ledger.push({ round: state.round, entries });
  state.privateBySeat = [];
  state.phase = 'REVEAL_SETTLE';
  state.handoff = false;
  state.currentPlayer = state.players.findIndex(p => p.role === 'ANCHOR');
}

function finish(state, notice) {
  const best = Math.max(...state.players.map(p => p.score));
  const winners = state.players.filter(p => p.score === best).map(p => p.seat);
  Object.assign(state, { phase: 'MATCH_END', notice, winners, winner: winners[0],
    frozenBy: null, privateBySeat: [], deck: [], currentPlayer: -1, handoff: false });
}

function submit(state, actor, action) {
  const player = state.players[actor];
  if (player.submitted) return false;
  switch (state.phase) {
    case 'SETUP':
      if (action !== 'agree') return false;
      break;
    case 'LEDGER_DRAFT':
      if (!['open', 'secret', 'skip'].includes(action)) return false;
      state.privateBySeat[actor].draft = action;
      break;
    case 'BLIND_CALL':
      if (!['admit', 'hedge', 'expose', 'skip'].includes(action)) return false;
      state.privateBySeat[actor].call = action;
      break;
    default: return false;
  }
  player.submitted = true;
  state.currentPlayer = state.players.findIndex(p => !p.submitted);
  if (state.currentPlayer >= 0) {
    state.handoff = state.shared;
  } else if (state.phase === 'SETUP') {
    deal(state);
  } else {
    if (state.phase === 'LEDGER_DRAFT') enter(state, 'BLIND_CALL');
    if (state.currentPlayer < 0) settle(state);
  }
  return true;
}

function handleMove(move, state, seat) {
  if (!Number.isInteger(seat) || !state.players[seat] || (state.shared && seat !== 0) ||
      state.phase === 'MATCH_END' || move?.revision !== state.revision ||
      Object.keys(move).some(key => !['action', 'revision'].includes(key))) return invalid;
  const actor = state.shared ? state.currentPlayer : seat;
  const { action } = move;
  const phase = state.phase;
  if (state.frozenBy !== null) {
    if (actor !== state.frozenBy) return invalid;
    if (action === 'end') finish(state, '已安全结束');
    else if (action === 'resume') {
      state.frozenBy = null;
      state.handoff = state.shared && phase !== 'REVEAL_SETTLE';
    } else return invalid;
  } else if (action === 'freeze') {
    state.frozenBy = actor;
  } else if (state.handoff) {
    if (action !== 'accept') return invalid;
    state.handoff = false;
  } else if (phase === 'REVEAL_SETTLE') {
    if (action !== 'next' || state.players[actor].role !== 'ANCHOR') return invalid;
    if (state.round === state.totalRounds) finish(state, '全部回合已结清');
    else deal(state);
  } else if (!submit(state, actor, action)) return invalid;
  // Online seats submit concurrently against one phase revision. submitted guards replays.
  if (state.shared || phase !== state.phase || action === 'freeze' || action === 'resume') state.revision++;
  return null;
}

function playerView(state, seat) {
  const { phase, revision, round, totalRounds, players, ledger, shared, level, handoff,
    currentPlayer, frozenBy, winners, winner, notice } = state;
  const actor = shared ? currentPlayer : seat;
  const visible = Number.isInteger(seat) && (!shared || seat === 0) && !handoff &&
    frozenBy === null && players[actor] && !players[actor].submitted;
  // A skipped draft is already submitted at the start of the call. Hide both
  // submission status and turn order so neither can identify that seat.
  const blind = !shared && phase === 'BLIND_CALL';
  // Only settled ledger entries publish roles. Keep the roster safe for handoffs.
  const roster = players.map(({ seat: index, balance, score, submitted }) => ({
    seat: index, balance, score, ...(!blind || index === seat ? { submitted } : {})
  }));
  const mine = visible ? { role: players[actor].role, ...state.privateBySeat[actor] } : null;
  return { phase, revision, round, totalRounds, players: roster, ledger, shared, level, handoff,
    mode: state._mode || 'swap',
    currentPlayer: blind ? -1 : currentPlayer, frozenBy, winners, winner, notice,
    mine };
}

function allows(room, ws, type, data) {
  if (!room.players.has(ws)) return false;
  if (type === 'create_room' || type === 'join_room') return true;
  if (room.phase === 'playing') {
    return type === 'game_move' ||
      (type === 'return_to_room' && room.state.phase === 'MATCH_END' && ws === room.hostWS);
  }
  if (type === 'set_option') {
    return ws === room.hostWS && ((data?.key === 'level' && [1, 2, 3].includes(data.value)) ||
      (room.options.shared && data?.key === 'count' && [2, 3, 4].includes(data.value)));
  }
  if (type === 'start_game') return ws === room.hostWS && [...room.players.values()].every(p => !p.disconnectedAt);
  return ['player_ready', 'kick_player', 'set_name'].includes(type);
}

module.exports = {
  name: 'ledgeraffair', minPlayers: 2, maxPlayers: 4, cards,
  createState, initGame, handleMove, playerView, allows,
  getCurrentActor(state) {
    if (state.currentPlayer < 0) return -1;
    return state.shared ? 0 : state.frozenBy ?? state.currentPlayer;
  },
  getPendingActors(state) {
    if (state.phase === 'LOBBY_READY' || state.phase === 'MATCH_END') return [];
    if (state.shared) return [0];
    if (state.frozenBy !== null) return [state.frozenBy];
    if (state.phase === 'REVEAL_SETTLE') return [state.currentPlayer];
    return state.players.filter(p => p.submitted === false).map(p => p.seat);
  },
  onPlayerLeft(state) {
    if (state.phase === 'MATCH_END' || state.phase === 'LOBBY_READY') return;
    finish(state, '有玩家离席，本局安全结束');
    state.revision++;
  }
};
