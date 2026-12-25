// Shared turn rules for the local table and the Node room adapter.
const LoveDice = (() => {
  const faces = [2, 3, 4, 5, 6, 1];
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const cards = {
    light: [
      '替对方的骰盅取一个只有今晚才懂的甜昵称。',
      '用一句天气预报，播报心动时的温度。',
      '把刚才那一叫改写成一句约会邀请。'
    ],
    medium: [
      '想象两人躲在同一把伞下，轻声说一句舍不得雨停的理由。',
      '给心上人录一段想象中的电台点歌词，最后念出昵称。',
      '演一次电梯门快关时的回眸，留下一句下次见面的暗号。'
    ],
    heavy: [
      '邀请搭档与你对视三秒，再低声说出今晚最让你心跳加速的瞬间。',
      '若彼此愿意，掌心相贴，轮流补完“如果现在只剩我们……”',
      '演一场舞会散场后的告白，停在将吻未吻的那句台词。'
    ]
  };
  const theatre = {
    light: ['给这场虚构的三角恋起个片名，用预告片口吻念出来。', '以旁白身份替吃醋的主角点一首歌。'],
    medium: ['扮演收到两张舞会请柬的主角，念出一封暧昧的回信。', '假装撞见恋人向别人眨眼，用一句俏皮话抢回镜头。'],
    heavy: ['独演两位追求者的耳语，分别说一句让主角想留下的情话。', '想象舞伴被情敌邀走，望向空椅子，说出藏了一晚的心事。']
  };

  // Keep sealed cups out of serializable state, including debug snapshots.
  const cups = new WeakMap();
  const random = typeof module === 'object' ? require('node:crypto').randomInt :
    max => Math.floor(Math.random() * max);

  function roles(count) {
    if (![2, 3, 4].includes(count)) throw new RangeError('需要 2–4 人');
    return count === 2 ? ['恋人 A', '恋人 B'] : ['女主', '男主', '第三者', '旁白'].slice(0, count);
  }

  function deal(state) {
    state.round++;
    state.bid = state.result = state.task = null;
    cups.set(state, state.roles.map(() => Array.from({ length: 5 }, () => random(6) + 1)));
  }

  function initGame(state, count) {
    Object.assign(state, { roles: roles(count), losses: Array(count).fill(0), winner: null,
      currentPlayer: 0, round: 0, revision: 0 });
    deal(state);
  }

  function playerView(state, seat) {
    const { roles, losses, winner, currentPlayer, round, revision, bid, result, task } = state;
    return { roles, losses, winner, currentPlayer, round, revision, bid, result, task,
      mine: result ? null : cups.get(state)?.[seat] || null };
  }

  function legal(bid, qty, face, max) {
    if (!Number.isInteger(qty) || qty < 1 || qty > max || !faces.includes(face)) return false;
    return !bid || qty > bid.qty || (qty === bid.qty && faces.indexOf(face) > faces.indexOf(bid.face));
  }

  function resolve(hands, bid, challenger) {
    const counts = hands.map(hand => hand.filter(die => die === bid.face || die === 1).length);
    const total = counts.reduce((sum, n) => sum + n, 0);
    return { hands, counts, total, challenger, loser: total >= bid.qty ? challenger : bid.seat };
  }

  function draw(state, cap) {
    const pool = [];
    for (const level of Object.keys(levels)) {
      const texts = state.roles.length > 2 ? cards[level].concat(theatre[level]) : cards[level];
      for (const text of texts) if (text !== state.task?.text) pool.push({ level, text });
      if (level === cap) break;
    }
    state.task = pool[random(pool.length)];
  }

  function limit(state, cap) {
    const tiers = Object.keys(levels);
    if (!state.task || tiers.indexOf(state.task.level) <= tiers.indexOf(cap)) return false;
    state.task = null;
    state.revision++;
    return true;
  }

  function handleMove(move, state, seat, cap = 'light') {
    if (state.winner !== null || seat !== state.currentPlayer) return 'g_not_your_turn';
    if (move?.revision !== state.revision || !Object.hasOwn(levels, cap)) return 'g_invalid_action';
    const { action, qty, face } = move;
    if (state.result) {
      if (action === 'redraw') draw(state, cap);
      else if (action === 'next' || action === 'skip') deal(state);
      else return 'g_invalid_action';
    } else if (action === 'bid' && legal(state.bid, qty, face, state.roles.length * 5)) {
      state.bid = { qty, face, seat };
      state.currentPlayer = (seat + 1) % state.roles.length;
    } else if (action === 'open' && state.bid) {
      state.result = resolve(cups.get(state), state.bid, seat);
      cups.delete(state);
      state.currentPlayer = state.result.loser;
      state.losses[state.currentPlayer]++;
      draw(state, cap);
    } else return 'g_invalid_action';
    state.revision++;
  }

  function leave(state) {
    cups.delete(state);
    state.winner = -1;
    state.currentPlayer = -1;
    state.task = null;
  }

  return { faces, levels, roles, initGame, playerView, legal, resolve, handleMove, limit, leave };
})();
if (typeof module === 'object') module.exports = LoveDice;
