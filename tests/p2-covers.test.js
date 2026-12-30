const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PartyCatalog = require('../public/js/party-catalog');
const PartyMode = require('../public/js/party-mode');
const read = file => fs.readFileSync(path.resolve(__dirname, '../public', file), 'utf8');
const html = read('index.html');
const ctx = { window: {}, PartyCatalog };
vm.runInNewContext(read('js/game-catalog.js'), ctx);
const catalog = ctx.window.gameCatalog;
const list = html.slice(html.indexOf('const __allGames = ['), html.indexOf('const __allFeatured')).matchAll(/gameCatalog\.byId\('([^']+)'\)/g);
const ids = [...list].map(x => x[1]);

test('P2 covers keep the actual 20-game ordering, real assets and semantic descriptions', () => {
  assert.deepEqual(ids, ['partyludo','adventure','lovedice','posedice','mooncourt','ghostcard','coupleundercover','desireauction','peachslots','truthdare','partywheel','couplebomb','couplequiz','couplemono','heartcards','pairquiz','permission','ledgeraffair','redline','greenhat']);
  for (const id of ids) {
    const game = catalog.byId(id);
    assert.ok(game.coverAlt.length > 5, `${id}: semantic cover text`);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../public', game.cover.slice(1))), `${id}: current asset exists`);
  }
  assert.equal(catalog.byId('couplequiz').cover, '/assets/game-covers/hearts.webp');
  assert.equal(catalog.byId('heartcards').cover, catalog.byId('couplequiz').cover);
  assert.equal(catalog.byId('mooncourt').cover, '/assets/party/crown.webp');
  assert.equal(catalog.byId('ghostcard').cover, '/assets/party/ghostcard.svg');
  assert.match(catalog.byId('couplemono').coverAlt, /占位/);
});

test('P2 image and placeholder rendering supply alt and accessible fallback, even on a failed network load', () => {
  const sandbox = { window: { PartyMode }, PartyMode, iconGames: new Set(['couplemono']), activeMode: 'couple' };
  const excerpt = html.slice(html.indexOf('function escapeHtml('), html.indexOf('function getGameInfo(')) +
    html.slice(html.indexOf('function coverName('), html.indexOf('// Cards and the resume row'));
  vm.runInNewContext(excerpt, sandbox);
  const featured = sandbox.buildPartyArt(catalog.byId('partyludo'), true);
  assert.match(featured, /alt="飞行棋：红酒色桌面上的飞行棋棋盘与烛光"/);
  assert.match(featured, /role="img" aria-label="飞行棋：封面暂不可用，游戏图标占位" hidden/);
  const placeholder = sandbox.buildPartyArt(catalog.byId('couplemono'));
  assert.match(placeholder, /role="img" aria-label="心动大富翁：骰子图标占位，暂无专属封面"/);
  assert.doesNotMatch(placeholder, /<img/);
  const fallback = { hidden: true }, img = { complete: true, naturalWidth: 0, hidden: false };
  const set = new Set(['pending-art']);
  const art = { querySelector: () => fallback, classList: { add: (...v) => v.forEach(x => set.add(x)), remove: (...v) => v.forEach(x=>set.delete(x)) } };
  sandbox.wirePartyArt(art, img);
  assert.equal(img.hidden, true); assert.equal(fallback.hidden, false);
  assert.equal(set.has('missing-art'), true); assert.equal(set.has('pending-art'), false);
  img.onload();
  assert.equal(img.hidden, false); assert.equal(fallback.hidden, true);
  assert.equal(set.has('missing-art'), false);
});

test('P2 CSS frames both themes and widens only PeachSlots setup art', () => {
  const css = read('party.css');
  assert.match(css, /\.lobby-page \.party-art > img\s*\{[^}]*object-fit: cover/);
  assert.match(css, /border: 1px solid rgba\(223,192,134,\.22\)/);
  assert.match(css, /box-shadow: 0 8px 24px rgba\(59,35,40,\.08\)/);
  const slots = read('peachslots.css');
  assert.match(slots, /\.ps-slots-setup \.ps-setup-hero\s*\{[^}]*aspect-ratio: 16 \/ 9/);
  assert.match(slots, /#psLocal:has\(> \.ps-slots-setup\)\s*\{[^}]*overflow-y: auto/);
});
