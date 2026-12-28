(() => {
  const rules = window.PairQuiz;
  const local = document.getElementById('localPair');
  const stages = ['相识', '换位', '相约'];
  const letter = seat => 'ABCD'[seat];
  const percent = value => value == null ? '—' : value + '%';
  let root, view, me, state, roles, light, frozen, locked, timer, pendingTicket;

  function reset() {
    clearTimeout(timer);
    if (view && root) root.replaceChildren();
    view = null;
    pendingTicket = null;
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
      <p>${done ? '确认全员同意后查看汇总。' : '请其他人移开视线。接手后连续作答，想略过的问题可以跳过。'}</p>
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
    locked = true;
    pendingTicket = null;
    if (!view) return;
    if (frozen) {
      card('<h2>已暂停</h2><p>先确认每个人都愿意继续。</p>');
    } else show();
  }

  function submit(choice) {
    if (locked || frozen) return;
    const move = { action: 'answer', id: view.question.id, choice };
    if (!local) return window.makeGameMove(move);
    rules.handleMove(move, state, me, light);
    const next = rules.pending(state)[0];
    if (next != null && next !== me) locked = true;
    render(rules.playerView(state, next ?? me), local, next ?? me);
  }

  function question() {
    const q = view.question;
    card(`<header>${stages[view.stage - 1]} · ${q.dimension}<span>${letter(me)} 席 · ${view.index % 12 + 1} / 12</span></header>
      <progress value="${view.index}" max="36"></progress><h2></h2>
      <div class="pq-choices"></div>
      ${q.allow_free_text ? '<input maxlength="100" aria-label="私人补充" autocomplete="off" placeholder="可选补充，仅本题可见，离开即清空">' : ''}
      <div class="pq-actions"><button>跳过</button><button disabled class="pq-primary">确认答案</button></div>
      <small>18+ · 尊重彼此边界，随时可喊停。</small>`);
    root.querySelector('h2').textContent = q.text;
    const [skip, confirm] = root.querySelectorAll('.pq-actions button');
    skip.onclick = () => submit(null);
    const choices = root.querySelector('.pq-choices');
    q.options.forEach((option, index) => {
      const button = document.createElement('button');
      button.textContent = option;
      button.onclick = () => {
        for (const other of choices.children) other.setAttribute('aria-pressed', String(button === other));
        confirm.disabled = false;
        confirm.onclick = () => submit(index);
      };
      choices.append(button);
    });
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
    if (!view.results?.length) return card('<h2>本局已结束</h2><p>参与人数不足三人，请返回房间重新开始。</p>');
    card(`<header>色心成双 · 三阶段完成</header><h2>我们的默契</h2>
      <table><thead><tr><th>配对</th><th>总分</th>${rules.dimensions.map(d => '<th>' + d + '</th>').join('')}</tr></thead>
      <tbody>${view.results.map(pair => `<tr><th>${letter(pair.a)} × ${letter(pair.b)}</th>
        <td>${percent(pair.percent)}</td>${pair.dimensions.map(n => '<td>' + percent(n) + '</td>').join('')}</tr>`).join('')}</tbody></table>
      <p>仅统计双方都作答的题目，— 表示暂无共同作答。</p>
      <small>证书仅含座位代号和分数。分享前请先征得所有人同意。</small>
      <button class="pq-primary">生成默契证书</button><div class="pq-image"></div>
      ${local ? '<a href="/pairquiz.html">再来一局</a>' : ''}`);
    root.querySelector('button').onclick = () => {
      if (locked || frozen) return;
      if (local) return certificate(view.results);
      // Request authorization through game_move so Freeze also gates generation on the server.
      pendingTicket = Date.now();
      window.makeGameMove({ action: 'certificate', ticket: pendingTicket });
    };
  }

  function show() {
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
    if (!samePage) show();
    if (pendingTicket != null && next.ticket === pendingTicket) {
      pendingTicket = null;
      certificate(next.results);
    }
  }

  async function setup() {
    root = local;
    root.textContent = '正在加载问卷…';
    const response = await fetch('/pairquiz.json');
    const deck = await response.json();
    card(`<header>同屏轮玩 · 18+</header><h2>色心成双</h2>
      <p>三阶段，每人每次接手答 12 题。全部完成后看两两默契。请先确认每个人同意参与，随时可跳过或暂停。</p>
      <label>座位预设<select>${Object.entries(ROLE_PRESETS).map(([id, preset]) =>
        `<option value="${id}">${Object.values(preset).join(' / ')}</option>`).join('')}</select></label>
      <label><input type="checkbox"> 第三阶段使用轻松备用题</label>
      <details data-rules><summary>如何计分</summary>相同选项 1 分，相邻 0.7 分，相隔两档 0.2 分。跳过的题不计分。</details>
      <button class="pq-primary">开始交接</button>`);
    const pause = document.getElementById('pqFreeze');
    root.querySelector('button').onclick = () => {
      roles = Object.values(ROLE_PRESETS[root.querySelector('select').value]);
      light = root.querySelector('input').checked;
      state = rules.createState();
      rules.initGame(state, roles.length, deck);
      pause.hidden = false;
      pause.onclick = () => {
        onSafety({ frozen: !frozen });
        pause.textContent = frozen ? '同意继续 · 解除暂停' : '暂停一下';
      };
      render(rules.playerView(state, 0), root, 0);
    };
  }

  reset();
  if (local) setup().catch(() => { local.textContent = '问卷加载失败，请刷新重试。'; PartyUI.notice(local.textContent); });
  else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('pairquiz', { render, reset, onSafety });
  }
})();
