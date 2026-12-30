'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');
const rules = require('../public/js/desireauction');

const warning = '离开将结束本桌所有玩家的当前对局，不判胜负。';
const source = name => readFileSync(require.resolve('../public/js/' + name), 'utf8');

function board(playerIndex) {
  const messages = [], navigations = [];
  const store = new Map([['desireauction-012345', 'token'], ['pendingBoard', 'desireauction-012345']]);
  let sheet;
  const element = () => ({
    textContent: '', innerHTML: '', style: {}, classList: { add() {} },
    append(...children) { this.children = [...(this.children || []), ...children]; },
    setAttribute() {}, replaceChildren() {}, remove() { this.open = false; },
  });
  const link = element(), nav = element(), root = element(), status = element(), freeze = element();
  function dialogElement() {
    const d = element();
    const heading = element(), body = element(), form = element(), cancel = element();
    d.querySelector = selector => ({
      h2: heading, '.party-body': body, form, 'button[value="cancel"]': cancel,
    })[selector];
    d.showModal = () => { d.open = true; sheet = d; };
    return d;
  }
  class Socket {
    static OPEN = 1;
    static CONNECTING = 0;
    constructor() { this.readyState = Socket.OPEN; socket = this; }
    addEventListener() {}
    send(message) { messages.push(JSON.parse(message)); }
    close() { this.readyState = 3; }
  }
  let socket;
  const ctx = createContext({
    location: {
      pathname: '/desireauction.html', search: '?room=012345', protocol: 'http:', host: 'localhost',
      replace: url => navigations.push(url),
    },
    history: { state: {}, replaceState() {} }, URLSearchParams,
    sessionStorage: {
      getItem: key => store.get(key), removeItem: key => store.delete(key),
    },
    document: {
      getElementById: id => ({ board: root, status, freeze })[id] || null,
      querySelector: selector => ({ 'nav a': link, 'body > nav': nav, 'dialog[open]': sheet?.open ? sheet : null })[selector] || null,
      createElement: tag => tag === 'dialog' ? dialogElement() : element(),
      body: element(), addEventListener() {},
    },
    window: { addEventListener() {} }, AvatarUI: { html() { return ""; } }, WebSocket: Socket,
    setTimeout() {}, clearTimeout() {}, DesireAuction: rules,
  });
  // The real shared dialog and real auction renderer, with the server's
  // authoritative snapshots delivered via the socket message handler.
  runInContext(source('party-ui.js'), ctx);
  runInContext(source('renderers/desireauction.js'), ctx);
  const ui = runInContext('PartyUI', ctx);
  const players = [{ index: 0, name: 'Host', isHost: true, connected: true }, { index: 1, name: 'Guest', ready: true, connected: true }];
  const deliver = (type, state, extra = {}) => socket.onmessage({
    data: JSON.stringify({ type, state: rules.playerView(state, playerIndex), players, ...extra }),
  });
  deliver('room_joined', rules.createState(), { playerIndex, game: 'desireauction', resumeToken: 'token' });
  return {
    deliver, ui, socket, messages, navigations, roster: players, store,
    open() {
      link.onclick({ preventDefault() {} });
      assert.equal(sheet.className, 'party-dialog party-leave');
      assert.equal(sheet.querySelector('button[value="cancel"]').textContent, '继续留下');
      const confirm = sheet.querySelector('form').children[0];
      assert.equal(confirm.textContent, '确认离开');
      return sheet.querySelector('.party-body').children.join('');
    },
    close(value) { sheet.returnValue = value; sheet.onclose(); },
  };
}

test('auction uses live phase and seated identity for the advance whole-table leave warning', () => {
  const guest = board(1);
  assert.equal(guest.open(), guest.ui.leaveHint);
  guest.close('cancel');
  const state = rules.createState();
  rules.initGame(state, 2, 5, 'swap', () => 0);
  for (const phase of ['bidding', 'settlement', 'task']) {
    // The warning is independent of the current bidder, buyer and visible card.
    Object.assign(state, { phase, leader: 0, currentPlayer: 0 });
    for (const frozenBy of [null, 1]) {
      state.frozenBy = frozenBy;
      guest.deliver('game_state', state);
      assert.equal(guest.open(), warning + ' ' + guest.ui.leaveHint);
      guest.close('cancel');
      assert.equal(guest.messages.length, 0);
      assert.equal(guest.navigations.length, 0);
      assert.equal(guest.store.get('desireauction-012345'), 'token');
    }
  }
  rules.finish(state, 'Finished');
  guest.deliver('game_state', state);
  assert.equal(guest.open(), guest.ui.leaveHint);
  guest.close('cancel');
  guest.deliver('game_state', rules.createState());
  assert.equal(guest.open(), guest.ui.leaveHint);
  guest.close('cancel');

  const spectator = board(-1);
  const running = rules.createState();
  rules.initGame(running, 2, 5, 'swap', () => 0);
  spectator.deliver('game_state', running);
  assert.equal(spectator.open(), spectator.ui.leaveHint);
  spectator.close('cancel');

  // Still use the original seat-release action and token cleanup on confirm.
  guest.deliver('game_state', running);
  assert.equal(guest.open(), warning + ' ' + guest.ui.leaveHint);
  guest.close('confirm');
  assert.deepEqual(guest.messages, [{ type: 'leave_room', data: { release: true } }]);
  assert.deepEqual(guest.navigations, ['/']);
  assert.equal(guest.store.has('desireauction-012345'), false);
});

test('other standalone games retain the shared generic leave confirmation', () => {
  const guest = board(1);
  guest.ui.bindBoard(guest.socket, 'adventure', '012345', { reconnecting: true });
  assert.equal(guest.open(), guest.ui.leaveHint);
  guest.close('cancel');
  assert.equal(guest.messages.length, 0);
});
