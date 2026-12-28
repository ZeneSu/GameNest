const test = require('node:test');
const assert = require('node:assert/strict');
const common = require('../games/lib/common');

function table() {
  const players = new Map(['host', 'guest', 'other'].map((name, index) => [name, { name, index }]));
  const room = { players, hostWS: 'host', common: common.create() };
  return {
    room,
    send: (ws, action, data, now) => common.update(room, ws, 'common:' + action, data, now),
    view: ws => common.publicSnapshot(room, players.get(ws)),
  };
}

test('presets validate host and role fallback, auto-select swap and lock at start', () => {
  const { room, view, send } = table();
  assert.deepEqual(view('host').seats.map(p => p.label), ['丈夫', '妻子', '单男']);
  assert.equal(common.roleFor('3p_hwb', 5).roleId, 'guest');
  assert.equal(send('guest', 'set_preset', { preset: '4p_hbb' }), 'ERR_HOST_ONLY');
  assert.equal(send('host', 'set_preset', { preset: 'constructor' }), 'ERR_PRESET');
  common.start(room, 4);
  assert.equal(view('host').preset, '4p_swap');
  assert.equal(send('host', 'set_preset', { preset: '4p_hbb' }), 'ERR_PRESET_LOCKED');
  const manual = table();
  manual.send('host', 'set_preset', { preset: '4p_hbb' });
  common.start(manual.room, 4);
  assert.equal(manual.view('host').seats[2].label, '单男A');
});

test('player count previews roles and actual seats determine them at start', () => {
  const { room, send, view } = table();
  assert.equal(send('guest', 'set_count', { count: '2' }), 'ERR_HOST_ONLY');
  assert.equal(send('host', 'set_count', { count: 'constructor' }), 'ERR_COUNT');
  for (const [count, labels] of Object.entries({
    2: ['丈夫', '妻子', '玩家3'], 3: ['丈夫', '妻子', '单男'],
    4: ['夫妻A夫', '夫妻A妻', '夫妻B夫'], many: ['玩家1', '玩家2', '玩家3'],
  })) {
    assert.equal(send('host', 'set_count', { count }), undefined);
    assert.equal(view('guest').count, count);
    assert.deepEqual(view('guest').seats.map(p => p.label), labels);
  }
  common.start(room, 3);
  assert.equal(view('host').count, '3');
  assert.equal(send('host', 'set_count', { count: '2' }), 'ERR_PRESET_LOCKED');
});

test('lowest cap and source are shared without individual colors and cannot rise during play', () => {
  const { room, send, view } = table();
  assert.equal(common.effectiveCap(room), 'medium');
  send('host', 'set_intensity', { intensity: 'heavy' });
  send('host', 'calibration', { color: 'green' });
  send('guest', 'calibration', { color: 'yellow' });
  assert.equal(common.effectiveCap(room), 'medium');
  assert.equal(view('host').calibration, 'green');
  assert.deepEqual(view('host').readySeats, [0]);
  assert.deepEqual(view('guest').readySeats, [1]);
  assert.deepEqual(view('other').readySeats, []);
  assert.deepEqual(view('spectator').readySeats, []);
  assert.doesNotMatch(JSON.stringify(view('host')), /yellow/);
  common.start(room, 3);
  assert.equal(view('host').intensity, 'heavy');
  assert.equal(view('host').effectiveCap, 'medium');
  assert.equal(view('host').capSource, 'boundary');
  send('guest', 'calibration', { color: 'green' });
  assert.equal(view('host').capSource, 'locked');
  assert.equal(common.effectiveCap(room), 'medium');
  assert.equal(send('guest', 'set_intensity', { intensity: 'light' }), 'ERR_HOST_ONLY');
  assert.equal(view('guest').intensity, 'heavy');
  send('host', 'set_intensity', { intensity: 'medium' });
  assert.equal(send('host', 'set_intensity', { intensity: 'heavy' }), 'ERR_CAP_LOCKED');
  assert.equal(send('host', 'set_intensity', { intensity: 'light' }), undefined);
  send('guest', 'calibration', { color: 'green' });
  assert.equal(common.effectiveCap(room), 'light');
  assert.equal(view('guest').capSource, 'room');
});

test('freeze is idempotent, only originator or host after 30s may thaw', () => {
  const { room, send, view } = table();
  send('guest', 'freeze', {}, 100);
  room.players.get('host').spectator = true;
  assert.equal(view('host').host, true);
  send('other', 'freeze', {}, 200);
  assert.equal(send('host', 'unfreeze', {}, 30099), 'ERR_FREEZE_OWNER');
  assert.equal(send('other', 'unfreeze', {}, 30100), 'ERR_FREEZE_OWNER');
  send('host', 'unfreeze', {}, 30100);
  assert.equal(view('guest').frozen, false);
  send('guest', 'freeze');
  send('guest', 'unfreeze');
  assert.equal(view('host').frozen, false);
});

test('skip and sanitized nickname belong to the sender', () => {
  const { send, view } = table();
  send('guest', 'set_nickname', { nickname: ' <1234567890123>' });
  send('guest', 'skip');
  const seats = view('host').seats;
  assert.equal(seats[1].nickname, '123456789012');
  assert.deepEqual(seats.map(p => p.skipCount), [0, 1, 0]);
});
