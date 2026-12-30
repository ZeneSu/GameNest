(() => {
  const local = document.getElementById('gcLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const consent = '<p>18+ · 仅限成年人自愿互动。每次先问双方意愿，随时可跳过或停止。</p>';
  const rulesHtml = () => `<details data-rules><summary>牌桌规则</summary>
    <p>${currentMode() === 'couple' ? '十组同号部位与动作，加一张鬼牌。从先手顺时针发牌，依次自动打出开局对子。' : '双人扮演恋人，三四人扮演虚构的吃醋舞会。十组同号部位与动作，加一张鬼牌。从先手顺时针发牌，依次自动打出开局对子。'}</p>
    <p>顺时针盲抽下一位有牌者一张，两人时互抽。每次牌背随机排列。成对自动打出，未配对留手。搭档固定为下一座（含已空手的旁观者），换一条会更换同档动作。传机时先遮住自己的牌。</p>
    <p>鬼牌只可被抽走，不能配对。空手即旁观，同轮按清空先后排名，被抽空者先计。首位加一分并抽奖励，最后持鬼者抽谢幕任务。中止不计分，连局轮换先手。</p>
    <p>轻松为隔空互动，进阶可轻触，挑战可亲吻。暂停一下全桌，联机由发起人解除，30 秒后房主也可解除。</p></details>`;
  let root = local;
  let table, view, me, names, savedCount, savedCap;
  let frozen = false;
  let concealed = true;
  let showingHand = false;
  let pendingDraw = null;
  const saveKey = currentMode() === 'couple' ? 'ghostcard.local.couple.v1' : 'ghostcard.local.v1';

  function save() {
    if (!local) return;
    try {
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      if (!store) return;
      const secret = table ? OldMaid.exportTable(table) : null;
      store.setItem(saveKey, JSON.stringify({
        version: 1,
        count: savedCount || names?.length || 2,
        cap: savedCap || table?.cap || 'light',
        names: Array.isArray(names) ? names.slice() : null,
        table: table || null,
        secret,
        pause: frozen ? { frozen: true, condition: 'explicit_resume' } : null,
      }));
    } catch {}
  }

  function validCard(card) {
    if (!card || typeof card !== 'object') return false;
    if (card.kind === 'ghost') return true;
    return (card.kind === 'part' || card.kind === 'action') && Number.isInteger(card.key) && card.key >= 0 && card.key < 10;
  }

  function validSnapshot(saved) {
    const n = saved?.count;
    const t = saved?.table;
    const sec = saved?.secret;
    const seatOk = idx => Number.isInteger(idx) && idx >= 0 && idx < n;
    if (![2, 3, 4].includes(n) || !Object.hasOwn(levels, saved.cap)) return false;
    if (!Array.isArray(saved.names) || saved.names.length !== n ||
        !saved.names.every(label => typeof label === 'string' && label.length > 0 && label.length <= 12)) return false;
    if (!t || typeof t !== 'object') return false;
    if (!Array.isArray(t.roles) || t.roles.length !== n) return false;
    if (!Array.isArray(t.scores) || t.scores.length !== n || !t.scores.every(s => Number.isInteger(s) && s >= 0)) return false;
    if (!Number.isInteger(t.round) || t.round < 1 || !Number.isSafeInteger(t.revision) || t.revision < 0) return false;
    if (!seatOk(t.first) || !seatOk(t.currentPlayer)) return false;
    if (!['draw', 'task', 'over', 'stopped'].includes(t.phase) || !Object.hasOwn(levels, t.cap)) return false;
    if (!Array.isArray(t.order) || !Array.isArray(t.log)) return false;
    if (!sec || !Array.isArray(sec.hands) || sec.hands.length !== n ||
        !sec.hands.every(hand => Array.isArray(hand) && hand.every(validCard))) return false;
    if (!Array.isArray(sec.words) || sec.words.length !== 10 ||
        !sec.words.every(w => w && typeof w.part === 'string' && typeof w.action === 'string' && Object.hasOwn(levels, w.level))) return false;
    return true;
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved = null;
    try {
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      if (store) saved = JSON.parse(store.getItem(saveKey));
    } catch {}
    if ((currentMode() === 'couple' ? [2] : [2, 3, 4]).includes(saved?.count)) savedCount = saved.count;
    if (Object.hasOwn(levels, saved?.cap)) savedCap = saved.cap;
    if (Array.isArray(saved?.names) && saved.names.length === savedCount &&
        saved.names.every(label => typeof label === 'string')) names = saved.names.slice();
    if (freshEntry || (currentMode() === 'couple' && saved?.count !== 2) || !validSnapshot(saved)) {
      table = null;
      view = null;
      frozen = false;
      if (freshEntry) save();
      return setup();
    }
    table = saved.table;
    OldMaid.restoreTable(table, saved.secret);
    names = saved.names.slice();
    savedCount = saved.count;
    savedCap = saved.cap;
    frozen = !!(saved.pause && saved.pause.frozen === true);
    me = table.currentPlayer;
    if (frozen) {
      concealed = true;
      showingHand = false;
      view = OldMaid.playerView(table, -1);
      return render();
    }
    if (table.winner !== null) {
      concealed = false;
      showingHand = false;
      view = OldMaid.playerView(table, -1);
      return render();
    }
    conceal();
  }

  function escape(text) {
    return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  }

  function nicknameFor(i) {
    return local ? names[i] : view.seatNames?.[i] || window.roomCommon?.seats.find(s => s.index === i)?.nickname;
  }

  function name(i) {
    const nickname = nicknameFor(i);
    const safe = escape(nickname || '玩家' + (i + 1));
    return PartyUI.avatarLabel(i, nickname, safe + ' · ' + view.roles[i]);
  }

  function setup() {
    table = null;
    view = null;
    frozen = false;
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    root.innerHTML = `<section class="gc gc-setup">
      <a href="${backHref}">返回大厅</a><img src="/assets/party/ghostcard.svg" alt="抽鬼牌：酒红色背景上黑色鬼牌与金边纸牌">
      <h1>抽鬼牌</h1><b>${isCouple ? '情侣模式 · 同屏传机' : '情侣 / 绿帽版 · 同屏传机'}</b>${consent}
      <label>人数 <select id="gcCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
      <label>${mode === 'couple' ? '双方' : '全员'}上限 <select id="gcCap"><option value="light">轻松 · 隔空</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <div id="gcNames"></div>${rulesHtml()}<button class="gc-gold">${mode === 'couple' ? '双方' : '全员'}同意，洗牌开局</button></section>`;
    const count = root.querySelector('#gcCount');
    const capSelect = root.querySelector('#gcCap');
    if (isCouple) savedCount = 2;
    if (savedCount) count.value = String(savedCount);
    if (savedCap && capSelect) capSelect.value = savedCap;
    const nameDraft = Array.isArray(names) ? names.slice() : [];
    let renderedNames = false;
    count.onchange = () => {
      if (renderedNames) Array.from(root.querySelectorAll('input')).forEach((input, i) => { nameDraft[i] = input.value; });
      const nextCount = +count.value;
      savedCount = nextCount;
      root.querySelector('#gcNames').innerHTML = OldMaid.roles(nextCount, mode).map((role, i) => {
        const savedName = nameDraft[i] && nameDraft[i] !== '玩家' + (i + 1) ? nameDraft[i] : '';
        return `<label>${role}<input maxlength="12" placeholder="玩家${i + 1}" value="${escape(savedName)}"></label>`;
      }).join('');
      renderedNames = true;
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), input => input.value.trim() || input.placeholder);
      savedCount = names.length;
      savedCap = capSelect.value;
      table = { _mode: mode };
      start(savedCap);
    };
  }

  function start(cap) {
    savedCap = cap;
    frozen = false;
    OldMaid.initGame(table, names.length, cap, currentMode());
    save();
    if (table.winner !== null) {
      concealed = false;
      view = OldMaid.playerView(table, -1);
      return render();
    }
    conceal();
  }

  function conceal() {
    if (!table || table.winner !== null) return;
    concealed = true;
    showingHand = false;
    me = table.currentPlayer;
    view = OldMaid.playerView(table, -1);
    render();
  }

  function card({ kind, key, text }) {
    if (kind === 'ghost') return '<span class="gc-card ghost"><strong>♠</strong>鬼牌</span>';
    const label = kind === 'part' ? '部位' : '动作';
    return `<span class="gc-card ${kind}"><small>${label} · ${key + 1}</small>${text}</span>`;
  }

  function taskText(task) {
    return `${levels[task.level]} · ${name(task.seat)} → ${name(task.partner)}<br>
      <strong>${task.action}对方的${task.part}</strong>`;
  }

  function options(seat) {
    return `<button data-action="replace" data-seat="${seat}">换一条</button>
      <button data-action="skip" data-seat="${seat}">跳过</button>`;
  }

  function result(title, seat, entry) {
    return `<div class="gc-focus"><b>${title} · ${name(seat)}</b>
      <p>${levels[entry.level]} · ${entry.text}</p>
      ${entry.skipped ? '已跳过' : local || me === seat ? options(seat) : ''}</div>`;
  }

  function plainName(i) {
    const nickname = nicknameFor(i);
    return escape(nickname || '玩家' + (i + 1)) + ' · ' + view.roles[i];
  }

  function feedbackHtml() {
    const fb = view.feedback;
    if (!fb || view.phase === 'over' || view.phase === 'stopped') return '';
    if (fb.event === 'draw') {
      return `<p class="gc-feedback" role="status">${plainName(fb.actor)} 从 ${plainName(fb.source)} 抽了 1 张牌，未成对，轮到下一位。</p>`;
    }
    if (fb.event === 'complete') {
      return `<p class="gc-feedback" role="status">${plainName(fb.actor)} 与 ${plainName(fb.partner)} 已完成配对互动（本轮不加分，最先清空手牌 +1 分）。</p>`;
    }
    if (fb.event === 'skip') {
      return `<p class="gc-feedback" role="status">已跳过配对互动（不扣分）。</p>`;
    }
    return '';
  }

  function scoreboardHtml() {
    const { winner, loser, scores, round, order } = view;
    const rows = order.map((seat, idx) => {
      const isWinner = seat === winner;
      const isLoser = seat === loser;
      const badge = isWinner ? '<span class="gc-delta">+1 分</span>' : isLoser ? '（持鬼 · 不扣分）' : '（+0 分）';
      return `<p>第 ${idx + 1} 名 · ${plainName(seat)} ${badge} · 累计 <strong>${scores[seat]} 分</strong></p>`;
    }).join('');
    return `<div class="gc-scoreboard" role="status">
      <strong>第 ${round} 局比分反馈 · ${plainName(winner)} 胜出 +1 分</strong>
      <p>规则：每局最先清空手牌 +1 分，最后持鬼者不扣分。</p>
      ${rows}
    </div>`;
  }

  function stage() {
    const { phase, task, currentPlayer, source, counts, winner, loser } = view;
    const active = currentPlayer === me;
    if (phase === 'stopped') return '<div class="gc-scoreboard"><h2>本局已中止 · 不计分</h2><p>累计比分保持不变。</p></div>';
    if (phase === 'over') return scoreboardHtml() + result('赢家奖励', winner, view.reward) + result('持鬼者谢幕', loser, view.penalty);
    if (task) return `<div class="gc-focus">配对任务<p>${taskText(task)}</p>
      ${active ? '<button class="gc-gold" data-action="complete">双方已完成</button>' + options(me)
        : me === task.partner ? '<button data-action="skip">跳过</button>' : '等待确认'}</div>`;
    if (frozen) return '<p>全桌已暂停</p>';
    if (phase !== 'draw' || !active) return `${feedbackHtml()}<p>等待 ${name(currentPlayer)} 抽牌</p>`;
    if (pendingDraw === view.revision) return '<p>等待抽牌结果</p>';
    return `${feedbackHtml()}<p>请抽一张牌 · 顺时针盲抽 → ${name(source)} · ${counts[source]} 张</p>
      <div class="gc-cards">${Array.from({ length: counts[source] }, (_, i) =>
        `<button type="button" class="gc-card back" aria-label="抽第 ${i + 1} 张牌背"
          data-action="draw" data-index="${i}">◇</button>`).join('')}</div>`;
  }

  function render() {
    const done = view.winner !== null;
    const pause = local ? '<button data-ui="freeze">暂停一下</button>' : '';
    const leave = '<button data-ui="leave">离开房间</button>';
    const stop = '<button data-action="stop">停止游戏</button>';
    if (local && (frozen || concealed)) {
      root.innerHTML = `<section class="gc gc-mask"><div>${frozen
        ? '<h2>全桌已暂停</h2><button data-ui="thaw">解除暂停</button>'
        : `<h2>请把设备交给<br>${name(me)}</h2><button class="gc-gold" data-ui="show">本人确认，查看手牌</button>${pause}`}
        ${leave}</div></section>`;
    } else {
      const seats = view.roles.map((_, i) => {
        const rank = view.order.indexOf(i) + 1;
        const cls = !done && i === view.currentPlayer ? 'active'
          : view.phase === 'over' && i === view.winner ? 'winner'
          : view.phase === 'over' && i === view.loser ? 'loser' : '';
        const delta = view.phase === 'over' && i === view.winner ? ' <span class="gc-delta">+1</span>' : '';
        return `<div class="${cls}">
          ${name(i)}${i === me && !local ? '（我）' : ''}<br>
          ${rank ? '第 ' + rank + ' 名 · ' : ''}${view.counts[i]} 张 · ${view.scores[i]} 分${delta}</div>`;
      });
      const scoreSummary = view.scores.map((s, i) => `${plainName(i)} ${s}`).join(' : ');
      root.innerHTML = `<section class="gc">
        <small>抽鬼牌 · 第 ${view.round} 局 · ${levels[view.cap]} · ${frozen ? '已暂停' : '未暂停'}</small>
        <div class="gc-seats">${seats.join('')}</div>
        <p class="gc-scorebar">当前比分：${scoreSummary} · 最先清空手牌 +1 分</p>
        <h2>${done ? (view.phase === 'over' ? '本局结算 · ' + name(view.winner) + ' +1 分' : '本局结算') : '轮到 ' + name(view.currentPlayer)}</h2>
        <div aria-live="polite">${stage()}</div>
        ${done ? '<button class="gc-gold" data-ui="again">再来一局</button>' + (local ? '<button data-ui="reset">重新开局</button>' : '') :
          `<p>我的手牌 · ${view.counts[me] ?? 0} 张</p>
          ${!local || showingHand
            ? '<div class="gc-cards">' + view.mine.map(card).join('') + '</div>'
            : '<button data-ui="peek">查看自己的手牌</button>'}
          ${local ? '<button data-ui="hide">遮住手牌，回到交接页</button>' : ''}${pause}${stop}`}
        ${leave}${consent}
        <details ${done ? 'open' : ''}><summary>配对日志 · ${view.log.length}</summary>
          ${view.log.map(t => `<p>${taskText(t)} · ${t.skipped ? '已跳过' : '已完成'}</p>`).join('')}
        </details>${rulesHtml()}</section>`;
    }
    root.querySelectorAll('.gc button').forEach(button => {
      button.onclick = () => {
        if (button.isConnected) act(button.dataset);
      };
    });
  }

  function leaveLocal() {
    const navigate = () => {
      save();
      location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
    };
    if (!table || table.winner !== null) return navigate();
    const message = '当前对局尚未结束。返回大厅会保留本局及累计比分，再次选择同一模式的同屏游戏即可继续。';
    if (typeof PartyUI !== 'undefined' && typeof PartyUI.dialog === 'function') {
      PartyUI.dialog('离开抽鬼牌', message, navigate);
    } else if (typeof window.confirm === 'function' && window.confirm(message)) navigate();
  }

  function act({ ui, action, seat, index }) {
    if (ui === 'leave') {
      if (local) leaveLocal();
      else window.doLeaveRoom();
      return;
    }
    if (ui === 'thaw' || ui === 'freeze') {
      frozen = ui === 'freeze';
      save();
      if (table && table.winner !== null) {
        concealed = false;
        showingHand = false;
        view = OldMaid.playerView(table, -1);
        return render();
      }
      return conceal();
    }
    if (frozen) return;
    if (ui === 'reset' && local) {
      const doReset = () => {
        table = null;
        view = null;
        frozen = false;
        save();
        setup();
      };
      if (typeof PartyUI !== 'undefined' && typeof PartyUI.dialog === 'function') {
        PartyUI.dialog('重新开局', '确定重新开局吗？当前局数与累计比分将会清空。', doReset);
      } else {
        doReset();
      }
      return;
    }
    if (ui === 'hide') return conceal();
    if (ui === 'again') return local ? start(view.cap) : window.doRestart();
    if (ui === 'show' || ui === 'peek') {
      concealed = false;
      showingHand = ui === 'peek' || view.phase === 'draw';
    } else {
      const move = { action, revision: view.revision };
      if (action === 'draw') {
        if (view.phase !== 'draw' || me !== view.currentPlayer || pendingDraw === view.revision) return;
        move.source = view.source;
        move.index = Number(index);
        if (!local) {
          pendingDraw = view.revision;
          render();
        }
      }
      if (!local) return window.makeGameMove(move);
      if (OldMaid.handleMove(move, table, seat === undefined ? me : +seat)) return;
      save();
      if (table.winner === null && table.currentPlayer !== me) return conceal();
      showingHand = false;
    }
    view = OldMaid.playerView(table, table.winner === null ? me : -1);
    render();
  }

  if (local) {
    // The couple lounge injects a separate back link above the board.
    document.addEventListener('click', event => {
      if (!table || table.winner !== null || !event.target.closest?.('a.gn-nav-back')) return;
      event.preventDefault();
      leaveLocal();
    });
    window.addEventListener('blur', conceal);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', conceal);
    restore();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('ghostcard', {
      render(next, container, index) {
        root = container;
        me = index;
        view = next;
        frozen = !!window.roomCommon?.frozen;
        if (pendingDraw !== view.revision || frozen) pendingDraw = null;
        render();
      },
      onSafety(common) {
        frozen = common.frozen;
        if (frozen) pendingDraw = null;
        if (root && view) render();
      },
      onError() { pendingDraw = null; if (root && view) render(); },
      onReturnToLobby() { root = view = pendingDraw = null; }
    });
  }
})();
