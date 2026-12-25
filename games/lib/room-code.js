const { randomInt } = require('node:crypto');

const capacity = 1_000_000;

// Start randomly, then probe each code at most once, including across 999999.
exports.allocateRoomCode = function (rooms, start = randomInt(capacity)) {
  for (let offset = 0; offset < capacity; offset++) {
    const code = String((start + offset) % capacity).padStart(6, '0');
    if (!rooms.has(code)) return code;
  }
  return null;
};
