const MoonSeats = (() => {
  const SEAT_ART_HEIGHT = [380, 393, 492, 403, 405, 383, 397, 399, 372];
  function guestArtScale(avatar) {
    const height = SEAT_ART_HEIGHT[avatar] ?? 397;
    return 398 / height;
  }
  function usesTwoRows(count, narrow) {
    return count >= 9 || (narrow && count >= 7);
  }
  function arcSeat(index, count, narrow, row, spread) {
    const t = count <= 1 ? 0.5 : index / (count - 1);
    const edge = Math.abs(t - 0.5) * 2;
    const curve = edge * edge;
    const far = narrow
      ? row === 'back'
        ? 50.2
        : row === 'front'
          ? 60.6
          : count <= 2
            ? 62.6
            : count <= 4
              ? 63.4
              : 63.2
      : row === 'back'
        ? 58.4
        : row === 'front'
          ? 66.3
          : count <= 2
            ? 68.8
            : count <= 4
              ? 69.4
              : 69.3;
    const drop = narrow
      ? row === 'single'
        ? count <= 2
          ? 0.5
          : 0.8
        : 0.6
      : row === 'single'
        ? count <= 2
          ? 0.5
          : count <= 4
            ? 0.7
            : 0.8
        : row === 'back'
          ? 0.5
          : 0.6;
    const scale = narrow
      ? row === 'back'
        ? 0.44
        : row === 'front'
          ? 0.48
          : count >= 8
            ? 0.46
            : count >= 6
              ? 0.56
              : count >= 4
                ? 0.72
                : 0.8
      : row === 'back'
        ? 0.62
        : row === 'front'
          ? 0.66
          : count >= 8
            ? 0.64
            : count >= 6
              ? 1.08
              : count >= 4
                ? 1.2
                : 1.22;
    return {
      left: 50 + (t - 0.5) * spread,
      top: far + curve * drop,
      scale,
      z: (row === 'back' ? 6 : 12) + Math.round(edge * 4) + index,
    };
  }
  function singleSpread(count, narrow) {
    if (narrow) {
      if (count <= 2) return 30;
      if (count <= 4) return 52;
      if (count <= 6) return 68;
      return 78;
    }
    if (count <= 2) return 18;
    if (count <= 4) return 26;
    if (count <= 6) return 32;
    if (count <= 8) return 54;
    return 62;
  }
  function seatPoint(index, total, narrow) {
    const count = Math.max(1, total);
    if (!usesTwoRows(count, narrow)) {
      return arcSeat(index, count, narrow, 'single', singleSpread(count, narrow));
    }
    const backCount = Math.ceil(count / 2);
    const frontCount = count - backCount;
    if (index < backCount) {
      const spread = narrow ? 70 : 44;
      return arcSeat(index, backCount, narrow, 'back', spread);
    }
    const spread = narrow ? 56 : 34;
    return arcSeat(index - backCount, frontCount, narrow, 'front', spread);
  }
  function handPoint(seat, narrow) {
    const farRow = seat.top < (narrow ? 56 : 62);
    const lift = farRow ? (narrow ? 3.4 : 3.8) : (narrow ? 8.8 : 10.2) * Math.max(seat.scale, 0.86);
    return {
      left: seat.left,
      top: seat.top - lift,
    };
  }
  return { seatPoint, handPoint, guestArtScale };
})();
