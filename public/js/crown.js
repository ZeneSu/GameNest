const Crown = (() => {
  const server = typeof module === 'object';
  const modeLib = server ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const presets = server ? require('./party-roles') : ROLE_PRESETS;
  const random = server ? require('node:crypto').randomInt : max => Math.floor(Math.random() * max);
  // Keep the entire deal out of serializable state, including debug and lobby paths.
  const deals = new WeakMap();
  const levels = ['light', 'medium', 'heavy'];
  const themes = {
    couple: {
      light: [
        '{A}用三个词描述初见，{B}把它们串成一句情话。',
        '{A}隔空递出一张车票，{B}说出两人的约会终点。',
        '{A}给{B}起一个只在月光下使用的昵称。'
      ],
      medium: [
        '{A}邀请{B}勾住小指，约定下一次散步的时间。',
        '{A}在{B}掌心写一个字，请对方猜猜心愿。',
        '{A}和{B}轻靠肩头，轮流说一件想一起做的小事。'
      ],
      heavy: [
        '{A}邀请{B}拥抱三个心跳，再轻声说晚安。',
        '{A}问过{B}后，在对方额头留下一个早安吻。',
        '{A}和{B}相拥，轮流在耳边说一句喜欢的理由。'
      ]
    },
    masquerade: {
      light: [
        '{A}扮演神秘来客，向{B}发出一封让舞伴吃醋的邀约。',
        '{A}替{B}编一个迟到的理由，假装两人刚从舞会溜走。',
        '{A}用假装吃醋的口吻，问{B}今晚第一支舞留给谁。'
      ],
      medium: [
        '{A}向{B}伸手邀舞，牵手一步后假装被舞伴撞见。',
        '{A}在{B}掌心画一把钥匙，约定假面舞会的秘密入口。',
        '{A}与{B}背靠背，各说一句被误认成恋人时的台词。'
      ],
      heavy: [
        '{A}询问{B}是否愿意用一个手背吻封存假面舞会的秘密。',
        '{A}邀请{B}短暂相拥，演一场舞伴回头前的告别。',
        '{A}靠近{B}耳边，低声说出一段虚构的私奔计划。'
      ]
    }
  };

  function roles(count, mode = 'swap') {
    if (![2, 3, 4].includes(count)) throw new RangeError('需要 2–4 人');
    if (modeLib && modeLib.isCouple(mode)) return modeLib.coupleRoles(count);
    if (count === 2) return ['恋人甲', '恋人乙'];
    if (count === 3) return Object.values(presets['3p_hwb']);
    if (count === 4) return Object.values(presets['4p_swap']);
    throw new RangeError('需要 2–4 人');
  }

  function templates(count, cap, mode = 'swap') {
    const couple = modeLib && modeLib.isCouple(mode);
    const theme = couple || count === 2 ? themes.couple : themes.masquerade;
    const list = levels.slice(0, levels.indexOf(cap) + 1).flatMap(level =>
      theme[level].map((text, index) => ({ id: level + index, level, text })));
    return couple ? modeLib.filterList(list, mode, card => card.text) : list;
  }

  function initGame(state, count, cap = 'light', mode = state._mode || 'swap') {
    const labels = roles(count, mode);
    const numbers = labels.map((_, i) => i + 1);
    for (let i = count - 1; i > 0; i--) {
      const j = random(i + 1);
      [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
    }
    deals.set(state, { numbers, king: random(count) });
    Object.assign(state, {
      _mode: mode,
      roles: labels, cap, phase: 'command', command: null, winner: null,
      round: (state.round || 0) + 1, revision: (state.revision ?? random(1000000000)) + 1
    });
  }

  function playerView(state, seat) {
    const { roles, cap, phase, command, winner, round, revision } = state;
    const deal = deals.get(state);
    let mine = null;
    if (deal && Number.isInteger(seat) && seat >= 0 && seat < roles.length) {
      const crowned = deal.king === seat;
      mine = { crowned, number: crowned && phase === 'command' ? null : deal.numbers[seat] };
    }
    const revealed = phase === 'execute' && deal && command
      ? command.targets.map(target => ({ target, seat: deal.numbers.indexOf(target) }))
      : null;
    return { roles, cap, phase, command, winner, round, revision, mine, revealed, skippedRounds: state.skippedRounds || [] };
  }

  function finish(state, phase) {
    deals.delete(state);
    state.phase = phase;
    state.command = null;
    state.revision++;
  }

  function limit(state, cap) {
    if (levels.indexOf(cap) >= levels.indexOf(state.cap)) return false;
    state.cap = cap;
    if (state.command && levels.indexOf(state.command.level) > levels.indexOf(cap)) finish(state, 'cancelled');
    else state.revision++;
    return true;
  }

  function handleMove(move, state, seat) {
    const invalid = 'g_invalid_action';
    const count = state.roles.length;
    if (!Number.isInteger(seat) || seat < 0 || seat >= count || state.winner !== null ||
        move?.revision !== state.revision) return invalid;
    if (move.action === 'skip' && deals.has(state)) {
      state.skippedRounds = [state.round, ...(state.skippedRounds || [])].slice(0, 12);
      initGame(state, count, state.cap, state._mode);
    } else if (move.action === 'next' && ['skipped', 'cancelled', 'done'].includes(state.phase)) {
      initGame(state, count, state.cap, state._mode);
    } else if (move.action === 'complete' && state.phase === 'execute') {
      if (!state.command.targets.includes(deals.get(state).numbers[seat])) return invalid;
      finish(state, 'done');
    } else if (move.action === 'issue' && state.phase === 'command' && deals.get(state).king === seat) {
      const card = templates(count, state.cap, state._mode).find(item => item.id === move.id);
      const { a, b } = move;
      if (!card || a === b || ![a, b].every(n => Number.isInteger(n) && n >= 1 && n <= count)) return invalid;
      state.command = {
        level: card.level, targets: [a, b],
        text: card.text.replace('{A}', a + '号').replace('{B}', b + '号')
      };
      state.phase = 'execute';
      state.revision++;
    } else return invalid;
    return null;
  }

  function onPlayerLeft(state) {
    finish(state, 'stopped');
    state.winner = -1;
  }

  function exportDeal(state) {
    const deal = deals.get(state);
    return deal ? { numbers: deal.numbers.slice(), king: deal.king } : null;
  }

  function restoreDeal(state, deal) {
    const count = state?.roles?.length;
    if (!deal || !Number.isInteger(count) || !Array.isArray(deal.numbers) || deal.numbers.length !== count) return false;
    const sorted = deal.numbers.slice().sort((a, b) => a - b);
    if (!sorted.every((n, i) => n === i + 1)) return false;
    if (!Number.isInteger(deal.king) || deal.king < 0 || deal.king >= count) return false;
    deals.set(state, { numbers: deal.numbers.slice(), king: deal.king });
    return true;
  }

  return { roles, templates, initGame, playerView, handleMove, limit, onPlayerLeft, exportDeal, restoreDeal };
})();
if (typeof module === 'object') module.exports = Crown;
