const Adventure = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const mapLib = typeof module === 'object' ? require('./adventure-maps') : AdventureMaps;

  const DEFAULT_MAP = 'race';
  const base = mapLib.get(DEFAULT_MAP);
  const mapOf = state => mapLib.get(state && state.map) || base;
  // Every move binds the map of its own game before touching the board.
  let M = base;
  const bind = state => { M = mapOf(state); return M; };
  const cellAt = id => M.cellAt(id);

  const roles = {
    2: ['妻子', '第三者'],
    3: ['丈夫', '妻子', '第三者'],
    4: ['丈夫', '妻子', '第三者', '闺蜜']
  };

  const CARD_FOR = { 真心: '真心', 挑战: '挑战', 事件: '事件', 追击: '挑战', 岔路: '真心', 点名: '真心', 决斗: '挑战', 入口: '真心', 抓捕: '挑战' };
  const HOSTILE = new Set(['挑战', '追击', '陷阱', '决斗', '抓捕']);
  const ALLY_TURNS = 2;
  const BOOST_COST = 4;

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
      _mode: mode, map: DEFAULT_MAP,
      phase: 'setup', level: null, currentPlayer: 0, step: null, frozenBy: null,
      card: null, winner: null, partner: null, die: null, lastDie: null, rolls: 0, boosted: false, helper: null, notice: '', revision: state.revision + 1,
      link: null, tile: null, choice: null, vote: null, voteCount: 0, trail: [], turn: 0, caught: null,
      players: labels.map(role => ({ role, position: 0, score: 0, ally: null, allyLeft: 0, agreed: false, coins: 0, marks: 0, distance: 0, home: 0,  bounced: false }))
    });
  }

  function placePlayers(state) {
    if (!M.homes) return;
    const slots = M.seats[state.players.length];
    state.players.forEach((p, i) => {
      p.home = slots[i];
      p.position = M.homes[p.home].gate;
      p.distance = 0;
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

  const onLoop = pos => !!M.loop && pos >= 1 && pos <= M.loop;
  const inLane = pos => !!M.homes && cellAt(pos)?.ring === 'inner';

  // Progress used to rank players on any map.
  function standing(state, seat) {
    const p = state.players[seat];
    if (M.coins) return p.coins;
    if (M.homes) return inLane(p.position) ? 100 + cellAt(p.position).depth : p.distance;
    return M.progressOf(p.position);
  }

  // The nearest opponent ahead; the leader looks back to the closest chaser.
  function nearestRival(state, seat, avoidAlly = false) {
    const me = state.players[seat];
    let pool = others(state, seat);
    if (avoidAlly) {
      const free = pool.filter(i => !allied(state, seat, i));
      if (free.length) pool = free;
    }
    const gap = i => {
      const other = state.players[i];
      if (M.coins) return -other.coins;
      if (M.loop && me.position && other.position) {
        const a = Math.floor(M.progressOf(me.position));
        const b = Math.floor(M.progressOf(other.position));
        return ((b - a) + M.loop) % M.loop;
      }
      const d = M.progressOf(other.position) - M.progressOf(me.position);
      return d >= 0 ? d : 100 - d;
    };
    const n = state.players.length;
    const order = i => (i - seat + n) % n;
    return pool.sort((a, b) => gap(a) - gap(b) || order(a) - order(b))[0];
  }

  function finish(state, seat, partner = null) {
    state.phase = 'finished';
    state.winner = seat;
    state.partner = partner;
    state.players[seat].position = M.goal;
    if (partner != null) state.players[partner].position = M.goal;
    state.step = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.tile = null;
  }

  function canHuntHome(p) {
    return p.distance >= M.loop;
  }

  function vaultWays(state, seat) {
    const p = state.players[seat];
    const ways = [];
    if (p.coins >= M.solo) ways.push('solo');
    if (p.ally != null) {
      const a = state.players[p.ally];
      if (p.coins >= M.pairMin && a.coins >= M.pairMin && p.coins + a.coins >= M.pair) ways.push('pair');
    }
    return ways;
  }

  // Reward and penalty moves never trigger the cell they land on.
  // A linked player who cannot move any further takes the change in points.
  function shift(state, seat, steps) {
    const player = state.players[seat];
    let pos = player.position;
    let held = false;
    for (let i = 0; i < Math.abs(steps); i++) {
      if (steps > 0) {
        if (M.loop && isOpenDoor(state, seat, pos)) { if (i === 0) held = true; break; }
        const nextPos = pos ? cellAt(pos).next : 1;
        if (nextPos === M.goal) {
          if (!M.exact && seat === state.currentPlayer) pos = M.goal;
          else held = true;
          break;
        }
        pos = nextPos;
        if (M.homes && onLoop(pos)) player.distance += 1;
        // Stop at an open doorway so the reward never carries past it.
        if (isOpenDoor(state, seat, pos)) break;
      } else {
        if (!pos) break;
        if (M.homes && onLoop(pos) && player.distance <= 0) break;
        const prev = cellAt(pos).prev;
        if (M.homes && inLane(pos) && onLoop(prev)) { pos = prev; break; }
                if (M.homes && onLoop(pos)) player.distance -= 1;
        pos = prev;
      }
    }
    if (pos === player.position && steps && (seat !== state.currentPlayer || held)) player.score += Math.sign(steps);
    player.position = pos;
    return pos === M.goal;
  }

  function isOpenDoor(state, seat, pos) {
    const p = state.players[seat];
    if (M.homes) return pos === M.homes[p.home].gate && canHuntHome(p);
    if (M.coins) return !!cellAt(pos)?.vaultDoor && vaultWays(state, seat).length > 0;
    return false;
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
    state.caught = null;
    state.ambush = null;
    state.step = 'roll';
    state.turn += 1;
    state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
  }

  function endTurn(state) {
    const actor = state.players[state.currentPlayer];
    if (actor.position === M.goal) {
      state.notice = actor.role + ' 抵达王冠终点';
      return finish(state, state.currentPlayer);
    }
    next(state);
  }

  const exactFor = p => !!M.exact && !p.bounced;

  function previewLanding(steps, first, from, exact) {
    if (first === M.goal && (steps === 1 || !exact)) return M.goal;
    let pos = from;
    let back = false;
    for (let i = 0; i < steps; i++) {
      if (back) { pos = cellAt(pos).prev || pos; continue; }
      const to = i === 0 ? first : cellAt(pos).next;
      if (to === M.goal) {
        if (i === steps - 1 || !exact) return M.goal;
        back = true;
        continue;
      }
      pos = to;
    }
    return pos;
  }

  function doorOptions(state, seat, here, steps) {
    const door = isOpenDoor(state, seat, here.id);
    if (!here.fork && !door) return null;
    const p = state.players[seat];
    const exact = exactFor(p);
    const stay = { id: 'outer', to: here.next, landing: previewLanding(steps, here.next, here.id, exact) };
    if (M.homes && door) {
      const entry = M.homes[p.home].entry;
      const rush = Math.min(p.marks, 2);
      if (!rush) return null;
      return [
        { id: 'inner', to: entry, landing: previewLanding(steps + rush, entry, here.id, exact), title: '猎印冲刺', hint: '多走 ' + rush + ' 步' },
        { id: 'ambush', to: entry, landing: previewLanding(steps, entry, here.id, exact), title: '回头伏击', hint: '领跑者退 3 格' },
      ];
    }
    if (M.coins && door) {
      const options = vaultWays(state, seat).map(way => way === 'solo'
        ? { id: 'solo', to: M.goal, landing: M.goal, title: '独自开库', hint: '拿走胜利' }
        : { id: 'pair', to: M.goal, landing: M.goal, title: '结伴开库', hint: '与' + name(state, p.ally) + '同胜' });
      if (options.length < 2) options.push({ ...stay, title: '再逛一圈' });
      return options;
    }
    if (here.fork) {
      return [
        { ...stay, title: here.mainName },
        { id: 'inner', to: here.fork, landing: previewLanding(steps, here.fork, here.id, exact), title: here.forkName },
      ];
    }
    return null;
  }

  function walk(state, steps, random, pick = null) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    let forced = pick;
    let back = false;
    while (steps > 0) {
      const here = cellAt(player.position);
      let to;
      if (back) to = here.prev || here.id;
      else if (!here) to = 1;
      else if (forced != null) { to = forced; forced = null; }
      else {
        const options = doorOptions(state, seat, here, steps);
        if (options) {
          state.choice = { kind: 'route', remaining: steps, options };
          state.step = 'choice';
          const where = M.homes ? '回到自家入口' : here.vaultDoor ? '来到宝库门' : '来到岔路口';
          state.notice = player.role + ' ' + where + ' · 还剩 ' + steps + ' 步';
          return;
        }
        to = here.next;
        if (M.homes && isOpenDoor(state, seat, here.id)) to = M.homes[player.home].entry;
      }
      steps -= 1;
      if (to === M.goal && !back) {
        if (steps === 0 || !exactFor(player)) {
          state.trail.push(to);
          state.notice = player.role + ' 掷出 ' + state.die + ' · 抵达王冠终点';
          return finish(state, seat);
        }
        state.trail.push(to);
        back = true;
        player.bounced = true;
        continue;
      }
      if (M.homes && onLoop(to)) player.distance += 1;
      player.position = to;
      state.trail.push(to);
      if (M.homes && onLoop(to) && state.caught == null) {
        const prey = others(state, seat).find(i => state.players[i].position === to && !allied(state, seat, i));
        if (prey != null) state.caught = prey;
      }
    }
    state.bounced = back;
    land(state, random);
  }

  function roll(state, player, move, random) {
    state.die = random(6) + 1;
    state.lastDie = state.die;
    state.rolls = (state.rolls || 0) + 1;
    state.trail = [];
    state.caught = null;
    state.bounced = false;
    state.ambush = null;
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
    state.choice = null;
    state.step = 'card';
  }

  function coins(state, seat, n) {
    const p = state.players[seat];
    const before = p.coins;
    p.coins = Math.max(0, p.coins + n);
    return p.coins - before;
  }

  function steal(state, from, to, n) {
    const taken = -coins(state, from, -n);
    state.players[to].coins += taken;
    return taken;
  }

  // Asks the actor to pick one of several players; a single candidate is taken at once.
  function askTarget(state, purpose, candidates, title, text, random) {
    if (purpose === 'swap') {
      const options = candidates.map(i => ({ id: i, to: i }));
      options.push({ id: 'pass', to: 'pass' });
      state.choice = { kind: 'target', purpose, title, text, options };
      state.step = 'choice';
      state.notice += ' · ' + title;
      return;
    }
    if (candidates.length === 1) return pickTarget(state, purpose, candidates[0], random);
    state.choice = { kind: 'target', purpose, title, text, options: candidates.map(i => ({ id: i, to: i })) };
    state.step = 'choice';
    state.notice += ' · ' + title;
  }

  function pickTarget(state, purpose, target, random) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    state.choice = null;
    if (target === 'pass') {
      const rival = nearestRival(state, seat, true);
      player.score += 2;
      state.players[rival].score -= 1;
      state.notice = player.role + ' 没有换位 · +2 分，' + name(state, rival) + ' −1 分';
      return endTurn(state);
    }
    const link = state.players[target];
    state.link = target;
    if (purpose === 'chase' || purpose === 'call' || purpose === 'duel') {
      state.notice = player.role + ' · ' + state.tile + (purpose === 'call' ? ' · 点了 ' : ' · 盯上 ') + link.role;
      return drawCard(state, CARD_FOR[state.tile], random);
    }
    if (purpose === 'portal') {
      const cell = cellAt(player.position);
      const ahead = cell.portal > cell.id;
      player.position = cell.portal;
      state.trail.push(cell.portal);
      shift(state, target, ahead ? 2 : -2);
      player.score += ahead ? 1 : 0;
      link.score += ahead ? 1 : -1;
      state.notice = player.role + ' 穿过 ' + cell.portalKey + ' 门' + (ahead ? ' · 带' + link.role + ' +2 格' : ' · 拽' + link.role + ' −2 格');
      return endTurn(state);
    }
    if (purpose === 'swap') {
      if (!link.position) {
        shift(state, seat, 1);
        link.score += 1;
        state.notice = link.role + ' 还在起点 · ' + player.role + ' +1 格';
        return endTurn(state);
      }
      [player.position, link.position] = [link.position, player.position];
      player.score += 1;
      link.score -= 1;
      state.notice = player.role + ' 与 ' + link.role + ' 互换位置';
      return endTurn(state);
    }
  }

  function land(state, random) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const cell = cellAt(player.position);
    let type = cell.type;
    const bumped = others(state, seat).find(i => state.players[i].position === player.position);
    if (M.coins && bumped != null && !allied(state, seat, bumped) && type !== '事件') type = '决斗';
    state.tile = type;
    const hostile = HOSTILE.has(type);
    let lead = player.role + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + (state.bounced ? ' · 超出弹回' : '') + (state.ambush != null ? ' · 伏击' + name(state, state.ambush) + ' −3 格' : '') + ' · ' + type;
    let fixed = false;

    if (M.homes && state.caught != null) {
      type = '抓捕';
      state.tile = type;
      state.link = state.caught;
      fixed = true;
      lead = player.role + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + ' · 揪住了' + name(state, state.caught);
    } else if (bumped != null && (type === '换位' || type === '传送' || (type === '陷阱' && allied(state, seat, bumped)))) {
      state.link = bumped;
      fixed = true;
    } else if (bumped != null) {
      state.link = bumped;
      fixed = true;
      if (allied(state, seat, bumped)) {
        player.score += 1;
        state.players[bumped].score += 1;
        if (M.coins) { coins(state, seat, 1); coins(state, bumped, 1); }
        lead += ' · 与盟友' + name(state, bumped) + '会合各 +1 ' + (M.coins ? '金币' : '分');
      } else if (type === '决斗' && M.coins) {
        lead += ' · 撞上' + name(state, bumped);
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

    const pool = others(state, seat);
    const foes = pool.filter(i => !allied(state, seat, i));
    if (type === '传送') {
      const ahead = cell.portal > cell.id;
      return askTarget(state, 'portal', pool, ahead ? '带谁同行' : '拽谁回头',
        ahead ? '你穿到 ' + cell.portalKey + ' 门出口，选中的人也前进 2 格。' : '你被送回 ' + cell.portalKey + ' 门出口，选中的人也后退 2 格。', random);
    }
    if (type === '换位') {
      const onBoard = pool.filter(i => state.players[i].position);
      return askTarget(state, 'swap', onBoard.length ? onBoard : pool, '和谁换位', '你现在在第 ' + player.position + ' 格。和选中的人互换位置。', random);
    }
    if (!fixed) {
      if (type === '追击') return askTarget(state, 'chase', foes.length ? foes : pool, '追击谁', chaseText(), random);
      if (type === '决斗') return askTarget(state, 'duel', foes.length ? foes : pool, '向谁决斗', '完成挑战就抢走对方 2 枚金币。', random);
      if (type === '点名') return askTarget(state, 'call', pool, '点谁作伴', M.coins ? '完成真心话，你们各得 1 枚金币。' : '完成真心话，你们各前进 1 格。', random);
    }

    if (CARD_FOR[type]) {
      if (type !== '事件' && type !== '抓捕') state.notice += (hostile ? ' · 对上 ' : ' · 牵连 ') + name(state, state.link);
      return drawCard(state, CARD_FOR[type], random);
    }
    if (type === '结盟') {
      if (pool.length === 1) return formAlly(state, pool[0]);
      state.choice = { kind: 'ally', options: pool.map(i => ({ id: i, to: i })) };
      state.step = 'choice';
      state.notice += ' · 选择一位盟友';
      return;
    }
    if (type === '投票') return startVote(state, 'block');

    const link = state.players[state.link];
    if (type === '宝箱') {
      coins(state, seat, 2);
      coins(state, state.link, 1);
      player.score += 1;
      state.notice += ' · 得 2 金币，分给' + link.role + ' 1 枚';
    } else if (type === '捷径') {
      shift(state, seat, 2);
      shift(state, state.link, 1);
      state.notice += ' · 自己 +2 格，带上' + link.role + ' +1 格';
    } else if (type === '陷阱') {
      if (M.coins) {
        const taken = steal(state, seat, state.link, 1);
        shift(state, seat, -1);
        if (!taken) { player.score -= 1; link.score += 1; }
        state.notice += taken ? ' · 掉了 1 金币给' + link.role : ' · 自己 −1 格 −1 分';
      } else {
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
    }
    endTurn(state);
  }

  function chaseText() {
    if (M.coins) return '完成挑战就抢走对方 2 枚金币。';
    if (M.homes) return '完成挑战：你前进 2 格并得 1 枚猎印，对方退 2 格。';
    return '完成挑战：你前进 2 格，对方退 2 格 −1 分。';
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
    const span = ALLY_TURNS + 1 + (M.coins ? 1 : 0);
    a.allyLeft = span;
    b.allyLeft = span;
    state.link = target;
    state.choice = null;
    if (M.coins) {
      coins(state, seat, 1);
      coins(state, target, 1);
      state.notice = a.role + ' 与 ' + b.role + ' 结成同盟 · 各得 1 金币';
    } else {
      shift(state, seat, 1);
      shift(state, target, 1);
      state.notice = a.role + ' 与 ' + b.role + ' 结成同盟 · 各 +1 格';
    }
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

  // Votes move pieces on racing maps and coins on the treasure map.
  function push(state, seat, n) {
    if (!M.coins) return shift(state, seat, n);
    if (!coins(state, seat, n)) state.players[seat].score += Math.sign(n);
  }

  function settleVote(state) {
    const vote = state.vote;
    const unit = M.coins ? ' 金币' : ' 格';
    if (vote.kind === 'duet') {
      const [a, b] = [vote.ballots[0], vote.ballots[1]];
      const [p0, p1] = state.players;
      if (a == null || b == null) state.notice = '默契局未完成，本回合跳过';
      else if (a === 'share' && b === 'share') {
        push(state, 0, 2); push(state, 1, 2);
        p0.score += 1; p1.score += 1;
        state.notice = '两人默契同心 · 各 +2' + unit + ' +1 分';
      } else if (a === 'solo' && b === 'solo') {
        push(state, 0, -1); push(state, 1, -1);
        state.notice = '两人各自抢跑 · 各 −1' + unit;
      } else {
        const solo = a === 'solo' ? 0 : 1;
        const share = 1 - solo;
        push(state, solo, 2);
        state.players[share].score += 1;
        state.notice = name(state, solo) + ' 抢跑 +2' + unit + ' · ' + name(state, share) + ' 同心 +1 分';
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
    for (const i of winners) push(state, i, sign * amount);
    for (const [voter, target] of Object.entries(vote.ballots)) {
      if (winners.includes(target)) state.players[voter].score += 1;
    }
    const who = winners.map(i => name(state, i)).join('、');
    state.notice = '投票结果：' + who + ' ' + (sign > 0 ? '+' : '−') + amount + unit + ' · 投中者 +1 分';
    endTurn(state);
  }

  function resolveCoins(state) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const tile = state.tile;
    const linkSeat = state.link;
    const link = state.players[linkSeat];
    const friend = allied(state, seat, linkSeat);
    player.score += 2;
    if (HOSTILE.has(tile) && !friend) {
      const want = tile === '挑战' ? 1 : 2;
      const taken = steal(state, linkSeat, seat, want);
      coins(state, seat, 1);
      link.score -= 1;
      state.notice = player.role + (taken ? ' 抢走' + link.role + ' ' + taken + ' 金币' : ' 得 1 金币 · ' + link.role + ' −1 分');
    } else {
      coins(state, seat, 1);
      coins(state, linkSeat, 1);
      link.score += 1;
      state.notice = player.role + ' 与' + link.role + ' 各得 1 金币';
    }
    if (player.ally != null && player.ally !== linkSeat) {
      coins(state, player.ally, 1);
      state.notice += ' · 盟友' + name(state, player.ally) + ' +1';
    }
    endTurn(state);
  }

  function resolve(state, completed, by = state.currentPlayer) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const tile = state.tile;
    const inner = cellAt(player.position)?.bonus || 0;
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
    if (M.coins) return resolveCoins(state);

    if (tile === '抓捕') {
      player.marks += 1;
      player.score += 2;
      link.score -= 1;
      shift(state, linkSeat, -2);
      shift(state, seat, 1);
      state.notice = player.role + ' 抓住' + link.role + ' · 猎印 +1，对方退 2 格';
      if (player.ally != null && player.ally !== linkSeat) shift(state, player.ally, 1);
      return endTurn(state);
    }
    if (tile === '挑战' || tile === '决斗') {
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
        if (M.homes) player.marks += 1;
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
    } else if (friend && (CARD_FOR[tile] === '真心')) {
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

  function handleChoice(state, seat, choice, option, random) {
    const player = state.players[seat];
    if (choice.kind === 'ally') return formAlly(state, option.to);
    if (choice.kind === 'target') return pickTarget(state, choice.purpose, option.to, random);
    state.choice = null;
    if (option.id === 'solo' || option.id === 'pair') {
      const partner = option.id === 'pair' ? player.ally : null;
      state.trail.push(M.goal);
      state.notice = partner == null ? player.role + ' 打开宝库' : player.role + ' 与 ' + name(state, partner) + ' 联手打开宝库';
      return finish(state, seat, partner);
    }
    let steps = choice.remaining;
    if (M.homes && option.id === 'inner') {
      steps += Math.min(player.marks, 2);
      player.marks = 0;
    } else if (M.homes && option.id === 'ambush') {
      player.marks = 0;
      const prey = others(state, seat).sort((x, y) => standing(state, y) - standing(state, x))[0];
      shift(state, prey, -3);
      state.players[prey].score -= 1;
      state.ambush = prey;
    }
    walk(state, steps, random, option.to);
  }

  function handleMove(move, state, seat, random = n => Math.floor(Math.random() * n)) {
    const invalid = 'g_invalid_action';
    if (!Number.isInteger(seat) || !state.players[seat] || !move || !['setup', 'playing'].includes(state.phase)) return invalid;
    bind(state);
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
        const map = move.map === undefined ? DEFAULT_MAP : move.map;
        if (!mapLib.get(map)) return invalid;
        state.map = map;
        bind(state);
        placePlayers(state);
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
      handleChoice(state, seat, choice, option, random);
    } else if (state.step === 'vote' && move.action === 'close-vote' && move.voteId === state.vote.id && state.vote.ballots[seat] != null) {
      settleVote(state);
    } else return invalid;
    state.revision++;
    return null;
  }

  const doorOpen = (state, seat) => { bind(state); return !!M.coins && vaultWays(state, seat).length > 0; };

  return {
    createState, initGame, handleMove, playerView, cards, BOOST_COST,
    maps: mapLib.list, mapOf, DEFAULT_MAP, doorOpen,
    track: base.cells.map(cell => cell.type), board: base.cells, GOAL: base.goal,
    outer: base.cells.slice(0, base.length).map(cell => cell.type), branches: base.branches, progressOf: base.progressOf,
  };
})();
if (typeof module === 'object') module.exports = Adventure;
