(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const phases = { apply: '抽卡宣读', authorize: '长按许可', execute: '执行', report: '回报' };
  const results = { grant: '已长按许可', deny: '已拒绝，无需执行', skipped: '已跳过，无需执行', executed: '已执行，等待回报' };
  const levels = ['轻松', '交流', '深谈'];
  const HOLD_MS = 800;
  let room = new URLSearchParams(location.search).get('room');
  const localEntry = room === null;
  let localBoard;
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  let socket;
  let seat;
  let roster = [];
  let options = {};
  let view;
  let receivedAt;
  let concealed = false;
  let freezeRevision = null;
  let holdTimer = null;
  let holdTick = null;
  let holdActive = false;

  function cancelHold(showEarlyHint = false) {
    const wasHolding = holdActive;
    holdActive = false;
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (holdTick) {
      clearInterval(holdTick);
      holdTick = null;
    }
    const btn = board.querySelector?.('.perm-hold-btn');
    const fill = btn?.querySelector?.('.perm-hold-fill');
    const label = btn?.querySelector?.('.perm-hold-label');
    const hint = board.querySelector?.('#permHoldHint');
    if (btn) {
      btn.classList?.remove('is-holding');
      btn.setAttribute?.('aria-pressed', 'false');
    }
    if (fill?.style) fill.style.width = '0%';
    if (label) label.textContent = '长按许可（0.8 秒）';
    if (showEarlyHint && wasHolding && hint) {
      hint.textContent = '松手过早，请持续按住约 0.8 秒确认许可。';
    }
  }

  function seatLabel(index) {
    return PartyUI.seatLabel(index, options.shared ? [] : roster);
  }

  function send(type, data = {}) {
    if (localEntry) return localBoard?.send(type, data);
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function button(action, label, disabled = false, secondary = false) {
    return `<button data-action="${action}" class="${secondary ? 'secondary' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  }

  function select(key, title, values, selected) {
    return `<label>${title}<select id="${key}">${values.map(([value, label]) =>
      `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
  }

  function lobby(me) {
    if (!window.partyLimits?.permission) return '<section>人数信息加载失败，请刷新页面重试。</section>';
    const count = options.shared ? select('count', '人数', PartyUI.countOptions('permission'), options.count) : '';
    const seats = options.shared ? '' : roster.map(p => {
      const role = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me.isHost && !p.connected ? button('remove-' + p.index, '移除离线座位', false, true) : '';
      return `<p>${seatLabel(p.index)} · ${role}${p === me ? '（我）' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const level = options.level ?? 1;
    const ready = options.shared || (roster.length >= window.partyLimits.permission.minPlayers && roster.every(p => p.connected && (p.isHost || p.ready)));
    const controls = me.isHost
      ? count + select('level', '最高等级', levels.map((name, i) => [i + 1, name]), level) + button('start', '开始游戏', !ready)
      : `<p>最高等级 · ${levels[level - 1]}</p>` + button('ready', me.ready ? '取消准备' : '准备');
    return `<section><h1>${options.shared ? '同屏共玩' : '房间 ' + room} · ${PartyUI.range('permission')}</h1>
      <p>${options.shared ? '一人抽卡口头宣读，对方直接长按许可，全程无需反复传机。' : '邀请朋友在大厅输入六位房号加入。'}</p>
      <p>仅限 18 岁以上自愿参与。</p>
      <details data-rules><summary>玩法与计分</summary><p>共 10 回合，轮流由一人抽卡并口头宣读，下一席长按许可确认（同屏免传机）。申请者执行并回报后得 1 分。拒绝、跳过和中止均不扣分。</p></details>
      ${seats}${controls}</section>`;
  }

  function phaseGuide() {
    if (!view.shared && seat !== view.currentPlayer) return '';
    switch (view.phase) {
      case 'apply':
        return view.shared
          ? `<p class="perm-guide"><strong>一人抽卡 · 口头宣读</strong>：由 ${seatLabel(view.applicant)} 持机口头念出下方指令给 ${seatLabel(view.authorizer)}，无需传机。</p>`
          : `<p class="perm-guide"><strong>抽卡宣读</strong>：查看本回合指令，确认后发起申请。</p>`;
      case 'authorize':
        if (view.result) return '';
        return view.shared
          ? `<p class="perm-guide"><strong>对方长按许可</strong>：请 ${seatLabel(view.authorizer)} 直接长按下方许可键确认（无需接过手机），或随时点拒绝/跳过。</p>`
          : `<p class="perm-guide"><strong>长按许可</strong>：请长按下方按钮确认许可，或随时拒绝/跳过。</p>`;
      case 'execute':
        return view.result === 'grant'
          ? `<p class="perm-guide"><strong>执行指令</strong>：${seatLabel(view.applicant)} 完成后点击“已执行”。</p>`
          : '';
      case 'report':
        return `<p class="perm-guide"><strong>回报结算</strong>：确认本回合完成情况并进入下一回合。</p>`;
      default:
        return '';
    }
  }

  function actions() {
    if (!view.shared && seat !== view.currentPlayer) return `<p>等待 ${seatLabel(view.currentPlayer)}操作</p>`;
    if (view.handoff || concealed) {
      return `<h2>${view.shared ? '屏幕已临时遮蔽，请由 ' : '请由 '}${seatLabel(view.currentPlayer)}继续操作</h2>
        ${button(view.handoff ? 'accept' : 'show', '继续查看')}`;
    }
    const skip = button('skip', '跳过', false, true);
    switch (view.phase) {
      case 'apply': return button('apply', view.shared ? '已口头宣读，请对方许可' : '提交申请') + skip;
      case 'authorize': return view.result ? button('ack', '确认免授权')
        : `<div class="perm-hold-wrap">
            <button type="button" class="perm-hold-btn" data-hold-action="grant" data-hold-ms="${HOLD_MS}" aria-pressed="false" aria-label="长按 0.8 秒确认许可">
              <span class="perm-hold-fill" aria-hidden="true"></span>
              <span class="perm-hold-label">长按许可（0.8 秒）</span>
            </button>
            <p class="perm-hold-hint" id="permHoldHint" aria-live="polite">按住约 0.8 秒即确认许可；松手即取消，防止误触。</p>
          </div>` + button('deny', '拒绝', false, true) + skip;
      case 'execute': return view.result === 'grant' ? button('execute', '已执行') + skip : button('ack', '确认免执行');
      case 'report': return view.result === 'executed' ? button('report', '回报完成 · 得 1 分') + skip : button('report', '回报未执行');
    }
  }

  function play(me) {
    const scores = view.players.map((player, index) =>
      `<article class="${index === view.currentPlayer ? 'active' : ''}">${seatLabel(index)}${!view.shared && index === seat ? '（我）' : ''} · ${player.score} 分</article>`
    ).join('');
    if (view.phase === 'finished') {
      const winners = view.winners.map(seatLabel).join('、');
      return `<section><h1>${view.notice}</h1>${winners ? '<p>最高分 · ' + winners + '</p>' : ''}
        ${me.isHost ? button('restart', '返回房间') : '等待房主返回房间'}</section><div class="seats">${scores}</div>`;
    }
    const frozen = view.frozenBy !== null;
    const header = `<h1>第 ${view.round} / 10 回合 · ${phases[view.phase]}</h1>
      <p>宣读 / 申请 ${seatLabel(view.applicant)} · 许可方 ${seatLabel(view.authorizer)} · <span id="clock"></span></p>`;
    if (frozen || freezeRevision !== null) {
      const controls = frozen && (view.shared || view.frozenBy === seat)
        ? button('resume', '确认安全，继续') + button('end', '安全结束', false, true)
        : frozen ? '等待暂停发起者选择继续或结束' : '正在暂停…';
      return `<section>${header}<h2>${frozen ? '已暂停' : '正在暂停'} · 指令已遮蔽</h2><div class="row">${controls}</div></section>`;
    }
    const card = view.card && !concealed ? `<blockquote>${levels[view.card.level - 1]} · ${view.card.text}</blockquote>` : '';
    return `<section>${header}${phaseGuide()}${view.result ? '<p>' + results[view.result] + '</p>' : ''}${card}
      <div class="row">${actions()}</div></section><div class="seats">${scores}</div>`;
  }

  function bindHoldGrant() {
    const btn = board.querySelector?.('.perm-hold-btn');
    if (!btn) return;
    const fill = btn.querySelector?.('.perm-hold-fill');
    const label = btn.querySelector?.('.perm-hold-label');
    const hint = board.querySelector?.('#permHoldHint');

    function startHold(event) {
      if (!view || view.phase !== 'authorize' || view.result || view.frozenBy !== null || freezeRevision !== null || holdActive) return;
      event?.preventDefault?.();
      if (event?.pointerId != null) btn.setPointerCapture?.(event.pointerId);
      const expectedRev = view.revision;
      const startedAt = Date.now();
      holdActive = true;
      btn.classList?.add('is-holding');
      btn.setAttribute?.('aria-pressed', 'true');
      if (label) label.textContent = '按住许可中…';
      if (hint) hint.textContent = '继续按住，即将确认许可…';

      holdTick = setInterval(() => {
        if (!holdActive) return;
        const pct = Math.min(100, Math.round(((Date.now() - startedAt) / HOLD_MS) * 100));
        if (fill?.style) fill.style.width = pct + '%';
        if (label) label.textContent = `按住许可中… ${pct}%`;
      }, 40);

      holdTimer = setTimeout(() => {
        if (!holdActive) return;
        holdActive = false;
        if (holdTick) {
          clearInterval(holdTick);
          holdTick = null;
        }
        holdTimer = null;
        if (fill?.style) fill.style.width = '100%';
        if (label) label.textContent = '已许可';
        btn.classList?.remove('is-holding');
        btn.setAttribute?.('aria-pressed', 'false');
        if (view && view.revision === expectedRev && view.phase === 'authorize' && !view.result && view.frozenBy === null && freezeRevision === null) {
          send('game_move', { action: 'grant', revision: expectedRev });
        }
      }, HOLD_MS);
    }

    btn.onpointerdown = startHold;
    btn.onpointerup = () => cancelHold(true);
    btn.onpointercancel = () => cancelHold(true);
    btn.onpointerleave = () => cancelHold(true);
    btn.onkeydown = event => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) startHold(event);
    };
    btn.onkeyup = event => {
      if (event.key === 'Enter' || event.key === ' ') cancelHold(true);
    };
    btn.onclick = event => {
      event?.preventDefault?.();
    };
  }

  function tick() {
    const clock = document.getElementById('clock');
    if (!clock) return;
    if (freezeRevision !== null) return;
    const delta = view.frozenBy === null ? performance.now() - receivedAt : 0;
    clock.textContent = Math.floor((view.elapsed + delta) / 1000) + ' 秒';
  }
  setInterval(tick, 500);

  function render() {
    cancelHold(false);
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const active = !!phases[view?.phase];
    freeze.hidden = !active;
    freeze.disabled = freezeRevision !== null || (active && view.frozenBy !== null);
    board.innerHTML = view && view.phase !== 'lobby' ? play(me) : lobby(me);
    bindHoldGrant();
    tick();
  }

  function requestFreeze() {
    cancelHold(false);
    freezeRevision = view.revision;
    render();
    send('game_move', { action: 'freeze', revision: freezeRevision });
  }
  freeze.onclick = requestFreeze;
  board.onchange = ({ target }) => send('set_option', { key: target.id, value: target.id === 'count' && activeMode === 'couple' ? 2 : Number(target.value) });
  board.onclick = ({ target }) => {
    const btn = target.closest?.('button[data-action]') || target;
    const action = btn?.dataset?.action;
    if (!action) return;
    if (action === 'show') {
      concealed = false;
      return render();
    }
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'start') {
      if (PartyUI.begin('正在开局')) {
        if (options.shared && activeMode === 'couple' && options.count !== 2) send('set_option', { key: 'count', value: 2 });
        send('start_game');
      }
      return;
    }
    if (action === 'ready') return send('player_ready');
    if (action === 'restart') return send('return_to_room');
    send('game_move', { action, revision: view.revision });
  };

  function hideCard() {
    cancelHold(false);
    if (!view?.card || concealed) return;
    concealed = true;
    render();
  }
  window.addEventListener('blur', hideCard);
  window.addEventListener('pagehide', hideCard);
  document.addEventListener('visibilitychange', hideCard);

  function clearBoard(message) {
    cancelHold(false);
    board.replaceChildren();
    view = null;
    freeze.hidden = true;
    PartyUI.end();
    status.textContent = message;
    PartyUI.notice(message);
  }

  leave.onclick = event => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    event.preventDefault();
    PartyUI.dialog('离开房间', PartyUI.leaveHint, () => {
      if (socket.readyState !== WebSocket.OPEN) return PartyUI.notice('正在重连，请稍后再试');
      socket.onclose = null;
      send('leave_room');
      try { sessionStorage.removeItem('permission-' + room); } catch {}
      socket.close();
      location.replace(typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', activeMode) : '/');
    });
  };

  let retryTimer = null;
  let hasJoinedOnce = false;
  function connect() {
    if (localEntry || PartyUI.redirecting) return;
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    let token;
    try { token = sessionStorage.getItem('permission-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clearBoard('无法恢复座位，请检查会话存储。');
    let joined = false;
    if (!hasJoinedOnce) PartyUI.begin('正在连接房间');
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'permission', shared: true, mode: activeMode, lang: 'zh' })
      : send('join_room', { game: 'permission', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'game_switched') {
        PartyUI.end();
        PartyUI.handleGameSwitched?.(socket, msg);
        return;
      }
      if (['room_created', 'room_joined', 'game_started', 'game_state', 'error'].includes(msg.type)) PartyUI.end();
      if (['kicked', 'seat_replaced'].includes(msg.type) || (msg.type === 'error' && !joined)) {
        socket.onclose = null;
        socket.close();
        try { sessionStorage.removeItem('permission-' + room); } catch {}
        return clearBoard(msg.message || '房间或座位已失效，请回大厅重新加入。');
      }
      if (msg.type === 'error') {
        // A concurrent move may have advanced the revision before Freeze arrived.
        if (freezeRevision !== null && view.revision !== freezeRevision && msg.code === 'g_invalid_action') {
          return requestFreeze();
        }
        freezeRevision = null;
        render();
        PartyUI.notice(msg.code === 'g_invalid_action' ? '操作无效，请按当前阶段重试。' : msg.message);
        return;
      }
      if (msg.type === 'room_created') {
        room = msg.roomId;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) activeMode = msg.mode;
        try {
          sessionStorage.setItem('permission-' + room, msg.resumeToken);
          history.replaceState({ board: 'permission-' + room }, '', '?room=' + room + '&mode=' + encodeURIComponent(activeMode));
        } catch {
          socket.onclose = null;
          socket.close();
          return clearBoard('请允许会话存储后重新进入。');
        }
      }
      if (['room_created', 'room_joined'].includes(msg.type)) {
        joined = true;
        hasJoinedOnce = true;
        seat = msg.playerIndex;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
        }
        freezeRevision = null;
        status.textContent = '';
      }
      if (msg.type === 'player_index_updated') seat = msg.playerIndex;
      if (msg.players) roster = msg.players;
      if (msg.options) options = msg.options;
      if (msg.type === 'host_changed') roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      if (msg.type === 'room_update' && msg.phase === 'lobby') view = null;
      if (msg.state) {
        view = msg.state;
        receivedAt = performance.now();
        if (view.frozenBy !== null || view.phase === 'finished') freezeRevision = null;
        concealed = !!view.card && (msg.type === 'room_joined' || document.hidden);
        status.textContent = '';
      }
      if (joined && (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type))) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'permission',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: !options.shared && view?.frozenBy == null,
        });
        render();
      }
    };
    socket.onclose = () => {
      clearBoard('连接中断，正在重连…');
      retryTimer = setTimeout(connect, 1200);
    };
  }
  window.addEventListener('online', connect);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
  if (localEntry) {
    leave.href = PartyMode.withMode('/', activeMode);
    try {
      localBoard = GNLocalBoard.open('permission', activeMode, next => {
        seat = next.seat;
        roster = next.players;
        options = next.options;
        view = next.state;
        freezeRevision = null;
        receivedAt = performance.now();
        concealed = !!view?.card && (next.restored || document.hidden);
        status.textContent = '';
        PartyUI.end();
        render();
        if (next.error) PartyUI.notice('操作无效，请按当前阶段重试。');
      });
      localBoard.start();
    } catch {
      PartyUI.end();
      status.textContent = '游戏加载失败，请刷新页面重试。';
    }
  } else connect();
})();
