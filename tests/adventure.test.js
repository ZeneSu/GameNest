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

test('28 格独立轨道，拒绝越权、旧版本与指定点数', () => {
  const state = start();
  assert.equal(rules.track.length, 28);
  assert.ok(act(state, 1, 'roll'));
  assert.ok(act(state, 0, 'skip'));
  assert.ok(act(state, 0, 'roll', { revision: 0 }));
  act(state, 0, 'roll', { die: 6, position: 28 });
  assert.equal(state.die, null);
  assert.deepEqual(state.players.map(p => p.position), [1, 0]);
  assert.equal(state.currentPlayer, 1);
  act(state, 1, 'roll', {}, 6);
  assert.equal(state.players[1].position, 6);
});

test('分级卡池和私密投影，完成或跳过立即换人', () => {
  assert.equal(new Set(rules.cards.map(c => c.id)).size, 72);
  assert.equal(new Set(rules.cards.map(c => c.text)).size, 72);
  for (const level of [1, 2, 3]) {
    for (const type of ['真心', '挑战', '事件']) {
      assert.equal(rules.cards.filter(c => c.type === type && c.level === level).length, 8);
    }
  }
  for (const [die, type, action] of [[2, '真心', 'complete'], [3, '挑战', 'skip']]) {
    const state = start();
    act(state, 0, 'roll', {}, die);
    const card = game.playerView(state, 0).card;
    assert.equal(card.type, type);
    assert.equal(card.level, 1);
    assert.match(card.text, /第三者/);
    for (const seat of [1, -1]) {
      const view = game.playerView(state, seat);
      assert.equal(view.card, null);
      assert.ok(!JSON.stringify(view).includes(card.text));
      assert.ok(!JSON.stringify(view).includes(card.id));
    }
    assert.ok(act(state, 1, action));
    assert.ok(act(state, 0, 'roll'));
    act(state, 0, action);
    assert.equal(state.players[0].score, action === 'complete' ? 2 : -1);
    assert.equal(state.players[0].position, 3);
    assert.equal(state.currentPlayer, 1);
    assert.equal(state.step, 'roll');
    assert.equal(state.card, null);
  }
});

test('事件全员可见、共同结算，任一参与者可跳过', () => {
  const state = start(3);
  act(state, 0, 'roll', {}, 4);
  assert.equal(game.playerView(state, 2).card.type, '事件');
  act(state, 2, 'skip');
  assert.deepEqual(state.players.map(p => p.score), [-1, -1, -1]);
  assert.equal(state.currentPlayer, 1);
  act(state, 1, 'roll', {}, 4);
  act(state, 1, 'complete');
  assert.deepEqual(state.players.map(p => p.score), [1, 1, 1]);
});

test('捷径、陷阱只触发一次，休息只跳过一轮', () => {
  const state = start();
  act(state, 0, 'roll', {}, 5);
  assert.equal(state.players[0].position, 7);
  state.players[1].position = 8;
  act(state, 1, 'roll');
  assert.equal(state.players[1].position, 7);
  act(state, 0, 'roll', {}, 4);
  assert.equal(state.players[0].rest, true);
  act(state, 1, 'roll', {}, 2);
  assert.equal(state.currentPlayer, 1);
  assert.equal(state.players[0].rest, false);
  act(state, 1, 'roll', {}, 2);
  assert.equal(state.currentPlayer, 0);
});

test('直接抵达、越过或奖励前进到终点立即获胜', () => {
  for (const die of [1, 2, 6]) {
    const state = start();
    state.players[0].position = 26;
    act(state, 0, 'roll', {}, die);
    if (die === 1) act(state, 0, 'complete');
    assert.equal(state.players[0].position, 28);
    assert.equal(state.winner, 0);
    assert.equal(state.phase, 'finished');
    assert.ok(act(state, 0, 'roll'));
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
