const PartyCatalog = (() => {
  const entries = {
    truthdare: ['问答', '真心话 大冒险 真心话与大冒险 tod'],
    partyludo: ['棋盘', '飞行棋 ludo'],
    peachslots: ['转盘与抽奖', '桃色老虎机 拉霸 slots'],
    ghostcard: ['牌类', '鬼牌 抽王八'],
    heartcards: ['牌类', '心动牌 uno'],
    lovedice: ['骰子', '大话骰 吹牛 色子'],
    posedice: ['骰子', '姿势色子 姿势骰子'],
    partywheel: ['转盘与抽奖', '幸运轮盘 大转盘'],
    crown: ['牌类', '国王命令 抽签 king'],
    couplemono: ['棋盘', '情侣大富翁 monopoly'],
    adventure: ['棋盘', '冒险飞行棋'],
    couplequiz: ['问答', '默契测试'],
    coupleundercover: ['推理', '谁是卧底 白板 情侣绿帽 卧底猜词'],
    pairquiz: ['问答', '配对问答'],
    couplebomb: ['问答', '猜数字'],
    desireauction: ['拍卖', '竞拍'],
    permission: ['牌类', '授权指令 许可卡 指令卡'],
    ledgeraffair: ['推理', '密室帐本 双盲对账 明账暗账'],
    greenhat: ['牌类', '绿帽 NTR 心动试探 情侣试探'],
    redline: ['推理', '红线口供 匿名供词 找伪装者']
  };

  function describe(game, limits) {
    if (!entries[game.id]) return game;
    const [category, aliases] = entries[game.id];
    const range = limits?.[game.id];
    if (game.id === 'greenhat' && range) {
      return { ...game, ...range, category, aliases, players: `${range.minPlayers} 人` };
    }
    const players = range ? `${range.minPlayers}–${range.maxPlayers} 人` : '';
    return { ...game, ...range, category, aliases, players };
  }

  function matches(game, query, category, extra = '') {
    if (category && category !== game.category) return false;
    const normalize = text => text.toLowerCase().replace(/\s+/g, '');
    return [game.id, game.name, game.aliases, game.category, game.subtitle, game.description,
      ...(game.tags || []), extra].some(value => value && normalize(value).includes(normalize(query)));
  }

  return { describe, matches };
})();
if (typeof module === 'object') module.exports = PartyCatalog;
