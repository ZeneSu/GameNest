(() => {
  const local = document.getElementById('coupleQuizLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const rules = '每批先预填 5 题再一起批量揭晓，大幅减少传机次数。两人同选得 1 分，连续同选从第二题起每题额外加 1 分。不同、跳过或缺答均为 0 分并中断连对。三人时首尾两位另算一组，四人时前两位、后两位各一组。';
  let root = local;
  let names, table, view, me;
  let frozen = false;
  let masked = false;
  let draftKey = null;
  let draftChoices = [];
  let draftStep = 0;

  function label(seat) {
    const name = local ? names[seat] : window.roomCommon?.seats.find(p => p.index === seat)?.nickname;
    const safe = (name || '玩家' + (seat + 1)).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return PartyUI.avatarLabel(seat, name, safe + ' · ' + view.roles[seat]);
  }

  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }

  function activeBatch() {
    if (Array.isArray(view?.batch) && view.batch.length) return view.batch;
    return view?.question ? [view.question] : [];
  }

  function syncDraft() {
    if (!view || view.phase !== 'answer') {
      draftKey = null;
      draftChoices = [];
      draftStep = 0;
      return;
    }
    const batch = activeBatch();
    const nextKey = `${view.revision}:${me}:${batch.length}`;
    if (nextKey !== draftKey) {
      draftKey = nextKey;
      draftChoices = Array(batch.length).fill(undefined);
      draftStep = 0;
    }
  }

  function nextUnfilled(fromIndex) {
    const len = draftChoices.length;
    for (let i = fromIndex + 1; i < len; i++) {
      if (draftChoices[i] === undefined) return i;
    }
    for (let i = 0; i < fromIndex; i++) {
      if (draftChoices[i] === undefined) return i;
    }
    return Math.min(fromIndex, Math.max(0, len - 1));
  }

  function setup() {
    const mode = currentMode();
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    root.innerHTML = `<section class="gc gc-setup">
      <a href="${backHref}">返回大厅</a><h1>情侣默契问答</h1>
      <p>18+ · 先预填 5 题再批量揭晓 · 减少传机 · 自愿作答，随时可跳过</p>
      <label>人数<select id="cqCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
      <label>题数<select id="cqTotal">
        <option value="5">5 题（1 批）</option>
        <option value="10" selected>10 题（2 批）</option>
        <option value="15">15 题（3 批）</option>
      </select></label>
      <label>${mode === 'couple' ? '双方' : '全员'}强度上限<select id="cqCap">
        ${Object.entries(levels).map(([key, text]) => `<option value="${key}">${text}</option>`).join('')}
      </select></label>
      <div id="cqNames"></div><details data-rules><summary>计分与批量揭晓规则</summary>${rules}</details><button class="gc-gold">${mode === 'couple' ? '双方' : '全员'}同意，开始预填 5 题</button>
    </section>`;
    const count = root.querySelector('#cqCount');
    count.onchange = () => {
      root.querySelector('#cqNames').innerHTML = OldMaid.roles(Number(count.value), mode).map((role, i) =>
        `<label>${role}<input maxlength="12" placeholder="玩家${i + 1}"></label>`).join('');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), field => field.value.trim() || field.placeholder);
      start(root.querySelector('#cqCap').value, Number(root.querySelector('#cqTotal').value));
    };
  }

  function start(cap, total) {
    table = { _mode: currentMode() };
    CoupleQuiz.initGame(table, names.length, cap, total, currentMode());
    refresh();
  }

  function refresh() {
    view = CoupleQuiz.playerView(table);
    me = view.submitted.indexOf(false);
    // Only mask when handing off to the next player within the same batch.
    masked = view.phase === 'answer' && view.submitted.some(Boolean);
    syncDraft();
    render();
  }

  function scores() {
    return view.pairs.map(pair => {
      const result = view.phase === 'over'
        ? `<p>默契度 ${pair.matches}/${view.total}（${Math.round(pair.matches * 100 / view.total)}%） · ${pair.rating}</p>` : '';
      return `<div class="cq-pair">${pair.seats.map(label).join(' × ')}<br>
        <strong>${pair.points} 分 · 连对 ${pair.streak} 题</strong>${result}</div>`;
    }).join('');
  }

  function question(host) {
    const batch = activeBatch();
    const status = view.submitted.map((done, i) =>
      `<div class="${done ? 'active' : ''}">${label(i)}<br>${done ? `已预填 ${batch.length} 题` : '待预填'}</div>`).join('');
    if (view.submitted[me] !== false) {
      return `<div class="gc-focus"><small>第 ${view.batchIndex || 1} / ${view.batchTotal || 1} 批 · 共 ${batch.length} 题</small>
        <h2>已提交本批 ${batch.length} 题</h2>
        <p>等待其他人完成预填后一起批量揭晓</p></div>
        <div aria-live="polite" class="gc-seats">${status}</div>
        ${host && !local ? '<button data-action="force">强制批量揭晓（未交按缺答计）</button>' : ''}`;
    }

    const q = batch[draftStep] || batch[0];
    const picked = draftChoices[draftStep];
    const filledCount = draftChoices.filter(v => v !== undefined).length;
    const allFilled = filledCount === batch.length;
    const remainingPlayers = view.submitted.filter(done => !done).length;
    const submitLabel = local
      ? (remainingPlayers > 1 ? `锁定这 ${batch.length} 题，交给下一位` : `锁定这 ${batch.length} 题，批量揭晓`)
      : `提交这 ${batch.length} 题`;

    const pills = batch.map((_, idx) => {
      const val = draftChoices[idx];
      const cls = ['cq-pill'];
      if (idx === draftStep) cls.push('is-current');
      if (val === null) cls.push('is-skipped');
      else if (val !== undefined) cls.push('is-done');
      return `<button type="button" class="${cls.join(' ')}" data-draft-step="${idx}" aria-current="${idx === draftStep ? 'step' : 'false'}">${idx + 1}</button>`;
    }).join('');

    const buttons = q.options.map((option, i) =>
      `<button type="button" class="${picked === i ? 'is-selected' : ''}" data-draft-choice="${i}" aria-pressed="${picked === i}">${option}</button>`).join('');

    const nav = `<div class="cq-draft-nav">
      <button type="button" data-draft-nav="-1" ${draftStep <= 0 ? 'disabled' : ''}>上一题</button>
      <button type="button" class="${picked === null ? 'is-selected' : ''}" data-draft-skip="1">跳过本题</button>
      <button type="button" data-draft-nav="1" ${draftStep >= batch.length - 1 ? 'disabled' : ''}>下一题</button>
    </div>`;

    const readyBox = allFilled
      ? `<div class="cq-batch-ready">
          <p>本批 ${batch.length} 题已全部预填完成，可点击上方题号检查修改，或立即锁定。</p>
          <button type="button" class="gc-gold cq-submit-batch" data-action="batch">${submitLabel}</button>
        </div>`
      : `<p class="cq-draft-tip">已预填 ${filledCount} / ${batch.length} 题，填完 ${batch.length} 题后一次性锁定。</p>`;

    return `<div class="gc-focus">
      <small>${local ? `${label(me)} · ` : ''}${levels[q.level]} · 本批第 ${draftStep + 1} / ${batch.length} 题（先预填再批量揭晓）</small>
      <div class="cq-steps" role="tablist" aria-label="本批题号">${pills}</div>
      <h2>${q.prompt}</h2>
      <div class="cq-options" role="group" aria-label="预填本题答案">${buttons}</div>
      ${nav}
      ${readyBox}
    </div>
    <div aria-live="polite" class="gc-seats">${status}</div>
    ${host && !local ? '<button data-action="force">强制批量揭晓（未交按缺答计）</button>' : ''}`;
  }

  function review(entry, index) {
    const answers = entry.answers.map((choice, seat) =>
      `<p>${label(seat)} · ${choice === null ? '跳过或缺答' : entry.question.options[choice]}</p>`).join('');
    const gains = entry.gains.map((gain, i) =>
      `<p>${view.pairs[i].seats.map(s => view.roles[s]).join(' × ')} · ${gain ? '同选 +' + gain : '未得分'}</p>`).join('');
    return `<article class="cq-review"><strong>${index + 1}. ${entry.question.prompt}</strong>
      ${entry.forced ? '<p>房主强制揭晓</p>' : ''}${answers}${gains}</article>`;
  }

  function batchSummary(entries) {
    const lines = view.pairs.map((pair, idx) => {
      const matched = entries.filter(e => e.gains[idx] > 0).length;
      const gained = entries.reduce((sum, e) => sum + (e.gains[idx] || 0), 0);
      return `<p>${pair.seats.map(s => view.roles[s]).join(' × ')} · 本批同选 <strong>${matched}/${entries.length}</strong> 题 · 本批 <strong>+${gained} 分</strong></p>`;
    }).join('');
    return `<div class="cq-batch-summary">
      <h3>第 ${view.batchIndex || 1} / ${view.batchTotal || 1} 批 · 批量揭晓（共 ${entries.length} 题）</h3>
      ${lines}
    </div>`;
  }

  function board() {
    const host = local || window.roomCommon?.host;
    const n = view.history.length;
    if (view.phase === 'over') {
      return `<h2>本局默契度</h2>${scores()}
        <button data-ui="again" class="gc-gold">再来一局</button>
        <h3>逐题回顾</h3>${view.history.map(review).join('')}`;
    }
    const answering = view.phase === 'answer';
    const batchLen = activeBatch().length || (view.batchSize || 5);
    const completed = answering ? n : n;
    const revealCount = view.lastRevealCount || Math.min(batchLen, n);
    const startIdx = Math.max(0, n - revealCount);
    const revealed = answering ? [] : view.history.slice(startIdx);
    const remaining = view.total - n;
    const nextLabel = n === view.total
      ? '查看结算'
      : `开始下一批（${Math.min(view.batchSize || 5, remaining)} 题）`;
    const next = host ? `<button class="gc-gold" data-action="next">${nextLabel}</button>` : '等待房主继续';
    const progressLabel = answering
      ? `第 ${view.batchIndex || 1} / ${view.batchTotal || 1} 批 · 第 ${n + 1}–${n + batchLen} / ${view.total} 题`
      : `已完成 ${n} / ${view.total} 题 · 批量揭晓`;
    return `<small>情侣默契问答 · ${progressLabel}</small>
      <progress aria-label="答题进度" value="${answering ? Math.min(view.total, n + draftChoices.filter(v => v !== undefined).length) : completed}" max="${view.total}"></progress>
      ${answering ? question(host) : `<div class="cq-reveal" aria-live="polite">${batchSummary(revealed)}${revealed.map((entry, offset) => review(entry, startIdx + offset)).join('')}${next}</div>`}
      ${scores()}<details data-rules><summary>计分与批量揭晓规则</summary>${rules}</details>`;
  }

  function render() {
    let content;
    const batchLen = activeBatch().length || (view?.batchSize || 5);
    if (frozen) {
      content = '<h2>全桌暂停</h2>' + (local ? '<button data-ui="resume">解除暂停</button>' : '');
    } else if (masked) {
      const doneCount = view.submitted.filter(Boolean).length;
      const handoffNote = doneCount > 0 ? `<p>前一位已完成 ${batchLen} 题预填</p>` : '';
      content = `${handoffNote}<h2>请把设备交给<br>${label(me)}</h2><button class="gc-gold" data-ui="show">本人确认，预填这 ${batchLen} 题</button>`;
    } else content = board();
    root.innerHTML = `<section class="gc cq ${local && (masked || frozen) ? 'gc-mask' : ''}"><div>
      ${content}
      ${local && !frozen ? '<button data-ui="freeze">暂停一下</button>' : ''}
      <button data-ui="leave">离开房间</button></div></section>`;
    root.querySelectorAll('button').forEach(button => {
      button.onclick = () => {
        if (!button.isConnected) return;
        const { ui, action, draftChoice, draftStep: stepAttr, draftNav, draftSkip } = button.dataset;
        if (ui === 'leave') {
          if (local) location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
          else window.doLeaveRoom();
          return;
        }
        if (ui === 'again') return local ? start(view.cap, view.total) : window.doRestart();
        if (!masked && !frozen && view?.phase === 'answer') {
          if (stepAttr !== undefined) {
            draftStep = Number(stepAttr);
            return render();
          }
          if (draftNav !== undefined) {
            draftStep = Math.min(draftChoices.length - 1, Math.max(0, draftStep + Number(draftNav)));
            return render();
          }
          if (draftChoice !== undefined) {
            draftChoices[draftStep] = Number(draftChoice);
            draftStep = nextUnfilled(draftStep);
            return render();
          }
          if (draftSkip !== undefined) {
            draftChoices[draftStep] = null;
            draftStep = nextUnfilled(draftStep);
            return render();
          }
        }
        if (action && !masked && !frozen) {
          const move = { action, revision: view.revision };
          if (action === 'batch') {
            if (draftChoices.some(v => v === undefined)) return;
            move.choices = draftChoices.slice();
          }
          if (!local) return window.makeGameMove(move);
          if (!CoupleQuiz.handleMove(move, table, Math.max(me, 0), true)) refresh();
          return;
        }
        if (ui === 'show') masked = false;
        if (ui === 'freeze') {
          frozen = true;
          masked = view.phase === 'answer';
        }
        if (ui === 'resume') frozen = false;
        render();
      };
    });
  }

  if (local) {
    function conceal() {
      if (view?.phase === 'answer') {
        masked = true;
        render();
      }
    }
    window.addEventListener('blur', conceal);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', conceal);
    setup();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('couplequiz', {
      render(next, container, seat) {
        root = container;
        view = next;
        me = seat;
        frozen = !!window.roomCommon?.frozen;
        syncDraft();
        render();
      },
      onSafety(common) {
        frozen = common.frozen;
        if (root && view) render();
      },
      onReturnToLobby() {
        root = view = null;
        draftKey = null;
        draftChoices = [];
        draftStep = 0;
      }
    });
  }
})();
