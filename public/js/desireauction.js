'use strict';

const DesireAuction = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const roles = ['伴侣甲', '伴侣乙', '特邀嘉宾甲', '特邀嘉宾乙'];
  const tags = ['告白', '吃醋', '幻想', '表演'];
  const cards = [];
  function add(level, tag, prompts) {
    for (const text of prompts) {
      cards.push({ level, tags: [tag], actor: '成交者', target: '下一席', text });
    }
  }
  add(1, '告白', [
    '把对方比作一种甜点，说出你最喜欢的那一口。',
    '说一句只有你们听得懂的约会开场白。',
    '挑一个适合对方的浪漫电影片名，解释你的选择。'
  ]);
  add(1, '吃醋', [
    '若有人抢走双人座的另一张票，你会用哪句俏皮话讨回来？',
    '告诉对方，你吃一点点醋时最明显的小动作。',
    '对方收到匿名花束，你会猜卡片上写了什么？'
  ]);
  add(1, '幻想', [
    '替对方设计一场假面舞会的暗号。',
    '如果今晚有神秘嘉宾，说说你会给对方留哪个座位。',
    '想象你们在拍卖一段黄昏，告诉对方你想去哪里。'
  ]);
  add(1, '表演', [
    '用拍卖师的口吻向对方推介一次烛光晚餐。',
    '向对方演示一个隔着舞池也认得出的招手动作。',
    '用三种不同语气邀请对方喝一杯茶。'
  ]);
  add(2, '告白', [
    '说出对方在聚会上最容易让你分心的一个细节。',
    '用一句悄悄话的音量，告诉对方你想独享的十分钟。',
    '为对方写一句即兴情书，以“散场以后”开头。'
  ]);
  add(2, '吃醋', [
    '对方把第一支舞留给了别人，说出你想听到的安抚。',
    '假如情敌也来竞拍，告诉对方你最怕输掉的约会环节。',
    '对方与别人交换了暗号，你会怎样开口询问？'
  ]);
  add(2, '幻想', [
    '编一段三人共乘末班车的故事，让对方选择结局。',
    '想象一场交换舞伴的晚宴，说出你希望对方守住的约定。',
    '为你和对方设计一个从热闹派对偷偷退场的计划。'
  ]);
  add(2, '表演', [
    '扮演刚刚重逢的旧日恋人，用一句话邀请对方再见面。',
    '用广播剧的声音念给对方听：“今晚我只为你举一次牌。”',
    '演一段在舞会门口等对方赴约的无声独白。'
  ]);
  add(3, '告白', [
    '向对方坦白一件你渴望被偏爱、却很难主动提出的事。',
    '对方只能带走你的一句真心话，说出你最怕被误解的心意。',
    '告诉对方，当亲密感消退时，你最希望怎样重新靠近。'
  ]);
  add(3, '吃醋', [
    '假设伴侣当面夸另一位追求者更懂自己，向对方说出你的第一反应和底线。',
    '若伴侣和嘉宾约会归来，告诉对方你最想知道和最不愿听的各一个细节。',
    '把对方当作伴侣，说出在三人关系中最让你没有安全感的一刻。'
  ]);
  add(3, '幻想', [
    '虚构一封给伴侣的信，向对方读出你在旁观约会前需要的承诺。',
    '构想一场只存在于故事里的换伴舞会，向对方描述你会在哪一刻喊停。',
    '设想一段三角恋的最后一夜，告诉对方你决定把钥匙留给谁。'
  ]);
  add(3, '表演', [
    '扮演错过最后一支舞的伴侣，向对方演出从强颜欢笑到说出真心的转折。',
    '扮演一位神秘追求者，向对方作最后一次告白，再体面退场。',
    '一人分饰伴侣与嘉宾，向对方演出两种截然不同的挽留。'
  ]);

  function createState() {
    return { phase: 'lobby', players: [], revision: 0, winner: null, frozenBy: null };
  }

  function rolesFor(count, mode = 'swap') {
    if (![2, 3, 4].includes(count)) throw new RangeError('人数应为 2 至 4');
    if (modeLib && modeLib.isCouple(mode)) return modeLib.coupleRoles(count);
    return roles.slice(0, count);
  }

  function initGame(state, count, rounds = state._options?.rounds, mode = state._mode || state._options?.mode || 'swap') {
    const labels = rolesFor(count, mode);
    Object.assign(state, createState(), {
      _mode: mode,
      revision: state.revision + 1, phase: 'consent', round: 0,
      rounds: [5, 10, 15].includes(rounds) ? rounds : 10,
      players: labels.map(role => ({ role, coins: 100, stars: 0, agreed: false })),
      deck: [], card: null, notice: '', currentPlayer: 0, winners: [],
      price: 0, leader: null, revealed: false
    });
  }

  function playerView(state, seat) {
    const { phase, revision, round, rounds, players, currentPlayer, price, leader,
      winner, winners, notice, frozenBy, card, revealed } = state;
    const visible = card && frozenBy === null;
    return {
      phase, revision, round, rounds, currentPlayer, price, leader, winner, winners, notice, frozenBy,
      players: players.map(({ role, coins, stars, agreed, passed }) => ({ role, coins, stars, agreed, passed })),
      lot: visible ? { level: card.level, tags: card.tags } : null,
      card: visible && phase === 'task' && revealed && seat === leader ? card : null
    };
  }

  function finish(state, notice) {
    Object.assign(state, { phase: 'finished', card: null, deck: [], currentPlayer: -1,
      frozenBy: null, notice, winner: state.winners[0] ?? -1 });
  }

  function nextRound(state, random) {
    if (state.round === state.rounds) {
      const scores = state.players.map(p => p.stars * 101 + p.coins);
      const best = Math.max(...scores);
      state.winners = scores.flatMap((score, index) => score === best ? [index] : []);
      return finish(state, state.notice);
    }
    if (!state.deck.length) {
      const level = Math.min(...state.players.map(p => p.level));
      const disabled = new Set(state.players.flatMap(p => p.disabled));
      const activeCards = modeLib && modeLib.isCouple(state._mode)
        ? modeLib.filterList(cards, state._mode, c => c.text)
        : cards;
      state.deck = activeCards.filter(c => c.level <= level && !c.tags.some(tag => disabled.has(tag)));
      if (!state.deck.length) return finish(state, '没有符合所有人边界的拍品，本局和平结束。');
    }
    if (deckLib) {
      const picked = deckLib.pick(state.deck, {
        state,
        namespace: 'desireauction',
        keyOf: c => c.text,
        tierOf: c => c.level,
        round: state.round + 1,
        randomInt: random,
      });
      const idx = state.deck.indexOf(picked);
      state.card = idx >= 0 ? state.deck.splice(idx, 1)[0] : state.deck.splice(random(state.deck.length), 1)[0];
    } else {
      state.card = state.deck.splice(random(state.deck.length), 1)[0];
    }
    state.currentPlayer = state.round % state.players.length;
    state.round++;
    state.phase = 'bidding';
    state.leader = null;
    state.price = 0;
    state.revealed = false;
    for (const player of state.players) player.passed = false;
  }

  // The high bidder stands on their offer while the remaining seats decide.
  function advanceBid(state) {
    const { players, leader } = state;
    for (let i = 0; i < players.length; i++) {
      state.currentPlayer = (state.currentPlayer + 1) % players.length;
      if (!players[state.currentPlayer].passed && state.currentPlayer !== leader) return;
    }
    state.phase = 'settlement';
    if (leader === null) {
      state.notice = '流拍 · 无人扣币';
      state.card = null;
      return;
    }
    state.currentPlayer = leader;
    const buyer = players[leader];
    buyer.coins -= state.price;
    state.card = { ...state.card, actor: buyer.role, target: players[(leader + 1) % players.length].role };
    state.notice = buyer.role + ' 以 ' + state.price + ' 币成交';
  }

  function handleMove(move, state, seat, random, isHost = false) {
    const invalid = 'g_invalid_action';
    const player = state.players[seat];
    if (!Number.isInteger(seat) || !player || move?.revision !== state.revision ||
        ['lobby', 'finished'].includes(state.phase)) return invalid;
    const { action } = move;
    if (state.frozenBy !== null) {
      if (seat !== state.frozenBy && !isHost) return invalid;
      if (action === 'resume') state.frozenBy = null;
      else if (action === 'end') finish(state, '本局和平结束');
      else return invalid;
    } else if (action === 'freeze') {
      state.frozenBy = seat;
      state.revealed = false;
    } else if (state.phase === 'consent') {
      const { adult, willing, level, disabled = [] } = move;
      if (action !== 'agree' || player.agreed || adult !== true || willing !== true ||
          ![1, 2, 3].includes(level) || !Array.isArray(disabled) || disabled.length > tags.length ||
          !disabled.every(tag => tags.includes(tag))) return invalid;
      Object.assign(player, { agreed: true, level, disabled });
      state.currentPlayer = state.players.findIndex(p => !p.agreed);
      if (state.currentPlayer < 0) nextRound(state, random);
    } else if (seat !== state.currentPlayer) return invalid;
    else if (state.phase === 'bidding') {
      if (player.passed || seat === state.leader) return invalid;
      if (action === 'pass') player.passed = true;
      else if (action === 'bid' && Number.isInteger(move.amount) &&
          move.amount >= state.price + 10 && move.amount <= player.coins) {
        state.leader = seat;
        state.price = move.amount;
      } else return invalid;
      advanceBid(state);
    } else if (state.phase === 'settlement' && state.leader === null && action === 'next') {
      nextRound(state, random);
    } else if (state.leader === seat && ['settlement', 'task'].includes(state.phase)) {
      if (action === 'reveal' && !state.revealed) {
        state.phase = 'task';
        state.revealed = true;
      } else if (action === 'skip' || (action === 'complete' && state.revealed)) {
        if (action === 'complete') player.stars++;
        else player.coins = Math.max(0, player.coins - 10);
        state.notice = player.role + (action === 'complete' ? ' 完成任务，心动星 +1' : ' 跳过任务，扣除至多 10 币');
        nextRound(state, random);
      } else return invalid;
    } else return invalid;
    state.revision++;
    return null;
  }

  return { createState, initGame, handleMove, playerView, finish, tags, cards };
})();
if (typeof module === 'object') module.exports = DesireAuction;
