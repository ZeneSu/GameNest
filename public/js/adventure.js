const Adventure = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const track = [
    '普通', '真心', '挑战', '事件', '捷径', '真心', '普通',
    '挑战', '陷阱', '事件', '休息', '真心', '挑战', '普通',
    '捷径', '事件', '挑战', '真心', '陷阱', '休息', '事件',
    '普通', '挑战', '捷径', '真心', '陷阱', '挑战', '终点'
  ];
  const roles = {
    2: ['妻子', '第三者'],
    3: ['丈夫', '妻子', '第三者'],
    4: ['丈夫', '妻子', '第三者', '闺蜜']
  };

  const cards = typeof module === 'object' ? require('./adventure-data') : AdventureCards;

  function createState() {
    return { phase: 'lobby', players: [], revision: 0, winner: null };
  }

  function rolesFor(count, mode = 'swap') {
    if (!roles[count] || !Number.isInteger(count)) throw new RangeError('人数应为 2 至 4');
    if (modeLib && modeLib.isCouple(mode)) return modeLib.coupleRoles(count);
    return roles[count];
  }

  function initGame(state, count, mode = state._mode || state._options?.mode || 'swap') {
    const labels = rolesFor(count, mode);
    Object.assign(state, {
      _mode: mode,
      phase: 'setup', level: null, currentPlayer: 0, step: null, frozenBy: null,
      card: null, winner: null, die: null, notice: '', revision: state.revision + 1,
      players: labels.map(role => ({ role, position: 0, score: 0, rest: false, agreed: false }))
    });
  }

  function playerView(state, seat) {
    const { card, ...view } = state;
    const visible = card && state.frozenBy === null &&
      (seat === state.currentPlayer || card.type === '事件');
    return { ...view, card: visible ? card : null };
  }

  function next(state) {
    state.die = null;
    state.notice = state.notice.replace(/ 掷出 [1-6] · /, ' · ');
    state.card = null;
    state.step = 'roll';
    do {
      state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
      const player = state.players[state.currentPlayer];
      if (!player.rest) break;
      player.rest = false;
      state.notice += ' · ' + player.role + '休息一轮';
    } while (true);
  }

  function finish(state) {
    state.phase = 'finished';
    state.winner = state.currentPlayer;
    state.step = null;
    state.card = null;
  }

  function roll(state, player, random) {
    state.die = random(6) + 1;
    player.position = Math.min(28, player.position + state.die);
    const type = track[player.position - 1];
    state.notice = player.role + ' 掷出 ' + state.die + ' · ' + type;
    if (type === '终点') return finish(state);
    if (['真心', '挑战', '事件'].includes(type)) {
      const activeCards = modeLib && modeLib.isCouple(state._mode)
        ? modeLib.filterList(cards, state._mode, c => c.text)
        : cards;
      const round = deckLib ? deckLib.nextLocalDraw(state, 'adventure:round') : 1;
      const icebreaker = deckLib && deckLib.isIcebreakerRound(state, round);
      const exactPool = activeCards.filter(card => card.type === type && card.level === (icebreaker ? 1 : state.level));
      const pool = exactPool.length ? exactPool : activeCards.filter(card => card.type === type && card.level <= state.level);
      const card = deckLib
        ? deckLib.pick(pool, {
            state,
            namespace: 'adventure:' + type,
            keyOf: c => c.id || c.text,
            tierOf: c => c.level,
            round,
            randomInt: random,
          })
        : pool[random(pool.length)];
      const target = state.players[(state.currentPlayer + 1) % state.players.length];
      state.card = {
        ...card, text: card.text.replaceAll('{角色}', player.role).replaceAll('{对象}', target.role)
      };
      state.step = 'card';
      return;
    }
    if (type === '捷径') {
      player.position += 2;
      state.notice += ' +2 格';
    } else if (type === '陷阱') {
      player.position -= 2;
      state.notice += ' −2 格';
    } else if (type === '休息') {
      player.rest = true;
      state.notice += ' · 下轮停掷';
    }
    next(state);
  }

  function resolve(state, player, completed) {
    const event = state.card.type === '事件';
    const affected = event ? state.players : [player];
    for (const participant of affected) participant.score += completed ? 2 : -1;
    state.notice = (event ? '全员' : player.role) + (completed ? '完成 +2 分' : '跳过 −1 分');
    if (completed && !event) {
      player.position++;
      state.notice += ' · 前进 1 格';
      if (player.position === 28) return finish(state);
    }
    next(state);
  }

  function handleMove(move, state, seat, random = n => Math.floor(Math.random() * n)) {
    const invalid = 'g_invalid_action';
    if (!Number.isInteger(seat) || !state.players[seat] || move?.revision !== state.revision ||
        !['setup', 'playing'].includes(state.phase)) return invalid;
    const player = state.players[seat];
    if (state.frozenBy !== null) {
      if (move.action !== 'resume' || state.frozenBy !== seat) return invalid;
      state.frozenBy = null;
    } else if (move.action === 'freeze') {
      state.frozenBy = seat;
    } else if (state.phase === 'setup') {
      if (move.action === 'level' && seat === 0 && state.level === null && [1, 2, 3].includes(move.level)) {
        state.level = move.level;
      } else if (move.action === 'agree' && state.level && !player.agreed &&
          move.adult === true && move.willing === true && move.canSkip === true) {
        player.agreed = true;
        if (state.players.every(p => p.agreed)) {
          state.phase = 'playing';
          state.step = 'roll';
        }
      } else return invalid;
    } else if (state.step === 'card' && state.card.type === '事件' && move.action === 'skip') {
      resolve(state, player, false);
    } else if (seat !== state.currentPlayer) return invalid;
    else if (state.step === 'roll' && move.action === 'roll') roll(state, player, random);
    else if (state.step === 'card' && ['complete', 'skip'].includes(move.action)) {
      resolve(state, player, move.action === 'complete');
    } else return invalid;
    state.revision++;
    return null;
  }

  return { createState, initGame, handleMove, playerView, track, cards };
})();
if (typeof module === 'object') module.exports = Adventure;
