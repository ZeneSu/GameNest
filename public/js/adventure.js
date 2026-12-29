const Adventure = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);

  const outer = [
    '捷径', '真心', '岔路', '事件', '挑战', '真心', '追击',
    '挑战', '陷阱', '结盟', '真心', '事件', '挑战', '投票',
    '真心', '岔路', '捷径', '挑战', '追击', '真心', '陷阱',
    '结盟', '事件', '挑战', '投票', '真心', '追击', '挑战'
  ];
  // Inner shortcuts. Each leaves an outer gate and rejoins the outer ring further on.
  const branches = [
    { gate: 3, exit: 13, name: '内圈快道', tiles: ['挑战', '追击', '陷阱', '结盟', '真心', '挑战'] },
    { gate: 16, exit: 26, name: '内圈险道', tiles: ['追击', '挑战', '陷阱', '投票', '挑战', '捷径'] },
  ];

  const board = [];
  outer.forEach((type, i) => {
    const id = i + 1;
    board.push({ id, type, ring: 'outer', label: id, next: id + 1, prev: id - 1, progress: id, fork: null, lane: 0 });
  });
  branches.forEach((branch, laneIndex) => {
    const start = board.length + 1;
    const span = branch.exit - branch.gate;
    const lane = laneIndex + 1;
    const gate = board[branch.gate - 1];
    gate.fork = start;
    gate.lane = lane;
    branch.entry = start;
    branch.last = start + branch.tiles.length - 1;
    branch.tiles.forEach((type, i) => {
      const id = start + i;
      board.push({
        id, type, ring: 'inner', label: i + 1, lane,
        next: i === branch.tiles.length - 1 ? branch.exit : id + 1,
        prev: i === 0 ? branch.gate : id - 1,
        progress: branch.gate + ((i + 1) / (branch.tiles.length + 1)) * span,
        fork: null,
      });
    });
  });
  const GOAL = board.length + 1;
  board.push({ id: GOAL, type: '终点', ring: 'goal', label: GOAL, next: GOAL, prev: outer.length, progress: outer.length + 1, fork: null, lane: 0 });
  board[outer.length - 1].next = GOAL;
  const track = board.map(cell => cell.type);
  const cellAt = id => board[id - 1] || null;
  const progressOf = id => (id ? board[id - 1].progress : 0);

  const roles = {
    2: ['妻子', '第三者'],
    3: ['丈夫', '妻子', '第三者'],
    4: ['丈夫', '妻子', '第三者', '闺蜜']
  };

  const CARD_FOR = { 真心: '真心', 挑战: '挑战', 事件: '事件', 追击: '挑战', 岔路: '真心' };
  const ALLY_TURNS = 2;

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
      card: null, winner: null, die: null, lastDie: null, rolls: 0, boosted: false, helper: null, notice: '', revision: state.revision + 1,
      link: null, tile: null, choice: null, vote: null, voteCount: 0, trail: [], turn: 0,
      players: labels.map(role => ({ role, position: 0, score: 0, ally: null, allyLeft: 0, agreed: false }))
    });
  }

  function playerView(state, seat) {
    const { card, vote, ...view } = state;
    const open = state.frozenBy === null;
    const visible = card && open && (seat === state.currentPlayer || card.type === '事件');
    let shownVote = null;
    if (vote && open) {
      const voted = Object.keys(vote.ballots).map(Number);
      shownVote = { id: vote.id, kind: vote.kind, voted, mine: vote.ballots[seat] ?? null };
    }
    return { ...view, card: visible ? card : null, vote: shownVote };
  }

  function others(state, seat) {
    return state.players.map((_, i) => i).filter(i => i !== seat);
  }

  function name(state, seat) {
    return state.players[seat].role;
  }

  function allied(state, a, b) {
    return b != null && state.players[a].ally === b;
  }

  // The nearest opponent ahead; the leader looks back to the closest chaser.
  function nearestRival(state, seat, avoidAlly = false) {
    const me = progressOf(state.players[seat].position);
    let pool = others(state, seat);
    if (avoidAlly) {
      const free = pool.filter(i => !allied(state, seat, i));
      if (free.length) pool = free;
    }
    const gap = i => {
      const d = progressOf(state.players[i].position) - me;
      return d >= 0 ? d : 100 - d;
    };
    const n = state.players.length;
    const order = i => (i - seat + n) % n;
    return pool.sort((a, b) => gap(a) - gap(b) || order(a) - order(b))[0];
  }

  function finish(state, seat) {
    state.phase = 'finished';
    state.winner = seat;
    state.players[seat].position = GOAL;
    state.step = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.tile = null;
  }

  // Reward and penalty moves never trigger the cell they land on.
  // A linked player who cannot move any further takes the change in points.
  function shift(state, seat, steps) {
    const player = state.players[seat];
    let pos = player.position;
    for (let i = 0; i < Math.abs(steps); i++) {
      if (steps > 0) {
        const nextPos = pos ? cellAt(pos).next : 1;
        if (nextPos === GOAL) {
          if (seat === state.currentPlayer) { pos = GOAL; }
          break;
        }
        pos = nextPos;
      } else {
        if (!pos) break;
        pos = cellAt(pos).prev;
      }
    }
    if (pos === player.position && steps && seat !== state.currentPlayer) player.score += Math.sign(steps);
    player.position = pos;
    return pos === GOAL;
  }

  function breakAlly(state, seat) {
    const a = state.players[seat];
    if (a.ally == null) return;
    const b = state.players[a.ally];
    if (b.ally === seat) { b.ally = null; b.allyLeft = 0; }
    a.ally = null;
    a.allyLeft = 0;
  }

  function next(state) {
    const done = state.players[state.currentPlayer];
    if (done.ally != null) {
      done.allyLeft -= 1;
      if (done.allyLeft <= 0) {
        state.notice += ' · ' + done.role + '的同盟到期';
        breakAlly(state, state.currentPlayer);
      }
    }
    state.die = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.link = null;
    state.tile = null;
    state.step = 'roll';
    state.turn += 1;
    state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
  }

  function endTurn(state) {
    const actor = state.players[state.currentPlayer];
    if (actor.position === GOAL) {
      state.notice = actor.role + ' 抵达王冠终点';
      return finish(state, state.currentPlayer);
    }
    next(state);
  }

  function previewLanding(from, steps, first) {
    let pos = first;
    for (let i = 1; i < steps && pos !== GOAL; i++) pos = cellAt(pos).next;
    return pos;
  }

  function walk(state, steps, random, pick = null) {
    const player = state.players[state.currentPlayer];
    let forced = pick;
    while (steps > 0) {
      const here = cellAt(player.position);
      let to;
      if (!here) to = 1;
      else if (forced != null) { to = forced; forced = null; }
      else if (here.fork) {
        state.choice = {
          kind: 'route',
          remaining: steps,
          options: [
            { id: 'outer', to: here.next, landing: previewLanding(here.id, steps, here.next) },
            { id: 'inner', to: here.fork, landing: previewLanding(here.id, steps, here.fork) },
          ],
        };
        state.step = 'choice';
        state.notice = player.role + ' 来到岔路口 · 还剩 ' + steps + ' 步';
        return;
      } else to = here.next;
      player.position = to;
      state.trail.push(to);
      steps -= 1;
      if (to === GOAL) {
        state.notice = player.role + ' 掷出 ' + state.die + ' · 抵达王冠终点';
        return finish(state, state.currentPlayer);
      }
    }
    land(state, random);
  }

  function roll(state, player, move, random) {
    state.die = random(6) + 1;
    state.lastDie = state.die;
    state.rolls = (state.rolls || 0) + 1;
    state.trail = [];
    let steps = state.die;
    if (move.boost === true) {
      player.score -= BOOST_COST;
      steps += 1;
      state.boosted = true;
      const helper = player.ally != null ? player.ally : nearestRival(state, state.currentPlayer);
      state.players[helper].score += 1;
      state.helper = helper;
    } else state.boosted = false;
    walk(state, steps, random);
  }

  const BOOST_COST = 4;

  function drawCard(state, type, random) {
    const player = state.players[state.currentPlayer];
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
    const target = state.players[state.link];
    state.card = {
      ...card, text: card.text.replaceAll('{角色}', player.role).replaceAll('{对象}', target.role)
    };
    state.step = 'card';
  }

  function land(state, random) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const cell = cellAt(player.position);
    const type = cell.type;
    state.tile = type;
    const hostile = type === '挑战' || type === '追击' || type === '陷阱';
    const bumped = others(state, seat).find(i => state.players[i].position === player.position);
    let lead = player.role + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + ' · ' + type;

    if (bumped != null) {
      state.link = bumped;
      if (allied(state, seat, bumped)) {
        player.score += 1;
        state.players[bumped].score += 1;
        lead += ' · 与盟友' + name(state, bumped) + '会合各 +1 分';
      } else if (hostile) {
        state.players[bumped].score -= 2;
        player.score += 1;
        lead += ' · 撞上' + name(state, bumped) + '，对方 −2 分';
      } else {
        state.players[bumped].score += 1;
        lead += ' · 偶遇' + name(state, bumped) + '，对方 +1 分';
      }
    } else if (hostile) {
      state.link = nearestRival(state, seat, true);
    } else {
      state.link = player.ally != null ? player.ally : nearestRival(state, seat);
    }
    state.notice = lead;

    if (CARD_FOR[type]) {
      if (type !== '事件') state.notice += (hostile ? ' · 对上 ' : ' · 牵连 ') + name(state, state.link);
      return drawCard(state, CARD_FOR[type], random);
    }
    if (type === '结盟') {
      const options = others(state, seat);
      if (options.length === 1) return formAlly(state, options[0]);
      state.choice = { kind: 'ally', options: options.map(i => ({ id: i, to: i })) };
      state.step = 'choice';
      state.notice += ' · 选择一位盟友';
      return;
    }
    if (type === '投票') return startVote(state, 'block');

    const link = state.players[state.link];
    if (type === '捷径') {
      shift(state, seat, 2);
      shift(state, state.link, 1);
      state.notice += ' · 自己 +2 格，带上' + link.role + ' +1 格';
    } else if (type === '陷阱') {
      const loss = cell.ring === 'inner' ? 3 : 2;
      if (allied(state, seat, state.link)) {
        shift(state, seat, -(loss - 1));
        link.score -= 1;
        state.notice += ' · 盟友' + link.role + '替你分担，自己 −' + (loss - 1) + ' 格，盟友 −1 分';
      } else {
        shift(state, seat, -loss);
        shift(state, state.link, -1);
        state.notice += ' · 自己 −' + loss + ' 格，连累' + link.role + ' −1 格';
      }
    }
    endTurn(state);
  }

  function formAlly(state, target) {
    const seat = state.currentPlayer;
    breakAlly(state, seat);
    breakAlly(state, target);
    const a = state.players[seat];
    const b = state.players[target];
    a.ally = target;
    b.ally = seat;
    // Count the forming turn as the first one.
    a.allyLeft = ALLY_TURNS + 1;
    b.allyLeft = ALLY_TURNS + 1;
    state.link = target;
    state.choice = null;
    shift(state, seat, 1);
    shift(state, target, 1);
    state.notice = a.role + ' 与 ' + b.role + ' 结成同盟 · 各 +1 格';
    endTurn(state);
  }

  function startVote(state, kind) {
    state.card = null;
    state.voteCount = (state.voteCount || 0) + 1;
    const voteKind = state.players.length === 2 ? 'duet' : kind;
    state.vote = { id: state.voteCount, kind: voteKind, ballots: {} };
    state.step = 'vote';
    state.notice += voteKind === 'duet' ? ' · 进入双人默契局' : voteKind === 'boost' ? ' · 全员投票助推一人' : ' · 全员投票拦截一人';
  }

  function settleVote(state) {
    const vote = state.vote;
    if (vote.kind === 'duet') {
      const [a, b] = [vote.ballots[0], vote.ballots[1]];
      const [p0, p1] = state.players;
      if (a == null || b == null) state.notice = '默契局未完成，本回合跳过';
      else if (a === 'share' && b === 'share') {
        shift(state, 0, 2); shift(state, 1, 2);
        p0.score += 1; p1.score += 1;
        state.notice = '两人默契同心 · 各 +2 格 +1 分';
      } else if (a === 'solo' && b === 'solo') {
        shift(state, 0, -1); shift(state, 1, -1);
        state.notice = '两人各自抢跑 · 各 −1 格';
      } else {
        const solo = a === 'solo' ? 0 : 1;
        const share = 1 - solo;
        shift(state, solo, 2);
        state.players[share].score += 1;
        state.notice = name(state, solo) + ' 抢跑 +2 格 · ' + name(state, share) + ' 同心 +1 分';
      }
      return endTurn(state);
    }
    const tally = new Map();
    for (const target of Object.values(vote.ballots)) tally.set(target, (tally.get(target) || 0) + 1);
    if (!tally.size) {
      state.notice = '无人投票，本回合跳过';
      return endTurn(state);
    }
    const top = Math.max(...tally.values());
    const winners = [...tally.keys()].filter(i => tally.get(i) === top).sort((x, y) => x - y);
    const amount = winners.length > 1 ? 1 : 2;
    const sign = vote.kind === 'boost' ? 1 : -1;
    for (const i of winners) shift(state, i, sign * amount);
    for (const [voter, target] of Object.entries(vote.ballots)) {
      if (winners.includes(target)) state.players[voter].score += 1;
    }
    const who = winners.map(i => name(state, i)).join('、');
    state.notice = '投票结果：' + who + ' ' + (sign > 0 ? '+' : '−') + amount + ' 格 · 投中者 +1 分';
    endTurn(state);
  }

  function resolve(state, completed, by = state.currentPlayer) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const tile = state.tile;
    const inner = cellAt(player.position)?.ring === 'inner' ? 1 : 0;
    if (tile === '事件') {
      for (const participant of state.players) participant.score += completed ? 2 : -1;
      state.notice = completed ? '全员完成 +2 分' : '全员跳过 −1 分';
      if (completed) return startVote(state, 'boost');
      return endTurn(state);
    }
    const linkSeat = state.link;
    const link = state.players[linkSeat];
    const friend = allied(state, seat, linkSeat);
    if (!completed && by !== seat) {
      player.score += 1;
      state.notice = link.role + ' 婉拒了这张卡 · ' + player.role + ' +1 分';
      return endTurn(state);
    }
    if (!completed) {
      player.score -= 1;
      link.score += 1;
      state.notice = player.role + ' 跳过 −1 分 · ' + link.role + ' +1 分';
      return endTurn(state);
    }

    if (tile === '挑战') {
      const gain = 1 + inner;
      player.score += 2;
      shift(state, seat, gain);
      if (friend) {
        shift(state, linkSeat, 1);
        state.notice = player.role + ' 完成 +' + gain + ' 格 · 盟友' + link.role + ' +1 格';
      } else {
        shift(state, linkSeat, -1);
        state.notice = player.role + ' 完成 +' + gain + ' 格 · ' + link.role + ' −1 格';
      }
    } else if (tile === '追击') {
      const gain = 2 + inner;
      shift(state, seat, gain);
      if (friend) {
        player.score += 2;
        shift(state, linkSeat, 1);
        state.notice = player.role + ' 追击完成 +' + gain + ' 格 · 盟友' + link.role + ' +1 格';
      } else {
        player.score += 2;
        link.score -= 1;
        shift(state, linkSeat, -2);
        state.notice = player.role + ' 追上 ' + link.role + ' · 自己 +' + gain + ' 格，对方 −2 格 −1 分';
      }
    } else {
      const gain = 1 + inner;
      player.score += 2;
      link.score += 1;
      shift(state, seat, gain);
      shift(state, linkSeat, 1);
      state.notice = player.role + ' 完成 +' + gain + ' 格 · ' + link.role + ' 同进 +1 格';
    }
    if (player.ally != null && player.ally !== linkSeat) {
      shift(state, player.ally, 1);
      state.notice += ' · 盟友' + name(state, player.ally) + ' +1 格';
    } else if (friend && (tile === '真心' || tile === '岔路')) {
      link.score += 1;
      state.notice += '（同盟 +1 分）';
    }
    endTurn(state);
  }

  function handleVote(move, state, seat) {
    const vote = state.vote;
    if (!vote || move.voteId !== vote.id || vote.ballots[seat] != null) return false;
    if (vote.kind === 'duet') {
      if (move.target !== 'share' && move.target !== 'solo') return false;
    } else if (!Number.isInteger(move.target) || move.target === seat || !state.players[move.target]) return false;
    vote.ballots[seat] = move.target;
    if (state.players.every((_, i) => vote.ballots[i] != null)) settleVote(state);
    return true;
  }

  function handleMove(move, state, seat, random = n => Math.floor(Math.random() * n)) {
    const invalid = 'g_invalid_action';
    if (!Number.isInteger(seat) || !state.players[seat] || !move || !['setup', 'playing'].includes(state.phase)) return invalid;
    // Ballots from several phones can arrive together, so a ballot is keyed to its vote.
    const concurrentVote = move.action === 'vote' && state.phase === 'playing' && state.step === 'vote' && state.frozenBy === null;
    if (!concurrentVote && move.revision !== state.revision) return invalid;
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
    } else if (concurrentVote) {
      if (!handleVote(move, state, seat)) return invalid;
    } else if (state.step === 'card' && move.action === 'skip' && (state.card.type === '事件' || seat === state.link)) {
      resolve(state, false, seat);
    } else if (seat !== state.currentPlayer) return invalid;
    else if (state.step === 'roll' && move.action === 'roll') {
      if (move.boost === true && player.score < BOOST_COST) return invalid;
      roll(state, player, move, random);
    } else if (state.step === 'card' && ['complete', 'skip'].includes(move.action)) {
      resolve(state, move.action === 'complete');
    } else if (state.step === 'choice' && move.action === 'choose') {
      const choice = state.choice;
      const option = choice.options.find(o => o.id === move.option);
      if (!option) return invalid;
      if (choice.kind === 'ally') formAlly(state, option.to);
      else {
        state.choice = null;
        walk(state, choice.remaining, random, option.to);
      }
    } else if (state.step === 'vote' && move.action === 'close-vote' && move.voteId === state.vote.id && state.vote.ballots[seat] != null) {
      settleVote(state);
    } else return invalid;
    state.revision++;
    return null;
  }

  return { createState, initGame, handleMove, playerView, track, cards, board, GOAL, outer, branches, progressOf, BOOST_COST };
})();
if (typeof module === 'object') module.exports = Adventure;
