const CoupleQuiz = (() => {
  const node = typeof module === 'object';
  const modeLib = node ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deck = node ? require('./couplequiz-deck') : CoupleQuizDeck;
  const roles = node ? require('./ghostcard').roles : OldMaid.roles;
  const levels = ['light', 'medium', 'heavy'];
  // Even raw room snapshots must never contain live choices.
  const tables = new WeakMap();

  function randomIndex(size) {
    if (node) return require('node:crypto').randomInt(size);
    const sample = new Uint32Array(1);
    const bound = 2 ** 32 - (2 ** 32 % size);
    do crypto.getRandomValues(sample); while (sample[0] >= bound);
    return sample[0] % size;
  }

  function draw(state) {
    const table = tables.get(state);
    const activeDeck = modeLib && modeLib.isCouple(table.mode)
      ? modeLib.filterList(deck, table.mode, q => [q.prompt, ...(q.options || [])])
      : deck;
    const pool = activeDeck.filter(q => levels.indexOf(q.level) <= levels.indexOf(state.cap) && !table.used.has(q));
    state.question = pool[randomIndex(pool.length)];
    table.used.add(state.question);
    table.answers = state.roles.map(() => null);
    state.submitted = state.roles.map(() => false);
    state.phase = 'answer';
    state.revision++;
  }

  function initGame(state, count, cap = 'light', total = 10, mode = state._mode || 'swap') {
    if (!levels.includes(cap) || ![5, 10, 15].includes(total)) throw new RangeError('无效的问答设置');
    const pairs = [[0, 1]];
    if (count === 3) pairs.push([0, 2]);
    if (count === 4) pairs.push([2, 3]);
    Object.assign(state, {
      roles: roles(count, mode), cap, total, revision: randomIndex(2 ** 32) * 100,
      history: [], winner: null,
      pairs: pairs.map(seats => ({ seats, points: 0, streak: 0, matches: 0 }))
    });
    tables.set(state, { used: new Set(), mode });
    draw(state);
  }

  function limit(state, cap) {
    if (!levels.includes(cap) || levels.indexOf(cap) >= levels.indexOf(state.cap)) return false;
    state.cap = cap;
    // Discard an out-of-bounds open question without scoring it.
    if (state.phase === 'answer' && levels.indexOf(state.question.level) > levels.indexOf(cap)) draw(state);
    return true;
  }

  function rate(matches, total, mode = 'swap') {
    const ratio = matches / total;
    if (ratio === 1) return '每一次都想到一起';
    if (ratio >= 0.8) return '一个眼神就懂';
    if (ratio >= 0.5) return '常常不谋而合';
    return modeLib && modeLib.isCouple(mode) ? '还有好多故事可以分享' : '还有好多故事可以交换';
  }

  function score(pair, answers) {
    const [a, b] = pair.seats;
    const same = answers[a] !== null && answers[a] === answers[b];
    pair.streak = same ? pair.streak + 1 : 0;
    if (!same) return 0;
    pair.matches++;
    const gain = pair.streak > 1 ? 2 : 1;
    pair.points += gain;
    return gain;
  }

  function advance(state, action) {
    if (state.phase === 'reveal') {
      if (state.history.length === state.total) {
        state.phase = 'over';
        const tableMode = tables.get(state)?.mode || state._mode || 'swap';
        state.pairs.forEach(pair => { pair.rating = rate(pair.matches, state.total, tableMode); });
        state.revision++;
      } else draw(state);
      return;
    }
    if (action !== 'force' && !state.submitted.every(Boolean)) return;
    const { answers } = tables.get(state);
    const gains = state.pairs.map(pair => score(pair, answers));
    state.history.push({ question: state.question, answers, gains, forced: action === 'force' });
    state.phase = 'reveal';
    state.revision++;
  }

  function handleMove(move, state, seat, host = false) {
    const invalid = 'g_invalid_action';
    if (!Number.isInteger(seat) || seat < 0 || seat >= state.roles.length ||
        move?.revision !== state.revision) return invalid;
    const { action, choice } = move;
    if (state.phase === 'reveal') {
      if (!host || action !== 'next') return invalid;
    } else if (state.phase !== 'answer') return invalid;
    else if (action === 'force') {
      if (!host) return invalid;
    } else {
      if (state.submitted[seat] || !['answer', 'skip'].includes(action)) return invalid;
      if (action === 'answer' && (!Number.isInteger(choice) || choice < 0 ||
          choice >= state.question.options.length)) return invalid;
      tables.get(state).answers[seat] = action === 'skip' ? null : choice;
      state.submitted[seat] = true;
    }
    advance(state, action);
    return null;
  }

  function playerView(state) {
    const { phase, roles, cap, total, revision, pairs, history, question, submitted } = state;
    return { phase, roles, cap, total, revision, pairs, history, question, submitted, winner: null };
  }

  function getPendingActors(state) {
    return state.phase === 'answer' ? state.submitted.flatMap((done, i) => done ? [] : [i]) : [];
  }

  return { initGame, limit, rate, handleMove, playerView, getPendingActors };
})();
if (typeof module === 'object') module.exports = CoupleQuiz;
