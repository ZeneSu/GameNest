(() => {
  const local = document.getElementById('coupleBombLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const consent = '<p>18+ · 仅限自愿参与的虚构成年角色。互动前请征得双方同意，随时可以跳过。</p>';
  const rules = '<p>从 1–100 开始，按座次轮流猜数，每次排除一侧。猜中即输，与上一座互动，首猜命中则与末座互动。</p>';
  let root = local;
  let table, names, view, me;
  let concealed = false;
  let frozen = false;

  function label(seat) {
    const nickname = local ? names[seat] : window.roomCommon?.seats.find(p => p.index === seat)?.nickname;
    const safe = (nickname || '玩家' + (seat + 1)).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return PartyUI.avatarLabel(seat, nickname, safe + ' · ' + view.roles[seat]);
  }

  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }

  function setup() {
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    root.innerHTML = `<section class="gc gc-setup">
      <a href="${backHref}">返回大厅</a><h1>数字炸弹</h1>${isCouple ? '情侣模式 · 同屏传机' : '情侣绿帽版 · 同屏传机'}
      ${consent}<details data-rules><summary>玩法与边界</summary>${rules}</details>
      <label>人数 <select id="cbCount"><option>2</option><option>3</option><option>4</option></select></label>
      <label>全员上限 <select id="cbCap"><option value="light">轻松 · 隔空</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <div id="cbNames"></div><button class="gc-gold">全员同意，开始猜数</button></section>`;
    const count = root.querySelector('#cbCount');
    count.onchange = () => {
      root.querySelector('#cbNames').innerHTML = OldMaid.roles(Number(count.value), mode).map((role, i) =>
        `<label>${role}<input maxlength="12" placeholder="玩家${i + 1}"></label>`).join('');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), field => field.value.trim() || field.placeholder);
      start(root.querySelector('#cbCap').value);
    };
  }

  function start(cap) {
    table = { _mode: currentMode() };
    CoupleBomb.initGame(table, names.length, cap, undefined, currentMode());
    refreshLocal();
  }

  function refreshLocal() {
    view = CoupleBomb.playerView(table);
    me = view.currentPlayer;
    concealed = view.phase === 'guess';
    render();
  }

  function submit(action, guess) {
    if (frozen || concealed) return;
    const move = { action, revision: view.revision };
    if (action === 'guess') move.guess = guess;
    if (!local) return window.makeGameMove(move);
    if (!CoupleBomb.handleMove(move, table, me)) refreshLocal();
  }

  function turn() {
    const { low, high, currentPlayer } = view;
    const active = me === currentPlayer;
    const disabled = active ? '' : 'disabled';
    return `<h2>${active ? '轮到你了' : '等待对方猜数'} · ${label(currentPlayer)}</h2>
      <div style="font: bold clamp(42px, 12vw, 76px)/1.2 serif; color: #ffda98">${low}–${high}</div>
      ${high - low < 10 ? '<p>危险区 · 只剩 ' + (high - low + 1) + ' 个数</p>' : ''}
      <form novalidate>
        <input aria-label="输入 ${low} 到 ${high} 的整数" aria-describedby="cbError"
          inputmode="numeric" autocomplete="off" placeholder="输入整数" ${disabled}>
        <button type="submit" class="gc-gold" ${disabled}>猜测</button>
        <div id="cbError" role="alert"></div>
      </form>`;
  }

  function result() {
    if (view.phase === 'stopped') return '<h2>玩家离席，本局已中止</h2>';
    const task = view.task || view.log[0];
    const active = me === task.seat;
    let controls = task.skipped ? '已跳过' : '已完成';
    if (view.task) {
      controls = active ? '<button data-action="complete" class="gc-gold">双方已完成</button><button data-action="replace">换一条</button>' : '等待输家确认';
      if (active || me === task.partner) controls += '<button data-action="skip">跳过</button>';
    }
    return `<h2>引爆数字 ${view.bomb} · 输家 ${label(view.loser)}</h2>
      <div class="gc-focus">${view.task ? '输家任务' : '任务日志'} · ${levels[task.level]}
        <p>${label(task.seat)} → ${label(task.partner)}</p>
        <p><strong>${task.action}对方的${task.part}</strong></p>${controls}</div>`;
  }

  function historyList() {
    return `<h3>猜测记录 · ${view.history.length}</h3>
      <div style="max-height: 28dvh; overflow: auto">${view.history.slice().reverse().map(entry =>
        `<p>${label(entry.seat)} 猜 ${entry.guess} → ${entry.hit ? '引爆' : entry.low + '–' + entry.high}</p>`
      ).join('')}</div>`;
  }

  function render() {
    const pause = local ? '<button data-ui="freeze">暂停一下</button>' : '';
    let content;
    if (frozen) {
      content = '<h2>全桌已暂停</h2>' + (local ? '<button data-ui="resume">解除暂停</button>' : '');
    } else if (concealed) {
      content = `<h2>请把设备交给<br>${label(me)}</h2><button class="gc-gold" data-ui="show">本人确认，开始猜数</button>${pause}`;
    } else {
      const again = view.winner !== null ? '<button data-ui="again" class="gc-gold">再来一局</button>' : '';
      const modeTitle = currentMode() === 'couple' ? '数字炸弹 · 情侣模式' : '数字炸弹·情侣绿帽版';
      content = `<small>${modeTitle} · ${levels[view.cap]}</small>
        <div aria-live="polite">${view.phase === 'guess' ? turn() : result()}</div>
        ${again}${pause}${historyList()}<details data-rules><summary>玩法与边界</summary>${rules}${consent}</details>`;
    }
    root.innerHTML = `<section class="gc ${local && (concealed || frozen) ? 'gc-mask' : ''}">
      <div>${content}<button data-ui="leave">离开房间</button></div></section>`;
    const form = root.querySelector('form');
    if (form) form.onsubmit = event => {
      event.preventDefault();
      if (!form.isConnected || me !== view.currentPlayer) return;
      const value = form.querySelector('input').value.trim();
      const guess = Number(value);
      if (!/^\d+$/.test(value) || guess < view.low || guess > view.high) {
        form.querySelector('#cbError').textContent = `请输入 ${view.low} 到 ${view.high} 之间的整数。`;
        return;
      }
      submit('guess', guess);
    };
    root.querySelectorAll('button[data-ui], button[data-action]').forEach(button => {
      button.onclick = () => {
        if (!button.isConnected) return;
        const { ui, action } = button.dataset;
        if (ui === 'leave') {
          if (local) location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
          else window.doLeaveRoom();
          return;
        }
        if (ui === 'again') return local ? start(view.cap) : window.doRestart();
        if (action) return submit(action);
        if (ui === 'show') concealed = false;
        if (ui === 'freeze') frozen = true;
        if (ui === 'resume') frozen = false;
        render();
      };
    });
  }

  if (local) {
    function conceal() {
      if (view?.phase === 'guess') {
        concealed = true;
        render();
      }
    }
    window.addEventListener('blur', conceal);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', conceal);
    setup();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('couplebomb', {
      render(next, container, index) {
        root = container;
        view = next;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        render();
      },
      onSafety(common) {
        frozen = common.frozen;
        if (root && view) render();
      },
      onReturnToLobby() { root = view = null; }
    });
  }
})();
