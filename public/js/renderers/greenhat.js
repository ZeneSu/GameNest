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
    return [0, 1].map(index => {
      const p = roster.find(player => player.index === index);
      if (!view.shared && !p) return '<p>等待另一位加入…</p>';
      const name = playerName(index);
      const avatar = AvatarUI.html(AvatarUI.isId(p?.avatar) ? p.avatar : 'a02', '', name);
      const role = view.round ? (index === (view.round - 1) % 2 ? '被试探者' : '守望者')
        : view.ready[index] ? '已确认' : '待确认';
      return `<p>${avatar} ${name}${!view.shared && seat === index ? '（我）' : ''} · ${role}
        ${!view.shared && p.isHost ? ' · 房主' : ''}${p && !p.connected ? ' · 离线' : ''}</p>`;
    }).join('');
  }

  function lobby(host, actor) {
    const { configured, settings, shared, ready } = view;
    const title = shared ? '同屏传机' : '房号 ' + room + ' ' + button('copy', '复制房号');
    const heading = isCouple() ? '心动试探 · 情侣模式' : '情侣绿帽·心动试探';
    const desc = isCouple()
      ? '邀约消息由系统虚构，所有回复仅在游戏内生效。仅限成年情侣自愿参与，可随时跳过或停止。'
      : '第三人由系统虚构，所有回复仅在游戏内生效。仅限成年情侣自愿参与，可随时跳过或停止。';
    let html = `<h1>${heading}</h1><p>${title} · 2 人 · 10 轮</p>
      <p>${desc}</p>${seats()}`;
    if (!configured) {
      return html + (host
        ? `<h2>${playerName(0)} · 房间边界与准备</h2>` +
          limits(settings) +
          `<label><input type="checkbox" id="consentBoth">本人已满 18 岁且自愿参与</label>` +
          `<div>${button('configure', '确认设置并准备')}</div>`
        : '等待房主设置强度和禁区');
    }
    html += `<p>房间上限 · ${levels[settings.level - 1]}，禁区 · ${settings.blocked.join('、') || '无'}</p>`;
    if (ready.every(Boolean)) {
      const together = shared || (roster.length === 2 && roster.every(p => p.connected));
      return html + (host ? button('start', together ? '开始游戏' : '等待对方重连', !together) : '等待房主开局');
    }
    if (ready[actor]) return html + '等待对方确认';
    const finalConfirm = ready.filter(Boolean).length === 1;
    return html + `<h2>${playerName(actor)} · 个人边界</h2><p>取双方最低强度，合并全部禁区。确认后自动开局。</p>
      ${limits(settings)}<label><input type="checkbox" id="consentBoth">本人已满 18 岁且自愿参与</label>
      <div>${button('agree', finalConfirm ? '确认边界并开局' : '确认边界并准备')}</div>`;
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
      if (view.chosen) return `${playerName(actor)} 的心愿已锁定，请等待对方。`;
      return `<h2>${playerName(actor)} · 私选心愿</h2><p>希望对方怎么做？点击即锁定，结算时揭晓。</p>` +
        choices('wish', actor === (round - 1) % 2 ? reactions : replies);
    }
    if (phase === 'settle') {
      return record(view.history.at(-1)) + `<h2>情侣任务</h2><blockquote>${view.task}</blockquote>
        <p>${shared ? '请先征得对方同意，完成后一键进入下一轮。' : '请先征得对方同意，双方分别确认后继续。'}</p>` +
        (view.answered[actor]
          ? '等待对方确认'
          : button('done', shared ? '已完成 · 下一轮' : '完成任务') + button('skip', shared ? '跳过 · 下一轮' : '跳过任务'));
    }
    let html = `<h2>轮到${playerName(currentPlayer)} · ${steps[phase]}</h2><p>虚构来客发来消息</p><blockquote>${view.scene}</blockquote>`;
    if (view.reply) html += `<p>被试探者回复 · ${view.reply}</p>`;
    if (actor !== currentPlayer) return html + `等待${playerName(currentPlayer)} 选择`;
    return html + (phase === 'reply' ? choices('reply', replies) : choices('react', reactions));
  }

  function content(host) {
    const { phase, outcome, round, scores, shared, handoff, currentPlayer, level } = view;
    const actor = shared ? currentPlayer : seat;
    if (phase === 'frozen') {
      return '<h1>已安全暂停</h1>' + (view.canResume ? button('resume', '确认安全，继续') : '等待发起者继续');
    }
    if (phase === 'ending') {
      return `<h1>${outcome}</h1>${host ? button('restart', '重开并重新确认') : '等待房主重开'}
        ${round ? '<p>' + values(scores) + '</p>' + view.history.map(record).join('') : ''}`;
    }
    const skip = !['lobby', 'settle'].includes(phase) ? button('skip', '跳过本轮 · 不计分') : '';
    if (handoff || (concealed && shared && actor >= 0)) {
      return `<h1>请传给玩家${actor + 1} · ${steps[phase]}</h1><p>请另一位暂时移开视线。</p>
        ${button(handoff ? 'accept' : 'show', '我是玩家' + (actor + 1) + '，确认查看')}${skip}`;
    }
    if (phase === 'lobby') return lobby(host, actor);
    const waiting = roster.some(p => !p.connected);
    return `<h1>第 ${round} / 10 轮 · ${levels[level - 1]}</h1>${seats()}<p>${values(scores)}</p>
      ${waiting ? '对方已断线，已保留座位，等待重连…' + (phase === 'settle' && !view.answered[actor] ? button('skip', '跳过任务') : '') : stage(actor)}<div class="row">${skip}</div>`;
  }

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!view || !me || leaving || pendingStop) return;
    freeze.hidden = ['frozen', 'ending'].includes(view.phase);
    stop.hidden = view.phase !== 'frozen';
    if (!['lobby', 'frozen'].includes(view.phase) || (lobbyDraft && lobbyDraft.session !== view.session)) {
      lobbyDraft = null;
    }
    board.innerHTML = '<section>' + content(me.isHost) + '</section>';
    board.dataset.session = view.session;
    board.dataset.revision = view.revision;
    if (lobbyDraft && lobbyDraft.session === view.session && board.querySelector('#consentBoth')) {
      const lvl = board.querySelector('#level');
      if (lvl && lobbyDraft.level) lvl.value = String(lobbyDraft.level);
      board.querySelectorAll('[name=blocked]').forEach(input => {
        input.checked = lobbyDraft.blocked.includes(input.value);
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
    if (action === 'configure' || action === 'agree') {
      const agreed = !!document.getElementById('consentBoth')?.checked;
      if (!agreed) {
        error.textContent = '请先勾选已满 18 岁且自愿参与，或选择离开。';
        return;
      }
      const data = {
        level: Number(document.getElementById('level').value),
        blocked: [...board.querySelectorAll('[name=blocked]:checked')].map(input => input.value),
        adult: true,
        voluntary: true,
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
    cancelChoice();
    board.replaceChildren();
    freeze.hidden = stop.hidden = true;
    view = null;
    status.textContent = '';
    error.textContent = message;
  }

  function connect() {
    if (PartyUI.redirecting) return;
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
          PartyMode.applyDocumentTitle('greenhat', activeMode);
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
  window.addEventListener('online', connect);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !leaving) connect(); });
  connect();
})();
