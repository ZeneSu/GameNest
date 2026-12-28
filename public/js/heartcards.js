const HeartCards = (() => {
  const server = typeof module === 'object';
  const party = server ? require('./ghostcard') : OldMaid;
  const random = server ? require('node:crypto').randomInt : n => Math.floor(Math.random() * n);
  const colors = ['莓霞', '松露青', '星海蓝', '杏光'];
  const levels = ['light', 'medium', 'heavy'];
  const tables = new WeakMap();
  const invalid = 'g_invalid_action';
  let revision = 0;

  function deck() {
    const cards = [];
    for (const color of colors) {
      cards.push({ color, face: 0 });
      for (let copy = 0; copy < 2; copy++) {
        for (const face of [1, 2, 3, 4, 5, 6, 7, 8, 9, 'skip', 'reverse', 'pair']) {
          cards.push({ color, face });
        }
      }
      cards.push({ color: null, face: 'wild' }, { color: null, face: 'four' });
    }
    return cards;
  }

  function shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  function initGame(s, count, cap = 'light', pile = shuffle(deck()), mode = s._mode || 'swap') {
    const roles = party.roles(count, mode);
    const hands = roles.map(() => pile.splice(-7));
    const start = pile.findLastIndex(card => typeof card.face === 'number');
    const [top] = pile.splice(start, 1);
    tables.set(s, { hands, pile, discards: [] });
    Object.assign(s, {
      _mode: mode,
      roles, top, color: top.color, cap, currentPlayer: 0, direction: 1,
      phase: 'play', revision: ++revision, exposed: null, task: null, log: [],
      winner: null, loser: null, order: [], reward: null, penalty: null
    });
  }

  function playable(card, s) {
    return !card.color || card.color === s.color || card.face === s.top.face;
  }

  function draw(s, seat, count) {
    const { pile, hands, discards } = tables.get(s);
    let last;
    while (count--) {
      // The visible top is stored separately and never shuffled back in.
      if (!pile.length) pile.push(...shuffle(discards.splice(0)));
      if (!pile.length) break;
      last = pile.pop();
      hands[seat].push(last);
    }
    return last;
  }

  function next(s, seat) {
    return (seat + s.roles.length + s.direction) % s.roles.length;
  }

  function interaction(s, seat, partner) {
    return { seat, partner, ...party.drawInteraction(s.cap, s.log.at(-1), s._mode, s) };
  }

  // The sole turn exit, including after a suspended final play.
  function advance(s, actor, skip = false) {
    const { hands } = tables.get(s);
    if (!hands[actor].length) {
      s.phase = 'over';
      s.winner = actor;
      s.order = hands.map((_, i) => i).sort((a, b) => hands[a].length - hands[b].length || a - b);
      s.loser = s.order.at(-1);
      s.reward = interaction(s, actor, s.loser);
      s.penalty = interaction(s, s.loser, actor);
      return;
    }
    s.phase = 'play';
    s.currentPlayer = next(s, skip ? next(s, actor) : actor);
    if (s.currentPlayer === s.exposed) s.exposed = null;
  }

  function play(s, seat, move) {
    const { hands, discards } = tables.get(s);
    const hand = hands[seat];
    const { index, color, call } = move;
    if (!Number.isInteger(index) || index < 0 || index >= hand.length) return invalid;
    const card = hand[index];
    if (!playable(card, s)) return invalid;
    if (s.phase === 'drawn' && index !== hand.length - 1) return invalid;
    if (card.color ? color !== undefined : !colors.includes(color)) return invalid;
    if (call !== undefined && (call !== true || hand.length !== 2)) return invalid;

    hand.splice(index, 1);
    discards.push(s.top);
    s.top = card;
    s.color = card.color || color;
    s.exposed = hand.length === 1 && !call ? seat : null;
    const face = card.face;
    if (face === 'reverse') s.direction *= -1;
    const target = next(s, seat);
    if (face === 'pair' || face === 'four') draw(s, target, face === 'pair' ? 2 : 4);
    if (face === 'four') {
      s.task = interaction(s, target, seat);
      s.phase = 'task';
      return;
    }
    const skip = face === 'skip' || face === 'pair' || (face === 'reverse' && hands.length === 2);
    advance(s, seat, skip);
  }

  function apply(move, s, seat, host) {
    const { action } = move;
    if (s.phase === 'over') {
      const entry = seat === s.winner ? s.reward : seat === s.loser ? s.penalty : null;
      if (!entry || entry.skipped || action !== 'skip') return invalid;
      entry.skipped = true;
      return;
    }
    if (action === 'call' && seat === s.exposed) {
      s.exposed = null;
      return;
    }
    const force = action === 'force' && host === true;
    if (s.phase === 'task') {
      const task = s.task;
      const skip = action === 'skip' && [task.seat, task.partner].includes(seat);
      if (!force && !skip && !(action === 'complete' && seat === task.seat)) return invalid;
      s.log.push({ ...task, skipped: action !== 'complete' });
      s.task = null;
      return advance(s, task.partner, true);
    }
    if (!['play', 'drawn'].includes(s.phase)) return invalid;
    if (force) {
      s.exposed = null;
      return advance(s, s.currentPlayer);
    }
    if (seat !== s.currentPlayer) return invalid;
    if (action === 'play') return play(s, seat, move);
    if (s.phase === 'drawn') return action === 'keep' ? advance(s, seat) : invalid;
    if (action === 'catch' && s.exposed !== null) {
      draw(s, s.exposed, 2);
      s.exposed = null;
      return;
    }
    if (action !== 'draw' || tables.get(s).hands[seat].some(card => playable(card, s))) return invalid;
    s.exposed = null;
    const card = draw(s, seat, 1);
    if (card && playable(card, s)) s.phase = 'drawn';
    else advance(s, seat);
  }

  function handleMove(move, s, seat, host = false) {
    if (!tables.has(s) || !Number.isInteger(seat) || !s.roles[seat] || move?.revision !== s.revision) return invalid;
    const error = apply(move, s, seat, host);
    if (error) return error;
    s.revision = ++revision;
  }

  function limit(s, cap) {
    if (!levels.includes(cap) || levels.indexOf(cap) >= levels.indexOf(s.cap)) return false;
    s.cap = cap;
    for (const key of ['task', 'reward', 'penalty']) {
      const entry = s[key];
      if (entry && !entry.skipped && levels.indexOf(entry.level) > levels.indexOf(cap)) {
        s[key] = interaction(s, entry.seat, entry.partner);
      }
    }
    s.revision = ++revision;
    return true;
  }

  function playerView(s, seat) {
    if (!tables.has(s)) return null;
    const { hands } = tables.get(s);
    const { roles, top, color, cap, currentPlayer, direction, phase, revision,
      exposed, task, log, winner, loser, order, reward, penalty } = s;
    const mine = Number.isInteger(seat) && hands[seat] ? hands[seat].map(card => ({ ...card })) : [];
    const legal = mine.map((card, i) => seat === currentPlayer && playable(card, s) &&
      (phase === 'play' || (phase === 'drawn' && i === mine.length - 1)));
    return { roles, top, color, cap, currentPlayer, direction, phase, revision, legal, colors,
      exposed, task, log, winner, loser, order, reward, penalty, mine,
      counts: hands.map(hand => hand.length) };
  }

  return { deck, colors, playable, initGame, handleMove, playerView, limit };
})();
if (typeof module === 'object') module.exports = HeartCards;
