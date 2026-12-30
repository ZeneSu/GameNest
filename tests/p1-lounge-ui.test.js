const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.resolve(__dirname, '../public', file), 'utf8');
const pages = ['index','ghostcard','coupleundercover','couplebomb','couplequiz','heartcards','party-ludo','desireauction','truthdare','pairquiz','lovedice','couplemono','partywheel','adventure','peachslots','posedice','mooncourt','permission','ledgeraffair','redline','greenhat'];

test('P1 loads the same late stylesheet only on the specified pages; two token palettes', () => {
  for (const page of pages) {
    const html = read(`${page}.html`);
    assert.equal((html.match(/\/css\/ui-lounge\.css/g) || []).length, 1);
    assert.ok(html.indexOf('/party-ui.css') < html.indexOf('/css/ui-lounge.css'));
  }
  for (const page of ['mooncourt','permission','ledgeraffair','redline','greenhat']) assert.equal((read(`${page}.html`).match(/ui-lounge\.css/g) || []).length, 1);
  const css = read('css/ui-lounge.css');
  assert.match(css, /--gn-bg: #0C0A09;[\s\S]*--gn-surface: #211B19;/);
  assert.match(css, /--gn-bg: #F7F2EB;[\s\S]*--gn-surface: #FFFDF9;/);
  assert.match(css, /body\.gc-local\s*\{\s*box-sizing: border-box/);
  assert.match(css, /gap: 16px;/);
  assert.match(css, /gn-chip-grid[^{]*\{[^}]*repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /appearance: none/);
});

test('P1 activates the shared shell only for named same-screen couple pages', () => {
  const src = read('js/party-ui.js');
  const init = (page, mode, room = '') => {
    const ctx = {
      location: { pathname: `/${page}.html`, search: `?mode=${mode}${room}`, replace() {} }, URLSearchParams,
      document: { documentElement: { dataset: {} }, addEventListener() {}, readyState: 'loading' },
      window: { addEventListener() {} }, PartyMode: { readMode: () => mode },
      sessionStorage: { getItem: () => null },
    };
    vm.runInNewContext(src, ctx);
    return ctx.document.documentElement.dataset;
  };
  for (const page of pages.slice(1).filter(p => p !== 'coupleundercover')) {
    assert.equal(init(page,'couple').gnLounge,page);
    assert.equal(init(page,'swap').gnLounge,undefined);
  }
  assert.equal(init('coupleundercover','couple').gnLounge,undefined);
  for (const page of ['mooncourt','permission','ledgeraffair','redline','greenhat']) assert.equal(init(page,'couple','&room=012345').gnLounge,undefined);
  assert.equal(init('desireauction','couple','&room=012345').gnLounge,undefined);
});
