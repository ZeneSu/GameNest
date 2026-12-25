// Dice and clockwise turn order adapted from AdheeshaRavindu/Snake-and-Ladder.
// Copyright (c) 2026 Adheesha. MIT terms in /snakes-LICENSE.txt.
(function (api, presets) {
  const roles = Object.keys(presets['3p_hwb']);
  const labels = Object.values(presets['3p_hwb']);
  const levels = ['light', 'medium', 'heavy'];
  const cells = Array(56).fill('normal_task');
  cells[0] = 'start';
  for (const [kind, positions] of Object.entries({
    move_back: [10, 23, 32, 44, 52],
    rest: [6, 18, 28, 37, 45],
    roll_again: [3, 14, 27, 35, 49],
    designated_player: [15, 21, 34, 40, 50],
    all_players: [8, 25, 36, 47],
    diy_card: [12, 30, 42, 53],
    finish: [55],
  })) {
    for (const pos of positions) cells[pos] = kind;
  }
  const tier = pos => pos <= 18 ? 0 : pos <= 37 ? 1 : 2;
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const next = seat => (seat + 1) % 3;
  const invalid = 'g_invalid_action';

  function createState() {
    return { phase: 'setup', currentPlayer: 0, positions: [0, 0, 0], winner: null, pending: [0] };
  }

  function turn(state, seat) {
    state.phase = 'roll';
    state.currentPlayer = seat;
    state.pending = [seat];
    state.card = null;
  }

  function validPool(pool) {
    return Array.isArray(pool) && pool.length > 0 && pool.length <= 12 &&
      pool.every(text => typeof text === 'string' && text.trim() && text.length <= 80);
  }

  function draw(state, actor, deck, cap) {
    const { kind, landing, pools } = state;
    const all = kind === 'all_players';
    const level = Math.min(tier(landing), levels.indexOf(cap));
    let text;
    if (kind === 'finish') {
      text = pools.level <= level ? pick(pools.finish) : '由冠军挑选下一首歌，大家一起鼓掌。';
    } else if (kind === 'diy_card' && pools.level <= level) {
      text = pick(pools.diy);
    } else {
      const cards = deck.filter(q => q.tier === levels[level] &&
        (!q.roles.length || (!all && q.roles.includes(roles[actor]))));
      text = pick(cards).text;
    }
    state.card = { actor, text, target: actor === state.currentPlayer ? next(actor) : state.currentPlayer };
    state.phase = 'task';
    state.pending = all ? [0, 1, 2] : [actor];
  }

  function handleMove(move, state, seat, deck, cap) {
    if (!move || !state.pending.includes(seat)) return invalid;
    const { action } = move;
    if (state.phase === 'setup' && action === 'setup') {
      if (!validPool(move.diy) || !validPool(move.finish) || !levels.includes(move.level)) return invalid;
      state.pools = { diy: move.diy, finish: move.finish, level: levels.indexOf(move.level) };
      turn(state, 1);
      return null;
    }
    if (state.phase === 'roll' && action === 'roll') {
      state.die = Math.floor(Math.random() * 6) + 1;
      const pos = Math.min(55, state.positions[seat] + state.die);
      state.positions[seat] = state.landing = pos;
      state.kind = cells[pos];
      switch (state.kind) {
        case 'move_back':
          state.positions[seat] -= 3;
          turn(state, next(seat));
          break;
        case 'rest': turn(state, next(seat)); break;
        case 'roll_again': turn(state, seat); break;
        case 'designated_player': state.phase = 'choose'; break;
        default: draw(state, seat, deck, cap);
      }
      return null;
    }
    if (state.phase === 'choose' && action === 'choose' &&
        [0, 1, 2].includes(move.target) && move.target !== seat) {
      draw(state, move.target, deck, cap);
      return null;
    }
    if (state.phase === 'task' && ['done', 'skip'].includes(action)) {
      state.pending = state.pending.filter(i => i !== seat);
      if (!state.pending.length) {
        if (state.kind === 'finish') {
          state.phase = 'over';
          state.winner = seat;
          state.card = null;
        } else turn(state, next(state.currentPlayer));
      }
      return null;
    }
    return invalid;
  }

  function format(state, names) {
    const { actor, text, target } = state.card;
    const values = {
      actor: state.kind === 'all_players' ? '每个人' : names[actor],
      target: state.kind === 'all_players' ? '顺时针下一位' : names[target],
      husband: names[0], wife: names[1],
    };
    return text.replace(/\{(actor|target|husband|wife)\}/g, (_, key) => values[key]);
  }

  Object.assign(api, { cells, labels, levels, tier, createState, handleMove, format });
})(typeof module === 'object' ? module.exports : window.Snakes = {},
  typeof module === 'object' ? require('./party-roles') : ROLE_PRESETS);
