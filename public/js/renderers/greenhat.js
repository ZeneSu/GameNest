(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const error = document.getElementById('error');
  const freeze = document.getElementById('freeze');
  const stop = document.getElementById('stop');
  const levels = ['轻松', '进阶', '挑战'];
  const steps = {
    lobby: '确认边界', desire: '私选心愿', scene: '阅读场景',
    reply: '选择回复', reaction: '选择反应', settle: '确认任务'
  };
  const meters = ['嫉妒', '心动', '信任'];
  const effects = {
    明确拒绝: '拒绝虚构邀约，交给守望者表态',
    暧昧拉扯: '给虚构来客留下悬念，交给守望者表态',
    顺势推进: '在故事中接下邀约，交给守望者表态',
    吃醋叫停: '向伴侣表达嫉妒，叫停这次虚构邀约并结算',
    默许观察: '暂不干预伴侣的回复并结算',
    主动放行: '支持伴侣继续虚构剧情并结算',
    反客为主: '接过伴侣的话题，主导剧情并结算'
  };
  let room = new URLSearchParams(location.search).get('room');
  const localEntry = room === null;
  let localBoard;
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  let socket, seat, view, retry, pendingStop;
  let roster = [];
  let busy = false;
  let concealed = false;
  let leaving = false;
  let lobbyDraft = null;

  function button(action, text, disabled = false) {
    return `<button data-action="${action}" ${disabled ? 'disabled' : ''}>${text}</button>`;
  }

  function limits(settings) {
    return `<label>强度上限<select id="level">${levels.map((label, i) =>
      `<option value="${i + 1}" ${settings.level === i + 1 ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <fieldset><legend>禁区（可多选）</legend>${view.tags.map(tag =>
        `<label><input name="blocked" type="checkbox" value="${tag}" ${settings.blocked.includes(tag) ? 'checked' : ''}>${tag}</label>`).join('')}</fieldset>`;
  }

  function isCouple() {
    return (view?.mode || activeMode) === 'couple';
  }

  function gameHeading() {
    return isCouple() ? '心动试探 · 情侣模式' : '心动试探 · 多人模式';
  }

  function syncTitle() {
    if (typeof document === 'undefined') return;
    if (isCouple() && typeof PartyMode !== 'undefined') {
      PartyMode.applyDocumentTitle('greenhat', 'couple');
      return;
    }
    document.title = gameHeading() + ' | 烛光小聚';
  }

  function playerName(index) {
    const name = !view.shared && roster.find(player => player.index === index)?.name;
    if (!name) return isCouple() ? (typeof PartyMode !== 'undefined' ? PartyMode.coupleRoleLabel(index) : '玩家' + String.fromCharCode(65 + index)) : '玩家' + (index + 1);
    const span = document.createElement('span');
    span.textContent = name;
    return span.innerHTML;
  }

  async function copyRoom() {
    try {
      await navigator.clipboard.writeText(room);
      PartyUI.notice('房号已复制');
    } catch {
      const field = document.createElement('input');
      field.value = room;
      field.readOnly = true;
      document.body.append(field);
      field.select();
      try {
        if (!document.execCommand('copy')) throw new Error();
        PartyUI.notice('房号已复制');
      } catch {
        PartyUI.notice('请手动复制房号 ' + room);
      } finally {
        field.remove();
      }
    }
  }

  function seats() {
    const activeSeat = view.round ? view.currentPlayer : -1;
    return `<div class="gh-seats">${[0, 1].map(index => {
      const p = roster.find(player => player.index === index);
      if (!view.shared && !p) return '<div class="gh-seat-card is-waiting"><span class="gh-seat-band" aria-hidden="true"></span><p>等待另一位加入…</p></div>';
      const name = playerName(index);
      const avatar = AvatarUI.html(AvatarUI.isId(p?.avatar) ? p.avatar : 'a02', '', name);
      const role = view.round ? (index === (view.round - 1) % 2 ? '被试探者' : '守望者')
        : view.ready[index] ? '已确认' : '待确认';
      const active = view.round && index === activeSeat;
      return `<div class="gh-seat-card gh-seat-${index}${active ? ' is-active' : ''}">
        <span class="gh-seat-band" aria-hidden="true"></span>
        <div class="gh-seat-body">
          <div class="gh-seat-head">${avatar}<b class="gh-piece gh-piece-${index}">${index + 1}</b><strong class="gh-seat-name">${name}</strong>${!view.shared && seat === index ? '<em class="gh-tag">我</em>' : ''}${!view.shared && p?.isHost ? '<em class="gh-tag">房主</em>' : ''}${p && !p.connected ? '<em class="gh-tag is-off">离线</em>' : ''}</div>
          <div class="gh-seat-meta"><span class="gh-role-pill">${role}</span>${active ? '<em class="gh-turn-pill">当前回合</em>' : ''}</div>
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  function roundTrack(currentRound) {
    const milestones = { 1: '起点', 5: '中程', 10: '终章' };
    return `<div class="gh-track" aria-label="第 ${currentRound} / 10 轮进度">${Array.from({ length: 10 }, (_, idx) => {
      const step = idx + 1;
      const cls = [
        'gh-track-tile',
        milestones[step] ? 'gh-track-corner' : '',
        step < currentRound ? 'is-done' : '',
        step === currentRound ? 'is-current' : '',
      ].filter(Boolean).join(' ');
      return `<div class="${cls}"><span class="gh-track-band" aria-hidden="true"></span><b>${step}</b><small>${milestones[step] || '轮'}</small></div>`;
    }).join('')}</div>`;
  }

  function meterCards(scores) {
    return `<div class="gh-meters">${scores.map((value, i) => `<div class="gh-meter-card gh-meter-${i}">
      <span class="gh-meter-band" aria-hidden="true"></span>
      <div class="gh-meter-body">
        <div class="gh-meter-head"><span>${meters[i]}</span><strong>${value}</strong></div>
        <div class="gh-meter-bar"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></div>
      </div>
    </div>`).join('')}</div>`;
  }

  function lobby(host) {
    const { configured, settings, shared } = view;
    const title = shared ? '同屏传机' : '房号 ' + room + ' ' + button('copy', '复制房号');
    const heading = gameHeading();
    const desc = isCouple()
      ? '邀约消息由系统虚构，所有回复仅在游戏内生效。任何互动均可随时跳过或停止。'
      : '第三人由系统虚构，所有回复仅在游戏内生效。任何互动均可随时跳过或停止。';
    const together = shared || (roster.length === 2 && roster.every(p => p.connected));
    let html = `<h1>${heading}</h1><p>${title} · 2 人 · 10 轮</p>
      <p>${desc}</p>${seats()}`;
    if (!host) {
      return html + (configured
        ? `<p>房间上限 · ${levels[settings.level - 1]}，禁区 · ${settings.blocked.join('、') || '无'}</p>等待房主开局`
        : '等待房主设置强度和禁区并开局');
    }
    return html + `<h2>${playerName(0)} · 房间设置</h2>` +
      limits(settings) +
      `<div>${button('configure', together ? '开始游戏' : '等待对方加入', !together)}</div>`;
  }

  function values(numbers, delta = false) {
    return numbers.map((value, i) => meters[i] + ' ' + (delta && value > 0 ? '+' : '') + value).join(' · ');
  }

  function record(item) {
    const wishes = item.skipped ? '已跳过，本轮不计分' : item.wishes.map((wish, i) =>
      `玩家${i + 1}期待对方「${wish}」 · ${item.hits[i] ? '命中' : '未中，无惩罚'}`).join('<br>');
    return `<article><h2>第 ${item.round} 轮 · 玩家${(item.round - 1) % 2 + 1} 被试探</h2>
      <p>${item.scene || ''}</p><p>${item.reply || '未回复'} → ${item.reaction || '未表态'}</p>
      <p>${wishes}</p>${values(item.delta, true)}</article>`;
  }

  function choices(action, labels) {
    return '<div class="row gh-choices">' + labels.map(label => {
      const hint = action === 'wish' ? '点击直接锁定心愿' : (effects[label] || '');
      return `<button class="gh-choice-btn" data-action="${action}" data-choice="${label}"><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ''}</button>`;
    }).join('') + '</div>';
  }

  function stage(actor) {
    const { phase, round, currentPlayer, replies, reactions, shared } = view;
    if (phase === 'desire') {
      if (view.chosen) return `<div class="gh-deed-card"><span class="gh-deed-band" aria-hidden="true"></span><div class="gh-deed-body"><p>${playerName(actor)} 的心愿已锁定，请等待对方。</p></div></div>`;
      return `<div class="gh-deed-card"><span class="gh-deed-band" aria-hidden="true"></span><div class="gh-deed-body"><h2>${playerName(actor)} · 私选心愿</h2><p>希望对方怎么做？点击即锁定，结算时揭晓。</p>` +
        choices('wish', actor === (round - 1) % 2 ? reactions : replies) + '</div></div>';
    }
    if (phase === 'settle') {
      const taskTitle = isCouple() ? '情侣任务' : '本轮任务';
      return record(view.history.at(-1)) + `<div class="gh-deed-card gh-task-card"><span class="gh-deed-band" aria-hidden="true"></span><div class="gh-deed-body"><h2>${taskTitle}</h2><blockquote>${view.task}</blockquote>
        <p>${shared ? '请先征得对方同意，完成后一键进入下一轮。' : '请先征得对方同意，双方分别确认后继续。'}</p>` +
        (view.answered[actor]
          ? '<p>等待对方确认</p>'
          : '<div class="row">' + button('done', shared ? '已完成 · 下一轮' : '完成任务') + button('skip', shared ? '跳过 · 下一轮' : '跳过任务') + '</div>') + '</div></div>';
    }
    let html = `<div class="gh-deed-card"><span class="gh-deed-band" aria-hidden="true"></span><div class="gh-deed-body"><h2>轮到${playerName(currentPlayer)} · ${steps[phase]}</h2><p>虚构来客发来消息</p><blockquote>${view.scene}</blockquote>`;
    if (view.reply) html += `<p class="gh-reply-pill">被试探者回复 · <strong>${view.reply}</strong></p>`;
    if (actor !== currentPlayer) return html + `<p>等待${playerName(currentPlayer)} 选择</p></div></div>`;
    return html + (phase === 'reply' ? choices('reply', replies) : choices('react', reactions)) + '</div></div>';
  }

  function content(host) {
    const { phase, outcome, round, scores, shared, handoff, currentPlayer, level } = view;
    const actor = shared ? currentPlayer : seat;
    if (phase === 'frozen') {
      return '<h1>已安全暂停</h1>' + (view.canResume ? button('resume', '确认安全，继续') : '等待发起者继续');
    }
    if (phase === 'ending') {
      return `<div class="gh-banner"><span class="gh-banner-sub">${gameHeading()}</span><h1>${outcome}</h1></div>${host ? button('restart', '再来一局') : '等待房主重开'}
        ${round ? meterCards(scores) + view.history.map(record).join('') : ''}`;
    }
    const skip = !['lobby', 'settle'].includes(phase) ? button('skip', '跳过本轮 · 不计分') : '';
    if (handoff || (concealed && shared && actor >= 0)) {
      return `<div class="gh-deed-card"><span class="gh-deed-band" aria-hidden="true"></span><div class="gh-deed-body"><h1>请传给玩家${actor + 1} · ${steps[phase]}</h1><p>请另一位暂时移开视线。</p>
        <div class="row">${button(handoff ? 'accept' : 'show', '我是玩家' + (actor + 1) + '，确认查看')}${skip}</div></div></div>`;
    }
    if (phase === 'lobby') return lobby(host, actor);
    const waiting = roster.some(p => !p.connected);
    return `<div class="gh-board-shell">
      <div class="gh-header-bar"><strong class="gh-board-title">${gameHeading()}</strong><span class="gh-round-pill">第 ${round} / 10 轮 · ${levels[level - 1]}</span></div>
      ${roundTrack(round)}
      ${seats()}
      ${meterCards(scores)}
      ${waiting ? '<p class="gh-wait-note">对方已断线，已保留座位，等待重连…' + (phase === 'settle' && !view.answered[actor] ? button('skip', '跳过任务') : '') + '</p>' : stage(actor)}
      <div class="row">${skip}</div>
    </div>`;
  }

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!view || !me || leaving || pendingStop) return;
    freeze.hidden = ['frozen', 'ending'].includes(view.phase);
    stop.hidden = view.phase !== 'frozen';
    // Keep an online host's unfinished form when the partner joins.
    const form = board.querySelector('#level') && !view.shared && board.dataset.session === view.session &&
      board.dataset.revision === String(view.revision);
    const inputs = form ? [...board.querySelectorAll('input, select')] : [];
    board.innerHTML = '<section>' + content(me.isHost) + '</section>';
    board.dataset.session = view.session;
    board.dataset.revision = view.revision;
    if (form && board.querySelector('#level')) {
      board.querySelectorAll('input, select').forEach((field, index) => {
        if (!inputs[index]) return;
        if (field.type === 'checkbox') field.checked = inputs[index].checked;
        else field.value = inputs[index].value;
      });
      const consentBox = board.querySelector('#consentBoth');
      if (consentBox) consentBox.checked = !!lobbyDraft.consentBoth;
    }
  }

  board.onchange = () => {
    if (!view || view.phase !== 'lobby' || !board.querySelector('#consentBoth')) return;
    lobbyDraft = {
      session: view.session,
      level: Number(document.getElementById('level')?.value || 1),
      blocked: [...board.querySelectorAll('[name=blocked]:checked')].map(input => input.value),
      consentBoth: !!document.getElementById('consentBoth')?.checked,
    };
  };

  function send(type, data) {
    if (localEntry) return localBoard?.send(type, data);
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function submit(action, extra = {}) {
    busy = true;
    board.replaceChildren();
    error.textContent = '';
    status.textContent = '正在提交…';
    send('game_move', { session: view.session, revision: view.revision, action, ...extra });
  }

  board.onclick = ({ target }) => {
    const btn = target.closest?.('button[data-action]') || target;
    const action = btn?.dataset?.action;
    if (!action || busy || !view) return;
    if (action === 'copy') return copyRoom();
    concealed = false;
    if (action === 'show') return render();
    if (action === 'configure') {
      const data = {
        level: Number(document.getElementById('level').value),
        blocked: [...board.querySelectorAll('[name=blocked]:checked')].map(input => input.value),
      };
      lobbyDraft = null;
      return submit(action, data);
    }
    if (['wish', 'reply', 'react'].includes(action)) {
      const choice = btn.dataset.choice || btn.textContent;
      return submit(action, { choice });
    }
    submit(action);
  };

  document.getElementById('rules').onclick = () => showGameTutorial('greenhat');
  freeze.onclick = () => {
    if (!view || pendingStop) return;
    closeGameTutorial();
    freeze.hidden = true;
    submit('freeze');
  };
  stop.onclick = () => {
    if (!view || pendingStop) return;
    closeGameTutorial();
    pendingStop = view.session;
    freeze.hidden = stop.hidden = true;
    submit('stop');
    view = null;
  };

  function cancelChoice() {
    document.querySelector('dialog.party-dialog[open]')?.close('cancel');
  }

  function hide() {
    if (view?.shared) {
      cancelChoice();
      concealed = true;
      render();
    }
  }
  window.addEventListener('pagehide', hide);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', hide);

  function forget() {
    try { sessionStorage.removeItem('greenhat-' + room); } catch {}
  }

  document.getElementById('leave').onclick = event => {
    if (localEntry) { localBoard?.close(); return; }
    event.preventDefault();
    leaving = true;
    clearTimeout(retry);
    forget();
    view = null;
    cancelChoice();
    board.replaceChildren();
    freeze.hidden = stop.hidden = true;
    socket.onclose = null;
    send('leave_room');
    socket.close();
    location.replace(typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', activeMode) : '/');
  };

  function fail(message) {
    PartyUI.end();
    cancelChoice();
    board.replaceChildren();
    freeze.hidden = stop.hidden = true;
    view = null;
    status.textContent = '';
    error.textContent = message;
  }

  function connect() {
    if (localEntry || PartyUI.redirecting) return;
    if (retry && typeof clearTimeout === 'function') clearTimeout(retry);
    retry = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    let token;
    try { token = sessionStorage.getItem('greenhat-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return fail('无法恢复座位，请检查会话存储。');
    let joined = false;
    busy = false;
    status.textContent = '正在连接房间…';
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'greenhat', shared: true, mode: activeMode, lang: 'zh' })
      : send('join_room', { game: 'greenhat', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      if (leaving) return;
      const msg = JSON.parse(event.data);
      if (msg.type === 'game_switched') {
        leaving = true;
        PartyUI.end();
        PartyUI.handleGameSwitched?.(socket, msg);
        return;
      }
      if (['room_created', 'room_joined', 'error', 'kicked', 'seat_replaced'].includes(msg.type)) PartyUI.end();
      if (['kicked', 'seat_replaced'].includes(msg.type) || (msg.type === 'error' && !joined)) {
        socket.onclose = null;
        socket.close();
        forget();
        PartyUI.notice(msg.message || '房间或座位已失效。');
        return fail('房间或座位已失效，请回大厅重新加入。');
      }
      if (msg.type === 'error') {
        if (pendingStop) return socket.close();
        busy = false;
        status.textContent = '';
        error.textContent = msg.message;
        return render();
      }
      if (msg.type === 'room_created') {
        room = msg.roomId;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) activeMode = msg.mode;
        try {
          sessionStorage.setItem('greenhat-' + room, msg.resumeToken);
          history.replaceState({ board: 'greenhat-' + room }, '', '?room=' + room + '&mode=' + encodeURIComponent(activeMode));
        } catch {
          socket.onclose = null;
          send('leave_room');
          socket.close();
          return fail('请允许会话存储后重新进入。');
        }
      }
      if (['room_created', 'room_joined'].includes(msg.type)) {
        joined = true;
        seat = msg.playerIndex;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
          syncTitle();
        }
        concealed = msg.type === 'room_joined';
      }
      if (msg.players) roster = msg.players;
      if (msg.type === 'host_changed') roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      if (msg.state) {
        if (pendingStop === msg.state.session) {
          if (msg.type === 'room_joined') send('game_move', { session: pendingStop, action: 'stop' });
          return;
        }
        pendingStop = null;
        busy = false;
        if (view && (view.session !== msg.state.session || view.revision !== msg.state.revision)) cancelChoice();
        view = msg.state;
        if (['ending', 'frozen'].includes(view.phase)) closeGameTutorial();
        if (document.hidden) concealed = true;
        status.textContent = error.textContent = '';
      }
      if (!busy && (msg.players || msg.state || msg.type === 'host_changed')) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'greenhat',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: !view?.shared && view?.phase !== 'frozen',
        });
        render();
      }
    };
    socket.onclose = () => {
      busy = false;
      fail('连接中断，正在重连…');
      retry = setTimeout(connect, 1200);
    };
  }
  syncTitle();
  window.addEventListener('online', connect);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !leaving) connect(); });
  if (localEntry) {
    document.getElementById('leave').href = PartyMode.withMode('/', activeMode);
    try {
      localBoard = GNLocalBoard.open('greenhat', activeMode, next => {
        seat = next.seat;
        roster = next.players;
        busy = false;
        pendingStop = null;
        if (view && (view.session !== next.state.session || view.revision !== next.state.revision)) cancelChoice();
        view = next.state;
        if (['ending', 'frozen'].includes(view.phase)) closeGameTutorial();
        if (next.restored || document.hidden) concealed = true;
        status.textContent = '';
        error.textContent = next.error ? '操作已过期或不符合当前阶段，请重新选择。' : '';
        PartyUI.end();
        render();
      });
      localBoard.start();
    } catch {
      PartyUI.end();
      error.textContent = '游戏加载失败，请刷新页面重试。';
    }
  } else connect();
})();
