(() => {
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const room = new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const local = room ? null : Adventure.createState();
  const levels = ['破冰', '心动', '角色幻想'];

  // 28 perimeter coordinates clockwise on an 8x8 square ring (1-indexed [row, col]).
  const RING_COORDS = [
    [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8],
    [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8],
    [8, 8], [8, 7], [8, 6], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1],
    [7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [2, 1],
  ];

  const TILE_KIND = {
    普通: 'normal',
    真心: 'truth',
    挑战: 'dare',
    事件: 'event',
    捷径: 'shortcut',
    陷阱: 'trap',
    休息: 'rest',
    终点: 'goal',
  };

  const TILE_ICONS = {
    普通: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 7l5 5-5 5-5-5z"/></svg>',
    真心: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5l-1.35-1.23C5.4 14.54 2 11.46 2 7.75 2 4.72 4.38 2.5 7.3 2.5c1.66 0 3.25.78 4.2 2.02A5.36 5.36 0 0115.7 2.5c2.92 0 5.3 2.22 5.3 5.25 0 3.71-3.4 6.79-8.65 11.53L12 20.5z"/></svg>',
    挑战: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 2.5L5 14h6l-1 7.5L19 10h-6l.5-7.5z"/></svg>',
    事件: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.6 6.4L21 11l-6.4 2.6L12 20l-2.6-6.4L3 11l6.4-2.6L12 2z"/></svg>',
    捷径: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7l5 5-5 5M13 7l5 5-5 5"/></svg>',
    陷阱: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l9 16H3l9-16z"/><path d="M12 10v4.2"/><circle cx="12" cy="16.8" r="0.9" fill="currentColor" stroke="none"/></svg>',
    休息: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.2 14.9A7.8 7.8 0 019.1 4.8a8.4 8.4 0 1010.1 10.1z"/></svg>',
    终点: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18v2H3v-2zm0-2l2-10 5 4 2-6 2 6 5-4 2 10H3z"/></svg>',
  };

  const DIE_ICON = '<svg class="adv-roll-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/></svg>';

  const DIE_PIPS = {
    1: [5],
    2: [1, 9],
    3: [1, 5, 9],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
  };

  const counts = '<label class="adv-field"><span>人数</span><select id="count"><option value="2">2 人</option><option value="3">3 人</option><option value="4">4 人</option></select></label>';

  let seat = 0;
  let roster = [];
  let view = local;
  let socket;
  let revealed = false;
  let positions = [];
  let targetCount = 2;
  let consentDraft = new Set();
  let levelDraft = 1;
  let retryTimer = null;
  let hasJoinedOnce = false;
  let lastRevision = null;
  let lastDieFace = 6;
  let rollingDie = false;
  let taskMinimized = false;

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
    const isNewRev = lastRevision !== null && view.revision !== lastRevision;
    if (isNewRev) {
      taskMinimized = false;
      rollingDie = false;
      if (Number.isInteger(view.die) && view.die >= 1 && view.die <= 6) {
        lastDieFace = view.die;
        rollingDie = true;
      } else if (['playing', 'finished'].includes(view.phase) && positions.length === view.players?.length) {
        const notice = view.notice || '';
        const isResolveMove = notice.includes('完成') || notice.includes('跳过');
        if (!isResolveMove) {
          let inferred = null;
          for (let i = 0; i < view.players.length; i++) {
            const before = positions[i] ?? 0;
            const after = view.players[i].position;
            if (before !== after) {
              let delta = after - before;
              if (notice.includes('+2 格')) delta -= 2;
              else if (notice.includes('−2 格')) delta += 2;
              if (delta >= 1 && delta <= 6) inferred = delta;
              break;
            }
          }
          if (inferred === null && notice.includes('陷阱') && notice.includes('−2 格')) {
            inferred = 2;
          }
          if (inferred !== null) {
            lastDieFace = inferred;
            rollingDie = true;
          }
        }
      }
    } else if (Number.isInteger(view.die) && view.die >= 1 && view.die <= 6) {
      lastDieFace = view.die;
    }
    if (view.phase === 'lobby' || view.phase === 'setup') {
      lastDieFace = 6;
      rollingDie = false;
      taskMinimized = false;
    }
    lastRevision = view.revision;
  }

  function lobby() {
    if (local) {
      return `<section class="adv-card">
        <h1>同屏冒险棋</h1>
        <p>18+ · 外圈 28 格顺时针角逐，先到王冠终点获胜。</p>
        ${counts}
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
      ? counts + button('start', '分配角色', roster.length !== targetCount || roster.some(p => !p.connected || (!p.ready && !p.isHost)))
      : `<p>本局 ${targetCount} 人</p>` + button('ready', me?.ready ? '取消准备' : '准备', !me);
    return `<section class="adv-card">
      <h1>房间 ${escape(room)} · ${PartyUI.range('adventure')}</h1>
      <p>邀请朋友在大厅输入房号加入 · 仅限 18+</p>
      ${list}
      ${controls}
    </section>`;
  }

  function setup() {
    const player = view.players[seat];
    if (!view.level) {
      if (seat !== 0) return '<section class="adv-card"><h2>等待开局</h2><p>等待 1 号玩家选择强度等级…</p></section>';
      return `<section class="adv-card">
        <h1>选择强度等级</h1>
        <p>所有人确认后开始，仅抽取所选等级的卡牌。</p>
        <label class="adv-field"><span>强度</span><select id="level">${levels.map((title, i) =>
          `<option value="${i + 1}"${levelDraft === i + 1 ? ' selected' : ''}>L${i + 1} · ${title}</option>`
        ).join('')}</select></label>
        ${button('level', '确认等级')}
      </section>`;
    }
    const ready = view.players.filter(p => p.agreed).length;
    const info = `<p>L${view.level} · ${levels[view.level - 1]} · 已确认 ${ready} / ${view.players.length}</p>`;
    if (!player || player.agreed) return `<section class="adv-card"><h2>已确认</h2>${info}<p>等待其他玩家确认…</p></section>`;
    return `<section class="adv-card">
      <h1>${local ? '请传给 ' : ''}${seat + 1} 号 · ${escape(player.role)}</h1>
      ${info}
      <label class="adv-check"><input type="checkbox" id="adult"${consentDraft.has('adult') ? ' checked' : ''}><span>我已满 18 岁</span></label>
      <label class="adv-check"><input type="checkbox" id="willing"${consentDraft.has('willing') ? ' checked' : ''}><span>我了解角色设定，自愿参与</span></label>
      <label class="adv-check"><input type="checkbox" id="canSkip"${consentDraft.has('canSkip') ? ' checked' : ''}><span>我知道可以随时跳过或暂停</span></label>
      ${button('agree', '本人确认')}
    </section>`;
  }

  function renderHud() {
    const count = view.players.length;
    const chips = view.players.map((p, index) => {
      const active = view.phase === 'playing' && view.currentPlayer === index;
      const isWinner = view.phase === 'finished' && view.winner === index;
      const meTag = room && seat === index ? '·我' : '';
      const restTag = p.rest ? '·休' : '';
      return `<div class="adv-player-chip${active || isWinner ? ' is-active' : ''}" data-seat="${index}">
        ${badge(index, active || isWinner, p.role)}
        <div class="adv-player-meta">
          <span class="adv-player-name">${escape(p.role)}${meTag}${restTag}</span>
          <span class="adv-player-stats">${p.position}/28 · ${p.score}分</span>
        </div>
      </div>`;
    }).join('');
    return `<section class="adv-hud${count >= 3 ? ' is-compact' : ''}" style="--adv-players:${count}" aria-label="玩家状态">${chips}</section>`;
  }

  function renderBoard() {
    const byPos = new Map();
    const atStart = [];
    view.players.forEach((p, index) => {
      if (!p.position) {
        atStart.push({ p, index });
      } else {
        if (!byPos.has(p.position)) byPos.set(p.position, []);
        byPos.get(p.position).push({ p, index });
      }
    });

    const activePos = view.phase === 'playing' ? view.players[view.currentPlayer]?.position : null;
    const cells = Adventure.track.map((type, i) => {
      const pos = i + 1;
      const [row, col] = RING_COORDS[i];
      const kind = TILE_KIND[type] || 'normal';
      const occupants = byPos.get(pos) || [];
      const tokensHtml = occupants.length
        ? `<span class="adv-cell-tokens${occupants.length > 1 ? ' is-multi' : ''}">${occupants.map(({ p, index }) =>
            badge(index, view.phase === 'playing' && view.currentPlayer === index, p.role, 'adv-token')
          ).join('')}</span>`
        : '';
      const cls = [
        'adv-cell',
        occupants.length ? 'has-tokens' : '',
        activePos === pos ? 'is-current-cell' : '',
      ].filter(Boolean).join(' ');
      return `<div class="${cls}" data-pos="${pos}" data-kind="${kind}" style="grid-area:${row}/${col}" title="${pos} 号格 · ${type}" aria-label="第 ${pos} 格 ${type}">
        <span class="adv-cell-num">${pos}</span>
        <span class="adv-cell-icon" aria-hidden="true">${TILE_ICONS[type] || TILE_ICONS['普通']}</span>
        ${tokensHtml}
      </div>`;
    }).join('');

    const actor = view.phase === 'finished'
      ? view.players[view.winner]
      : view.players[view.currentPlayer];
    const actorIndex = view.phase === 'finished' ? view.winner : view.currentPlayer;
    const canRoll = view.phase === 'playing' && view.step === 'roll' && seat === view.currentPlayer;
    const turnText = view.phase === 'finished'
      ? (actor ? `${escape(actor.role)} 获胜` : '本局结束')
      : (actor ? `轮到 · ${escape(actor.role)}` : '进行中');
    const levelLabel = view.level ? `L${view.level}·${levels[view.level - 1]}` : '';
    const trayCaption = view.phase === 'finished'
      ? '抵达终点'
      : rollingDie || Number.isInteger(view.die)
        ? `掷出 ${lastDieFace} 点`
        : canRoll
          ? '点击投骰'
          : (view.step === 'card' ? '任务结算' : '等待投骰');
    const noticeText = view.notice
      ? escape(view.notice)
      : (canRoll ? '点击下方金色按钮投掷骰子' : '等待当前玩家行动');
    const startDock = atStart.length
      ? `<div class="adv-start-dock" aria-label="起点等待区"><span class="adv-start-label">起点</span>${atStart.map(({ p, index }) =>
          badge(index, view.phase === 'playing' && view.currentPlayer === index, p.role, 'adv-token')
        ).join('')}</div>`
      : '';

    const center = `<div class="adv-center">
      <div class="adv-center-head">
        <span class="adv-turn-pill">${actorIndex >= 0 && actor ? badge(actorIndex, true, actor.role) : ''}<span>${turnText}</span></span>
        ${levelLabel ? `<span class="adv-level-tag">${levelLabel}</span>` : ''}
      </div>
      <div class="adv-dice-tray${canRoll ? ' is-clickable' : ''}"${canRoll ? ' data-action="roll" role="button" tabindex="0" aria-label="投掷骰子"' : ''}>
        ${renderDie(lastDieFace, rollingDie)}
        <span class="adv-tray-caption">${trayCaption}</span>
      </div>
      <div class="adv-center-foot">
        <p class="adv-notice">${noticeText}</p>
        ${startDock}
      </div>
    </div>`;

    return `<div class="adv-stage"><div class="adv-board" role="region" aria-label="冒险棋棋盘">${cells}${center}</div></div>`;
  }

  function renderDock() {
    if (view.phase === 'finished') {
      const winner = view.players[view.winner];
      if (local) {
        return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="replay">${DIE_ICON}<span>${winner ? escape(winner.role) + ' 获胜 · 再来一局' : '本局结束 · 再来一局'}</span></button></footer>`;
      }
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled><span>${winner ? escape(winner.role) + ' 率先抵达终点' : '本局结束'}</span></button></footer>`;
    }
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    if (view.step === 'roll') {
      if (mine) {
        return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="roll">${DIE_ICON}<span>投掷骰子</span></button></footer>`;
      }
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled>${DIE_ICON}<span>等待 ${escape(actor?.role || '当前玩家')} 投骰…</span></button></footer>`;
    }
    if (view.card) {
      return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" data-action="open-task"><span>查看当前任务</span></button></footer>`;
    }
    return `<footer class="adv-dock"><button type="button" class="adv-roll-btn" disabled><span>${escape(actor?.role || '对方')} 正在查看私密卡…</span></button></footer>`;
  }

  function renderTaskModal() {
    if (view.phase !== 'playing' || view.step !== 'card' || !view.card || taskMinimized) return '';
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    const isEvent = view.card.type === '事件';
    const typeLabel = `L${view.card.level} · ${isEvent ? '全员事件' : '私密' + view.card.type}`;
    const typeIcon = TILE_ICONS[view.card.type] || TILE_ICONS['事件'];
    const skipBtn = seat >= 0 ? button('skip', '跳过 −1 分', false, true) : '';

    let body;
    let actions;
    if (local && !isEvent && !revealed) {
      body = `<p class="adv-privacy-hint">请把手机交给 <strong>${escape(actor.role)}</strong>，由本人翻开私密卡。</p>`;
      actions = button('reveal', '我是' + escape(actor.role) + '，查看') + skipBtn;
    } else {
      const completeBtn = mine ? button('complete', isEvent ? '全员完成 +2 分' : '完成 +2 分 / +1 格') : '';
      body = `<blockquote class="adv-task-card">${escape(view.card.text)}</blockquote>`;
      actions = completeBtn + skipBtn;
    }

    return `<div class="adv-modal-backdrop" role="presentation">
      <div class="adv-modal" role="dialog" aria-modal="true" aria-label="${escape(typeLabel)}">
        <div class="adv-modal-head">
          <span class="adv-modal-kind">${typeIcon}<span>${escape(typeLabel)}</span></span>
          <button type="button" class="adv-modal-peek" data-action="minimize-task">看棋盘</button>
        </div>
        <div class="adv-modal-actor">
          ${badge(view.currentPlayer, true, actor.role)}
          <span>${PartyUI.avatarLabel(view.currentPlayer, actor.role, `${view.currentPlayer + 1} 号 · ${escape(actor.role)}`, roster)}</span>
        </div>
        ${body}
        <div class="adv-modal-actions">${actions}</div>
      </div>
    </div>`;
  }

  function animatePieces() {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && typeof root.querySelector === 'function') {
      view.players.forEach((p, index) => {
        const before = positions[index] ?? 0;
        const after = p.position;
        if (!after || before === after) return;
        const token = root.querySelector(`.adv-cell[data-pos="${after}"] .adv-token[data-seat="${index}"]`);
        if (!token || typeof token.animate !== 'function' || typeof token.getBoundingClientRect !== 'function') return;
        const targetCell = root.querySelector(`.adv-cell[data-pos="${after}"]`);
        const targetRect = targetCell?.getBoundingClientRect?.();
        if (!targetRect) return;
        const frames = [];
        const direction = Math.sign(after - before);
        for (let pos = before; pos !== after; pos += direction) {
          const el = pos > 0
            ? root.querySelector(`.adv-cell[data-pos="${pos}"]`)
            : root.querySelector('.adv-start-dock') || root.querySelector('.adv-center');
          const rect = el?.getBoundingClientRect?.();
          if (!rect) continue;
          const dx = (rect.left + rect.width / 2) - (targetRect.left + targetRect.width / 2);
          const dy = (rect.top + rect.height / 2) - (targetRect.top + targetRect.height / 2);
          frames.push({ transform: `translate(${dx}px, ${dy}px) scale(${pos ? 1 : 0.7})` });
        }
        frames.push({ transform: 'translate(0, 0) scale(1)' });
        if (frames.length > 1) {
          token.animate(frames, { duration: Math.min(720, frames.length * 105), easing: 'ease-out' });
        }
      });
    }
    positions = view.players.map(p => p.position);
  }

  function render() {
    syncRollTracking();
    freeze.hidden = !['setup', 'playing'].includes(view.phase) || seat < 0;
    const frozen = view.frozenBy != null;
    if (view.phase !== 'setup') consentDraft.clear();
    freeze.disabled = frozen && view.frozenBy !== seat;
    freeze.textContent = frozen ? '继续' : '暂停';
    const inGame = !frozen && ['playing', 'finished'].includes(view.phase);
    document.body?.classList?.toggle('adv-in-game', inGame);

    if (frozen) {
      root.innerHTML = `<section class="adv-card"><h2>游戏已暂停</h2><p>等待 ${view.frozenBy + 1} 号玩家恢复游戏。</p></section>`;
    } else if (view.phase === 'lobby') {
      root.innerHTML = lobby();
      const count = document.getElementById('count');
      if (count) count.value = targetCount;
    } else if (view.phase === 'setup') {
      root.innerHTML = setup();
    } else {
      root.innerHTML = renderHud() + renderBoard() + renderDock() + renderTaskModal();
      animatePieces();
    }
    rollingDie = false;
  }

  function updateLocal() {
    if (local.frozenBy !== null) seat = local.frozenBy;
    else if (local.phase === 'setup') seat = local.players.findIndex(p => !p.agreed);
    else seat = local.currentPlayer;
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
      targetCount = Number(event.target.value);
      if (room) send('set_option', { key: 'count', value: targetCount });
      render();
    } else if (event.target.id === 'level') {
      levelDraft = Number(event.target.value) || 1;
    } else if (event.target.type === 'checkbox' && ['adult', 'willing', 'canSkip'].includes(event.target.id)) {
      if (event.target.checked) consentDraft.add(event.target.id);
      else consentDraft.delete(event.target.id);
    }
  };
  root.onclick = event => {
    const target = event.target?.closest ? event.target.closest('[data-action]') : event.target;
    const action = target?.dataset?.action;
    if (!action || target.disabled) return;
    if (action === 'setup') {
      local._mode = activeMode;
      Adventure.initGame(local, targetCount, activeMode);
      return updateLocal();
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
    if (action === 'level') return move(action, { level: Number(document.getElementById('level').value) });
    if (action === 'agree') {
      const consent = {};
      for (const id of ['adult', 'willing', 'canSkip']) {
        consent[id] = document.getElementById(id).checked;
        if (!consent[id]) {
          status.textContent = '请由本人逐项确认后继续。';
          return;
        }
      }
      if (local) consentDraft.clear();
      return move(action, consent);
    }
    if (action === 'reveal') {
      revealed = true;
      return render();
    }
    move(action);
  };
  root.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target?.closest ? event.target.closest('[data-action="roll"]') : null;
    if (target && target.tagName !== 'BUTTON') {
      event.preventDefault();
      move('roll');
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
          PartyMode.applyDocumentTitle('adventure', activeMode);
        }
      }
      if (Number.isInteger(msg.playerIndex) && ['room_joined', 'player_index_updated'].includes(msg.type)) {
        seat = msg.playerIndex;
      }
      if (msg.players) roster = msg.players;
      if ([2, 3, 4].includes(msg.options?.count)) targetCount = msg.options.count;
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
