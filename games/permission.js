'use strict';

const { randomInt } = require('node:crypto');
const PartyMode = require('../public/js/party-mode');
const PartyDeck = require('../public/js/party-deck');

const cards = [];
function add(level, prompts) {
  prompts.forEach((text, index) => cards.push({ id: 'permit-' + level + '-' + (index + 1), level, text }));
}

add(1, [
  '用天气预报的口吻播报今天的心情。',
  '为授权者发明一个只在周末生效的超能力。',
  '给这场聚会拟一条六个字的新闻标题。',
  '假装你是猫，用一个动作申请加餐。',
  '为授权者挑一种代表色，说说它像什么。',
  '模仿刚学会走路的机器人向大家问好。',
  '把桌边的一件物品介绍成博物馆的镇馆之宝。',
  '说出一种能让你立刻想到夏天的声音。',
  '用三个词为授权者设计一座花园。',
  '给自己的影子取个艺名并介绍它出场。',
  '用手势演示你最想乘坐的交通工具。',
  '为今晚的月亮编一条请假理由。',
  '假装是电台主持人，为授权者点一首歌。',
  '用慢动作演一次收到惊喜包裹的瞬间。',
  '给自己今天的穿搭起一个菜名。',
  '扮演导游，介绍房间里最不起眼的角落。',
  '给下一场雨安排一段开场白。',
  '用两种语气说“最后一块饼干归你”。',
  '想象你开了一家云朵商店，推销第一件商品。',
  '为今天的相遇设计一个隔空庆祝动作。'
]);
add(2, [
  '告诉授权者，你最想向对方借走一天的本领。',
  '描述一次让你意外感到被照顾的小事。',
  '给授权者策划一场只花十元的下午茶。',
  '说说你在新朋友面前常常藏起来的一面。',
  '用电影旁白介绍授权者给你的第一印象。',
  '讲一件你曾经误会、后来觉得很好笑的事。',
  '描述一个会让你主动放下手机的场景。',
  '以“如果我们迷路了”开头编一段双人旅行。',
  '向授权者示范你最喜欢的鼓励方式。',
  '给三年前的自己留一句迟到的肯定。',
  '说出自己紧张时最希望别人注意到的信号。',
  '为授权者的某个优点颁一座虚构奖杯。',
  '分享一件你愿意为朋友早起去做的事。',
  '演一次你想约人出门却不好意思开口的样子。',
  '用一段餐厅点评形容与你相处的体验。',
  '讲述一个最近让你偷偷得意的小进步。',
  '描述你心目中最舒服的两人沉默时刻。',
  '为授权者挑一本想一起读的书并说出原因。',
  '说说你什么时候最容易被一句谢谢打动。',
  '用一句不带“喜欢”的话表达对某种陪伴的喜欢。'
]);
add(3, [
  '向授权者描述你希望被理解却很少提起的一种疲惫。',
  '说说在亲近的人面前，你最想放下哪一种逞强。',
  '把一句曾经说得太重的话改写成温柔的请求。',
  '描述一次你主动划下界限后感到轻松的经历。',
  '说出你在争执后重新打开话题需要的条件。',
  '给未来的亲密关系写一条关于独处的约定。',
  '以“我也会害怕”开头，说一句想对重要的人说的话。',
  '描述一种你曾经以为是体贴、后来发现是压力的举动。',
  '演练一次拒绝邀请又表达珍惜的对话开头。',
  '说出一个你希望得到安慰而非建议的时刻。',
  '向授权者解释你如何分辨心动和依赖。',
  '回想一次和解，说说其中最难迈出的一步。',
  '描述一件你想慢慢学会向别人求助的事。',
  '说出你决定信任一个人之前会留意的细节。',
  '以“即使不同意”开头，许下一个沟通承诺。',
  '给曾经勉强答应某件事的自己写一句回信。',
  '说说被忽略时你希望怎样提出自己的需要。',
  '描述一个你希望亲近的人先询问再行动的场景。',
  '讲述一次你改变主意后仍然受到尊重的感受。',
  '用一句话向重要的人说明你想共同守护的自由。'
]);

function createState() {
  return { phase: 'lobby', revision: randomInt(2 ** 32), players: [], frozenBy: null, winner: null };
}

function initGame(state, count) {
  if (![2, 3, 4].includes(count)) throw new RangeError('需要 2 至 4 人');
  const level = state._options?.level ?? 1;
  if (![1, 2, 3].includes(level)) throw new RangeError('无效等级');
  const mode = state._mode || state._options?.mode || 'swap';
  const activeCards = PartyMode.filterList(cards, mode, card => card.text);
  Object.assign(state, {
    _mode: mode,
    shared: !!state._options?.shared, level, deck: activeCards.filter(card => card.level <= level),
    players: Array.from({ length: count }, () => ({ score: 0 })),
    round: 0, frozenBy: null, winner: null, winners: [], notice: '', revision: state.revision + 1
  });
  nextRound(state);
}

function finish(state, notice) {
  Object.assign(state, { phase: 'finished', notice, card: null, deck: [], currentPlayer: -1,
    frozenBy: null, handoff: false, winner: state.winners[0] ?? -1 });
}

function enter(state, phase, seat) {
  state.handoff = false;
  state.currentPlayer = seat;
  state.phase = phase;
  state.startedAt = Date.now();
}

function nextRound(state) {
  if (state.round === 10) {
    const best = Math.max(...state.players.map(p => p.score));
    state.winners = state.players.flatMap((p, i) => p.score === best ? [i] : []);
    return finish(state, '十回合完成');
  }
  if (!state.deck.length) return finish(state, '可用指令已抽完，安全结束');
  const picked = PartyDeck.pick(state.deck, {
    state,
    namespace: 'permission',
    keyOf: c => c.id || c.text,
    tierOf: c => c.level,
    round: state.round + 1,
    randomInt,
  });
  const idx = state.deck.indexOf(picked);
  state.card = idx >= 0 ? state.deck.splice(idx, 1)[0] : state.deck.splice(randomInt(state.deck.length), 1)[0];
  state.applicant = state.round % state.players.length;
  state.authorizer = (state.applicant + 1) % state.players.length;
  state.round++;
  state.result = null;
  enter(state, 'apply', state.applicant);
}

function advance(state, action) {
  const skip = action === 'skip';
  switch (state.phase) {
    case 'apply':
      if (!skip && action !== 'apply') return false;
      if (skip) state.result = 'skipped';
      enter(state, 'authorize', state.authorizer);
      break;
    case 'authorize':
      if (state.result === 'skipped') {
        if (action !== 'ack') return false;
      } else {
        if (!['grant', 'deny', 'skip'].includes(action)) return false;
        state.result = skip ? 'skipped' : action;
      }
      enter(state, 'execute', state.applicant);
      break;
    case 'execute':
      if (state.result === 'grant') {
        if (!skip && action !== 'execute') return false;
        state.result = skip ? 'skipped' : 'executed';
      } else if (action !== 'ack') return false;
      enter(state, 'report', state.applicant);
      break;
    case 'report':
      if (action !== 'report' && !skip) return false;
      if (!skip && state.result === 'executed') state.players[state.applicant].score++;
      nextRound(state);
      break;
    default:
      return false;
  }
  if (['skipped', 'deny'].includes(state.result)) state.card = null;
  return true;
}

function handleMove(move, state, seat) {
  const invalid = 'g_invalid_action';
  if (!Number.isInteger(seat) || !state.players[seat] || move?.revision !== state.revision ||
      state.phase === 'finished' || (state.shared && seat !== 0)) return invalid;
  const { action } = move;
  const actor = state.shared ? state.currentPlayer : seat;
  if (state.frozenBy !== null) {
    if (actor !== state.frozenBy) return invalid;
    if (action === 'end') finish(state, '本局已安全结束');
    else if (action === 'resume') {
      state.startedAt += Date.now() - state.pausedAt;
      state.frozenBy = null;
      state.handoff = false;
    } else return invalid;
  } else if (action === 'freeze') {
    state.frozenBy = actor;
    state.pausedAt = Date.now();
  } else if (actor !== state.currentPlayer) return invalid;
  else if (state.handoff) {
    if (action !== 'accept') return invalid;
    state.handoff = false;
  } else if (!advance(state, action)) return invalid;
  state.revision++;
  return null;
}

function playerView(state, seat) {
  const { phase, revision, round, players, applicant, authorizer, currentPlayer, result,
    shared, level, handoff, frozenBy, winners, winner, notice } = state;
  const visible = frozenBy === null && !handoff && seat === (shared ? 0 : currentPlayer);
  const now = frozenBy === null ? Date.now() : state.pausedAt;
  return { phase, revision, round, players, applicant, authorizer, currentPlayer, result,
    shared, level, handoff, frozenBy, winners, winner, notice,
    elapsed: state.startedAt && phase !== 'finished' ? now - state.startedAt : 0,
    card: visible ? state.card : null };
}

module.exports = {
  name: 'permission', minPlayers: 2, maxPlayers: 4, cards,
  createState, initGame, handleMove, playerView,
  getCurrentActor: state => state.frozenBy ?? state.currentPlayer ?? -1,
  onPlayerLeft(state) {
    if (state.phase === 'finished') return;
    finish(state, '有玩家离席，本局安全结束');
    state.revision++;
  }
};

// Keep generic restart, seat and common Freeze commands outside this game's reducer.
module.exports.allows = function (room, ws, type, data) {
  if (!room.players.has(ws)) return false;
  // The server releases the previous seat when switching rooms on one socket.
  if (type === 'create_room' || type === 'join_room') return true;
  if (room.phase === 'playing') {
    return type === 'game_move' ||
      (type === 'return_to_room' && room.state.phase === 'finished' && ws === room.hostWS);
  }
  if (type === 'set_option') {
    return (data?.key === 'level' && [1, 2, 3].includes(data.value)) ||
      (room.options.shared && data?.key === 'count' && [2, 3, 4].includes(data.value));
  }
  if (type === 'start_game') return [...room.players.values()].every(p => !p.disconnectedAt);
  return type === 'player_ready' || type === 'kick_player' || type === 'set_name';
};
