'use strict';

const { randomInt } = require('node:crypto');
const PartyMode = require('../public/js/party-mode');
const rules = require('./lib/mooncourt-rules');
const { deck } = require('./lib/mooncourt-deck');
const invalid = 'g_invalid_action';
const random = () => randomInt(2 ** 32) / 2 ** 32;

function capacity(mode) {
  return PartyMode.isCouple(mode) ? 2 : rules.MAX_PLAYERS;
}

function createState() {
  return { phase: 'lobby', revision: randomInt(2 ** 40), players: [], winner: null };
}

function initGame(state, count) {
  const options = state._options || {};
  const mode = PartyMode.normalize(state._mode || options.mode);
  if (!Number.isInteger(count) || count < rules.MIN_PLAYERS || count > capacity(mode)) throw new RangeError('人数无效');
  Object.assign(state, createState(), {
    phase: 'setup', mode, shared: options.shared === true, level: options.level ?? 2,
    autoDraw: options.autoDraw !== false, round: 1, chapter: 1, dealer: 0, king: null,
    history: [], used: [], bag: [], hand: [], card: null, cast: null, revealed: 0,
    players: Array.from({ length: count }, (_, id) => ({ id, name: (id + 1) + '号', avatar: id % 9, sex: 'any' })),
    currentPlayer: 0, frozenBy: null
  });
}

function setup(state, profiles) {
  if (!Array.isArray(profiles) || profiles.length !== (state.shared ? state.players.length : 1)) return false;
  const players = state.players.slice();
  for (const [index, profile] of profiles.entries()) {
    const id = state.shared ? index : state.currentPlayer;
    if (!profile || !Number.isInteger(profile.avatar) || profile.avatar < 0 || profile.avatar > 8 ||
        !['any', 'm', 'f'].includes(profile.sex) || typeof profile.name !== 'string') return false;
    const name = profile.name.trim() || players[id].name;
    if (name.length > 12 || /[{}<>]/.test(name) || (PartyMode.isCouple(state.mode) && PartyMode.hasBlacklistedWord(name))) return false;
    players[id] = { id, name, avatar: profile.avatar, sex: profile.sex };
  }
  if (new Set(players.map(p => p.name)).size !== players.length) return false;
  state.players = players;
  if (state.shared || ++state.currentPlayer === players.length) {
    state.currentPlayer = 0;
    state.phase = 'waiting';
    state.library = PartyMode.filterList(deck, state.mode).filter(card =>
      card.tier <= state.level && rules.assignCast(card, players));
  }
  return true;
}

function pick(state) {
  const previous = new Set(state.hand.map(card => card.id));
  const alternatives = state.library.filter(card => !previous.has(card.id));
  const library = alternatives.length >= 3 ? alternatives : state.library;
  const pool = rules.cardsForTable(library, state.players, state.level, state.used);
  state.hand = rules.drawHand(pool, {
    chapter: state.chapter, count: 3, used: [], random
  });
  state.phase = 'pick';
  state.card = null;
}

const customModes = ['roles', 'opposite', 'rest', 'all'];

function customTemplate(mode) {
  if (!customModes.includes(mode)) return null;
  const roles = [];
  if (mode !== 'all') roles.push({ label: '主角', sex: 'any' });
  if (mode === 'roles' || mode === 'opposite') {
    roles.push({ label: '搭档', sex: 'any', relation: mode === 'opposite' ? 'opposite' : undefined });
  }
  return { id: 'custom', tier: 1, mode, minPlayers: 2, roles };
}

function customCard(move) {
  const template = customTemplate(move.mode);
  if (!template || typeof move.title !== 'string' || typeof move.text !== 'string') return null;
  const card = { ...template, title: move.title.trim(), text: move.text.trim() };
  return rules.validateCustomCard(card) ? null : card;
}

function visibleCast(state) {
  const keys = rules.roleKeys(state.card).slice(0, state.revealed);
  return Object.fromEntries(keys.map(key => [key, state.cast[key]]));
}

function settle(state, completed) {
  const published = ['ready', 'drawing', 'reveal'].includes(state.phase);
  const result = { round: state.round, king: state.king, completed };
  if (published) {
    result.title = state.card.title;
    result.text = rules.renderCardText(state.card, visibleCast(state));
    if (state.card.id !== 'custom' && !state.used.includes(state.card.id)) state.used.push(state.card.id);
  }
  state.history = [...state.history.slice(-199), result];
  state.round++;
  state.chapter = rules.chapterForRound(state.round);
  Object.assign(state, { phase: 'waiting', dealer: state.king, currentPlayer: state.king,
    king: null, hiddenPhase: null, hand: [], card: null, cast: null, revealed: 0 });
}

function finish(state, endReason = null) {
  Object.assign(state, { phase: 'ended', currentPlayer: -1, winner: -1, frozenBy: null, endReason,
    hand: [], card: null, cast: null, bag: [], library: [] });
}

// Animation deadlines belong to the room. A replaced table or paused round invalidates the callback.
function delay(state) {
  if (state.frozenBy !== null) return 0;
  if (state.phase === 'dealing') return 1800 + 180 * state.players.length;
  if (state.phase === 'revealing') return 1300;
  if (state.phase === 'drawing') return 1250;
  return 0;
}

function advance(state) {
  if (!delay(state)) return;
  if (state.phase === 'dealing') {
    state.king = state.bag.pop();
    state.phase = 'revealing';
  } else if (state.phase === 'revealing') {
    state.currentPlayer = state.king;
    if ([5, 9].includes(state.round)) state.phase = 'ceremony';
    else if (state.shared) state.phase = 'handoff';
    else pick(state);
  } else if (++state.revealed === rules.roleKeys(state.card).length) {
    state.phase = 'reveal';
  }
  state.revision++;
}

function act(state, move) {
  const { action } = move;
  if (state.phase === 'setup') return action === 'setup' && setup(state, move.profiles);
  if (state.phase === 'waiting') {
    if (action !== 'deal') return false;
    if (!state.bag.length) state.bag = rules.refillBag(state.players.map(p => p.id), state.round === 1 ? null : state.dealer, random);
    state.phase = 'dealing';
    state.currentPlayer = -1;
  } else if (['ceremony', 'handoff'].includes(state.phase) && action === 'accept') {
    if (state.hiddenPhase) {
      state.phase = state.hiddenPhase;
      state.hiddenPhase = null;
    } else pick(state);
  } else if (action === 'skip' && state.king !== null) {
    settle(state, false);
  } else if (state.phase === 'pick' && action === 'refresh') {
    pick(state);
  } else if (state.phase === 'pick' && ['choose', 'library', 'custom'].includes(action)) {
    const pool = action === 'choose' ? state.hand : state.library;
    const card = action === 'custom' ? customCard(move) : pool.find(c => c.id === move.id);
    if (!card || !PartyMode.filterList([card], state.mode).length || !rules.assignCast(card, state.players)) return false;
    state.card = card;
    state.phase = 'confirm';
  } else if (state.phase === 'confirm' && action === 'back') {
    state.card = null;
    state.phase = 'pick';
  } else if (state.phase === 'confirm' && action === 'publish') {
    state.cast = rules.assignCast(state.card, state.players, random);
    state.hand = [];
    state.phase = state.autoDraw ? 'drawing' : 'ready';
  } else if (state.phase === 'ready' && action === 'draw') {
    state.phase = 'drawing';
  } else if (state.phase === 'reveal' && action === 'complete') {
    settle(state, true);
  } else return false;
  return true;
}

function member(state, seat) {
  return Number.isInteger(seat) && seat >= 0 && seat < (state.shared ? 1 : state.players.length);
}

function getCurrentActor(state) {
  if (state.frozenBy != null) return state.frozenBy;
  if (state.currentPlayer == null || state.currentPlayer < 0) return -1;
  return state.shared ? 0 : state.currentPlayer;
}

function conceal(state) {
  if (state?.shared && ['pick', 'confirm'].includes(state.phase)) {
    state.hiddenPhase = state.phase;
    state.phase = 'handoff';
    state.revision++;
  }
}

function handleMove(move, state, seat) {
  if (!member(state, seat) || move?.revision !== state.revision || ['lobby', 'ended'].includes(state.phase)) return invalid;
  if (state.frozenBy !== null) {
    if (seat !== state.frozenBy || !['resume', 'end'].includes(move.action)) return invalid;
    state.frozenBy = null;
    if (move.action === 'end') finish(state);
  } else if (move.action === 'freeze') {
    conceal(state);
    state.frozenBy = seat;
  } else if (move.action === 'end' && state.phase === 'waiting' && seat === 0) {
    finish(state);
  } else if (getCurrentActor(state) !== seat || !act(state, move)) return invalid;
  state.revision++;
  return null;
}

function playerView(state, seat) {
  if (!member(state, seat) || state.phase === 'lobby') return null;
  const { revision, frozenBy, round, chapter, shared, currentPlayer, king, history } = state;
  if (frozenBy !== null) return { phase: 'frozen', revision, frozenBy, shared };
  const players = state.players.map(({ name, avatar }) => ({ name, avatar }));
  const active = seat === getCurrentActor(state);
  const view = { revision, phase: state.phase, winner: state.winner, players, shared, round, chapter, king, currentPlayer, active, history };
  if (state.phase === 'ended' && state.endReason) view.endReason = state.endReason;
  if (active && state.phase === 'pick') {
    view.hand = state.hand;
    view.library = state.library;
    // Only the active king needs template availability. Never expose player preferences.
    view.customModes = customModes.filter(mode => rules.assignCast(customTemplate(mode), state.players));
  }
  if (active && state.phase === 'confirm') view.card = state.card;
  if (['ready', 'drawing', 'reveal'].includes(state.phase)) {
    view.card = state.card;
    view.cast = visibleCast(state);
    view.text = rules.renderCardText(state.card, view.cast);
  }
  return view;
}

function allows(room, ws, type, data) {
  const info = room.players.get(ws);
  if (!info || info.disconnectedAt || info.spectator) return false;
  if (['create_room', 'join_room'].includes(type)) return true;
  if (room.phase === 'playing') return type === 'game_move' ||
    (type === 'return_to_room' && room.state.phase === 'ended' && ws === room.hostWS);
  if (type === 'player_ready') return !room.options.shared;
  if (ws !== room.hostWS) return false;
  if (type === 'start_game') return [...room.players.values()].every(p => !p.disconnectedAt);
  if (type === 'kick_player') return true;
  if (type !== 'set_option') return false;
  if (data?.key === 'autoDraw') return typeof data.value === 'boolean';
  if (data?.key === 'level') return [1, 2, 3].includes(data.value);
  return room.options.shared && data?.key === 'count' && Number.isInteger(data.value) &&
    data.value >= rules.MIN_PLAYERS && data.value <= capacity(room.mode);
}

module.exports = {
  name: 'mooncourt', minPlayers: rules.MIN_PLAYERS, maxPlayers: rules.MAX_PLAYERS,
  capacity, createState, initGame, handleMove, playerView, getCurrentActor, allows, delay, advance, conceal,
  onPlayerLeft(state, seat, gaveUp = false) {
    finish(state, { seat, kind: gaveUp ? 'player_left' : 'reconnect_expired' });
    state.revision++;
  }
};
