(() => {
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const standalone = !!document.body?.dataset?.standalone;
  const room = standalone ? null : new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const local = room ? null : Adventure.createState();
  const levels = ['破冰', '心动', '角色幻想'];

  const TILE_KIND = {
    真心: 'truth', 挑战: 'dare', 事件: 'event', 捷径: 'shortcut', 陷阱: 'trap',
    追击: 'chase', 结盟: 'ally', 投票: 'vote', 岔路: 'fork', 终点: 'goal',
    点名: 'call', 传送: 'portal', 换位: 'swap', 宝箱: 'chest', 决斗: 'duel', 入口: 'entry', 抓捕: 'chase',
    飞跃: 'leap', 渡劫: 'gate', 结缘: 'bond', 心魔: 'hex', 转盘: 'wheel', 猜拳: 'rps', 护符: 'ward',
    定身: 'stun', 再掷: 'again', 云梯: 'ladder', 秘宝: 'relic', 盲盒: 'box', 幻境: 'dream', 撞机: 'chase', 斗法: 'duel',
    干扰: 'jam', 关卡: 'gate', 相会: 'bond', 藏身: 'hide', 搜捕: 'chase', 转运: 'fork', 雷区: 'mine', 均富: 'chest', 快车: 'again', 突袭: 'duel', 追捕: 'chase',
  };

  function icon(d) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; }

  const TILE_ICONS = {
    真心: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5l-1.35-1.23C5.4 14.54 2 11.46 2 7.75 2 4.72 4.38 2.5 7.3 2.5c1.66 0 3.25.78 4.2 2.02A5.36 5.36 0 0115.7 2.5c2.92 0 5.3 2.22 5.3 5.25 0 3.71-3.4 6.79-8.65 11.53L12 20.5z"/></svg>',
    挑战: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 2.5L5 14h6l-1 7.5L19 10h-6l.5-7.5z"/></svg>',
    事件: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.6 6.4L21 11l-6.4 2.6L12 20l-2.6-6.4L3 11l6.4-2.6L12 2z"/></svg>',
    捷径: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7l5 5-5 5M13 7l5 5-5 5"/></svg>',
    陷阱: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l9 16H3l9-16z"/><path d="M12 10v4.2"/><circle cx="12" cy="16.8" r="0.9" fill="currentColor" stroke="none"/></svg>',
    追击: icon('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
    结盟: icon('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>'),
    投票: icon('<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V4h8v7M10.5 7.5l1.2 1.2 2.3-2.4"/>'),
    岔路: icon('<path d="M12 21v-8L6 6M12 13l6-7M6 10V6h4M14 6h4v4"/>'),
    点名: icon('<path d="M9 11V5a1.5 1.5 0 013 0v5l5.2 1.1a2 2 0 011.6 2.3L17.8 19a2 2 0 01-2 1.6H11a2 2 0 01-1.6-.8L6 15.4a1.5 1.5 0 012.2-2L9 14"/>'),
    传送: icon('<ellipse cx="12" cy="12" rx="6" ry="9"/><path d="M12 7c-1.6 1.2-2.2 2.8-2.2 5s.6 3.8 2.2 5"/>'),
    换位: icon('<path d="M4 8h15l-4-4M20 16H5l4 4"/>'),
    宝箱: icon('<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M3 13h18M5 9a7 5 0 0114 0"/><rect x="10.5" y="11.5" width="3" height="3.5"/>'),
    决斗: icon('<path d="M4 4l11 11M20 4L9 15M6 18l-2 2M18 18l2 2M5 15l4 4M19 15l-4 4"/>'),
    入口: icon('<path d="M5 21V5a2 2 0 012-2h10a2 2 0 012 2v16M3 21h18M12 8v8M9 11l3-3 3 3"/>'),
    终点: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18v2H3v-2zm0-2l2-10 5 4 2-6 2 6 5-4 2 10H3z"/></svg>',
  };
  TILE_ICONS['抓捕'] = TILE_ICONS['追击'];
  Object.assign(TILE_ICONS, {
    飞跃: icon('<path d="M3 13l18-8-6 16-3-7-9-1zM12 14l4-4"/>'),
    渡劫: icon('<path d="M7 15a4 4 0 010-8 5 5 0 019.6-1A4 4 0 0118 15M12 12l-2 5h4l-2 5"/>'),
    结缘: icon('<path d="M12 19s-7-4.5-7-9a3.5 3.5 0 017-1 3.5 3.5 0 017 1c0 4.5-7 9-7 9z"/><path d="M2 21c5-3 15-3 20 0"/>'),
    心魔: icon('<path d="M5 4l3 4h8l3-4v8a7 7 0 01-14 0zM9 12h.01M15 12h.01M9 16h6"/>'),
    转盘: icon('<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/>'),
    猜拳: icon('<path d="M7 11V7a1.5 1.5 0 013 0v3-4a1.5 1.5 0 013 0v4-3a1.5 1.5 0 013 0v4-2a1.5 1.5 0 013 0v5a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a1.5 1.5 0 012.5-1.5L7 13"/>'),
    护符: icon('<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4"/>'),
    定身: icon('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
    再掷: icon('<path d="M20 12a8 8 0 11-3-6.2M20 4v5h-5"/>'),
    云梯: icon('<path d="M8 3v18M16 3v18M8 7h8M8 12h8M8 17h8"/>'),
    秘宝: icon('<path d="M6 4h12l4 6-10 11L2 10zM2 10h20M9 4l-2 6 5 11 5-11-2-6"/>'),
    盲盒: icon('<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M2 8h20M12 8v13M12 8C9 3 5 5 8 8M12 8c3-5 7-3 4 0"/>'),
    幻境: icon('<path d="M12 12a2 2 0 112 2 4 4 0 11-4-4 6 6 0 116 6 8 8 0 11-8-8"/>'),
    撞机: TILE_ICONS['追击'], 斗法: TILE_ICONS['决斗'],
    干扰: icon('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
    关卡: icon('<path d="M4 21V8l8-5 8 5v13M9 21v-7h6v7"/>'),
    相会: icon('<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M3 20c0-4 2-6 5-6s5 2 5 6M11 20c0-4 2-6 5-6s5 2 5 6"/>'),
    藏身: icon('<path d="M20 14A8 8 0 0110 4a8 8 0 1010 10z"/>'),
    搜捕: icon('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
    转运: icon('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 15h.01M12 12h.01"/>'),
    雷区: icon('<circle cx="11" cy="13" r="7"/><path d="M16 8l3-3M18 3l1 2 2 1"/>'),
    均富: icon('<path d="M12 4v16M5 8h14M5 8l-3 7h6zM19 8l-3 7h6z"/>'),
    快车: icon('<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16"/><circle cx="8" cy="17" r="1.5"/><circle cx="16" cy="17" r="1.5"/>'),
    突袭: TILE_ICONS['决斗'], 追捕: TILE_ICONS['追击'],
  });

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
  const RELATIONS = { couple: '情侣互动', host: '情侣对月老', guest: '月老出题', rival: '两对较量', party: '聚会互动', pairup: '聚会配对', duo: '情侣事件', trio: '三人事件', quad: '两对事件', crowd: '全场事件' };
  let playDraft = 'couple';
  const rolesOf = (id, n) => id === 'party' ? MODES.party.roles.slice(0, n) : MODES[id].seats.map(s => s[0]);
  function counts() {
    const party = playDraft === 'party';
    const opts = [['2', 'couple'], ['3', 'trio'], ['4', 'quad'], ['party', 'party']].map(([v, id]) =>
      `<option value="${v}"${id === playDraft ? ' selected' : ''}>${MODES[id].name} · ${id === 'party' ? MODES.party.min + '–' + MODES.party.max : v} 人</option>`).join('');
    const size = party ? `<label class="adv-field"><span>人数</span><select id="party-count">${Array.from({ length: MODES.party.max - MODES.party.min + 1 }, (_, i) => MODES.party.min + i).map(n =>
      `<option value="${n}"${n === targetCount ? ' selected' : ''}>${n} 人</option>`).join('')}</select></label>` : '';
    return `<label class="adv-field"><span>玩法</span><select id="count">${opts}</select></label>${size}
      <div class="adv-mode-info"><div class="adv-mode-roles">${rolesOf(playDraft, targetCount).map((r, i) => `<span>${badge(i, false, r)}${r}</span>`).join('')}</div><p>${MODES[playDraft].blurb}</p></div>`;
  }

  let seat = 0;
  let roster = [];
  let view = local;
  let socket;
  let revealed = false;
  let positions = [];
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
      return `<section class="adv-card">
        <h1>${standalone ? '冒险棋' : '同屏冒险棋'}</h1>
        <p>18+ · ${Adventure.maps.length} 张地图，${Adventure.maps.length} 种玩法。竞速、飞航、渡劫、夺宝、追逃、攻城……每回合都会牵连他人。</p>
        ${counts()}
        ${button('setup', '分配角色')}
      </section>`;
    }
    const me = roster.find(p => p.index === seat);
    const list = roster.map(p => {
      const label = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me?.isHost && !p.connected && p !== me
        ? `<button type="button" class="secondary" data-action="remove" data-seat="${p.index}">移除</button>` : '';
      return `<div class="adv-roster-row"><span>${PartyUI.avatar(p.index, p.name, roster)} ${p.index + 1} 号 · ${label}${p === me ? ' · 我' : ''}${p.connected ? '' : ' · 离线'}</span>${remove}</div>`;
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
    return `<svg class="adv-mini" viewBox="0 0 700 900" aria-hidden="true">${dots}</svg>`;
  }

  function setup() {
    const mode = MODES[view.play] || MODES.couple;
    const modeLine = `<p class="adv-mode-line"><b>${mode.name}</b> · ${view.players.map(p => escape(p.role)).join('、')}</p>`;
    if (seat !== 0) return `<section class="adv-card"><h2>等待开局</h2>${modeLine}<p>${view.players[seat] ? '你是' + escape(view.players[seat].role) + '。' : ''}等待 1 号玩家选择地图和强度…</p></section>`;
    const chosen = Adventure.maps.find(m => m.id === mapDraft) || Adventure.maps[0];
    const picks = Adventure.maps.map(m => `<button type="button" class="adv-map-pick secondary${m.id === chosen.id ? ' is-picked' : ''}" data-action="pick-map" data-map="${m.id}" aria-pressed="${m.id === chosen.id}">
        ${miniMap(m)}<span class="adv-map-copy"><b>${m.name}</b><small>${m.tagline}</small></span>
      </button>`).join('');
    return `<section class="adv-card adv-setup">
      <h1>选择地图和强度</h1>
      ${modeLine}
      <div class="adv-map-picks" role="group" aria-label="地图">${picks}</div>
      <p class="adv-map-blurb">${chosen.blurb}</p>
      <label class="adv-field"><span>强度</span><select id="level">${levels.map((title, i) =>
        `<option value="${i + 1}"${levelDraft === i + 1 ? ' selected' : ''}>L${i + 1} · ${title}</option>`
      ).join('')}</select></label>
      ${button('level', '进入' + chosen.name)}
      <p class="adv-setup-hint">确认后直接开局，仅抽取所选等级的卡牌。</p>
    </section>`;
  }

  const cellOf = id => M.cellAt(id);
  const winnerName = () => {
    const winner = view.players[view.winner];
    if (!winner) return '';
    if (view.winners && view.winners.length > 1) return [view.winner, ...view.winners.filter(i => i !== view.winner)].map(i => escape(view.players[i].role)).join(' &amp; ');
    const partner = view.partner != null ? view.players[view.partner] : null;
    return escape(winner.role) + (partner ? ' &amp; ' + escape(partner.role) : '');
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
    return `<button type="button" class="adv-pick" data-action="${action}" ${attrs}>${badge(seatIndex, false, p.role)}<span>${escape(p.role)}</span>${detail}</button>`;
  }

  function renderHud() {
    const count = view.players.length;
    const chips = view.players.map((p, index) => {
      const active = view.phase === 'playing' && view.currentPlayer === index;
      const isWinner = view.phase === 'finished' && (view.winner === index || view.partner === index || !!view.winners?.includes(index));
      const meTag = room && seat === index ? '·我' : '';
      const allyTag = p.ally != null ? `${M.mode === 'realm' ? '侣' : '盟'}${p.ally + 1}` : '';
      const status = [p.team != null ? (M.mode === 'escape' ? (p.team ? '追' : '逃') : (p.team ? 'B队' : 'A队')) : '', p.rush ? '车' : '', p.demon ? '魔' : '', p.shield ? '盾' : '', p.stun ? '停' : '', p.double ? '倍' : ''].filter(Boolean).join('');
      const ready = view.phase === 'playing' && ((!!M.coins && Adventure.doorOpen(view, index)) || (M.mode === 'maze' && (p.relics || []).length >= M.need));
      const linked = view.phase === 'playing' && view.link === index && view.step === 'card' && view.tile !== '事件';
      return `<div class="adv-player-chip${active || isWinner ? ' is-active' : ''}${linked ? ' is-linked' : ''}${ready ? ' is-ready' : ''}" data-seat="${index}">
        ${p.ally != null ? `<span class="adv-ally-tag" title="盟友 ${p.ally + 1} 号">${allyTag}</span>` : ''}${M.homes && count >= 3 && p.marks ? `<span class="adv-ally-tag adv-mark-tag" title="猎印">印${p.marks}</span>` : ''}${status ? `<span class="adv-ally-tag adv-status-tag${p.ally != null ? ' is-low' : ''}">${status}</span>` : ''}${badge(index, active || isWinner, p.role)}
        <div class="adv-player-meta">
          <span class="adv-player-name">${escape(p.role)}${meTag}</span>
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
    if (M.mode === 'escape' && !['事件', '陷阱', '挑战', '追击'].includes(t)) return '+' + gain + '格';
    if (cell.milestone) return '抢先';
    if (M.mode === 'maze' && t !== '事件') return '宝印';
    if (cell.vaultDoor) return '宝库门';
    if (cell.fork) return M.coins ? '选险道' : '进内圈';
    if (t === '入口') return ownerOf(cell) === -1 ? '空位' : '出发';
    if (t === '事件') return '全员2分';
    if (t === '投票') return '拦截';
    if (t === '结盟') return view.play === 'party' ? '配对' : view.play === 'couple' ? '同心' : '找搭档';
    if (t === '换位') return '互换';
    if (M.coins) {
      if (t === '宝箱') return '+2币';
      if (t === '陷阱') return '−1币';
      if (t === '挑战') return '抢1币';
      if (t === '追击' || t === '决斗') return '抢2币';
      return '+1币';
    }
    if (t === '捷径') return '+2格';
    if (t === '陷阱') return '−' + (cell.ring === 'inner' ? 3 : 2) + '格';
    if (t === '追击') return '+' + (gain + 1) + '格';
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
          badge(index, view.phase === 'playing' && view.currentPlayer === index, p.role, 'adv-token' + (p.ally != null ? ' is-allied' : ''))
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
    const art = d.art || d.title ? `<i class="adv-art adv-art-${d.art || M.id}"></i>` : '';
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
          badge(index, view.phase === 'playing' && view.currentPlayer === index, p.role, 'adv-token')
        ).join('')}</div>`
      : '';
    const route = seat === view.currentPlayer ? routeOptions().find(o => o.landing === goal.id) : null;
    const area = goal.box ? spot(goal.box) : 'grid-area:2/2/5/5';
    const sub = `${solo()} 金币开库`;
    const label = M.layout === 'ring' ? M.name : M.coins || M.mode ? M.goalName : '终点';
    const modeSub = M.mode === 'escape' ? '' : M.mode === 'clash' ? '攻入对方大本营' : M.mode === 'maze' ? `${M.need} 件秘宝` : M.mode === 'flight' ? '刚好踩中' : M.mode === 'realm' ? '渡过天劫' : '';
    const core = `<div class="adv-cell adv-crown${route ? ' is-landing' : ''}${goal.box && goal.box[3] < 160 ? ' is-wide' : ''}" data-pos="${goal.id}" data-kind="goal" data-ring="goal" style="${area}" title="${label}" aria-label="${label}"${route ? ` data-action="choose" data-option="${route.id}" data-route="${route.id}" role="button" tabindex="0"` : ''}>
      <span class="adv-cell-icon" aria-hidden="true">${TILE_ICONS['终点']}</span>
      <span class="adv-crown-label">${label}</span>
      ${M.layout === 'ring' && !startDock && !crowned.length ? '<span class="adv-crown-sub">终点 · 顺时针</span><span class="adv-legend"><i data-lane="1">蜜糖</i><i data-lane="2">荆棘</i></span>' : ''}
      ${M.coins && !startDock ? `<span class="adv-crown-sub">${sub}<br>结伴 ${M.pair}</span>` : ''}
      ${modeSub && !startDock ? `<span class="adv-crown-sub">${modeSub}</span>` : ''}
      ${crowned.length ? `<span class="adv-crown-tokens">${crowned.map(({ p, index }) => badge(index, true, p.role, 'adv-token')).join('')}</span>` : startDock}
    </div>`;
    if (M.layout === 'free') {
      const decor = M.decor.map(renderDecor).join('');
      const cells = M.cells.filter(c => c.ring !== 'goal' && !((c.ring === 'inner' || M.paths) && ownerOf(c) === -1)).map(c => renderCell(c, byPos)).join('');
      const spun = showWheel && view.wheel != null && view.phase === 'playing'
        ? `<div class="adv-wheel-pop" aria-hidden="true">${wheelArt(view.wheel)}<b>${Adventure.WHEEL[view.wheel][1]}</b></div>` : '';
      return `<div class="adv-stage"><div class="adv-board is-free" data-map="${M.id}" role="region" aria-label="${M.name}棋盘">${renderTrack()}${decor}${cells}${core}${renderPortalTrace()}${spun}${M.mode === 'maze' && seat === view.currentPlayer && routeOptions().length ? `<div class="adv-route-left">还剩 ${view.choice.remaining} 步 · 选方向</div>` : ''}</div></div>`;
    }
    const outerCells = M.cells.filter(c => c.ring === 'outer').map(c => renderCell(c, byPos)).join('');
    const innerCells = M.cells.filter(c => c.ring === 'inner').map(c => renderCell(c, byPos)).join('');
    return `<div class="adv-stage"><div class="adv-board" role="region" aria-label="冒险棋棋盘">${outerCells}<div class="adv-inner">${innerCells}${core}</div>${renderLinks()}</div></div>`;
  }

  function renderStatus() {
    const actor = view.phase === 'finished' ? view.players[view.winner] : view.players[view.currentPlayer];
    const actorIndex = view.phase === 'finished' ? view.winner : view.currentPlayer;
    const canRoll = view.phase === 'playing' && view.step === 'roll' && seat === view.currentPlayer;
    const turnText = view.phase === 'finished'
      ? (actor ? `${winnerName()} 获胜` : '本局结束')
      : (actor ? `轮到 · ${escape(actor.role)}` : '进行中');
    const levelLabel = view.level ? `${M.name}·L${view.level}` : '';
    const noticeText = view.phase === 'finished' && view.prize && view.winner >= 0 ? '彩球揭晓：' + escape(view.prize)
      : view.notice ? escape(view.notice) : (canRoll ? M.tagline + ' · 点下方按钮掷骰' : '等待当前玩家行动');
    return `<section class="adv-center">
      <div class="adv-dice-tray${canRoll ? ' is-clickable' : ''}"${canRoll ? ' data-action="roll" role="button" tabindex="0" aria-label="投掷骰子"' : ''}>${renderDie(lastDieFace, rollingDie)}</div>
      <div class="adv-center-body">
        <div class="adv-center-head">
          <span class="adv-turn-pill">${actor ? badge(actorIndex, true, actor.role) : ''}<span>${turnText}</span></span>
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
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled><span>${winner ? winnerName() + ' 获胜' : '本局结束'}</span></button></footer>`;
    }
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    const who = escape(actor?.role || '当前玩家');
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
      <div class="adv-modal" role="dialog" aria-modal="true" aria-label="${escape(label)}">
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
    const l = escape(link?.role || '');
    const tile = view.tile;
    if (tile === '事件') return `完成后全员 +2 分，并投票助推一人；跳过则全员 −1 分。`;
    if (tile === '结盟' && view.pairWith != null) {
      const two = `${l}和${escape(view.players[view.pairWith].role)}`;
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
    if (M.mode === 'clash' && !friend && !hostileTile(tile)) return `完成：你 +${1 + inner} 格，${l} +1 分。`;
    if (M.mode === 'maze') return `完成：攒 1 枚宝印，满 2 枚换 1 件秘宝。${l} ${hostileTile(tile) && !friend ? '−' : '+'}1 分。`;
    if (tile === '抓捕') return `完成：你得 1 枚猎印并 +1 格，${l} 退 2 格 −1 分。`;
    if (tile === '挑战' || tile === '决斗') return friend
      ? `完成：你 +${1 + inner} 格，盟友${l} +1 格。`
      : `完成：你 +${1 + inner} 格，${l} −1 格。`;
    if (tile === '追击') return friend
      ? `完成：你 +${2 + inner} 格，盟友${l} +1 格。`
      : `追击${l}：完成你 +${2 + inner} 格${M.homes ? '和 1 枚猎印' : ''}，对方 −2 格 −1 分。`;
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
      : `<span class="adv-link-arrow">${versus ? 'VS' : '→'}</span>${badge(view.link, false, link.role)}<span>${escape(link.role)}</span>`;
    const relation = RELATIONS[view.card.relation] ? `<span class="adv-relation">${RELATIONS[view.card.relation]}</span>` : '';
    let body;
    let actions;
    if (local && !isEvent && !revealed) {
      body = `<p class="adv-privacy-hint">请把手机交给 <strong>${escape(actor.role)}</strong>，由本人翻开私密卡。</p>`;
      actions = button('reveal', '我是' + escape(actor.role) + '，查看') + skipBtn;
    } else {
      const completeBtn = mine ? button('complete', isEvent ? '完成并投票' : '完成') : '';
      body = `<blockquote class="adv-task-card">${escape(view.card.text)}</blockquote><p class="adv-stake">${stakeText()}</p>`;
      actions = completeBtn + skipBtn;
    }
    return modal(view.tile || view.card.type, typeLabel, `<div class="adv-modal-actor">
          ${badge(view.currentPlayer, true, actor.role)}<span>${escape(actor.role)}</span>${pair}${relation}
        </div>${body}<div class="adv-modal-actions">${actions}</div>`);
  }

  function renderAlly() {
    const actor = view.players[view.currentPlayer];
    const picks = view.choice.options.map(o => chipButton('choose', o.id, `data-option="${o.id}"`)).join('');
    return modal('结盟', '结盟', `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.role)}<span>${escape(actor.role)} 选一位盟友</span></div>
      <p class="adv-stake">${M.coins ? `结盟时双方各得 1 枚金币。三轮内一方完成任务另一方也得金币；合计 ${M.pair} 枚可结伴开库。` : '结盟时双方各 +1 格。之后两轮内，一方完成任务另一方跟着前进；踩到陷阱由盟友分担。'}</p>
      <div class="adv-picks">${picks}</div>`);
  }

  function renderTarget() {
    const actor = view.players[view.currentPlayer];
    const choice = view.choice;
    const picks = choice.options.map(o => o.id === 'pass'
      ? '<button type="button" class="adv-pick adv-pick-pass" data-action="choose" data-option="pass"><span>不换位，拿 2 分</span></button>'
      : chipButton('choose', o.id, `data-option="${o.id}"`, true)).join('');
    return modal(view.tile, view.tile, `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.role)}<span>${escape(actor.role)} · ${escape(choice.title)}</span></div>
      <p class="adv-stake">${escape(choice.text)}</p>
      <div class="adv-picks">${picks}</div>`);
  }

  function wheelArt(hit) {
    const n = Adventure.WHEEL.length;
    const colors = ['#45c07a', '#ff85bd', '#2fd0c8', '#f2623a', '#3fa7f0', '#ffcf3d'];
    const slices = Adventure.WHEEL.map(([, label], i) => {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2, am = (a0 + a1) / 2;
      const pt = (a, r) => `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
      const [tx, ty] = pt(am, 60).split(' ');
      return `<path d="M100 100L${pt(a0, 96)}A96 96 0 0 1 ${pt(a1, 96)}Z" fill="${hit != null && hit !== i ? '#d8cfc4' : colors[i]}"/><text x="${tx}" y="${ty}">${label}</text>`;
    }).join('');
    return `<svg class="adv-wheel" viewBox="0 0 200 200" aria-hidden="true">${slices}<circle cx="100" cy="100" r="14"/></svg>`;
  }

  function renderPick() {
    const actor = view.players[view.currentPlayer];
    const choice = view.choice;
    const picks = choice.options.map(o => `<button type="button" class="adv-pick adv-pick-opt" data-action="choose" data-option="${o.id}"><span>${escape(o.title)}</span><small class="adv-pick-note">${escape(o.hint || '')}</small></button>`).join('');
    const art = choice.purpose === 'wheel' ? `<div class="adv-wheel-box">${wheelArt(null)}</div>` : '';
    return modal(view.tile, choice.purpose === 'face' ? '技能卡' : view.tile, `<div class="adv-modal-actor">${badge(view.currentPlayer, true, actor.role)}<span>${escape(actor.role)} · ${escape(choice.title)}</span></div>
      <p class="adv-stake">${escape(choice.text)}</p>${art}
      <div class="adv-picks${choice.purpose === 'box' ? ' is-boxes' : choice.purpose === 'face' ? ' is-faces' : ''}">${picks}</div>`);
  }

  function renderRps(vote) {
    const [a, b] = vote.pair;
    const inPair = vote.pair.includes(seat);
    const can = inPair && vote.mine == null;
    const stake = M.mode === 'maze' ? '赢的人抢走 1 件秘宝；对方没有秘宝就停一轮。' : M.mode === 'clash' ? '赢的人 +2 格，输的人 −2 格。' : '赢的人 +2 格，输的人 −1 格。';
    const hands = can ? `<div class="adv-hands">${Object.entries(Adventure.HANDS).map(([k, v]) =>
      `<button type="button" class="adv-pick adv-hand" data-action="vote" data-target="${k}"><i>${{ rock: '✊', paper: '✋', scissors: '✌️' }[k]}</i><span>${v}</span></button>`).join('')}</div>`
      : `<p class="adv-privacy-hint">${vote.mine ? '你已出拳，' : ''}等待${vote.pair.filter(i => !vote.voted.includes(i)).map(i => escape(view.players[i].role)).join('、')}出拳…</p>`;
    const close = room && seat === view.currentPlayer && vote.mine != null
      ? `<div class="adv-modal-actions adv-after">${button('close-vote', '提前结算', false, true)}</div>` : '';
    const who = can ? `<p class="adv-privacy-hint">${local ? '请把手机交给 ' : ''}<strong>${escape(view.players[seat].role)}</strong>，暗中出拳。</p>` : '';
    return modal('猜拳', '猜拳', `<div class="adv-modal-actor">${badge(a, true, view.players[a].role)}<span>${escape(view.players[a].role)}</span><span class="adv-link-arrow">VS</span>${badge(b, false, view.players[b].role)}<span>${escape(view.players[b].role)}</span></div>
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
    const voter = canVote ? `<div class="adv-modal-actor">${badge(seat, true, view.players[seat].role)}<span>${escape(view.players[seat].role)} ${duet ? '暗选' : '投票'}</span><small class="adv-count">${pending}/${total}</small></div>`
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

  function animatePieces() {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && positions.length && typeof root.querySelector === 'function') {
      view.players.forEach((p, index) => {
        const before = positions[index] ?? 0;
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
        if (frames.length > 1) token.animate(frames, { duration: Math.min(720, frames.length * 105), easing: 'ease-out' });
      });
    }
    positions = view.players.map(p => p.position);
  }

  function syncRules() {
    const box = document.getElementById('map-rules');
    if (!box) return;
    const active = view.phase === 'setup' && !view.level ? mapDraft : view.phase === 'lobby' ? mapDraft : M.id;
    const play = view.phase === 'lobby' ? playDraft : view.play || playDraft;
    if (rulesFor === active + play) return;
    rulesFor = active + play;
    const map = Adventure.maps.find(m => m.id === active) || M;
    const own = [[MODES[play].name, MODES[play].rules], ...map.rules].map(([k, v]) => `<li><strong>${k}</strong>：${v}</li>`).join('');
    const shared = map.mode === 'escape' ? [['任务', '完成任务自己前进；挑战和追击还会让对手后退 1 格。']] : map.mode === 'clash' ? [['任务', '真心话让自己前进，队友在场时带上队友；挑战和追击会击退对手。']] : map.mode === 'maze' ? [['任务', '每完成一次任务攒 1 枚宝印，2 枚换 1 件秘宝。']] : map.coins ? [
      ['事件 / 投票', '完成后全员 +2 分并投票送金币；投票格扣金币。'],
    ] : [
      ['任务', `真心或点名你 +${1 + (map.reward || 0)} 格、同伴 +1 格；挑战你 +${1 + (map.reward || 0)}、对手 −1；自己挑对象追击，你 +${2 + (map.reward || 0)}、对方 −2。`],
      ['互动', (map.homes ? '' : '结盟互相带动；') + '事件和投票让全员选一人进退 2 格；捷径 +2，陷阱 −2。'],
    ];
    if (['flight', 'realm', 'maze', 'spiral'].includes(map.mode)) shared.push(['道具格', '护符自动挡下一次后退或定身；定身让对手停一轮；再掷可以马上再走一次。']);
    else if (map.mode === 'escape') shared.push(['道具格', '再掷可以马上再走一次。']);
    else if (map.mode) shared.push(['道具格', '护符自动挡下一次后退；再掷可以马上再走一次。']);
    shared.push(['通用', `花 ${Adventure.BOOST_COST} 分借力多走 1 步。任务随时可跳过，自己 −1 分、对方 +1 分。`]);
    box.innerHTML = `<p><strong>${map.name}</strong></p><ul>${own}${shared.map(([k, v]) => `<li><strong>${k}</strong>：${v}</li>`).join('')}</ul>`;
  }

  function render() {
    M = Adventure.mapOf(view);
    syncRules();
    syncRollTracking();
    freeze.hidden = !['setup', 'playing'].includes(view.phase) || seat < 0;
    const frozen = view.frozenBy != null;
    freeze.disabled = frozen && view.frozenBy !== seat;
    freeze.textContent = frozen ? '继续' : '暂停';
    const inGame = !frozen && ['playing', 'finished'].includes(view.phase);
    document.body?.classList?.toggle('adv-in-game', inGame);

    if (frozen) {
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

  function updateLocal() {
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
    if (room) return send('game_move', intent);
    if (Adventure.handleMove(intent, local, seat)) return;
    updateLocal();
  }

  freeze.onclick = () => move(view.frozenBy === null ? 'freeze' : 'resume');
  root.onchange = event => {
    if (event.target.id === 'count') {
      const v = event.target.value;
      playDraft = v === 'party' ? 'party' : Adventure.modeFor(Number(v)) || 'couple';
      targetCount = playDraft === 'party' ? Math.max(MODES.party.min, Math.min(MODES.party.max, roster.length > 2 ? roster.length : 5)) : MODES[playDraft].count;
      if (room) { send('set_option', { key: 'play', value: playDraft }); send('set_option', { key: 'count', value: targetCount }); }
      render();
    } else if (event.target.id === 'party-count') {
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
      Adventure.initGame(local, targetCount, activeMode, playDraft);
      return updateLocal();
    }
    if (action === 'pick-map') {
      mapDraft = target.dataset.map;
      return render();
    }
    if (action === 'replay' && local) {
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
    if (action === 'ready') return send('player_ready');
    if (room && action === 'start' && !PartyUI.begin('正在开局')) return;
    if (action === 'start') return send('start_game');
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
      if (msg.type === 'kicked' || (msg.type === 'error' && !joined) ||
          (msg.type === 'room_joined' && (msg.game !== 'adventure' || msg.resumeToken !== resumeToken))) {
        socket.onclose = null;
        socket.close();
        sessionStorage.removeItem('adventure-' + room);
        freeze.hidden = true;
        document.body?.classList?.remove('adv-in-game');
        root.replaceChildren();
        status.textContent = '座位已失效，请回大厅重新加入。';
        return;
      }
      if (msg.type === 'error') {
        status.textContent = msg.message;
        return;
      }
      if (msg.type === 'room_joined') {
        joined = true;
        hasJoinedOnce = true;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
        }
      }
      if (Number.isInteger(msg.playerIndex) && ['room_joined', 'player_index_updated'].includes(msg.type)) {
        seat = msg.playerIndex;
      }
      if (msg.players) roster = msg.players;
      if (msg.options) {
        const c = msg.options.count;
        if (Number.isInteger(c) && c >= 2 && c <= MODES.party.max) targetCount = c;
        playDraft = msg.options.play === 'party' ? 'party' : Adventure.modeFor(targetCount);
      }
      if (['room_joined', 'game_started', 'game_state'].includes(msg.type)) {
        view = msg.state || Adventure.createState();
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
    render();
  }
})();
