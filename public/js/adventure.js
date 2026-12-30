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

  // Each seat: [role, kind, partner seat, teammate seat, task companion seat].
  const MODES = {
    couple: {
      name: '情侣', count: 2, seats: [['星辰', 'lead', 1, null, 1], ['月亮', 'echo', 0, null, 0]],
      blurb: '一对情侣同场竞速。1 号主动出击，2 号热情回应，从调情一路升温到亲密无间。',
      rules: '1 号和2 号是一对情侣。1 号抽主动型任务，2 号抽回应型任务。在双圈竞速、时空穿越和幸运转盘上停到对方所在的格子，会把对方挤退 1 格。',
    },
    trio: {
      name: '情侣+单', count: 3, seats: [['娇妻', 'wife', 1, 2, 2], ['绿帽夫', 'cuck', 0, null, 0], ['单男', 'bull', null, 0, 0]],
      blurb: '1 号和3 号亲密同行，2 号在一旁观战，伺机撞破他们。',
      rules: '1 号和3 号是一队，一人获胜两人同胜。两人的任务大多彼此互动，2 号在旁观看或打下手。2 号独自作战，掷骰和完成任务都有加成。在双圈竞速、时空穿越和幸运转盘上，2 号和另外两人停在同一格就比骰子，输的一方退 3 格。并驾齐驱中，两位男士完成挑战或抢先闯关都能拿到王座碎片，碎片多的一方在终局加冕。',
    },
    quad: {
      name: '2对情侣', count: 4, seats: [['红夫', 'husband', 2, 2, 3], ['蓝夫', 'husband', 3, 3, 2], ['红妻', 'spouse', 0, 0, 1], ['蓝妻', 'spouse', 1, 1, 0]],
      blurb: '1、3 号是红队夫妻，2、4 号是蓝队夫妻。两对夫妻各自组队竞速，任务却要和对方的伴侣交换着完成。',
      rules: '1 号和3 号一队，2 号和4 号一队，一人获胜队友同胜。1 号的交换搭档是4 号，2 号的交换搭档是3 号，大多数任务都和交换搭档完成。停在结盟格会和交换搭档来一轮换伴互动。最先走过半程的人获得一次快车特权。',
    },
    party: {
      name: '聚会玩法', min: 3, max: 8,
      roles: ['麦霸', '舞王', '酒仙', '段子手', '气氛组', '捧场王', '调酒师', 'DJ'],
      blurb: '3 到 8 人的成人聚会。每人开局配一位搭子，点名、配对、表演和全场事件轮番登场。',
      rules: '聚会玩法各自为战，每人开局配一位搭子，真心话常和搭子一起完成。挑战会点名一位玩家，掷出 5 点时变成全场表演，完成后大家投票。结盟会把两人配成搭档，部分真心话变成全场事件。人数越多，每次掷骰走得越远。',
    },
  };
  const modeFor = (count, play) => {
    if ((play === 'party' && count >= MODES.party.min) || count > 4) return 'party';
    return { 2: 'couple', 3: 'trio', 4: 'quad' }[count];
  };

  const CARD_FOR = { 真心: '真心', 挑战: '挑战', 事件: '事件', 追击: '挑战', 岔路: '真心', 点名: '真心', 决斗: '挑战', 入口: '真心', 抓捕: '挑战', 飞跃: '挑战', 云梯: '挑战', 撞机: '挑战', 心魔: '真心', 相会: '真心', 追捕: '挑战', 突袭: '挑战', 雷区: '挑战' };
  const HOSTILE = new Set(['挑战', '追击', '陷阱', '决斗', '抓捕', '撞机', '猜拳', '定身', '干扰', '追捕', '突袭', '雷区']);
  const WHEEL = [
    ['wind', '顺风'], ['share', '同乐'], ['flip', '逆转'], ['raid', '掠夺'], ['ward', '护盾'], ['again', '再来'],
  ];
  const HANDS = { rock: '石头', paper: '布', scissors: '剪刀' };
  const BEATS = { rock: 'scissors', scissors: 'paper', paper: 'rock' };
  const ALLY_TURNS = 2;
  const BOOST_COST = 4;

  const cards = typeof module === 'object' ? require('./adventure-data') : AdventureCards;

  function createState() {
    return { phase: 'lobby', players: [], revision: 0, winner: null };
  }

  function seatsFor(count, play) {
    const id = modeFor(count, play);
    if (!Number.isInteger(count) || !id) throw new RangeError('人数应为 2 至 8');
    const def = MODES[id];
    if (id === 'party') {
      if (count < def.min || count > def.max) throw new RangeError('聚会玩法人数应为 3 至 8');
      return def.roles.slice(0, count).map((role, i) => [role, 'guest', null, null, i % 2 ? i - 1 : (i + 1 < count ? i + 1 : 0)]);
    }
    return def.seats;
  }

  function initGame(state, count, mode = state._mode || state._options?.mode || 'swap', play = state._options?.play, names = []) {
    const seats = seatsFor(count, play);
    Object.assign(state, {
      _mode: mode, play: modeFor(count, play), map: DEFAULT_MAP,
      phase: 'setup', level: null, currentPlayer: 0, step: null, frozenBy: null,
      card: null, winner: null, partner: null, die: null, lastDie: null, rolls: 0, boosted: false, helper: null, notice: '', revision: state.revision + 1,
      link: null, tile: null, choice: null, vote: null, voteCount: 0, trail: [], turn: 0, caught: null,
      again: false, swapped: false, showing: false, pairWith: null, halfway: null, gates: [], wheel: null, teams: false, stakes: {}, first: null, prize: null, winners: null,
      players: seats.map(([role, kind, lover, mate, pal], i) => ({
        name: modeLib.cleanPlayerName(names[i]) || role,
        role, kind, lover, mate, pal, shards: 0, position: 0, score: 0, ally: null, allyLeft: 0, agreed: false, coins: 0, marks: 0, distance: 0, home: 0, bounced: false,
        shield: 0, stun: 0, demon: false, tries: 0, relics: [], from: 0, team: null, landed: false, bond: 0, hearts: 0, rush: 0,
      }))
    });
  }

  // Which side each seat plays on when a map splits into two camps.
  function sideOf(state, i) {
    if (state.play === 'trio') return i === 1 ? 1 : 0;
    if (state.play === 'quad') return i % 2;
    return i % 2;
  }
  // Describe the same resolved camps used by placePlayers; before the map is
  // locked in, use sideOf to preview the chosen count and play mode.
  function clashTeamText(count, play, players = []) {
    const camps = [[], []];
    for (let i = 0; i < count; i++) {
      const team = players[i]?.team;
      const side = team === 0 || team === 1 ? team : sideOf({ play }, i);
      camps[side].push(i + 1);
    }
    const label = team => (team ? 'B 队：' : 'A 队：') + camps[team].join('、') + ' 号';
    const small = camps[0].length < camps[1].length ? 0 : 1;
    const balance = count % 2 === 1 && camps[0].length !== camps[1].length
      ? `人数较少的${small ? 'B' : 'A'} 队每次掷骰额外前进 ${underdogSteps(count, 'clash')} 步。` : '';
    return `${label(0)}（左上出发）；${label(1)}（右下出发）。${balance}`;
  }
  const underdogSteps = (count, mode) => count === 3 && mode === 'clash' ? 2 : count === 3 ? 0 : 1;
  const slotsFor = n => M.seats[n] || Array.from({ length: n }, (_, i) => i % 4);

  function placePlayers(state) {
    const n = state.players.length;
    if (M.mode === 'flight') {
      const slots = slotsFor(n);
      state.teams = state.play === 'trio' || state.play === 'quad';
      state.players.forEach((p, i) => { p.home = slots[i]; if (state.teams) p.team = sideOf(state, i); });
      return;
    }
    if (M.mode === 'maze') {
      state.players.forEach((p, i) => { p.position = M.starts[i % 4]; p.from = 0; });
      return;
    }
    if (M.mode === 'lanes') {
      state.players.forEach((p, i) => {
        p.home = i % 4;
        if (i) p.position = M.paths[p.home][n > 4 ? i : Math.min(i, 4)];
      });
      return;
    }
    if (M.mode === 'escape') {
      state.teams = true;
      let runners = 0, hunters = 0;
      const hearts = ESCAPE_HEARTS[n] || 4;
      state.players.forEach((p, i) => {
        p.team = sideOf(state, i);
        p.position = p.team ? M.loop - 1 - 2 * hunters++ : 3 + 2 * runners++;
        p.distance = 0;
        if (!p.team) p.hearts = hearts;
      });
      return;
    }
    if (M.mode === 'clash') {
      state.teams = true;
      state.players.forEach((p, i) => {
        p.team = sideOf(state, i);
        if (n > 4 && i) p.position = p.team ? M.length + 1 - i : i;
      });
      return;
    }
    if (!M.homes) {
      if (state.play === 'party' && !M.coins) state.players.forEach((p, i) => { if (i) p.position = n > 4 ? Math.round(i * 1.3) : Math.min(i, 5); });
      return;
    }
    const slots = slotsFor(n);
    state.players.forEach((p, i) => {
      p.home = slots[i];
      p.position = M.homes[p.home].gate;
      p.distance = 0;
      if (n > 4 && i) {
        p.position = (p.position - 1 + i) % M.loop + 1;
        p.distance = i;
      }
    });
  }

  function playerView(state, seat) {
    const { card, vote, ...view } = state;
    for (const key of Object.keys(view)) if (key.startsWith('_')) delete view[key];
    view.also = card && state.frozenBy === null ? card.also || [] : [];
    const open = state.frozenBy === null;
    const visible = card && open && (seat === state.currentPlayer || card.type === '事件');
    let shownVote = null;
    if (vote && open) {
      const voted = Object.keys(vote.ballots).map(Number);
      shownVote = { id: vote.id, kind: vote.kind, voted, mine: vote.ballots[seat] ?? null };
      if (vote.pair) shownVote.pair = vote.pair;
    }
    return { ...view, card: visible ? card : null, vote: shownVote };
  }

  function others(state, seat) {
    return state.players.map((_, i) => i).filter(i => i !== seat);
  }

  function name(state, seat) {
    return state.players[seat].name;
  }

  function allied(state, a, b) {
    if (b == null || a === b) return false;
    const p = state.players[a];
    if (p.ally === b) return true;
    if (state.teams) return p.team === state.players[b].team;
    return state.players.length > 2 && p.mate === b;
  }
  // The partner or teammate this seat looks after.
  function friendOf(state, seat) {
    const p = state.players[seat];
    if (p.ally != null) return p.ally;
    if (state.players.length === 2) return null;
    if (p.mate != null && allied(state, seat, p.mate)) return p.mate;
    if (state.teams) {
      const mates = others(state, seat).filter(i => allied(state, seat, i) && !state.players[i].landed);
      if (mates.length) return mates.sort((x, y) => standing(state, x) - standing(state, y))[0];
    }
    return null;
  }
  const runnersOf = state => state.players.map((_, i) => i).filter(i => state.players[i].team === 0);
  const runnerFor = (state, seat) => {
    const list = runnersOf(state);
    return list.length === 1 ? list[0] : list.slice().sort((x, y) => standing(state, y) - standing(state, x))[0];
  };

  const onLoop = pos => !!M.loop && pos >= 1 && pos <= M.loop;
  const inLane = pos => (!!M.homes || M.mode === 'flight' || M.mode === 'escape') && cellAt(pos)?.ring === 'inner';
  const ESCAPE_HEARTS = { 2: 2, 3: 3, 4: 3 };
  const ESCAPE_PACE = { 2: 0, 3: 0, 4: 0 };
  const HUNT_PACE = { 2: 1, 3: 0, 4: 0 };

  // The next cell in this player's own direction of travel.
  function ahead(p, pos) {
    if (M.paths) {
      const path = M.paths[p.home];
      if (!pos) return path[0];
      return path[path.indexOf(pos) + 1] ?? M.goal;
    }
    if (M.mode === 'clash' && p.team === 1) {
      if (!pos) return M.length;
      return pos === 1 ? M.goal : pos - 1;
    }
    if (M.mode === 'escape' && p.team === 0 && pos === M.door && p.distance >= M.loop / 2) return M.hideout;
    if (M.mode === 'swamp' && p.way && pos === p.position && cellAt(pos)?.type === '转运') return p.way;
    return pos ? cellAt(pos).next : 1;
  }
  function behind(p, pos) {
    if (M.paths) {
      const path = M.paths[p.home];
      return path[path.indexOf(pos) - 1] ?? 0;
    }
    if (M.mode === 'clash' && p.team === 1) return pos === M.length ? 0 : pos + 1;
    return cellAt(pos).prev;
  }
  const progressFor = p => (M.mode === 'clash' && p.team === 1 ? (p.position ? M.length + 1 - p.position : 0) : M.progressOf(p.position));
  const matesOf = (state, seat) => others(state, seat).filter(i => state.players[i].team === state.players[seat].team);
  const mateOf = (state, seat) => matesOf(state, seat).filter(i => !state.players[i].landed).sort((x, y) => standing(state, x) - standing(state, y))[0];
  const foesOf = (state, seat) => {
    const pool = others(state, seat).filter(i => !state.players[i].landed);
    const free = pool.filter(i => !allied(state, seat, i));
    return free.length ? free : pool.length ? pool : others(state, seat);
  };
  const leaderOf = (state, seat) => foesOf(state, seat).slice().sort((x, y) => standing(state, y) - standing(state, x))[0];

  // Progress used to rank players on any map.
  function standing(state, seat) {
    const p = state.players[seat];
    if (M.coins) return p.coins;
    if (M.mode === 'maze') return p.relics.length;
    if (M.mode === 'escape') return p.team === 0 ? 100 + (inLane(p.position) ? 50 + cellAt(p.position).depth : p.distance) : p.marks;
    if (M.homes || M.mode === 'flight') return p.landed ? 200 : inLane(p.position) ? 100 + cellAt(p.position).depth : p.distance;
    return progressFor(p);
  }

  // The nearest opponent ahead; the leader looks back to the closest chaser.
  function nearestRival(state, seat, avoidAlly = false) {
    const me = state.players[seat];
    let pool = others(state, seat);
    if (state.teams) {
      const live = pool.filter(i => !state.players[i].landed);
      if (live.length) pool = live;
    }
    if (!avoidAlly && state.players.length > 2 && state.play !== 'party') avoidAlly = true;
    if (avoidAlly) {
      const free = pool.filter(i => !allied(state, seat, i));
      if (free.length) pool = free;
    }
    const gap = i => {
      const other = state.players[i];
      if (M.coins) return -other.coins;
      if (M.mode === 'maze') return -other.relics.length;
      if (M.loop && me.position && other.position) {
        const a = Math.floor(M.progressOf(me.position));
        const b = Math.floor(M.progressOf(other.position));
        return ((b - a) + M.loop) % M.loop;
      }
      const d = progressFor(other) - progressFor(me);
      return d >= 0 ? d : 100 - d;
    };
    const n = state.players.length;
    const order = i => (i - seat + n) % n;
    return pool.sort((a, b) => gap(a) - gap(b) || order(a) - order(b))[0];
  }

  const PRIZES = {
    couple: ['今晚的亲密安排由你做主', '请对方为你按摩五分钟', '由你挑选今晚的第一个姿势', '对方要满足你一个小愿望'],
    trio: ['今晚的主角由赢家决定', '赢家可以指定下一轮谁陪{1号}', '赢家获得一次指定亲密任务的机会', '赢家可以决定今晚的收尾方式'],
    quad: ['赢家成为今晚的指令长', '指令长可以给另一对指定一个任务', '指令长决定接下来谁和谁搭档', '指令长可以挑选今晚的收尾玩法'],
    party: ['今晚的主角由你担任', '指定一人陪你喝一杯', '指定一人给你按摩一分钟', '由你决定下一轮的玩法'],
  };

  function finish(state, seat, partner = null) {
    state.phase = 'finished';
    const prizes = PRIZES[state.play] || PRIZES.couple;
    state.prize = prizes[(state.turn + seat + (state.rolls || 0)) % prizes.length].replace('{1号}', () => name(state, 0));
    if (state.play === 'trio' && M.mode === 'lanes') {
      const [, cuck, bull] = state.players;
      if (cuck.shards !== bull.shards) state.prize = (cuck.shards > bull.shards ? cuck.name : bull.name) + '凭王座碎片加冕 · ' + state.prize;
    }
    state.winner = seat;
    const mate = state.players[seat].mate;
    if (partner == null && !state.winners && mate != null && state.players.length > 2) partner = mate;
    state.partner = partner;
    state.players[seat].position = M.goal;
    if (partner != null) state.players[partner].position = M.goal;
    if (state.winners) for (const i of state.winners) state.players[i].position = M.goal;
    state.step = null;
    state.card = null;
    state.choice = null;
    state.vote = null;
    state.tile = null;
  }

  function canHuntHome(p) {
    return p.distance >= M.loop;
  }

  const vaultMate = (state, seat) => {
    const p = state.players[seat];
    return p.ally != null ? p.ally : state.players.length > 2 ? p.mate ?? null : null;
  };
  const soloOf = state => M.solo - Math.max(0, state.players.length - 4);
  function vaultWays(state, seat) {
    const p = state.players[seat];
    const ways = [];
    if (p.coins >= soloOf(state)) ways.push('solo');
    const mate = vaultMate(state, seat);
    if (mate != null) {
      const a = state.players[mate];
      if (p.coins >= M.pairMin && a.coins >= M.pairMin && p.coins + a.coins >= M.pair) ways.push('pair');
    }
    return ways;
  }

  // Reward and penalty moves never trigger the cell they land on.
  // A linked player who cannot move any further takes the change in points.
  function shift(state, seat, steps) {
    const player = state.players[seat];
    if (steps < 0 && player.shield > 0) {
      player.shield -= 1;
      player.score += 1;
      state.warded = seat;
      return false;
    }
    if (player.landed || (M.mode === 'flight' && !player.position)) {
      if (steps) player.score += Math.sign(steps);
      return false;
    }
    if (M.mode === 'maze') {
      // Rewards on the castle map are worth points; a big push also moves along the corridor.
      player.score += Math.sign(steps);
      for (let i = 1; i < Math.abs(steps); i++) {
        const here = cellAt(player.position);
        player.from = player.position;
        player.position = steps > 0 ? here.next : here.prev;
      }
      return false;
    }
    let pos = player.position;
    let held = false;
    for (let i = 0; i < Math.abs(steps); i++) {
      if (steps > 0) {
        if (M.loop && isOpenDoor(state, seat, pos)) { if (i === 0) held = true; break; }
        if (M.mode === 'realm' && cellAt(pos)?.type === '渡劫') { if (i === 0) held = true; break; }
        if (M.mode === 'lanes' && cellAt(pos)?.type === '关卡') { if (i === 0) held = true; break; }
        const nextPos = ahead(player, pos);
        if (nextPos === M.goal) {
          if (!M.exact && !M.bouncy && seat === state.currentPlayer) pos = M.goal;
          else held = true;
          break;
        }
        pos = nextPos;
        if ((M.homes || M.mode === 'flight' || M.mode === 'escape') && onLoop(pos)) player.distance += 1;
        // Stop at an open doorway so the reward never carries past it.
        if (isOpenDoor(state, seat, pos)) break;
      } else {
        if (!pos) break;
        const lap = M.homes || M.mode === 'flight' || M.mode === 'escape';
        if (lap && onLoop(pos) && player.distance <= 0) break;
        const prev = behind(player, pos);
        if (M.mode === 'escape' && inLane(pos) && onLoop(prev)) break;
        if (M.mode === 'lanes' && cellAt(prev)?.type === '关卡') break;
        if (M.homes && inLane(pos) && onLoop(prev)) { pos = prev; break; }
        if (M.mode === 'flight' && inLane(pos) && !prev) break;
        if (M.mode === 'realm' && cellAt(prev)?.type === '渡劫') break;
        if (lap && onLoop(pos)) player.distance -= 1;
        pos = prev;
      }
    }
    if (pos === player.position && steps && (seat !== state.currentPlayer || held)) player.score += Math.sign(steps);
    if (pos !== player.position && player.way) player.way = 0;
    player.position = pos;
    return pos === M.goal;
  }

  function isOpenDoor(state, seat, pos) {
    const p = state.players[seat];
    if (M.homes) return pos === M.homes[p.home].gate && canHuntHome(p);
    if (M.coins) return !!cellAt(pos)?.vaultDoor && vaultWays(state, seat).length > 0;
    if (M.mode === 'escape') return p.team === 0 && pos === M.door && p.distance >= M.loop / 2;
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
    if (state.warded != null) {
      state.notice += ' · ' + name(state, state.warded) + '的护符挡下了';
      state.warded = null;
    }
    const again = state.again;
    state.again = false;
    if (done.ally != null && !again) {
      done.allyLeft -= 1;
      if (done.allyLeft <= 0) {
        state.notice += ' · ' + done.name + '的同盟到期';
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
    state.pairWith = null;
    state.swapped = false;
    state.step = 'roll';
    state.turn += 1;
    if (again) {
      state.notice += ' · ' + done.name + '再掷一次';
      return;
    }
    const n = state.players.length;
    state.currentPlayer = (state.currentPlayer + 1) % n;
    for (let i = 0; i < n && state.players[state.currentPlayer].stun > 0; i++) {
      const stuck = state.players[state.currentPlayer];
      stuck.stun -= 1;
      state.notice += ' · ' + stuck.name + '停一轮';
      state.currentPlayer = (state.currentPlayer + 1) % n;
    }
  }

  // Reaching the crown ends the game unless a teammate is still on the way.
  function teamWin(state, seat, text) {
    const team = state.players[seat].team;
    state.winners = state.players.map((_, i) => i).filter(i => state.players[i].team === team);
    state.notice = text;
    return finish(state, seat, state.winners.find(i => i !== seat) ?? null);
  }

  function arrive(state, seat) {
    const p = state.players[seat];
    if (M.mode === 'clash') return teamWin(state, seat, p.name + ' 攻进了对方大本营');
    if (M.mode === 'escape') return teamWin(state, seat, p.name + ' 逃出了出口');
    if (state.teams) {
      const mate = mateOf(state, seat);
      const down = matesOf(state, seat).filter(i => state.players[i].landed).length;
      if (mate != null && down < 1) {
        p.landed = true;
        p.position = M.goal;
        p.score += 2;
        const foe = leaderOf(state, seat);
        shift(state, foe, -1);
        state.players[foe].score -= 1;
        state.notice = p.name + ' 先到塔台 · 之后掷骰推' + name(state, mate) + '，' + name(state, foe) + ' −1 格';
        return next(state);
      }
      return teamWin(state, seat, p.name + (matesOf(state, seat).length ? ' 和队友一起抵达塔台' : ' 独自抵达塔台'));
    }
    state.notice = p.name + ' 抵达王冠终点';
    return finish(state, seat);
  }

  function endTurn(state) {
    const actor = state.players[state.currentPlayer];

    if (actor.position === M.goal && !actor.landed) return arrive(state, state.currentPlayer);
    if (M.mode === 'maze') {
      const crowned = state.players.findIndex(p => p.relics.length >= M.need && M.towers.includes(p.position));
      if (crowned >= 0) {
        state.notice = name(state, crowned) + ' 带着 ' + M.need + ' 件秘宝登上王座';
        return finish(state, crowned);
      }
    }
    if (state.showing) {
      state.showing = false;
      return startVote(state, 'boost');
    }
    next(state);
  }

  const exactFor = p => M.bouncy ? (p.bounces || 0) < 2 : !!M.exact && !p.bounced;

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
        : { id: 'pair', to: M.goal, landing: M.goal, title: '结伴开库', hint: '与' + name(state, vaultMate(state, seat)) + '同胜' });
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
      else if (!here) to = M.mode === 'flight' ? M.pads[player.home] : ahead(player, 0);
      else if (forced != null) { to = forced; forced = null; }
      else if (M.mode === 'swamp' && here.type === '转运' && player.way) { to = player.way; player.way = 0; }
      else if (M.mode === 'maze') {
        const ways = here.ways.filter(w => w !== player.from);
        const open = ways.length ? ways : here.ways;
        if (open.length > 1) {
          state.choice = {
            kind: 'route', remaining: steps,
            options: open.map((w, i) => ({ id: 'w' + i, to: w, landing: w, title: headingName(here, cellAt(w)), hint: routeHint(player, w) })),
          };
          state.step = 'choice';
          state.notice = player.name + ' 来到路口 · 还剩 ' + steps + ' 步';
          return;
        }
        to = open[0];
      } else {
        const options = M.mode === 'swamp' ? null : doorOptions(state, seat, here, steps);
        if (options) {
          state.choice = { kind: 'route', remaining: steps, options };
          state.step = 'choice';
          const where = M.homes ? '回到自家入口' : here.vaultDoor ? '来到宝库门' : '来到岔路口';
          state.notice = player.name + ' ' + where + ' · 还剩 ' + steps + ' 步';
          return;
        }
        to = ahead(player, here.id);
        if (M.homes && isOpenDoor(state, seat, here.id)) to = M.homes[player.home].entry;
      }
      steps -= 1;
      if (to === M.goal && !back) {
        if (steps === 0 || !exactFor(player)) {
          state.trail.push(to);
          state.notice = player.name + ' 掷出 ' + state.die + ' · 抵达王冠终点';
          if (state.teams) return arrive(state, seat);
          return finish(state, seat);
        }
        state.trail.push(to);
        back = true;
        player.bounced = true;
        player.bounces = (player.bounces || 0) + 1;
        continue;
      }
      if ((M.homes || M.mode === 'flight' || M.mode === 'escape') && onLoop(to)) player.distance += 1;
      if (M.coins && to === 1 && player.position) {
        coins(state, seat, 1);
        state.paid = true;
      }
      player.from = player.position;
      player.position = to;
      state.trail.push(to);
      if (M.mode === 'maze') {
        if (M.relics.includes(to) && !player.relics.includes(to) && !player.seen?.includes(to)) {
          player.relics.push(to);
          (player.seen = player.seen || []).push(to);
          state.found = (state.found || 0) + 1;
        }
        if (player.relics.length >= M.need && M.towers.includes(to)) {
          state.notice = player.name + ' 带着 ' + M.need + ' 件秘宝登上王座';
          return finish(state, seat);
        }
      }
      if (M.mode === 'realm' && cellAt(to).type === '渡劫') break;
      if (M.mode === 'lanes' && (cellAt(to).type === '关卡' || cellAt(to).type === '相会')) break;
      if (M.mode === 'swamp' && cellAt(to).type === '转运' && !player.passed) break;
      if (M.mode === 'escape' && player.team === 1 && state.caught == null) {
        const r = runnersOf(state).find(i => state.players[i].position === to);
        if (r != null) state.caught = r;
      }
      if (M.mode === 'clash' && state.caught == null) {
        const foe = others(state, seat).find(i => state.players[i].position === to && !allied(state, seat, i));
        if (foe != null) state.caught = foe;
      }
      if (cellAt(to).milestone && state.first == null) {
        state.first = seat;
        player.shield = 1;
        player.score += 2;
        state.claimed = true;
      }
      if (M.homes && onLoop(to) && state.caught == null) {
        const prey = others(state, seat).find(i => state.players[i].position === to && !allied(state, seat, i));
        if (prey != null) state.caught = prey;
      }
    }
    state.bounced = back;
    land(state, random);
  }

  function headingName(a, b) {
    const dx = b.box[0] - a.box[0], dy = b.box[1] - a.box[1];
    const v = dy < 0 ? '上' : dy > 0 ? '下' : '';
    const h = dx < 0 ? '左' : dx > 0 ? '右' : '';
    return '往' + h + v;
  }

  function routeHint(player, to) {
    // Look a few cells ahead along this corridor for something worth chasing.
    let prev = player.position, at = to;
    for (let i = 0; i < 4; i++) {
      if (M.relics.includes(at) && !player.relics.includes(at) && !(player.seen || []).includes(at)) return '有秘宝';
      if (player.relics.length >= M.need && M.towers.includes(at)) return '去王座';
      const ways = cellAt(at).ways.filter(w => w !== prev);
      if (ways.length !== 1) break;
      prev = at;
      at = ways[0];
    }
    return cellAt(to).type;
  }

  const ITEMS = {
    dash: ['疾风', '+3 步'],
    pick: ['定骰', '选点数'],
    frost: ['冰封', '定对手'],
    double: ['翻倍', '奖励+2'],
  };

  function useItem(state, player, random) {
    const seat = state.currentPlayer;
    const item = player.item;
    player.item = null;
    const foe = leaderOf(state, seat);
    if (item === 'pick') {
      state.tile = '盲盒';
      state.choice = { kind: 'pick', purpose: 'face', title: '定骰', text: '选一个点数直接前进。', options: [1, 2, 3, 4, 5, 6].map(n => ({ id: 'f' + n, title: n + ' 点', hint: cellAt(previewLanding(n, player.position ? cellAt(player.position).next : 1, player.position, false))?.type || '' })) };
      state.step = 'choice';
      state.notice = player.name + ' 使用定骰';
      return;
    }
    if (item === 'frost') {
      stun(state, foe);
      state.notice = player.name + ' 冰封了' + name(state, foe);
      if (state.warded != null) { state.notice += ' · 被护符挡下'; state.warded = null; }
      return;
    }
    if (item === 'double') {
      player.double = true;
      state.players[foe].score -= 1;
      state.notice = player.name + ' 下次任务奖励翻倍 · ' + name(state, foe) + ' −1 分';
      return;
    }
    roll(state, player, { dash: true }, random);
  }

  // Extra steps per roll that keep the longer boards inside a short evening.
  function strideOf(state) {
    const n = state.players.length;
    const table = M.stride || [0, 0, 0];
    const base = table[Math.min(n, 4) - 2];
    if (n <= 4 || M.mode === 'maze') return base;
    if (M.mode === 'realm') return base;
    return base + (M.mode === 'swamp' ? n - 2 : n - 4);
  }
  const rewardOf = (state, map = M) => (map.reward || 0) + (state.players[state.currentPlayer].kind === 'cuck' && !state.teams ? (map.single || 1) : 0);

  function roll(state, player, move, random) {
    state.die = move.face || random(6) + 1;
    state.lastDie = state.die;
    state.rolls = (state.rolls || 0) + 1;
    state.trail = [];
    state.caught = null;
    state.bounced = false;
    state.ambush = null;
    state.wheel = null;
    state.found = 0;
    state.paid = false;
    state.claimed = false;
    state.warded = null;
    let steps = state.die;
    if (move.boost === true) {
      player.score -= BOOST_COST;
      steps += 1;
      state.boosted = true;
      const helper = friendOf(state, state.currentPlayer) ?? nearestRival(state, state.currentPlayer);
      state.players[helper].score += 1;
      state.helper = helper;
    } else state.boosted = false;
    if (move.dash) steps += 3;
    state.dashed = !!move.dash;
    const seat = state.currentPlayer;
    state.pace = '';
    if (player.rush) {
      steps += player.rush;
      state.pace = ' · 快车 +' + player.rush + ' 步';
      player.rush = 0;
    }
    const n = state.players.length;
    const stride = strideOf(state);
    if (stride) {
      steps += stride;
      state.pace += ' · 疾行 +' + stride + ' 步';
    }
    if (M.mode === 'escape') {
      const extra = (player.team === 0 ? ESCAPE_PACE : HUNT_PACE)[n] || 0;
      if (extra) {
        steps += extra;
        state.pace += ' · ' + (player.team === 0 ? '逃者' : '追者') + ' +' + extra + ' 步';
      }
    }
    if (player.kind === 'cuck' && !state.teams && !M.coins && M.mode !== 'maze') {
      steps += 1;
      state.pace += ' · ' + player.name + ' +1 步';
    }
    if (player.kind === 'cuck' && M.mode === 'escape') {
      steps += 1;
      state.pace += ' · ' + player.name + '追击 +1 步';
    }
    if (state.teams && n % 2 === 1 && M.mode !== 'escape') {
      const mine = matesOf(state, seat).length + 1;
      if (mine * 2 < n) {
        const extra = underdogSteps(n, M.mode);
        if (extra) {
        steps += extra;
        state.pace += ' · 孤军 +' + extra + ' 步';
        }
      }
    }
    if (M.mode === 'swamp' && cellAt(player.position)?.swamp) {
      steps = (state.die % 2 ? 2 : 3) + (state.boosted ? 1 : 0) + (n > 4 ? 1 : 0);
      state.pace = ' · 沼泽走 ' + steps + ' 格';
    }
    if (M.mode === 'swamp' && cellAt(player.position)?.type === '转运' && !player.way) {
      const c = cellAt(player.position);
      player.way = state.die >= 4 ? c.fork : c.next;
    }
    if (M.mode === 'lanes' && cellAt(player.position)?.type === '关卡') {
      player.tries = 0;
      state.pace = ' · 冲过关卡';
    }
    if (player.landed) {
      const mate = mateOf(state, seat);
      const m = state.players[mate];
      const push = Math.ceil(steps * 0.75);
      if (!m.position) {
        m.position = M.pads[m.home];
        m.distance = 0;
        m.tries = 0;
        state.notice = player.name + ' 掷出 ' + state.die + ' · 把' + m.name + '送上天';
      } else if (onLoop(m.position) && m.distance >= M.loop / 2) {
        m.position = M.runway;
        state.notice = player.name + ' 掷出 ' + state.die + ' · 把' + m.name + '拉上跑道';
      } else {
        shift(state, mate, push);
        state.notice = player.name + ' 掷出 ' + state.die + ' · 推' + m.name + ' +' + push + ' 格';
      }
      const foe = leaderOf(state, seat);
      state.players[foe].score -= 1;
      state.notice += ' · ' + name(state, foe) + ' −1 分';
      return endTurn(state);
    }
    if (M.mode === 'flight' && !player.position) {
      if (state.die < 3 && !player.tries) {
        player.tries = 1;
        const foe = leaderOf(state, seat);
        state.players[foe].score -= 1;
        player.score += 1;
        state.notice = player.name + ' 掷出 ' + state.die + ' · 机库待命，下次必飞 · ' + name(state, foe) + ' −1 分';
        return endTurn(state);
      }
      player.tries = 0;
    }
    if (M.mode === 'realm' && cellAt(player.position)?.type === '渡劫') {
      state.tile = '渡劫';
      state.link = nearestRival(state, seat, true);
      state.notice = player.name + ' 再次挑战天劫';
      return tribulation(state, random);
    }
    walk(state, steps, random);
  }

  const CLEAN = new Set(['couple', 'duo', 'party', 'pairup', 'crowd', 'show']);
  const deck = modeLib ? cards.filter(c => !CLEAN.has(c.bond) || !modeLib.hasBlacklistedWord(c.text)) : cards;
  const EVENTS = { couple: 'duo', trio: 'trio', quad: 'quad', party: 'crowd' };
  const TRIO_BONDS = { cuck: { wife: 'watch', bull: 'yield' }, wife: { cuck: 'tease', bull: 'affair' }, bull: { cuck: 'rivalry', wife: 'affair' } };

  function bondOf(state, type) {
    const me = state.players[state.currentPlayer];
    const other = state.players[state.link];
    if (type === '事件') return EVENTS[state.play];
    if (state.play === 'party') {
      if (state.pairWith != null) return 'pairup';
      return state.tile === '挑战' && state.die === 5 ? 'show' : 'party';
    }
    if (state.play === 'trio') return TRIO_BONDS[me.kind][other.kind];
    if (state.play === 'quad') {
      if (me.pal === state.link) return 'swap';
      return me.lover === state.link ? 'home' : 'same';
    }
    return 'couple';
  }

  // The player this seat most often shares a task with in the current mode.
  function companionOf(state, seat, type) {
    const me = state.players[seat];
    const beat = (state.turn + seat) % 4;
    if (state.play === 'trio') {
      if (me.kind === 'cuck') return beat === 3 ? 2 : 0;
      return beat === 3 ? 1 : me.pal;
    }
    if (state.play === 'quad') return beat === 3 ? me.lover : me.pal;
    if (state.play === 'party' && type === '真心' && beat % 2 === 0 && me.ally == null && !state.teams) return me.pal;
    return null;
  }

  function drawCard(state, type, random) {
    const player = state.players[state.currentPlayer];
    const previous = state.card;
    const round = !previous && deckLib ? deckLib.nextLocalDraw(state, 'adventure:round') : 1;
    const icebreaker = deckLib && deckLib.isIcebreakerRound(state, round);
    const level = previous ? Math.min(previous.level, state.level) : icebreaker ? 1 : state.level;
    const bond = bondOf(state, type);
    const pool = deck.filter(c => c.bond === bond && c.type === type && c.level === level &&
      (!c.role || c.role === player.kind) && c.id !== previous?.id);
    if (!pool.length) return false;
    const card = deckLib
      ? deckLib.pick(pool, {
          state,
          namespace: 'adventure:' + bond + (player.kind || '') + type,
          keyOf: c => c.id || c.text,
          tierOf: c => c.level,
          round,
          randomInt: random,
        })
      : pool[random(pool.length)];
    const target = state.players[state.link];
    const cardNames = state.players.map((p, i) =>
      state.players.some((other, j) => j !== i && other.name === p.name) ? p.name + '（' + (i + 1) + ' 号）' : p.name);
    const also = [];
    const fill = (token, seat) => {
      if (!card.text.includes(token) || seat == null) return '';
      if (seat !== state.currentPlayer && seat !== state.link) also.push(seat);
      return cardNames[seat];
    };
    const third = state.play === 'trio' ? [0, 1, 2].find(i => i !== state.currentPlayer && i !== state.link) : null;
    const labels = {
      角色: cardNames[state.currentPlayer], 对象: cardNames[state.link],
      对方伴侣: fill('{对方伴侣}', target.lover), 伴侣: fill('{伴侣}', player.lover),
      旁观: fill('{旁观}', third), 换伴: fill('{换伴}', player.pal),
      对方换伴: fill('{对方换伴}', target.pal), 搭档: fill('{搭档}', state.pairWith),
      '1号': cardNames[0], '2号': cardNames[1], '3号': cardNames[2],
    };
    // Substitute once so a nickname containing a placeholder stays literal.
    const text = card.text.replace(/\{([^{}]+)\}/g, (token, key) => labels[key] ?? token);
    state.card = { ...card, text, relation: bond, ...(also.length ? { also } : {}) };
    state.choice = null;
    state.step = 'card';
    return true;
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
      state.notice = player.name + ' 没有换位 · +2 分，' + name(state, rival) + ' −1 分';
      return endTurn(state);
    }
    const link = state.players[target];
    state.link = target;
    if (purpose === 'rps') return startRps(state, target);
    if (purpose === 'jam') {
      hurt(state, target, 2);
      shift(state, seat, 1);
      player.score += 1;
      state.notice = player.name + ' 干扰' + link.name + ' · 对方 −2 格，自己 +1 格';
      return endTurn(state);
    }
    if (purpose === 'pairup') {
      const rest = others(state, seat).filter(i => i !== target);
      state.pairWith = rest[random(rest.length)];
      state.notice = player.name + ' 把' + link.name + '和' + name(state, state.pairWith) + '配成一对';
      return drawCard(state, '挑战', random);
    }
    if (purpose === 'meet' || purpose === 'raid') {
      state.notice = player.name + ' · ' + state.tile + (purpose === 'meet' ? ' · 约上 ' : ' · 盯上 ') + link.name;
      return drawCard(state, CARD_FOR[state.tile], random);
    }
    if (purpose === 'duel-dice') return diceDuel(state, target, random);
    if (purpose === 'stun') {
      stun(state, target);
      player.score += 1;
      state.notice = player.name + ' 定住了' + link.name;
      return endTurn(state);
    }
    if (purpose === 'bond') {
      breakAlly(state, seat);
      breakAlly(state, target);
      player.ally = target;
      link.ally = seat;
      player.allyLeft = link.allyLeft = 4;
      const stage = cellAt(player.position).stage;
      const up = M.stages[stage + 1].start;
      player.position = up;
      if (link.position < up) link.position = up;
      else shift(state, target, 2);
      player.score += 1;
      link.score += 1;
      state.trail.push(up);
      state.notice = player.name + ' 与 ' + link.name + ' 结为道侣 · 双双升入' + M.stages[stage + 1].name;
      return endTurn(state);
    }
    if (purpose === 'chase' || purpose === 'call' || purpose === 'duel') {
      state.notice = player.name + ' · ' + state.tile + (purpose === 'call' ? ' · 点了 ' : ' · 盯上 ') + link.name;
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
      state.notice = player.name + ' 穿过 ' + cell.portalKey + ' 门' + (ahead ? ' · 带' + link.name + ' +2 格' : ' · 拽' + link.name + ' −2 格');
      return endTurn(state);
    }
    if (purpose === 'swap') {
      if (!link.position) {
        shift(state, seat, 1);
        link.score += 1;
        state.notice = link.name + ' 还在起点 · ' + player.name + ' +1 格';
        return endTurn(state);
      }
      [player.position, link.position] = [link.position, player.position];
      player.from = link.from = 0;
      player.score += 1;
      link.score -= 1;
      state.notice = player.name + ' 与 ' + link.name + ' 互换位置';
      return endTurn(state);
    }
  }

  const bondable = (state, a, b) => {
    const p = state.players[a];
    if (state.play === 'trio') return p.mate === b;
    return state.players.length === 2 || p.mate == null || p.mate === b;
  };
  const friendsIn = (state, seat, pool) => {
    const f = pool.filter(i => allied(state, seat, i));
    return f.length ? f : pool;
  };

  function land(state, random) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const cell = cellAt(player.position);
    let type = cell.type;
    const here = others(state, seat).filter(i => state.players[i].position === player.position);
    let bumped = here.find(i => !allied(state, seat, i)) ?? here[0];
    if (M.mode === 'escape' || M.mode === 'clash' || M.mode === 'lanes') {
      if (landMode(state, cell, random)) return;
    }
    if (state.play === 'party' && type === '真心' && state.die % 3 === 0 && !cell.fork && !cell.vaultDoor) type = '事件';
    if (M.mode === 'swamp' && bumped != null && !allied(state, seat, bumped) && !cell.swamp && cell.type !== '转运') {
      kick(state, bumped);
      bumped = undefined;
    }
    if (M.coins && bumped != null && !allied(state, seat, bumped) && type !== '事件') type = '决斗';
    if (M.mode === 'flight' && onLoop(cell.id) && bumped != null && !allied(state, seat, bumped)) type = '撞机';
    if (M.mode === 'maze' && bumped != null && !allied(state, seat, bumped)) type = '猜拳';
    if (M.mode === 'realm' && type === '渡劫') {
      state.tile = type;
      state.link = nearestRival(state, seat, true);
      state.notice = leadOf(state, type);
      return tribulation(state, random);
    }
    if (M.mode === 'realm' && type !== '渡劫' && bumped != null) {
      if (player.demon || state.players[bumped].demon) type = '斗法';
      else if (player.ally == null && state.players[bumped].ally == null && cell.stage < M.stages.length - 1 && bondable(state, seat, bumped)) type = '结缘';
    }
    state.tile = type;
    const hostile = HOSTILE.has(type);
    let lead = player.name + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + (state.bounced ? ' · 超出弹回' : '') + (state.ambush != null ? ' · 伏击' + name(state, state.ambush) + ' −3 格' : '') + ' · ' + type;
    let fixed = false;
    if (state.found) lead += ' · 收下 ' + state.found + ' 件秘宝';
    if (state.paid) lead += ' · 过起点 +1 金币';
    if (state.claimed) lead += ' · 抢先进入内圈，得护符';
    if (state.dashed) lead += ' · 疾风 +3 步';
    if (state.pace) lead += state.pace;
    const owner = M.coins ? state.stakes[cell.id] : null;
    if (owner != null && owner !== seat && !allied(state, seat, owner)) {
      delete state.stakes[cell.id];
      const taken = steal(state, seat, owner, 2);
      state.players[owner].score += 2;
      lead += ' · 付给' + name(state, owner) + ' ' + taken + ' 金币过路费';
    }

    const openRoad = ['race', 'portal', 'spiral'].includes(M.id);
    if (state.play === 'trio' && openRoad && bumped != null && !allied(state, seat, bumped) && CARD_FOR[type] && type !== '事件') {
      state.tile = '斗法';
      state.notice = lead;
      diceDuel(state, bumped, random, true);
      return;
    }
    if (type === '撞机' || type === '斗法' || (type === '猜拳' && bumped != null && !allied(state, seat, bumped)) || (type === '结缘' && bumped != null && bondable(state, seat, bumped))) {
      state.link = bumped;
      state.notice = lead;
      return special(state, type, cell, random);
    }
    if (M.homes && state.caught != null) {
      type = '抓捕';
      state.tile = type;
      state.link = state.caught;
      fixed = true;
      lead = player.name + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + ' · 揪住了' + name(state, state.caught);
    } else if (bumped != null && (type === '换位' || type === '传送' || (type === '陷阱' && allied(state, seat, bumped)))) {
      state.link = bumped;
      fixed = true;
    } else if (bumped != null && hostile && type !== '挑战' && state.players.length > 2 && allied(state, seat, bumped)) {
      state.link = nearestRival(state, seat, true);
    } else if (bumped != null && (state.play === 'trio' || state.play === 'quad') && CARD_FOR[type] && !['追击', '决斗', '抓捕'].includes(type)) {
      state.players[bumped].score += 1;
      lead += ' · 偶遇' + name(state, bumped) + '，对方 +1 分';
      state.link = companionOf(state, seat, type);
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
      } else if (state.play === 'couple' && openRoad && CARD_FOR[type] && type !== '事件') {
        shift(state, bumped, -1);
        player.score += 1;
        lead += ' · 把' + name(state, bumped) + '挤退 1 格';
      } else if (hostile) {
        state.players[bumped].score -= 2;
        player.score += 1;
        lead += ' · 撞上' + name(state, bumped) + '，对方 −2 分';
      } else {
        state.players[bumped].score += 1;
        lead += ' · 偶遇' + name(state, bumped) + '，对方 +1 分';
      }
    } else if (CARD_FOR[type] && !['追击', '决斗', '抓捕'].includes(type) && companionOf(state, seat, type) != null) {
      state.link = companionOf(state, seat, type);
    } else if (hostile) {
      state.link = nearestRival(state, seat, true);
    } else {
      state.link = friendOf(state, seat) ?? nearestRival(state, seat);
    }
    if (M.mode === 'escape') {
      const friend = friendOf(state, seat);
      const pal = (state.play === 'trio' || state.play === 'quad') && CARD_FOR[type] && !['追击', '决斗'].includes(type) ? companionOf(state, seat, type) : null;
      if (pal != null) state.link = pal;
      else if (!hostile && friend != null && type !== '搜捕' && type !== '藏身') state.link = friend;
      else state.link = player.team === 0 ? nearestRival(state, seat, true) : runnerFor(state, seat);
    }
    if (state.play === 'quad' && state.halfway == null && !M.coins && !M.loop && M.mode !== 'maze' && M.mode !== 'clash' && progressFor(player) >= M.length / 2) {
      state.halfway = seat;
      player.rush = 2;
      lead += ' · 率先过半，获得快车特权';
    }
    state.notice = lead;

    const pool = state.teams ? others(state, seat).filter(i => !state.players[i].landed) : others(state, seat);
    if (!pool.length) pool.push(...others(state, seat));
    const foes = pool.filter(i => !allied(state, seat, i));
    if (M.mode === 'realm' && player.demon && type !== '渡劫' && (['挑战', '追击', '结缘'].includes(type) || state.die % 2 === 0)) {
      return askTarget(state, 'duel-dice', foes.length ? foes : pool, '找谁斗法', '你已入魔，和选中的人比骰子。赢了就抢走 2 格并恢复清醒。', random);
    }
    if (M.mode === 'flight' && onLoop(cell.id) && player.distance >= M.loop) {
      player.position = M.runway;
      state.trail.push(M.runway);
      const l = state.players[state.link];
      l.score += 1;
      player.score += 1;
      state.notice += ' · 绕满一圈，自动进入跑道 · ' + l.name + ' +1 分';
      return endTurn(state);
    }
    if (SPECIAL.has(type)) return special(state, type, cell, random);
    if (type === '传送') {
      const ahead = cell.portal > cell.id;
      return askTarget(state, 'portal', ahead ? friendsIn(state, seat, pool) : (foes.length ? foes : pool), ahead ? '带谁同行' : '拽谁回头',
        ahead ? '你穿到 ' + cell.portalKey + ' 门出口，选中的人也前进 2 格。' : '你被送回 ' + cell.portalKey + ' 门出口，选中的人也后退 2 格。', random);
    }
    if (type === '换位') {
      const onBoard = pool.filter(i => state.players[i].position && !(M.mode === 'realm' && cellAt(state.players[i].position).type === '渡劫'));
      return askTarget(state, 'swap', onBoard.length ? onBoard : pool, '和谁换位', '你现在在第 ' + player.position + ' 格。和选中的人互换位置。', random);
    }
    if (state.play === 'party' && type === '挑战' && !fixed && state.die % 2 === 0) {
      return askTarget(state, 'call', foes.length ? foes : pool, '点谁挑战', '点一位玩家和你一起完成挑战。', random);
    }
    if (!fixed) {
      const mark = state.play === 'quad' && foes.includes(player.pal) ? [player.pal] : foes.length ? foes : pool;
      if (type === '追击') return askTarget(state, 'chase', mark, '追击谁', chaseText(state, cell), random);
      if (type === '决斗') return askTarget(state, 'duel', mark, '向谁决斗', '完成挑战就抢走对方 2 枚金币。', random);
      if (type === '点名' && (state.play === 'trio' || state.play === 'quad')) return askTarget(state, 'call', [player.pal], '点谁作伴', '', random);
      if (type === '点名') {
        const text = M.mode === 'clash'
          ? [...new Set(pool.map(i => allied(state, seat, i)))].map(friend => {
            const who = friend ? '队友' : '对手';
            return '点' + who + '：' + companionText(state, friend, who);
          }).join('；') + '。'
          : M.coins ? '完成真心话，你们各得 1 枚金币。' : M.mode === 'maze' ? '完成真心话攒 1 枚宝印，对方 +1 分。' : '完成真心话，你们各前进 1 格。';
        return askTarget(state, 'call', pool, '点谁作伴', text, random);
      }
    }

    if (CARD_FOR[type]) {
      if (type !== '事件' && type !== '抓捕') state.notice += (hostile ? ' · 对上 ' : ' · 牵连 ') + name(state, state.link);
      return drawCard(state, CARD_FOR[type], random);
    }
    if (type === '结盟') {
      if (state.play === 'party' && state.die % 2 === 1) {
        return askTarget(state, 'pairup', pool, '给谁配对', '选一位玩家，再随机配上一位搭档，请两人一起完成挑战。', random);
      }
      if (state.play === 'quad' && pool.includes(player.pal)) {
        state.link = player.pal;
        state.swapped = true;
        state.notice += ' · 和' + name(state, player.pal) + '换伴互动';
        return drawCard(state, '挑战', random);
      }
      if (player.mate != null && state.players.length > 2 && pool.includes(player.mate)) return formAlly(state, player.mate);
      if (state.play === 'trio') return formAlly(state, pool.includes(player.lover) ? player.lover : pool[0]);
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
      state.notice += ' · 得 2 金币，分给' + link.name + ' 1 枚';
      if (state.stakes[cell.id] == null) {
        return offer(state, 'stake', '要押注吗', '在这格押 1 枚金币。下一位停在这里的对手要付你 2 枚。', [
          { id: 'keep', title: '收好金币', hint: '不押注' },
          { id: 'stake', title: '押下 1 枚', hint: '等对手上门' },
        ]);
      }
    } else if (type === '捷径') {
      shift(state, seat, 2);
      shift(state, state.link, 1);
      state.notice += ' · 自己 +2 格，带上' + link.name + ' +1 格';
    } else if (type === '陷阱') {
      if (M.coins) {
        const taken = steal(state, seat, state.link, 1);
        shift(state, seat, -1);
        if (!taken) { player.score -= 1; link.score += 1; }
        state.notice += taken ? ' · 掉了 1 金币给' + link.name : ' · 自己 −1 格 −1 分';
      } else {
        const loss = cell.ring === 'inner' ? 3 : 2;
        if (allied(state, seat, state.link)) {
          shift(state, seat, -(loss - 1));
          link.score -= 1;
          state.notice += ' · 盟友' + link.name + '替你分担，自己 −' + (loss - 1) + ' 格，盟友 −1 分';
        } else {
          shift(state, seat, -loss);
          shift(state, state.link, -1);
          state.notice += ' · 自己 −' + loss + ' 格，连累' + link.name + ' −1 格';
        }
      }
    }
    endTurn(state);
  }

  const SPECIAL = new Set(['飞跃', '渡劫', '结缘', '心魔', '转盘', '猜拳', '护符', '定身', '再掷', '云梯', '秘宝', '盲盒', '幻境', '撞机', '斗法',
    '干扰', '关卡', '相会', '藏身', '搜捕', '转运', '雷区', '均富', '快车', '突袭']);

  function leadOf(state, type) {
    const p = state.players[state.currentPlayer];
    return p.name + ' 掷出 ' + state.die + (state.boosted ? ' 借力 ' + name(state, state.helper) + ' +1 步' : '') + (state.pace || '') + ' · ' + type;
  }

  // Handles the encounters that replace the cell's own effect on the newer maps.
  function landMode(state, cell, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    if (M.mode === 'escape' && state.caught != null) {
      state.tile = '追捕';
      state.link = state.caught;
      state.notice = leadOf(state, '追上了' + name(state, state.caught));
      drawCard(state, '挑战', random);
      return true;
    }
    if (M.mode === 'clash' && state.caught != null) {
      startRps(state, state.caught);
      state.notice = leadOf(state, '和' + name(state, state.caught) + '狭路相逢');
      return true;
    }
    if (M.mode === 'lanes' && (cell.type === '相会' || cell.type === '关卡')) {
      state.tile = cell.type;
      state.link = cell.type === '相会' ? friendOf(state, seat) ?? nearestRival(state, seat) : nearestRival(state, seat, true);
      state.notice = leadOf(state, cell.type);
      special(state, cell.type, cell, random);
      return true;
    }
    return false;
  }

  function kick(state, victim) {
    const v = state.players[victim];
    let pos = cellAt(v.position).prev;
    while (pos && state.players.some((q, i) => i !== victim && q.position === pos)) pos = cellAt(pos).prev;
    if (v.shield > 0) {
      v.shield -= 1;
      state.pace = (state.pace || '') + ' · ' + v.name + '的护符挡住了顶撞';
      return;
    }
    v.position = pos;
    v.way = 0;
    v.score -= 2;
    state.pace = (state.pace || '') + ' · 把' + v.name + '顶退';
  }

  function offer(state, purpose, title, text, options) {
    state.choice = { kind: 'pick', purpose, title, text, options };
    state.step = 'choice';
    state.notice += ' · ' + title;
  }

  function hurt(state, seat, n) {
    const p = state.players[seat];
    shift(state, seat, -n);
    p.score -= 1;
  }

  function stun(state, seat) {
    const p = state.players[seat];
    if (p.shield > 0) { p.shield -= 1; state.warded = seat; p.score += 1; return; }
    p.stun = 1;
    p.score -= 1;
  }

  function special(state, type, cell, random) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const foes = foesOf(state, seat);
    const link = state.players[state.link];
    if (type === '渡劫') return tribulation(state, random);
    if (type === '干扰') return askTarget(state, 'jam', foes, '干扰谁', '选中的人在自己的赛道上后退 2 格，你前进 1 格。', random);
    if (type === '相会' && state.play !== 'couple') return askTarget(state, 'meet', [player.pal], '和谁相会', '', random);
    if (type === '相会') return askTarget(state, 'meet', friendsIn(state, seat, others(state, seat)), '和谁相会', '一起完成真心话，两人各前进 1 格。', random);
    if (type === '突袭') return askTarget(state, 'raid', foes, '突袭谁', '完成挑战后，把对方打退 3 格。', random);
    if (type === '关卡') {
      const face = random(6) + 1;
      const foe = leaderOf(state, seat);
      if (face >= 3) {
        const gate = cellAt(player.position);
        player.position = ahead(player, player.position);
        state.trail.push(player.position);
        player.score += 2;
        state.players[foe].score -= 1;
        state.notice += ' · 掷出 ' + face + ' 闯关成功 · ' + name(state, foe) + ' −1 分';
        if (state.play === 'trio' && player.kind !== 'wife') {
          const row = gate.box[1];
          if (!state.gates.includes(row)) {
            state.gates.push(row);
            player.shards += 1;
            shift(state, seat, 1);
            state.notice += ' · 夺得王座碎片 +1 格';
          }
        }
      } else {
        player.tries = 1;
        player.score -= 1;
        state.players[foe].score += 1;
        state.notice += ' · 掷出 ' + face + ' 没过关，下次必过 · ' + name(state, foe) + ' +1 分';
      }
      return endTurn(state);
    }
    if (type === '搜捕' || type === '藏身') {
      const runner = player.team === 0 ? player : state.players[state.link];
      if (type === '搜捕') {
        const h = player.team === 1 ? seat : state.link;
        shift(state, h, 2);
        state.players[h].score += 1;
        runner.score -= 1;
        state.notice += ' · ' + name(state, h) + ' 扑近 2 格，' + runner.name + ' −1 分';
      } else if (player.team === 0) {
        player.shield = 1;
        player.score += 1;
        link.score -= 2;
        state.notice += ' · 藏了起来，得到护符 · ' + link.name + ' −2 分';
      } else {
        hurt(state, seat, 2);
        runner.score += 1;
        state.notice += ' · 迷路 −2 格，' + runner.name + ' +1 分';
      }
      return endTurn(state);
    }
    if (type === '转运') {
      const face = random(6) + 1;
      player.passed = true;
      player.way = face >= 4 ? cell.fork : cell.next;
      player.score += face >= 4 ? 1 : -1;
      link.score += 2;
      state.notice += ' · 再掷出 ' + face + '，下次走' + (face >= 4 ? '近路' : '大路') + ' · ' + link.name + ' +2 分';
      return endTurn(state);
    }
    if (type === '雷区') {
      return offer(state, 'mine', '踩中雷区', '自己扛下这颗雷，或者完成挑战把它甩给' + link.name + '。', [
        { id: 'toss', title: '甩给' + link.name, hint: '完成后对方退 3 格' },
        { id: 'take', title: '自己扛下', hint: '自己退 2 格' },
      ]);
    }
    if (type === '均富') {
      const rich = leaderOf(state, seat);
      const r = state.players[rich];
      const total = player.coins + r.coins;
      const half = Math.floor(total / 2);
      if (r.coins > player.coins) {
        player.coins = total - half;
        r.coins = half;
        r.score -= 1;
        state.notice += ' · 和' + r.name + '平分金币';
      } else {
        coins(state, seat, 1);
        coins(state, state.link, 1);
        link.score += 1;
        state.notice += ' · 和' + link.name + '各得 1 金币';
      }
      player.score += 1;
      return endTurn(state);
    }
    if (type === '快车') {
      player.rush = 3;
      player.score += 1;
      link.score += 1;
      state.notice += ' · 下次多走 3 步，' + link.name + ' +1 分';
      return endTurn(state);
    }
    if (type === '飞跃') {
      return offer(state, 'leap', '要飞跃吗', '完成一张挑战卡就冲上跑道，再按骰子点数前进。继续绕场则自己和同伴各 +1 格。', [
        { id: 'leap', title: '挑战飞跃', hint: '完成后进跑道' },
        { id: 'circle', title: '继续绕场', hint: '和同伴 +1 格' },
      ]);
    }
    if (type === '撞机') {
      return offer(state, 'crash', '撞上' + link.name, '完成挑战卡后，由你决定怎么处置' + link.name + '。', [
        { id: 'hangar', title: '打回机库', hint: '对方重新起飞' },
        { id: 'bump', title: '撞退 2 格', hint: '你 +2 分' },
      ]);
    }
    if (type === '斗法') return diceDuel(state, state.link, random);
    if (type === '结缘') {
      const open = others(state, seat).filter(i => !state.players[i].demon && state.players[i].position && bondable(state, seat, i));
      const here = open.includes(state.link) && state.players[state.link].position === player.position ? [state.link] : open;
      if (!here.length || cell.stage >= M.stages.length - 1) {
        shift(state, seat, 2);
        shift(state, state.link, 1);
        link.score += 1;
        state.notice += ' · 灵气充沛 +2 格，' + link.name + ' +1 格';
        return endTurn(state);
      }
      return askTarget(state, 'bond', here, '与谁结缘', '结为道侣后，两人一起升入下一境，渡劫时也更容易过关。', random);
    }
    if (type === '心魔') {
      const target = foes.find(i => state.players[i].demon) ?? leaderOf(state, seat);
      state.link = target;
      return offer(state, 'hex', '心魔缠身', '完成一张真心话就能化解心魔。', [
        { id: 'face', title: '直面心魔', hint: '完成后 +2 格' },
        { id: 'pass-hex', title: '转嫁' + name(state, target), hint: '完成后对方退 3 格' },
      ]);
    }
    if (type === '转盘') {
      return offer(state, 'wheel', '幸运转盘', '转一次轮盘，结果会牵连到其他人。', [{ id: 'spin', title: '转动轮盘', hint: '看看运气' }]);
    }
    if (type === '猜拳') {
      if (link.position === player.position && !allied(state, seat, state.link)) return startRps(state, state.link);
      return askTarget(state, 'rps', foes, '和谁猜拳', M.mode === 'maze' ? '两人暗中出拳，赢的人抢走 1 件秘宝。' : '两人暗中出拳，赢的人 +2 格，输的人 −1 格。', random);
    }
    if (type === '护符') {
      player.shield = 1;
      player.score += 1;
      link.score += 1;
      state.notice += ' · 得到护符，' + link.name + ' 沾光 +1 分';
      return endTurn(state);
    }
    if (type === '定身') return askTarget(state, 'stun', foes, '定住谁', '选中的人下一轮不能行动，并 −1 分。', random);
    if (type === '再掷') {
      state.again = true;
      link.score += 1;
      player.score += 1;
      state.notice += ' · ' + link.name + ' +1 分';
      return endTurn(state);
    }
    if (type === '云梯') {
      if (state.play === 'trio' || state.play === 'quad') state.link = player.pal;
      state.notice += ' · 牵连 ' + name(state, state.link);
      return drawCard(state, '挑战', random);
    }
    if (type === '秘宝') {
      const foe = leaderOf(state, seat);
      player.score += 1;
      state.players[foe].score -= 1;
      state.notice += ' · ' + name(state, foe) + ' −1 分';
      return endTurn(state);
    }
    if (type === '盲盒') {
      return offer(state, 'box', '挑一个盲盒', '盒子里可能是好东西，也可能是麻烦。', [
        { id: 'box-a', title: '红盒', hint: '？' },
        { id: 'box-b', title: '蓝盒', hint: '？' },
        { id: 'box-c', title: '金盒', hint: '？' },
      ]);
    }
    if (type === '幻境') {
      player.position = cell.dreamIn;
      state.trail.push(cell.dreamIn);
      shift(state, state.link, 1);
      link.score += 1;
      state.again = true;
      state.notice += ' · 卷入幻境，' + link.name + ' +1 格';
      return endTurn(state);
    }
  }

  function startRps(state, target) {
    state.link = target;
    state.tile = '猜拳';
    state.card = null;
    state.choice = null;
    state.voteCount = (state.voteCount || 0) + 1;
    state.vote = { id: state.voteCount, kind: 'rps', ballots: {}, pair: [state.currentPlayer, target] };
    state.step = 'vote';
    state.notice = name(state, state.currentPlayer) + ' 和 ' + name(state, target) + ' 猜拳';
  }

  function settleRps(state) {
    const { pair: [a, b], ballots } = state.vote;
    const x = ballots[a], y = ballots[b];
    if (!x || !y || x === y) {
      state.players[a].score += 1;
      state.players[b].score += 1;
      state.notice = (x && y ? '都出了' + HANDS[x] : '猜拳中止') + ' · 平局，各 +1 分';
      return endTurn(state);
    }
    const win = BEATS[x] === y ? a : b;
    const lose = win === a ? b : a;
    const W = state.players[win], L = state.players[lose];
    const head = W.name + '出' + HANDS[ballots[win]] + '赢了' + L.name + '的' + HANDS[ballots[lose]];
    W.score += 2;
    if (M.mode === 'maze') {
      if (L.shield > 0) {
        L.shield -= 1;
        L.score -= 1;
        state.notice = head + ' · 护符保住了秘宝';
      } else if (L.relics.length) {
        const taken = L.relics.find(r => !W.relics.includes(r)) ?? L.relics[L.relics.length - 1];
        L.relics.splice(L.relics.indexOf(taken), 1);
        W.relics.push(taken);
        L.score -= 1;
        state.notice = head + ' · 抢走 1 件秘宝';
      } else {
        stun(state, lose);
        state.notice = head + ' · ' + L.name + '被定住';
      }
    } else if (M.mode === 'clash') {
      shift(state, win, 2);
      hurt(state, lose, 2);
      state.notice = head + ' · 赢方 +2 格，输方 −2 格';
    } else {
      shift(state, win, 2);
      hurt(state, lose, 1);
      state.notice = head + ' · 赢方 +2 格，输方 −1 格';
    }
    endTurn(state);
  }

  function diceDuel(state, target, random, caught = false) {
    const seat = state.currentPlayer;
    const a = state.players[seat], b = state.players[target];
    state.choice = null;
    state.link = target;
    const x = random(6) + 1, y = random(6) + 1;
    const win = x >= y ? seat : target;
    const lose = win === seat ? target : seat;
    const W = state.players[win], L = state.players[lose];
    if (caught) {
      W.score += 2;
      hurt(state, lose, 3);
      state.notice = '撞破现场 · ' + a.name + ' ' + x + ' 点对 ' + b.name + ' ' + y + ' 点 · ' + L.name + '退 3 格';
      return endTurn(state);
    }
    W.score += 2;
    L.score -= 1;
    shift(state, win, 2);
    shift(state, lose, -2);
    let tail = '';
    if (W.demon) { W.demon = false; tail = ' · ' + W.name + '恢复清醒'; }
    else if (L.demon) { L.demon = false; tail = ' · ' + L.name + '被打醒'; }
    else if (L.ally != null) { breakAlly(state, lose); tail = ' · 拆散了' + L.name + '的道侣'; }
    state.notice = a.name + ' ' + x + ' 点对 ' + b.name + ' ' + y + ' 点 · ' + W.name + '胜 +2 格，' + L.name + ' −2 格' + tail;
    endTurn(state);
  }

  function tribulation(state, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    const stage = cellAt(p.position).stage;
    const last = stage === M.stages.length - 1;
    const need = p.ally != null || state.players.length > 5 ? 2 : 3;
    const options = [{ id: 'face', title: '硬闯天劫', hint: '掷 ' + need + ' 点以上' }];
    if (p.shield > 0) options.push({ id: 'ward', title: '祭出护符', hint: '必定过关' });
    else if (p.score >= 3) options.push({ id: 'aid', title: '借人护法', hint: '花 3 分，' + (need - 1) + ' 点以上' });
    state.tile = '渡劫';
    state.choice = null;
    if (options.length === 1) return crossGate(state, 'face', random);
    offer(state, 'gate', last ? '飞升天劫' : M.stages[stage].name + '天劫', '过关就进入下一境；失败会退回本境起点并入魔。', options);
  }

  function crossGate(state, how, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    const stage = cellAt(p.position).stage;
    const S = M.stages[stage];
    let need = p.ally != null || state.players.length > 5 ? 2 : 3;
    const helper = friendOf(state, seat) ?? nearestRival(state, seat);
    if (how === 'ward') { p.shield -= 1; need = 1; }
    if (how === 'aid') { p.score -= 3; need -= 1; state.players[helper].score += 2; }
    const face = random(6) + 1;
    state.choice = null;
    if (face >= need) {
      p.demon = false;
      p.score += 2;
      if (p.ally != null) { state.players[p.ally].score += 1; shift(state, p.ally, 1); }
      const foe = leaderOf(state, seat);
      if (how !== 'aid' || foe !== helper) state.players[foe].score -= 1;
      if (stage === M.stages.length - 1) {
        state.notice = p.name + ' 掷出 ' + face + ' · 渡过飞升天劫';
        return finish(state, seat);
      }
      const up = M.stages[Math.min(M.stages.length - 1, stage + (state.players.length > 5 ? 2 : 1))];
      p.position = up.start;
      state.trail.push(p.position);
      state.notice = p.name + ' 掷出 ' + face + ' · 渡劫成功，进入' + up.name + (how === 'aid' && foe === helper ? ' · ' + name(state, helper) + '护法 +2 分' : ' · ' + name(state, foe) + ' −1 分');
      return endTurn(state);
    }
    breakAlly(state, seat);
    p.position = S.start;
    p.demon = true;
    p.score -= 1;
    const watcher = nearestRival(state, seat, true);
    state.players[watcher].score += 1;
    state.notice = p.name + ' 掷出 ' + face + ' · 渡劫失败，退回' + S.name + '起点并入魔 · ' + name(state, watcher) + ' +1 分';
    endTurn(state);
  }

  function spinWheel(state, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    const idx = random(WHEEL.length);
    const [id, label] = WHEEL[idx];
    state.wheel = idx;
    const foe = leaderOf(state, seat);
    const friend = friendOf(state, seat) ?? nearestRival(state, seat);
    const head = p.name + ' 转到「' + label + '」';
    if (M.mode === 'maze' && ['wind', 'share', 'flip', 'raid'].includes(id)) {
      const o = state.players[foe];
      if (id === 'wind') {
        p.score += 3; p.marks += 1; state.players[friend].score += 1;
        state.notice = head + ' · +3 分 +1 宝印，' + name(state, friend) + ' +1 分';
      } else if (id === 'share') {
        state.players.forEach(q => { q.score += 2; });
        state.notice = head + ' · 全员 +2 分';
      } else if (id === 'flip') {
        [p.position, o.position] = [o.position, p.position];
        p.from = o.from = 0;
        o.score -= 1; p.score += 1;
        state.notice = head + ' · 和' + o.name + '互换位置';
      } else if (o.relics.length && !o.shield) {
        p.relics.push(o.relics.pop()); o.score -= 1;
        state.notice = head + ' · 抢走' + o.name + ' 1 件秘宝';
      } else {
        o.score -= 2; p.score += 2;
        state.notice = head + ' · +2 分，' + o.name + ' −2 分';
      }
      return endTurn(state);
    }
    if (id === 'wind') {
      shift(state, seat, 3); shift(state, friend, 1); state.players[friend].score += 1;
      state.notice = head + ' · +3 格，带' + name(state, friend) + ' +1 格';
    } else if (id === 'share') {
      state.players.forEach((q, i) => { q.score += 1; shift(state, i, 1); });
      state.notice = head + ' · 全员 +1 格 +1 分';
    } else if (id === 'flip') {
      const o = state.players[foe];
      const swappable = o.position && p.position && !inLane(o.position) && !inLane(p.position) && !o.landed && cellAt(o.position).type !== '渡劫';
      if (swappable && standing(state, foe) > standing(state, seat)) {
        [p.position, o.position] = [o.position, p.position];
        [p.distance, o.distance] = [o.distance, p.distance];
        o.score -= 1;
        state.notice = head + ' · 和' + o.name + '互换位置';
      } else {
        hurt(state, foe, 2); shift(state, seat, 1);
        state.notice = head + ' · +1 格，' + o.name + ' −2 格';
      }
    } else if (id === 'raid') {
      hurt(state, foe, 2); shift(state, seat, 2); p.score += 1;
      state.notice = head + ' · +2 格，' + name(state, foe) + ' −2 格';
    } else if (id === 'ward') {
      p.shield = 1; state.players[friend].shield = 1; state.players[friend].score += 1;
      state.notice = head + ' · 你和' + name(state, friend) + '各得护符';
    } else {
      state.again = true; p.score += 1; state.players[foe].score -= 2;
      state.notice = head + ' · ' + name(state, foe) + ' −2 分';
    }
    endTurn(state);
  }

  function openBox(state, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    const linkSeat = state.link;
    const l = state.players[linkSeat];
    const k = random(4);
    if (k === 0) {
      shift(state, seat, 3); shift(state, linkSeat, 2); l.score += 1;
      state.notice = p.name + ' 开出双人礼 · +3 格，' + l.name + ' +2 格';
    } else if (k === 1) {
      p.shield = 1; p.score += 2; l.score += 1;
      state.notice = p.name + ' 开出护符 · +2 分，' + l.name + ' +1 分';
    } else if (k === 2) {
      state.again = true; l.score -= 2; p.score += 1;
      state.notice = p.name + ' 开出加时 · ' + l.name + ' −2 分';
    } else {
      hurt(state, seat, 2); l.score += 1;
      state.notice = p.name + ' 开出惊吓 · −2 格，' + l.name + ' +1 分';
    }
    endTurn(state);
  }

  function handlePick(state, choice, option, random) {
    const seat = state.currentPlayer;
    const p = state.players[seat];
    const link = state.players[state.link];
    state.choice = null;
    switch (choice.purpose) {
      case 'leap':
        if (option.id === 'leap') {
          state.tile = '飞跃';
          if (state.play === 'trio' || state.play === 'quad') state.link = p.pal;
          return drawCard(state, '挑战', random);
        }
        shift(state, seat, 1); shift(state, state.link, 1); link.score += 1;
        state.notice = p.name + ' 继续绕场 · 和' + link.name + '各 +1 格';
        return endTurn(state);
      case 'crash':
        state.crash = option.id;
        state.tile = '撞机';
        return drawCard(state, '挑战', random);
      case 'hex':
        state.hex = option.id;
        if (option.id === 'face') state.link = state.play === 'trio' || state.play === 'quad' ? p.pal : friendOf(state, seat) ?? state.link;
        state.tile = '心魔';
        return drawCard(state, '真心', random);
      case 'face':
        state.tile = null;
        state.step = 'roll';
        return roll(state, p, { face: Number(option.id.slice(1)) }, random);
      case 'mine':
        if (option.id === 'toss') { state.tile = '雷区'; return drawCard(state, '挑战', random); }
        hurt(state, seat, 2);
        link.score += 1;
        state.notice = p.name + ' 扛下雷区 −2 格 · ' + link.name + ' +1 分';
        return endTurn(state);
      case 'wheel': return spinWheel(state, random);
      case 'box': return openBox(state, random);
      case 'gate': return crossGate(state, option.id, random);
      case 'stake': {
        if (option.id === 'stake') {
          coins(state, seat, -1);
          state.stakes[p.position] = seat;
          link.score += 1;
          state.notice += ' · 押下 1 金币';
        }
        return endTurn(state);
      }
    }
  }

  function chaseSpec(stateOrMap, cell = null) {
    const isState = !!(stateOrMap && Array.isArray(stateOrMap.players));
    const map = isState ? mapOf(stateOrMap) : (stateOrMap || M);
    const tileCell = cell || (isState && stateOrMap.players[stateOrMap.currentPlayer]?.position
      ? map.cellAt(stateOrMap.players[stateOrMap.currentPlayer].position)
      : null);
    if (map.mode === 'maze') return { kind: 'maze', marks: 1, foeScore: -1 };
    if (map.coins) return { kind: 'coins', gain: 1, steal: 2 };
    const prevM = M;
    M = map;
    const baseReward = isState
      ? rewardOf(stateOrMap) + (stateOrMap.players[stateOrMap.currentPlayer]?.double ? 2 : 0)
      : (map.reward || 0);
    M = prevM;
    const bonus = tileCell?.bonus || 0;
    if (map.mode === 'escape') {
      return { kind: 'steps', self: 1 + bonus + baseReward, foeBack: 1, foeScore: 0, marks: 0 };
    }
    return { kind: 'steps', self: 2 + bonus + baseReward, foeBack: 2, foeScore: -1, marks: map.homes ? 1 : 0 };
  }

  function chaseText(state, cell) {
    const spec = chaseSpec(state, cell);
    if (spec.kind === 'maze') return `完成挑战攒 ${spec.marks} 枚宝印，对方 −${Math.abs(spec.foeScore)} 分。`;
    if (spec.kind === 'coins') return `完成挑战就抢走对方 ${spec.steal} 枚金币。`;
    const markPart = spec.marks ? `并得 ${spec.marks} 枚猎印` : '';
    const scorePart = spec.foeScore ? ` −${Math.abs(spec.foeScore)} 分` : '';
    return `完成挑战：你前进 ${spec.self} 格${markPart}，对方退 ${spec.foeBack} 格${scorePart}。`;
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
      state.notice = a.name + ' 与 ' + b.name + ' 结成同盟 · 各得 1 金币';
    } else {
      shift(state, seat, 1);
      shift(state, target, 1);
      state.notice = a.name + ' 与 ' + b.name + ' 结成同盟 · 各 +1 格';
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
    if (M.mode === 'maze') { state.players[seat].score += n; return; }
    if (!M.coins) return shift(state, seat, n);
    if (!coins(state, seat, n)) state.players[seat].score += Math.sign(n);
  }

  function settleVote(state) {
    const vote = state.vote;
    if (vote.kind === 'rps') return settleRps(state);
    const unit = M.coins ? ' 金币' : M.mode === 'maze' ? ' 分' : ' 格';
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
      state.notice = player.name + (taken ? ' 抢走' + link.name + ' ' + taken + ' 金币' : ' 得 1 金币 · ' + link.name + ' −1 分');
    } else {
      coins(state, seat, 1);
      coins(state, linkSeat, 1);
      link.score += 1;
      state.notice = player.name + ' 与' + link.name + ' 各得 1 金币';
    }
    if (player.ally != null && player.ally !== linkSeat) {
      coins(state, player.ally, 1);
      state.notice += ' · 盟友' + name(state, player.ally) + ' +1';
    } else if (player.kind === 'cuck') {
      coins(state, seat, 3);
      state.notice += ' · ' + player.name + '加成 +3';
    }
    endTurn(state);
  }

  // Peaceful movement tasks: in clash an opposing target scores instead of moving.
  function companionReward(stateOrMap, friend) {
    const isState = Array.isArray(stateOrMap.players);
    const map = isState ? mapOf(stateOrMap) : stateOrMap;
    const actor = isState ? stateOrMap.players[stateOrMap.currentPlayer] : null;
    const clashFoe = map.mode === 'clash' && !friend;
    const justScore = clashFoe || (isState && !friend && stateOrMap.players.length > 2 && stateOrMap.play !== 'party');
    const baseReward = isState ? rewardOf(stateOrMap, map) : (map.reward || 0);
    const self = 1 + (actor ? (map.cellAt(actor.position)?.bonus || 0) : 0) + baseReward + (actor?.double && !clashFoe ? 2 : 0);
    return { self, targetSteps: justScore ? 0 : 1, targetScore: 1 };
  }

  function companionText(state, friend, name) {
    const r = companionReward(state, friend);
    return '你 +' + r.self + ' 格，' + name + (r.targetSteps ? ' +' + r.targetSteps + ' 格' : ' +' + r.targetScore + ' 分');
  }

  function settleCompanion(state, r) {
    const seat = state.currentPlayer, link = state.link;
    state.players[seat].score += 2;
    state.players[link].score += r.targetScore;
    shift(state, seat, r.self);
    if (r.targetSteps) shift(state, link, r.targetSteps);
    state.notice = name(state, seat) + ' 完成 +' + r.self + ' 格 · ' + name(state, link)
      + (r.targetSteps ? ' 同进 +' + r.targetSteps + ' 格' : ' +' + r.targetScore + ' 分');
  }

  function resolve(state, completed, by = state.currentPlayer) {
    const seat = state.currentPlayer;
    const player = state.players[seat];
    const tile = state.tile;
    let inner = (cellAt(player.position)?.bonus || 0) + rewardOf(state);
    const pairWith = state.pairWith;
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
      state.notice = name(state, by) + ' 婉拒了这张卡 · ' + player.name + ' +1 分';
      return endTurn(state);
    }
    if (!completed) {
      player.score -= 1;
      link.score += 1;
      state.notice = player.name + ' 跳过 −1 分 · ' + link.name + ' +1 分';
      return endTurn(state);
    }
    if (state.card?.relation === 'show') state.showing = true;
    if (state.swapped && tile === '结盟') {
      player.score += 2; link.score += 1;
      const mate = player.mate;
      state.players[mate].score += 1;
      if (M.coins) { coins(state, seat, 2); coins(state, mate, 1); }
      else { shift(state, seat, 1 + inner); shift(state, mate, 1); }
      state.notice = player.name + ' 和' + link.name + '换伴成功 · 自己 +' + (M.coins ? '2 金币' : (1 + inner) + ' 格') + '，' + name(state, mate) + ' +1';
      return endTurn(state);
    }
    if (pairWith != null && tile === '结盟') {
      const mate = state.players[pairWith];
      player.score += 2; link.score += 1; mate.score += 1;
      if (M.coins) { coins(state, seat, 2); coins(state, linkSeat, 1); coins(state, pairWith, 1); }
      else { shift(state, seat, 1 + inner); shift(state, linkSeat, 1); shift(state, pairWith, 1); }
      state.notice = player.name + ' 配对成功 · 自己 +' + (M.coins ? '2 金币' : (1 + inner) + ' 格') + '，' + link.name + '和' + mate.name + ' 各 +1';
      return endTurn(state);
    }
    if (M.coins) return resolveCoins(state);

    if (tile === '相会') {
      player.score += 2; link.score += 1;
      shift(state, seat, 1); shift(state, linkSeat, 1);
      state.notice = player.name + ' 与' + link.name + '相会 · 各 +1 格';
      return endTurn(state);
    }
    if (tile === '突袭' || tile === '雷区') {
      player.score += 2;
      hurt(state, linkSeat, 3);
      shift(state, seat, 1);
      state.notice = player.name + (tile === '突袭' ? ' 突袭' : ' 把雷甩给') + link.name + ' · 对方 −3 格，自己 +1 格';
      return endTurn(state);
    }
    if (M.mode === 'escape') {
      player.score += 2;
      if (tile === '追捕') {
        if (link.shield > 0) {
          link.shield -= 1;
          link.score += 1;
          shift(state, linkSeat, 2);
          state.notice = link.name + ' 借护符脱身 +2 格';
          return endTurn(state);
        }
        const left = link.hearts - 1;
        for (const r of runnersOf(state)) state.players[r].hearts = left;
        player.marks += 1;
        link.score -= 1;
        if (link.hearts <= 0) return teamWin(state, seat, player.name + ' 夺走了' + link.name + '最后一颗红心');
        shift(state, linkSeat, 3);
        state.notice = player.name + ' 夺走' + link.name + ' 1 颗红心 · 还剩 ' + link.hearts + ' 颗，' + link.name + '挣脱 +3 格';
        return endTurn(state);
      }
      const gain = 1 + inner;
      shift(state, seat, gain);
      if (friend) {
        shift(state, linkSeat, 1);
        link.score += 1;
        state.notice = player.name + ' 完成 +' + gain + ' 格 · 带' + link.name + ' +1 格';
      } else if (HOSTILE.has(tile)) {
        hurt(state, linkSeat, 1);
        state.notice = player.name + ' 完成 +' + gain + ' 格 · ' + link.name + ' −1 格';
      } else {
        link.score += 1;
        state.notice = player.name + ' 完成 +' + gain + ' 格 · ' + link.name + ' +1 分';
      }
      return endTurn(state);
    }

    if (tile === '飞跃') {
      player.position = M.runway;
      state.trail.push(M.runway);
      const extra = Math.min(2, Math.ceil((state.die || 1) / 3));
      shift(state, seat, extra);
      player.score += 2;
      shift(state, linkSeat, 1);
      link.score += 1;
      state.notice = player.name + ' 飞跃上跑道 · ' + link.name + ' +1 格';
      return endTurn(state);
    }
    if (tile === '撞机') {
      player.score += 2;
      if (state.crash === 'hangar' && !link.shield) {
        link.position = 0;
        link.distance = 0;
        link.tries = 0;
        link.score -= 1;
        state.notice = player.name + ' 把' + link.name + '打回机库';
      } else {
        hurt(state, linkSeat, 2);
        state.notice = player.name + ' 撞退' + link.name + ' 2 格';
      }
      return endTurn(state);
    }
    if (tile === '云梯') {
      const cell = cellAt(player.position);
      player.position = cell.ladder;
      state.trail.push(cell.ladder);
      player.score += 2;
      shift(state, linkSeat, 1);
      link.score += 1;
      state.notice = player.name + ' 登上云梯 ' + cell.portalKey + ' · ' + link.name + ' +1 格';
      return endTurn(state);
    }
    if (tile === '心魔') {
      player.score += 2;
      if (state.hex === 'pass-hex') {
        hurt(state, linkSeat, 3);
        link.demon = false;
        state.notice = player.name + ' 把心魔转嫁给' + link.name + ' · 对方 −3 格';
      } else {
        shift(state, seat, 2);
        link.score += 1;
        state.notice = player.name + ' 化解心魔 +2 格 · ' + link.name + ' +1 分';
      }
      return endTurn(state);
    }
    if (M.mode === 'maze') {
      player.score += 2;
      player.marks += 1;
      if (HOSTILE.has(tile) && !friend) link.score -= 1;
      else link.score += 1;
      let tail = '';
      if (player.marks >= 2) {
        player.marks = 0;
        const spare = M.relics.find(r => !player.relics.includes(r));
        if (spare != null) { player.relics.push(spare); tail = ' · 换得 1 件秘宝'; }
      }
      state.notice = player.name + ' 完成任务' + (tail || ' · 攒 1 枚宝印') + ' · ' + link.name + (HOSTILE.has(tile) && !friend ? ' −1 分' : ' +1 分');
      return endTurn(state);
    }

    const companion = companionReward(state, friend);
    if (M.mode === 'clash' && !friend && !HOSTILE.has(tile)) {
      settleCompanion(state, companion);
      return endTurn(state);
    }
    const chase = tile === '追击' ? chaseSpec(state, cellAt(player.position)) : null;
    if (player.double) { inner += 2; player.double = false; }
    if (M.mode === 'spiral' && !player.item) {
      const keys = Object.keys(ITEMS);
      player.item = keys[((state.die || 1) + (player.drawn = (player.drawn || 0) + 1)) % keys.length];
      state.gained = player.item;
    }
    if (tile === '抓捕') {
      player.marks += 1;
      player.score += 2;
      link.score -= 1;
      shift(state, linkSeat, -2);
      shift(state, seat, 1);
      state.notice = player.name + ' 抓住' + link.name + ' · 猎印 +1，对方退 2 格';
      if (player.ally != null && player.ally !== linkSeat) shift(state, player.ally, 1);
      return endTurn(state);
    }
    if (tile === '挑战' || tile === '决斗') {
      const gain = 1 + inner;
      player.score += 2;
      shift(state, seat, gain);
      if (friend) {
        shift(state, linkSeat, 1);
        state.notice = player.name + ' 完成 +' + gain + ' 格 · 盟友' + link.name + ' +1 格';
      } else {
        shift(state, linkSeat, -1);
        state.notice = player.name + ' 完成 +' + gain + ' 格 · ' + link.name + ' −1 格';
      }
    } else if (tile === '追击') {
      const gain = chase.self;
      shift(state, seat, gain);
      if (friend) {
        player.score += 2;
        shift(state, linkSeat, 1);
        state.notice = player.name + ' 追击完成 +' + gain + ' 格 · 盟友' + link.name + ' +1 格';
      } else {
        player.score += 2;
        link.score += chase.foeScore;
        if (chase.marks) player.marks += chase.marks;
        shift(state, linkSeat, -chase.foeBack);
        const scoreTail = chase.foeScore ? ' −' + Math.abs(chase.foeScore) + ' 分' : '';
        state.notice = player.name + ' 追上 ' + link.name + ' · 自己 +' + gain + ' 格，对方 −' + chase.foeBack + ' 格' + scoreTail;
      }
    } else {
      settleCompanion(state, companion);
    }
    const helper = player.ally ?? (state.players.length > 2 && player.mate != null && allied(state, seat, player.mate) ? player.mate : null);
    if (helper != null && helper !== linkSeat) {
      shift(state, helper, 1);
      state.notice += ' · ' + (player.ally != null ? '盟友' : '队友') + name(state, helper) + ' +1 格';
    } else if (friend && (CARD_FOR[tile] === '真心')) {
      link.score += 1;
      state.notice += '（同盟 +1 分）';
    }
    if (state.play === 'trio' && M.mode === 'lanes' && player.kind !== 'wife' && CARD_FOR[tile] === '挑战' && player.shards < 3) {
      player.shards += 1;
      state.notice += ' · 王座碎片 +1';
    }
    if (state.gained) {
      state.notice += ' · 获得' + ITEMS[state.gained][0] + '卡';
      state.gained = null;
    }
    endTurn(state);
  }

  function handleVote(move, state, seat) {
    const vote = state.vote;
    if (!vote || move.voteId !== vote.id || vote.ballots[seat] != null) return false;
    if (vote.kind === 'rps') {
      if (!vote.pair.includes(seat) || !Object.prototype.hasOwnProperty.call(HANDS, move.target)) return false;
      vote.ballots[seat] = move.target;
      if (vote.pair.every(i => vote.ballots[i] != null)) settleRps(state);
      return true;
    }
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
    if (choice.kind === 'pick') return handlePick(state, choice, option, random);
    state.choice = null;
    if (option.id === 'solo' || option.id === 'pair') {
      const partner = option.id === 'pair' ? vaultMate(state, seat) : null;
      state.trail.push(M.goal);
      state.notice = partner == null ? player.name + ' 打开宝库' : player.name + ' 与 ' + name(state, partner) + ' 联手打开宝库';
      return finish(state, seat, partner);
    }
    let steps = choice.remaining;
    if (M.homes && option.id === 'inner') {
      steps += Math.min(player.marks, 2);
      player.marks = 0;
    } else if (M.homes && option.id === 'ambush') {
      player.marks = 0;
      const prey = leaderOf(state, seat);
      shift(state, prey, -3);
      state.players[prey].score -= 1;
      state.ambush = prey;
    }
    walk(state, steps, random, option.to);
  }

  function handleMove(move, state, seat, random = n => Math.floor(Math.random() * n), isHost = seat === 0) {
    const invalid = 'g_invalid_action';
    if (!Number.isInteger(seat) || !state.players[seat] || !move || !['setup', 'playing'].includes(state.phase)) return invalid;
    bind(state);
    if (move.revision !== state.revision) return invalid;
    const player = state.players[seat];
    if (state.frozenBy !== null) {
      if (move.action !== 'resume' || state.frozenBy !== seat) return invalid;
      state.frozenBy = null;
    } else if (move.action === 'freeze') {
      state.frozenBy = seat;
    } else if (state.phase === 'setup') {
      if (move.action === 'level' && isHost && state.level === null && [1, 2, 3].includes(move.level)) {
        const map = move.map === undefined ? DEFAULT_MAP : move.map;
        if (!mapLib.get(map)) return invalid;
        state.map = map;
        bind(state);
        placePlayers(state);
        state.level = move.level;
        for (const p of state.players) p.agreed = true;
        state.phase = 'playing';
        state.step = 'roll';
      } else return invalid;
    } else if (move.action === 'vote' && state.step === 'vote') {
      if (!handleVote(move, state, seat)) return invalid;
    } else if (state.step === 'card' && move.action === 'skip' && (state.card.type === '事件' || seat === state.link || state.card.also?.includes(seat))) {
      resolve(state, false, seat);
    } else if (seat !== state.currentPlayer) return invalid;
    else if (state.step === 'roll' && move.action === 'roll') {
      if (move.boost === true && player.score < BOOST_COST) return invalid;
      roll(state, player, { boost: move.boost === true }, random);
    } else if (state.step === 'roll' && move.action === 'item' && player.item) {
      useItem(state, player, random);
    } else if (state.step === 'card' && move.action === 'redrawTask') {
      if (!drawCard(state, state.card.type, random)) return invalid;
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

  function lowerLevel(state, level, random) {
    bind(state);
    state.level = level;
    if (state.card?.level > level) drawCard(state, state.card.type, random);
  }

  function expireVote(state) {
    bind(state);
    settleVote(state);
    state.revision++;
  }

  const doorOpen = (state, seat) => { bind(state); return !!M.coins && vaultWays(state, seat).length > 0; };

  return {
    createState, initGame, handleMove, expireVote, lowerLevel, playerView, cards, BOOST_COST, WHEEL, HANDS, ITEMS,
    seatsFor, maps: mapLib.list, mapOf, DEFAULT_MAP, doorOpen, MODES, modeFor,
    chaseSpec, companionText, clashTeamText,
    rewardOf: state => { bind(state); return rewardOf(state); },
    allied: (state, a, b) => { bind(state); return allied(state, a, b); },
    track: base.cells.map(cell => cell.type), board: base.cells, GOAL: base.goal,
    outer: base.cells.slice(0, base.length).map(cell => cell.type), branches: base.branches, progressOf: base.progressOf,
  };
})();
if (typeof module === 'object') module.exports = Adventure;
