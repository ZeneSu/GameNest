(() => {
  const local = document.getElementById('royalLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const consent = '<p class="royal-note">18+ · 仅限自愿成年人扮演虚构角色。互动前先征得同意，任何人都可跳过或暂停。</p>';
  const art = '<img src="/assets/party/crown.webp" alt="">';
  const table = {};
  let root = local;
  let view, names, king, cursor;
  let visible = false;
  let frozen = false;

  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }

  function setup() {
    const mode = currentMode();
    const isCouple = mode === 'couple';
    root.innerHTML = `<section class="royal royal-setup">
      <header>${art}<h1>国王游戏</h1><strong>${isCouple ? '情侣模式 · 同屏传机' : '情侣 / 绿帽版 · 同屏传机'}</strong>
        <p>每人一枚暗号，另抽一位国王。<br>国王盲点两个号码，也可能点到自己。</p>
      </header>
      <div>
        <label>参与人数<select id="royalCount"><option value="2">2 人${isCouple ? '' : ' · 情侣'}</option>
          <option value="3">3 人${isCouple ? '' : ' · 绿帽'}</option><option value="4">4 人${isCouple ? '' : ' · 绿帽'}</option></select></label>
        <div id="royalNames"></div>
        <label>全员上限<select id="royalCap"><option value="light">轻松 · 隔空</option>
          <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 拥吻</option></select></label>
        ${consent}<button class="royal-gold">全员同意，开始抽签</button>
      </div></section>`;
    const draftNames = [];
    const count = root.querySelector('#royalCount');
    count.onchange = () => {
      const existing = root.querySelectorAll('#royalNames input') || [];
      existing.forEach((input, i) => {
        if (input && typeof input.value === 'string') draftNames[i] = input.value;
      });
      root.querySelector('#royalNames').innerHTML = Crown.roles(+count.value, mode).map((role, i) => {
        const value = (draftNames[i] || '')
          .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
        return `<label>${role}<input maxlength="12" placeholder="玩家 ${i + 1}" value="${value}"></label>`;
      }).join('');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), input =>
        (input.value.trim() || input.placeholder).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
      table._mode = mode;
      Crown.initGame(table, names.length, root.querySelector('#royalCap').value, mode);
      document.getElementById('royalFreeze').hidden = false;
      startDraw();
    };
  }

  function startDraw() {
    cursor = 0;
    king = null;
    conceal();
  }

  function conceal() {
    if (!table.roles) return;
    visible = false;
    view = Crown.playerView(table, -1);
    render();
  }

  function name(i) {
    return PartyUI.avatarLabel(i, names[i], names[i] + ' · ' + view.roles[i]);
  }

  function handoff() {
    const drawing = cursor < names.length;
    if (!visible) return `<h2>请把设备交给</h2>
      <div class="royal-card">${drawing ? name(cursor) : '抽到王冠的人'}</div>
      <button class="royal-gold" data-action="show">本人确认，${drawing ? '查看身份' : '按号码下令'}</button>`;
    if (!drawing) return order();
    const mine = Crown.playerView(table, cursor).mine;
    return `<h2>仅自己可见</h2><div class="royal-card">${mine.crowned ? '你是国王 · 号码待揭晓' : mine.number + ' 号'}</div>
      <button class="royal-gold" data-action="hide">遮住身份，再传机</button>`;
  }

  function order() {
    const options = selected => view.roles.map((_, i) =>
      `<option value="${i + 1}" ${selected === i ? 'selected' : ''}>${i + 1} 号</option>`).join('');
    return `<h2>国王下令</h2><p>你的号码也在其中，揭晓前保密。</p>
      <div class="royal-pair"><label>甲<select id="royalA">${options(0)}</select></label>
        <label>乙<select id="royalB">${options(1)}</select></label></div>
      ${Crown.templates(view.roles.length, view.cap, currentMode()).map(card =>
        `<button class="royal-order" data-action="issue" data-id="${card.id}">
          <b>${levels[card.level]}</b>${card.text.replace('{A}', '甲').replace('{B}', '乙')}</button>`).join('')}`;
  }

  function seatFor(number) {
    return view.roles.findIndex((_, seat) => Crown.playerView(table, seat).mine.number === number);
  }

  function stage() {
    if (view.phase === 'command') {
      if (local) return handoff();
      if (view.mine?.crowned) return order();
      return `<h2>等待国王下令</h2><div class="royal-card">我的暗号 · ${view.mine?.number} 号</div>`;
    }
    if (view.phase === 'execute') {
      const { targets, text } = view.command;
      const called = local || targets.includes(view.mine?.number);
      const reveal = local ? targets.map(n => n + ' 号 · ' + name(seatFor(n))).join('<br>') :
        `我是 ${view.mine?.number} 号 · ${called ? '被点中，自愿亮号' : '本轮旁观'}`;
      const confirmHint = local
        ? '<p class="royal-note">双方当面确认后点击完成，即可结束本轮。</p>'
        : called
          ? '<p class="royal-note">双方当面确认后，任一被点中者点击即可结束本轮。</p>'
          : '<p class="royal-note">等待被点中的双方当面确认完成，或任意玩家跳过本轮。</p>';
      return `<h2>揭晓时刻</h2><div class="royal-card">${text}</div><p>${reveal}</p>${confirmHint}
        ${called ? '<button class="royal-gold" data-action="complete">确认本轮完成</button>' : ''}`;
    }
    const title = { skipped: '本轮已跳过', cancelled: '边界已下调，命令已取消', done: '本轮已完成', stopped: '有人离席，本局已停止' };
    return `<h2>${title[view.phase]}</h2>${view.phase === 'stopped' ? '' :
      '<button class="royal-gold" data-action="next">下一轮 · 重新抽签</button>'}`;
  }

  function render() {
    if (!root || !view) return;
    if (frozen) {
      root.innerHTML = '';
      return;
    }
    const active = ['command', 'execute'].includes(view.phase);
    const mode = currentMode();
    const editionLabel = mode === 'couple' ? '情侣模式' : (view.roles.length === 2 ? '情侣' : '绿帽') + '版';
    root.innerHTML = `<section class="royal">
      ${art}<small>第 ${view.round} 轮 · ${editionLabel} · ${levels[view.cap]}上限</small>
      ${active ? '<button class="royal-skip" data-action="skip">跳过本轮</button>' : ''}
      ${stage()}
      ${view.skippedRounds.length ? `<details><summary>跳过日志</summary>
        ${view.skippedRounds.map(round => `<p>第 ${round} 轮已跳过</p>`).join('')}</details>` : ''}
      ${consent}</section>`;
    root.querySelectorAll('[data-action]').forEach(button => {
      button.onclick = () => {
        if (!frozen && button.isConnected) act(button.dataset);
      };
    });
    const a = root.querySelector('#royalA');
    const b = root.querySelector('#royalB');
    if (a && b) {
      const distinct = (first, second) => {
        if (first.value === second.value) second.value = first.value === '1' ? '2' : '1';
      };
      a.onchange = () => distinct(a, b);
      b.onchange = () => distinct(b, a);
    }
  }

  function act({ action, id }) {
    if (action === 'show') {
      visible = true;
      return render();
    }
    if (action === 'hide') {
      if (Crown.playerView(table, cursor).mine.crowned) king = cursor;
      cursor++;
      return conceal();
    }
    const move = { action, revision: view.revision };
    if (action === 'issue') {
      move.id = id;
      move.a = +root.querySelector('#royalA').value;
      move.b = +root.querySelector('#royalB').value;
    }
    if (!local) return window.makeGameMove(move);
    let seat = 0;
    if (action === 'issue') seat = king;
    if (action === 'complete') seat = seatFor(view.command.targets[0]);
    if (Crown.handleMove(move, table, seat)) return;
    if (action === 'next' || action === 'skip') startDraw();
    else conceal();
  }

  if (local) {
    bindPartyFreeze(document.getElementById('royalFreeze'), document.getElementById('royalPause'), value => {
      frozen = value;
      conceal();
    });
    // Native number pickers can blur the window during the public order form.
    window.addEventListener('blur', () => {
      if (cursor < names?.length) conceal();
    });
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', conceal);
    setup();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('crown', {
      render(next, container) {
        root = container;
        view = next;
        frozen = !!window.roomCommon?.frozen;
        render();
      },
      onSafety(common) {
        if (common.frozen === frozen) return;
        frozen = common.frozen;
        render();
      },
      onReturnToLobby() { root = view = null; }
    });
  }
})();
