const { randomInt } = require('node:crypto');
const rules = require('../public/js/adventure');

const TURN_MS = 60000 * (Number(process.env.GAMENEST_GRACE_SCALE) || 1);
const fields = new Map([
  ['level', ['level', 'map']], ['roll', ['boost']], ['item', []],
  ['choose', ['option']], ['vote', ['voteId', 'target']], ['close-vote', ['voteId']],
  ['completeTask', []], ['skipTask', []], ['redrawTask', []],
  ['complete', []], ['skip', []], ['freeze', []], ['resume', []],
]);
const aliases = { completeTask: 'complete', skipTask: 'skip' };
const receipts = new WeakMap();

function armTurn(state) {
  state.deadline = state.phase === 'playing' && state.frozenBy === null ? Date.now() + TURN_MS : 0;
}

function apply(state, seat, move, isHost) {
  const rolls = state.rolls;
  const from = state.players[seat]?.position;
  const error = rules.handleMove(move, state, seat, randomInt, isHost);
  if (error) return error;
  if (state.rolls !== rolls) {
    state.lastRoll = { seat, from, to: state.players[seat].position, die: state.lastDie, revision: state.revision };
  }
  armTurn(state);
  return null;
}

function handleMove(move, state, seat, isHost = seat === 0) {
  const invalid = 'g_invalid_action';
  const allowed = fields.get(move?.action);
  if (!allowed || !Number.isInteger(seat) || !state.players[seat]) return invalid;
  const { action, clientActionId, revision } = move;
  if (typeof clientActionId !== 'string' || !/^[a-zA-Z0-9_:-]{1,96}$/.test(clientActionId) ||
      !Number.isSafeInteger(revision) ||
      Object.keys(move).some(k => !['action', 'revision', 'clientActionId', ...allowed].includes(k)) ||
      (move.boost !== undefined && typeof move.boost !== 'boolean') ||
      allowed.some(k => typeof move[k] === 'object')) return invalid;

  // A resumed socket keeps its seat. Never cache private snapshots or replay an old board.
  const key = seat + ':' + clientActionId;
  const signature = JSON.stringify([revision, action, ...allowed.map(k => move[k])]);
  const seen = receipts.get(state);
  if (seen.has(key)) return seen.get(key) === signature ? { replay: revision + 1 } : invalid;
  if (revision !== state.revision) return invalid;
  if (action === 'level' && move.level > state.maxLevel) return invalid;
  const error = apply(state, seat, { ...move, action: aliases[action] || action }, isHost);
  if (!error) seen.set(key, signature);
  return error;
}

function onTimeout(state) {
  if (!state.deadline || state.phase !== 'playing' || state.frozenBy !== null) return;
  const actor = state.players[module.exports.getCurrentActor(state)];
  if (state.step === 'vote') {
    rules.expireVote(state);
    armTurn(state);
  } else {
    const move = { revision: state.revision, action: 'roll' };
    if (state.step === 'card') move.action = 'skip';
    if (state.step === 'choice') {
      move.action = 'choose';
      move.option = state.choice.options[0].id;
    }
    apply(state, state.currentPlayer, move);
  }
  state.notice = actor.name + ' 超时托管 · ' + state.notice;
}

module.exports = {
  name: 'adventure',
  minPlayers: 2,
  maxPlayers: 8,
  createState: rules.createState,
  seatsFor: rules.seatsFor,
  initGame(state, count, mode, play, names = state._playerNames) {
    rules.initGame(state, count, mode, play, names);
    receipts.set(state, new Map());
    state.lastRoll = null;
    state.roomFrozen = false;
    state.maxLevel = state._maxLevel ?? 3;
    armTurn(state);
  },
  playerView: rules.playerView,
  handleMove,
  getPhaseDeadline: state => state.deadline,
  onTimeout,
  syncBoundary(state, maxLevel, frozenSeat) {
    if (!['setup', 'playing'].includes(state.phase)) return false;
    const paused = frozenSeat !== null;
    const lower = maxLevel < state.maxLevel;
    if (!lower && paused === !!state.roomFrozen) return false;
    if (paused !== !!state.roomFrozen) {
      state.roomFrozen = paused;
      state.frozenBy = frozenSeat;
    }
    if (lower) {
      state.maxLevel = maxLevel;
      if (state.level > maxLevel) rules.lowerLevel(state, maxLevel, randomInt);
    }
    state.revision++;
    armTurn(state);
    return true;
  },
  getCurrentActor(state) {
    if (state.phase !== 'playing' || state.frozenBy !== null) return -1;
    if (state.step === 'vote' && state.vote) {
      if (state.vote.pair) return state.vote.pair.find(i => state.vote.ballots[i] == null) ?? state.currentPlayer;
      const pending = state.players.findIndex((_, i) => state.vote.ballots[i] == null);
      if (pending >= 0) return state.vote.ballots[state.currentPlayer] == null ? state.currentPlayer : pending;
    }
    return state.currentPlayer;
  },
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    state.phase = 'finished';
    state.notice = '有玩家离席，本局结束';
    state.frozenBy = null;
    state.roomFrozen = false;
    state.step = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.winner = -1;
    armTurn(state);
    state.revision++;
  }
};
