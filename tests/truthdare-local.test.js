const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const createTruthDare = require('../public/js/truthdare');
const prompts = require('../games/truthdare.json');
const renderer = fs.readFileSync(require.resolve('../public/js/renderers/truthdare-local'), 'utf8');

async function load(localStorage) {
  const restart = {};
  const elements = {
    '#count': { value: '5', add() {} }, '#level': { value: 'heavy' },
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
    document: { getElementById: id => id === 'restart' ? restart : root },
    PartyUI: { avatar: () => '', notice: assert.fail },
    fetch: async () => ({ ok: true, json: async () => prompts })
  });
  await new Promise(resolve => setImmediate(resolve));
  return { root, elements, restart };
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
  assert.equal(storage.size, 0);
  other.root.storage({ key: 'truthdare.local.v1' });
  assert.match(other.root.html, /房间设置/);
  assert.match((await reload()).root.html, /房间设置/);
});
