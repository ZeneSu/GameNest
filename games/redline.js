'use strict';

const { randomInt } = require('node:crypto');
const PartyMode = require('../public/js/party-mode');
const PartyDeck = require('../public/js/party-deck');
const cards = require('./lib/redline-words');
const roles = {
  2: ['守线者', '试探者'],
  3: ['核心伴侣', '掩护者', '质询者'],
  4: ['核心伴侣A', '核心伴侣B', '搅局者', '仲裁者']
};
const invalid = 'g_invalid_action';

function createState() {
  return { phase: 'lobby', revision: randomInt(2 ** 32), players: [], round: 0, totalRounds: 6,
    privateBySeat: [], statements: [], currentPlayer: -1, frozenBy: null, winner: null, winners: [] };
}

function initGame(state, count) {
  const level = state._options?.level ?? 1;
  if (![2, 3, 4].includes(count) || ![1, 2, 3].includes(level)) throw new RangeError('人数或等级无效');
  const mode = state._mode || state._options?.mode || 'swap';
  const activeCards = PartyMode.filterList(cards, mode, card => [card.text, card.hint, card.cover]);
  const roleLabels = PartyMode.isCouple(mode) ? PartyMode.coupleRoles(count) : roles[count];
  Object.assign(state, createState(), {
    _mode: mode,
    shared: state._options?.shared === true, level,
    icebreakerPool: activeCards.filter(card => card.level === 1),
    deck: activeCards.filter(card => card.level === level),
    players: roleLabels.map((role, seat) => ({ role, seat, score: 0, points: 0 }))
  });
  enter(state, 'consent');
}

function enter(state, phase) {
  state.phase = phase;
  for (const p of state.players) p.submitted = phase === 'vote' && state.privateBySeat[p.seat].skipped;
  state.currentPlayer = state.players.findIndex(p => !p.submitted);
  state.handoff = state.shared;
}

function deal(state) {
  state.round++;
  const useIcebreaker = PartyDeck.isIcebreakerRound(state, state.round) && state.icebreakerPool?.length;
  if (useIcebreaker) {
    state.card = PartyDeck.pick(state.icebreakerPool, {
      state,
      namespace: 'redline',
      keyOf: c => c.id || c.text,
      tierOf: c => c.level,
      round: state.round,
      randomInt,
    });
  } else {
    const picked = PartyDeck.pick(state.deck, {
      state,
      namespace: 'redline',
      keyOf: c => c.id || c.text,
      randomInt,
    });
    const idx = state.deck.indexOf(picked);
    state.card = idx >= 0 ? state.deck.splice(idx, 1)[0] : state.deck.splice(randomInt(state.deck.length), 1)[0];
  }
  const impostor = randomInt(state.players.length);
  state.privateBySeat = state.players.map(p => ({
    roleSecret: p.seat === impostor ? '伪装者' : '守约者', skipped: false
  }));
  enter(state, 'draft');
}

function publish(state) {
  const authors = state.players.filter(p => !state.privateBySeat[p.seat].skipped).map(p => p.seat);
  if (authors.length < 2) return settle(state);
  // With two authors, eliminating one's own entry would give away the answer.
  if (authors.length === 2) authors.push(null);
  state.statements = [];
  while (authors.length) {
    const seat = authors.splice(randomInt(authors.length), 1)[0];
    state.statements.push({ seat, text: seat === null ? state.card.cover : state.privateBySeat[seat].draft });
  }
  enter(state, 'vote');
}

function settle(state) {
  const entries = state.privateBySeat;
  const impostor = entries.findIndex(e => e.roleSecret === '伪装者' && !e.skipped);
  const target = state.statements.findIndex(s => s.seat === impostor);
  const contested = target >= 0 && entries.filter(e => !e.skipped).length >= 2;
  const caught = contested && entries.some(e => e.voteTarget === target);
  const challenged = entries.some((e, seat) => seat !== impostor && e.voteTarget !== undefined);
  for (const p of state.players) {
    const entry = entries[p.seat];
    const earned = p.seat === impostor ? challenged && !caught : entry.voteTarget === target;
    p.points = contested && !entry.skipped && !entry.skippedVote && earned ? 2 : 0;
    p.score += p.points;
  }
  state.notice = contested ? '伪装供词 ' + (target + 1) + (caught ? ' · 已识破' : challenged ? ' · 未被识破' : ' · 无人指认')
    : '伪装者跳过或参与不足，本轮全员 0 分';
  Object.assign(state, { phase: 'settle', currentPlayer: 0, handoff: false, privateBySeat: [], statements: [], card: null });
}

function finish(state, notice, completed = false) {
  const best = Math.max(...state.players.map(p => p.score));
  const winners = completed ? state.players.filter(p => p.score === best).map(p => p.seat) : [];
  Object.assign(state, { phase: 'ended', notice, winners, winner: winners[0] ?? -1, frozenBy: null,
    privateBySeat: [], statements: [], card: null, deck: [], currentPlayer: -1, handoff: false });
}

function submit(state, actor, move) {
  const player = state.players[actor];
  if (player.submitted) return false;
  const entry = state.privateBySeat[actor];
  if (state.phase === 'consent') {
    if (move.action === 'skip') {
      finish(state, '未达成全员同意，本局结束');
      return true;
    }
    if (move.action !== 'agree') return false;
  } else if (move.action === 'skip') {
    if (state.phase === 'draft') entry.skipped = true;
    else entry.skippedVote = true;
  } else if (state.phase === 'draft') {
    if (move.action !== 'submit' || typeof move.draft !== 'string') return false;
    const draft = move.draft.trim();
    if (!draft || draft.length > 100) return false;
    entry.draft = draft;
  } else if (state.phase === 'vote') {
    const target = move.voteTarget;
    if (move.action !== 'vote' || !Number.isInteger(target) || !state.statements[target] ||
        state.statements[target].seat === actor) return false;
    entry.voteTarget = target;
  } else return false;
  player.submitted = true;
  state.currentPlayer = state.players.findIndex(p => !p.submitted);
  if (state.currentPlayer >= 0) state.handoff = state.shared;
  else if (state.phase === 'consent') deal(state);
  else if (state.phase === 'draft') publish(state);
  else settle(state);
  return true;
}

function handleMove(move, state, seat) {
  if (!Number.isInteger(seat) || !state.players[seat] || (state.shared && seat !== 0) ||
      state.phase === 'ended' || move?.revision !== state.revision) return invalid;
  const actor = state.shared ? state.currentPlayer : seat;
  const { action } = move;
  const phase = state.phase;
  if (phase === 'frozen') {
    if (actor !== state.frozenBy) return invalid;
    if (action === 'end') finish(state, '已安全结束');
    else if (action === 'resume') {
      state.phase = state.previousPhase;
      state.frozenBy = null;
      state.handoff = state.shared && state.phase !== 'settle';
    } else return invalid;
  } else if (action === 'freeze') {
    state.previousPhase = phase;
    state.phase = 'frozen';
    state.frozenBy = actor;
  } else if (state.handoff) {
    if (action !== 'accept') return invalid;
    state.handoff = false;
  } else if (phase === 'settle') {
    if (action !== 'next' || actor !== state.currentPlayer) return invalid;
    if (state.round === state.totalRounds) finish(state, '六回合结束', true);
    else deal(state);
  } else if (!submit(state, actor, move)) return invalid;
  // Online players can submit simultaneously against the same phase revision.
  if (state.shared || phase !== state.phase) state.revision++;
  return null;
}

function playerView(state, seat) {
  const { phase, revision, round, totalRounds, shared, level, handoff, frozenBy, winner, winners, notice } = state;
  const actor = shared ? state.currentPlayer : seat;
  const viewer = Number.isInteger(seat) && (!shared || seat === 0) && state.players[actor];
  const visible = viewer && !handoff && !viewer.submitted;
  const revealed = phase === 'settle' || (phase === 'ended' && winners.length > 0);
  const players = state.players.map(({ seat, role, score, points, submitted }) => ({
    seat, score, points, ...(revealed ? { role } : {}), ...(viewer && seat === actor ? { submitted } : {})
  }));
  let mine = null;
  if (visible && phase === 'consent') mine = { role: viewer.role };
  if (visible && (phase === 'draft' || phase === 'vote')) {
    mine = { roleSecret: state.privateBySeat[actor].roleSecret,
      text: state.card.text, hint: state.card.hint,
      ownIndex: state.statements.findIndex(s => s.seat === actor) };
  }
  return { phase, revision, round, totalRounds, players, shared, level, handoff, frozenBy, winner, winners,
    notice, mine, currentPlayer: shared || phase === 'settle' ? state.currentPlayer : -1,
    statements: phase === 'vote' && !handoff ? state.statements.map(s => s.text) : [] };
}

function allows(room, ws, type, data) {
  if (!room.players.has(ws)) return false;
  if (type === 'create_room' || type === 'join_room') return true;
  if (room.phase === 'playing') {
    return type === 'game_move' ||
      (type === 'return_to_room' && room.state.phase === 'ended' && ws === room.hostWS);
  }
  if (type === 'set_option') {
    return ws === room.hostWS && ((data?.key === 'level' && [1, 2, 3].includes(data.value)) ||
      (room.options.shared && data?.key === 'count' && [2, 3, 4].includes(data.value)));
  }
  if (type === 'start_game') return ws === room.hostWS && [...room.players.values()].every(p => !p.disconnectedAt);
  return ['player_ready', 'kick_player', 'set_name'].includes(type);
}

module.exports = {
  name: 'redline', minPlayers: 2, maxPlayers: 4, cards,
  createState, initGame, handleMove, playerView, allows,
  getCurrentActor(state) {
    if (state.currentPlayer < 0) return -1;
    return state.shared ? 0 : state.frozenBy ?? state.currentPlayer;
  },
  getPendingActors(state) {
    if (state.phase === 'lobby' || state.phase === 'ended') return [];
    if (state.shared) return [0];
    if (state.frozenBy !== null) return [state.frozenBy];
    if (state.phase === 'settle') return [state.currentPlayer];
    return state.players.filter(p => p.submitted === false).map(p => p.seat);
  },
  onPlayerLeft(state) {
    if (state.phase === 'ended' || state.phase === 'lobby') return;
    finish(state, '有玩家离席，本局安全结束');
    state.revision++;
  }
};
