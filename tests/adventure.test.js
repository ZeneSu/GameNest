const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/adventure');
const rules = require('../public/js/adventure');

function act(state, seat, action, data = {}, die = 1) {
  const move = { revision: state.revision, action, ...data };
  return rules.handleMove(move, state, seat, n => n === 6 ? die - 1 : 0);
}

function start(count = 2, map, play) {
  const state = game.createState();
  game.initGame(state, count, 'swap', play);
  assert.equal(act(state, 0, 'level', map ? { level: 1, map } : { level: 1 }), null);
  assert.equal(state.phase, 'playing');
  return state;
}

test('各人数按座位分配身份，选定等级后直接开局', () => {
  for (const roles of [['星辰', '月亮'], ['娇妻', '绿帽夫', '单男'], ['红夫', '蓝夫', '红妻', '蓝妻']]) {
    const state = game.createState();
    game.initGame(state, roles.length);
    assert.deepEqual(state.players.map(p => p.role), roles);
    assert.ok(act(state, 1, 'level', { level: 1 }));
    assert.ok(act(state, 0, 'level', { level: 4 }));
    assert.ok(act(state, 0, 'roll'));
    assert.equal(state.phase, 'setup');
    assert.equal(act(state, 0, 'level', { level: 2 }), null);
    assert.equal(state.phase, 'playing');
    assert.equal(state.step, 'roll');
  }
});

test('双圈棋盘连通，拒绝越权、旧版本与指定点数', () => {
  const state = start();
  assert.equal(rules.outer.length, 34);
  assert.equal(rules.board.filter(c => c.ring === 'inner').length, 16);
  for (const br of rules.branches) {
    const gate = rules.board[br.gate - 1];
    assert.equal(gate.type, '岔路');
    assert.equal(gate.fork, br.entry);
    assert.equal(rules.board[br.last - 1].next, br.exit);
    assert.equal(rules.board[br.entry - 1].prev, br.gate);
    assert.ok(br.last - br.entry + 2 < br.exit - br.gate, 'inner branch is a shortcut');
  }
  assert.equal(rules.board[33].next, rules.GOAL);
  assert.ok(act(state, 1, 'roll'));
  assert.ok(act(state, 0, 'skip'));
  assert.ok(act(state, 0, 'roll', { revision: 0 }));
  act(state, 0, 'roll', { die: 6, position: 28 });
  assert.equal(state.die, null);
  assert.equal(state.lastDie, 1);
  // Cell 1 is a shortcut that also carries the linked player.
  assert.deepEqual(state.players.map(p => p.position), [3, 1]);
  assert.equal(state.currentPlayer, 1);
});

test('分级卡池和私密投影，每张卡牵连另一位玩家', () => {
  assert.equal(new Set(rules.cards.map(c => c.id)).size, rules.cards.length);
  assert.equal(new Set(rules.cards.map(c => c.text)).size, rules.cards.length);
  for (const level of [1, 2, 3]) {
    for (const bond of ['couple', 'affair', 'tease', 'rivalry', 'watch', 'yield', 'swap', 'home', 'same', 'party']) for (const type of ['真心', '挑战']) {
      assert.ok(rules.cards.filter(c => c.bond === bond && c.type === type && c.level === level).length >= 3, bond + type + level);
    }
    for (const bond of ['duo', 'trio', 'quad', 'crowd', 'pairup', 'show']) assert.ok(rules.cards.some(c => c.bond === bond && c.level === level), bond + level);
  }
  for (const c of rules.cards) assert.doesNotMatch(c.text, /未成年|学生|少女|萝莉|强迫|强奸|窒息|勒/, c.text);
  for (const action of ['complete', 'skip']) {
    const state = start();
    act(state, 0, 'roll', {}, 2);
    const card = game.playerView(state, 0).card;
    assert.equal(card.type, '真心');
    assert.equal(card.level, 1);
    assert.match(card.text, /月亮/);
    assert.equal(card.relation, 'couple');
    for (const seat of [1, -1]) {
      const view = game.playerView(state, seat);
      assert.equal(view.card, null);
      assert.ok(!JSON.stringify(view).includes(card.text));
      assert.ok(!JSON.stringify(view).includes(card.id));
    }
    assert.ok(act(state, 1, 'complete'));
    assert.ok(act(state, 0, 'roll'));
    act(state, 0, action);
    assert.equal(state.players[0].score, action === 'complete' ? 2 : -1);
    assert.equal(state.players[1].score, 1);
    assert.equal(state.players[0].position, action === 'complete' ? 3 : 2);
    assert.equal(state.players[1].position, action === 'complete' ? 1 : 0);
    assert.equal(state.currentPlayer, 1);
    assert.equal(state.step, 'roll');
    assert.equal(state.card, null);
  }
});

test('岔路口可选内外圈，内圈完成后汇回外圈', () => {
  const br = rules.branches[0];
  const state = start();
  act(state, 0, 'roll', {}, 5);
  assert.equal(state.step, 'choice');
  assert.equal(state.choice.kind, 'route');
  assert.equal(state.players[0].position, br.gate);
  assert.deepEqual(state.choice.options.map(o => o.landing), [5, br.entry + 1]);
  assert.ok(act(state, 0, 'choose', { option: 'up' }));
  assert.ok(act(state, 1, 'choose', { option: 'inner' }));
  act(state, 0, 'choose', { option: 'inner' });
  // The second cell of the sweet road is a shortcut that carries the actor two more cells.
  assert.equal(state.players[0].position, br.entry + 3);

  const exit = start();
  exit.players[0].position = br.last;
  act(exit, 0, 'roll', {}, 1);
  assert.equal(exit.players[0].position, br.exit);
});

test('追击与挑战会让对手后退', () => {
  const state = start();
  state.players[0].position = 6;
  state.players[1].position = 10;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.tile, '追击');
  assert.equal(state.card.type, '挑战');
  assert.equal(state.link, 1);
  act(state, 0, 'complete');
  assert.deepEqual(state.players.map(p => p.position), [9, 8]);
  assert.deepEqual(state.players.map(p => p.score), [2, -1]);
});

test('结盟可选人，同盟互相带动并会到期', () => {
  const state = start(3, undefined, 'party');
  state.players.forEach(p => { p.position = 0; });
  state.players[0].position = 8;
  act(state, 0, 'roll', {}, 2);
  assert.equal(state.choice.kind, 'ally');
  assert.ok(act(state, 0, 'choose', { option: 0 }));
  act(state, 0, 'choose', { option: 2 });
  assert.equal(state.players[0].ally, 2);
  assert.equal(state.players[2].ally, 0);
  assert.equal(state.players[0].position, 11);
  assert.equal(state.players[2].position, 1);

  state.currentPlayer = 2;
  act(state, 2, 'roll', {}, 1);
  assert.equal(state.link, 0);
  act(state, 2, 'complete');
  assert.equal(state.players[0].position, 12);
  state.currentPlayer = 2;
  act(state, 2, 'roll', {}, 2);
  assert.equal(state.choice.kind, 'route');
});

test('联机由实际房主选图，牵连对象可跳过，重复跳过不推进', () => {
  const state = game.createState();
  game.initGame(state, 2);
  const setup = { action: 'level', level: 1, revision: state.revision, clientActionId: 'level' };
  assert.ok(game.handleMove(setup, state, 0, false));
  assert.equal(game.handleMove(setup, state, 1, true), null);
  act(state, 0, 'roll', {}, 2);
  const skip = { action: 'skipTask', revision: state.revision, clientActionId: 'skip' };
  assert.equal(game.handleMove(skip, state, 1), null);
  assert.equal(state.currentPlayer, 1);
  assert.deepEqual(game.handleMove(skip, state, 1), { replay: skip.revision + 1 });
  assert.equal(state.revision, skip.revision + 1);
});

test('联机托管选择首项、结算未投完的票，暂停时不推进', () => {
  const state = game.createState();
  game.initGame(state, 3);
  const send = (seat, action, extra = {}) => game.handleMove({
    action, clientActionId: action + state.revision, revision: state.revision, ...extra,
  }, state, seat);
  assert.equal(send(0, 'level', { level: 3 }), null);
  act(state, 0, 'roll', {}, 4);
  assert.equal(state.step, 'choice');
  game.onTimeout(state);
  assert.equal(state.step, 'card');
  assert.equal(state.card.level, 3);
  assert.equal(send(1, 'freeze'), null);
  const paused = state.revision;
  game.onTimeout(state);
  assert.equal(state.revision, paused);
  assert.equal(game.getPhaseDeadline(state), 0);
  game.syncBoundary(state, 1, null);
  assert.equal(game.playerView(state, 0).card, null);
  assert.equal(send(1, 'resume'), null);
  assert.equal(state.card.level, 1);
  assert.equal(send(0, 'completeTask'), null);
  assert.equal(state.step, 'vote');
  const revision = state.revision;
  const voteId = state.vote.id;
  assert.equal(send(1, 'vote', { voteId, target: 0 }), null);
  assert.ok(send(2, 'vote', { voteId, target: 0, revision }));
  assert.deepEqual(game.playerView(state, 2).vote.voted, [1]);
  game.onTimeout(state);
  assert.equal(state.currentPlayer, 1);
  assert.equal(state.step, 'roll');
  assert.equal(state.vote, null);
});

test('多人投票暗投、过期投票须刷新后重试，得票者前进或后退', () => {
  const state = start(3);
  state.players[0].position = 13;
  state.players[1].position = 8;
  state.players[2].position = 5;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.step, 'vote');
  assert.equal(state.vote.kind, 'block');
  const { id } = state.vote;
  const revision = state.revision;
  assert.ok(act(state, 1, 'vote', { voteId: id, target: 1 }));
  assert.equal(rules.handleMove({ revision, action: 'vote', voteId: id, target: 2 }, state, 0), null);
  assert.ok(rules.handleMove({ revision, action: 'vote', voteId: id, target: 2 }, state, 1));
  assert.equal(act(state, 1, 'vote', { voteId: id, target: 2 }), null);
  const seen = game.playerView(state, 2).vote;
  assert.deepEqual(seen.voted, [0, 1]);
  assert.equal(seen.mine, null);
  assert.equal(seen.ballots, undefined);
  act(state, 2, 'vote', { voteId: id, target: 0 });
  assert.equal(state.players[2].position, 3);
  assert.equal(state.currentPlayer, 1);
});

test('事件全员可见，完成后投票；双人局改为默契暗选', () => {
  const state = start(3);
  act(state, 0, 'roll', {}, 4);
  act(state, 0, 'choose', { option: 'outer' });
  assert.equal(game.playerView(state, 2).card.type, '事件');
  act(state, 0, 'complete');
  assert.deepEqual(state.players.map(p => p.score), [2, 2, 2]);
  assert.equal(state.vote.kind, 'boost');
  assert.ok(act(state, 0, 'close-vote', { voteId: state.vote.id }));
  act(state, 0, 'vote', { voteId: state.vote.id, target: 1 });
  act(state, 0, 'close-vote', { voteId: state.vote.id });
  assert.equal(state.players[1].position, 2);

  const duo = start();
  act(duo, 0, 'roll', {}, 4);
  act(duo, 0, 'choose', { option: 'outer' });
  act(duo, 0, 'complete');
  assert.equal(duo.vote.kind, 'duet');
  const id = duo.vote.id;
  act(duo, 0, 'vote', { voteId: id, target: 'share' });
  act(duo, 1, 'vote', { voteId: id, target: 'share' });
  assert.deepEqual(duo.players.map(p => p.position), [6, 2]);

  const skipped = start(3);
  act(skipped, 0, 'roll', {}, 4);
  act(skipped, 0, 'choose', { option: 'outer' });
  act(skipped, 2, 'skip');
  assert.deepEqual(skipped.players.map(p => p.score), [-1, -1, -1]);
});

test('陷阱连累对手，借力花费积分', () => {
  const state = start();
  state.players[0].position = 8;
  state.players[1].position = 5;
  act(state, 0, 'roll', {}, 1);
  assert.deepEqual(state.players.map(p => p.position), [7, 4]);
  assert.ok(act(state, 1, 'roll', { boost: true }));
  state.players[1].score = rules.BOOST_COST;
  act(state, 1, 'roll', { boost: true }, 1);
  assert.equal(state.players[1].position, 6);
  assert.equal(state.players[0].score, 1);
});

test('竞速终点要点数刚好，弹回一次后直接冲线', () => {
  const exact = start();
  exact.players[0].position = 33;
  act(exact, 0, 'roll', {}, 2);
  assert.equal(exact.winner, 0);
  assert.equal(exact.players[0].position, rules.GOAL);
  assert.ok(act(exact, 0, 'roll'));

  const over = start();
  over.players[0].position = 33;
  act(over, 0, 'roll', {}, 4);
  assert.equal(over.phase, 'playing');
  assert.equal(over.players[0].position, 32);
  assert.ok(over.players[0].bounced);
  act(over, 0, 'skip');
  over.currentPlayer = 0;
  act(over, 0, 'roll', {}, 6);
  assert.equal(over.winner, 0);

  const held = start();
  held.players[0].position = 33;
  act(held, 0, 'roll', {}, 1);
  act(held, 0, 'complete');
  assert.equal(held.phase, 'playing');
  assert.equal(held.players[0].position, 34);
});

test('四人局追击找交换搭档', () => {
  const state = start(4);
  state.players[0].position = 5;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.link, 3);
  assert.equal(state.step, 'card');
});

test('地图只能在开局时由 1 号选择已有地图', () => {
  const state = game.createState();
  game.initGame(state, 2);
  assert.ok(act(state, 0, 'level', { level: 1, map: 'toString' }));
  assert.ok(act(state, 0, 'level', { level: 1, map: 'nowhere' }));
  assert.equal(act(state, 0, 'level', { level: 1, map: 'hunt' }), null);
  assert.equal(game.playerView(state, 1).map, 'hunt');
  assert.deepEqual(rules.maps.map(m => m.id), ['race', 'portal', 'hunt', 'treasure', 'flight', 'realm', 'maze', 'spiral', 'lanes', 'escape', 'clash', 'swamp']);
  for (const map of rules.maps) {
    for (const cell of map.cells) {
      assert.ok(map.cellAt(cell.next), map.id + ' next');
      assert.ok(cell.prev === 0 || map.cellAt(cell.prev), map.id + ' prev');
    }
  }
});

// Places a player so that a roll of `die` lands on `cell`.
function before(state, seat, cell, die = 1) {
  const map = rules.mapOf(state);
  const n = state.players.length;
  const p = state.players[seat];
  let steps = die + map.stride[Math.min(n, 4) - 2];
  if (p.kind === 'cuck' && !state.teams && !map.coins && map.mode !== 'maze') steps += 1;
  let at = cell;
  for (let i = 0; i < steps; i++) at = map.cellAt(at).prev;
  p.position = at;
  state.currentPlayer = seat;
  state.step = 'roll';
  state.choice = null;
  state.card = null;
  return at;
}

test('时空穿越：传送门带人同向移动，换位可互换或放弃', () => {
  const map = rules.mapOf({ map: 'portal' });
  const state = start(3, 'portal', 'party');
  const [gate] = map.links;
  state.players[1].position = 20;
  state.players[2].position = 21;
  before(state, 0, gate.from);
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.choice.purpose, 'portal');
  act(state, 0, 'choose', { option: 2 });
  assert.deepEqual(state.players.map(p => p.position), [gate.to, 20, 23]);

  const swapCell = map.cells.find(c => c.type === '换位');
  const swap = start(2, 'portal');
  before(swap, 0, swapCell.id);
  swap.players[1].position = 40;
  act(swap, 0, 'roll', {}, 1);
  act(swap, 0, 'choose', { option: 1 });
  assert.deepEqual(swap.players.map(p => p.position), [40, swapCell.id]);

  const pass = start(2, 'portal');
  before(pass, 0, swapCell.id);
  pass.players[1].position = 3;
  act(pass, 0, 'roll', {}, 1);
  act(pass, 0, 'choose', { option: 'pass' });
  assert.deepEqual(pass.players.map(p => [p.position, p.score]), [[swapCell.id, 2], [3, -1]]);
});

test('追捕围猎：各自角落出发，越过对手抓捕，绕满一圈进自家通道', () => {
  const map = rules.mapOf({ map: 'hunt' });
  const state = start(2, 'hunt');
  const [a, b] = state.players;
  const home = map.homes[a.home];
  assert.equal(a.position, home.gate);
  assert.notEqual(a.position, b.position);
  b.position = map.cellAt(a.position).next;
  b.distance = 10;
  act(state, 0, 'roll', {}, 3);
  assert.equal(state.tile, '抓捕');
  assert.equal(state.link, 1);
  const preyAt = b.position;
  act(state, 0, 'complete');
  assert.equal(a.marks, 1);
  assert.equal(b.position, map.cellAt(map.cellAt(preyAt).prev).prev);

  state.currentPlayer = 0;
  a.position = map.cellAt(home.gate).prev;
  a.distance = map.loop - 1;
  b.position = 10;
  act(state, 0, 'roll', {}, 2);
  assert.equal(state.choice.kind, 'route');
  act(state, 0, 'choose', { option: 'inner' });
  assert.equal(map.cellAt(a.position).home, a.home);
  assert.equal(a.marks, 0);
});

test('秘境寻宝：金币积累、抢夺和情侣结伴开库', () => {
  const map = rules.mapOf({ map: 'treasure' });
  const state = start(3, 'treasure');
  const chest = map.cells.find(c => c.type === '宝箱' && c.ring === 'outer');
  const [a, c, b] = state.players;
  a.position = chest.prev;
  b.position = 15;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.coins, 2);
  assert.equal(b.coins, 1);

  const dare = map.cells.find(x => x.type === '挑战' && x.ring === 'outer');
  before(state, 0, dare.id);
  state.turn = 3;
  b.position = 15; b.coins = 0; c.coins = 3; a.coins = 0;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.link, 1);
  act(state, 0, 'complete');
  assert.deepEqual([a.coins, c.coins], [2, 2]);

  state.currentPlayer = 0;
  a.coins = 9; b.coins = 9;
  const door = map.cells.find(x => x.vaultDoor);
  a.position = door.prev;
  assert.ok(rules.doorOpen(state, 0));
  act(state, 0, 'roll', {}, 2);
  assert.equal(state.choice.options[0].id, 'pair');
  act(state, 0, 'choose', { option: 'pair' });
  assert.equal(state.winner, 0);
  assert.equal(state.partner, 2);
  assert.equal(b.position, map.goal);
});

test('空港飞航：起飞、飞跃、撞机回库和情侣组队', () => {
  const map = rules.mapOf({ map: 'flight' });
  const state = start(2, 'flight');
  const [a, b] = state.players;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, 0);
  assert.equal(a.tries, 1);
  state.currentPlayer = 0;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, map.pads[a.home]);
  act(state, 0, 'skip');

  state.currentPlayer = 0;
  const leap = map.cells.find(c => c.type === '飞跃');
  a.position = leap.prev;
  a.distance = 3;
  b.position = 20; b.distance = 5;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.choice.purpose, 'leap');
  act(state, 0, 'choose', { option: 'leap' });
  act(state, 0, 'complete');
  assert.equal(map.cellAt(a.position).ring, 'inner');

  state.currentPlayer = 1;
  a.position = 10; a.distance = 5;
  b.position = 9;
  act(state, 1, 'roll', {}, 1);
  assert.equal(state.choice.purpose, 'crash');
  act(state, 1, 'choose', { option: 'hangar' });
  act(state, 1, 'complete');
  assert.equal(a.position, 0);

  const team = start(4, 'flight');
  assert.ok(team.teams);
  assert.deepEqual(team.players.map(p => p.team), [0, 1, 0, 1]);
  const last = map.cellAt(map.goal).prev;
  before(team, 0, map.goal);
  assert.ok(map.cellAt(last));
  act(team, 0, 'roll', {}, 1);
  assert.equal(team.phase, 'playing');
  assert.ok(team.players[0].landed);
  team.currentPlayer = 0;
  act(team, 0, 'roll', {}, 4);
  assert.equal(team.players[2].position, map.pads[team.players[2].home]);
  before(team, 2, map.goal);
  act(team, 2, 'roll', {}, 1);
  assert.equal(team.winner, 2);
  assert.equal(team.partner, 0);

  const trio = start(3, 'flight');
  assert.deepEqual(trio.players.map(p => p.team), [0, 1, 0]);
  before(trio, 1, map.goal);
  act(trio, 1, 'roll', {}, 1);
  assert.equal(trio.winner, 1);
  assert.deepEqual(trio.winners, [1]);
});

test('仙途渡劫：渡劫成败、入魔斗法和结缘升境', () => {
  const map = rules.mapOf({ map: 'realm' });
  const state = start(2, 'realm');
  const [a, b] = state.players;
  a.position = map.stages[0].gate - 1;
  act(state, 0, 'roll', {}, 4);
  assert.equal(a.position, map.stages[1].start);

  state.currentPlayer = 0;
  a.position = map.stages[1].gate - 1;
  act(state, 0, 'roll', {}, 2);
  assert.equal(a.position, map.stages[1].start);
  assert.ok(a.demon);

  state.currentPlayer = 0;
  b.position = 3;
  act(state, 0, 'roll', {}, 2);
  assert.equal(a.demon, false);
  assert.match(state.notice, /点对/);

  const fresh = start(2, 'realm');
  fresh.players[1].position = 5;
  act(fresh, 0, 'roll', {}, 1);
  assert.equal(fresh.players[0].ally, 1);
  assert.equal(fresh.players[0].position, map.stages[1].start);
});

test('古堡夺宝：选路、捡秘宝、猜拳夺宝和登座', () => {
  const map = rules.mapOf({ map: 'maze' });
  const state = start(3, 'maze');
  const [a, b] = state.players;
  act(state, 0, 'roll', {}, 2);
  assert.equal(state.choice.kind, 'route');
  const left = state.choice.options.find(o => o.title === '往左');
  act(state, 0, 'choose', { option: left.id });
  assert.deepEqual(a.relics, [map.relics[0]]);

  state.currentPlayer = 1;
  b.position = map.cellAt(a.position).ways[0];
  b.from = 0;
  b.seen = [a.position];
  act(state, 1, 'roll', {}, 1);
  if (state.step === 'choice') act(state, 1, 'choose', { option: state.choice.options.find(o => o.to === a.position).id });
  assert.equal(state.vote.kind, 'rps');
  const id = state.vote.id;
  assert.ok(act(state, 2, 'vote', { voteId: id, target: 'rock' }));
  act(state, 1, 'vote', { voteId: id, target: 'paper' });
  assert.equal(game.playerView(state, 0).vote.ballots, undefined);
  act(state, 0, 'vote', { voteId: id, target: 'rock' });
  assert.equal(b.relics.length, 1);
  assert.equal(a.relics.length, 0);

  state.currentPlayer = 1;
  b.relics = map.relics.slice(0, 3);
  const tower = map.towers[0];
  b.position = map.cellAt(tower).ways[0];
  b.from = 0;
  act(state, 1, 'roll', {}, 1);
  if (state.step === 'choice') act(state, 1, 'choose', { option: state.choice.options.find(o => o.to === tower).id });
  assert.equal(state.winner, 1);
});

test('幸运转盘：转盘、技能卡、定身和云梯', () => {
  const map = rules.mapOf({ map: 'spiral' });
  const state = start(3, 'spiral', 'party');
  const [a, b] = state.players;
  state.players.forEach(p => { p.position = 0; });
  before(state, 0, 10);
  act(state, 0, 'roll', { face: 6, dash: true }, 1);
  assert.equal(state.lastDie, 1);
  assert.equal(a.position, 10);
  act(state, 0, 'complete');
  assert.ok(a.item);
  before(state, 0, 4, 2);
  a.item = 'pick';
  act(state, 0, 'item');
  act(state, 0, 'choose', { option: 'f2' });
  assert.equal(state.lastDie, 2);
  assert.equal(a.position, 4);
  assert.equal(state.tile, '云梯');
  act(state, 0, 'complete');
  assert.equal(a.position, map.cellAt(4).ladder);

  const wheel = map.cells.find(c => c.type === '转盘' && c.id > 10);
  before(state, 0, wheel.id);
  b.position = 30;
  state.players[2].position = 31;
  act(state, 0, 'roll', {}, 1);
  act(state, 0, 'choose', { option: 'spin' });
  assert.equal(state.wheel, 0);

  const stunCell = map.cells.find(c => c.type === '定身');
  before(state, 0, stunCell.id);
  b.shield = 0;
  act(state, 0, 'roll', {}, 1);
  act(state, 0, 'choose', { option: 1 });
  assert.equal(state.currentPlayer, 2);
});

test('并驾齐驱：各走赛道、相会必停和闯关', () => {
  const map = rules.mapOf({ map: 'lanes' });
  const state = start(2, 'lanes');
  const [a, b] = state.players;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, map.paths[0][0]);
  act(state, 0, 'skip');
  act(state, 1, 'roll', {}, 1);
  assert.equal(b.position, map.paths[1][2]);
  act(state, 1, 'skip');
  state.currentPlayer = 0;
  a.position = map.paths[0][4];
  act(state, 0, 'roll', {}, 6);
  assert.equal(map.cellAt(a.position).type, '相会');
  act(state, 0, 'complete');
  assert.equal(a.position, map.paths[0][9]);
  assert.equal(b.position, map.paths[1][3]);
  state.currentPlayer = 0;
  a.position = map.paths[0][15];
  act(state, 0, 'roll', {}, 1);
  assert.equal(map.cellAt(a.position).type, '关卡');
  state.currentPlayer = 0;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, map.paths[0][17]);
});

test('月夜追逃：追者夺心和逃者出口', () => {
  const map = rules.mapOf({ map: 'escape' });
  const state = start(3, 'escape');
  const [runner, hunter] = state.players;
  assert.deepEqual(state.players.map(p => p.team), [0, 1, 0]);
  assert.equal(runner.hearts, 3);
  state.currentPlayer = 1;
  hunter.position = map.cellAt(runner.position).prev;
  act(state, 1, 'roll', {}, 1);
  assert.equal(state.tile, '追捕');
  assert.equal(state.link, 0);
  act(state, 1, 'complete');
  assert.equal(runner.hearts, 2);
  runner.hearts = 1;
  state.currentPlayer = 1;
  state.players[2].position = 20;
  hunter.position = map.cellAt(runner.position).prev;
  act(state, 1, 'roll', {}, 1);
  act(state, 1, 'complete');
  assert.equal(state.winner, 1);
  assert.deepEqual(state.winners, [1]);

  const quad = start(4, 'escape');
  assert.deepEqual(quad.players.map(p => p.team), [0, 1, 0, 1]);
  quad.currentPlayer = 1;
  quad.players[1].position = map.cellAt(quad.players[2].position).prev;
  quad.players[0].position = 15;
  act(quad, 1, 'roll', {}, 1);
  assert.equal(quad.link, 2);
  act(quad, 1, 'complete');
  assert.equal(quad.players[0].hearts, quad.players[2].hearts);
  assert.equal(quad.players[2].hearts, 2);

  const out = start(2, 'escape');
  out.players[0].position = map.door;
  out.players[0].distance = map.loop - 1;
  act(out, 0, 'roll', {}, 1);
  assert.equal(out.players[0].position, map.hideout);
  act(out, 0, 'skip');
  out.currentPlayer = 0;
  out.players[0].position = map.cellAt(map.goal).prev;
  act(out, 0, 'roll', {}, 1);
  assert.equal(out.winner, 0);
});

test('对阵攻城：相向而行、交锋和整队获胜', () => {
  const map = rules.mapOf({ map: 'clash' });
  const state = start(4, 'clash');
  const [a, b] = state.players;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, 3);
  act(state, 0, 'choose', { option: 3 });
  act(state, 0, 'skip');
  act(state, 1, 'roll', {}, 1);
  assert.equal(b.position, map.length - 2);
  act(state, 1, 'skip');
  state.currentPlayer = 0;
  a.position = 10; b.position = 12; b.shield = 0;
  act(state, 0, 'roll', {}, 1);
  assert.equal(state.vote.kind, 'rps');
  const id = state.vote.id;
  act(state, 0, 'vote', { voteId: id, target: 'rock' });
  act(state, 1, 'vote', { voteId: id, target: 'scissors' });
  assert.equal(a.position, 15);
  assert.equal(b.position, 14);
  state.currentPlayer = 1;
  b.position = 3;
  act(state, 1, 'roll', {}, 1);
  assert.equal(state.winner, 1);
  assert.deepEqual(state.winners, [1, 3]);
  assert.deepEqual(start(3, 'clash').players.map(p => p.team), [0, 1, 0]);
});

test('沼泽远征：顶人、转运定路和沼泽限速', () => {
  const map = rules.mapOf({ map: 'swamp' });
  const state = start(2, 'swamp');
  const [a, b] = state.players;
  a.position = 3; b.position = 5;
  act(state, 0, 'roll', {}, 1);
  assert.equal(b.position, 4);
  act(state, 0, 'skip');
  const [br] = map.branches;
  before(state, 0, br.gate, 2);
  act(state, 0, 'roll', {}, 5);
  assert.equal(a.position, br.gate);
  assert.equal(a.way, br.entry);
  state.currentPlayer = 0;
  act(state, 0, 'roll', {}, 1);
  assert.equal(a.position, br.entry + 1);
  act(state, 0, 'skip');
  state.currentPlayer = 0;
  const mud = map.cells.find(c => c.swamp);
  a.position = mud.id;
  act(state, 0, 'roll', {}, 5);
  assert.equal(a.position, mud.id + 2);
});

test('按人数分玩法：任务随关系和角色变化，队友共同获胜', () => {
  const duo = start(2);
  assert.equal(duo.play, 'couple');
  act(duo, 0, 'roll', {}, 2);
  assert.equal(duo.card.role, 'lead');
  act(duo, 0, 'skip');
  duo.players[1].position = 5;
  act(duo, 1, 'roll', {}, 1);
  assert.equal(duo.card.role, 'echo');

  const bump = start(2);
  bump.players[1].position = 2;
  act(bump, 0, 'roll', {}, 2);
  assert.equal(bump.players[1].position, 1);
  assert.match(bump.notice, /挤退/);

  const trio = start(3);
  assert.equal(trio.play, 'trio');
  act(trio, 0, 'roll', {}, 2);
  assert.equal(trio.link, 2);
  assert.equal(trio.card.relation, 'affair');
  assert.match(trio.card.text, /绿帽夫/);
  assert.deepEqual(game.playerView(trio, 1).also, [1]);
  act(trio, 1, 'skip');
  assert.equal(trio.step, 'roll');
  before(trio, 0, 7);
  act(trio, 0, 'roll', {}, 1);
  assert.equal(trio.link, 1);
  assert.equal(trio.card.relation, 'tease');
  act(trio, 0, 'skip');
  before(trio, 1, 11);
  trio.turn = 1;
  act(trio, 1, 'roll', {}, 1);
  assert.equal(trio.card.relation, 'watch');
  act(trio, 1, 'skip');
  before(trio, 2, 11);
  trio.turn = 0;
  trio.players[1].position = 20;
  act(trio, 2, 'roll', {}, 1);
  assert.equal(trio.card.relation, 'affair');
  act(trio, 2, 'skip');
  before(trio, 1, 15);
  trio.players[2].position = 15;
  act(trio, 1, 'roll', {}, 1);
  assert.match(trio.notice, /撞破现场/);
  assert.equal(trio.players[2].position, 12);
  trio.currentPlayer = 0;
  trio.players[0].position = 34;
  act(trio, 0, 'roll', {}, 1);
  assert.equal(trio.winner, 0);
  assert.equal(trio.partner, 2);

  const quad = start(4);
  assert.equal(quad.play, 'quad');
  assert.deepEqual(quad.players.map(p => p.pal), [3, 2, 1, 0]);
  act(quad, 0, 'roll', {}, 2);
  assert.equal(quad.link, 3);
  assert.equal(quad.card.relation, 'swap');
  act(quad, 0, 'skip');
  before(quad, 0, 7);
  act(quad, 0, 'roll', {}, 1);
  assert.equal(quad.link, 3);
  assert.equal(quad.card.relation, 'swap');
  act(quad, 0, 'skip');
  before(quad, 0, 10);
  act(quad, 0, 'roll', {}, 1);
  assert.equal(quad.tile, '结盟');
  assert.equal(quad.card.relation, 'swap');
  const at = quad.players[0].position;
  act(quad, 0, 'complete');
  assert.ok(quad.players[0].position > at);
  before(quad, 0, 22);
  act(quad, 0, 'roll', {}, 1);
  assert.equal(quad.halfway, 0);
  assert.equal(quad.players[0].rush, 2);
});

test('每种玩法的每对角色都能抽到对应等级的任务', () => {
  for (const level of [1, 2, 3]) for (const [count, play] of [[2], [3], [4], [5, 'party']]) {
    const state = game.createState();
    game.initGame(state, count, 'swap', play);
    act(state, 0, 'level', { level });
    let seed = 7 * level + count;
    const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
    const seen = new Set();
    for (let i = 0; i < 400 && state.phase === 'playing'; i++) {
      const me = state.currentPlayer;
      const go = (seat, action, data = {}) => assert.equal(rules.handleMove({ revision: state.revision, action, ...data }, state, seat, rnd), null);
      if (state.step === 'roll') go(me, 'roll');
      else if (state.step === 'choice') go(me, 'choose', { option: state.choice.options[0].id });
      else if (state.step === 'card') {
        assert.equal(state.card.level, level);
        assert.doesNotMatch(state.card.text, /[{}]|undefined/);
        seen.add(state.card.relation);
        go(me, 'complete');
      } else if (state.vote.kind === 'rps') for (const s of state.vote.pair) go(s, 'vote', { voteId: state.vote.id, target: 'rock' });
      else for (let s = 0; s < count; s++) go(s, 'vote', { voteId: state.vote.id, target: count === 2 ? 'share' : (s + 1) % count });
    }
    assert.ok(seen.size >= 1);
  }
});

test('聚会玩法支持 3 到 8 人，可点名和配对', () => {
  for (let n = 3; n <= 8; n++) {
    const s = start(n, undefined, 'party');
    assert.equal(s.play, 'party');
    assert.equal(new Set(s.players.map(p => p.role)).size, n);
  }
  assert.throws(() => game.initGame(game.createState(), 9, 'swap', 'party'), RangeError);
  const room = game.createState();
  room._options = { play: 'party', count: 3 };
  game.initGame(room, 3);
  assert.equal(room.play, 'party');
  const s = start(6, undefined, 'party');
  s.players.forEach(p => { p.position = 0; });
  // Six players move two extra cells.
  act(s, 0, 'roll', {}, 2);
  assert.equal(s.choice.kind, 'route');
  act(s, 0, 'choose', { option: 'outer' });
  assert.equal(s.choice.purpose, 'call');

  const t = start(3, undefined, 'party');
  t.players.forEach(p => { p.position = 0; });
  t.players[0].position = 9;
  act(t, 0, 'roll', {}, 1);
  assert.equal(t.choice.purpose, 'pairup');
  act(t, 0, 'choose', { option: 1 });
  assert.equal(t.card.relation, 'pairup');
  assert.deepEqual(game.playerView(t, 2).also, [2]);
  act(t, 2, 'skip');
  assert.equal(t.step, 'roll');

  const u = start(3, undefined, 'party');
  u.players.forEach(p => { p.position = 0; });
  u.players[0].position = 6;
  act(u, 0, 'roll', {}, 2);
  assert.equal(u.choice.purpose, 'call');
  act(u, 0, 'choose', { option: 2 });
  assert.equal(u.card.relation, 'party');
});

test('每张地图整局可以下完，且几乎每个回合都改变其他人的状态', () => {
  for (const map of rules.maps.map(m => m.id)) for (const [count, play] of [[2], [3], [4], [5, 'party'], [8, 'party']]) {
    const state = start(count, map, play);
    let seed = 11 + count;
    const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
    let turns = 0, touched = 0;
    const snap = () => state.players.map(p => [p.position, p.score, p.ally, p.coins, p.marks, p.shield, p.stun, p.relics.length].join());
    while (state.phase === 'playing') {
      assert.ok(turns++ < 300);
      const me = state.currentPlayer;
      const before = snap();
      const go = (seat, action, data = {}) => assert.equal(rules.handleMove({ revision: state.revision, action, ...data }, state, seat, rnd), null);
      if (state.players[me].item) go(me, 'item');
      if (state.phase === 'playing' && state.step === 'roll' && state.currentPlayer === me) go(me, 'roll');
      while (state.phase === 'playing' && state.step !== 'roll') {
        if (state.step === 'choice') go(me, 'choose', { option: (state.choice.options.find(o => o.id === 'solo' || o.id === 'pair') || state.choice.options[rnd(state.choice.options.length)]).id });
        else if (state.step === 'card') go(me, 'complete');
        else if (state.vote.kind === 'rps') for (const i of state.vote.pair) go(i, 'vote', { voteId: state.vote.id, target: ['rock', 'paper', 'scissors'][rnd(3)] });
        else for (let i = 0; i < count; i++) go(i, 'vote', { voteId: state.vote.id, target: count === 2 ? 'share' : (i + 1) % count });
      }
      if (state.phase === 'playing') {
        if (snap().some((v, i) => i !== me && v !== before[i])) touched++;
      } else turns--;
    }
    assert.ok(touched >= turns - 1, `${touched}/${turns}`);
  }
});

test('Freeze 隐藏私密内容、阻止推进，由发起人恢复原卡', () => {
  const state = start();
  act(state, 0, 'roll', {}, 2);
  const card = state.card;
  act(state, 1, 'freeze');
  assert.equal(game.playerView(state, 0).card, null);
  assert.ok(act(state, 0, 'complete'));
  assert.ok(act(state, 0, 'resume'));
  act(state, 1, 'resume');
  assert.deepEqual(game.playerView(state, 0).card, card);
});

const path = require('node:path');
const mcpDir = path.resolve(__dirname, '../mcp');
const hasSdk = require('node:fs').existsSync(path.join(mcpDir, 'node_modules/@modelcontextprotocol/client'));

test('MCP get_rules returns adventure setup, consent and move formats', { skip: !hasSdk }, async t => {
  const mcpRequire = require('node:module').createRequire(path.join(mcpDir, 'package.json'));
  const { Client } = mcpRequire('@modelcontextprotocol/client');
  const { StdioClientTransport } = mcpRequire('@modelcontextprotocol/client/stdio');
  const client = new Client({ name: 'adventure-test', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [path.join(mcpDir, 'server.js')]
  }));
  const response = await client.callTool({ name: 'get_rules', arguments: { game: 'adventure' } });
  assert.ok(!response.isError);
  const { game, moveGuide } = JSON.parse(response.content[0].text);
  assert.equal(game, 'adventure');
  assert.match(moveGuide, /revision:state.revision/);
  assert.match(moveGuide, /action:"level",level:1/);
  for (const action of ['roll', 'complete', 'skip', 'freeze', 'resume']) {
    assert.ok(moveGuide.includes('action:"' + action + '"'));
  }
});
