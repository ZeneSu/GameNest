const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const PartyMode = require('../public/js/party-mode');

const modeSource = fs.readFileSync(require.resolve('../public/js/party-ui.js'), 'utf8');
const makeUI = mode => {
  const ctx = {
    location: { pathname: '/permission.html', search: '?mode=' + mode }, URLSearchParams,
    document: { addEventListener() {} },
    window: { partyLimits: { permission: { minPlayers: 2, maxPlayers: 4 }, mooncourt: { minPlayers: 2, maxPlayers: 14 } }, addEventListener() {} },
    PartyMode: { readMode: () => mode },
  };
  return vm.runInNewContext(modeSource + '\nPartyUI', ctx);
};
test('couple shared-room setup exposes one two-seat option but swap keeps actual ranges', () => {
  for (const game of ['permission', 'mooncourt']) {
    const couple = makeUI('couple');
    assert.equal(couple.range(game), '2 人');
    assert.equal(JSON.stringify(couple.countOptions(game)), '[[2,2]]');
    const swap = makeUI('swap');
    const max = game === 'permission' ? 4 : 14;
    assert.equal(swap.range(game), `2–${max} 人`);
    assert.equal(swap.countOptions(game).length, max - 1);
    assert.equal(swap.countOptions(game).at(-1)[0], max);
  }
});
test('couple display copy removes orphaned title fragments and uses two-person wording', () => {
  const title = '数字炸弹·情侣绿帽版';
  assert.equal(PartyMode.cleanText(title, 'couple'), '数字炸弹');
  assert.equal(PartyMode.cleanText(title, 'swap'), title);
  const copy = '全员同意，每个人都会牵连他人，与下一位搭档互动';
  assert.equal(PartyMode.cleanText(copy, 'couple'), '双方同意，双方都会影响对方，与对方互动');
  assert.equal(PartyMode.cleanText(copy, 'swap'), copy);
});
