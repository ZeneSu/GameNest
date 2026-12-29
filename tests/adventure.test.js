const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../games/adventure');
const rules = require('../public/js/adventure');

const consent = { adult: true, willing: true, canSkip: true };
function act(state, seat, action, data = {}, die = 1) {
  const move = { revision: state.revision, action, ...data };
  return rules.handleMove(move, state, seat, n => n === 6 ? die - 1 : 0);
}

function start(count = 2) {
  const state = game.createState();
  game.initGame(state, count);
  assert.equal(act(state, 0, 'level', { level: 1 }), null);
  state.players.forEach((_, i) => assert.equal(act(state, i, 'agree', consent), null));
  assert.equal(state.phase, 'playing');
  return state;
}

test('各人数按座位分配身份，每人独立确认', () => {
  for (const roles of [['妻子', '第三者'], ['丈夫', '妻子', '第三者'], ['丈夫', '妻子', '第三者', '闺蜜']]) {
    const state = game.createState();
    game.initGame(state, roles.length);
    assert.deepEqual(state.players.map(p => p.role), roles);
    assert.ok(act(state, 1, 'level', { level: 1 }));
    assert.ok(act(state, 0, 'level', { level: 4 }));
    act(state, 0, 'level', { level: 2 });
    for (const key of Object.keys(consent)) assert.ok(act(state, 0, 'agree', { ...consent, [key]: false }));
    act(state, 0, 'agree', consent);
    assert.ok(act(state, 0, 'agree', consent));
    assert.ok(act(state, 0, 'roll'));
    assert.equal(state.phase, 'setup');
  }
});

test('双圈棋盘连通，拒绝越权、旧版本与指定点数', () => {
  const state = start();
  assert.equal(rules.outer.length, 28);
  assert.equal(rules.board.filter(c => c.ring === 'inner').length, 12);
  for (const br of rules.branches) {
    const gate = rules.board[br.gate - 1];
    assert.equal(gate.type, '岔路');
    assert.equal(gate.fork, br.entry);
    assert.equal(rules.board[br.last - 1].next, br.exit);
    assert.equal(rules.board[br.entry - 1].prev, br.gate);
    assert.ok(br.last - br.entry + 2 < br.exit - br.gate, 'inner branch is a shortcut');
  }
  assert.equal(rules.board[27].next, rules.GOAL);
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
  assert.equal(new Set(rules.cards.map(c => c.id)).size, 72);
  assert.equal(new Set(rules.cards.map(c => c.text)).size, 72);
  for (const level of [1, 2, 3]) {
    for (const type of ['真心', '挑战', '事件']) {
      assert.equal(rules.cards.filter(c => c.type === type && c.level === level).length, 8);
    }
  }
  for (const action of ['complete', 'skip']) {
    const state = start();
    act(state, 0, 'roll', {}, 2);
    const card = game.playerView(state, 0).card;
    assert.equal(card.type, '真心');
    assert.equal(card.level, 1);
    assert.match(card.text, /第三者/);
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
  assert.equal(state.players[0].position, br.entry + 1);
  assert.equal(state.tile, '追击');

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
  const state = start(3);
  state.players[0].position = 9;
  act(state, 0, 'roll', {}, 1);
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

test('多人投票暗投、同时到达有效，得票者前进或后退', () => {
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
  assert.equal(rules.handleMove({ revision, action: 'vote', voteId: id, target: 2 }, state, 1), null);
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

test('直接抵达、越过或奖励前进到王冠终点立即获胜', () => {
  for (const die of [1, 2, 6]) {
    const state = start();
    state.players[0].position = 27;
    act(state, 0, 'roll', {}, die);
    if (die === 1) act(state, 0, 'complete');
    assert.equal(state.players[0].position, rules.GOAL);
    assert.equal(state.winner, 0);
    assert.equal(state.phase, 'finished');
    assert.ok(act(state, 0, 'roll'));
  }
});

test('整局可以下完，且几乎每个回合都改变其他人的状态', () => {
  for (const count of [2, 3, 4]) {
    const state = start(count);
    let seed = 11 + count;
    const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
    let turns = 0, touched = 0;
    const snap = () => state.players.map(p => [p.position, p.score, p.ally].join());
    while (state.phase === 'playing') {
      assert.ok(turns++ < 300);
      const me = state.currentPlayer;
      const before = snap();
      const go = (seat, action, data = {}) => assert.equal(rules.handleMove({ revision: state.revision, action, ...data }, state, seat, rnd), null);
      go(me, 'roll');
      while (state.phase === 'playing' && state.step !== 'roll') {
        if (state.step === 'choice') go(me, 'choose', { option: state.choice.options[rnd(state.choice.options.length)].id });
        else if (state.step === 'card') go(me, 'complete');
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
  assert.match(moveGuide, /action:"agree",adult:true,willing:true,canSkip:true/);
  for (const action of ['roll', 'complete', 'skip', 'freeze', 'resume']) {
    assert.ok(moveGuide.includes('action:"' + action + '"'));
  }
});
