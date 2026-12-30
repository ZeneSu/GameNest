// Shared rules. Only playerView may cross the room boundary.
const OldMaid = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const tables = new WeakMap();
  const random = typeof module === 'object' ? require('node:crypto').randomInt :
    max => Math.floor(Math.random() * max);
  const levels = ['light', 'medium', 'heavy'];
  const parts = ['手背', '指尖', '掌心', '肩头', '手腕', '脸颊', '额头', '眉心', '鼻尖', '耳畔'];
  const actions = [
    ['隔空画一颗星送给', '隔空比心送给', '隔空吹一朵云向', '用目光描摹'],
    ['用指腹轻点', '用指尖轻扫', '用手背轻碰'],
    ['轻吻', '送一枚慢悠悠的飞吻给', '靠近半步，低声赞美']
  ];
  const rewards = [
    ['为今晚的约会取名，请大家用片名向你致意。', '点一位愿意的搭档，用一句情诗为你加冕。'],
    ['邀请一位搭档与你牵手谢幕。', '请搭档用指尖在你掌心写一个祝福。'],
    ['邀请搭档赠你一枚额头吻。', '任选一句情话，请搭档在你耳边念给你听。']
  ];
  const finales = [
    ['用鬼牌的口吻，向心上人发出午夜舞会邀请。', '假装吃醋，替今晚的心动写一句新闻标题。'],
    ['邀请搭档勾勾手，约定下一场秘密约会。', '和搭档掌心相贴，把一句告白说成暗号。'],
    ['邀请搭档接受一个脸颊吻，作为舞会的告别。', '轻拥愿意的搭档，低声说一句舍不得散场的理由。']
  ];

  function roles(count, mode = 'swap') {
    if (![2, 3, 4].includes(count)) throw new RangeError('需要 2–4 人');
    if (modeLib && modeLib.isCouple(mode)) return modeLib.coupleRoles(count);
    return count === 2 ? ['恋人甲', '恋人乙'] : ['女主', '男主', '第三者', '舞会主持'].slice(0, count);
  }

  function shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  function pick(list, except) {
    const choices = list.filter(item => item !== except);
    return choices[random(choices.length)];
  }

  function phrase(key, cap, mode = 'swap', state = null, round = null) {
    const drawCap = deckLib && state && round != null ? deckLib.effectiveTierForRound(cap, round, state) : cap;
    const tier = random(levels.indexOf(drawCap) + 1);
    const list = modeLib && modeLib.isCouple(mode) ? modeLib.filterTextPool(actions[tier], mode) : actions[tier];
    return { part: parts[key], action: pick(list), level: levels[tier] };
  }

  function drawInteraction(cap, previous, mode = 'swap', state = null) {
    if (deckLib && state) {
      const round = deckLib.nextLocalDraw(state, 'interaction:round');
      const maxTier = levels.indexOf(cap);
      const combos = [];
      for (let t = 0; t <= maxTier; t++) {
        const list = modeLib && modeLib.isCouple(mode) ? modeLib.filterTextPool(actions[t], mode) : actions[t];
        for (const part of parts) {
          for (const action of list) {
            combos.push({ part, action, level: levels[t] });
          }
        }
      }
      const exclude = previous ? new Set([previous.part + ':' + previous.action]) : null;
      return deckLib.pick(combos, {
        state,
        namespace: 'interaction',
        keyOf: c => c.part + ':' + c.action,
        tierOf: c => c.level,
        round,
        randomInt: random,
        excludeKeys: exclude,
      });
    }
    const task = phrase(random(parts.length), cap, mode);
    if (task.part === previous?.part && task.action === previous.action) {
      const list = modeLib && modeLib.isCouple(mode)
        ? modeLib.filterTextPool(actions[levels.indexOf(task.level)], mode)
        : actions[levels.indexOf(task.level)];
      task.action = pick(list, previous.action);
    }
    return task;
  }

  function prize(pool, cap, except, mode = 'swap', state = null, namespace = 'ghostcard:prize') {
    if (deckLib && state) {
      const maxTier = levels.indexOf(cap);
      const items = [];
      for (let t = 0; t <= maxTier; t++) {
        const list = modeLib && modeLib.isCouple(mode) ? modeLib.filterTextPool(pool[t], mode) : pool[t];
        for (const text of list) items.push({ text, level: levels[t] });
      }
      return deckLib.pick(items, {
        state,
        namespace,
        keyOf: c => c.text,
        tierOf: c => c.level,
        round: state.round || 1,
        randomInt: random,
        excludeKeys: except ? new Set([except]) : null,
      });
    }
    const tier = random(levels.indexOf(cap) + 1);
    const list = modeLib && modeLib.isCouple(mode) ? modeLib.filterTextPool(pool[tier], mode) : pool[tier];
    return { text: pick(list, except), level: levels[tier] };
  }

  function initGame(state, count, cap = 'light', mode = state._mode || 'swap') {
    const seats = roles(count, mode);
    // The caller owns seat identity; a count change alone is not a new match.
    const repeat = Array.isArray(state.scores) && Number.isInteger(state.round);
    const oldScores = state.scores || [];
    const first = repeat ? (state.first + 1) % count : 0;
    Object.assign(state, {
      _mode: mode,
      roles: seats, first, currentPlayer: first, winner: null, loser: null,
      scores: seats.map((_, i) => repeat ? (oldScores[i] ?? 0) : 0),
      round: repeat ? state.round + 1 : 1, revision: (state.revision ?? -1) + 1,
      order: [], log: [], task: null, reward: null, penalty: null, feedback: null, phase: 'deal', cap
    });
    const hands = seats.map(() => []);
    const words = parts.map((_, key) => phrase(key, cap, mode, state, state.round));
    const deck = parts.flatMap((_, key) => [{ key, kind: 'part' }, { key, kind: 'action' }]);
    deck.push({ kind: 'ghost' });
    shuffle(deck).forEach((card, i) => hands[(first + i) % count].push(card));
    tables.set(state, { hands, words });
    // Opening pairs are discarded together, before the first draw.
    for (let offset = 0; offset < count; offset++) discard(state, (first + offset) % count);
    advance(state, first);
  }

  function rank(state, seat) {
    if (!tables.get(state).hands[seat].length && !state.order.includes(seat)) state.order.push(seat);
  }

  function discard(state, seat) {
    const { hands, words } = tables.get(state);
    const hand = hands[seat];
    for (const card of hand.slice()) {
      if (card.kind !== 'part') continue;
      const match = hand.findIndex(other => other.kind === 'action' && other.key === card.key);
      if (match < 0) continue;
      hand.splice(match, 1);
      hand.splice(hand.indexOf(card), 1);
      // A previously unpaired hand can make at most one pair per draw.
      if (state.phase === 'draw') {
        state.task = { ...words[card.key], seat, partner: (seat + 1) % hands.length };
        state.phase = 'task';
      }
    }
    rank(state, seat);
  }

  function nextSeat(hands, start) {
    for (let i = 0; i < hands.length; i++) {
      const seat = (start + i) % hands.length;
      if (hands[seat].length) return seat;
    }
    return -1;
  }

  function advance(state, next = state.currentPlayer + 1) {
    const { hands } = tables.get(state);
    const seat = nextSeat(hands, next);
    const source = nextSeat(hands, seat + 1);
    if (source === seat) {
      if (seat < 0 || hands[seat].length !== 1 || hands[seat][0].kind !== 'ghost') return leave(state);
      state.phase = 'over';
      state.order.push(seat);
      state.loser = seat;
      state.winner = state.order[0];
      state.scores[state.winner]++;
      state.feedback = { event: 'over', winner: state.winner, loser: state.loser, delta: 1 };
      state.reward = prize(rewards, state.cap, undefined, state._mode, state, 'ghostcard:reward');
      state.penalty = prize(finales, state.cap, undefined, state._mode, state, 'ghostcard:penalty');
      return;
    }
    state.phase = 'draw';
    state.currentPlayer = seat;
    state.source = source;
  }

  function playerView(state, seat) {
    const table = tables.get(state);
    if (!table) return null;
    const { roles, first, currentPlayer, winner, loser, scores, round, revision,
      order, log, task, reward, penalty, feedback, phase, cap } = state;
    const mine = (table.hands[seat] || []).map(({ kind, key }) => kind === 'ghost'
      ? { kind } : { kind, key, text: table.words[key][kind] });
    return { roles, first, currentPlayer, winner, loser, scores, round, revision,
      seatNames: state.seatNames, order, log, task, reward, penalty, feedback, phase, cap, mine,
      source: phase === 'draw' ? state.source : null, counts: table.hands.map(hand => hand.length) };
  }

  function limit(state, cap) {
    const max = levels.indexOf(cap);
    if (max < 0 || max >= levels.indexOf(state.cap)) return false;
    state.cap = cap;
    const table = tables.get(state);
    const exceeds = entry => entry && levels.indexOf(entry.level) > max;
    table.words = table.words.map((word, key) => exceeds(word) ? phrase(key, cap, state._mode) : word);
    if (exceeds(state.task)) Object.assign(state.task, phrase(parts.indexOf(state.task.part), cap, state._mode));
    if (exceeds(state.reward)) state.reward = prize(rewards, cap, undefined, state._mode, state, 'ghostcard:reward');
    if (exceeds(state.penalty)) state.penalty = prize(finales, cap, undefined, state._mode, state, 'ghostcard:penalty');
    state.revision++;
    return true;
  }

  function leave(state) {
    state.phase = 'stopped';
    state.winner = -1;
    state.task = null;
    state.feedback = { event: 'stopped', delta: 0 };
    state.revision++;
  }

  function handleMove(move, state, seat) {
    const invalid = 'g_invalid_action';
    if (!move || move.revision !== state.revision || !state.roles[seat]) return invalid;
    const { action, index } = move;
    const { hands } = tables.get(state);
    if (state.phase === 'over') {
      const field = seat === state.winner ? 'reward' : seat === state.loser ? 'penalty' : null;
      if (!field || state[field].skipped) return invalid;
      if (action === 'skip') state[field].skipped = true;
      else if (action === 'replace') state[field] = prize(field === 'reward' ? rewards : finales, state.cap, state[field].text, state._mode, state, 'ghostcard:' + field);
      else return invalid;
    } else if (state.phase === 'stopped') return invalid;
    else if (action === 'stop') return leave(state);
    else if (seat !== state.currentPlayer && !(action === 'skip' && seat === state.task?.partner)) return invalid;
    else if (state.phase === 'draw' && action === 'draw') {
      if (move.source !== state.source) return invalid;
      const source = hands[state.source];
      if (!Number.isInteger(index) || index < 0 || index >= source.length) return invalid;
      const drawnFrom = state.source;
      // The displayed backs never correspond to the owner's display order.
      hands[seat].push(shuffle(source).splice(index, 1)[0]);
      rank(state, state.source);
      discard(state, seat);
      if (!state.task) {
        state.feedback = { event: 'draw', actor: seat, source: drawnFrom, paired: false };
        advance(state);
      } else {
        state.feedback = { event: 'pair', actor: seat, source: drawnFrom, paired: true };
      }
    } else if (state.task && action === 'replace') {
      const task = state.task;
      const pool = modeLib && modeLib.isCouple(state._mode)
        ? modeLib.filterTextPool(actions[levels.indexOf(task.level)], state._mode)
        : actions[levels.indexOf(task.level)];
      task.action = pick(pool, task.action);
    } else if (state.task && ['complete', 'skip'].includes(action)) {
      const doneTask = state.task;
      state.log.push({ ...doneTask, skipped: action === 'skip' });
      state.feedback = { event: action, actor: doneTask.seat, partner: doneTask.partner };
      state.task = null;
      advance(state);
    } else return invalid;
    state.revision++;
  }

  function exportTable(state) {
    const table = tables.get(state);
    if (!table) return null;
    return {
      hands: table.hands.map(hand => hand.map(card => ({ ...card }))),
      words: table.words.map(word => ({ ...word })),
    };
  }

  function restoreTable(state, snapshot) {
    if (!snapshot || !Array.isArray(snapshot.hands) || !Array.isArray(snapshot.words)) return false;
    tables.set(state, {
      hands: snapshot.hands.map(hand => hand.map(card => ({ ...card }))),
      words: snapshot.words.map(word => ({ ...word })),
    });
    return true;
  }

  return { roles, drawInteraction, initGame, playerView, handleMove, limit, leave, exportTable, restoreTable };
})();
if (typeof module === 'object') module.exports = OldMaid;
