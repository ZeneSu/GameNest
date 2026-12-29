(() => {
  const local = document.getElementById('royalLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const consent = '<p class="royal-note">互动前先征得同意，任何人都可跳过或暂停。</p>';
  const art = '<img src="/assets/party/crown.webp" alt="">';
  const table = {};
  let root = local;
  let view, names, king, cursor;
  let visible = false;
  let frozen = false;
  let savedCount = null;
  let savedCap = null;
  let draftNames = [];

  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const saveKey = currentMode() === 'couple' ? 'crown.local.couple.v1' : 'crown.local.v1';

  function escape(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  }

  function save() {
    if (!local || typeof localStorage === 'undefined') return;
    try {
      const snapshot = table.roles ? {
        _mode: table._mode || currentMode(),
        roles: table.roles.slice(),
        cap: table.cap,
        phase: table.phase,
        command: table.command ? { ...table.command, targets: table.command.targets.slice() } : null,
        winner: table.winner,
        round: table.round,
        revision: table.revision,
        skippedRounds: (table.skippedRounds || []).slice(),
      } : null;
      const deal = table.roles && typeof Crown.exportDeal === 'function' ? Crown.exportDeal(table) : null;
      localStorage.setItem(saveKey, JSON.stringify({
        count: savedCount || names?.length || 2,
        cap: savedCap || table.cap || 'light',
        draftNames: draftNames.slice(0, 4),
        names: names ? names.slice() : null,
        state: snapshot,
        deal,
        cursor: Number.isInteger(cursor) ? cursor : 0,
        king: Number.isInteger(king) ? king : null,
      }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validSaved(saved) {
    const mode = currentMode();
    const count = saved?.count;
    const game = saved?.state;
    if (![2, 3, 4].includes(count) || !Object.hasOwn(levels, saved?.cap)) return false;
    if (!Array.isArray(saved.names) || saved.names.length !== count ||
        !saved.names.every(label => typeof label === 'string' && label.length > 0 && label.length <= 12)) return false;
    const expectedRoles = Crown.roles(count, mode);
    if (!game || !Array.isArray(game.roles) || game.roles.length !== count ||
        game.roles.some((role, i) => role !== expectedRoles[i]) ||
        !Object.hasOwn(levels, game.cap) ||
        !['command', 'execute', 'done', 'cancelled', 'skipped', 'stopped'].includes(game.phase) ||
        !(game.winner === null || game.winner === -1) ||
        !Number.isInteger(game.round) || game.round < 1 ||
        !Number.isSafeInteger(game.revision) || game.revision < 0 ||
        !Array.isArray(game.skippedRounds) ||
        !game.skippedRounds.every(r => Number.isInteger(r) && r >= 1)) return false;
    if (game.phase === 'command' || game.phase === 'execute') {
      const deal = saved.deal;
      if (!deal || !Array.isArray(deal.numbers) || deal.numbers.length !== count) return false;
      const sorted = deal.numbers.slice().sort((a, b) => a - b);
      if (!sorted.every((n, i) => n === i + 1)) return false;
      if (!Number.isInteger(deal.king) || deal.king < 0 || deal.king >= count) return false;
    }
    if (game.phase === 'execute') {
      const cmd = game.command;
      if (!cmd || !Object.hasOwn(levels, cmd.level) || typeof cmd.text !== 'string' ||
          !Array.isArray(cmd.targets) || cmd.targets.length !== 2 || cmd.targets[0] === cmd.targets[1] ||
          !cmd.targets.every(n => Number.isInteger(n) && n >= 1 && n <= count)) return false;
    } else if (game.command !== null) return false;
    if (!Number.isInteger(saved.cursor) || saved.cursor < 0 || saved.cursor > count) return false;
    if (saved.king !== null && (!Number.isInteger(saved.king) || saved.king < 0 || saved.king >= count)) return false;
    return true;
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved = null;
    try {
      if (typeof localStorage !== 'undefined') saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    if ([2, 3, 4].includes(saved?.count)) savedCount = saved.count;
    if (Object.hasOwn(levels, saved?.cap)) savedCap = saved.cap;
    if (Array.isArray(saved?.draftNames)) {
      draftNames = saved.draftNames.slice(0, 4).map(v => typeof v === 'string' ? v.slice(0, 12) : '');
    }
    if (freshEntry || !validSaved(saved)) {
      if (freshEntry) {
        delete table.roles;
        names = null;
        cursor = 0;
        king = null;
        save();
      }
      return setup();
    }
    names = saved.names.slice();
    if (!draftNames.length) draftNames = names.slice();
    Object.assign(table, saved.state, { _mode: currentMode() });
    if (saved.deal && typeof Crown.restoreDeal === 'function') Crown.restoreDeal(table, saved.deal);
    cursor = saved.cursor;
    king = saved.king;
    conceal();
  }

  function setup() {
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const freezeBtn = document.getElementById('royalFreeze');
    if (freezeBtn) freezeBtn.hidden = true;
    const initialCount = savedCount || 2;
    const initialCap = savedCap || 'light';
    root.innerHTML = `<section class="royal royal-shell royal-setup">
      <div class="royal-stage royal-card-panel">
        <span class="royal-eyebrow">KING'S GAME · 烛光小聚</span>
        <div class="royal-emblem">${art}</div>
        <h1>国王游戏</h1>
        <strong class="royal-edition">${isCouple ? '情侣模式 · 同屏传机' : '情侣 / 绿帽版 · 同屏传机'}</strong>
        <p>每人一枚暗号，另抽一位国王。<br>国王盲点两个号码，也可能点到自己。</p>
        <div class="royal-steps">
          <span class="royal-step-pill"><b>01</b>秘密抽签</span>
          <span class="royal-step-pill"><b>02</b>国王盲点</span>
          <span class="royal-step-pill"><b>03</b>揭晓互动</span>
        </div>
        ${consent}
      </div>
      <aside class="royal-config royal-card-panel">
        <h2 class="royal-panel-title">对局配置<span>SETUP</span></h2>
        <label>参与人数<select id="royalCount"><option value="2"${initialCount === 2 ? ' selected' : ''}>2 人${isCouple ? '' : ' · 情侣'}</option>
          <option value="3"${initialCount === 3 ? ' selected' : ''}>3 人${isCouple ? '' : ' · 绿帽'}</option><option value="4"${initialCount === 4 ? ' selected' : ''}>4 人${isCouple ? '' : ' · 绿帽'}</option></select></label>
        <div id="royalNames"></div>
        <label>全员上限<select id="royalCap"><option value="light"${initialCap === 'light' ? ' selected' : ''}>轻松 · 隔空</option>
          <option value="medium"${initialCap === 'medium' ? ' selected' : ''}>进阶 · 轻触</option><option value="heavy"${initialCap === 'heavy' ? ' selected' : ''}>挑战 · 拥吻</option></select></label>
        <button class="royal-gold">全员同意，开始抽签</button>
      </aside></section>`;
    const count = root.querySelector('#royalCount');
    const capSelect = root.querySelector('#royalCap');
    if (savedCount) count.value = String(savedCount);
    if (savedCap) capSelect.value = savedCap;
    const syncDrafts = () => {
      const existing = root.querySelectorAll('#royalNames input') || [];
      existing.forEach((input, i) => {
        if (input && typeof input.value === 'string') draftNames[i] = input.value;
      });
    };
    count.onchange = () => {
      syncDrafts();
      savedCount = +count.value;
      savedCap = capSelect.value;
      root.querySelector('#royalNames').innerHTML = Crown.roles(savedCount, mode).map((role, i) => {
        const value = escape(draftNames[i] || '');
        return `<label>${role}<input maxlength="12" placeholder="玩家 ${i + 1}" value="${value}"></label>`;
      }).join('');
      const inputs = root.querySelectorAll('#royalNames input') || [];
      inputs.forEach((input, i) => {
        if (!input) return;
        input.oninput = () => {
          draftNames[i] = input.value;
          save();
        };
      });
      save();
    };
    capSelect.onchange = () => {
      syncDrafts();
      savedCap = capSelect.value;
      save();
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      const inputs = Array.from(root.querySelectorAll('input'));
      names = inputs.map(input => (input.value.trim() || input.placeholder));
      draftNames = inputs.map(input => input.value.trim());
      savedCount = names.length;
      savedCap = capSelect.value;
      table._mode = mode;
      Crown.initGame(table, names.length, savedCap, mode);
      startDraw();
    };
  }

  function startDraw() {
    cursor = 0;
    king = null;
    save();
    conceal();
  }

  function conceal() {
    if (!table.roles) return;
    visible = false;
    view = Crown.playerView(table, -1);
    render();
  }

  function name(i) {
    const raw = local
      ? names[i]
      : (window.roomCommon?.seats?.find(p => p.index === i)?.nickname || window.getPlayerName?.(i) || ('玩家 ' + (i + 1)));
    const safe = escape(raw);
    const role = view.roles?.[i];
    return PartyUI.avatarLabel(i, raw, role ? safe + ' · ' + role : safe);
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
      <div class="royal-orders">${Crown.templates(view.roles.length, view.cap, currentMode()).map(card =>
        `<button class="royal-order" data-action="issue" data-id="${card.id}">
          <b>${levels[card.level]}</b><span>${card.text.replace('{A}', '甲').replace('{B}', '乙')}</span></button>`).join('')}</div>`;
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
      const revealedTargets = !local && Array.isArray(view.revealed) && view.revealed.length
        ? view.revealed.map(({ target, number, seat }) => (target ?? number) + ' 号 · ' + name(seat)).join('<br>')
        : '';
      const mineLine = view.mine
        ? `我是 ${view.mine.number} 号 · ${called ? '被点中，自愿亮号' : '本轮旁观'}`
        : '观战中';
      const reveal = local
        ? targets.map(n => n + ' 号 · ' + name(seatFor(n))).join('<br>')
        : (revealedTargets ? revealedTargets + '<br>' + mineLine : mineLine);
      const confirmHint = local
        ? '<p class="royal-note">双方当面确认后点击完成，即可结束本轮。</p>'
        : called
          ? '<p class="royal-note">双方当面确认后，任一被点中者点击即可结束本轮。</p>'
          : '<p class="royal-note">等待被点中的双方当面确认完成，或任意玩家跳过本轮。</p>';
      return `<h2>揭晓时刻</h2><div class="royal-card">${text}</div><p class="royal-reveal-list">${reveal}</p>${confirmHint}
        ${called ? '<button class="royal-gold" data-action="complete">确认本轮完成</button>' : ''}`;
    }
    const title = { skipped: '本轮已跳过', cancelled: '边界已下调，命令已取消', done: '本轮已完成', stopped: '有人离席，本局已停止' };
    return `<h2>${title[view.phase]}</h2>${view.phase === 'stopped' ? '' :
      '<button class="royal-gold" data-action="next">下一轮 · 重新抽签</button>'}`;
  }

  function phaseLabel() {
    if (view.phase === 'command') {
      if (local) return cursor < names.length ? '秘密抽签' : '国王下令';
      return view.mine?.crowned ? '国王下令' : '等待下令';
    }
    return { execute: '揭晓互动', done: '本轮结算', skipped: '已跳过', cancelled: '已取消', stopped: '已停止' }[view.phase] || '进行中';
  }

  function render() {
    if (!root || !view) return;
    if (frozen) {
      root.innerHTML = '';
      return;
    }
    const active = ['command', 'execute'].includes(view.phase);
    if (local) {
      const freezeBtn = document.getElementById('royalFreeze');
      if (freezeBtn) freezeBtn.hidden = !active;
    }
    const mode = currentMode();
    const editionLabel = mode === 'couple' ? '情侣模式' : (view.roles.length === 2 ? '情侣' : '绿帽') + '版';
    root.innerHTML = `<section class="royal royal-shell royal-play">
      <div class="royal-stage royal-card-panel">
        <div class="royal-stage-top">
          <span class="royal-meta-pill">第 ${view.round} 轮</span>
          <span class="royal-meta-pill">${phaseLabel()}</span>
        </div>
        <div class="royal-emblem is-compact">${art}</div>
        ${stage()}
      </div>
      <aside class="royal-config royal-card-panel">
        <h2 class="royal-panel-title">本局配置<span>TABLE</span></h2>
        <small class="royal-summary-line">第 ${view.round} 轮 · ${editionLabel} · ${levels[view.cap]}上限</small>
        <div class="royal-info-grid">
          <div class="royal-info-item"><span>当前模式</span><strong>${editionLabel}</strong></div>
          <div class="royal-info-item"><span>尺度上限</span><strong>${levels[view.cap]}</strong></div>
          <div class="royal-info-item"><span>参与人数</span><strong>${view.roles.length} 人</strong></div>
          <div class="royal-info-item"><span>当前阶段</span><strong>${phaseLabel()}</strong></div>
        </div>
        ${active ? '<button class="royal-skip" data-action="skip">跳过本轮</button>' : ''}
        ${view.skippedRounds.length ? `<details class="royal-log"><summary>跳过日志</summary>
          ${view.skippedRounds.map(round => `<p>第 ${round} 轮已跳过</p>`).join('')}</details>` : ''}
        ${consent}
      </aside></section>`;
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
      save();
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
    else {
      save();
      conceal();
    }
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
    restore();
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
