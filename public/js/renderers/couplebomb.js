(() => {
  const local = document.getElementById('coupleBombLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const consent = '<p class="cb-consent">18+ · 仅限自愿参与的虚构成年角色。<br>互动前请征得双方同意，<span class="cb-no-break">随时可以跳过。</span></p>';
  const guessRule = local ? '同屏轮流拖动区间滑杆选数，双指同时按住确认即可锁定（无需传机）'
    : '轮到你时，在自己的设备上拖动滑杆或点 ±1 选数，然后点「确认猜数」提交。其他玩家等待自己的回合';
  const rules = `<p>从 1–100 开始，${guessRule}。没猜中则缩小区间，猜中即引爆并与上一座互动，首猜命中则与末座互动。</p>`;
  const LATCH_MS = 2500;
  let root = local;
  let table, names, view, me, savedCap;
  let frozen = false;
  let selectedGuess = 50;
  let lastRevision = null;
  let latchTimer = null;
  let cancelGuessConfirm = null;
  const saveKey = currentMode() === 'couple' ? 'couplebomb.local.couple.v1' : 'couplebomb.local.v1';

  function escapeHtml(text) {
    return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  }

  function rawName(seat) {
    const nickname = local ? names?.[seat] : view.seatNames?.[seat] || window.roomCommon?.seats.find(p => p.index === seat)?.nickname;
    return nickname || ('玩家' + (seat + 1));
  }

  function label(seat) {
    const nickname = rawName(seat);
    const safe = escapeHtml(nickname || '玩家' + (seat + 1));
    return PartyUI.avatarLabel(seat, nickname, safe + ' · ' + view.roles[seat]);
  }

  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }

  function defaultGuess(v) {
    return Math.floor((v.low + v.high) / 2);
  }

  function clampGuess(value, v) {
    const n = Number(value);
    if (!Number.isFinite(n)) return defaultGuess(v);
    return Math.min(v.high, Math.max(v.low, Math.round(n)));
  }

  function clearLatch() {
    if (latchTimer) {
      clearTimeout(latchTimer);
      latchTimer = null;
    }
  }

  function save() {
    if (!local || !table) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        version: 1, names, state: table, secret: CoupleBomb.exportLocalSecret(table),
        selectedGuess, pause: frozen ? { frozen: true, condition: 'explicit_resume' } : null,
      }));
    } catch {} // A blocked store does not prevent playing.
  }

  function restore() {
    const fresh = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try { saved = JSON.parse(localStorage.getItem(saveKey)); } catch {}
    const allowedCounts = currentMode() === 'couple' ? [2] : [2, 3, 4];
    const validNames = Array.isArray(saved?.names) && allowedCounts.includes(saved.names.length) &&
      saved.names.every(name => typeof name === 'string' && name.length > 0 && name.length <= 12);
    if (validNames) names = saved.names.slice();
    if (Object.hasOwn(levels, saved?.state?.cap)) savedCap = saved.state.cap;
    if (fresh || saved?.version !== 1 || !validNames || saved.state?.roles?.length !== names.length ||
        !CoupleBomb.restoreLocal(saved.state, saved.secret, currentMode())) {
      try { localStorage.removeItem(saveKey); } catch {}
      return setup();
    }
    table = saved.state;
    frozen = saved.pause?.frozen === true;
    lastRevision = table.revision;
    selectedGuess = Number.isInteger(saved.selectedGuess) ? saved.selectedGuess : defaultGuess(table);
    refreshLocal();
  }

  function setup() {
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    root.innerHTML = `<section class="gc gc-setup">
      <a href="${backHref}">返回大厅</a><h1>数字炸弹</h1>${isCouple ? '情侣模式 · 同屏不传机' : '情侣绿帽版 · 同屏不传机'}
      ${consent}<details data-rules><summary>玩法与边界</summary>${rules}</details>
      <label>人数 <select id="cbCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
      <label>${mode === 'couple' ? '双方' : '全员'}上限 <select id="cbCap"><option value="light">轻松 · 隔空</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <div id="cbNames"></div><button class="gc-gold">${mode === 'couple' ? '双方' : '全员'}同意，开始猜数</button></section>`;
    const count = root.querySelector('#cbCount');
    if (names?.length) count.value = String(isCouple ? 2 : names.length);
    const capSelect = root.querySelector('#cbCap');
    if (savedCap) capSelect.value = savedCap;
    const draft = Array.isArray(names) ? names.slice() : [];
    let renderedNames = false;
    count.onchange = () => {
      if (renderedNames) Array.from(root.querySelectorAll('input')).forEach((field, i) => { draft[i] = field.value; });
      root.querySelector('#cbNames').innerHTML = OldMaid.roles(Number(count.value), mode).map((role, i) =>
        `<label>${role}<input maxlength="12" placeholder="玩家${i + 1}" value="${escapeHtml(draft[i] || '')}"></label>`).join('');
      renderedNames = true;
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), field => field.value.trim() || field.placeholder);
      start(root.querySelector('#cbCap').value);
    };
  }

  function start(cap) {
    savedCap = cap;
    frozen = false;
    table = { _mode: currentMode() };
    CoupleBomb.initGame(table, names.length, cap, undefined, currentMode());
    lastRevision = null;
    refreshLocal();
  }

  function syncSelection(nextView) {
    if (nextView.revision !== lastRevision) {
      lastRevision = nextView.revision;
      selectedGuess = defaultGuess(nextView);
    } else {
      selectedGuess = clampGuess(selectedGuess, nextView);
    }
  }

  function refreshLocal() {
    clearLatch();
    view = CoupleBomb.playerView(table);
    me = view.currentPlayer;
    syncSelection(view);
    save();
    render();
  }

  function submit(action, guess) {
    if (frozen) return;
    clearLatch();
    const move = { action, revision: view.revision };
    if (action === 'guess') move.guess = guess;
    if (!local) return window.makeGameMove(move);
    if (!CoupleBomb.handleMove(move, table, me)) refreshLocal();
  }

  function seatsBar() {
    return `<div class="gc-seats cb-seats" aria-label="玩家座次">${view.roles.map((_, i) => {
      const current = view.phase === 'guess' && i === view.currentPlayer;
      const badge = view.phase === 'guess'
        ? (current ? '当前猜数' : (local ? '同屏观战' : '等待猜数'))
        : (view.loser === i ? '引爆者' : '安全');
      return `<div class="${current ? 'active' : ''}">${label(i)}<br><small>${badge}</small></div>`;
    }).join('')}</div>`;
  }

  function turn() {
    const { low, high, currentPlayer } = view;
    const active = me === currentPlayer;
    const disabled = active ? '' : 'disabled';
    const danger = high - low < 10;
    const guess = clampGuess(selectedGuess, view);
    selectedGuess = guess;
    const spanLeft = low - 1;
    const spanWidth = Math.max(1, high - low + 1);
    const markerLeft = guess - 1;
    const leftPadTitle = local && view.roles.length === 2 ? `左指按住 · ${escapeHtml(rawName(0))}` : '左指按住';
    const rightPadTitle = local && view.roles.length === 2 ? `右指按住 · ${escapeHtml(rawName(1))}` : '右指按住';

    const confirmBlock = local
      ? `<div class="cb-dual-wrap">
          <div class="cb-dual-pads" role="group" aria-label="双指同时按住确认猜数">
            <button type="button" class="cb-pad" data-pad="left" aria-pressed="false">
              <span>${leftPadTitle}</span>
              <small>按住确认</small>
            </button>
            <button type="button" class="cb-pad" data-pad="right" aria-pressed="false">
              <span>${rightPadTitle}</span>
              <small>按住确认</small>
            </button>
          </div>
          <p class="cb-confirm-hint" id="cbConfirmHint" aria-live="polite">双指同时按住左右键锁定猜数 <strong>${guess}</strong>（同屏不传机）</p>
        </div>`
      : `<button type="button" class="gc-gold cb-online-submit" data-action="guess" ${disabled}>确认猜数 · ${guess}</button>`;

    return `${seatsBar()}
      <h2>${active ? (local ? '同屏轮到' : '轮到你了') : '等待对方猜数'} · ${label(currentPlayer)}</h2>
      <div class="cb-range-display ${danger ? 'is-danger' : ''}">${low}–${high}</div>
      ${danger ? '<p class="cb-danger-note">危险区 · 只剩 ' + (high - low + 1) + ' 个数</p>' : ''}
      <div class="cb-track ${danger ? 'is-danger' : ''}" aria-hidden="true">
        <span class="cb-track-active" style="left:${spanLeft}%;width:${spanWidth}%"></span>
        <span class="cb-track-marker" id="cbMarker" style="left:${markerLeft}%"></span>
      </div>
      <div class="gc-focus cb-slider-box">
        <div class="cb-picked-row">
          <small>当前区间滑杆选数</small>
          <strong class="cb-picked" id="cbPicked" aria-live="polite">${guess}</strong>
        </div>
        <div class="cb-slider-row">
          <button type="button" class="cb-step" data-step="-1" aria-label="减 1" ${!active || guess <= low ? 'disabled' : ''}>−1</button>
          <input id="cbSlider" class="cb-slider" type="range" min="${low}" max="${high}" step="1" value="${guess}"
            aria-label="在 ${low} 到 ${high} 之间选择猜数" ${disabled}>
          <button type="button" class="cb-step" data-step="1" aria-label="加 1" ${!active || guess >= high ? 'disabled' : ''}>+1</button>
        </div>
        <div class="cb-bounds"><span>${low}</span><span>可猜区间</span><span>${high}</span></div>
        ${confirmBlock}
      </div>`;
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
        <p><strong>${escapeHtml(task.action)}对方的${escapeHtml(task.part)}</strong></p>${controls}</div>`;
  }

  function historyList() {
    return `<h3>猜测记录 · ${view.history.length}</h3>
      <div style="max-height: 28dvh; overflow: auto">${view.history.slice().reverse().map(entry =>
        `<p>${label(entry.seat)} 猜 ${entry.guess} → ${entry.hit ? '引爆' : entry.low + '–' + entry.high}</p>`
      ).join('')}</div>`;
  }

  function bindGuessControls() {
    if (view.phase !== 'guess') return;
    const slider = root.querySelector('#cbSlider');
    const picked = root.querySelector('#cbPicked');
    const marker = root.querySelector('#cbMarker');
    const hint = root.querySelector('#cbConfirmHint');
    const onlineSubmit = root.querySelector('.cb-online-submit');
    const decBtn = root.querySelector('button[data-step="-1"]');
    const incBtn = root.querySelector('button[data-step="1"]');
    const leftPad = root.querySelector('button[data-pad="left"]');
    const rightPad = root.querySelector('button[data-pad="right"]');
    const activePointers = { left: new Set(), right: new Set() };
    let armedPad = null;

    function syncPadVisuals() {
      if (!leftPad || !rightPad) return;
      const leftOn = activePointers.left.size > 0 || armedPad === 'left';
      const rightOn = activePointers.right.size > 0 || armedPad === 'right';
      leftPad.classList?.toggle('is-held', leftOn);
      rightPad.classList?.toggle('is-held', rightOn);
      leftPad.setAttribute?.('aria-pressed', String(leftOn));
      rightPad.setAttribute?.('aria-pressed', String(rightOn));
    }

    function resetConfirmState() {
      clearLatch();
      armedPad = null;
      activePointers.left.clear();
      activePointers.right.clear();
      syncPadVisuals();
      if (hint) hint.innerHTML = `双指同时按住左右键锁定猜数 <strong>${selectedGuess}</strong>（同屏不传机）`;
    }

    cancelGuessConfirm = resetConfirmState;

    function updateSelected(nextVal) {
      selectedGuess = clampGuess(nextVal, view);
      if (slider) slider.value = String(selectedGuess);
      if (picked) picked.textContent = String(selectedGuess);
      if (marker) marker.style.left = (selectedGuess - 1) + '%';
      if (onlineSubmit) onlineSubmit.textContent = `确认猜数 · ${selectedGuess}`;
      if (decBtn) decBtn.disabled = me !== view.currentPlayer || selectedGuess <= view.low;
      if (incBtn) incBtn.disabled = me !== view.currentPlayer || selectedGuess >= view.high;
      resetConfirmState();
      save();
    }

    if (slider) {
      slider.oninput = () => updateSelected(slider.value);
      slider.onchange = () => updateSelected(slider.value);
    }
    if (decBtn) decBtn.onclick = () => { if (me === view.currentPlayer) updateSelected(selectedGuess - 1); };
    if (incBtn) incBtn.onclick = () => { if (me === view.currentPlayer) updateSelected(selectedGuess + 1); };

    if (local && leftPad && rightPad) {
      const pads = { left: leftPad, right: rightPad };
      function confirmGuess() {
        const guess = clampGuess(selectedGuess, view);
        resetConfirmState();
        submit('guess', guess);
      }

      function pressPad(side, pointerType, pointerId) {
        if (frozen || me !== view.currentPlayer) return;
        const pid = pointerId ?? side;
        activePointers[side].add(pid);
        syncPadVisuals();
        if (activePointers.left.size > 0 && activePointers.right.size > 0) {
          return confirmGuess();
        }
        if (pointerType === 'touch') {
          clearLatch();
          armedPad = null;
          if (hint) {
            hint.innerHTML = `已按住${side === 'left' ? '左' : '右'}侧，请另一指同时按住${side === 'left' ? '右' : '左'}侧确认 <strong>${selectedGuess}</strong>`;
          }
          return;
        }
        // Single-pointer fallback (mouse/keyboard) still requires both distinct pads.
        if (armedPad && armedPad !== side) {
          return confirmGuess();
        }
        clearLatch();
        armedPad = side;
        syncPadVisuals();
        if (hint) {
          hint.innerHTML = `已按${side === 'left' ? '左' : '右'}侧，请再按${side === 'left' ? '右' : '左'}侧完成确认 <strong>${selectedGuess}</strong>`;
        }
        latchTimer = setTimeout(() => {
          armedPad = null;
          latchTimer = null;
          syncPadVisuals();
          if (hint && activePointers.left.size === 0 && activePointers.right.size === 0) {
            hint.innerHTML = `双指同时按住左右键锁定猜数 <strong>${selectedGuess}</strong>（同屏不传机）`;
          }
        }, LATCH_MS);
      }

      function releasePad(side, pointerId) {
        const pid = pointerId ?? side;
        activePointers[side].delete(pid);
        syncPadVisuals();
        if (activePointers.left.size === 0 && activePointers.right.size === 0 && !armedPad && hint) {
          hint.innerHTML = `双指同时按住左右键锁定猜数 <strong>${selectedGuess}</strong>（同屏不传机）`;
        }
      }

      for (const side of ['left', 'right']) {
        const pad = pads[side];
        pad.onpointerdown = event => {
          event.preventDefault?.();
          pad.setPointerCapture?.(event.pointerId);
          pressPad(side, event.pointerType || 'touch', event.pointerId);
        };
        pad.onpointerup = event => releasePad(side, event.pointerId);
        pad.onpointercancel = event => releasePad(side, event.pointerId);
        pad.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault?.();
            pressPad(side, 'keyboard', 'kbd-' + side);
          }
        };
        pad.onkeyup = event => {
          if (event.key === 'Enter' || event.key === ' ') {
            releasePad(side, 'kbd-' + side);
          }
        };
      }
    }
  }

  function leaveLocal() {
    const navigate = () => {
      save();
      location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
    };
    if (!table || table.winner !== null) return navigate();
    cancelGuessConfirm?.(); // Never keep a partly pressed guess armed under a modal.
    const message = '本局尚未结束。返回大厅会保留猜数进度，再次选择同一模式的同屏游戏即可继续。';
    if (typeof PartyUI !== 'undefined' && typeof PartyUI.dialog === 'function') PartyUI.dialog('离开数字炸弹', message, navigate);
    else if (typeof window.confirm === 'function' && window.confirm(message)) navigate();
  }

  function render() {
    clearLatch();
    cancelGuessConfirm = null;
    const pause = local ? '<button data-ui="freeze">暂停一下</button>' : '';
    let content;
    if (frozen) {
      content = '<h2>全桌已暂停</h2>' + (local ? '<button data-ui="resume">解除暂停</button>' : '');
    } else {
      const again = view.winner !== null ? '<button data-ui="again" class="gc-gold">再来一局</button>' : '';
      const modeTitle = currentMode() === 'couple' ? '数字炸弹 · 情侣模式' : '数字炸弹·情侣绿帽版';
      content = `<small>${modeTitle} · ${levels[view.cap]}</small>
        <div aria-live="polite">${view.phase === 'guess' ? turn() : result()}</div>
        ${again}${pause}${historyList()}<details data-rules><summary>玩法与边界</summary>${rules}${consent}</details>`;
    }
    root.innerHTML = `<section class="gc ${local && frozen ? 'gc-mask' : ''}">
      <div>${content}<button data-ui="leave">离开房间</button></div></section>`;
    bindGuessControls();
    root.querySelectorAll('button[data-ui], button[data-action]').forEach(button => {
      button.onclick = () => {
        if (!button.isConnected) return;
        const { ui, action } = button.dataset;
        if (ui === 'leave') {
          if (local) leaveLocal();
          else window.doLeaveRoom();
          return;
        }
        if (ui === 'again') return local ? start(view.cap) : window.doRestart();
        if (action === 'guess') return submit('guess', clampGuess(selectedGuess, view));
        if (action) return submit(action);
        if (ui === 'freeze') frozen = true;
        if (ui === 'resume') frozen = false;
        save();
        render();
      };
    });
  }

  if (local) {
    document.addEventListener('click', event => {
      if (!table || table.winner !== null || !event.target.closest?.('a.gn-nav-back')) return;
      event.preventDefault();
      leaveLocal();
    });
    restore();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('couplebomb', {
      showRules() {
        // The waiting room has no board or game state yet.
        const content = document.createElement('div');
        content.innerHTML = rules + consent;
        PartyUI.dialog('数字炸弹 · 玩法与边界', content);
      },
      render(next, container, index) {
        root = container;
        view = next;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        syncSelection(next);
        render();
      },
      onSafety(common) {
        frozen = common.frozen;
        if (root && view) render();
      },
      onReturnToLobby() {
        clearLatch();
        root = view = null;
        lastRevision = null;
      }
    });
  }
})();
