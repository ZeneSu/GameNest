(() => {
  const rules = window.PairQuiz;
  const local = document.getElementById('localPair');
  const stages = ['相识', '换位', '相约'];
  const letter = seat => 'ABCD'[seat];
  const percent = value => value == null ? '—' : value + '%';
  const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const isCouple = mode === 'couple';
  const couplePresets = {
    '2p_couple': { p0: '玩家A', p1: '玩家B' },
    '3p_couple': { p0: '玩家A', p1: '玩家B', p2: '玩家C' },
    '4p_couple': { p0: '玩家A', p1: '玩家B', p2: '玩家C', p3: '玩家D' },
  };
  const swapPresets = typeof ROLE_PRESETS !== 'undefined'
    ? { '2p_pair': { p0: '恋人甲', p1: '恋人乙' }, ...ROLE_PRESETS }
    : couplePresets;
  const presetTable = isCouple ? couplePresets : swapPresets;
  const saveKey = isCouple ? 'pairquiz.local.couple.v1' : 'pairquiz.local.v1';
  let root, view, me, state, roles, light, frozen, locked, timer, submitTimer, submitting, pendingTicket, deck, preset;
  let draftQuestionId = null;
  let draftChoice = null;
  let draftNote = '';

  function save() {
    try {
      const snapshot = state ? {
        phase: state.phase, stage: state.stage, mode: state.mode, startedAt: state.startedAt,
        answers: state.answers, results: state.results,
      } : null;
      localStorage.setItem(saveKey, JSON.stringify({ preset, light: !!light, state: snapshot }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validSaved(saved, count) {
    const expectedMode = count === 2 ? 'couple' : count === 3 ? 'triangle' : 'all_pairs';
    if (!saved || ![1, 2, 3].includes(saved.stage) ||
        saved.mode !== expectedMode ||
        !Number.isFinite(saved.startedAt)) return false;
    const cleanDeck = rules.filterDeck ? rules.filterDeck(deck, mode) : deck;
    const main = cleanDeck.filter(q => !q.id.startsWith('light'));
    const res = cleanDeck.filter(q => q.id.startsWith('light'));
    const stageCounts = [1, 2, 3].map(s => main.filter(q => q.stage === s).length);
    if (saved.stage === 3 && light) stageCounts[2] = res.length;
    const ends = [stageCounts[0], stageCounts[0] + stageCounts[1], stageCounts[0] + stageCounts[1] + stageCounts[2]];
    if (saved.phase === 'answer') {
      if (!Array.isArray(saved.answers) || saved.answers.length !== count) return false;
      const min = saved.stage > 1 ? ends[saved.stage - 2] : 0;
      const max = ends[saved.stage - 1];
      return saved.answers.every(row => Array.isArray(row) && row.length >= min && row.length <= max &&
          row.every(choice => [0, 1, 2, null].includes(choice))) &&
        saved.answers.some(row => row.length < max);
    }
    if (saved.phase === 'over') {
      const pairs = count * (count - 1) / 2;
      return Array.isArray(saved.results) && saved.results.length === pairs &&
        saved.results.every(pair => Number.isInteger(pair?.a) && Number.isInteger(pair.b) &&
          pair.a >= 0 && pair.b > pair.a && pair.b < count &&
          Number.isInteger(pair.count) && pair.count >= 0 && pair.count <= ends[2] &&
          (pair.percent === null || Number.isInteger(pair.percent)) &&
          Array.isArray(pair.dimensions) && pair.dimensions.length === rules.dimensions.length);
    }
    return false;
  }

  function rebuildState(saved, count) {
    const s = rules.createState();
    rules.initGame(s, count, deck, mode);
    s.phase = saved.phase;
    s.stage = saved.stage;
    s.startedAt = saved.startedAt;
    if (saved.stage === 3 && light) {
      const start = s.stageEnds[1];
      s.questions.splice(start, s.questions.length - start, ...s.reserve);
      s.stageEnds = [s.stageEnds[0], s.stageEnds[1], s.questions.length];
    }
    s.answers = saved.phase === 'answer' ? saved.answers.map(row => row.slice()) : Array.from({ length: count }, () => []);
    s.results = saved.phase === 'over' ? saved.results : undefined;
    return s;
  }

  function syncPause() {
    if (!local) return;
    const pause = document.getElementById('pqFreeze');
    if (!pause) return;
    pause.hidden = !view || view.phase === 'over';
    pause.textContent = frozen ? '同意继续 · 解除暂停' : '暂停一下';
  }

  function bindPause() {
    const pause = document.getElementById('pqFreeze');
    if (!pause) return;
    pause.onclick = () => {
      onSafety({ frozen: !frozen });
      syncPause();
    };
    syncPause();
  }

  function clearSubmitting(restoreControls = false) {
    clearTimeout(submitTimer);
    submitTimer = null;
    submitting = false;
    if (!restoreControls || !root) return;
    const actions = root.querySelectorAll?.('.pq-actions button') || [];
    const [skip, confirm] = actions;
    if (skip) {
      skip.disabled = false;
      skip.textContent = '跳过';
      skip.removeAttribute?.('aria-busy');
    }
    const choices = root.querySelector?.('.pq-choices');
    let hasChoice = false;
    if (choices?.children) {
      for (const btn of choices.children) {
        btn.disabled = false;
        if (btn.getAttribute?.('aria-pressed') === 'true') hasChoice = true;
      }
    }
    if (confirm) {
      confirm.disabled = !hasChoice;
      confirm.textContent = '确认答案';
      confirm.removeAttribute?.('aria-busy');
    }
    const statusEl = root.querySelector?.('.pq-submit-status');
    if (statusEl) statusEl.textContent = '';
  }

  function reset() {
    clearTimeout(timer);
    clearSubmitting(false);
    if (view && root) root.replaceChildren();
    view = null;
    pendingTicket = null;
    draftQuestionId = null;
    draftChoice = null;
    draftNote = '';
    locked = true;
    frozen = !local && !!window.roomCommon?.frozen;
  }

  function card(html) {
    root.innerHTML = '<section class="pq-card">' + html + '</section>';
  }

  function handoff() {
    clearTimeout(timer);
    locked = true;
    pendingTicket = null;
    const role = local ? roles[me] : window.roomCommon?.seats.find(p => p.index === me)?.label;
    const done = view.phase === 'over';
    card(`<header>色心成双 · ${done ? '本局结束' : '第 ' + view.stage + ' 阶段'}</header>
      <h2 class="party-handoff">${done ? '请大家一起查看' : `${PartyUI.avatar(me, role)}
        <span>请 ${letter(me)} 席 · ${role || '玩家'} 接手</span>`}</h2>
      <p>${done ? '确认全员同意后点「查看默契」。' : '请其他人移开视线。接手后连续作答，想略过的问题可以跳过。'}</p>
      <button class="pq-primary" disabled>交接保护中…</button>`);
    const button = root.querySelector('button');
    timer = setTimeout(() => {
      button.textContent = done ? '查看默契' : '我已接手';
      button.disabled = false;
      button.onclick = () => {
        if (frozen || !button.isConnected) return;
        locked = false;
        show();
      };
    }, 800);
  }

  function onSafety(common) {
    if (frozen === common.frozen) return;
    frozen = common.frozen;
    clearTimeout(timer);
    clearSubmitting(false);
    pendingTicket = null;
    if (!view) return;
    syncPause();
    if (frozen) {
      card('<h2>已暂停</h2><p>先确认每个人都愿意继续。</p>');
    } else show();
  }

  function submit(choice, controls = {}) {
    if (locked || frozen || submitting) return;
    const move = { action: 'answer', id: view.question.id, choice };
    if (!local) {
      submitting = true;
      const { skip, confirm, choices, statusEl } = controls;
      if (skip) {
        skip.disabled = true;
        if (choice === null) {
          skip.textContent = '跳过中…';
          skip.setAttribute?.('aria-busy', 'true');
        }
      }
      if (confirm) {
        confirm.disabled = true;
        if (choice !== null) {
          confirm.textContent = '提交中…';
          confirm.setAttribute?.('aria-busy', 'true');
        }
      }
      if (choices?.children) {
        for (const btn of choices.children) btn.disabled = true;
      }
      if (statusEl) statusEl.textContent = choice === null ? '正在跳过，请稍候…' : '正在提交，请稍候…';
      clearTimeout(submitTimer);
      submitTimer = setTimeout(() => clearSubmitting(true), 5000);
      return window.makeGameMove(move);
    }
    rules.handleMove(move, state, me, light);
    draftQuestionId = null;
    draftChoice = null;
    draftNote = '';
    save();
    const next = rules.pending(state)[0];
    if (next != null && next !== me) locked = true;
    render(rules.playerView(state, next ?? me), local, next ?? me);
  }

  function question() {
    const q = view.question;
    if (draftQuestionId !== q.id) {
      draftQuestionId = q.id;
      draftChoice = null;
      draftNote = '';
    }
    const total = view.total || 36;
    const stageTotal = view.stageTotal || 12;
    const stageStart = view.stageStart ?? (view.stage - 1) * 12;
    const stageIndex = view.index - stageStart + 1;
    const answered = view.index;
    card(`<header>${stages[view.stage - 1]} · ${q.dimension}<span>${letter(me)} 席 · ${stageIndex} / ${stageTotal}</span></header>
      <div class="pq-progress-meta"><span>第 ${view.stage} / 3 阶段</span><span>总进度 ${answered} / ${total}</span></div>
      <progress value="${answered}" max="${total}" aria-label="总进度 ${answered} / ${total}"></progress><h2></h2>
      <div class="pq-choices"></div>
      ${q.allow_free_text ? '<input maxlength="100" aria-label="私人补充" autocomplete="off" placeholder="可选补充，仅本题可见，离开即清空">' : ''}
      <div class="pq-actions"><button>跳过</button><button disabled class="pq-primary">确认答案</button></div>
      <div class="pq-submit-status" role="status" aria-live="polite"></div>
      <small>18+ · 尊重彼此边界，随时可喊停。</small>`);
    root.querySelector('h2').textContent = q.text;
    const noteInput = q.allow_free_text ? root.querySelector('input') : null;
    if (noteInput) {
      noteInput.value = draftNote;
      noteInput.oninput = () => { draftNote = noteInput.value; };
    }
    const [skip, confirm] = root.querySelectorAll('.pq-actions button');
    const choices = root.querySelector('.pq-choices');
    const statusEl = root.querySelector('.pq-submit-status');
    const controls = { skip, confirm, choices, statusEl };
    skip.onclick = () => submit(null, controls);
    q.options.forEach((option, index) => {
      const button = document.createElement('button');
      button.textContent = option;
      if (draftChoice === index) button.setAttribute('aria-pressed', 'true');
      button.onclick = () => {
        if (submitting) return;
        draftChoice = index;
        for (const other of choices.children) other.setAttribute('aria-pressed', String(button === other));
        confirm.disabled = false;
        confirm.onclick = () => submit(index, controls);
      };
      choices.append(button);
    });
    if (draftChoice !== null && draftChoice >= 0 && draftChoice < q.options.length) {
      confirm.disabled = false;
      confirm.onclick = () => submit(draftChoice, controls);
    }
  }

  // Adapted from ZeneSu/party-game-site 2082d43, public/games/couple/certificate.js.
  // Draw only anonymous pair scores. No profile, room, question or answer fields.
  function certificate(results) {
    if (locked || frozen || window.roomCommon?.frozen) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff2da';
    ctx.fillRect(0, 0, 1080, 1440);
    ctx.strokeStyle = '#ae8053';
    ctx.lineWidth = 3;
    for (const inset of [38, 52]) ctx.strokeRect(inset, inset, 1080 - inset * 2, 1440 - inset * 2);
    ctx.textAlign = 'center';
    function line(text, y, size) {
      ctx.font = '700 ' + size + 'px serif';
      ctx.fillStyle = '#812f36';
      ctx.fillText(text, 540, y, 900);
    }
    line('色心成双', 190, 78);
    line('默契证书', 280, 48);
    line('偏好   /   边界   /   节奏   /   互动', 375, 36);
    results.forEach(({ a, b, percent: total, dimensions }, i) => {
      const y = 500 + i * (results.length === 3 ? 255 : 130);
      line(letter(a) + '  ×  ' + letter(b) + '     ' + percent(total), y, 48);
      line(dimensions.map(percent).join('   /   '), y + 52, 32);
    });
    line('烛光小聚  ·  只记录此刻的默契', 1330, 32);
    const preview = root.querySelector('.pq-image');
    if (window.GameNestNative) {
      preview.replaceChildren(canvas, '请截图保存证书');
      return;
    }
    const link = document.createElement('a');
    link.textContent = '下载证书 PNG';
    link.download = '色心成双.png';
    link.href = canvas.toDataURL('image/png');
    preview.replaceChildren(canvas, link);
  }

  function results() {
    if (!view.results?.length) return card('<h2>本局已结束</h2><p>参与人数不足，请点「返回房间」重新邀请玩家。</p>');
    card(`<header>色心成双 · 三阶段完成</header><h2>我们的默契</h2>
      <table><thead><tr><th>配对</th><th>总分</th>${rules.dimensions.map(d => '<th>' + d + '</th>').join('')}</tr></thead>
      <tbody>${view.results.map(pair => `<tr><th>${letter(pair.a)} × ${letter(pair.b)}</th>
        <td>${percent(pair.percent)}</td>${pair.dimensions.map(n => '<td>' + percent(n) + '</td>').join('')}</tr>`).join('')}</tbody></table>
      <p>仅统计双方都作答的题目，— 表示暂无共同作答。</p>
      <small>证书仅含座位代号和分数。分享前请先征得所有人同意。</small>
      <button class="pq-primary">生成默契证书</button><div class="pq-image"></div>
      ${local ? '<button data-again>再来一局</button>' : ''}`);
    root.querySelector('button').onclick = () => {
      if (locked || frozen) return;
      if (local) return certificate(view.results);
      // Request authorization through game_move so Freeze also gates generation on the server.
      pendingTicket = Date.now();
      window.makeGameMove({ action: 'certificate', ticket: pendingTicket });
    };
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = () => {
      state = null;
      reset();
      const pause = document.getElementById('pqFreeze');
      if (pause) pause.hidden = true;
      save();
      showSetup();
    };
  }

  function show() {
    syncPause();
    if (frozen) return card('<h2>已暂停</h2><p>先确认每个人都愿意继续。</p>');
    if (me < 0) return card('<h2>私密问卷进行中</h2><p>请等待下一局入座。</p>');
    if (locked) return handoff();
    if (view.phase === 'over') return results();
    if (!view.question) return card(`<h2>本轮已交卷</h2><p>还有 ${view.remaining} 人在作答。</p>`);
    question();
  }

  function render(next, container, seat) {
    const changed = !view || me !== seat || root !== container || view.stage !== next.stage || view.startedAt !== next.startedAt;
    const samePage = !changed && view.phase === next.phase && view.index === next.index &&
      (next.question || next.phase === 'over' || view.remaining === next.remaining);
    root = container;
    me = seat;
    view = next;
    if (changed || (!samePage && view.phase === 'over')) locked = true;
    if (!samePage) {
      if (view.question?.id !== draftQuestionId) {
        draftQuestionId = view.question?.id || null;
        draftChoice = null;
        draftNote = '';
      }
      clearSubmitting(false);
      show();
    }
    if (pendingTicket != null && next.ticket === pendingTicket) {
      pendingTicket = null;
      certificate(next.results);
    }
  }

  function showSetup() {
    state = null;
    card(`<header>同屏轮玩 · 18+</header><h2>色心成双</h2>
      <p>三阶段轮流私密作答，全部完成后看两两默契。请先确认每个人同意参与，随时可跳过或暂停。</p>
      <label>${isCouple ? '参与人数' : '座位预设'}<select>${Object.entries(presetTable).map(([id, entry]) =>
        `<option value="${id}">${Object.values(entry).join(' / ')}</option>`).join('')}</select></label>
      <label><input type="checkbox"> 第三阶段使用轻松备用题</label>
      <details data-rules><summary>如何计分</summary>相同选项 1 分，相邻 0.7 分，相隔两档 0.2 分。跳过的题不计分。</details>
      <button class="pq-primary">开始交接</button>`);
    const select = root.querySelector('select');
    const input = root.querySelector('input');
    if (preset && Object.hasOwn(presetTable, preset)) select.value = preset;
    if (light !== undefined) input.checked = light;
    select.onchange = input.onchange = () => {
      preset = select.value;
      light = !!input.checked;
      save();
    };
    root.querySelector('button').onclick = () => {
      preset = select.value;
      roles = Object.values(presetTable[preset]);
      light = !!input.checked;
      state = rules.createState();
      rules.initGame(state, roles.length, deck, mode);
      save();
      bindPause();
      render(rules.playerView(state, 0), root, 0);
    };
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return showSetup();
    }
    if (!saved || typeof saved.preset !== 'string' || !Object.hasOwn(presetTable, saved.preset) ||
        typeof saved.light !== 'boolean') return showSetup();
    preset = saved.preset;
    light = saved.light;
    roles = Object.values(presetTable[preset]);
    if (freshEntry || saved.state?.phase === 'over' || !validSaved(saved.state, roles.length)) {
      state = null;
      if (freshEntry || saved.state?.phase === 'over') save();
      return showSetup();
    }
    state = rebuildState(saved.state, roles.length);
    bindPause();
    const next = rules.pending(state)[0] ?? 0;
    render(rules.playerView(state, next), root, next);
  }

  async function setup() {
    root = local;
    root.textContent = '正在加载问卷…';
    const response = await fetch('/pairquiz.json');
    deck = await response.json();
    restore();
  }

  reset();
  if (local) setup().catch(() => { local.textContent = '问卷加载失败，请刷新重试。'; PartyUI.notice(local.textContent); });
  else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('pairquiz', { render, reset, onSafety, onError: () => clearSubmitting(true) });
  }
})();
