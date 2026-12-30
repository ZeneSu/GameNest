// Shared by the server and the local pass-and-play table.
const CoupleUndercover = (() => {
  const node = typeof module === 'object';
  const modeLib = node ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = node ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const words = node ? require('./coupleundercover-words') : CoupleUndercoverWords;
  const tasks = node ? require('./ghostcard') : OldMaid;
  const levels = ['light', 'medium', 'heavy'];
  const invalid = 'g_invalid_action';
  const maxDescription = 80;
  const tables = new WeakMap();
  const draws = new WeakMap();
  let revision = 0;

  function randomIndex(max) {
    if (node) return require('node:crypto').randomInt(max);
    const sample = new Uint32Array(1);
    const bound = 2 ** 32 - (2 ** 32 % max);
    do crypto.getRandomValues(sample); while (sample[0] >= bound);
    return sample[0] % max;
  }

  function validSettings(count, { undercover = 1, blank = false } = {}) {
    return Number.isInteger(count) && count >= 3 && count <= 6 &&
      (undercover === 1 || (undercover === 2 && count >= 5)) &&
      typeof blank === 'boolean' && (!blank || (count >= 4 && (undercover === 1 || count === 6)));
  }

  function roles(count, mode = 'swap') {
    if (modeLib && modeLib.isCouple(mode)) return modeLib.coupleRoles(count);
    if (count < 3) return tasks.roles(count, mode);
    return [...tasks.roles(4, mode), '舞伴甲', '舞伴乙'].slice(0, count);
  }

  function drawPair(key, cap, random, mode = 'swap', state = null) {
    const couple = modeLib && modeLib.isCouple(mode);
    const pool = levels.slice(0, levels.indexOf(cap) + 1)
      .flatMap(level => {
        const list = couple ? modeLib.filterList(words[level], mode) : words[level];
        return list.map(pair => ({ level, pair }));
      });
    if (deckLib && state && deckLib.isBound(state)) {
      const tracker = deckLib.getTracker(state);
      const roomRound = tracker.draws('coupleundercover') + 1;
      return deckLib.pick(pool, {
        state,
        namespace: 'coupleundercover',
        keyOf: ({ pair }) => pair.join('|'),
        tierOf: ({ level }) => level,
        round: roomRound,
        randomInt: random,
      });
    }
    const history = draws.get(key) || { used: new Set(), last: null };
    let available = pool.filter(({ pair }) => !history.used.has(pair));
    if (!available.length) {
      pool.forEach(({ pair }) => history.used.delete(pair));
      available = pool.filter(({ pair }) => pair !== history.last);
    }
    const result = available[random(available.length)];
    history.last = result.pair;
    history.used.add(result.pair);
    draws.set(key, history);
    return result;
  }

  function initGame(state, count, cap = 'light', settings = {}, key = state, random = randomIndex, mode = state._mode || 'swap', departed = Array(count).fill(false)) {
    const present = departed.flatMap((left, seat) => left ? [] : [seat]);
    if (departed.length !== count || !validSettings(present.length, settings) || !levels.includes(cap)) throw new RangeError('Invalid table settings');
    const { undercover = 1, blank = false } = settings;
    Object.assign(state, {
      _mode: mode,
      roles: roles(count, mode), cap, round: 1, winner: null, alive: departed.map(left => !left), departed: departed.slice(),
      eliminated: Array(count).fill(null), history: [], descriptions: [], speaker: null,
      submitted: Array(count).fill(false), log: [], task: null
    });
    const { level, pair } = drawPair(key, cap, random, mode, state);
    const direction = random(2);
    const seats = present.slice();
    for (let i = seats.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    const assignments = seats.map((_, seat) => {
      const position = seats.indexOf(seat);
      if (position < 0) return null;
      if (position < undercover) return { side: 'undercover', word: pair[1 - direction] };
      if (blank && position === undercover) return { side: 'blank', word: null };
      return { side: 'civilian', word: pair[direction] };
    });
    tables.set(state, {
      assignments, level, key, random, settings: { undercover, blank },
      votes: [], ballots: [], finale: [],
    });
    advance(state, 'deal');
  }

  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // The blocked set is independent of the current assignment, so errors don't confirm guesses.
  const forbidden = Object.values(words).flat(2).map(normalize);

  function descriptionError(text) {
    if (typeof text !== 'string' || text.length > maxDescription * 2 ||
        /[\r\n\p{Cc}\p{Zl}\p{Zp}]/u.test(text) || [...text].length > maxDescription) {
      return 'coupleundercover_description';
    }
    const normalized = normalize(text);
    if (!normalized) return 'coupleundercover_description';
    return forbidden.some(word => normalized.includes(word)) ? 'coupleundercover_word' : null;
  }

  function tally(votes, alive) {
    const counts = alive.map(on => on ? 0 : null);
    votes.forEach((target, seat) => { if (alive[seat] && Number.isInteger(target) && alive[target]) counts[target]++; });
    const high = Math.max(0, ...counts);
    const leaders = counts.flatMap((count, seat) => count === high && high > 0 ? [seat] : []);
    return { counts, out: leaders.length === 1 ? leaders[0] : null };
  }

  function winnerFor(alive, assignments) {
    const remaining = assignments.filter((_, seat) => alive[seat]);
    const opposing = remaining.filter(({ side }) => side !== 'civilian').length;
    if (opposing === 0) return 'civilian';
    return remaining.length <= opposing + 1 ? 'undercover' : null;
  }

  function nextLiving(state, seat) {
    for (let offset = 1; offset < state.alive.length; offset++) {
      const next = (seat + offset) % state.alive.length;
      if (state.alive[next]) return next;
    }
    return null;
  }

  function setTask(state, seat, partner) {
    state.task = { seat, partner, ...tasks.drawInteraction(state.cap, undefined, state._mode, state) };
  }

  function settleRound(state, table) {
    const winner = winnerFor(state.alive, table.assignments);
    if (winner) {
      state.winner = winner;
      table.finale = table.assignments.flatMap((assignment, seat) =>
        !assignment || state.departed[seat] || (assignment.side === 'civilian') === (winner === 'civilian') ? [] : [seat]);
      state.phase = 'over';
      if (table.finale.length) {
        const seat = table.finale.shift();
        setTask(state, seat, nextLiving(state, seat));
      }
      return;
    }
    state.round++;
    startDescription(state);
  }

  function startDescription(state) {
    state.phase = 'describe';
    state.descriptions = [];
    state.speaker = state.alive.indexOf(true);
  }

  function startVote(state, table) {
    state.speaker = null;
    table.votes = state.alive.map(() => null);
    state.submitted.fill(false);
    state.phase = 'vote';
  }

  function finishVote(state, table) {
    if (!state.alive.every((alive, i) => !alive || state.submitted[i])) return;
    const { counts, out } = tally(table.votes, state.alive);
    if (out !== null) {
      state.alive[out] = false;
      state.eliminated[out] = table.assignments[out].side;
    }
    state.history.push({ round: state.round, descriptions: state.descriptions, counts, out });
    // A completed tally remains historical; later departures only affect the
    // next active ballot and the eligibility of a pending task.
    table.ballots.push(table.votes.slice());
    state.phase = 'reveal';
  }

  // Every accepted action (including safety changes) goes through this transition function.
  function advance(state, action, seat, value) {
    const table = tables.get(state);
    state.revision = ++revision;
    if (action === 'deal') {
      state.phase = 'deal';
    } else if (action === 'cap') {
      state.cap = value;
      if (state.task && levels.indexOf(state.task.level) > levels.indexOf(value)) {
        finishTask(state, table, 'cap');
      }
    } else if (state.phase === 'deal') {
      if (action === 'force') state.submitted = state.alive.slice();
      else state.submitted[seat] = true;
      if (state.alive.every((alive, i) => !alive || state.submitted[i])) startDescription(state);
    } else if (state.phase === 'describe') {
      state.descriptions.push({ seat: state.speaker, text: action === 'force' ? null : value });
      const next = state.alive.indexOf(true, state.speaker + 1);
      state.speaker = next === -1 ? null : next;
      if (next === -1) startVote(state, table);
    } else if (state.phase === 'vote') {
      if (action === 'force') state.submitted = state.alive.slice();
      else {
        table.votes[seat] = value;
        state.submitted[seat] = true;
      }
      finishVote(state, table);
    } else if (state.phase === 'reveal') {
      const { out } = state.history.at(-1);
      const partner = table.votes.findIndex((target, voter) => target === out && state.alive[voter]);
      if (out === null || state.departed[out] || partner < 0) settleRound(state, table);
      else {
        setTask(state, out, partner);
        state.phase = 'task';
      }
    } else finishTask(state, table, action);
  }

  function finishTask(state, table, action) {
    const { seat, partner } = state.task;
    state.log.push({ seat, partner, round: state.round, finale: state.phase === 'over', outcome: action });
    state.task = null;
    if (state.phase === 'task') settleRound(state, table);
    else if (table.finale.length) {
      const next = table.finale.shift();
      setTask(state, next, nextLiving(state, next));
    }
  }

  function handleMove(move, state, seat, host = false) {
    if (!tables.has(state) || !Number.isInteger(seat) || !state.roles[seat] ||
        state.departed[seat] || move?.revision !== state.revision) return invalid;
    const { action, target, text } = move;
    let value;
    if (state.phase === 'deal') {
      if (!(action === 'force' && host) && !(action === 'ready' && !state.submitted[seat])) return invalid;
    } else if (state.phase === 'describe') {
      if (action !== 'force' || !host) {
        if (action !== 'describe' || seat !== state.speaker || !state.alive[seat]) return invalid;
        const error = descriptionError(text);
        if (error) return error;
        value = text.trim();
      }
    } else if (state.phase === 'vote') {
      if (action !== 'force' || !host) {
        if (action !== 'vote' || !state.alive[seat] || state.submitted[seat] ||
            !Number.isInteger(target) || target === seat || !state.alive[target]) return invalid;
        value = target;
      }
    } else if (state.phase === 'reveal') {
      if (!host || action !== 'next') return invalid;
    } else {
      const task = state.task;
      if (!task || !((action === 'complete' && seat === task.seat) ||
          (action === 'skip' && (host || seat === task.seat || seat === task.partner)))) return invalid;
    }
    advance(state, action, seat, value);
    return null;
  }

  // Only public roster counts determine a neutral abort. A leave warning must
  // never signal whether the departing seat secretly belongs to the winning side.
  function leaveAbortsTable(state, seat) {
    if (state.phase === 'over' || !Number.isInteger(seat) || state.departed[seat] !== false) return false;
    return state.departed.filter(left => !left).length <= 3 ||
      (state.alive[seat] && state.alive.filter(Boolean).length <= 3);
  }

  // This runs only after the server has actually freed a room seat (release,
  // kick or grace expiry). A disconnected, resumable seat is still eligible.
  function onPlayerLeft(state, seat) {
    const table = tables.get(state);
    if (!table || !Number.isInteger(seat) || !state.roles[seat] || state.departed[seat]) return false;
    const abort = leaveAbortsTable(state, seat);
    const wasAlive = state.alive[seat];
    state.departed[seat] = true;
    state.alive[seat] = false;
    state.submitted[seat] = false;
    state.revision = ++revision;
    table.finale = table.finale.filter(next => !state.departed[next]);
    const taskAffected = state.task && (state.task.seat === seat || state.task.partner === seat);
    // Do not change an already-settled result, but cancel a task whose partner left.
    if (state.phase === 'over') {
      if (taskAffected) finishTask(state, table, 'left');
      return true;
    }

    // Ordinary eliminations still use the normal win condition at settlement.
    if (abort) {
      state.phase = 'over';
      state.winner = -1;
      state.speaker = null;
      state.task = null;
      table.finale = [];
      return true;
    }

    if (state.phase === 'vote') {
      // Both the departing player's own ballot and ballots naming them are
      // invalid. Affected surviving voters may submit a different target.
      table.votes.forEach((target, voter) => {
        if (voter === seat || target === seat) {
          table.votes[voter] = null;
          state.submitted[voter] = false;
        }
      });
    }
    if (taskAffected) finishTask(state, table, 'left');
    else if (wasAlive && ['deal', 'describe', 'vote'].includes(state.phase) &&
        winnerFor(state.alive, table.assignments)) settleRound(state, table);
    else if (state.phase === 'deal' && state.alive.every((on, i) => !on || state.submitted[i])) startDescription(state);
    else if (state.phase === 'describe' && state.speaker === seat) {
      const next = state.alive.indexOf(true, seat + 1);
      if (next === -1) startVote(state, table);
      else state.speaker = next;
    } else if (state.phase === 'vote') finishVote(state, table);
    return true;
  }

  function limit(state, cap) {
    const table = tables.get(state);
    if (!table || levels.indexOf(cap) < 0 || levels.indexOf(cap) >= levels.indexOf(state.cap)) return false;
    if (state.phase !== 'over' && levels.indexOf(table.level) > levels.indexOf(cap)) {
      const present = state.departed.filter(left => !left).length;
      const settings = { undercover: present >= 5 ? table.settings.undercover : 1, blank: table.settings.blank };
      if (!validSettings(present, settings)) settings.blank = false;
      initGame(state, state.roles.length, cap, settings, table.key, table.random, state._mode, state.departed);
    } else advance(state, 'cap', null, cap);
    return true;
  }

  function playerView(state, seat) {
    const table = tables.get(state);
    if (!table) return null;
    const { phase, roles, cap, revision, round, alive, departed, eliminated, descriptions, speaker,
      submitted, history, task, log, winner } = state;
    const view = { phase, roles, cap, revision, round, alive, departed, eliminated, descriptions, speaker,
      submitted, history, task, log, winner };
    if (leaveAbortsTable(state, seat)) view.leaveAbortsTable = true;
    if (state.departedNames) view.departedNames = state.departedNames;
    if (winner !== -1 && Number.isInteger(seat) && !departed[seat] && table.assignments[seat]) view.myWord = table.assignments[seat].word;
    if (phase === 'over' && winner !== -1) {
      view.assignments = table.assignments.map((assignment, seat) => departed[seat] ? null : assignment);
      view.history = history.map((entry, i) => ({ ...entry, votes: table.ballots[i] }));
    }
    return view;
  }

  function getPendingActors(state) {
    if (state.phase === 'describe') return state.alive[state.speaker] ? [state.speaker] : [];
    if (state.phase === 'deal' || state.phase === 'vote') {
      return state.alive.flatMap((alive, seat) => alive && !state.submitted[seat] ? [seat] : []);
    }
    return [];
  }

  // The renderer stores this private snapshot only in the same-device tab's
  // session storage. It is deliberately separate from state and playerView;
  // the room server never serializes it to clients.
  function exportTable(state) {
    const table = tables.get(state);
    if (!table) return null;
    const { assignments, level, settings, votes, ballots, finale } = table;
    const history = draws.get(table.key);
    return {
      assignments: assignments.map(a => a && { ...a }), level, settings: { ...settings },
      votes: votes.slice(), ballots: ballots.map(v => v.slice()), finale: finale.slice(),
      drawHistory: history ? { used: [...history.used].map(pair => pair.join('|')), last: history.last?.join('|') } : null,
    };
  }

  function restoreTable(state, secret, key = state, random = randomIndex) {
    const n = state?.roles?.length;
    const seat = i => Number.isInteger(i) && i >= 0 && i < n;
    const list = (value, predicate) => Array.isArray(value) && value.every(predicate);
    const seats = (value, predicate) => list(value, predicate) && value.length === n;
    const sides = ['civilian', 'undercover', 'blank'];
    const descriptions = entries => list(entries, d => d && seat(d.seat) &&
      (d.text === null || typeof d.text === 'string' && d.text.length <= maxDescription * 2));
    const ballot = v => seats(v, target => target === null || seat(target));
    if (!secret?.settings || typeof secret.settings !== 'object' ||
        !validSettings(n, secret.settings) || !['couple', 'swap'].includes(state?._mode) ||
        !levels.includes(state.cap) || !levels.includes(secret?.level) ||
        !Number.isSafeInteger(state.revision) || state.revision < 1 ||
        !Number.isSafeInteger(state.round) || state.round < 1 ||
        !['deal', 'describe', 'vote', 'reveal', 'task', 'over'].includes(state.phase) ||
        ![null, 'civilian', 'undercover', -1].includes(state.winner) ||
        (state.phase === 'over') !== (state.winner !== null) ||
        !seats(state.roles, value => typeof value === 'string') ||
        !seats(state.departed, value => value === false) ||
        !seats(state.alive, value => typeof value === 'boolean') ||
        !seats(state.eliminated, value => value === null || sides.includes(value)) ||
        !seats(state.submitted, value => typeof value === 'boolean') ||
        !(state.speaker === null || seat(state.speaker)) ||
        (state.phase === 'describe' && !state.alive[state.speaker]) ||
        !descriptions(state.descriptions) ||
        !list(state.history, entry => entry && !Object.hasOwn(entry, 'votes') && Number.isSafeInteger(entry.round) &&
          descriptions(entry.descriptions) && seats(entry.counts, count => count === null || Number.isInteger(count) && count >= 0 && count < n) &&
          (entry.out === null || seat(entry.out))) ||
        !list(state.log, item => item && seat(item.seat) && seat(item.partner) &&
          Number.isSafeInteger(item.round) && typeof item.finale === 'boolean' &&
          ['skip', 'complete', 'cap', 'left'].includes(item.outcome)) ||
        !(state.task === null || state.task && seat(state.task.seat) && seat(state.task.partner) &&
          levels.includes(state.task.level) && typeof state.task.action === 'string' && typeof state.task.part === 'string') ||
        (state.phase === 'task' && !state.task) ||
        !seats(secret.assignments, a => a && sides.includes(a.side) &&
          (a.side === 'blank' ? a.word === null : typeof a.word === 'string' && words[secret.level].flat().includes(a.word))) ||
        !(Array.isArray(secret.votes) && (secret.votes.length === 0 || ballot(secret.votes))) ||
        (['vote', 'reveal'].includes(state.phase) && !ballot(secret.votes)) ||
        !list(secret.ballots, ballot) || secret.ballots.length !== state.history.length ||
        !list(secret.finale, seat)) return false;
    const counts = side => secret.assignments.filter(a => a.side === side).length;
    const { undercover = 1, blank = false } = secret.settings;
    const civilianWords = new Set(secret.assignments.filter(a => a.side === 'civilian').map(a => a.word));
    const undercoverWords = new Set(secret.assignments.filter(a => a.side === 'undercover').map(a => a.word));
    if (counts('undercover') !== undercover || counts('blank') !== Number(blank) ||
        civilianWords.size !== 1 || undercoverWords.size !== 1 ||
        !words[secret.level].some(([a, b]) => (civilianWords.has(a) && undercoverWords.has(b)) ||
          (civilianWords.has(b) && undercoverWords.has(a))) ||
        state.alive.some((on, seat) => on ? state.eliminated[seat] !== null : state.eliminated[seat] !== secret.assignments[seat].side)) return false;
    const pairs = new Map(Object.values(words).flat().map(pair => [pair.join('|'), pair]));
    if (secret.drawHistory && (!list(secret.drawHistory.used, id => pairs.has(id)) || !pairs.has(secret.drawHistory.last))) return false;
    if (secret.drawHistory) draws.set(key, {
      used: new Set(secret.drawHistory.used.map(id => pairs.get(id))), last: pairs.get(secret.drawHistory.last),
    });
    tables.set(state, {
      assignments: secret.assignments.map(a => ({ ...a })), level: secret.level,
      key, random, settings: { ...secret.settings }, votes: secret.votes.slice(),
      ballots: secret.ballots.map(v => v.slice()), finale: secret.finale.slice(),
    });
    revision = Math.max(revision, state.revision);
    return true;
  }

  return { roles, maxDescription, validSettings, initGame, handleMove, limit, playerView, getPendingActors,
    onPlayerLeft, exportTable, restoreTable };
})();
if (typeof module === 'object') module.exports = CoupleUndercover;
