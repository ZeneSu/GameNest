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
        ['金币', '完成任务得 1 枚金币；宝箱给 2 枚，并分给同伴 1 枚。'],
        ['抢夺', '挑战抢走 1 枚，追击和决斗抢走 2 枚。停在对手所在的格子也会决斗。'],
        ['开库', '攒满 12 枚，经过左右两侧的库门就能独自获胜；和盟友合计 18 枚且各有 6 枚，两人一起获胜。'],
      ],
    });
  }

  const list = [race(), portal(), hunt(), treasure()];
  const byId = Object.fromEntries(list.map(map => [map.id, map]));
  return { list, get: id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null) };
})();
if (typeof module === 'object') module.exports = AdventureMaps;
