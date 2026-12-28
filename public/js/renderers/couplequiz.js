(() => {
  const local = document.getElementById('coupleQuizLocal');
  const levels = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const rules = '两人同选得 1 分，连续同选从第二题起每题额外加 1 分。不同、跳过或缺答均为 0 分并中断连对。三人时第三位与第一位另算一组，四人时前两位、后两位各一组。';
  let root = local;
  let names, table, view, me;
  let frozen = false;
  let masked = false;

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

  function setup() {
    const mode = currentMode();
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    root.innerHTML = `<section class="gc gc-setup">
      <a href="${backHref}">返回大厅</a><h1>情侣默契问答</h1>
      <p>18+ · 同屏传机 · 自愿作答，随时可跳过</p>
      <label>人数<select id="cqCount"><option>2</option><option>3</option><option>4</option></select></label>
      <label>题数<select id="cqTotal"><option>5</option><option selected>10</option><option>15</option></select></label>
      <label>全员强度上限<select id="cqCap">
        ${Object.entries(levels).map(([key, text]) => `<option value="${key}">${text}</option>`).join('')}
      </select></label>
      <div id="cqNames"></div><details data-rules><summary>计分规则</summary>${rules}</details><button class="gc-gold">全员同意，开始答题</button>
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
    masked = view.phase === 'answer';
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
    const status = view.submitted.map((done, i) =>
      `<div class="${done ? 'active' : ''}">${label(i)}<br>${done ? '已提交' : '未作答'}</div>`).join('');
    const buttons = view.question.options.map((option, i) =>
      `<button data-action="answer" data-choice="${i}">${option}</button>`).join('');
    const controls = view.submitted[me] === false
      ? `<div class="cq-options" role="group" aria-label="选择后立即提交">${buttons}</div>
         <button data-action="skip">跳过本题</button>` : '<p>等待其他人提交</p>';
    return `<div class="gc-focus"><small>${levels[view.question.level]} · 点击即提交</small>
      <h2>${view.question.prompt}</h2>${controls}</div>
      <div aria-live="polite" class="gc-seats">${status}</div>
      ${host && !local ? '<button data-action="force">强制揭晓（未答按缺答计）</button>' : ''}`;
  }

  function review(entry, index) {
    const answers = entry.answers.map((choice, seat) =>
      `<p>${label(seat)} · ${choice === null ? '跳过或缺答' : entry.question.options[choice]}</p>`).join('');
    const gains = entry.gains.map((gain, i) =>
      `<p>${view.pairs[i].seats.map(s => view.roles[s]).join(' × ')} · ${gain ? '同选 +' + gain : '未得分'}</p>`).join('');
    return `<article class="cq-review"><strong>${index + 1}. ${entry.question.prompt}</strong>
      ${entry.forced ? '<p>房主强制揭晓</p>' : ''}${answers}${gains}</article>`;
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
    const round = answering ? n + 1 : n;
    const next = host ? `<button class="gc-gold" data-action="next">${n === view.total ? '查看结算' : '下一题'}</button>` : '等待房主继续';
    return `<small>情侣默契问答 · 第 ${round} / ${view.total} 题</small>
      <progress aria-label="答题进度" value="${round}" max="${view.total}"></progress>
      ${answering ? question(host) : `<div class="cq-reveal" aria-live="polite">${review(view.history[n - 1], n - 1)}${next}</div>`}
      ${scores()}<details data-rules><summary>计分规则</summary>${rules}</details>`;
  }

  function render() {
    let content;
    if (frozen) {
      content = '<h2>全桌暂停</h2>' + (local ? '<button data-ui="resume">解除暂停</button>' : '');
    } else if (masked) {
      content = `<h2>请把设备交给<br>${label(me)}</h2><button class="gc-gold" data-ui="show">本人确认，查看题目</button>`;
    } else content = board();
    root.innerHTML = `<section class="gc cq ${local && (masked || frozen) ? 'gc-mask' : ''}"><div>
      ${content}
      ${local && !frozen ? '<button data-ui="freeze">暂停一下</button>' : ''}
      <button data-ui="leave">离开房间</button></div></section>`;
    root.querySelectorAll('button').forEach(button => {
      button.onclick = () => {
        if (!button.isConnected) return;
        const { ui, action, choice } = button.dataset;
        if (ui === 'leave') {
          if (local) location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
          else window.doLeaveRoom();
          return;
        }
        if (ui === 'again') return local ? start(view.cap, view.total) : window.doRestart();
        if (action && !masked && !frozen) {
          const move = { action, revision: view.revision };
          if (action === 'answer') move.choice = Number(choice);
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
