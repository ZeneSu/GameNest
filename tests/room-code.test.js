const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { allocateRoomCode } = require('../games/lib/room-code');

test('room codes retain six digits and probe past collisions across zero', () => {
  const existing = new Map([['999999', 'first'], ['000000', 'second']]);
  assert.equal(allocateRoomCode(existing, 999999), '000001');
  assert.equal(existing.get('999999'), 'first');
  assert.equal(existing.get('000000'), 'second');
  assert.equal(allocateRoomCode(new Map(), 0), '000000');
  assert.equal(allocateRoomCode(new Map(), 999999), '999999');
});

// Exercise the room's actual click handlers with browser clipboard APIs stubbed.
function copyControls(writeText) {
  const source = fs.readFileSync(require.resolve('../public/js/room-client.js'), 'utf8');
  const start = source.indexOf('let shareUrl =');
  const end = source.indexOf('var qrToggleBtn', start);
  const clicks = {};
  const feedback = [];
  const document = {
    getElementById: id => ({ addEventListener(event, handler) { clicks[id] = handler; } }),
    createElement: () => ({ style: {}, setAttribute() {}, select() {} }),
    body: { appendChild() {}, removeChild() {} },
    execCommand: () => false,
  };
  const context = {
    roomId: '004217', currentRoomMode: () => 'couple', document, navigator: { clipboard: { writeText } },
    window: {
      location: { origin: 'https://party.example' },
      prompt: (label, text) => feedback.push([label, text]),
    },
    _t: key => key, showToast: key => feedback.push(key),
  };
  vm.runInNewContext(source.slice(start, end), context);
  return { clicks, feedback, context };
}

test('one click copies the exact code or invite link and confirms each action', async () => {
  const copied = [];
  const { clicks, feedback } = copyControls(async text => copied.push(text));
  await clicks.copyRoomCode();
  await clicks.copyInviteLink();
  assert.deepEqual(copied, ['004217', 'https://party.example/join/004217']);
  assert.deepEqual(feedback, ['room_code_copied', 'link_copied']);
});

test('denied clipboard and failed fallback offer manual copy without success feedback', async () => {
  const { clicks, feedback } = copyControls(async () => { throw new Error('denied'); });
  await clicks.copyInviteLink();
  assert.deepEqual(feedback, [['copy_manually', 'https://party.example/join/004217']]);
});

test('early copy on localhost waits for a LAN URL and never copies loopback', async () => {
  const copied = [];
  const { clicks, feedback, context } = copyControls(async text => copied.push(text));
  context.window.location.origin = 'http://localhost:3000';
  let url = 'http://localhost:3000/join/004217';
  context.fetch = async () => ({ ok: true, json: async () => ({ url }) });
  await clicks.copyInviteLink();
  assert.deepEqual(copied, []);
  assert.deepEqual(feedback, ['invite_unavailable']);
  url = 'http://192.168.1.10:3000/join/004217';
  await clicks.copyInviteLink();
  assert.deepEqual(copied, [url]);
});
