'use strict';

// Expose only the five shared-screen reducers and their fixed public rule/card
// dependencies. Wrap their unchanged CommonJS sources as ordinary browser
// functions: no runtime evaluation, dynamic filesystem path or room data.
const fs = require('node:fs');
const path = require('node:path');

const modules = Object.freeze({
  permission: ['permission.js', {}],
  ledgeraffair: ['ledgeraffair.js', { './ledgeraffair-words': 'ledgeraffairWords' }],
  ledgeraffairWords: ['ledgeraffair-words.js', {}],
  redline: ['redline.js', { './lib/redline-words': 'redlineWords' }],
  redlineWords: ['lib/redline-words.js', {}],
  greenhat: ['greenhat.js', { './greenhat-cards': 'greenhatCards' }],
  greenhatCards: ['greenhat-cards.js', {}],
  mooncourt: ['mooncourt.js', { './lib/mooncourt-rules': 'mooncourtRules', './lib/mooncourt-deck': 'mooncourtDeck' }],
  mooncourtRules: ['lib/mooncourt-rules.js', {}],
  mooncourtDeck: ['lib/mooncourt-deck.js', {}],
});
const ids = ['mooncourt', 'permission', 'ledgeraffair', 'redline', 'greenhat'];
let bundle;

function browserRuntime(factories, aliases, games) {
  const cache = Object.create(null);
  const webCrypto = globalThis.crypto;
  // Node crypto.randomInt's compatible one-argument form, including the
  // reducers' 40-bit revision values and unbiased random picks.
  function randomInt(max) {
    if (!Number.isSafeInteger(max) || max < 1 || max >= 2 ** 48) throw new RangeError('Invalid random range');
    const range = 2 ** 48, limit = Math.floor(range / max) * max, words = new Uint32Array(2);
    let n;
    do {
      webCrypto.getRandomValues(words);
      n = (words[0] & 65535) * 2 ** 32 + words[1];
    } while (n >= limit);
    return n % max;
  }
  function randomUUID() {
    if (typeof webCrypto.randomUUID === 'function') return webCrypto.randomUUID();
    const bytes = webCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }
  const shared = {
    'node:crypto': { randomInt, randomUUID },
    '../public/js/party-mode': globalThis.PartyMode,
    '../public/js/party-deck': globalThis.PartyDeck,
  };
  function load(id) {
    if (!Object.hasOwn(factories, id)) throw new Error('Unknown local board module');
    if (cache[id]) return cache[id].exports;
    const module = cache[id] = { exports: {} };
    factories[id](module, name => {
      if (Object.hasOwn(shared, name)) return shared[name];
      if (!Object.hasOwn(aliases[id], name)) throw new Error('Unknown local board dependency');
      return load(aliases[id][name]);
    });
    return module.exports;
  }
  globalThis.GNBoardEngines = Object.freeze(Object.fromEntries(games.map(id => [id, load(id)])));
}

function build() {
  if (!bundle) {
    const sources = Object.entries(modules).map(([id, [file]]) =>
      JSON.stringify(id) + ':function(module, require) {\n' +
      fs.readFileSync(path.join(__dirname, '..', file), 'utf8') + '\n}');
    const aliases = Object.fromEntries(Object.entries(modules).map(([id, [, deps]]) => [id, deps]));
    bundle = '(' + browserRuntime.toString() + ')({' + sources.join(',\n') + '},' +
      JSON.stringify(aliases) + ',' + JSON.stringify(ids) + ');\n';
  }
  return bundle;
}

module.exports = { build };
