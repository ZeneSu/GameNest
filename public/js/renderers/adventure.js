(() => {
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const standalone = !!document.body?.dataset?.standalone;
  const room = standalone ? null : new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const local = room ? null : Adventure.createState();
  const saveKey = activeMode === 'couple' ? 'adventure.local.couple.v1' : 'adventure.local.v1';
  const levels = ['暧昧调情', '亲密升温', '尽兴放纵'];

  const TILE_KIND = {
    真心: 'truth', 挑战: 'dare', 事件: 'event', 捷径: 'shortcut', 陷阱: 'trap',
    追击: 'chase', 结盟: 'ally', 投票: 'vote', 岔路: 'fork', 终点: 'goal',
    点名: 'call', 传送: 'portal', 换位: 'swap', 宝箱: 'chest', 决斗: 'duel', 入口: 'entry', 抓捕: 'chase',
    飞跃: 'leap', 渡劫: 'gate', 结缘: 'bond', 心魔: 'hex', 转盘: 'wheel', 猜拳: 'rps', 护符: 'ward',
    定身: 'stun', 再掷: 'again', 云梯: 'ladder', 秘宝: 'relic', 盲盒: 'box', 幻境: 'dream', 撞机: 'chase', 斗法: 'duel',
    干扰: 'jam', 关卡: 'gate', 相会: 'bond', 藏身: 'hide', 搜捕: 'chase', 转运: 'fork', 雷区: 'mine', 均富: 'chest', 快车: 'again', 突袭: 'duel', 追捕: 'chase',
  };

  // One duotone family: a soft fill under a rounded stroke.
  const F = 'fill="currentColor" fill-opacity=".28"';
  const S = 'fill="currentColor" stroke="none"';
  function icon(d) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; }

  const TILE_ICONS = {
    真心: icon(`<path ${F} d="M12 20.2C6.2 16.3 3 13 3 9.1A4.6 4.6 0 0112 7.3a4.6 4.6 0 019 1.8c0 3.9-3.2 7.2-9 11.1z"/><path d="M7 9.2a2 2 0 011.6-1.9"/>`),
    挑战: icon(`<path ${F} d="M13.6 2.6L5.4 13.4h5.8l-1 8 8.4-11h-6z"/>`),
    事件: icon(`<path ${F} d="M11 3.5l2.1 5.9 5.9 2.1-5.9 2.1L11 19.5l-2.1-5.9L3 11.5l5.9-2.1z"/><path d="M19 3v3.5M17.2 4.8h3.6"/>`),
    捷径: icon('<path d="M4.5 6.5L10 12l-5.5 5.5M11.5 6.5L17 12l-5.5 5.5"/><path d="M20 7v10" opacity=".5"/>'),
    陷阱: icon(`<path ${F} d="M12 3.6l9 16H3z"/><path d="M12 10v4"/><circle ${S} cx="12" cy="16.7" r="1.1"/>`),
    追击: icon(`<circle ${F} cx="12" cy="12" r="7.2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle ${S} cx="12" cy="12" r="1.6"/>`),
    结盟: icon(`<circle ${F} cx="9" cy="12.5" r="5.2"/><circle ${F} cx="15" cy="12.5" r="5.2"/><path d="M12 3.2l1 1.6-1 1.4-1-1.4z"/>`),
    投票: icon(`<rect ${F} x="3.5" y="11" width="17" height="9" rx="2"/><path d="M8 11V4.5h8V11"/><path d="M10.2 7.8l1.3 1.3 2.4-2.5M7 15.5h10"/>`),
    岔路: icon('<path d="M12 21v-7.5L6 7M12 13.5L18 7"/><path d="M5.5 11V6.5H10M14 6.5h4.5V11"/>'),
    点名: icon(`<path ${F} d="M9 11.5V5a1.5 1.5 0 013 0v5.2l5.3 1.1a2 2 0 011.5 2.3l-1 5.6a2 2 0 01-2 1.6h-4.6a2 2 0 01-1.6-.8l-3.5-4.6a1.5 1.5 0 012.2-2l.7.7z"/>`),
    传送: icon(`<ellipse ${F} cx="12" cy="12" rx="6.5" ry="9.2"/><path d="M12 6.5c-2.2 1.6-2.8 3.6-2.8 5.5s.6 3.9 2.8 5.5M13.5 10a2.2 2.2 0 010 4"/>`),
    换位: icon('<path d="M4 8.5h15l-3.5-3.5M20 15.5H5L8.5 19"/>'),
    宝箱: icon(`<path ${F} d="M3.5 10.5a8.5 6 0 0117 0V19a1 1 0 01-1 1h-15a1 1 0 01-1-1z"/><path d="M3.5 12.5h17"/><rect ${S} x="10.6" y="11" width="2.8" height="4" rx=".8"/>`),
    决斗: icon('<path d="M4 4l10.5 10.5M20 4L9.5 14.5M4 4h3.5M4 4v3.5M20 4h-3.5M20 4v3.5"/><path d="M13 17l4-4M7 13l4 4M15.5 15.5L20 20M8.5 15.5L4 20"/>'),
    入口: icon(`<path ${F} d="M5.5 20.5V10a6.5 6.5 0 0113 0v10.5z"/><path d="M3 20.5h18M12 17v-6.5M9.3 13.2L12 10.5l2.7 2.7"/>`),
    终点: icon(`<path fill="currentColor" fill-opacity=".45" d="M3.5 17.5L2.5 7.5l5 4L12 4.5l4.5 7 5-4-1 10z"/><path d="M4 20.5h16"/>`),
    抓捕: icon(`<circle ${F} cx="10" cy="13" r="6.5"/><path d="M14.6 8.4L20 3M16.5 3H20v3.5"/><circle ${S} cx="10" cy="13" r="1.7"/>`),
    飞跃: icon(`<path ${F} d="M2.8 11.2L21 3.5l-5.6 17-4.2-6.3z"/><path d="M11.2 14.2L21 3.5M11.2 14.2v5l2.6-2.4"/>`),
    渡劫: icon(`<path ${F} d="M7 15.5a4 4 0 01-.4-8 5.3 5.3 0 0110.2-1.2A4.6 4.6 0 0117.5 15.5z"/><path d="M12.8 12.5l-2.3 4.5h3.4l-2.2 4.5"/>`),
    结缘: icon(`<path ${F} d="M12 17.5s-6.5-4-6.5-8.2a3.3 3.3 0 016.5-.9 3.3 3.3 0 016.5.9c0 4.2-6.5 8.2-6.5 8.2z"/><path d="M3 20.5c4.5-2.6 13.5-2.6 18 0"/>`),
    心魔: icon(`<path ${F} d="M5 3.8l3.2 4.2h7.6L19 3.8V12a7 7 0 01-14 0z"/><path d="M8.8 11.5l1.8 1M15.2 11.5l-1.8 1M9.5 16c1.6 1 3.4 1 5 0"/>`),
    转盘: icon(`<circle ${F} cx="12" cy="12" r="9"/><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><circle ${S} cx="12" cy="12" r="2.2"/>`),
    猜拳: icon(`<path ${F} d="M7 11V7a1.5 1.5 0 013 0v3-4a1.5 1.5 0 013 0v4-3a1.5 1.5 0 013 0v4-2a1.5 1.5 0 013 0v5a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a1.5 1.5 0 012.5-1.5L7 13z"/>`),
    护符: icon(`<path ${F} d="M12 2.8l7.8 3v5.8c0 4.8-3.7 8.1-7.8 9.6-4.1-1.5-7.8-4.8-7.8-9.6V5.8z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>`),
    定身: icon(`<rect ${F} x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 017.6 0v2.5M12 14.5v2.2"/>`),
    再掷: icon('<path d="M19.5 12a7.5 7.5 0 11-2.6-5.7"/><path d="M19.5 3.8v4.6h-4.6"/><circle ' + S + ' cx="12" cy="12" r="1.8"/>'),
    云梯: icon('<path d="M8 3v18M16 3v18M8 7.5h8M8 12h8M8 16.5h8"/>'),
    秘宝: icon(`<path ${F} d="M6.5 4h11l4 5.8L12 20.5 2.5 9.8z"/><path d="M2.5 9.8h19M9.3 4L7.5 9.8 12 20.5l4.5-10.7L14.7 4"/>`),
    盲盒: icon(`<rect ${F} x="4" y="10" width="16" height="10.5" rx="1.5"/><path d="M3 7h18v3H3zM12 7v13.5M12 7C9.5 2.8 5.8 4.2 8 7M12 7c2.5-4.2 6.2-2.8 4 0"/>`),
    幻境: icon('<path d="M12 12a2 2 0 112 2 4 4 0 11-4-4 6 6 0 116 6 8 8 0 11-8-8"/>'),
    撞机: icon('<path d="M12 2.5l2 6 6-2.5-3 5.5 4.5 3-6.5.5.5 6.5-3.5-5-3.5 5 .5-6.5-6.5-.5L7 11.5 4 6l6 2.5z" ' + F + '/>'),
    斗法: icon(`<path ${F} d="M12 2.5c1 4 5.5 6.2 5.5 11a5.5 5.5 0 01-11 0c0-2.5 1.3-4 2.5-5.2.2 1.8 1 2.8 2 3.2-.6-3.2 0-6.3 1-9z"/>`),
    干扰: icon('<path d="M2.5 12h4l2.2-6 4 12 2.3-6h6.5"/>'),
    关卡: icon(`<path ${F} d="M4 20.5V8.5l8-5 8 5v12z"/><path d="M9.5 20.5v-5.5a2.5 2.5 0 015 0v5.5M2.5 20.5h19"/>`),
    相会: icon(`<circle ${F} cx="8" cy="8" r="3"/><circle ${F} cx="16" cy="8" r="3"/><path d="M2.8 20c0-3.8 2.2-6 5.2-6 2 0 3.3 1 4 2.5.7-1.5 2-2.5 4-2.5 3 0 5.2 2.2 5.2 6"/>`),
    藏身: icon(`<path ${F} d="M19.8 14.3A8 8 0 019.7 4.2a8 8 0 1010.1 10.1z"/><path d="M17 4v3M15.5 5.5h3"/>`),
    搜捕: icon(`<circle ${F} cx="10.5" cy="10.5" r="6.3"/><path d="M20.5 20.5l-5.4-5.4M7.8 9.5a3 3 0 012-2"/>`),
    转运: icon(`<rect ${F} x="4" y="4" width="16" height="16" rx="3.5"/><circle ${S} cx="8.8" cy="8.8" r="1.3"/><circle ${S} cx="12" cy="12" r="1.3"/><circle ${S} cx="15.2" cy="15.2" r="1.3"/>`),
    雷区: icon(`<circle ${F} cx="10.5" cy="13.5" r="7"/><path d="M15.5 8.5l2.5-2.5M19 2.8l.4 2 2 .4M7.3 12.5a3.4 3.4 0 012-2.2"/>`),
    均富: icon(`<path d="M12 4v16M7.5 20h9M5 7.5h14"/><path ${F} d="M5 7.5l-2.8 6.5a3 3 0 005.6 0zM19 7.5l-2.8 6.5a3 3 0 005.6 0z"/>`),
    快车: icon(`<path ${F} d="M3.5 16.5v-4l2.3-5.3h12.4l2.3 5.3v4z"/><path d="M3.5 12.5h17"/><circle ${S} cx="7.8" cy="17.5" r="1.9"/><circle ${S} cx="16.2" cy="17.5" r="1.9"/>`),
    突袭: icon(`<path ${F} d="M20 4L9 15l-1.5-1.5L18.5 2.5zM20 4l1.5 1.5-11 11L9 15"/><path d="M5.5 11.5l7 7M8 16l-4 4"/>`),
    追捕: icon(`<path ${F} d="M12 20.2C6.2 16.3 3 13 3 9.1A4.6 4.6 0 0112 7.3a4.6 4.6 0 019 1.8c0 3.9-3.2 7.2-9 11.1z"/><path d="M12 7.3l-1.8 3.5 3 2-1.2 4"/>`),
  };

  // Original per-map artwork. Scenery sits behind the cells; emblems mark titles and goals.
  const star = (x, y, r, o = 0.8) => `<path d="M${x} ${y - r}l${r * 0.28} ${r * 0.72} ${r * 0.72} ${r * 0.28}-${r * 0.72} ${r * 0.28}-${r * 0.28} ${r * 0.72}-${r * 0.28}-${r * 0.72}-${r * 0.72}-${r * 0.28} ${r * 0.72}-${r * 0.28}z" opacity="${o}"/>`;
  const scatter = (n, seed, fn) => Array.from({ length: n }, (_, i) => {
    seed = (seed * 16807) % 2147483647; const x = seed % 700;
    seed = (seed * 16807) % 2147483647; const y = seed % 900;
    return fn(x, y, i);
  }).join('');
  const cloud = (x, y, s, o = 0.5) => `<path transform="translate(${x} ${y}) scale(${s})" opacity="${o}" d="M-60 20c-22 0-24-28-4-32 2-26 38-32 48-12 12-22 50-14 50 12 24 0 26 32 4 32z"/>`;
  const pine = (x, y, s, o = 0.35) => `<path transform="translate(${x} ${y}) scale(${s})" opacity="${o}" d="M0-60l22 32h-10l18 28h-12l20 30h-76l20-30h-12l18-28h-10z"/>`;
  const wave = (y, a, o) => `<path d="M-20 ${y}q45-${a} 90 0t90 0 90 0 90 0 90 0 90 0 90 0 90 0" fill="none" stroke="currentColor" stroke-width="3" opacity="${o}"/>`;
  const swirl = (x, y, s, o = 0.4) => `<path transform="translate(${x} ${y}) scale(${s})" opacity="${o}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" d="M-70 10h110a18 18 0 10-18-18M-40 26h70M-20-6a14 14 0 1120-12"/>`;

  const SCENES = {
    race: () => `<g fill="none" stroke="currentColor" stroke-width="2" opacity=".35">${[120, 200, 280, 360].map(r => `<circle cx="350" cy="450" r="${r}"/>`).join('')}</g>${scatter(40, 7, (x, y, i) => star(x, y, 4 + i % 4, 0.5))}`,
    portal: () => `${scatter(70, 11, (x, y, i) => i % 4 ? `<circle cx="${x}" cy="${y}" r="${1.5 + i % 3}" opacity=".55"/>` : star(x, y, 7, 0.6))}<g fill="none" stroke="currentColor" stroke-width="2" opacity=".3"><ellipse cx="350" cy="450" rx="330" ry="140" transform="rotate(-24 350 450)"/><ellipse cx="350" cy="450" rx="300" ry="110" transform="rotate(28 350 450)"/></g>`,
    hunt: () => `${[[150, 300, 1.2], [560, 290, 1.1], [160, 620, 1.3], [540, 640, 1.2], [350, 250, 0.9], [350, 660, 0.9], [240, 360, 0.7], [460, 560, 0.7]].map(([x, y, s]) => pine(x, y, s, 0.28)).join('')}<circle cx="350" cy="450" r="250" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 12" opacity=".4"/>`,
    treasure: () => `<g fill="none" stroke="currentColor" stroke-width="2.5" opacity=".3"><path d="M120 250c80-60 160 40 240-10s140-20 220 30M110 680c90 40 170-50 260-10s150 30 220-20"/><path d="M150 300c60 120-20 200 80 280s200-60 320 20" stroke-dasharray="10 12"/></g><g transform="translate(560 560)" opacity=".35"><circle r="46" fill="none" stroke="currentColor" stroke-width="3"/><path d="M0-58l10 48 48 10-48 10-10 48-10-48-48-10 48-10z"/></g>`,
    flight: () => `${cloud(180, 200, 1.4, 0.35)}${cloud(540, 260, 1.1, 0.3)}${cloud(170, 520, 1.2, 0.3)}${cloud(530, 640, 1.5, 0.35)}${cloud(300, 780, 1, 0.25)}<path d="M120 760C260 560 420 520 600 140" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="14 14" opacity=".35"/>`,
    realm: () => `<path d="M0 900V820l90-60 70 40 110-90 90 80 80-40 120 70 140-60v160z" opacity=".3"/><circle cx="600" cy="40" r="26" opacity=".35"/>${swirl(120, 36, 0.8, 0.4)}${swirl(560, 820, 1, 0.35)}`,
    maze: () => `<g fill="none" stroke="currentColor" stroke-width="2" opacity=".22">${Array.from({ length: 15 }, (_, r) => `<path d="M0 ${r * 60 + 90}h700"/>` + Array.from({ length: 7 }, (_, c) => `<path d="M${c * 110 + (r % 2) * 55} ${r * 60 + 90}v60"/>`).join('')).join('')}</g><g opacity=".3">${[60, 640].map(x => `<path d="M${x - 8} 60V20h16v40zM${x} 0c8 10 8 18 0 20-8-2-8-10 0-20z"/>`).join('')}</g>`,
    spiral: () => `<g opacity=".16">${Array.from({ length: 16 }, (_, i) => `<path transform="rotate(${i * 22.5} 350 450)" d="M350 450L330-100h40z"/>`).join('')}</g>${scatter(30, 5, (x, y, i) => star(x, y, 5 + i % 5, 0.45))}`,
    lanes: () => `<g opacity=".2">${Array.from({ length: 14 }, (_, i) => `<rect x="${i * 50}" y="${i % 2 ? 0 : 50}" width="50" height="50"/>`).join('')}</g>`,
    escape: () => `${scatter(60, 3, (x, y, i) => i % 5 ? `<circle cx="${x}" cy="${y}" r="${1.2 + i % 3}" opacity=".5"/>` : star(x, y, 6, 0.55))}<path d="M88 818V740l50-40 50 40v-30l40-30 40 30v50l60-60 60 60v-20l50-40 50 40v30l60-50 64 50v98z" opacity=".28"/>`,
    clash: () => `<g opacity=".25"><path d="M0 900v-70h30v-20h30v20h30v-20h30v90zM580 900v-90h30v20h30v-20h30v20h30v70z"/></g>`,
    swamp: () => `${wave(800, 14, 0.3)}${wave(840, 12, 0.25)}${wave(880, 10, 0.2)}<g opacity=".3">${[30, 60, 640, 670].map((x, i) => `<path d="M${x} 900V${810 + i % 2 * 20}" stroke="currentColor" stroke-width="4"/><rect x="${x - 6}" y="${790 + i % 2 * 20}" width="12" height="30" rx="6"/>`).join('')}</g>`,
  };

  const emblem = d => `<svg class="adv-emblem" viewBox="0 0 64 64" aria-hidden="true">${d}</svg>`;
  const EMBLEMS = {
    race: emblem(`<circle cx="32" cy="32" r="27" class="ef-a" style="stroke:var(--em-g)" stroke-width="3"/><circle cx="32" cy="32" r="17" fill="none" style="stroke:var(--em-w)" stroke-width="2" stroke-dasharray="4 4"/><path d="M32 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" class="ef-g"/>`),
    portal: emblem(`<ellipse cx="32" cy="32" rx="20" ry="28" class="ef-a" style="stroke:var(--em-g)" stroke-width="3"/><ellipse cx="32" cy="32" rx="13" ry="20" class="ef-b" opacity=".8"/><path d="M32 18c-8 2-9 14-1 16 7 1 9-8 3-9M32 46c8-1 9-9 4-11" fill="none" style="stroke:var(--em-w)" stroke-width="3" stroke-linecap="round"/>`),
    hunt: emblem(`<circle cx="32" cy="32" r="27" class="ef-b" style="stroke:var(--em-g)" stroke-width="3"/><path d="M32 10l12 18h-6l10 14H38v10H26V42H16l10-14h-6z" class="ef-w" opacity=".9"/><circle cx="32" cy="32" r="9" fill="none" style="stroke:var(--em-a)" stroke-width="3"/>`),
    treasure: emblem(`<path d="M8 14l16-6 16 6 16-6v42l-16 6-16-6-16 6z" class="ef-w" style="stroke:var(--em-g)" stroke-width="3" stroke-linejoin="round"/><path d="M24 8v42M40 14v42" style="stroke:var(--em-g)" stroke-width="1.5" opacity=".6"/><path d="M14 44c8-12 14 2 22-12s8-8 10-10" fill="none" style="stroke:var(--em-a)" stroke-width="2.5" stroke-dasharray="4 3"/><path d="M43 18l8 8M51 18l-8 8" style="stroke:var(--em-a)" stroke-width="3.5" stroke-linecap="round"/>`),
    coins: emblem(`<g class="ef-g" style="stroke:var(--em-l)" stroke-width="2"><ellipse cx="26" cy="50" rx="18" ry="7"/><ellipse cx="26" cy="42" rx="18" ry="7"/><ellipse cx="26" cy="34" rx="18" ry="7"/><circle cx="44" cy="22" r="13"/></g><circle cx="44" cy="22" r="7" fill="none" style="stroke:var(--em-l)" stroke-width="2" opacity=".5"/>`),
    flight: emblem(`<circle cx="32" cy="32" r="27" class="ef-a" style="stroke:var(--em-g)" stroke-width="3"/><path d="M32 10c2.5 0 3.5 4 3.5 8v8l15 9v4l-15-4v9l5 4v3l-8.5-2.5L23.5 51v-3l5-4v-9l-15 4v-4l15-9v-8c0-4 1-8 3.5-8z" class="ef-w"/>`),
    plane: emblem(`<path d="M10 42c-7 0-7-11 1-12 1-11 16-13 20-5 6-9 21-5 21 6 9 0 10 11 2 11z" class="ef-w" style="stroke:var(--em-a)" stroke-width="2.5"/><path d="M14 52h36" style="stroke:var(--em-g)" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round"/>`),
    realm: emblem(`<circle cx="44" cy="16" r="9" class="ef-g"/><path d="M4 54l16-28 9 13 10-20 21 35z" class="ef-a" style="stroke:var(--em-g)" stroke-width="2" stroke-linejoin="round"/><path d="M33 30l6-11 6 11-6-3z" class="ef-w"/><path d="M8 46h22M30 50h26" style="stroke:var(--em-w)" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>`),
    peak: emblem(`<path d="M32 6l5 16 16 2-12 10 4 17-13-9-13 9 4-17-12-10 16-2z" class="ef-g" style="stroke:var(--em-a)" stroke-width="2" stroke-linejoin="round"/><path d="M12 58c10-6 30-6 40 0" fill="none" style="stroke:var(--em-a)" stroke-width="3" stroke-linecap="round"/>`),
    maze: emblem(`<path d="M8 56V16h8v7h6v-7h7v7h6v-7h7v7h6v-7h8v40z" class="ef-a" style="stroke:var(--em-g)" stroke-width="2.5" stroke-linejoin="round"/><path d="M26 56V43a6 6 0 0112 0v13z" class="ef-l"/><path d="M16 30h5v7h-5zM43 30h5v7h-5z" class="ef-g"/>`),
    spiral: emblem(`<circle cx="32" cy="32" r="27" class="ef-g" style="stroke:var(--em-l)" stroke-width="2"/><path d="M32 32V5a27 27 0 0123.4 13.5zM32 32l23.4 13.5A27 27 0 0132 59zM32 32L8.6 45.5a27 27 0 010-27z" class="ef-a"/><circle cx="32" cy="32" r="27" fill="none" style="stroke:var(--em-w)" stroke-width="2"/><circle cx="32" cy="32" r="6" class="ef-l" style="stroke:var(--em-g)" stroke-width="2"/>`),
    lanes: emblem(`<path d="M12 58V8" style="stroke:var(--em-l)" stroke-width="3" stroke-linecap="round"/><path d="M14 10h38v26H14z" class="ef-w" style="stroke:var(--em-l)" stroke-width="2"/><path d="M14 10h9.5v8.7H14zM33 10h9.5v8.7H33zM23.5 18.7H33v8.7h-9.5zM42.5 18.7H52v8.7h-9.5zM14 27.4h9.5V36H14zM33 27.4h9.5V36H33z" class="ef-a"/>`),
    escape: emblem(`<circle cx="32" cy="32" r="27" class="ef-a" style="stroke:var(--em-g)" stroke-width="3"/><path d="M38 13a19 19 0 1010 32 16 16 0 01-10-32z" class="ef-g"/><circle cx="44" cy="22" r="2" class="ef-w"/><circle cx="49" cy="31" r="1.5" class="ef-w"/>`),
    clash: emblem(`<path d="M32 6l22 8v16c0 14-10 23-22 28C20 53 10 44 10 30V14z" class="ef-a" style="stroke:var(--em-g)" stroke-width="3" stroke-linejoin="round"/><path d="M32 8v48" style="stroke:var(--em-g)" stroke-width="2"/><path d="M20 20l24 24M44 20L20 44" style="stroke:var(--em-w)" stroke-width="4" stroke-linecap="round"/>`),
    swamp: emblem(`<ellipse cx="32" cy="48" rx="27" ry="10" class="ef-b" style="stroke:var(--em-g)" stroke-width="2"/><path d="M22 46V16M32 46V10M42 46V18" style="stroke:var(--em-l)" stroke-width="2.5"/><g class="ef-a"><rect x="19" y="12" width="6" height="12" rx="3"/><rect x="29" y="6" width="6" height="12" rx="3"/><rect x="39" y="14" width="6" height="12" rx="3"/></g><ellipse cx="46" cy="50" rx="7" ry="3" class="ef-w" opacity=".6"/>`),
  };
  EMBLEMS.wheel = EMBLEMS.spiral;
  const EXTRA_ART = { escape: { 1: 'runner', 2: 'hunter' }, flight: { 0: 'plane', 1: 'crash' } };
  EMBLEMS.runner = emblem(`<path d="M32 54C16 43 8 34 8 23a12 12 0 0124-4 12 12 0 0124 4c0 11-8 20-24 31z" class="ef-a" style="stroke:var(--em-g)" stroke-width="3"/><path d="M18 22a6 6 0 016-5" fill="none" style="stroke:var(--em-w)" stroke-width="3" stroke-linecap="round"/>`);
  EMBLEMS.hunter = emblem(`<circle cx="27" cy="27" r="17" class="ef-b" style="stroke:var(--em-g)" stroke-width="4"/><path d="M40 40l15 15" style="stroke:var(--em-g)" stroke-width="7" stroke-linecap="round"/><path d="M18 24a10 10 0 018-7" fill="none" style="stroke:var(--em-w)" stroke-width="3" stroke-linecap="round"/>`);
  EMBLEMS.crash = emblem(`<path d="M32 6l6 15 15-6-7 14 12 8-16 1 2 16-12-11-12 11 2-16-16-1 12-8-7-14 15 6z" class="ef-b" style="stroke:var(--em-g)" stroke-width="2.5" stroke-linejoin="round"/>`);
  const scenery = {};
  const sceneOf = id => scenery[id] || (scenery[id] = `<svg class="adv-scene" viewBox="0 0 700 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${(SCENES[id] || SCENES.race)()}</svg>`);

  const DIE_ICON = '<svg class="adv-roll-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/></svg>';

  const DIE_PIPS = {
    1: [5],
    2: [1, 9],
    3: [1, 5, 9],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
  };

  const MODES = Adventure.MODES;
  const RELATIONS = { couple: '情侣互动', affair: '偷情时刻', tease: '撩拨丈夫', rivalry: '对手挑衅', watch: '丈夫观战', yield: '拱手相让', swap: '交换搭档', home: '回望伴侣', same: '同性联手', party: '聚会互动', pairup: '聚会配对', show: '全场表演', duo: '情侣事件', trio: '三人事件', quad: '交换事件', crowd: '全场事件' };
  let playDraft = 'couple';
  const nameDrafts = [];
  const homeName = local ? window.GNSession?.readPlayerName() : '';
  const draftName = (i, role) => nameDrafts[i] ?? (i === 0 && homeName ? homeName : role);
  let roomDraft = null;

  function nameInput(i, value, fallback) {
    return `<input class="adv-name" aria-label="玩家${i + 1}昵称" data-name-seat="${i}" autocomplete="off" placeholder="${escape(fallback)}" value="${escape(value)}">`;
  }

  function counts() {
    const party = playDraft === 'party';
    const opts = (activeMode === 'couple' ? [['2', 'couple']] : [['2', 'couple'], ['3', 'trio'], ['4', 'quad'], ['party', 'party']]).map(([v, id]) =>
      `<option value="${v}"${id === playDraft ? ' selected' : ''}>${MODES[id].name} · ${id === 'party' ? MODES.party.min + '–' + MODES.party.max : v} 人</option>`).join('');
    const size = party ? `<label class="adv-field"><span>人数</span><select id="party-count">${Array.from({ length: MODES.party.max - MODES.party.min + 1 }, (_, i) => MODES.party.min + i).map(n =>
      `<option value="${n}"${n === targetCount ? ' selected' : ''}>${n} 人</option>`).join('')}</select></label>` : '';
    const fields = local ? Adventure.seatsFor(targetCount, playDraft).map(([role], i) => {
      const value = draftName(i, role);
      return `<label class="adv-roster-row">${badge(i)}${nameInput(i, value, role)}</label>`;
    }).join('') : '';
    return `<label class="adv-field"><span>玩法</span><select id="count">${opts}</select></label>${size}
      <div class="adv-mode-info"><p>${mapDraft === 'clash' ? Adventure.clashTeamText(targetCount, playDraft) : MODES[playDraft].blurb}</p></div>${fields}`;
  }

  let seat = 0;
  let roster = [];
  let spectators = 0;
  let view = local;
  let inPersonalRoom = false;
  const personalRoomKey = 'adventure-personal-room-' + room;
  let personalRoomMarker = null;
  // A finished result has a stable revision; the room advances its revision
  // when the host starts another game. Bind the preference to the resumed seat too.
  function resultMarker(token) { return JSON.stringify([token, view.revision]); }
  function setPersonalRoom(open, token) {
    inPersonalRoom = open;
    personalRoomMarker = open ? resultMarker(token) : null;
    try {
      if (open) sessionStorage.setItem(personalRoomKey, personalRoomMarker);
      else sessionStorage.removeItem(personalRoomKey);
    } catch {}
  }
  function restorePersonalRoom(token) {
    if (view.phase !== 'finished') return setPersonalRoom(false);
    const marker = resultMarker(token);
    try {
      if (sessionStorage.getItem(personalRoomKey) === marker) personalRoomMarker = marker;
    } catch {}
    if (personalRoomMarker === marker) inPersonalRoom = true;
    else setPersonalRoom(false);
  }
  let socket;
  let revealed = false;
  let positions = [];
  const animations = new Set();
  let pendingMove = null;
  const isHost = () => roster.some(p => p.index === seat && p.isHost);
  let targetCount = 2;
  let levelDraft = 1;
  let mapDraft = Adventure.DEFAULT_MAP;
  let M = Adventure.mapOf(null);
  let rulesFor = null;
  let retryTimer = null;
  let hasJoinedOnce = false;
  let lastRevision = null;
  let lastDieFace = 6;
  let rollingDie = false;
  let taskMinimized = false;
  let noticeOpen = false;
  let showWheel = false;
  let lastRolls = null;
  let lastStep = null;

  function escape(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function button(action, title, disabled = false, secondary = false, extraClass = '') {
    const cls = ['adv-btn', secondary ? 'secondary adv-btn-secondary' : 'adv-btn-gold', extraClass].filter(Boolean).join(' ');
    return `<button type="button" data-action="${action}" class="${cls}" ${disabled ? 'disabled' : ''}>${title}</button>`;
  }

  function badge(index, active = false, role = '', extraClass = '') {
    const cls = ['adv-badge', active ? 'is-active' : '', extraClass].filter(Boolean).join(' ');
    const label = role ? ` title="${escape(role)}"` : '';
    return `<span class="${cls}" data-seat="${index}"${label}>${index + 1}</span>`;
  }

  function renderDie(face, rolling) {
    const valid = face >= 1 && face <= 6 ? face : 6;
    const activePips = new Set(DIE_PIPS[valid]);
    let cells = '';
    for (let i = 1; i <= 9; i++) {
      cells += activePips.has(i) ? '<i></i>' : '<span></span>';
    }
    return `<div class="adv-die${rolling ? ' is-rolling' : ''}" data-face="${valid}" aria-label="骰子 ${valid} 点">${cells}</div>`;
  }

  function syncRollTracking() {
    if (lastRevision !== null && view.revision !== lastRevision) {
      const sameVote = view.step === 'vote' && lastStep === 'vote';
      if (!sameVote) taskMinimized = false;
      noticeOpen = false;
      showWheel = view.wheel != null;
      rollingDie = Number.isInteger(view.rolls) && lastRolls !== null && view.rolls > lastRolls;
    }
    if (Number.isInteger(view.lastDie)) lastDieFace = view.lastDie;
    if (view.phase === 'lobby' || view.phase === 'setup') {
      lastDieFace = 6;
      rollingDie = false;
      taskMinimized = false;
    }
    lastRevision = view.revision;
    lastRolls = view.rolls ?? 0;
    lastStep = view.step;
  }

  function lobby() {
    if (local) {
      return `<section class="adv-card adv-lobby">
        <div class="adv-hero" aria-hidden="true">${['race', 'treasure', 'flight', 'escape', 'maze'].map(id => `<span data-theme-map="${id}">${EMBLEMS[id]}</span>`).join('')}</div>
        <h1>${standalone ? '冒险棋' : '同屏冒险棋'}</h1>
        <p>18+ · ${Adventure.maps.length} 张地图，${Adventure.maps.length} 种玩法。竞速、飞航、渡劫、夺宝、追逃、攻城……每回合都会${activeMode === 'couple' ? '影响对方' : '牵连他人'}。</p>
        ${counts()}
        ${button('setup', '分配角色')}
      </section>`;
    }
    const me = roster.find(p => p.index === seat);
    const list = roster.map(p => {
      const label = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me?.isHost && !p.connected && p !== me
        ? `<button type="button" class="secondary" data-action="remove" data-seat="${p.index}">移除</button>` : '';
      const editor = p === me ? `<div class="adv-roster-row">${nameInput(seat, roomDraft ?? p.name, '使用座位默认名')}${button('rename', '保存昵称', false, true)}</div>` : '';
      return `<div class="adv-roster-row"><span>${PartyUI.avatar(p.index, p.name, roster)} ${p.index + 1} 号 · ${escape(p.name)} · ${label}${p === me ? ' · 我' : ''}${p.connected ? '' : ' · 离线'}</span>${remove}</div>${editor}`;
    }).join('');
    const controls = me?.isHost
      ? counts() + button('start', '分配角色', roster.length !== targetCount || roster.some(p => !p.connected || (!p.ready && !p.isHost)))
      : `<p>本局 ${MODES[playDraft].name} · ${targetCount} 人</p>` + button('ready', me?.ready ? '取消准备' : '准备', !me);
    return `<section class="adv-card">
      <h1>房间 ${escape(room)} · ${PartyUI.range('adventure')}</h1>
      <p>邀请朋友在大厅输入房号加入 · 仅限 18+</p>
      ${list}
      ${controls}
    </section>`;
  }

  // Spreads the lanes in play across the whole board.
  function boxOf(cell, map = M) {
    if (map !== M || map.mode !== 'lanes' || cell.home == null || !['playing', 'finished'].includes(view.phase)) return cell.box;
    const w = 700 / Math.min(4, view.players.length);
    const half = (w - 12) / 2;
    return [cell.home * w + 6 + cell.side * half, cell.box[1], half, cell.box[3]];
  }

  function centerOf(id, map = M) {
    const cell = map.cellAt(id);
    if (map.layout === 'ring') {
      if (cell.ring === 'outer') return [(cell.col - 0.5) * 87.5, (cell.row - 0.5) * 900 / 11];
      if (cell.ring === 'goal') return [350, 450];
      return [97 + (cell.col - 0.5) * 506 / 5, 92 + (cell.row - 0.5) * 716 / 5];
    }
    const [x, y, w, h] = boxOf(cell, map);
    return [x + w / 2, y + h / 2];
  }

  function miniMap(map) {
    const dots = map.cells.map(cell => {
      const [x, y] = centerOf(cell.id, map);
      const w = cell.box ? cell.box[2] - 20 : cell.ring === 'goal' ? 280 : cell.ring === 'inner' ? 82 : 68;
      const h = cell.box ? cell.box[3] - 20 : cell.ring === 'goal' ? 400 : cell.ring === 'inner' ? 122 : 62;
      const tone = cell.ring === 'goal' ? 'goal' : cell.type === '传送' || cell.vaultDoor || cell.type === '渡劫' || cell.type === '秘宝' || cell.type === '飞跃' ? 'mark' : cell.home != null && (map.homes || map.paths) ? 'h' + cell.home : cell.ring === 'inner' ? 'l' + (cell.lane % 2 ? 1 : 2) : 'o';
      return `<rect class="mini-${tone}" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="18"/>`;
    }).join('');
    return `<span class="adv-mini-wrap"><svg class="adv-mini" viewBox="0 0 700 900" aria-hidden="true">${dots}</svg>${EMBLEMS[map.id]}</span>`;
  }

  function setup() {
    const mode = MODES[view.play] || MODES.couple;
    const modeLine = `<p class="adv-mode-line"><b>${mode.name}</b> · ${view.players.map(p => escape(p.name)).join('、')}</p>`;
    if (room && !isHost()) return `<section class="adv-card"><h2>等待开局</h2>${modeLine}<p>${view.players[seat] ? '你是' + escape(view.players[seat].name) + '。' : ''}等待房主选择地图和强度…</p></section>`;
    const chosen = Adventure.maps.find(m => m.id === mapDraft) || Adventure.maps[0];
    const picks = Adventure.maps.map(m => `<button type="button" class="adv-map-pick secondary${m.id === chosen.id ? ' is-picked' : ''}" data-action="pick-map" data-map="${m.id}" aria-pressed="${m.id === chosen.id}">
        ${miniMap(m)}<span class="adv-map-copy"><b>${m.name}</b><small>${m.tagline}</small></span>
      </button>`).join('');
    return `<section class="adv-card adv-setup">
      <h1>选择地图和强度</h1>
      ${modeLine}
      <div class="adv-map-picks" role="group" aria-label="地图">${picks}</div>
      <p class="adv-map-blurb">${chosen.blurb}${chosen.mode === 'clash' ? ' ' + Adventure.clashTeamText(view.players.length, view.play, view.players) : ''}</p>
      <label class="adv-field"><span>强度</span><select id="level">${levels.slice(0, view.maxLevel ?? 3).map((title, i) =>
        `<option value="${i + 1}"${levelDraft === i + 1 ? ' selected' : ''}>L${i + 1} · ${title}</option>`
      ).join('')}</select></label>
      ${button('level', '进入' + chosen.name)}
      <p class="adv-setup-hint">确认后直接开局，仅抽取所选等级的卡牌。每张任务都可以由执行者和被牵连的人跳过。</p>
    </section>`;
  }

  const cellOf = id => M.cellAt(id);
  const winnerName = () => {
    const winner = view.players[view.winner];
    if (!winner) return '';
    if (view.winners && view.winners.length > 1) return [view.winner, ...view.winners.filter(i => i !== view.winner)].map(i => escape(view.players[i].name)).join(' &amp; ');
    const partner = view.partner != null ? view.players[view.partner] : null;
    return escape(winner.name) + (partner ? ' &amp; ' + escape(partner.name) : '');
  };

  const solo = () => M.solo - Math.max(0, view.players.length - 4);
  function statOf(p, compact) {
    if (p.position === M.goal) return '终点';
    if (M.mode === 'maze') return (p.relics || []).length + (compact ? '宝' : '/' + M.need + '宝');
    if (M.mode === 'flight') {
      if (!p.position) return '机库';
      const c = cellOf(p.position);
      return c.ring === 'inner' ? '跑道' + c.depth : Math.min(p.distance, M.loop) + (compact ? '格' : '/' + M.loop);
    }
    if (M.mode === 'escape') {
      if (p.team === 0) return '♥' + p.hearts + (compact ? '' : '·' + (cellOf(p.position)?.ring === 'inner' ? '密道' + cellOf(p.position).depth : Math.min(p.distance, M.loop - 1) + '/' + (M.loop - 1)));
      return compact ? '追' + p.marks : '追者·' + p.marks + '捕';
    }
    if (M.mode === 'clash') {
      const d = !p.position ? 0 : p.team === 1 ? M.length + 1 - p.position : p.position;
      return d + (compact ? '格' : '/' + M.length);
    }
    if (M.mode === 'realm') {
      const c = cellOf(p.position);
      return c ? M.stages[c.stage].name : '起点';
    }
    if (M.coins) return compact ? `${p.coins}币` : `${p.coins}/${solo()}币`;
    if (M.homes) {
      const cell = cellOf(p.position);
      const where = cell?.ring === 'inner' ? '通道' + cell.depth : Math.min(p.distance, M.loop) + (compact ? '格' : '/' + M.loop);
      return compact ? where : `${where}·${p.marks}印`;
    }
    return Math.floor(M.progressOf(p.position)) + (compact ? '格' : '/' + M.length);
  }

  function chipButton(action, seatIndex, attrs, note = false) {
    const p = view.players[seatIndex];
    const detail = note ? `<small class="adv-pick-note">${statOf(p, false)}</small>` : '';
    return `<button type="button" class="adv-pick" data-action="${action}" ${attrs}>${badge(seatIndex, false, p.name)}<span>${escape(p.name)}</span>${detail}</button>`;
  }

  function renderHud() {
    const count = view.players.length;
    const chips = view.players.map((p, index) => {
      const active = view.phase === 'playing' && view.currentPlayer === index;
      const isWinner = view.phase === 'finished' && (view.winner === index || view.partner === index || !!view.winners?.includes(index));
      const meTag = room && seat === index ? '·我' : '';
      const allyTag = p.ally != null ? `${M.mode === 'realm' ? '侣' : '盟'}${p.ally + 1}` : '';
      const status = [p.team != null ? (M.mode === 'escape' ? (p.team ? '追' : '逃') : (p.team ? 'B队' : 'A队')) : '', p.rush ? '车' : '', p.demon ? '魔' : '', p.shield ? '盾' : '', p.stun ? '停' : '', p.double ? '倍' : '', p.shards ? '碎' + p.shards : ''].filter(Boolean).join('');
      const ready = view.phase === 'playing' && ((!!M.coins && Adventure.doorOpen(view, index)) || (M.mode === 'maze' && (p.relics || []).length >= M.need));
      const linked = view.phase === 'playing' && view.link === index && view.step === 'card' && view.tile !== '事件';
      return `<div class="adv-player-chip${active || isWinner ? ' is-active' : ''}${linked ? ' is-linked' : ''}${ready ? ' is-ready' : ''}" data-seat="${index}">
        ${p.ally != null ? `<span class="adv-ally-tag" title="盟友 ${p.ally + 1} 号">${allyTag}</span>` : ''}${M.homes && count >= 3 && p.marks ? `<span class="adv-ally-tag adv-mark-tag" title="猎印">印${p.marks}</span>` : ''}${status ? `<span class="adv-ally-tag adv-status-tag${p.ally != null ? ' is-low' : ''}">${status}</span>` : ''}${badge(index, active || isWinner, p.name)}
        <div class="adv-player-meta">
          <span class="adv-player-name">${escape(p.name)}${meTag}</span>
          <span class="adv-player-stats">${statOf(p, count >= 3)}·${p.score}分</span>
        </div>
      </div>`;
    }).join('');
    const cols = count > 4 ? Math.ceil(count / 2) : count;
    return `<section class="adv-hud${count >= 3 ? ' is-compact' : ''}${count > 4 ? ' is-crowd' : ''}" style="--adv-players:${cols}" aria-label="玩家状态">${chips}</section>`;
  }

  function headingOf(id) {
    const [x1, y1] = centerOf(id);
    const [x2, y2] = centerOf(cellOf(id).next);
    return Math.round(Math.atan2(x2 - x1, y1 - y2) * 180 / Math.PI);
  }

  function routeOptions() {
    return view.phase === 'playing' && view.step === 'choice' && view.choice?.kind === 'route' ? view.choice.options : [];
  }

  function ownerOf(cell) {
    if (M.paths && cell.home != null) return cell.home < view.players.length ? cell.home : -1;
    if (!M.homes || cell.home == null) return null;
    return view.players.findIndex(p => p.home === cell.home);
  }

  const pct = (v, total) => (v / total * 100).toFixed(3) + '%';
  const spot = ([x, y, w, h]) => `left:${pct(x, 700)};top:${pct(y, 900)};width:${pct(w, 700)};height:${pct(h, 900)}`;

  function hintOf(cell) {
    const t = cell.type, gain = 1 + (cell.bonus || 0) + (M.reward || 0);
    if (cell.portal) return (cell.portal > cell.id ? '前跳' : '倒回') + cell.portalKey;
    if (cell.ladder) return '跳' + cell.portalKey;
    const stake = view.stakes?.[cell.id];
    if (stake != null) return (stake + 1) + '号押';
    const own = { 飞跃: '进跑道', 渡劫: '3点过', 结缘: '双升', 心魔: '可转嫁', 转盘: '转一次', 猜拳: M.mode === 'maze' ? '抢秘宝' : '比输赢', 护符: '挡一次', 定身: '停一轮', 再掷: '再一次', 秘宝: '收集', 盲盒: '三选一', 幻境: '绕一圈' }[t];
    if (own) return own;
    const more = { 干扰: '对手−2', 关卡: '3点过', 相会: '必停·同进', 藏身: '逃者藏', 搜捕: '追者扑', 转运: '掷骰定路', 雷区: '可甩雷', 均富: '平分', 快车: '下次+3', 突袭: '对手−3' }[t];
    if (more) return more;
    if (M.mode === 'escape' && cell.id === M.door) return '密道口';
    if (t === '追击') {
      const chase = Adventure.chaseSpec(M, cell);
      if (chase.kind === 'maze') return '宝印';
      if (chase.kind === 'coins') return '抢' + chase.steal + '币';
      return '+' + chase.self + '格';
    }
    if (M.mode === 'escape' && !['事件', '陷阱', '挑战', '追击'].includes(t)) return '+' + gain + '格';
    if (cell.milestone) return '抢先';
    if (M.mode === 'maze' && t !== '事件') return '宝印';
    if (cell.vaultDoor) return '宝库门';
    if (cell.fork) return M.coins ? '选险道' : '进内圈';
    if (t === '入口') return ownerOf(cell) === -1 ? '空位' : '出发';
    if (t === '事件') return '全员2分';
    if (t === '投票') return '拦截';
    if (t === '结盟') return { party: '配对', couple: '同心', trio: '结伴', quad: '换伴' }[view.play] || '结伴';
    if (t === '换位') return '互换';
    if (M.coins) {
      if (t === '宝箱') return '+2币';
      if (t === '陷阱') return '−1币';
      if (t === '挑战') return '抢1币';
      if (t === '决斗') return '抢2币';
      return '+1币';
    }
    if (t === '捷径') return '+2格';
    if (t === '陷阱') return '−' + (cell.ring === 'inner' ? 3 : 2) + '格';
    return '+' + gain + '格';
  }

  function renderCell(cell, byPos) {
    const pos = cell.id;
    const type = cell.type;
    const kind = TILE_KIND[type];
    const occupants = byPos.get(pos) || [];
    const activePos = view.phase === 'playing' ? view.players[view.currentPlayer]?.position : null;
    const route = seat === view.currentPlayer ? routeOptions().find(o => o.landing === pos) : null;
    const owner = ownerOf(cell);
    const tokensHtml = occupants.length
      ? `<span class="adv-cell-tokens${occupants.length > 1 ? ' is-multi' : ''}">${occupants.map(({ p, index }) =>
          badge(index, view.phase === 'playing' && view.currentPlayer === index, p.name, 'adv-token' + (p.ally != null ? ' is-allied' : ''))
        ).join('')}</span>`
      : '';
    const cls = ['adv-cell', occupants.length ? 'has-tokens' : '', activePos === pos ? 'is-current-cell' : '', route ? 'is-landing' : '', owner === -1 ? 'is-idle-lane' : ''].filter(Boolean).join(' ');
    const pick = route ? ` data-action="choose" data-option="${route.id}" data-route="${route.id}" role="button" tabindex="0"` : '';
    const area = M.layout === 'ring' ? (cell.ring === 'outer' ? '外圈' : '内圈') : M.name;
    const home = owner != null && owner >= 0 ? ` data-owner="${owner}"` : '';
    const key = cell.portalKey || cell.exitKey;
    const portal = key ? ` data-portal="${key}"${cell.exitKey ? ' data-exit="1"' : ''}` : '';
    const door = cell.vaultDoor || (M.mode === 'escape' && cell.id === M.door) ? ' data-door="1"' : '';
    let num = cell.label;
    let title = `${area} ${cell.label} 号格 · ${type}`;
    if (cell.portalKey) { num = cell.portalKey; title = `${cell.ladder ? '云梯' : '传送入口'} ${cell.portalKey}`; }
    if (cell.exitKey) { num = cell.exitKey; title += ` · 传送出口 ${cell.exitKey}`; }
    if (type === '入口' && owner >= 0) { num = owner + 1; title = (owner + 1) + ' 号的入口'; }
    if (cell.vaultDoor) title += ' · 库门';
    const dir = M.layout === 'free' || cell.ring === 'inner' ? ';--dir:' + headingOf(pos) + 'deg' : '';
    const arrow = M.layout === 'free' && M.mode !== 'maze' && M.mode !== 'clash' && cell.type !== '相会' && (pos === 1 || pos % 3 === 0) && !key && cell.next !== M.goal ? ' is-arrow' : '';
    const pad = M.pads ? view.players.findIndex(p => M.pads[p.home] === pos) : M.mode === 'clash' && pos === M.length ? 1 : -1;
    const padAttr = pad >= 0 ? ` data-pad="${pad}"` : '';
    const stakeOwner = view.stakes?.[pos];
    const stakeAttr = stakeOwner != null ? ` data-stake="${stakeOwner}"` : '';
    const body = `<span class="adv-cell-num">${num}</span>
      <span class="adv-cell-icon" aria-hidden="true">${TILE_ICONS[type]}</span>
      <span class="adv-cell-name" aria-hidden="true">${type}</span>
      <span class="adv-cell-hint" aria-hidden="true">${hintOf(cell)}</span>
      ${tokensHtml}`;
    return `<div class="${cls}${arrow}" data-pos="${pos}" data-kind="${kind}" data-ring="${cell.ring}"${cell.lane ? ` data-lane="${cell.lane}"` : ''}${home}${portal}${door}${padAttr}${stakeAttr} style="${cell.box ? spot(boxOf(cell)) : `grid-area:${cell.row}/${cell.col}`}${dir}" title="${title}" aria-label="${title}"${pick}>
      ${body}
    </div>`;
  }

  function renderLinks() {
    let lines = '';
    if (M.layout === 'ring') {
      lines = M.branches.map((br, i) => [[br.gate, br.entry], [br.last, br.exit]].map(([from, to]) => {
        // A short bold arrow across the seam between the two rings.
        const [ax, ay] = centerOf(from);
        const [bx, by] = centerOf(to);
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        const x1 = (mx - ux * 22).toFixed(1), y1 = (my - uy * 22).toFixed(1);
        const x2 = (mx + ux * 22).toFixed(1), y2 = (my + uy * 22).toFixed(1);
        const head = s => `${(x2 - ux * 14 - s * uy * 12).toFixed(1)} ${(y2 - uy * 14 + s * ux * 12).toFixed(1)}`;
        return `<line class="adv-bridge" data-lane="${i + 1}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><path class="adv-bridge-core" data-lane="${i + 1}" d="M${x1} ${y1}L${x2} ${y2}M${head(1)}L${x2} ${y2}L${head(-1)}"/>`;
      }).join('')).join('');
    }
    return `<svg class="adv-links" viewBox="0 0 700 900" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`;
  }

  // The route drawn behind the cells so turns and side roads read at a glance.
  function renderTrack() {
    const seg = [];
    const line = (a, b, cls = '', extra = '') => {
      const [x1, y1] = centerOf(a);
      const [x2, y2] = centerOf(b);
      seg.push(`<line class="adv-track ${cls}" ${extra} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    };
    for (const c of M.cells) {
      if (c.ring === 'goal') continue;
      if (c.ways) {
        for (const w of c.ways) if (w > c.id) line(c.id, w, 'is-hall');
        if (M.towers.includes(c.id)) line(c.id, M.goal, 'is-door');
        continue;
      }
      if (c.dream && c.next !== M.goal && !cellOf(c.next).dream) continue;
      if (M.paths) {
        if (c.home != null) {
          if (c.home < view.players.length) line(c.id, c.next, '', `data-owner="${c.home}"`);
          continue;
        }
        if (c.type === '相会') continue;
      }
      if (M.mode === 'clash' && c.next === M.goal) continue;
      const owner = c.ring === 'inner' ? ownerOf(c) : null;
      if (owner === -1) continue;
      if (c.next !== M.goal || !M.coins) {
        line(c.id, c.next, c.next === M.goal ? 'is-end' : '', owner != null ? `data-owner="${owner}"` : c.ring === 'inner' ? `data-lane="${c.lane}"` : '');
      }
      if (c.fork) line(c.id, c.fork);
      if (c.vaultDoor) line(c.id, M.goal, 'is-door');
      if (c.type === '入口') {
        const home = M.homes[c.home];
        const owner = ownerOf(c);
        if (owner >= 0) line(c.id, home.entry, 'is-home', `data-owner="${owner}"`);
      }
    }
    if (M.mode === 'escape') line(M.door, M.hideout, 'is-door');
    if (M.paths) {
      const n = Math.min(4, view.players.length), w = 700 / n;
      for (let i = 0; i < n; i++) seg.unshift(`<rect x="${i * w}" y="198" width="${w}" height="702" style="fill:var(--adv-seat-${i})"/>`);
    }
    return `<svg class="adv-links" viewBox="0 0 700 900" preserveAspectRatio="none" aria-hidden="true">${seg.join('')}</svg>`;
  }

  function renderPortalTrace() {
    if (!M.links.length || view.phase !== 'playing') return '';
    const here = cellOf(view.players[view.currentPlayer]?.position);
    if (!here?.portalKey) return '';
    const [x1, y1] = centerOf(here.id);
    const [x2, y2] = centerOf(here.portal || here.ladder);
    return `<svg class="adv-links adv-trace" viewBox="0 0 700 900" preserveAspectRatio="none" aria-hidden="true"><line class="adv-bridge" data-portal="${here.portalKey}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/></svg>`;
  }

  function renderDecor(d) {
    const title = d.title ? `<b class="adv-board-title">${d.title}</b>` : '';
    const note = d.title === d.text ? '' : `<span>${d.text}</span>`;
    const extra = EXTRA_ART[M.id]?.[M.decor.indexOf(d)];
    const key = d.art || (d.title ? M.id : extra || '');
    const art = key ? `<i class="adv-art adv-art-${key}">${EMBLEMS[key] || EMBLEMS[M.id]}</i>` : '';
    return `<div class="adv-decor" data-zone="${d.zone || 0}" style="${spot(d.box)}" aria-hidden="true">${art}<em>${title}${note}</em></div>`;
  }

  function renderBoard() {
    const byPos = new Map();
    const atStart = [];
    view.players.forEach((p, index) => {
      if (!p.position) atStart.push({ p, index });
      else {
        if (!byPos.has(p.position)) byPos.set(p.position, []);
        byPos.get(p.position).push({ p, index });
      }
    });
    const goal = cellOf(M.goal);
    const crowned = byPos.get(goal.id) || [];
    const startDock = atStart.length
      ? `<div class="adv-start-dock" aria-label="起点等待区"><span class="adv-start-label">${M.mode === 'flight' ? '机库' : '起点'}</span>${atStart.map(({ p, index }) =>
          badge(index, view.phase === 'playing' && view.currentPlayer === index, p.name, 'adv-token')
        ).join('')}</div>`
      : '';
    const route = seat === view.currentPlayer ? routeOptions().find(o => o.landing === goal.id) : null;
    const area = goal.box ? spot(goal.box) : 'grid-area:2/2/5/5';
    const sub = `${solo()} 金币开库`;
    const label = M.layout === 'ring' ? M.name : M.coins || M.mode ? M.goalName : '终点';
    const modeSub = M.mode === 'escape' ? '' : M.mode === 'clash' ? '攻入对方大本营' : M.mode === 'maze' ? `${M.need} 件秘宝` : M.mode === 'flight' ? '刚好踩中' : M.mode === 'realm' ? '渡过天劫' : '';
    const core = `<div class="adv-cell adv-crown${route ? ' is-landing' : ''}${goal.box && goal.box[3] < 160 ? ' is-wide' : ''}" data-pos="${goal.id}" data-kind="goal" data-ring="goal" style="${area}" title="${label}" aria-label="${label}"${route ? ` data-action="choose" data-option="${route.id}" data-route="${route.id}" role="button" tabindex="0"` : ''}>
      <span class="adv-cell-icon" aria-hidden="true">${M.decor?.some(d => d.title) ? TILE_ICONS['终点'] : EMBLEMS[M.id]}</span>
      <span class="adv-crown-label">${label}</span>
      ${M.layout === 'ring' && !startDock && !crowned.length ? '<span class="adv-crown-sub">终点 · 顺时针</span><span class="adv-legend"><i data-lane="1">蜜糖</i><i data-lane="2">荆棘</i></span>' : ''}
      ${M.coins && !startDock ? `<span class="adv-crown-sub">${sub}<br>结伴 ${M.pair}</span>` : ''}
      ${modeSub && !startDock ? `<span class="adv-crown-sub">${modeSub}</span>` : ''}
      ${crowned.length ? `<span class="adv-crown-tokens">${crowned.map(({ p, index }) => badge(index, true, p.name, 'adv-token')).join('')}</span>` : startDock}
    </div>`;
    if (M.layout === 'free') {
      const decor = M.decor.map(renderDecor).join('');
      const cells = M.cells.filter(c => c.ring !== 'goal' && !((c.ring === 'inner' || M.paths) && ownerOf(c) === -1)).map(c => renderCell(c, byPos)).join('');
      const spun = showWheel && view.wheel != null && view.phase === 'playing'
        ? `<div class="adv-wheel-pop" aria-hidden="true">${wheelArt(view.wheel)}<b>${Adventure.WHEEL[view.wheel][1]}</b></div>` : '';
      return `<div class="adv-stage"><div class="adv-board is-free" data-map="${M.id}" role="region" aria-label="${M.name}棋盘">${sceneOf(M.id)}${renderTrack()}${decor}${cells}${core}${renderPortalTrace()}${spun}${M.mode === 'maze' && seat === view.currentPlayer && routeOptions().length ? `<div class="adv-route-left">还剩 ${view.choice.remaining} 步 · 选方向</div>` : ''}</div></div>`;
    }
    const outerCells = M.cells.filter(c => c.ring === 'outer').map(c => renderCell(c, byPos)).join('');
    const innerCells = M.cells.filter(c => c.ring === 'inner').map(c => renderCell(c, byPos)).join('');
    return `<div class="adv-stage"><div class="adv-board" data-map="${M.id}" role="region" aria-label="冒险棋棋盘">${sceneOf(M.id)}${outerCells}<div class="adv-inner">${innerCells}${core}</div>${renderLinks()}</div></div>`;
  }

  function renderStatus() {
    const actor = view.phase === 'finished' ? view.players[view.winner] : view.players[view.currentPlayer];
    const actorIndex = view.phase === 'finished' ? view.winner : view.currentPlayer;
    const canRoll = view.phase === 'playing' && view.step === 'roll' && seat === view.currentPlayer;
    const turnText = view.phase === 'finished'
      ? (actor ? `${winnerName()} 获胜` : '本局结束')
      : (actor ? `轮到 · ${escape(actor.name)}` : '进行中');
    const levelLabel = view.level ? `${M.name}·L${view.level}` : '';
    const noticeText = view.phase === 'finished' && view.prize && view.winner >= 0 ? '彩球揭晓：' + escape(view.prize)
      : view.notice ? escape(view.notice) : (canRoll ? M.tagline + ' · 点下方按钮掷骰' : '等待当前玩家行动');
    return `<section class="adv-center">
      <div class="adv-dice-tray${canRoll ? ' is-clickable' : ''}"${canRoll ? ' data-action="roll" role="button" tabindex="0" aria-label="投掷骰子"' : ''}>${renderDie(lastDieFace, rollingDie)}</div>
      <div class="adv-center-body">
        <div class="adv-center-head">
          <span class="adv-turn-pill">${actor ? badge(actorIndex, true, actor.name) : ''}<span>${turnText}</span></span>
          ${levelLabel ? `<span class="adv-level-tag">${levelLabel}</span>` : ''}
        </div>
        <p class="adv-notice${noticeOpen ? ' is-open' : ''}" data-action="notice">${noticeText}</p>
      </div>
    </section>`;
  }

  function hasPanel() {
    if (view.phase !== 'playing') return false;
    if (view.step === 'card') return !!view.card || (!room && true);
    if (view.step === 'vote') return !!view.vote;
    return view.step === 'choice' && ['ally', 'target', 'pick'].includes(view.choice?.kind) && seat === view.currentPlayer;
  }

  function renderDock() {
    if (view.phase === 'finished') {
      const winner = view.players[view.winner];
      if (local) {
        return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="replay">${DIE_ICON}<span>${winner ? winnerName() + ' 获胜 · 再来一局' : '本局结束 · 再来一局'}</span></button></footer>`;
      }
      const restart = isHost() ? button('restart', '再来一局', roster.length + spectators < 2) : '';
      return `<footer class="adv-dock">${restart}${button('lobby', '返回房间', false, true)}</footer>`;
    }
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    const who = escape(actor?.name || '当前玩家');
    if (view.step === 'roll') {
      if (mine) {
        const item = actor.item && Adventure.ITEMS[actor.item];
        const boost = item
          ? `<button type="button" class="adv-boost-btn adv-item-btn" data-action="item"><b>${item[0]}</b><small>${item[1]}</small></button>`
          : actor.score >= Adventure.BOOST_COST
          ? `<button type="button" class="adv-boost-btn" data-action="boost"><b>借力 +1</b><small>${Adventure.BOOST_COST} 分</small></button>` : '';
        const verb = actor.landed ? '掷骰推队友' : M.mode === 'flight' && !actor.position ? '掷骰起飞' : M.mode === 'realm' && cellOf(actor.position)?.type === '渡劫' ? '再闯天劫' : M.mode === 'lanes' && cellOf(actor.position)?.type === '关卡' ? '冲过关卡' : actor.rush ? '快车出发' : '投掷骰子';
        return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="roll">${DIE_ICON}<span>${verb}</span></button>${boost}</footer>`;
      }
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled>${DIE_ICON}<span>等待 ${who} 投骰…</span></button></footer>`;
    }
    if (mine && routeOptions().length) {
      const btns = routeOptions().map(o => {
        const land = cellOf(o.landing);
        const lane = M.homes ? (o.id === 'inner' ? 1 : 2) : cellOf(o.to).lane;
        const side = M.mode === 'maze' ? (o.hint === '有秘宝' || o.hint === '去王座' ? 'inner' : 'outer') : o.id === 'outer' ? 'outer' : 'inner';
        return `<button type="button" class="adv-roll-btn adv-route-btn" data-action="choose" data-option="${o.id}" data-route="${side}" data-lane="${lane}"><span>${escape(o.title)}</span><small>${o.hint ? escape(o.hint) : '落在' + land.type}</small></button>`;
      }).join('');
      return `<footer class="adv-dock">${btns}</footer>`;
    }
    if (hasPanel()) {
      const label = view.step === 'vote' ? (view.vote.kind === 'rps' ? '查看猜拳' : '查看投票') : view.step === 'choice' ? (view.choice.title || '选择盟友') : '查看当前任务';
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="open-task"><span>${label}</span></button></footer>`;
    }
    if (view.step === 'card' && (seat === view.link || view.also?.includes(seat))) {
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled><span>${who} 牵连了你</span></button><button type="button" class="adv-boost-btn" data-action="skip"><b>婉拒</b><small>结束此卡</small></button></footer>`;
    }
    const waiting = view.step === 'card' ? `${who} 正在查看私密卡…` : `${who} 正在做选择…`;
    return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled><span>${waiting}</span></button></footer>`;
  }

  function modal(type, label, body) {
    return `<div class="adv-modal-backdrop" role="presentation">
      <div class="adv-modal" data-kind="${TILE_KIND[type] || 'event'}" role="dialog" aria-modal="true" aria-label="${escape(label)}">
        <div class="adv-modal-head">
          <span class="adv-modal-kind">${TILE_ICONS[type] || TILE_ICONS['事件']}<span>${escape(label)}</span></span>
          <button type="button" class="adv-modal-peek" data-action="minimize-task">看棋盘</button>
        </div>
        ${body}
      </div>
    </div>`;
  }

  const hostileTile = tile => ['挑战', '追击', '决斗', '抓捕', '撞机', '追捕', '突袭', '雷区'].includes(tile) || (tile === '心魔' && view.hex === 'pass-hex');

  function stakeText() {
    const actor = view.players[view.currentPlayer];
    const link = view.players[view.link];
    const inner = (cellOf(actor.position)?.bonus || 0) + Adventure.rewardOf(view) + (actor.double ? 2 : 0);
    const friend = !!link && Adventure.allied(view, view.currentPlayer, view.link);
    const l = escape(link?.name || '');
    const tile = view.tile;
    if (tile === '事件') return `完成后全员 +2 分，并投票助推一人；跳过则全员 −1 分。`;
    if (tile === '结盟' && view.swapped) {
      const mate = escape(view.players[actor.mate].name);
      return M.coins ? `完成：你 +2 金币，${mate} +1 金币。` : `完成：你 +${1 + inner} 格，${mate} +1 格。`;
    }
    if (tile === '结盟' && view.pairWith != null) {
      const two = `${l}和${escape(view.players[view.pairWith].name)}`;
      return M.coins ? `完成：你 +2 金币，${two}各 +1 金币。` : `完成：你 +${1 + inner} 格，${two}各 +1 格。`;
    }
    if (M.coins) {
      if (hostileTile(tile) && !friend) {
        const n = tile === '挑战' ? 1 : 2;
        return `完成：你得 1 枚金币，再从${l}那里抢走 ${n} 枚。`;
      }
      return `完成：你和${l}各得 1 枚金币。`;
    }
    if (tile === '飞跃') return `完成：冲上跑道并前进，${l} +1 格。`;
    if (tile === '撞机') return view.crash === 'hangar' ? `完成：把${l}打回机库，对方要重新起飞。` : `完成：${l} 退 2 格，你 +2 分。`;
    if (tile === '云梯') return `完成：跳到云梯 ${cellOf(actor.position)?.portalKey || ''} 的出口，${l} +1 格。`;
    if (tile === '心魔') return view.hex === 'pass-hex' ? `完成：心魔转给${l}，对方退 3 格。` : `完成：你 +2 格，${l} +1 分。`;
    if (tile === '相会') return `完成：你和${l}各 +1 格。`;
    if (tile === '突袭' || tile === '雷区') return `完成：${l} 退 3 格，你 +1 格。`;
    if (tile === '追捕') return `完成：夺走${l} 1 颗红心（还剩 ${link.hearts} 颗）。`;
    if (M.mode === 'escape') return friend ? `完成：你 +${1 + inner} 格，带${l} +1 格。` : hostileTile(tile) ? `完成：你 +${1 + inner} 格，${l} −1 格。` : `完成：你 +${1 + inner} 格，${l} +1 分。`;
    if (M.mode === 'clash' && (tile === '点名' || (!friend && !hostileTile(tile)))) return '完成：' + Adventure.companionText(view, friend, l) + '。';
    if (M.mode === 'maze') return `完成：攒 1 枚宝印，满 2 枚换 1 件秘宝。${l} ${hostileTile(tile) && !friend ? '−' : '+'}1 分。`;
    if (tile === '抓捕') return `完成：你得 1 枚猎印并 +1 格，${l} 退 2 格 −1 分。`;
    if (tile === '挑战' || tile === '决斗') return friend
      ? `完成：你 +${1 + inner} 格，盟友${l} +1 格。`
      : `完成：你 +${1 + inner} 格，${l} −1 格。`;
    if (tile === '追击') {
      const chase = Adventure.chaseSpec(view, cellOf(actor.position));
      return friend
        ? `完成：你 +${chase.self} 格，盟友${l} +1 格。`
        : `追击${l}：完成你 +${chase.self} 格${chase.marks ? '和 ' + chase.marks + ' 枚猎印' : ''}，对方 −${chase.foeBack} 格${chase.foeScore ? ' −' + Math.abs(chase.foeScore) + ' 分' : ''}。`;
    }
    if (!friend && view.players.length > 2 && view.play !== 'party') return `完成：你 +${1 + inner} 格，${l} +1 分。`;
    const fork = tile === '岔路' ? '。再出发时可选路线' : '';
    return `完成：你 +${1 + inner} 格，带${l} 同进 +1 格${fork}。`;
  }

  function renderCard() {
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    const isEvent = view.card.type === '事件';
    const typeLabel = `L${view.card.level} · ${view.tile === view.card.type ? (isEvent ? '全员事件' : '私密' + view.card.type) : view.tile + ' · ' + view.card.type}`;
    const skipBtn = seat >= 0 ? button('skip', isEvent ? '跳过 −1 分' : '跳过 −1 分', false, true) : '';
    const link = view.players[view.link];
    const versus = hostileTile(view.tile) && !Adventure.allied(view, view.currentPlayer, view.link);
    const pair = isEvent ? '<span class="adv-link-arrow">→ 全员</span>'
      : `<span class="adv-link-arrow">${versus ? 'VS' : '→'}</span>${badge(view.link, false, link.name)}<span>${escape(link.name)}</span>`;
    const relation = RELATIONS[view.card.relation] ? `<span class="adv-relation">${RELATIONS[view.card.relation]}</span>` : '';
    let body;
    let actions;
    if (local && !isEvent && !revealed) {
      body = `<p class="adv-privacy-hint">请把手机交给 <strong>${escape(actor.name)}</strong>，由本人翻开私密卡。</p>`;
      actions = button('reveal', '我是' + escape(actor.name) + '，查看') + skipBtn;
    } else {
      const completeBtn = mine ? button('complete', isEvent ? '完成并投票' : '完成') : '';
      const show = view.card.relation === 'show' ? ' 表演结束后全场投票助推一人。' : '';
      const others = local && !isEvent ? [view.link, ...(view.card.also || [])].filter((i, k, all) => i != null && all.indexOf(i) === k) : [];
      const decline = others.length ? `<div class="adv-declines">${others.map(i => `<button type="button" class="secondary" data-action="decline" data-seat="${i}">${escape(view.players[i].name)}婉拒</button>`).join('')}</div>` : '';
      body = `<blockquote class="adv-task-card">${escape(view.card.text)}</blockquote><p class="adv-stake">${stakeText()}${show}</p>${decline}`;
      actions = completeBtn + (mine ? button('redrawTask', '换一题', false, true) : '') + skipBtn;
    }
    return modal(view.tile || view.card.type, typeLabel, `<div class="adv-modal-actor">
          ${badge(view.currentPlayer, true, actor.name)}<span>${escape(actor.name)}</span>${pair}${relation}
        </div>${body}<div class="adv-modal-actions">${actions}</div>`);
  }

  function renderAlly() {
    const actor = view.players[view.currentPlayer];
    const picks = view.choice.options.map(o => chipButton('choose', o.id, `data-option="${o.id}"`)).join('');
    return modal('结盟', '结盟', `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.name)}<span>${escape(actor.name)} 选一位盟友</span></div>
      <p class="adv-stake">${M.coins ? `结盟时双方各得 1 枚金币。三轮内一方完成任务另一方也得金币；合计 ${M.pair} 枚可结伴开库。` : '结盟时双方各 +1 格。之后两轮内，一方完成任务另一方跟着前进；踩到陷阱由盟友分担。'}</p>
      <div class="adv-picks">${picks}</div>`);
  }

  function renderTarget() {
    const actor = view.players[view.currentPlayer];
    const choice = view.choice;
    const picks = choice.options.map(o => o.id === 'pass'
      ? '<button type="button" class="adv-pick adv-pick-pass" data-action="choose" data-option="pass"><span>不换位，拿 2 分</span></button>'
      : chipButton('choose', o.id, `data-option="${o.id}"`, true)).join('');
    return modal(view.tile, view.tile, `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.name)}<span>${escape(actor.name)} · ${escape(choice.title)}</span></div>
      <p class="adv-stake">${escape(choice.text)}</p>
      <div class="adv-picks">${picks}</div>`);
  }

  function wheelArt(hit) {
    const n = Adventure.WHEEL.length;
    const colors = ['#8cc9a1', '#eba3c0', '#86cfc8', '#ec9a7c', '#8fb9e6', '#f0cf72'];
    const slices = Adventure.WHEEL.map(([, label], i) => {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2, am = (a0 + a1) / 2;
      const pt = (a, r) => `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
      const [tx, ty] = pt(am, 60).split(' ');
      return `<path d="M100 100L${pt(a0, 96)}A96 96 0 0 1 ${pt(a1, 96)}Z" fill="${hit != null && hit !== i ? '#cfc3b6' : colors[i]}"/><text x="${tx}" y="${ty}">${label}</text>`;
    }).join('');
    return `<svg class="adv-wheel" viewBox="0 0 200 200" aria-hidden="true">${slices}<circle cx="100" cy="100" r="14"/></svg>`;
  }

  function renderPick() {
    const actor = view.players[view.currentPlayer];
    const choice = view.choice;
    const picks = choice.options.map(o => `<button type="button" class="adv-pick adv-pick-opt" data-action="choose" data-option="${o.id}"><span>${escape(o.title)}</span><small class="adv-pick-note">${escape(o.hint || '')}</small></button>`).join('');
    const art = choice.purpose === 'wheel' ? `<div class="adv-wheel-box">${wheelArt(null)}</div>` : '';
    return modal(view.tile, choice.purpose === 'face' ? '技能卡' : view.tile, `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.name)}<span>${escape(actor.name)} · ${escape(choice.title)}</span></div>
      <p class="adv-stake">${escape(choice.text)}</p>${art}
      <div class="adv-picks${choice.purpose === 'box' ? ' is-boxes' : choice.purpose === 'face' ? ' is-faces' : ''}">${picks}</div>`);
  }

  const HAND_ICONS = {
    rock: icon(`<path ${F} d="M6 11a2 2 0 012-2h8a3 3 0 013 3v3a5 5 0 01-5 5h-3a5 5 0 01-5-5z"/><path d="M9 9v3M12 9v3M15 9v3M6 13h5"/>`),
    paper: TILE_ICONS['猜拳'],
    scissors: icon(`<path ${F} d="M8 12L6.5 4.5a1.4 1.4 0 012.7-.6L11 11l2-7.2a1.4 1.4 0 012.7.7L14 12h2a3 3 0 013 3v1a5 5 0 01-5 5h-2a5 5 0 01-5-5v-2a2 2 0 011-2z"/>`),
  };

  function renderRps(vote) {
    const [a, b] = vote.pair;
    const inPair = vote.pair.includes(seat);
    const can = inPair && vote.mine == null;
    const stake = M.mode === 'maze' ? '赢的人抢走 1 件秘宝；对方没有秘宝就停一轮。' : M.mode === 'clash' ? '赢的人 +2 格，输的人 −2 格。' : '赢的人 +2 格，输的人 −1 格。';
    const hands = can ? `<div class="adv-hands">${Object.entries(Adventure.HANDS).map(([k, v]) =>
      `<button type="button" class="adv-pick adv-hand" data-action="vote" data-target="${k}"><i>${HAND_ICONS[k]}</i><span>${v}</span></button>`).join('')}</div>`
      : `<p class="adv-privacy-hint">${vote.mine ? '你已出拳，' : ''}等待${vote.pair.filter(i => !vote.voted.includes(i)).map(i => escape(view.players[i].name)).join('、')}出拳…</p>`;
    const close = room && seat === view.currentPlayer && vote.mine != null
      ? `<div class="adv-modal-actions adv-after">${button('close-vote', '提前结算', false, true)}</div>` : '';
    const who = can ? `<p class="adv-privacy-hint">${local ? '请把手机交给 ' : ''}<strong>${escape(view.players[seat].name)}</strong>，暗中出拳。</p>` : '';
    return modal('猜拳', '猜拳', `<div class="adv-modal-actor">${badge(a, true, view.players[a].name)}<span>${escape(view.players[a].name)}</span><span class="adv-link-arrow">VS</span>${badge(b, false, view.players[b].name)}<span>${escape(view.players[b].name)}</span></div>
      <p class="adv-stake">${stake}</p>${who}${hands}${close}`);
  }

  function renderVote() {
    const vote = view.vote;
    if (vote.kind === 'rps') return renderRps(vote);
    const duet = vote.kind === 'duet';
    const unit = M.coins ? '金币' : M.mode === 'maze' ? '分' : '格';
    const total = view.players.length;
    const pending = vote.voted.length;
    const title = duet ? '双人默契' : vote.kind === 'boost' ? '投票 · 助推' : '投票 · 拦截';
    const canVote = seat >= 0 && vote.mine == null;
    const voter = canVote ? `<div class="adv-modal-actor">${badge(seat, true, view.players[seat].name)}<span>${escape(view.players[seat].name)} ${duet ? '暗选' : '投票'}</span><small class="adv-count">${pending}/${total}</small></div>`
      : `<p class="adv-privacy-hint">已收到 ${pending}/${total} 票，等待其他人…</p>`;
    let body;
    if (duet) {
      body = `<p class="adv-stake">都选同心：各 +2 ${unit} +1 分。一人抢跑：抢跑者 +2 ${unit}，同心者 +1 分。都抢跑：各 −1 ${unit}。</p>` +
        (canVote ? `<div class="adv-modal-actions"><button type="button" class="adv-btn adv-btn-gold" data-action="vote" data-target="share">同心</button><button type="button" class="adv-btn secondary adv-btn-secondary" data-action="vote" data-target="solo">抢跑</button></div>` : '');
    } else {
      const effect = vote.kind === 'boost' ? `得票最多的人 +2 ${unit}` : `得票最多的人 −2 ${unit}`;
      const picks = canVote ? view.players.map((_, i) => i === seat ? '' : chipButton('vote', i, `data-target="${i}"`)).join('') : '';
      body = `<p class="adv-stake">${effect}，平票各 ${vote.kind === 'boost' ? '+' : '−'}1 ${unit}。票数在投完后揭晓。</p>${picks ? `<div class="adv-picks">${picks}</div>` : ''}`;
    }
    const close = room && seat === view.currentPlayer && vote.mine != null
      ? `<div class="adv-modal-actions adv-after">${button('close-vote', '提前结算', false, true)}</div>` : '';
    return modal('投票', title, voter + body + close);
  }

  function renderTaskModal() {
    if (!hasPanel() || taskMinimized) return '';
    if (view.step === 'vote') return renderVote();
    if (view.step === 'choice') return view.choice.kind === 'pick' ? renderPick() : view.choice.kind === 'target' ? renderTarget() : renderAlly();
    return renderCard();
  }

  function cancelAnimations() {
    for (const animation of animations) animation.cancel();
    animations.clear();
  }

  function animatePieces() {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && positions.length && typeof root.querySelector === 'function') {
      view.players.forEach((p, index) => {
        const roll = view.lastRoll;
        const before = roll?.revision === view.revision && roll.seat === index ? roll.from : positions[index] ?? 0;
        const after = p.position;
        if (!after || before === after) return;
        const token = root.querySelector(`.adv-cell[data-pos="${after}"] .adv-token[data-seat="${index}"]`);
        if (!token || typeof token.animate !== 'function' || typeof token.getBoundingClientRect !== 'function') return;
        const targetRect = root.querySelector(`.adv-cell[data-pos="${after}"]`)?.getBoundingClientRect?.();
        if (!targetRect) return;
        let path = [];
        if (rollingDie && Array.isArray(view.trail) && view.trail.length && view.trail[view.trail.length - 1] === after) {
          path = [before, ...view.trail.slice(0, -1)];
        } else {
          path = [before];
          const follow = dir => {
            const steps = [before];
            let pos = before;
            for (let i = 0; i < 8; i++) {
              pos = dir > 0 ? (pos ? cellOf(pos).next : 1) : cellOf(pos)?.prev;
              if (pos === after) return steps;
              if (!pos || pos === M.goal) break;
              steps.push(pos);
            }
            return null;
          };
          path = follow(1) || (before && follow(-1)) || [before];
        }
        const frames = [];
        for (const pos of path) {
          const el = root.querySelector(`.adv-cell[data-pos="${pos || M.goal}"]`);
          const rect = el?.getBoundingClientRect?.();
          if (!rect) continue;
          const dx = (rect.left + rect.width / 2) - (targetRect.left + targetRect.width / 2);
          const dy = (rect.top + rect.height / 2) - (targetRect.top + targetRect.height / 2);
          frames.push({ transform: `translate(${dx}px, ${dy}px) scale(${pos ? 1 : 0.7})` });
        }
        frames.push({ transform: 'translate(0, 0) scale(1)' });
        if (frames.length > 1) {
          const animation = token.animate(frames, { duration: Math.min(720, frames.length * 105), easing: 'ease-out' });
          if (animation) animations.add(animation);
        }
      });
    }
    positions = view.players.map(p => p.position);
  }

  function syncRules() {
    const box = document.getElementById('map-rules');
    if (!box) return;
    const active = view.phase === 'setup' && !view.level ? mapDraft : view.phase === 'lobby' ? mapDraft : M.id;
    const play = view.phase === 'lobby' ? playDraft : view.play || playDraft;
    const map = Adventure.maps.find(m => m.id === active) || M;
    const teamText = map.mode === 'clash'
      ? Adventure.clashTeamText(view.phase === 'lobby' ? targetCount : view.players.length, play, view.players)
      : '';
    const rulesKey = active + ':' + play + ':' + teamText;
    if (rulesFor === rulesKey) return;
    rulesFor = rulesKey;
    // Clash has its own team rules, which supersede the generic mode summary
    // ('party' usually plays individually). Display this round's camps only.
    const ownRules = teamText
      ? map.rules.map(([k, v]) => [k, k === '分队' ? teamText : v])
      : [[MODES[play].name, MODES[play].rules], ...map.rules];
    const own = ownRules.map(([k, v]) => `<li><strong>${k}</strong>：${v}</li>`).join('');
    const chaseInfo = Adventure.chaseSpec(map);
    const shared = map.mode === 'escape'
      ? [['任务', `完成任务自己前进；挑战和追击会让你 +${chaseInfo.self} 格、对手后退 ${chaseInfo.foeBack} 格。`]]
      : map.mode === 'clash'
      ? [['任务', `真心话或点名的基础奖励：对象是对手时，${Adventure.companionText(map, false, '对手')}（对手位置不变）；对象是队友时，${Adventure.companionText(map, true, '队友')}；挑战你 +${1 + (map.reward || 0)} 格、对手 −1 格；追击你 +${chaseInfo.self} 格、对方 −${chaseInfo.foeBack} 格 −1 分。`]]
      : map.mode === 'maze' ? [['任务', '每完成一次任务攒 1 枚宝印，2 枚换 1 件秘宝。']] : map.coins ? [
      ['事件 / 投票', '完成后全员 +2 分并投票送金币；投票格扣金币。'],
    ] : [
      ['任务', `真心或点名你 +${1 + (map.reward || 0)} 格、同伴 +1 格；挑战你 +${1 + (map.reward || 0)}、对手 −1；自己挑对象追击，你 +${chaseInfo.self}、对方 −${chaseInfo.foeBack}。`],
      ['互动', (map.homes ? '' : '结盟互相带动；') + '事件和投票让全员选一人进退 2 格；捷径 +2，陷阱 −2。'],
    ];
    if (['flight', 'realm', 'maze', 'spiral'].includes(map.mode)) shared.push(['道具格', '护符自动挡下一次后退或定身；定身让对手停一轮；再掷可以马上再走一次。']);
    else if (map.mode === 'escape') shared.push(['道具格', '再掷可以马上再走一次。']);
    else if (map.mode) shared.push(['道具格', '护符自动挡下一次后退；再掷可以马上再走一次。']);
    shared.push(['通用', `花 ${Adventure.BOOST_COST} 分借力多走 1 步。任务随时可跳过，自己 −1 分、对方 +1 分。`]);
    box.innerHTML = `<p><strong>${map.name}</strong></p><ul>${own}${shared.map(([k, v]) => `<li><strong>${k}</strong>：${v}</li>`).join('')}</ul>`;
  }

  function render() {
    cancelAnimations();
    M = Adventure.mapOf(view);
    syncRules();
    syncRollTracking();
    freeze.hidden = !['setup', 'playing'].includes(view.phase) || seat < 0;
    const frozen = view.frozenBy != null;
    freeze.disabled = frozen && view.frozenBy !== seat;
    freeze.textContent = frozen ? '继续' : '暂停';
    const inGame = !inPersonalRoom && !frozen && ['playing', 'finished'].includes(view.phase);
    document.body?.classList?.toggle('adv-in-game', inGame);

    if (inPersonalRoom) {
      const next = isHost()
        ? button('restart', '再来一局', roster.length + spectators < 2) + button('regroup', '全员返回等待房', false, true)
        : '<p>等待房主开启下一局。</p>';
      root.innerHTML = `<section class="adv-card"><h1>房间 ${escape(room)}</h1><p>本局已结束。</p>${next}${button('results', '查看本局结算', false, true)}</section>`;
    } else if (frozen) {
      root.innerHTML = `<section class="adv-card"><h2>游戏已暂停</h2><p>等待 ${view.frozenBy + 1} 号玩家恢复游戏。</p></section>`;
    } else if (view.phase === 'lobby') {
      root.innerHTML = lobby();
    } else if (view.phase === 'setup') {
      root.innerHTML = setup();
    } else {
      root.innerHTML = renderHud() + renderBoard() + renderStatus() + renderDock() + renderTaskModal();
      animatePieces();
    }
    showWheel = false;
    rollingDie = false;
  }

  function saveLocal() {
    if (!local) return;
    try {
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      if (!store) return;
      const active = ['setup', 'playing', 'finished'].includes(local.phase);
      store.setItem(saveKey, JSON.stringify({
        version: 1,
        mode: activeMode,
        playDraft,
        targetCount,
        levelDraft,
        mapDraft,
        nameDrafts: nameDrafts.slice(),
        state: active ? local : null,
      }));
    } catch {}
  }

  function validLocalSnapshot(saved) {
    const s = saved?.state;
    if (!s || typeof s !== 'object') return false;
    if (!['setup', 'playing', 'finished'].includes(s.phase)) return false;
    if (!Array.isArray(s.players) || s.players.length < 2 || s.players.length > MODES.party.max) return false;
    if (!Number.isSafeInteger(s.revision) || s.revision < 0) return false;
    if (!Adventure.maps.some(m => m.id === s.map)) return false;
    if (!Number.isInteger(s.currentPlayer) || s.currentPlayer < 0 || s.currentPlayer >= s.players.length) return false;
    if (s.frozenBy !== null && (!Number.isInteger(s.frozenBy) || s.frozenBy < 0 || s.frozenBy >= s.players.length)) return false;
    return s.players.every(p => p && typeof p.name === 'string' && Number.isInteger(p.position) && Number.isInteger(p.score));
  }

  function restoreLocal() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved = null;
    try {
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      if (store) saved = JSON.parse(store.getItem(saveKey));
    } catch {}
    if (saved && typeof saved === 'object') {
      if (saved.playDraft && Object.prototype.hasOwnProperty.call(MODES, saved.playDraft)) playDraft = saved.playDraft;
      if (Number.isInteger(saved.targetCount) && saved.targetCount >= 2 && saved.targetCount <= MODES.party.max) targetCount = saved.targetCount;
      if (Number.isInteger(saved.levelDraft) && saved.levelDraft >= 1 && saved.levelDraft <= 3) levelDraft = saved.levelDraft;
      if (typeof saved.mapDraft === 'string' && Adventure.maps.some(m => m.id === saved.mapDraft)) mapDraft = saved.mapDraft;
      if (Array.isArray(saved.nameDrafts)) {
        nameDrafts.length = 0;
        saved.nameDrafts.forEach((v, i) => { if (typeof v === 'string') nameDrafts[i] = v; });
      }
    }
    if (activeMode === 'couple') { playDraft = 'couple'; targetCount = 2; }
    if (freshEntry || (activeMode === 'couple' && saved?.state?.players?.length !== 2 && saved?.state?.phase !== 'lobby') || !validLocalSnapshot(saved)) {
      if (freshEntry) saveLocal();
      return render();
    }
    Object.assign(local, saved.state);
    positions = local.players.map(p => p.position);
    lastRevision = local.revision;
    lastRolls = local.rolls ?? 0;
    lastStep = local.step;
    if (Number.isInteger(local.lastDie)) lastDieFace = local.lastDie;
    updateLocal(false);
  }

  function updateLocal(persist = true) {
    if (local.frozenBy !== null) seat = local.frozenBy;
    else if (local.phase === 'setup') seat = 0;
    else if (local.step === 'vote' && local.vote) {
      const n = local.players.length;
      seat = local.currentPlayer;
      for (let i = 0; i < n; i++) {
        const j = (local.currentPlayer + i) % n;
        if (local.vote.ballots[j] == null) { seat = j; break; }
      }
      if (local.vote.pair) seat = local.vote.pair.find(i => local.vote.ballots[i] == null) ?? local.currentPlayer;
    } else seat = local.currentPlayer;
    if (persist) saveLocal();
    view = Adventure.playerView(local, seat);
    revealed = false;
    render();
  }

  function send(type, data) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function move(action, extra = {}) {
    const intent = { action, revision: view.revision, ...extra };
    status.textContent = '';
    if (room) {
      if (pendingMove || seat < 0) return;
      intent.action = { complete: 'completeTask', skip: 'skipTask' }[action] || action;
      // getRandomValues is available on LAN HTTP origins too.
      intent.clientActionId = crypto.getRandomValues(new Uint32Array(4)).join('-');
      pendingMove = intent;
      return send('game_move', intent);
    }
    if (Adventure.handleMove(intent, local, seat)) return;
    updateLocal();
  }

  freeze.onclick = () => view.roomFrozen ? send('common:unfreeze') : move(view.frozenBy === null ? 'freeze' : 'resume');
  root.oninput = ({ target }) => {
    if (view.phase !== 'lobby' || target.dataset.nameSeat == null) return;
    const index = Number(target.dataset.nameSeat);
    if (local) nameDrafts[index] = target.value;
    else if (index === seat) roomDraft = target.value;
  };
  root.onchange = event => {
    if (event.target.id === 'count') {
      const v = event.target.value;
      if (room && v !== 'party' && Number(v) < roster.length) {
        status.textContent = '人数不能少于当前人数。';
        return render();
      }
      playDraft = v === 'party' ? 'party' : Adventure.modeFor(Number(v)) || 'couple';
      targetCount = playDraft === 'party' ? Math.max(MODES.party.min, Math.min(MODES.party.max, roster.length > 2 ? roster.length : 5)) : MODES[playDraft].count;
      if (room) { send('set_option', { key: 'play', value: playDraft }); send('set_option', { key: 'count', value: targetCount }); }
      render();
    } else if (event.target.id === 'party-count') {
      if (room && Number(event.target.value) < roster.length) {
        status.textContent = '人数不能少于当前人数。';
        return render();
      }
      targetCount = Number(event.target.value);
      if (room) send('set_option', { key: 'count', value: targetCount });
      render();
    } else if (event.target.id === 'level') {
      levelDraft = Number(event.target.value) || 1;
    }
  };
  root.onclick = event => {
    const target = event.target?.closest ? event.target.closest('[data-action]') : event.target;
    const action = target?.dataset?.action;
    if (!action || target.disabled) return;
    if (action === 'setup') {
      local._mode = activeMode;
      const names = Adventure.seatsFor(targetCount, playDraft).map(([role], i) => draftName(i, role));
      Adventure.initGame(local, targetCount, activeMode, playDraft, names);
      return updateLocal();
    }
    if (action === 'pick-map') {
      mapDraft = target.dataset.map;
      if (local) saveLocal();
      return render();
    }
    if (action === 'replay' && local) {
      nameDrafts.length = 0;
      Object.assign(local, Adventure.createState(), {
        level: null,
        currentPlayer: 0,
        step: null,
        frozenBy: null,
        card: null,
        die: null,
        notice: '',
      });
      positions = [];
      lastRevision = null;
      taskMinimized = false;
      revealed = false;
      view = local;
      saveLocal();
      return render();
    }
    if (action === 'notice') {
      noticeOpen = !noticeOpen;
      return render();
    }
    if (action === 'minimize-task') {
      taskMinimized = true;
      return render();
    }
    if (action === 'open-task') {
      taskMinimized = false;
      return render();
    }
    if (action === 'remove') return send('kick_player', { playerIndex: Number(target.dataset.seat) });
    if (room && view.phase === 'lobby' && ['rename', 'ready', 'start'].includes(action) && roomDraft !== null) {
      send('common:set_nickname', { nickname: PartyMode.cleanPlayerName(roomDraft) });
      roomDraft = null;
    }
    if (action === 'rename') return;
    if (action === 'ready') return send('player_ready');
    if (room && action === 'start' && !PartyUI.begin('正在开局')) return;
    if (action === 'start') return send('start_game');
    if (action === 'restart') return send('game_restart');
    if (action === 'lobby') return send('return_to_room', { personal: true });
    if (action === 'regroup' && isHost()) return send('return_to_room');
    if (action === 'results') { setPersonalRoom(false); return render(); }
    if (action === 'level') return move(action, { level: Number(document.getElementById('level').value), map: mapDraft });
    if (action === 'boost') return move('roll', { boost: true });
    if (action === 'choose') {
      const raw = target.dataset.option;
      return move('choose', { option: /^\d+$/.test(raw) ? Number(raw) : raw });
    }
    if (action === 'vote') {
      const raw = target.dataset.target;
      return move('vote', { voteId: view.vote.id, target: /^\d+$/.test(raw) ? Number(raw) : raw });
    }
    if (action === 'close-vote') return move('close-vote', { voteId: view.vote.id });
    if (action === 'decline' && local) {
      if (!Adventure.handleMove({ action: 'skip', revision: view.revision }, local, Number(target.dataset.seat))) updateLocal();
      return;
    }
    if (action === 'reveal') {
      revealed = true;
      return render();
    }
    move(action);
  };
  root.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target?.closest ? event.target.closest('[data-action="roll"], [data-action="choose"]') : null;
    if (target && target.tagName !== 'BUTTON') {
      event.preventDefault();
      if (target.dataset.action === 'choose') move('choose', { option: target.dataset.option });
      else move('roll');
    }
  };

  function conceal() {
    if (revealed) {
      revealed = false;
      render();
    }
  }
  window.addEventListener('blur', conceal);
  window.addEventListener('pagehide', conceal);
  document.addEventListener('visibilitychange', conceal);

  function scheduleReconnect() {
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, 1200);
  }

  function connect() {
    if (PartyUI.redirecting) return;
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    let resumeToken;
    try { resumeToken = sessionStorage.getItem('adventure-' + room); } catch {}
    if (!resumeToken || !/^\d{6}$/.test(room)) {
      status.textContent = '无法恢复座位，请检查会话存储。';
      return;
    }
    let joined = false;
    status.textContent = hasJoinedOnce ? '连接中断，正在重连…' : '正在连接房间…';
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    PartyUI.bindBoard(socket, 'adventure', room, { reconnecting: hasJoinedOnce });
    socket.onopen = () => send('join_room', { roomId: room, resumeToken, game: 'adventure' });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (['game_started', 'game_state'].includes(msg.type) &&
          (!msg.state || (view && msg.state.revision <= view.revision))) return;
      if (msg.type === 'kicked' || (msg.type === 'error' && !joined) ||
          (msg.type === 'room_joined' && (msg.game !== 'adventure' || msg.resumeToken !== resumeToken))) {
        socket.onclose = null;
        socket.close();
        setPersonalRoom(false);
        sessionStorage.removeItem('adventure-' + room);
        freeze.hidden = true;
        document.body?.classList?.remove('adv-in-game');
        root.replaceChildren();
        status.textContent = '座位已失效，请回大厅重新加入。';
        return;
      }
      if (msg.type === 'adventure:personal_room' && view?.phase === 'finished') {
        setPersonalRoom(true, resumeToken);
        return render();
      }
      if (msg.type === 'error' || msg.type === 'common:error') {
        pendingMove = null;
        status.textContent = msg.message || msg.code;
        return;
      }
      if (msg.type === 'room_joined') {
        roomDraft = null;
        joined = true;
        hasJoinedOnce = true;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
        }
      }
      if (Number.isInteger(msg.playerIndex) && ['room_joined', 'player_index_updated'].includes(msg.type)) {
        seat = msg.playerIndex;
        if (msg.type === 'player_index_updated' && view?.phase === 'lobby') render();
      }
      if (msg.players) roster = msg.players;
      if (msg.spectators) spectators = msg.spectators.length;
      if (msg.type === 'host_changed') {
        for (const p of roster) p.isHost = p.index === msg.hostIndex;
        if (view) render();
      }
      if (msg.type === 'room_update' && msg.phase === 'lobby') {
        view = Adventure.createState();
        setPersonalRoom(false);
        pendingMove = null;
        positions = [];
      }
      if (msg.options) {
        const c = msg.options.count;
        if (Number.isInteger(c) && c >= 2 && c <= MODES.party.max) targetCount = c;
        else targetCount = Math.max(2, roster.length);
        playDraft = msg.options.play === 'party' ? 'party' : Adventure.modeFor(targetCount);
      }
      if (['room_joined', 'game_started', 'game_state'].includes(msg.type)) {
        const joinedNow = msg.type === 'room_joined';
        if (joinedNow || msg.state?.phase === 'setup' || msg.state?.revision !== view?.revision + 1) {
          positions = [];
          lastRevision = null;
        }
        view = msg.state || Adventure.createState();
        if (joinedNow || view.phase === 'finished' || personalRoomMarker) restorePersonalRoom(resumeToken);
        if (pendingMove && view.revision !== pendingMove.revision) pendingMove = null;
        if (joinedNow && pendingMove) send('game_move', pendingMove);
        status.textContent = '';
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'adventure',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: view.frozenBy == null,
        });
        render();
      } else if (view?.phase === 'finished' && (msg.players || msg.spectators)) {
        render();
      } else if (view?.phase === 'lobby' && msg.players) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'adventure',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: true,
        });
        render();
      }
    };
    socket.onclose = () => {
      cancelAnimations();
      document.body?.classList?.remove('adv-in-game');
      root.replaceChildren();
      freeze.hidden = true;
      status.textContent = '连接中断，正在重连…';
      scheduleReconnect();
    };
  }

  if (room) {
    window.addEventListener('online', connect);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
    connect();
  } else {
    if (typeof PartyUI !== 'undefined') PartyUI.guardLocalLobbyExit?.(() => ['setup', 'playing'].includes(local.phase), saveLocal);
    restoreLocal();
  }
})();
