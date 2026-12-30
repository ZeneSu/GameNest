(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const levels = ['轻松', '进阶', '挑战'];
  const swapRoles = {
    ANCHOR: '正宫', CONFIDANT: '暗线', AUDITOR: '账房', WILDCARD: '变量席'
  };
  const coupleRoles = {
    ANCHOR: '玩家A', CONFIDANT: '玩家B', AUDITOR: '玩家C', WILDCARD: '玩家D'
  };
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  function roleNames() {
    const mode = view?.mode || options?.mode || activeMode;
    return mode === 'couple' ? coupleRoles : swapRoles;
  }
  const labels = { open: '明账', secret: '暗账', admit: '认账', hedge: '对冲', expose: '揭账', skip: '跳过' };
  function guideHtml() {
    const mode = view?.mode || options?.mode || activeMode;
    const roleIntro = mode === 'couple'
      ? '<p>每回合按人数顺移席位，双方都要独立记账、表态，最后由玩家A翻到下一回合。</p>'
      : `<p>按人数取前 2–4 个角色，每回合顺移一席，所有人都要独立记账、表态。</p>
      <p>正宫 · 守护情侣约定，负责翻到下一页。<br>暗线 · 扮演秘密邀约的来客。<br>
      账房 · 从旁观察，猜哪笔账有人附和。<br>变量席 · 可以反着大家的心思下注。</p>`;
    return `<details data-rules><summary>玩法与得分说明</summary>
      ${roleIntro}
      <p><strong>第一步·记账：</strong>看完自己的密语卡，私下选「明账（公开坦白）」或「暗账（私下保留）」。结算时只公开选了明账还是暗账，密语内容永远保密。</p>
      <p><strong>第二步·表态得分：</strong>猜测其他参与本轮的同伴有没有和你记了同一种账：</p>
      <p>• <strong>认账（稳拿）</strong>：不猜同伴，直接得 <strong>+1 分</strong>（余额 +1）。<br>
      • <strong>对冲（猜同账）</strong>：猜「至少有 1 位同伴和我选的一样」→ 猜中得 <strong>+2 分</strong>（余额 +2），猜错得 <strong>0 分</strong>（余额 −1）。<br>
      • <strong>揭账（猜独账）</strong>：猜「没有同伴和我选的一样，我是独一份」→ 猜中得 <strong>+2 分</strong>（余额 +2），猜错得 <strong>0 分</strong>（余额 −1）。<br>
      • <strong>跳过</strong>：本轮不参与比对，得分与余额都不变；若其他人都跳过，对冲和揭账都无法猜中。</p>
      <p><strong>总分与余额的区别：</strong>总分只加不减（每轮 0 / +1 / +2），<strong>终局只按总分排名</strong>（同分并列）；余额记录猜中加分、猜错 −1 的盈亏走势，仅供复盘参考，不影响名次。</p></details>`;
  }
  let room = new URLSearchParams(location.search).get('room');
  const localEntry = room === null;
  let localBoard;
  let socket;
  let seat;
  let roster = [];
  let options = {};
  let view;
  let concealed = false;
  let freezeRevision = null;

  function seatLabel(index, showName = false) {
    return PartyUI.seatLabel(index, options.shared ? [] : roster, showName);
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
    if (!window.partyLimits?.ledgeraffair) return '<section>人数信息加载失败，请刷新页面重试。</section>';
    const count = options.shared ? select('count', '人数', PartyUI.countOptions('ledgeraffair'), options.count) : '';
    const seats = options.shared ? '' : roster.map(p => {
      const role = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me.isHost && !p.connected ? button('remove-' + p.index, '移除离线座位', false, true) : '';
      return `<p>${seatLabel(p.index)} · ${role}${p === me ? '（我）' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const level = options.level ?? 1;
    const ready = options.shared || (roster.length >= window.partyLimits.ledgeraffair.minPlayers && roster.every(p => p.connected && (p.isHost || p.ready)));
    const controls = me.isHost
      ? count + select('level', '密语等级', levels.map((name, i) => [i + 1, name]), level) + button('start', '开始游戏', !ready)
      : `<p>密语等级 · ${levels[level - 1]}</p>` + button('ready', me.ready ? '取消准备' : '准备');
    return `<section><h1>${options.shared ? '同屏轮玩' : '房间 ' + room} · ${PartyUI.range('ledgeraffair')}</h1>
      <p>${options.shared ? '交接时请把设备传给指定玩家。' : '邀请朋友在大厅输入六位房号加入。'}</p>
      <p>${activeMode === 'couple' ? '双方共玩 4 回合。' : '2 人玩 4 回合，3–4 人玩 6 回合。'}角色自动轮换，先私下记账，再猜同伴的选择。</p>
      <p>${options.shared ? '请选择人数和等级后开局。' : me.isHost ? '请房主选好等级，等全员准备后开局。' : '请确认等级后准备，等待房主开局。'}</p>
      ${seats}<div class="row">${controls}</div>${guideHtml()}</section>`;
  }

  function page({ round, entries }) {
    const roles = roleNames();
    const rows = entries.map(entry => {
      if (!entry.draft) {
        return `<p>${seatLabel(entry.seat)} ${roles[entry.role]} · 已跳过 · 得分 +0 · 余额不变（${entry.balance}）</p>`;
      }
      const outcome = entry.call === 'admit' ? '稳拿' : entry.points > 0 ? '猜中' : '猜错';
      const choice = `${labels[entry.draft]} · ${labels[entry.call]}（${outcome}）`;
      return `<p>${seatLabel(entry.seat)} ${roles[entry.role]} · ${choice} · 得分 +${entry.points} · 余额 ${entry.delta >= 0 ? '+' : ''}${entry.delta} → ${entry.balance}</p>`;
    });
    return `<article><h2>第 ${round} 回合</h2>${rows.join('')}</article>`;
  }

  function results(me) {
    const ranking = [...view.players].sort((a, b) => b.score - a.score);
    const scores = ranking.map(player => {
      const rank = ranking.findIndex(p => p.score === player.score) + 1;
      return `<p>第 ${rank} 名 · ${seatLabel(player.seat)} · 总分 ${player.score} 分 · 余额 ${player.balance}</p>`;
    }).join('');
    return `<section><h1>终局排名 · ${view.notice}</h1>
      <p>按总分从高到低排名（同分并列）；余额记录每轮猜中加分、猜错 −1 的盈亏走势，不影响名次。</p>
      ${scores}
      ${me.isHost ? button('restart', '再来一局 · 返回房间') : '等待房主返回房间'}
      <h2>账本总览</h2>${view.ledger.map(page).join('')}</section>`;
  }

  function choices(actor) {
    const player = view.players[actor];
    if (view.handoff || concealed) {
      return `<h2>${view.shared ? '请把设备交给' : '请由'} ${seatLabel(actor)}，确认后查看</h2>
        ${button(view.handoff ? 'accept' : 'show', '我是 ' + (actor + 1) + ' 号，确认查看')}`;
    }
    if (player.submitted) return '<p>已提交，请等待其他玩家。</p>';
    const roles = roleNames();
    const who = `${seatLabel(actor)} · ${roles[view.mine.role]}`;
    const drafting = view.phase === 'LEDGER_DRAFT';
    const options = drafting
      ? button('open', '记明账 · 公开坦白') + button('secret', '记暗账 · 私下保留')
      : button('admit', '认账（稳拿 +1 分）') + button('hedge', '对冲（猜有同伴同选 → +2 分）') + button('expose', '揭账（猜没人同选 → +2 分）');
    return `<p>${who}，${drafting ? '看完密语后，请私下选一种记账方式（密语不公开）。' : '你刚才记了「' + labels[view.mine.draft] + '」，请选择本轮表态：'}</p>
      <blockquote>${levels[view.level - 1]} · ${view.mine.card.text}</blockquote>
      ${drafting ? '' : '<p>认账稳得 +1 分（余额 +1）；对冲/揭账猜中得 +2 分（余额 +2），猜错得 0 分（余额 −1），且至少需 1 位同伴未跳过。终局只按总分排名。</p>'}
      <div class="row">${options}${button('skip', '跳过本回合', false, true)}</div>`;
  }

  function play(me) {
    if (view.phase === 'MATCH_END') return results(me);
    if (view.frozenBy !== null || freezeRevision !== null) {
      const controls = view.frozenBy === null ? '正在暂停…' : view.shared || view.frozenBy === seat
        ? button('resume', '确认安全，继续') + button('end', '安全结束', false, true)
        : '等待 ' + (view.frozenBy + 1) + ' 号选择继续或结束';
      return `<section><h1>暂停 · 密语已遮蔽</h1><div class="row">${controls}</div></section>`;
    }
    const actor = view.shared ? view.currentPlayer : seat;
    if (view.phase === 'REVEAL_SETTLE') {
      const next = view.round === view.totalRounds ? '查看终局排名' : '进入下一回合';
      const anchorName = roleNames().ANCHOR;
      return `<section><h1>对账结算</h1><p>请大家核对结果，由${anchorName} ${seatLabel(view.currentPlayer)}翻页。</p>
        ${page(view.ledger.at(-1))}
        ${actor === view.currentPlayer ? button('next', next) : '等待' + anchorName + '翻页'}${guideHtml()}</section>`;
    }
    const title = `第 ${view.round} / ${view.totalRounds} 回合 · ${view.phase === 'LEDGER_DRAFT' ? '暗盘派发' : '双盲表态'}`;
    const scores = view.players.map(p => {
      return `<article>${seatLabel(p.seat)}<br>${p.score} 分 · 余额 ${p.balance} · ${p.submitted === undefined ? '保密' : p.submitted ? '已提交' : '待提交'}</article>`;
    });
    return `<section><h1>${title}</h1>${choices(actor)}${guideHtml()}</section><div class="seats">${scores.join('')}</div>`;
  }

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const active = view && !['LOBBY_READY', 'MATCH_END'].includes(view.phase);
    freeze.hidden = !active;
    freeze.disabled = freezeRevision !== null || (active && view.frozenBy !== null);
    board.innerHTML = view && view.phase !== 'LOBBY_READY' ? play(me) : lobby(me);
  }

  function requestFreeze() {
    freezeRevision = view.revision;
    render();
    send('game_move', { action: 'freeze', revision: freezeRevision });
  }
  freeze.onclick = requestFreeze;
  board.onchange = ({ target }) => send('set_option', { key: target.id, value: target.id === 'count' && activeMode === 'couple' ? 2 : Number(target.value) });
  board.onclick = ({ target }) => {
    const action = target.dataset.action;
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
    if (view.shared) {
      concealed = !!view.mine;
      board.textContent = '内容已遮蔽，正在交接…';
    }
    send('game_move', { action, revision: view.revision });
  };

  function hideCard() {
    if (!view?.mine || concealed) return;
    concealed = true;
    render();
  }
  window.addEventListener('blur', hideCard);
  window.addEventListener('pagehide', hideCard);
  document.addEventListener('visibilitychange', hideCard);

  function clearBoard(message) {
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
      try { sessionStorage.removeItem('ledgeraffair-' + room); } catch {}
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
    try { token = sessionStorage.getItem('ledgeraffair-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clearBoard('无法恢复座位，请检查会话存储。');
    let joined = false;
    if (!hasJoinedOnce) PartyUI.begin('正在连接房间');
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'ledgeraffair', shared: true, mode: activeMode, lang: 'zh' })
      : send('join_room', { game: 'ledgeraffair', roomId: room, resumeToken: token });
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
        try { sessionStorage.removeItem('ledgeraffair-' + room); } catch {}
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
          sessionStorage.setItem('ledgeraffair-' + room, msg.resumeToken);
          history.replaceState({ board: 'ledgeraffair-' + room }, '', '?room=' + room + '&mode=' + encodeURIComponent(activeMode));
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
        if (view.frozenBy !== null || view.phase === 'MATCH_END') freezeRevision = null;
        concealed = !!view.mine && (concealed || msg.type === 'room_joined' || document.hidden);
        status.textContent = '';
      }
      if (joined && (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type))) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'ledgeraffair',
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
      localBoard = GNLocalBoard.open('ledgeraffair', activeMode, next => {
        seat = next.seat;
        roster = next.players;
        options = next.options;
        view = next.state;
        freezeRevision = null;
        concealed = !!view?.mine && (next.restored || document.hidden);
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
