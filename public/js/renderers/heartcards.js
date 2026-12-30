(() => {
  const local = document.getElementById('hcLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const symbols = { skip: 'Ⅱ', reverse: '⇄', pair: '+2', wild: '✧', four: '+4' };
  const labels = { skip: '休拍', reverse: '回旋', pair: '摸二', wild: '换色', four: '换色摸四' };
  const rules = `<details data-rules><summary>牌桌规则</summary>
    <p>每人七张，从数字牌开始。同色、同数字或同功能可接，换色牌任选新色。无牌可接才摸一张，能接可立即出或保留。</p>
    <p>休拍跳过下家，回旋改变方向（双人跳过下家）。摸二、换色摸四让下家摸牌并停一轮，不可叠加。仅摸四触发互动，完成或跳过后继续。</p>
    <p>倒数第二张出手前点亮「心动！」随牌喊出。漏喊时，下一位实际出牌者可在出牌或摸牌前抓包，罚漏喊者摸二。连续轮到自己时免抓。</p>
    <p>先清空手牌获胜，按余牌从少到多排名，同数按座位先后。赢家获得一次主动邀约机会，末位向赢家发起谢幕任务。联机掉线或等候满 30 秒时，房主可跳过当前回合或任务。</p>
    </details>`;
  const consent = '<p>18+ · 虚构角色，互动前请征得双方同意，随时可以跳过或暂停。</p>';
  let root = local;
  let table, names, view, me;
  let frozen = false;
  let hidden = true;
  let calling = false;
  let choosing = null;

  function name(i) {
    const nickname = local ? names[i] : window.roomCommon?.seats.find(p => p.index === i)?.nickname;
    const safe = (nickname || '玩家' + (i + 1)).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return PartyUI.avatarLabel(i, nickname, safe + ' · ' + view.roles[i]);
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
    root.innerHTML = `<section class="gc gc-setup"><a href="${backHref}">返回大厅</a>
      <h1>${isCouple ? '心动牌局 · 情侣模式' : '心动牌局·情侣绿帽版'}</h1>同屏传机${consent}
      <label>人数 <select id="hcCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
      <label>${mode === 'couple' ? '双方' : '全员'}上限 <select id="hcCap"><option value="light">轻松 · 隔空</option>
      <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <div id="hcNames"></div>${rules}<button class="gc-gold">${mode === 'couple' ? '双方' : '全员'}同意，开始发牌</button></section>`;
    const count = root.querySelector('#hcCount');
    count.onchange = () => {
      root.querySelector('#hcNames').innerHTML = OldMaid.roles(+count.value, mode).map((role, i) =>
        `<label>${role} <input maxlength="12" placeholder="玩家${i + 1}"></label>`).join('');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), input => input.value.trim() || input.placeholder);
      table = { _mode: mode };
      start(root.querySelector('#hcCap').value);
    };
  }

  function start(cap) {
    HeartCards.initGame(table, names.length, cap, undefined, currentMode());
    conceal();
  }

  function conceal() {
    if (!table) return;
    hidden = table.winner === null;
    me = table.task?.seat ?? table.currentPlayer;
    update(HeartCards.playerView(table, -1));
  }

  function update(next) {
    calling = false;
    choosing = null;
    view = next;
    render();
  }

  function face(card, index) {
    const { color, face } = card;
    const label = (color || '流光') + ' ' + (labels[face] || '数字 ' + face);
    const art = `<small>${color || '流光'}</small><b>${symbols[face] ?? face}</b>${labels[face] || '心跳'}`;
    const style = `class="hc-face" data-tone="${color}"`;
    if (index === undefined) return `<span ${style} role="img" aria-label="顶牌 ${label}">${art}</span>`;
    return `<button ${style} aria-label="${label}" data-action="play" data-index="${index}"
      ${view.legal[index] ? '' : 'disabled'}>${art}</button>`;
  }

  function taskText(t) {
    return `${levels[t.level]} · ${name(t.seat)} → ${name(t.partner)}<br><strong>${t.action}对方的${t.part}</strong>`;
  }

  function result(title, entry) {
    return `<div class="gc-focus">${title}<p>${taskText(entry)}</p>
      ${entry.skipped ? '已跳过' : local || me === entry.seat
        ? `<button data-action="skip" data-seat="${entry.seat}">跳过</button>` : ''}</div>`;
  }

  function stage() {
    const { phase, task, currentPlayer, exposed, legal, mine } = view;
    if (phase === 'over') return `<h2>本局排名</h2>
      ${view.order.map((seat, i) => `<p>第 ${i + 1} 名 · ${name(seat)} · ${view.counts[seat]} 张</p>`).join('')}
      ${result('赢家奖励 · 心动邀约权', view.reward)}${result('末位谢幕', view.penalty)}
      <button class="gc-gold" data-action="again">再来一局</button>`;
    const late = !local && exposed === me ? '<button data-action="call">补喊心动！</button>' : '';
    if (task) return `<div class="gc-focus">摸四互动<p>${taskText(task)}</p>
      ${me === task.seat ? '<button class="gc-gold" data-action="complete">双方已完成</button>' : ''}
      ${[task.seat, task.partner].includes(me) ? '<button data-action="skip">跳过</button>' : '等待确认'}</div>${late}`;
    if (choosing !== null) return `<fieldset><legend>指定下一种心动色</legend>
      ${view.colors.map(color => `<button data-action="color" data-color="${color}">${color}</button>`).join('')}
      <button data-action="cancel">取消</button></fieldset>`;
    const active = currentPlayer === me;
    const canPlay = legal.some(Boolean);
    let actions = late;
    let hint = '等待对方行动';
    if (active) {
      if (exposed !== null) actions += `<button data-action="catch">抓包 · ${name(exposed)}</button>`;
      if (mine.length === 2 && canPlay) actions += `<button aria-pressed="${calling}" data-action="toggle">心动！${calling ? '已点亮' : '（出牌前点亮）'}</button>`;
      if (phase === 'drawn') {
        actions += '<button data-action="keep">保留并结束回合</button>';
        hint = '只能出刚摸到的最后一张，也可保留';
      } else {
        actions += `<button data-action="draw" ${canPlay ? 'disabled' : ''}>摸一张</button>`;
        hint = canPlay ? '灰牌与当前色、数字或功能不符' : '没有可接的牌，请摸一张';
      }
    }
    return `<div class="hc-actions">${actions}</div>我的手牌 · ${hint}
      <div class="gc-cards">${mine.map(face).join('')}</div>`;
  }

  function render() {
    const pause = local ? '<button data-action="freeze">暂停一下</button>' : '';
    const leave = '<button data-action="leave">离开房间</button>';
    if (frozen || (local && hidden)) {
      root.innerHTML = `<section class="gc ${local ? 'gc-mask' : ''}"><div>${frozen
        ? '<h2>全桌暂停</h2>' + (local ? '<button data-action="thaw">解除暂停</button>' : '')
        : `<h2>请交给 ${name(me)}</h2><button data-action="show">本人确认，进入牌桌</button>${pause}`}
        ${leave}</div></section>`;
    } else {
      const actor = view.task?.seat ?? view.currentPlayer;
      const done = view.phase === 'over';
      root.innerHTML = `<section class="gc hc">
        <small>心动牌局 · ${levels[view.cap]} · ${view.direction === 1 ? '↻ 顺时针' : '↺ 逆时针'}</small>
        <div class="gc-seats">${view.counts.map((n, i) => `<div class="${!done && actor === i ? 'active' : ''}">
          ${name(i)}${!local && me === i ? '（我）' : ''}<br>${n} 张</div>`).join('')}</div>
        <div aria-live="polite">${done ? '' : `<h2>轮到 ${name(actor)}</h2>
          <div class="hc-table">${face(view.top)}<div>当前色<br><strong>${view.color}</strong></div></div>`}
          ${stage()}</div>
        ${!done && !local && actor !== me && window.roomCommon?.host ? '<button data-action="force">房主跳过（掉线或等待 30 秒）</button>' : ''}
        ${!done && local ? '<button data-action="hide">遮住手牌</button>' : ''}${pause}${leave}
        <details><summary>互动日志 · ${view.log.length}</summary>
        ${view.log.map(t => `<p>${taskText(t)} · ${t.skipped ? '已跳过' : '已完成'}</p>`).join('')}</details>
        ${rules}${consent}</section>`;
    }
    root.querySelectorAll('button[data-action]').forEach(button => {
      button.onclick = () => {
        if (button.isConnected) act(button.dataset);
      };
    });
  }

  function act({ action, index, color, seat }) {
    if (action === 'leave') {
      if (local) location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
      else window.doLeaveRoom();
      return;
    }
    if (action === 'freeze' || action === 'thaw') {
      frozen = action === 'freeze';
      return conceal();
    }
    if (frozen) return;
    if (action === 'again') return local ? start(view.cap) : window.doRestart();
    if (action === 'hide') return conceal();
    if (action === 'show') {
      hidden = false;
      return update(HeartCards.playerView(table, me));
    }
    if (action === 'toggle') {
      calling = !calling;
      return render();
    }
    if (action === 'cancel') {
      choosing = null;
      return render();
    }
    const move = { action, revision: view.revision };
    if (action === 'play' || action === 'color') {
      move.action = 'play';
      move.index = choosing ?? Number(index);
      if (!view.mine[move.index].color && !color) {
        choosing = move.index;
        return render();
      }
      if (color) move.color = color;
      if (calling) move.call = true;
    }
    if (!local) return window.makeGameMove(move);
    if (HeartCards.handleMove(move, table, seat === undefined ? me : Number(seat))) return;
    if (table.winner !== null || (table.task?.seat ?? table.currentPlayer) !== me) return conceal();
    update(HeartCards.playerView(table, me));
  }

  if (local) {
    window.addEventListener('blur', conceal);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', conceal);
    setup();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('heartcards', {
      render(next, container, index) {
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (view?.revision === next.revision) {
          view = next;
          render();
        } else update(next);
      },
      onSafety(common) {
        frozen = common.frozen;
        if (root && view) render();
      },
      onReturnToLobby() { root = view = null; }
    });
  }
})();
