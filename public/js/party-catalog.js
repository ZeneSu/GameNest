const PartyCatalog = (() => {
  const ALL = '全部';
  const VIBES = ['轻松破冰', '亲密升温', '棋盘博弈'];
  const SWAP_FILTERS = ['3人局', '4人局'];
  const SWAP_COUNTS = { '3人局': 3, '4人局': 4 };

  const entries = {
    truthdare: { coverAlt: '烛光、红玫瑰与两张装饰纸牌', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '真心话 大冒险 真心话与大冒险 tod' },
    partyludo: { coverAlt: '红酒色桌面上的飞行棋棋盘与烛光', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '飞行棋 ludo' },
    peachslots: { coverAlt: '显示三颗红心的金色三列老虎机', vibe: '亲密升温', swapPlayers: [3, 4], aliases: '桃色老虎机 拉霸 slots' },
    ghostcard: { coverAlt: '酒红色背景上黑色鬼牌与金边纸牌', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '鬼牌 抽王八' },
    heartcards: { coverAlt: '酒红色背景上的红桃与其他花色扑克牌', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '心动牌 uno' },
    lovedice: { coverAlt: '木桌上的黑色骰盅、散落的骰子和铜铃', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '大话骰 吹牛 色子' },
    posedice: { coverAlt: '酒红色背景上的四颗金边红黑骰子', vibe: '亲密升温', swapPlayers: [3, 4], aliases: '姿势色子 姿势骰子' },
    partywheel: { coverAlt: '酒红、金色相间的十二格转盘', vibe: '亲密升温', swapPlayers: [3, 4], aliases: '幸运轮盘 大转盘' },
    couplemono: { coverAlt: '骰子图标占位，暂无专属封面', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '情侣大富翁 心动大富翁 monopoly' },
    adventure: { coverAlt: '烛光环绕的酒红色方形冒险棋棋盘', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '冒险飞行棋' },
    couplequiz: { coverAlt: '酒红色背景上的红桃与其他花色扑克牌', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '默契测试' },
    coupleundercover: { coverAlt: '暖灯下围桌讨论、相互指认的玩家', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '谁是卧底 白板 情侣绿帽 卧底猜词' },
    pairquiz: { coverAlt: '两颗带金色点数的红骰子', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '配对问答' },
    couplebomb: { coverAlt: '木桌上排列着数字方块的猜数装置', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '猜数字' },
    desireauction: { coverAlt: '带心形徽记的金色拍卖槌与底座', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '竞拍' },
    permission: { coverAlt: '烛光桌面上散放的酒红色与深绿色任务卡', vibe: '亲密升温', swapPlayers: [3, 4], aliases: '授权指令 许可卡 指令卡' },
    ledgeraffair: { coverAlt: '烛光桌面上带金色搭扣的酒红色账本', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '密室帐本 双盲对账 明账暗账' },
    greenhat: { coverAlt: '烛光桌上的两只高脚杯与成对心形物件', vibe: '亲密升温', swapPlayers: [], aliases: '绿帽 NTR 心动试探 情侣试探' },
    mooncourt: { coverAlt: '镶彩色宝石的金色王冠', vibe: '轻松破冰', swapPlayers: [3, 4], aliases: '国王游戏 国王庭院 国王命令 抽签 king 月夜 敕令 Moon Court' },
    redline: { coverAlt: '烛光桌面上的信纸、红丝线和封印', vibe: '棋盘博弈', swapPlayers: [3, 4], aliases: '红线口供 匿名供词 找伪装者' },
  };

  function chips(mode = 'couple') {
    return [ALL, ...(mode === 'swap' ? SWAP_FILTERS : VIBES)];
  }

  function describe(game, limits) {
    if (!entries[game.id]) return game;
    const { vibe, swapPlayers, aliases, coverAlt } = entries[game.id];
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
      coverAlt,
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
