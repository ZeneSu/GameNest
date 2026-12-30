const MoonSeats = (() => {
  const SEAT_ART_HEIGHT = [380, 393, 492, 403, 405, 383, 397, 399, 372];
  function guestArtScale(avatar) {
    const height = SEAT_ART_HEIGHT[avatar] ?? 397;
    return 398 / height;
  }
  function usesTwoRows(count, narrow) {
    return count >= 9 || (narrow && count >= 7);
  }
  function arcSeat(index, count, narrow, row, spread, middleGap = 0) {
    const t = count <= 1 ? 0.5 : index / (count - 1);
    const edge = Math.abs(t - 0.5) * 2;
    const back = row === 'back', front = row === 'front';
    // Seat feet follow a widened arc; two rows have independent depth so that
    // rear characters and names remain visible at crowded tables.
    const far = back ? (narrow ? 57 : 58.5) : front ? (narrow ? 75.5 : 77) : (narrow ? 63 : 66.5);
    const drop = back ? 1 : front ? 1.5 : (narrow ? 6 : 6.5);
    const scale = narrow
      ? back ? 0.54 : front ? 0.60 : count >= 6 ? 0.69 : count >= 4 ? 0.76 : 0.82
      : back ? 0.69 : front ? 0.85 : count >= 7 ? 0.9 : count >= 5 ? 1.10 : 1.2;
    let left = 50 + (t - 0.5) * spread;
    let gap = count <= 1 ? 56 : spread / (count - 1);
    if (middleGap && count > 1) {
      // Leave the central deck open and place the second row on the carpet.
      const leftCount = Math.ceil(count / 2), rightCount = count - leftCount;
      const halfSpan = (spread - middleGap) / 2;
      const isLeft = index < leftCount;
      const groupCount = isLeft ? leftCount : rightCount;
      const groupIndex = isLeft ? index : index - leftCount;
      const start = isLeft ? 50 - spread / 2 : 50 + middleGap / 2;
      left = start + (groupCount === 1 ? halfSpan / 2 : groupIndex * halfSpan / (groupCount - 1));
      gap = Math.min(middleGap, halfSpan / Math.max(1, Math.max(leftCount, rightCount) - 1));
    }
    return {
      left,
      top: far + edge * edge * drop,
      scale,
      // Width is capped by the nearest same-row seat gap. The renderer also
      // caps character height relative to the stage for short/landscape screens.
      maxWidth: Math.min(24, gap * 0.83),
      maxHeight: front && narrow ? 13 : back || front ? 15 : 36,
      row,
      z: (back ? 6 : 16) + Math.round(edge * 2),
    };
  }
  function singleSpread(count, narrow) {
    if (count <= 1) return 0;
    if (count === 2) return narrow ? 42 : 38;
    if (count === 3) return narrow ? 63 : 54;
    if (count === 4) return narrow ? 75 : 64;
    if (count <= 6) return 80;
    return 84;
  }
  function seatPoint(index, total, narrow) {
    const count = Math.max(1, total);
    if (!usesTwoRows(count, narrow)) {
      return arcSeat(index, count, narrow, 'single', singleSpread(count, narrow));
    }
    const backCount = Math.ceil(count / 2);
    const frontCount = count - backCount;
    if (index < backCount) {
      return arcSeat(index, backCount, narrow, 'back', backCount >= 6 ? 84 : 76);
    }
    return arcSeat(index - backCount, frontCount, narrow, 'front', frontCount >= 6 ? 84 : 76, 28);
  }
  function panSeatPoint(index, count) {
    const backCount = Math.ceil(count / 2), frontCount = count - backCount;
    const isBack = index < backCount;
    const point = arcSeat(isBack ? index : index - backCount, isBack ? backCount : frontCount,
      false, isBack ? 'back' : 'front', isBack ? 84 : 90, isBack ? 0 : 20);
    return { ...point, top: point.top + (isBack ? 1 : 7), scale: isBack ? .74 : .94,
      maxHeight: isBack ? 16 : 18.5 };
  }
  function handPoint(seat, narrow) {
    const lift = seat.row === 'back' ? (narrow ? 3.4 : 3.8) : (narrow ? 8.8 : 10.2) * Math.max(seat.scale, 0.86);
    return {
      left: seat.left,
      top: seat.top - lift,
    };
  }
  return { seatPoint, panSeatPoint, handPoint, guestArtScale };
})();
