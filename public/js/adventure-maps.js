const AdventureMaps = (() => {
  // Clockwise coordinates around the 8 × 11 outer ring.
  const COLS = 8, ROWS = 11, W = 700 / COLS, H = 900 / ROWS;
  const RING = [];
  for (let c = 1; c <= COLS; c++) RING.push([1, c]);
  for (let r = 2; r < ROWS; r++) RING.push([r, COLS]);
  for (let c = COLS; c >= 1; c--) RING.push([ROWS, c]);
  for (let r = ROWS - 1; r >= 2; r--) RING.push([r, 1]);
  const LOOP = RING.length;
  const CORNERS = [1, COLS, COLS + ROWS, 2 * COLS + ROWS - 1];

  // Inner shortcuts around a 5 × 5 frame beside the stretch of outer ring they bypass.
  const RACE_INNER = [
    [1, 2], [1, 3], [1, 4], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5],
    [5, 4], [5, 3], [5, 2], [5, 1], [4, 1], [3, 1], [2, 1], [1, 1],
  ];

  const SHORT = {
    心: '真心', 挑: '挑战', 事: '事件', 捷: '捷径', 陷: '陷阱', 追: '追击', 盟: '结盟',
    票: '投票', 岔: '岔路', 点: '点名', 门: '传送', 换: '换位', 宝: '宝箱', 斗: '决斗',
    飞: '飞跃', 劫: '渡劫', 缘: '结缘', 魔: '心魔', 转: '转盘', 拳: '猜拳',
    盾: '护符', 停: '定身', 再: '再掷', 梯: '云梯', 印: '秘宝', 盲: '盲盒', 境: '幻境',
    扰: '干扰', 关: '关卡', 会: '相会', 躲: '藏身', 索: '搜捕', 运: '转运', 雷: '雷区',
    均: '均富', 车: '快车', 袭: '突袭',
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

  const gridBox = ([row, col]) => [(col - 1) * W, (row - 1) * H, W, H];
  // A row of n equal cells across [x0, x1].
  const strip = (y, h, dir = 1, n = COLS, x0 = 0, x1 = 700) => {
    const w = (x1 - x0) / n;
    return Array.from({ length: n }, (_, i) => [x0 + (dir > 0 ? i : n - 1 - i) * w, y, w, h]);
  };
  const column = (x, w, y0, y1, n, dir = 1) => {
    const h = (y1 - y0) / n;
    return Array.from({ length: n }, (_, i) => [x, y0 + (dir > 0 ? i : n - 1 - i) * h, w, h]);
  };
  const close = ring => { ring[ring.length - 1].next = ring[0].id; ring[0].prev = ring[ring.length - 1].id; };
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
        if (x < -0.01 || y < -0.01 || x + w > 700.01 || y + h > 900.01) throw new Error(map.id + ' off board ' + a.id);
        for (const c of map.cells.slice(i + 1)) {
          const [X, Y, W, H] = c.box;
          if (x < X + W - 0.01 && X < x + w - 0.01 && y < Y + H - 0.01 && Y < y + h - 0.01) throw new Error(`${map.id} overlap ${a.id} ${c.id}`);
        }
      });
    }
    return map;
  }

  function race() {
    const b = builder('race');
    const ring = b.chain(RING, '捷心岔事挑心追 挑陷盟心事挑票 心挑点 捷心挑追心陷事挑 盟事挑票心追点心挑');
    const specs = [
      [3, 16, '蜜糖快道', '心捷点盟事心挑心', 1],
      [19, 32, '荆棘险道', '挑追陷挑追挑心挑', 2],
    ];
    ring[18].type = '岔路';
    const branches = specs.map(([g, e, name, types, bonus], i) => {
      const br = b.branch(ring[g - 1], ring[e - 1], RACE_INNER.slice(i * 8, i * 8 + 8), types, i + 1, name, '走外圈', bonus, e - g);
      for (let id = br.entry; id <= br.last; id++) b.cells[id - 1].label = id - br.entry + 1;
      return br;
    });
    const goal = b.add('终点', [2, 2], { ring: 'goal', prev: LOOP, progress: LOOP + 1 });
    ring[LOOP - 1].next = goal.id;
    return finish({
      id: 'race', name: '双圈竞速', layout: 'ring', goal: goal.id, length: LOOP, cells: b.cells, branches, exact: true,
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
    const h = 120;
    const realmY = [[780, 660], [500, 380], [220, 100]];
    const boxes = [];
    realmY.forEach(rows => rows.forEach((y, k) => boxes.push(...strip(y, h, k === 0 ? 1 : -1))));
    const types = '捷心挑门事追点心 挑陷盟心挑门票事 ' + '心换追捷挑心门点 事门陷追票心挑心 ' + '门点心换挑陷追事 挑心盟门挑追心挑';
    const all = place(b, boxes, types, {});
    all.forEach((cell, i) => {
      const realm = Math.floor(i / 16);
      cell.lane = realm + 1;
      if (realm > 0) { cell.ring = 'inner'; cell.bonus = 1; }
    });
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [0, 0, 300, 100] });
    last.next = goal.id;
    const entries = all.filter(c => c.type === '传送').map(c => c.id);
    // [entry, exit]: forward gates first, backward gates in the upper realms.
    const exits = [12, 25, 36, 20, 28, 35];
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
        { box: [W, 620, 700 - W, 40], text: '▲ 第二境 · 奖励 +1', zone: 2 },
        { box: [W, 340, 700 - W, 40], text: '▲ 第三境 · 奖励 +1', zone: 3 },
        { box: [0, 620, W, 40], text: '▲', zone: 6 },
        { box: [0, 340, W, 40], text: '▲', zone: 6 },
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
    const ring = b.chain(RING, '追心挑事追捷挑心 追陷心追点追挑心事 票追心事追陷挑心 追点挑心挑追捷追点');
    close(ring);
    const diagonal = [[90, 84], [150, 164], [210, 244], [262, 324]];
    const size = 80;
    const homes = CORNERS.map((gateId, i) => {
      const gate = ring[gateId - 1];
      gate.type = '入口';
      gate.home = i;
      const boxes = diagonal.map(([x, y]) => [i === 1 || i === 2 ? 700 - x - size : x, i >= 2 ? 900 - y - size : y, size, size]);
      const made = place(b, boxes, '挑点心挑', { ring: 'inner', lane: i + 1, home: i, bonus: 0 });
      made[0].prev = gate.id;
      made.forEach((cell, k) => { cell.label = k + 1; cell.depth = k + 1; });
      return { gate: gate.id, entry: made[0].id, last: made[made.length - 1].id };
    });
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: LOOP + 5, box: [200, 406, 300, 88] });
    homes.forEach(h => { b.cells[h.last - 1].next = goal.id; });
    return finish({
      id: 'hunt', name: '追捕围猎', layout: 'free', goal: goal.id, length: LOOP, cells: b.cells, homes, loop: LOOP,
      goalName: '终点', seats: { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] },
      decor: [
        { box: [250, 90, 200, 72], text: '追捕围猎', zone: 3, title: '追捕围猎' },
        { box: [250, 738, 200, 72], text: '顺时针 →', zone: 3 },
        { box: [90, 406, 108, 88], text: '越过\n即抓', zone: 5 },
        { box: [502, 406, 108, 88], text: '猎印\n冲刺', zone: 5 },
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
    const rh = 92;
    const row = (y, dir) => strip(y, rh, dir, 6, W, 700 - W);
    // Clockwise: north fork, north route, corner, east road, south fork, south route, corner, west road.
    const loopBoxes = [
      [0, 0, W, 2 * rh], ...row(0, 1), [700 - W, 0, W, 2 * rh], ...column(700 - W, W, 2 * rh, 900 - 2 * rh, 6),
      [700 - W, 900 - 2 * rh, W, 2 * rh], ...row(900 - rh, -1), [0, 900 - 2 * rh, W, 2 * rh], ...column(0, W, 2 * rh, 900 - 2 * rh, 6, -1),
    ];
    const loop = place(b, loopBoxes, '岔心宝挑盟陷点 事宝点车心票挑 ' + '岔追宝心盟挑事 事陷点均心盟宝', {});
    close(loop);
    const branches = [
      sideRoute(b, loop[0], loop[7], row(rh, 1), '宝斗宝陷宝挑', 1, '险道', '稳道', 7),
      sideRoute(b, loop[14], loop[21], row(900 - 2 * rh, -1), '宝陷宝追宝心', 2, '险道', '稳道', 7),
    ];
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: 0, box: [190, 320, 320, 260] });
    loop[10].vaultDoor = true;
    loop[24].vaultDoor = true;
    return finish({
      id: 'treasure', name: '秘境寻宝', layout: 'free', goal: goal.id, length: loop.length, cells: b.cells, branches, loop: loop.length,
      goalName: '宝库', coins: true, solo: 12, pair: 18, pairMin: 6,
      decor: [{ box: [100, 192, 500, 120], text: '左右库门入库', zone: 4, title: '秘境寻宝' }, { box: [100, 588, 500, 120], text: '外稳内险 · 顺时针', zone: 4, art: 'coins' }],
      tagline: '搜刮金币，单干或结伴开库',
      blurb: '上下两段路都能选稳道或险道。搜金币、抢对手，凑够了就走进中央宝库；和队友或盟友凑在一起也能联手夺冠。',
      rules: [
        ['路线', '顺时针绕圈。每次经过岔口，可以选稳道结伴，或选金币多、陷阱也多的险道。'],
        ['金币', '完成任务得 1 枚金币，每经过一次起点再得 1 枚；宝箱给 2 枚，并分给同伴 1 枚。'],
        ['押注', '开宝箱后可以在这格押 1 枚金币，下一位停在这里的对手要付你 2 枚过路费。'],
        ['均富 / 快车', '均富让你和最富的人平分金币；快车让你下一次掷骰多走 3 步。'],
        ['抢夺', '挑战抢走 1 枚，追击和决斗抢走 2 枚。停在对手所在的格子也会决斗。'],
        ['开库', '攒满 12 枚，经过左右两侧的库门就能独自获胜；和队友或盟友合计 18 枚且各有 6 枚，两人一起获胜。'],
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
    const ring = b.chain(RING, '心飞挑再心追飞点 事飞停挑点飞盾心飞 心飞追转挑飞陷事 票飞心盟飞挑再心飞');
    close(ring);
    // One shared runway climbs the middle of the board.
    const boxes = column(285, 130, 270, 810, 6, -1);
    const runway = place(b, boxes, '挑心追点心挑', { ring: 'inner', lane: 1, bonus: 0 });
    runway.forEach((c, i) => { c.label = i + 1; c.depth = i + 1; c.progress = LOOP + i + 1; });
    runway[0].prev = 0;
    const end = runway[runway.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: end.id, progress: LOOP + 7, box: [260, 90, 180, 172] });
    end.next = goal.id;
    return finish({
      id: 'flight', name: '空港飞航', layout: 'free', goal: goal.id, length: LOOP, cells: b.cells, loop: LOOP, mode: 'flight',
      goalName: '塔台', pads: CORNERS, runway: runway[0].id, bouncy: true,
      seats: { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] },
      decor: [
        { box: [95, 92, 158, 170], text: '3点以上\n起飞', zone: 5 },
        { box: [447, 92, 158, 170], text: '撞机\n回机库', zone: 5 },
        { box: [95, 290, 182, 290], text: '飞跃格\n进跑道', zone: 3, title: '空港飞航' },
        { box: [423, 290, 182, 290], text: '点数刚好\n才进塔台', zone: 3, art: 'plane' },
        { box: [95, 600, 182, 208], text: '组队飞行\n一起抵达', zone: 5 },
        { box: [423, 600, 182, 208], text: '绕满一圈\n也能进', zone: 5 },
      ],
      tagline: '起飞撞机，飞跃进跑道冲线',
      blurb: '掷出 3 点以上起飞，绕场飞行。停在飞跃格完成挑战就冲上跑道，撞上对手可以把对方打回机库。三、四人局组队飞行。',
      rules: [
        ['起飞', '棋子先在机库待命。掷出 3 点以上起飞；没起飞也会给对手添堵，下一次必定起飞。'],
        ['飞跃', '停在飞跃格时可以挑战：完成后冲上跑道，再按点数前进。也可以继续绕场。绕满一圈后会自动进入跑道。'],
        ['撞机', '停在对手身上可以选择把对方打回机库，或者只把他撞退 2 格并拿 2 分。'],
        ['跑道', '跑道里不再被撞。进塔台要点数刚好，超出就往回退；退过两次后直接冲线。'],
        ['组队', '两人局情侣比翼竞速。三人局1 号和3 号一队，2 号独自抵达即胜。四人局每对夫妻是一队。组队时先到的人继续掷骰推队友，两人都到才获胜。聚会玩法各自竞速。'],
      ],
    });
  }

  function realm() {
    const b = builder('realm');
    // Four realms from top to bottom. The first and third fold once; every gate sits above the next realm's start.
    const specs = [
      '心挑缘盾梯心挑再 心点挑盾心追挑劫',
      '缘挑魔再追心点劫',
      '心缘转魔挑停心追 挑心盾点挑心再劫',
      '挑拳追盾魔心挑劫',
    ];
    const all = [], decor = [{ box: [0, 0, 700, 70], text: '四境天梯', zone: 1, title: '仙途渡劫' }];
    const names = ['炼气', '筑基', '金丹', '元婴'];
    const notes = ['炼气 → 掷 3 点以上渡劫', '← 筑基 · 结缘可越境', '金丹 · 奖励 +1，心魔出没'];
    const stages = [];
    let y = 70, d = 1;
    const rh = 96;
    specs.forEach((types, r) => {
      const n = types.replace(/\s/g, '').length / 8;
      const boxes = [];
      for (let k = 0; k < n; k++) { boxes.push(...strip(y, rh, d)); y += rh; d = -d; }
      const row = place(b, boxes, types, { lane: r + 1, stage: r, ring: r >= 2 ? 'inner' : 'outer', bonus: r >= 2 ? 1 : 0 });
      if (all.length) { all[all.length - 1].next = row[0].id; row[0].prev = all[all.length - 1].id; }
      all.push(...row);
      stages.push({ start: row[0].id, gate: row[row.length - 1].id, name: names[r] });
      if (r < 3) {
        const gx = d > 0 ? 0 : 700 - W;
        decor.push({ box: [gx, y, W, 34], text: '▼', zone: 6 });
        decor.push({ box: [d > 0 ? W : 0, y, 700 - W, 34], text: notes[r], zone: r >= 2 ? 3 : 2 });
        y += 34;
      }
    });
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [0, y, 280, 900 - y] });
    last.next = goal.id;
    decor.push({ box: [290, y, 410, 900 - y], text: '渡过最后一劫\n即可飞升', zone: 4, art: 'peak' });
    const links = ladders(b, [[5, 18]]);
    return finish({
      id: 'realm', name: '仙途渡劫', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, links, mode: 'realm', stages,
      goalName: '飞升', decor,
      tagline: '结道侣、抗心魔、掷骰渡劫',
      blurb: '从上往下一境境修行，每境尽头都要掷骰渡劫。找到道侣能双双越境，渡劫失败会走火入魔，去找别人斗法。',
      rules: [
        ['渡劫', '走到每境尽头会停下渡劫。掷出 3 点以上过关；有护符或道侣时更容易。最后一劫渡过即飞升。'],
        ['入魔', '渡劫失败退回本境起点并入魔。入魔时遇到或掷骰经过的人要和你比骰子斗法，赢了就抢走对方步数并恢复清醒。'],
        ['道侣', '停在结缘格或与队友同格，可以结为道侣，两人一起升入下一境。入魔的人能强拆道侣。'],
        ['心魔', '被心魔缠上时，完成真心话可以化解并前进 2 格，或者把心魔转嫁给入魔或领先的人，让对方退 3 格。'],
      ],
    });
  }

  function maze() {
    const b = builder('maze');
    // A lattice of junctions with a corridor cell on the longer stretches.
    const slots = {
      a: [0, 0], b: [1, 0], c: [2, 0], d: [3, 0], e: [4, 0],
      f: [0, 2], g: [2, 2], h: [4, 2],
      i: [0, 4], j: [1, 4], k: [3, 4], l: [4, 4],
      m: [0, 6], n: [2, 6], o: [4, 6],
      p: [0, 8], q: [1, 8], r: [2, 8], s: [3, 8], t: [4, 8],
    };
    const types = tiles('印挑拳心印再转盾心事停追挑再拳心印挑换印');
    const keys = Object.keys(slots);
    if (keys.length !== types.length) throw new Error('maze size ' + keys.length + ' ' + types.length);
    const at = (x, y) => [x * 152, 92 + y * 90.5, 92, 84];
    const N = {};
    keys.forEach((k, n) => {
      N[k] = b.add(types[n], [0, 0], { box: at(...slots[k]), ways: [] });
    });
    const link2 = (u, v) => { u.ways.push(v.id); v.ways.push(u.id); };
    const fill = tiles('心挑点事追心盾挑心点拳挑');
    const mids = {};
    let f = 0;
    const join = (path, split = false) => {
      for (let n = 1; n < path.length; n++) {
        const A = path[n - 1], B = path[n];
        const u = N[A], v = N[B];
        if (!split) { link2(u, v); continue; }
        const mid = b.add(fill[f++ % fill.length], [0, 0], {
          box: at((slots[A][0] + slots[B][0]) / 2, (slots[A][1] + slots[B][1]) / 2), ways: [],
        });
        mids[A + B] = mids[B + A] = mid;
        link2(u, mid); link2(mid, v);
      }
    };
    ['abcde', 'pqrst', 'ij', 'kl', 'gn', 'jg', 'kg', 'jn', 'kn'].forEach(p => join(p));
    ['afimp', 'ehlot', 'cg', 'nr'].forEach(p => join(p, true));
    // Default heading follows a loop so plain shifts still have a direction.
    const lapKeys = 'abcdehlotsrqpmif';
    const lap = [];
    for (let n = 0; n < lapKeys.length; n++) {
      const A = lapKeys[n], B = lapKeys[(n + 1) % lapKeys.length];
      lap.push(N[A]);
      if (mids[A + B]) lap.push(mids[A + B]);
    }
    lap.forEach((u, n) => {
      u.next = lap[(n + 1) % lap.length].id; u.prev = lap[(n + lap.length - 1) % lap.length].id;
      u.progress = n + 1;
    });
    const inner = [mids.cg, N.g, N.k, N.n, mids.nr, N.j];
    inner.forEach((u, n) => {
      u.next = inner[(n + 1) % inner.length].id; u.prev = inner[(n + inner.length - 1) % inner.length].id;
      u.progress = 3 + n * 4 + 0.5;
      u.ring = 'inner'; u.lane = 1;
    });
    const relics = ['a', 'e', 'p', 't'].map(k => N[k].id);
    const goal = b.add('终点', [0, 0], { ring: 'goal', progress: 0, box: [262, 420, 176, 150] });
    return finish({
      id: 'maze', name: '古堡夺宝', layout: 'free', goal: goal.id, length: b.cells.length - 1, cells: b.cells, mode: 'maze', relics, need: 3,
      goalName: '王座', starts: ['c', 'r', 'i', 'l'].map(k => N[k].id), towers: ['g', 'j', 'k', 'n'].map(k => N[k].id),
      decor: [{ box: [0, 0, 700, 88], text: '集齐 3 件秘宝登座', zone: 1, title: '古堡夺宝' }],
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
    const at = (c, r) => [c * W, r * H, W, H];
    const path = [];
    // Clockwise from the bottom-left around the outside, then inward along a second ring.
    for (let r = 10; r >= 0; r--) path.push(at(0, r));
    for (let c = 1; c <= 7; c++) path.push(at(c, 0));
    for (let r = 1; r <= 10; r++) path.push(at(7, r));
    for (let c = 6; c >= 2; c--) path.push(at(c, 10));
    const outer = path.length;
    for (let r = 8; r >= 2; r--) path.push(at(2, r));
    for (let c = 3; c <= 5; c++) path.push(at(c, 2));
    for (let r = 3; r <= 6; r++) path.push(at(5, r));
    const types = '心转挑梯盲追境停点心挑 事心盾挑转再心 拳心换盲盟转挑追心点 心转梯挑事 心盲停转挑心事 心挑盲 追转心挑';
    const all = place(b, path, types, {});
    all.forEach((c, i) => { if (i >= outer) { c.ring = 'inner'; c.lane = 1; c.bonus = 1; } });
    all[outer].milestone = true;
    const gate = all[6];
    const dream = place(b, [3, 4, 5, 6].map(r => [3.5 * W + 4, r * H + 4, W - 8, H - 8]), '盲盾挑心', { ring: 'inner', lane: 2, bonus: 1, dream: true });
    dream.forEach((c, i) => { c.label = '幻' + (i + 1); c.progress = gate.progress + (i + 1) / 5; });
    dream[0].prev = gate.id;
    dream[dream.length - 1].next = all[7].id;
    gate.dreamIn = dream[0].id;
    const last = all[all.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: last.id, progress: all.length + 1, box: [3 * W, 7 * H, 3 * W, 2 * H] });
    last.next = goal.id;
    const links = ladders(b, [[4, 13], [31, 38]]);
    return finish({
      id: 'spiral', name: '幸运转盘', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, links, mode: 'spiral',
      goalName: '终点',
      decor: [
        { box: [W, H, 6 * W, H], text: '幸运转盘', zone: 1, title: '幸运转盘' },
        { box: [W, 2 * H, W, 7 * H], text: '顺\n时\n针', zone: 5 },
        { box: [6 * W, 2 * H, W, 7 * H], text: '内\n圈\n+1', zone: 5 },
        { box: [2 * W, 9 * H, 5 * W, H], text: '▲ 进入内圈 · 幻境在中央', zone: 2 },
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

  function lanes() {
    const b = builder('lanes');
    // Each player climbs a lane of their own, crosses one shared meeting bar and merges onto the finale.
    // Every lane is a two-cell-wide zigzag climbing from the bottom.
    const specs = ['心挑扰点盾追心挑再心挑点追心挑关', '挑心点扰再心追盾挑心挑点盾心挑关', '心追盾挑扰点再心挑心挑点追心挑关', '挑扰心点追再心挑盾心挑点追心挑关'];
    const lh = 78;
    const rowY = i => 900 - (i + 1) * lh;
    const meet = b.add('相会', [0, 0], { ring: 'inner', lane: 1, box: [0, rowY(4), 700, lh], label: '会', progress: 9 });
    const finale = place(b, [...strip(100, 98), ...strip(0, 100, -1, 4, 350, 700)], '挑心转追挑心点盾挑心追挑', { ring: 'inner', lane: 2, bonus: 1 });
    finale.forEach((c, i) => { c.label = i + 1; c.progress = 18 + i; c.depth = i + 1; });
    const end = finale[finale.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: end.id, progress: 30, box: [0, 0, 350, 100] });
    end.next = goal.id;
    const paths = specs.map((types, home) => {
      const slots = [];
      [0, 1, 2, 3, 5, 6, 7, 8].forEach((r, k) => { for (const side of k % 2 ? [1, 0] : [0, 1]) slots.push([r, side]); });
      const made = place(b, slots.map(([r, side]) => [home * 175 + side * 87.5, rowY(r), 87.5, lh]), types, { home, lane: home + 1 });
      made.forEach((c, i) => { c.label = i + 1; c.side = slots[i][1]; c.progress = i < 8 ? i + 1 : i + 2; });
      made[7].next = meet.id;
      made[8].prev = meet.id;
      made[15].next = finale[0].id;
      return [...made.slice(0, 8), meet, ...made.slice(8), ...finale].map(c => c.id);
    });
    meet.next = paths[0][9];
    meet.prev = paths[0][7];
    finale[0].prev = paths[0][16];
    return finish({
      id: 'lanes', name: '并驾齐驱', layout: 'free', goal: goal.id, length: paths[0].length, cells: b.cells, mode: 'lanes', paths,
      goalName: '终点',
      tagline: '各走各的道，半路相会再汇合',
      blurb: '每人从底部沿自己的赛道往上冲，中途在相会格碰头。闯过关卡后汇入共用终点段，先到终点的人获胜。',
      rules: [
        ['赛道', '每人只走自己颜色的赛道，左右折返往上前进。后出手的人开局领先几格。'],
        ['相会', '经过中间的相会格必须停下。和你的任务搭档完成真心话，两人各前进 1 格。'],
        ['干扰', '挑一位对手，让对方在自己的赛道上后退 2 格，你前进 1 格。'],
        ['关卡', '赛道尽头要掷出 3 点以上才能进入终点段。失败就原地等待，下一次必定通过。'],
        ['汇合', '终点段里完成任务多走 1 格，先到终点的人获胜。'],
      ],
    });
  }

  function escape() {
    const b = builder('escape');
    const ring = b.chain(RING, '索心挑躲心事索点 挑点陷心索再挑心索 索心挑追躲事索心 心挑点索心陷挑躲索');
    close(ring);
    const door = ring[1];
    const iw = 105, ih = 100;
    const boxes = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1], [3, 1], [2, 1]].map(([c, r]) => [W + c * iw, H + r * ih, iw, ih]);
    const inner = place(b, boxes, '挑心陷挑点挑心挑', { ring: 'inner', lane: 1, bonus: 1 });
    inner.forEach((c, i) => { c.label = '密' + (i + 1); c.depth = i + 1; c.progress = LOOP + 1 + i; });
    inner[0].prev = door.id;
    const end = inner[inner.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: end.id, progress: LOOP + 9, box: [W, H + ih, 2 * iw, ih] });
    end.next = goal.id;
    return finish({
      id: 'escape', name: '月夜追逃', layout: 'free', goal: goal.id, length: LOOP + inner.length, cells: b.cells, loop: LOOP, mode: 'escape',
      goalName: '出口', door: door.id, hideout: inner[0].id,
      decor: [
        { box: [W + 10, 300, 505, 140], text: '逃者跑进出口，追者夺走红心', zone: 1, title: '月夜追逃' },
        { box: [100, 470, 240, 320], text: '逃者\n绕过一圈\n进密道', zone: 5 },
        { box: [360, 470, 240, 320], text: '追者\n越过逃者\n夺走红心', zone: 5 },
      ],
      tagline: '一方逃，一方追，红心定胜负',
      blurb: '两人局一人逃一人追；三人局2 号追捕1 号和3 号；四人局一对夫妻逃跑、另一对追捕。逃者穿过密道抵达出口就赢，追者夺光红心就赢。',
      rules: [
        ['阵营', '两人局 1 号逃、2 号追。三人局1 号和3 号一起逃，2 号独自追捕且每次多走 1 步。四人局红队夫妻一起逃，蓝队夫妻一起追。聚会玩法单号逃、双号追。逃方共用红心。'],
        ['追捕', '追者掷骰越过或踩中逃者就会发起追捕。完成挑战夺走 1 颗红心。'],
        ['搜捕', '追者停在搜捕格会向前扑 2 格；逃者停在搜捕格则被最近的追者逼近 2 格。'],
        ['藏身', '逃者停在藏身格会得到护符，可以挡下一次追捕；追者停在这里会迷路后退。'],
        ['胜负', '逃者绕过一圈后进入密道，任意一位逃者抵达出口，逃方获胜。红心被夺光时，追者一方获胜。'],
      ],
    });
  }

  function clash() {
    const b = builder('clash');
    const boxes = [];
    for (let r = 0; r < 5; r++) boxes.push(...strip(120 + r * 132, 132, r % 2 ? -1 : 1));
    const road = place(b, boxes, '心挑袭事心盾追点 挑心拳点袭挑再心 心追袭挑盾转点挑 袭挑心再追挑心拳 挑心袭追心盾挑心', {});
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: road[road.length - 1].id, progress: road.length + 1, box: [0, 0, 700, 120] });
    road[road.length - 1].next = goal.id;
    return finish({
      id: 'clash', name: '对阵攻城', layout: 'free', goal: goal.id, length: road.length, cells: b.cells, mode: 'clash',
      goalName: '攻城',
      decor: [{ box: [0, 780, 700, 120], text: 'A队从左上出发 · B队从右下出发', zone: 1, title: '对阵攻城' }],
      tagline: '两军相向而行，狭路相逢勇者胜',
      blurb: '两队从道路两端相向出发。迎面撞上就开战，赢的人继续推进。谁先攻进对方的大本营，谁的队伍获胜。',
      rules: [
        ['分队', '两人局情侣对垒。三人局1 号和3 号是 A 队，2 号是 B 队，2 号每次掷骰多走 2 步。四人局红队和蓝队夫妻各成一队。聚会玩法单号和双号各成一队。A 队从左上出发，B 队从右下出发。'],
        ['交锋', '掷骰时和对手擦肩而过或停在同一格，就会猜拳交锋。赢的人前进 2 格，输的人后退 2 格。'],
        ['突袭', '完成挑战后，把一名对手打退 3 格。'],
        ['攻城', '任何一人走到对方的大本营，整队获胜。'],
      ],
    });
  }

  function swamp() {
    const b = builder('swamp');
    const sh = 110;
    const row = (r, dir) => strip(r * sh, sh, dir);
    // Top rows snake down, split at the fork, rejoin and wade through the swamp.
    const head = place(b, [...row(0, 1), ...row(1, -1), [0, 2 * sh, W, 2 * sh]], '心挑雷事心追点挑 挑心盾雷挑再心点 运', {});
    const fork = head[head.length - 1];
    const main = place(b, strip(2 * sh, sh, 1, 6, W, 700 - W), '心挑雷追盾心', {});
    fork.next = main[0].id;
    main[0].prev = fork.id;
    const tail = place(b, [[700 - W, 2 * sh, W, 2 * sh], ...row(4, -1), ...row(5, 1), ...strip(6 * sh, sh, -1, 5, 3 * W, 700)], '转 心挑再雷心追挑点 挑心点挑雷心盾挑 心挑追心挑', {});
    main[main.length - 1].next = tail[0].id;
    tail[0].prev = main[main.length - 1].id;
    const all = [...head, ...main, ...tail];
    all.forEach((c, i) => { c.label = i + 1; c.progress = i + 1; });
    tail.slice(9).forEach(c => { c.ring = 'inner'; c.lane = 2; c.swamp = true; c.bonus = 1; });
    const br = sideRoute(b, fork, tail[0], strip(3 * sh, sh, 1, 4, W, 700 - W), '捷挑雷心', 1, '近路', '大路', 7);
    for (let id = br.entry; id <= br.last; id++) b.cells[id - 1].label = '近' + (id - br.entry + 1);
    const end = tail[tail.length - 1];
    const goal = b.add('终点', [0, 0], { ring: 'goal', prev: end.id, progress: all.length + 1, box: [0, 6 * sh, 3 * W, sh] });
    end.next = goal.id;
    return finish({
      id: 'swamp', name: '沼泽远征', layout: 'free', goal: goal.id, length: all.length, cells: b.cells, branches: [br], mode: 'swamp',
      goalName: '营地',
      decor: [{ box: [0, 770, 700, 130], text: '沼泽里单数走 2 格，双数走 3 格', zone: 1, title: '沼泽远征' }],
      tagline: '顶人、踩雷、听天由命过沼泽',
      blurb: '一路向下远征。停在对手身上会把对方顶退，转运格由骰子决定走哪条路，最后还要慢慢蹚过沼泽。',
      rules: [
        ['顶人', '停在对手的格子，会把先到的人顶退 1 格；退后的格子还有人就继续往后退。'],
        ['转运', '经过转运格必须停下，再掷一次骰子：4 点以上走近路，3 点以下走大路。'],
        ['雷区', '踩中雷区时，可以自己扛下后退 2 格，或者完成挑战把雷甩给对手。'],
        ['沼泽', '进入沼泽后，单数只走 2 格，双数走 3 格。沼泽里可以同格停留，完成任务多走 1 格。先到营地的人获胜。'],
      ],
    });
  }

  // [stride for 2, 3, 4 players, extra reward steps]
  const PACE = {
    race: [[0, 0, 1], 0], portal: [[1, 1, 2], 0], hunt: [[0, 1, 1], 1], treasure: [[0, 0, 1], 0],
    flight: [[0, 1, 2], 1], realm: [[2, 3, 4], 1], maze: [[0, 0, 0], 0], spiral: [[1, 1, 2], 0],
    lanes: [[0, 0, 1], 0], escape: [[0, 1, 1], 0], clash: [[1, 1, 2], 1], swamp: [[1, 2, 3], 1],
  };
  const list = [race(), portal(), hunt(), treasure(), flight(), realm(), maze(), spiral(), lanes(), escape(), clash(), swamp()];
  for (const map of list) [map.stride, map.reward] = PACE[map.id];
  list.find(m => m.id === 'spiral').single = 2;
  list.find(m => m.id === 'realm').single = 2;
  const byId = Object.fromEntries(list.map(map => [map.id, map]));
  return { list, get: id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null) };
})();
if (typeof module === 'object') module.exports = AdventureMaps;
