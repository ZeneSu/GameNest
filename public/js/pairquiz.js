// Shared by the room server and pass-and-play. Never send the answer arrays to a client.
(function (exports) {
  const dimensions = ['偏好', '边界', '节奏', '互动'];

  function createState() {
    return { phase: 'setup', winner: null, stage: 1, answers: [], left: [], tickets: [], results: undefined };
  }

  function initGame(state, count, deck) {
    Object.assign(state, createState(), {
      phase: 'answer', startedAt: Date.now(), mode: count === 3 ? 'triangle' : 'all_pairs',
      answers: Array.from({ length: count }, () => []),
      questions: deck.filter(q => !q.id.startsWith('light')),
      reserve: deck.filter(q => q.id.startsWith('light')),
    });
  }

  function score(questions, first, second) {
    let points = 0;
    let count = 0;
    const totals = dimensions.map(() => ({ points: 0, count: 0 }));
    questions.forEach((q, index) => {
      if (first[index] == null || second[index] == null) return;
      const value = [10, 7, 2][Math.abs(first[index] - second[index])];
      const group = totals[dimensions.indexOf(q.dimension)];
      group.points += value;
      group.count++;
      points += value;
      count++;
    });
    const percent = (sum, n) => n ? Math.round(sum * 10 / n) : null;
    return { count, percent: percent(points, count), dimensions: totals.map(t => percent(t.points, t.count)) };
  }

  function pending(state) {
    if (state.phase !== 'answer') return [];
    // MCP evaluates turn ownership from the seat's filtered view.
    if (!state.answers) return state.question ? [state.seat] : [];
    return state.answers.flatMap((answers, i) => !state.left[i] && answers.length < state.stage * 12 ? [i] : []);
  }

  function advance(state, light) {
    if (state.phase !== 'answer') return;
    const active = state.answers.flatMap((_, i) => state.left[i] ? [] : [i]);
    if (active.length >= 3 && pending(state).length) return;
    if (active.length >= 3 && state.stage < 3) {
      state.stage++;
      if (state.stage === 3 && light) state.questions.splice(24, 12, ...state.reserve);
      return;
    }
    state.phase = 'over';
    state.results = [];
    if (active.length >= 3) {
      for (const a of active) for (const b of active) {
        if (b > a) state.results.push({ a, b, ...score(state.questions, state.answers[a], state.answers[b]) });
      }
    }
    state.answers.forEach(row => row.length = 0);
  }

  function leave(state, seat, light) {
    if (!state.answers[seat] || state.left[seat]) return;
    state.left[seat] = true;
    state.answers[seat].length = 0;
    advance(state, light);
  }

  function handleMove(move, state, seat, light) {
    if (!state.answers[seat] || state.left[seat]) return 'g_invalid_action';
    if (state.phase === 'over' && state.results.length && move?.action === 'certificate' &&
        Number.isSafeInteger(move.ticket)) {
      state.tickets[seat] = move.ticket;
      return null;
    }
    if (!pending(state).includes(seat) || move?.action !== 'answer') return 'g_invalid_action';
    const row = state.answers[seat];
    if (state.questions[row.length].id !== move.id || ![0, 1, 2, null].includes(move.choice)) return 'g_invalid_action';
    row.push(move.choice);
    advance(state, light);
    return null;
  }

  function playerView(state, seat) {
    const waiting = pending(state);
    const index = state.answers[seat]?.length;
    return {
      phase: state.phase, stage: state.stage, mode: state.mode, startedAt: state.startedAt, winner: null,
      remaining: waiting.length, index, seat,
      question: waiting.includes(seat) ? state.questions[index] : null,
      results: state.phase === 'over' && index != null && !state.left[seat] ? state.results : undefined,
      ticket: state.tickets[seat],
    };
  }

  Object.assign(exports, { createState, initGame, score, handleMove, playerView, pending, leave, dimensions });
})(typeof module === 'object' ? module.exports : window.PairQuiz = {});
