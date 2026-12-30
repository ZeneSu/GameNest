const PartyCatalog = (() => {
  const ALL = '全部';
  const VIBES = ['轻松破冰', '亲密升温', '棋盘博弈'];
  const SWAP_FILTERS = ['3人局', '4人局'];
  const SWAP_COUNTS = { '3人局': 3, '4人局': 4 };

  const entries = {
    truthdare: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '真心话 大冒险 真心话与大冒险 tod' },
    partyludo: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '飞行棋 ludo' },
    peachslots: { vibe: '亲密升温', swapPlayers: [3, 4], aliases: '桃色老虎机 拉霸 slots' },
    ghostcard: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '鬼牌 抽王八' },
    heartcards: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '心动牌 uno' },
    lovedice: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '大话骰 吹牛 色子' },
    posedice: { vibe: '亲密升温', swapPlayers: [3, 4], aliases: '姿势色子 姿势骰子' },
    partywheel: { vibe: '亲密升温', swapPlayers: [3, 4], aliases: '幸运轮盘 大转盘' },
    couplemono: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '情侣大富翁 心动大富翁 monopoly' },
    adventure: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '冒险飞行棋' },
    couplequiz: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '默契测试' },
    coupleundercover: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '谁是卧底 白板 情侣绿帽 卧底猜词' },
    pairquiz: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '配对问答' },
    couplebomb: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '猜数字' },
    desireauction: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '竞拍' },
    permission: { vibe: '亲密升温', swapPlayers: [3, 4], aliases: '授权指令 许可卡 指令卡' },
    ledgeraffair: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '密室帐本 双盲对账 明账暗账' },
    greenhat: { vibe: '亲密升温', swapPlayers: [], aliases: '绿帽 NTR 心动试探 情侣试探' },
    mooncourt: { vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '国王游戏 国王庭院 国王命令 抽签 king 月夜 敕令 Moon Court' },
    redline: { vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '红线口供 匿名供词 找伪装者' },
  };

  function chips(mode = 'couple') {
    return [ALL, ...(mode === 'swap' ? SWAP_FILTERS : VIBES)];
  }

  function describe(game, limits) {
    if (!entries[game.id]) return game;
    const { vibe, swapPlayers, aliases } = entries[game.id];
    const range = limits?.[game.id];
    const players = range
      ? (range.minPlayers === range.maxPlayers ? `${range.minPlayers} 人` : `${range.minPlayers}–${range.maxPlayers} 人`)
      : '';
    return {
      ...game,
      ...range,
      vibe,
      swapPlayers: swapPlayers.slice(),
      category: vibe,
      aliases,
      players,
    };
  }

  function matches(game, query, filter, extra = '', mode = 'couple') {
    if (mode === 'couple' && game.id === 'coupleundercover') return false;
    const activeFilter = filter && filter !== ALL ? filter : '';
    if (activeFilter) {
      if (mode === 'swap') {
        const required = SWAP_COUNTS[activeFilter];
        if (!required || !Array.isArray(game.swapPlayers) || !game.swapPlayers.includes(required)) return false;
      } else if (game.vibe !== activeFilter) {
        return false;
      }
    }
    const normalize = text => String(text).toLowerCase().replace(/\s+/g, '');
    const q = normalize(query || '');
    if (!q) return true;
    return [game.id, game.name, game.aliases, game.vibe, game.subtitle, game.description,
      ...(game.tags || []), extra].some(value => value && normalize(value).includes(q));
  }

  return { ALL, VIBES, SWAP_FILTERS, chips, describe, matches };
})();
if (typeof module === 'object') module.exports = PartyCatalog;
