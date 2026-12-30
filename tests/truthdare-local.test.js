const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const createTruthDare = require('../public/js/truthdare');
const prompts = require('../games/truthdare.json');
const renderer = fs.readFileSync(require.resolve('../public/js/renderers/truthdare-local'), 'utf8');

async function load(localStorage, mode = 'swap') {
  const consent = { textContent: '18+ · 请先确认全员意愿，任何题目均可跳过。' };
  const restart = {}, pause = {}, back = { href: '/' }, dialogs = [], navigations = [];
  const elements = {
    '#count': { value: mode === 'couple' ? '2' : '5', add() {} }, '#level': { value: 'heavy' },
    button: {}, h2: {}, p: {}
  };
  const root = {
    querySelector: key => elements[key],
    querySelectorAll: () => root.buttons,
    set innerHTML(html) {
      this.html = html;
      this.buttons = Array.from(html.matchAll(/<button\b([^>]*)>/g), match => {
        const attrs = match[1] || '';
        const dataset = {};
        const kind = attrs.match(/data-kind="(\w+)"/);
        const pick = attrs.match(/data-pick="(\d+)"/);
        const skip = attrs.match(/data-skip="(\w+)"/);
        if (kind) dataset.kind = kind[1];
        if (pick) dataset.pick = pick[1];
        if (skip) dataset.skip = skip[1];
        return { dataset };
      });
    }
  };
  vm.runInNewContext(renderer, {
    localStorage, createTruthDare, Option: function() {},
    window: {
      partyLimits: { truthdare: { minPlayers: 2, maxPlayers: 10 } },
      addEventListener(type, listener) { root[type] = listener; }
    },
    document: {
      getElementById: id => ({ restart, tdFreeze: pause, truthdareConsent: consent, turn: root })[id],
      querySelector: () => back,
    },
    location: { assign(url) { navigations.push(url); } },
    PartyMode: { readMode: () => mode, coupleRoleLabel: i => '玩家' + String.fromCharCode(65+i), withMode: (url, mode) => url + '?mode=' + mode },
    PartyUI: { avatar: () => '', notice: assert.fail, dialog(title, content, confirm) { dialogs.push({ title, content, confirm }); } },
    fetch: async () => ({ ok: true, json: async () => prompts })
  });
  await new Promise(resolve => setImmediate(resolve));
  return { root, elements, restart, pause, back, dialogs, navigations, consent };
}

test('five-player challenge restores handoff, choice, 2-card pick, prompt and history until restart', async () => {
  const storage = new Map();
  const reload = () => load({
    setItem: (key, value) => storage.set(key, value),
    getItem: key => storage.get(key),
    removeItem: key => storage.delete(key)
  });
  let page = await reload();
  page.elements.button.onclick();
  page = await reload();
  assert.match(page.root.html, /请传给 玩家 1/);
  page.elements.button.onclick();
  page = await reload();
  assert.match(page.root.html, /轮到 玩家 1/);
  const other = await reload();
  // Step 1: deal 2 candidate truth cards
  page.root.buttons[0].onclick();
  assert.match(page.root.html, /二选一翻牌/);
  assert.equal(page.root.buttons.filter(b => b.dataset.pick !== undefined).length, 2);
  // Restore pick screen after reload & across storage event
  other.root.storage({ key: [...storage.keys()][0] });
  assert.match(other.root.html, /二选一翻牌/);
  page = await reload();
  assert.match(page.root.html, /二选一翻牌/);
  // Step 2: pick card 0
  page.root.buttons[0].onclick();
  other.root.storage({ key: [...storage.keys()][0] });
  assert.equal(other.elements.p.textContent, page.elements.p.textContent);
  const prompt = page.elements.p.textContent;
  assert.ok(prompt);
  page = await reload();
  assert.equal(page.elements.h2.textContent, '玩家 1 · 真心话 · 挑战');
  assert.equal(page.elements.p.textContent, prompt);
  page.root.buttons[1].onclick();
  page = await reload();
  assert.match(page.root.html, /请传给 玩家 2/);
  page.elements.button.onclick();
  // Deal 2 dare cards and pick card 1
  page.root.buttons[1].onclick();
  assert.match(page.root.html, /二选一翻牌/);
  page.root.buttons[1].onclick();
  assert.equal(page.elements.h2.textContent, '玩家 2 · 大冒险 · 挑战');
  const saved = JSON.parse([...storage.values()][0]);
  assert.equal(saved.players, 5);
  assert.equal(saved.history[1].text, prompt);
  page.restart.onclick();
  assert.equal(page.dialogs.length, 1);
  assert.deepEqual(JSON.parse([...storage.values()][0]), saved, 'opening/cancelling restart preserves the game');
  page.dialogs[0].confirm();
  assert.equal(storage.size, 0);
  other.root.storage({ key: 'truthdare.local.v1' });
  assert.match(other.root.html, /房间设置/);
  assert.match((await reload()).root.html, /房间设置/);
});

test('情侣真心话设置与提示仅使用双方称谓；多人模式保持原文', async () => {
  const storage = { setItem() {}, getItem() { return null; }, removeItem() {} };
  const couple = await load(storage, 'couple');
  assert.match(couple.root.html, /情侣设置/);
  assert.doesNotMatch(couple.root.html + couple.consent.textContent, /房间设置|全员/);
  assert.match(couple.consent.textContent, /双方/);
  const multi = await load(storage, 'swap');
  assert.match(multi.root.html, /房间设置/);
  assert.match(multi.consent.textContent, /全员/);
});

test('active same-screen restart/back confirm; paused pending choices survive reload and return', async () => {
  for (const mode of ['couple', 'swap']) {
    const storage = new Map();
    const reload = () => load({
      setItem: (key, value) => storage.set(key, value),
      getItem: key => storage.get(key),
      removeItem: key => storage.delete(key),
    }, mode);
    const saved = () => JSON.parse([...storage.values()][0]);
    let page = await reload();
    assert.equal(page.restart.hidden, true);
    page.elements.button.onclick();
    page.elements.button.onclick();
    page.root.buttons[0].onclick();
    const pending = saved().pendingChoices;
    page.pause.onclick();
    assert.match(page.root.html, /已暂停/);
    assert.doesNotMatch(page.root.html, /data-pick=/);
    assert.deepEqual(saved().pendingChoices, pending);
    assert.deepEqual(saved().pause, { frozen: true, condition: 'explicit_resume' });
    page = await reload();
    assert.match(page.root.html, /已暂停/);
    const beforeBack = saved();
    let prevented = false;
    page.back.onclick({ preventDefault() { prevented = true; } });
    assert.ok(prevented);
    assert.equal(page.navigations.length, 0);
    assert.deepEqual(saved(), beforeBack);
    page.dialogs.at(-1).confirm();
    assert.deepEqual(page.navigations, ['/?mode=' + mode]);
    assert.deepEqual(saved(), beforeBack);
    page = await reload();
    assert.match(page.root.html, /已暂停/);
    page.pause.onclick();
    assert.match(page.root.html, /二选一翻牌/);
    assert.deepEqual(saved().pendingChoices, pending);
    page.root.buttons[0].onclick();
    assert.equal(saved().history[0].id, pending[0].id);
    const beforeRestart = saved();
    page.restart.onclick();
    assert.deepEqual(saved(), beforeRestart);
    page.dialogs.at(-1).confirm();
    assert.equal(storage.size, 0);
  }
});
