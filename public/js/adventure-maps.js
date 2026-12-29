const AdventureMaps = (() => {
  // Clockwise coordinates around the 7 × 9 outer ring.
  const RING = [];
  for (let c = 1; c <= 7; c++) RING.push([1, c]);
  for (let r = 2; r < 9; r++) RING.push([r, 7]);
  for (let c = 7; c >= 1; c--) RING.push([9, c]);
  for (let r = 8; r >= 2; r--) RING.push([r, 1]);

  // Inner shortcuts around a 4 × 4 frame beside the stretch of outer ring they bypass.
  const RACE_INNER = [
    [1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4],
    [4, 3], [4, 2], [4, 1], [3, 1], [2, 1], [1, 1],
  ];

  const SHORT = {
    心: '真心', 挑: '挑战', 事: '事件', 捷: '捷径', 陷: '陷阱', 追: '追击', 盟: '结盟',
    票: '投票', 岔: '岔路', 点: '点名', 门: '传送', 换: '换位', 宝: '宝箱', 斗: '决斗',
    飞: '飞跃', 劫: '渡劫', 缘: '结缘', 魔: '心魔', 转: '转盘', 拳: '猜拳',
    盾: '护符', 停: '定身', 再: '再掷', 梯: '云梯', 印: '秘宝', 盲: '盲盒', 境: '幻境',
  };
  const tiles = text => [...text.replace(/\s/g, '')].map(ch => {
    if (!SHORT[ch]) throw new Error('unknown tile ' + ch);
    return SHORT[ch];
  });

  function builder(id) {
    const cells = [];
    const add = (type, [row, col], extra = {}) => {
      const cellId = cells.length + 1;
      const cell = { id: cellId, type, ring: 'outer', label: cellId, next: cellId, prev: 0, progress: cellId, fork: null, lane: 0, row, col, bonus: 0, ...extra };
      cells.push(cell);
      return cell;
    };
    const link = (a, b) => { a.next = b.id; b.prev = a.id; };
    const chain = (coords, types, extra = {}) => {
      const list = typeof types === 'string' ? tiles(types) : types;
      if (coords.length !== list.length) throw new Error(`${id}: ${coords.length} cells but ${list.length} tiles`);
      const made = coords.map((at, i) => add(list[i], at, extra));
      for (let i = 1; i < made.length; i++) link(made[i - 1], made[i]);
      return made;
    };
    // A side route leaves `gate` and rejoins the main route at `exit`.
    const branch = (gate, exit, coords, types, lane, name, mainName, bonus, span) => {
      const made = chain(coords, types, { ring: 'inner', lane, bonus });
      gate.fork = made[0].id;
      gate.lane = lane;
      gate.forkName = name;
      gate.mainName = mainName;
      made[0].prev = gate.id;
      made[made.length - 1].next = exit.id;
      made.forEach((cell, i) => { cell.progress = gate.progress + ((i + 1) / (made.length + 1)) * span; });
      return { gate: gate.id, exit: exit.id, entry: made[0].id, last: made[made.length - 1].id, name };
    };
    return { cells, add, chain, branch };
  }

  const gridBox = ([row, col]) => [(col - 1) * 100, (row - 1) * 100, 100, 100];
  // Chains cells placed freely in the 700 × 900 board space.
  function place(b, boxes, types, extra) {
    const made = b.chain(boxes.map(() => [0, 0]), types, extra);
    made.forEach((cell, i) => { cell.box = boxes[i]; });
    return made;
  }
  function sideRoute(b, gate, exit, boxes, types, lane, name, mainName, span) {
    const br = b.branch(gate, exit, boxes.map(() => [0, 0]), types, lane, name, mainName, 0, span);
    boxes.forEach((box, i) => { b.cells[br.entry - 1 + i].box = box; });
    return br;
  }

  function finish(map) {
    map.cellAt = id => map.cells[id - 1] || null;
    map.progressOf = id => (id ? map.cells[id - 1].progress : 0);
    map.links = map.links || [];
    map.decor = map.decor || [];
    map.branches = map.branches || [];
    if (map.layout === 'free') {
      for (const cell of map.cells) if (!cell.box) cell.box = gridBox([cell.row, cell.col]);
      map.cells.forEach((a, i) => {
        const [x, y, w, h] = a.box;
        if (x < 0 || y < 0 || x + w > 700 || y + h > 900) throw new Error(map.id + ' off board ' + a.id);
        for (const c of map.cells.slice(i + 1)) {
          const [X, Y, W, H] = c.box;
          if (x < X + W && X < x + w && y < Y + H && Y < y + h) throw new Error(`${map.id} overlap ${a.id} ${c.id}`);
        }
      });
    }
    return map;
  }

  function race() {
    const b = builder('race');
    const ring = b.chain(RING, '捷心岔事挑心追 挑陷盟心事挑票 心岔捷挑追心陷 盟事挑票心追挑');
    const specs = [
      [3, 13, '蜜糖快道', '心捷点盟事心', 1],
      [16, 26, '荆棘险道', '挑追陷挑追挑', 2],
    ];
    const branches = specs.map(([g, e, name, types, bonus], i) => {
      const br = b.branch(ring[g - 1], ring[e - 1], RACE_INNER.slice(i * 6, i * 6 + 6), types, i + 1, name, '走外圈', bonus, e - g);
      for (let id = br.entry; id <= br.last; id++) b.cells[id - 1].label = id - br.entry + 1;
      return br;
    });
    const goal = b.add('终点', [2, 2], { ring: 'goal', prev: 28, progress: 29 });
    ring[27].next = goal.id;
    return finish({
      id: 'race', name: '双圈竞速', layout: 'ring', goal: goal.id, length: 28, cells: b.cells, branches, exact: true,
      goalName: '终点',
      tagline: '换轨抄近道，刚好踩中终点',
      blurb: '蜜糖快道结伴同行，荆棘险道奖励翻倍。终点要刚好踩中，超出的步数往回退。',
      rules: [
        ['路线', '顺时针绕外圈，经过岔路可拐进同色内圈。'],
        ['蜜糖快道', '橙色内圈，多是结伴格，完成任务多走 1 格。'],
        ['荆棘险道', '青色内圈，完成任务多走 2 格，陷阱退 3 格。'],
        ['终点', '第一次冲线要点数刚好，超出就弹回；弹回过一次后直接冲线。任务奖励不能直接冲线。'],
      ],
    });
  }

  function portal() {
    const b = builder('portal');
    // Three realms stacked from the bottom, each folded once and climbing to the next.
    const realmY = [[780, 660], [500, 380], [220, 100]];
    const boxes = [];
    realmY.forEach(rows => rows.forEach((y, k) => {
      for (let i = 0; i < 7; i++) boxes.push([(k === 0 ? i : 6 - i) * 100, y, 100, 120]);
    }));
    const types = '捷心挑门事追点 挑陷盟心挑门票 ' + '心换追捷挑心门 事门陷追票心挑 ' + '门点心换挑陷追 挑心盟门挑追挑';
    const all = place(b, boxes, types, {});
    all.forEach((cell, i) => {
      const realm = Math.floor(i / 14);
      cell.lane = realm + 1;
      if (realm > 0) { cell.ring = 'inner'; cell.bonus = 1; }
    });
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [0, 0, 300, 100] });
    last.next = goal.id;
    const entries = all.filter(c => c.type === '传送').map(c => c.id);
    // [entry, exit]: forward gates first, backward gates in the upper realms.
    const exits = [12, 22, 31, 17, 24, 30];
    if (entries.length !== exits.length) throw new Error('portal count ' + entries.length);
    const links = entries.map((from, i) => {
      const key = 'ABCDEF'[i];
      const entry = b.cells[from - 1];
      const exit = b.cells[exits[i] - 1];
      if (exit.type === '传送' || exit.exitKey) throw new Error('portal exit ' + exit.id);
      entry.portal = exit.id;
      entry.portalKey = key;
      exit.exitKey = key;
      return { from, to: exit.id, key };
    });
    return finish({
      id: 'portal', name: '时空穿越', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, links,
      goalName: '终点',
      decor: [
        { box: [300, 0, 400, 100], text: '同字母出入', zone: 1, title: '时空穿越' },
        { box: [100, 620, 600, 40], text: '▲ 第二境 · 奖励 +1', zone: 2 },
        { box: [100, 340, 600, 40], text: '▲ 第三境 · 奖励 +1', zone: 3 },
        { box: [0, 620, 100, 40], text: '▲', zone: 6 },
        { box: [0, 340, 100, 40], text: '▲', zone: 6 },
      ],
      tagline: '穿门跳境，顺手换位和带人',
      blurb: '从底部一层层爬上三境。往前的门可以带人同行，往后的门会把你挑的人一起拽回去。',
      rules: [
        ['路线', '从左下角出发，蛇形穿过三境，先到顶部王冠的人获胜。'],
        ['传送门', '停在带字母的入口就穿到同字母的出口，再挑一个人跟你同向移动 2 格。'],
        ['换位', '挑一个人互换位置，你 +1 分、对方 −1 分；也可以不换，拿 2 分。'],
        ['上境', '进入第二境以后，完成任务多走 1 格，陷阱退 3 格。'],
      ],
    });
  }

  function hunt() {
    const b = builder('hunt');
    const ring = b.chain(RING, '追心挑事追捷挑 追陷心追点追挑 票追心事追陷挑 追点挑心挑追捷');
    ring[27].next = 1;
    ring[0].prev = 28;
    const diagonal = [[100, 100], [160, 196], [220, 292]];
    const size = 96;
    const gates = [1, 7, 15, 21];
    const homes = gates.map((gateId, i) => {
      const gate = ring[gateId - 1];
      gate.type = '入口';
      gate.home = i;
      const boxes = diagonal.map(([x, y]) => [i === 1 || i === 2 ? 700 - x - size : x, i >= 2 ? 900 - y - size : y, size, size]);
      const made = place(b, boxes, '挑点挑', { ring: 'inner', lane: i + 1, home: i, bonus: 0 });
      made[0].prev = gate.id;
      made.forEach((cell, k) => { cell.label = k + 1; cell.depth = k + 1; });
      return { gate: gate.id, entry: made[0].id, last: made[made.length - 1].id };
    });
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: 32, box: [200, 390, 300, 120] });
    homes.forEach(h => { b.cells[h.last - 1].next = goal.id; });
    return finish({
      id: 'hunt', name: '追捕围猎', layout: 'free', goal: goal.id, length: 28, cells: b.cells, homes, loop: 28,
      goalName: '终点', seats: { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] },
      decor: [
        { box: [260, 105, 180, 85], text: '追捕围猎', zone: 3, title: '追捕围猎' },
        { box: [260, 710, 180, 85], text: '顺时针 →', zone: 3 },
        { box: [100, 390, 100, 120], text: '越过\n即抓', zone: 5 },
        { box: [500, 390, 100, 120], text: '猎印\n冲刺', zone: 5 },
      ],
      tagline: '绕圈抓人，猎印换冲刺',
      blurb: '每人从自己的角落出发，沿同一圈追击。越过对手就能抓捕攒猎印，绕满一圈后冲进自家通道。',
      rules: [
        ['出发', '每人从自己颜色的角落出发，顺时针绕外圈。'],
        ['抓捕', '掷骰时越过或踩中对手会发起抓捕挑战，完成得 1 枚猎印，对方退 2 格。追击格也能拿猎印。'],
        ['回家', '绕满一圈回到自家入口就拐进自家通道。有猎印时可以多冲几步，或者伏击领跑的对手。'],
        ['通道', '自家通道里不会被抓捕。先冲到中央王冠的人获胜。'],
      ],
    });
  }

  function treasure() {
    const b = builder('treasure');
    const row = (y, dir) => [0, 1, 2, 3, 4].map(i => [(dir > 0 ? i + 1 : 5 - i) * 100, y, 100, 100]);
    const col = (x, dir) => [0, 1, 2, 3].map(i => [x, 200 + (dir > 0 ? i : 3 - i) * 125, 100, 125]);
    // Clockwise: north fork, north route, corner, east road, south fork, south route, corner, west road.
    const loopBoxes = [
      [0, 0, 100, 200], ...row(0, 1), [600, 0, 100, 200], ...col(600, 1),
      [600, 700, 100, 200], ...row(800, -1), [0, 700, 100, 200], ...col(0, -1),
    ];
    const loop = place(b, loopBoxes, '岔心宝挑盟陷 事宝点心票 ' + '岔追宝心盟挑 事陷点心盟', {});
    loop[loop.length - 1].next = 1;
    loop[0].prev = loop.length;
    const branches = [
      sideRoute(b, loop[0], loop[6], row(100, 1), '宝斗宝陷宝', 1, '险道', '稳道', 6),
      sideRoute(b, loop[11], loop[17], row(700, -1), '宝陷宝追宝', 2, '险道', '稳道', 6),
    ];
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: 0, box: [190, 330, 320, 240] });
    loop[8].vaultDoor = true;
    loop[19].vaultDoor = true;
    return finish({
      id: 'treasure', name: '秘境寻宝', layout: 'free', goal: goal.id, length: loop.length, cells: b.cells, branches, loop: loop.length,
      goalName: '宝库', coins: true, solo: 12, pair: 18, pairMin: 6,
      decor: [{ box: [110, 205, 480, 120], text: '左右库门入库', zone: 4, title: '秘境寻宝' }, { box: [110, 575, 480, 120], text: '外稳内险 · 顺时针', zone: 4, art: 'coins' }],
      tagline: '搜刮金币，单干或结伴开库',
      blurb: '上下两段路都能选稳道或险道。搜金币、抢对手，凑够了就走进中央宝库；和盟友凑在一起也能联手夺冠。',
      rules: [
        ['路线', '顺时针绕圈。每次经过岔口，可以选稳道结伴，或选金币多、陷阱也多的险道。'],
        ['金币', '完成任务得 1 枚金币，每经过一次起点再得 1 枚；宝箱给 2 枚，并分给同伴 1 枚。'],
        ['押注', '开宝箱后可以在这格押 1 枚金币，下一位停在这里的对手要付你 2 枚过路费。'],
        ['抢夺', '挑战抢走 1 枚，追击和决斗抢走 2 枚。停在对手所在的格子也会决斗。'],
        ['开库', '攒满 12 枚，经过左右两侧的库门就能独自获胜；和盟友合计 18 枚且各有 6 枚，两人一起获胜。'],
      ],
    });
  }

  // Links each ladder to a cell further along and marks both ends.
  function ladders(b, spans) {
    return spans.map(([from, to], i) => {
      const key = 'ABCDEF'[i];
      const a = b.cells[from - 1], c = b.cells[to - 1];
      if (a.type !== '云梯' || c.type === '云梯' || c.exitKey) throw new Error('ladder ' + from + '>' + to);
      a.ladder = to;
      a.portalKey = key;
      c.exitKey = key;
      return { from, to, key };
    });
  }

  function flight() {
    const b = builder('flight');
    const ring = b.chain(RING, '心飞挑再心追飞 事飞停挑点飞盾 心飞追转挑飞陷 票飞心盟飞挑再');
    ring[27].next = 1;
    ring[0].prev = 28;
    // One shared runway climbs the middle of the board.
    const boxes = [3, 2, 1, 0].map(i => [280, 300 + i * 120, 140, 120]);
    const runway = place(b, boxes, '挑心追点', { ring: 'inner', lane: 1, bonus: 0 });
    runway.forEach((c, i) => { c.label = i + 1; c.depth = i + 1; c.progress = 28 + i + 1; });
    runway[0].prev = 0;
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: runway[3].id, progress: 33, box: [260, 110, 180, 180] });
    runway[3].next = goal.id;
    const pads = [1, 7, 15, 21];
    return finish({
      id: 'flight', name: '空港飞航', layout: 'free', goal: goal.id, length: 28, cells: b.cells, loop: 28, mode: 'flight',
      goalName: '塔台', pads, runway: runway[0].id, bouncy: true,
      seats: { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] },
      decor: [
        { box: [105, 110, 150, 180], text: '3点以上\n起飞', zone: 5 },
        { box: [445, 110, 150, 180], text: '撞机\n回机库', zone: 5 },
        { box: [105, 320, 170, 260], text: '飞跃格\n进跑道', zone: 3, title: '空港飞航' },
        { box: [425, 320, 170, 260], text: '点数刚好\n才进塔台', zone: 3, art: 'plane' },
        { box: [105, 610, 170, 180], text: '4人两两\n组队', zone: 5 },
        { box: [425, 610, 170, 180], text: '绕满一圈\n也能进', zone: 5 },
      ],
      tagline: '起飞撞机，飞跃进跑道冲线',
      blurb: '掷出 3 点以上起飞，绕场飞行。停在飞跃格完成挑战就冲上跑道，撞上对手可以把对方打回机库。四人局两两组队。',
      rules: [
        ['起飞', '棋子先在机库待命。掷出 3 点以上起飞；没起飞也会给对手添堵，下一次必定起飞。'],
        ['飞跃', '停在飞跃格时可以挑战：完成后冲上跑道，再按点数前进。也可以继续绕场。绕满一圈后会自动进入跑道。'],
        ['撞机', '停在对手身上可以选择把对方打回机库，或者只把他撞退 2 格并拿 2 分。'],
        ['跑道', '跑道里不再被撞。进塔台要点数刚好，超出就往回退；退过两次后直接冲线。'],
        ['组队', '四人局 1、3 号一队，2、4 号一队。先到的人会继续掷骰推队友，两人都到才获胜。'],
      ],
    });
  }

  function realm() {
    const b = builder('realm');
    // Four realms from top to bottom, one row each, joined at alternating ends.
    const ys = [90, 260, 430, 600];
    const specs = [
      '心缘挑盾梯心劫',
      '缘挑魔再追心劫',
      '心缘转魔挑停劫',
      '挑拳追盾魔挑劫',
    ];
    const all = [];
    specs.forEach((types, r) => {
      const boxes = [0, 1, 2, 3, 4, 5, 6].map(i => [(r % 2 ? 6 - i : i) * 100, ys[r], 100, 110]);
      const row = place(b, boxes, types, { lane: r + 1, stage: r, ring: r >= 2 ? 'inner' : 'outer', bonus: r >= 2 ? 1 : 0 });
      if (all.length) { all[all.length - 1].next = row[0].id; row[0].prev = all[all.length - 1].id; }
      all.push(...row);
    });
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [0, 720, 260, 180] });
    last.next = goal.id;
    const stages = ys.map((_, r) => ({ start: r * 7 + 1, gate: r * 7 + 7, name: ['炼气', '筑基', '金丹', '元婴'][r] }));
    const links = ladders(b, [[5, 9]]);
    return finish({
      id: 'realm', name: '仙途渡劫', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, links, mode: 'realm', stages,
      goalName: '飞升',
      decor: [
        { box: [0, 0, 700, 90], text: '四境天梯', zone: 1, title: '仙途渡劫' },
        { box: [0, 200, 600, 60], text: stages[0].name + ' → 掷 3 点以上渡劫', zone: 2 },
        { box: [600, 200, 100, 60], text: '▼', zone: 6 },
        { box: [100, 370, 600, 60], text: '← ' + stages[1].name + ' · 结缘可越境', zone: 2 },
        { box: [0, 370, 100, 60], text: '▼', zone: 6 },
        { box: [0, 540, 600, 60], text: stages[2].name + ' · 奖励 +1，心魔出没', zone: 3 },
        { box: [600, 540, 100, 60], text: '▼', zone: 6 },
        { box: [270, 720, 430, 180], text: '渡过最后一劫\n即可飞升', zone: 4, art: 'peak' },
      ],
      tagline: '结道侣、抗心魔、掷骰渡劫',
      blurb: '从上往下一境境修行，每境尽头都要掷骰渡劫。找到道侣能双双越境，渡劫失败会走火入魔，去找别人斗法。',
      rules: [
        ['渡劫', '走到每境尽头会停下渡劫。掷出 3 点以上过关；有护符或道侣时更容易。最后一劫渡过即飞升。'],
        ['入魔', '渡劫失败退回本境起点并入魔。入魔时遇到或掷骰经过的人要和你比骰子斗法，赢了就抢走对方步数并恢复清醒。'],
        ['道侣', '停在结缘格或与别人同格，可以结为道侣，两人一起升入下一境。入魔的人能强拆道侣。'],
        ['心魔', '被心魔缠上时，完成真心话可以化解并前进 2 格，或者把心魔转嫁给入魔或领先的人，让对方退 3 格。'],
      ],
    });
  }

  function maze() {
    const b = builder('maze');
    // A lattice of junctions. Index nodes by [x, y] slot.
    const X = [0, 150, 300, 450, 600];
    const Y = [100, 270, 440, 610, 780];
    const slots = {
      a: [0, 0], b: [1, 0], c: [2, 0], d: [3, 0], e: [4, 0],
      f: [0, 1], g: [2, 1], h: [4, 1],
      i: [0, 2], j: [1, 2], k: [3, 2], l: [4, 2],
      m: [0, 3], n: [2, 3], o: [4, 3],
      p: [0, 4], q: [1, 4], r: [2, 4], s: [3, 4], t: [4, 4],
    };
    const types = tiles('印挑拳心印再转盾心事停追挑再拳心印挑换印');
    const keys = Object.keys(slots);
    if (keys.length !== types.length) throw new Error('maze size ' + keys.length + ' ' + types.length);
    const N = {};
    keys.forEach((k, n) => {
      const [x, y] = slots[k];
      N[k] = b.add(types[n], [0, 0], { box: [X[x], Y[y], 100, 110], ways: [] });
    });
    const join = path => {
      for (let n = 1; n < path.length; n++) {
        const u = N[path[n - 1]], v = N[path[n]];
        u.ways.push(v.id);
        v.ways.push(u.id);
      }
    };
    ['abcde', 'afi', 'imp', 'cgn', 'nr', 'ehl', 'lot', 'pqrst', 'ij', 'kl', 'jg', 'kg', 'jn', 'kn'].forEach(join);
    // Default heading follows a loop so plain shifts still have a direction.
    const lap = 'abcdehlotsrqpmif';
    for (let n = 0; n < lap.length; n++) {
      const u = N[lap[n]], v = N[lap[(n + 1) % lap.length]], w = N[lap[(n + lap.length - 1) % lap.length]];
      u.next = v.id; u.prev = w.id;
      u.progress = n + 1;
    }
    [['g', 'k', 'c', 3], ['k', 'n', 'g', 7], ['n', 'j', 'k', 11], ['j', 'g', 'n', 15]].forEach(([k, to, from, pr]) => {
      N[k].next = N[to].id; N[k].prev = N[from].id; N[k].progress = pr + 0.5;
      N[k].ring = 'inner'; N[k].lane = 1;
    });
    const relics = ['a', 'e', 'p', 't'].map(k => N[k].id);
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: 0, box: [270, 420, 160, 150] });
    return finish({
      id: 'maze', name: '古堡夺宝', layout: 'free', goal: goal.id, length: keys.length, cells: b.cells, mode: 'maze', relics, need: 3,
      goalName: '王座', starts: ['c', 'r', 'i', 'l'].map(k => N[k].id), towers: ['g', 'j', 'k', 'n'].map(k => N[k].id),
      decor: [{ box: [0, 0, 700, 95], text: '集齐 3 件秘宝登座', zone: 1, title: '古堡夺宝' }],
      tagline: '自由择路，抢秘宝登王座',
      blurb: '在古堡的回廊里自由选路。经过四角的秘宝就能收进背包，和对手撞上就猜拳夺宝，先集齐 3 件的人登上王座。',
      rules: [
        ['选路', '掷骰后沿回廊前进，到路口可以自己选方向，但不能原路折返。'],
        ['秘宝', '经过或停在四角的秘宝格就能收下，每件只能捡一次。被抢走后可以靠猜拳夺回，或用宝印换取。'],
        ['猜拳', '停在对手身上或猜拳格，两人暗中出拳。赢的人抢走 1 件秘宝，对方没有秘宝就罚对方停一轮。'],
        ['护符', '拿到护符后，下次被抢宝或被罚时自动抵消。'],
        ['登座', '集齐 3 件秘宝后，走到王座旁的任意一格就获胜。'],
      ],
    });
  }

  function spiral() {
    const b = builder('spiral');
    const at = (c, r) => [c * 100, r * 100, 100, 100];
    const path = [];
    // Clockwise from the bottom-left around the outside, then inward along a second ring.
    for (let r = 8; r >= 0; r--) path.push(at(0, r));
    for (let c = 1; c <= 6; c++) path.push(at(c, 0));
    for (let r = 1; r <= 8; r++) path.push(at(6, r));
    for (let c = 5; c >= 2; c--) path.push(at(c, 8));
    const outer = path.length;
    const inner = (c, r) => [c * 100, r * 100, 100, 100];
    for (let r = 6; r >= 2; r--) path.push(inner(2, r));
    for (let c = 3; c <= 4; c++) path.push(inner(c, 2));
    for (let r = 3; r <= 5; r++) path.push(inner(4, r));
    const types = '心转挑梯盲追境停点 事心盾挑转再 拳心换盲盟转挑追 心转梯挑 事心盲停转 心挑 追转心';
    const all = place(b, path, types, {});
    all.forEach((c, i) => { if (i >= outer) { c.ring = 'inner'; c.lane = 1; c.bonus = 1; } });
    all[outer].milestone = true;
    const gate = all[6];
    const dream = place(b, [3, 4, 5].map(r => [308, r * 100 + 6, 84, 88]), '盲盾挑', { ring: 'inner', lane: 2, bonus: 1, dream: true });
    dream.forEach((c, i) => { c.label = '幻' + (i + 1); c.progress = gate.progress + (i + 1) / 4; });
    dream[0].prev = gate.id;
    dream[2].next = all[7].id;
    gate.dreamIn = dream[0].id;
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [300, 600, 200, 100] });
    last.next = goal.id;
    const links = ladders(b, [[4, 11], [26, 31]]);
    return finish({
      id: 'spiral', name: '幸运转盘', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, links, mode: 'spiral',
      goalName: '终点',
      decor: [
        { box: [100, 100, 500, 100], text: '幸运转盘', zone: 1, title: '幸运转盘' },
        { box: [100, 200, 100, 500], text: '顺\n时\n针', zone: 5 },
        { box: [500, 200, 100, 500], text: '内\n圈\n+1', zone: 5 },
        { box: [200, 700, 400, 100], text: '▲ 进入内圈 · 幻境在中央', zone: 2 },
      ],
      tagline: '转转盘、开盲盒，绕进终点',
      blurb: '从左下角顺时针一路绕进内圈。转盘格决定下一阵风往哪吹，盲盒里藏着惊喜或麻烦，幻境会把你卷进一段短途再送回来。',
      rules: [
        ['转盘', '停在转盘格就转一次轮盘：顺风、同乐、逆转、掠夺、护盾或再来一次。'],
        ['盲盒', '三个盲盒凭运气挑一个，奖品和麻烦都会牵连身边的人。'],
        ['幻境', '停在幻境格会被送进中央幻境，并马上再掷一次；走完幻境后回到原处继续前进。'],
        ['云梯', '完成云梯上的挑战，直接跳到同字母的出口。'],
        ['技能卡', '完成任务会得到一张技能卡，最多持有一张。掷骰前可以使用：疾风多走 3 步、定骰自选点数、冰封定住领跑者、翻倍让下次任务多走 2 格。'],
        ['抢先', '第一个进入内圈的人得到护符和 2 分。内圈完成任务多走 1 格，先到终点的人获胜。'],
      ],
    });
  }

  const list = [race(), portal(), hunt(), treasure(), flight(), realm(), maze(), spiral()];
  const byId = Object.fromEntries(list.map(map => [map.id, map]));
  return { list, get: id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null) };
})();
if (typeof module === 'object') module.exports = AdventureMaps;
