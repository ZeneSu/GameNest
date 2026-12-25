(() => {
  const rules = window.Snakes;
  const local = document.getElementById('localSnakes');
  const labels = rules.labels;
  const types = {
    normal_task: '任务', move_back: '退三', rest: '休息', roll_again: '再掷',
    designated_player: '指定', all_players: '全员', diy_card: 'DIY', finish: '终点',
  };
  let deck, state, paused = false, cap = 'medium';

  // Walk the perimeter of each ring clockwise, starting in the upper left.
  function board(view) {
    const grid = document.createElement('div');
    grid.className = 'sn-grid';
    function square(x, y) {
      const pos = grid.children.length + 1;
      if (pos > 55) return;
      const cell = document.createElement('div');
      cell.style.gridArea = y + ' / ' + x;
      cell.className = 'sn-t' + rules.tier(pos);
      if (pos === view.landing) cell.classList.add('sn-land');
      const type = rules.cells[pos];
      cell.textContent = pos;
      const hint = document.createElement('small');
      hint.textContent = type === 'normal_task' ? '' : types[type];
      cell.append(hint);
      const tokens = document.createElement('span');
      view.positions.forEach((position, seat) => {
        if (position !== pos) return;
        const token = document.createElement('b');
        token.className = 'sn-p' + seat;
        token.textContent = ['夫', '妻', '单'][seat];
        tokens.append(token);
      });
      cell.append(tokens);
      grid.append(cell);
    }
    for (let ring = 0; ring < 4; ring++) {
      const start = 1 + ring, right = 7 - ring, bottom = 8 - ring;
      for (let x = start; x <= right; x++) square(x, start);
      for (let y = start + 1; y <= bottom; y++) square(right, y);
      for (let x = right - 1; x >= start; x--) square(x, bottom);
      for (let y = bottom - 1; y > start && right > start; y--) square(start, y);
    }
    return grid;
  }

  function send(move, seat) {
    if (!local) return window.makeGameMove(move);
    if (paused) return;
    if (!rules.handleMove(move, state, seat, deck, cap)) render(state, local);
  }

  function setup(panel) {
    panel.innerHTML = `<header>18+ · 丈夫 / 妻子 / 单男</header><h2>成人蛇梯棋</h2>
      <p>妻子先走，顺时针轮到单男、丈夫。请三人先商定边界，任何人都能跳过或暂停。</p>
      <form>
        <label>DIY 任务池<textarea name="diy" required placeholder="例如：替下一位想一个舞会代号"></textarea></label>
        <label>终点奖惩池<textarea name="finish" required>冠军选择下一局的游戏
冠军用一句绕口令致谢</textarea></label>
        <small>每行一张，每池 1–12 张，每张最多 80 字。请按两池最高强度定级，超出当前档时改用备用卡。</small>
        <label>自填卡强度<select name="level"><option value="light">轻松</option><option value="medium">进阶</option><option value="heavy">挑战</option></select></label>
        <p role="alert"></p><button class="pq-primary">全员同意，开始掷骰</button>
      </form>`;
    const form = panel.querySelector('form');
    form.onsubmit = event => {
      event.preventDefault();
      const lines = name => form.elements[name].value.split('\n').map(s => s.trim()).filter(Boolean);
      const diy = lines('diy'), finish = lines('finish');
      if ([diy, finish].some(pool => !pool.length || pool.length > 12 || pool.some(s => s.length > 80))) {
        panel.querySelector('[role=alert]').textContent = '请检查两池卡片数量及字数。';
        return;
      }
      send({ action: 'setup', diy, finish, level: form.elements.level.value }, 0);
    };
  }

  function render(view, root, seat) {
    if (view.phase === 'setup' && root.querySelector('.sn-game form') && (local || seat === 0)) return;
    const panel = document.createElement('section');
    panel.className = 'pq-card sn-game';
    root.replaceChildren(panel);
    function line(tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      panel.append(el);
      return el;
    }
    if (view.phase === 'setup') {
      if (local || seat === 0) setup(panel);
      else line('h2', '请与丈夫席商定 DIY 和终点奖惩池，等待开局。');
    } else if (view.phase === 'over') {
      line('h2', view.winner == null ? '座位已离开，本局结束' : labels[view.winner] + ' 率先抵达终点');
      panel.append(board(view));
      if (local) line('a', '再来一局').href = '/snakes.html';
      return;
    } else {
      line('header', labels.map((label, i) => label + ' ' + view.positions[i]).join('　'));
      panel.append(board(view));
      line('small', '顺时针向内 · 1–18 轻松 / 19–37 进阶 / 38–55 挑战');
      if (view.die) line('div', '掷出 ' + view.die + ' 点 · 第 ' + view.landing + ' 格 · ' + types[view.kind]);
      const names = labels.map((label, i) => window.roomCommon?.seats.find(p => p.index === i)?.nickname || label);
      const actions = { roll: '掷骰', choose: '指定另一人', task: '确认任务' };
      line('h2', view.pending.map(i => labels[i]).join('、') + ' · ' + actions[view.phase]);
      if (view.card) line('p', rules.format(view, names));
      const controls = line('div', '');
      controls.className = 'sn-controls';
      function button(title, move, actor) {
        const btn = document.createElement('button');
        btn.textContent = title;
        btn.onclick = () => send(move, actor);
        controls.append(btn);
      }
      for (const actor of view.pending) {
        if (!local && actor !== seat) continue;
        if (view.phase === 'roll') button('掷骰', { action: 'roll' }, actor);
        if (view.phase === 'choose') labels.forEach((label, target) => {
          if (actor !== target) button(label, { action: 'choose', target }, actor);
        });
        if (view.phase === 'task') {
          const prefix = local ? labels[actor] + ' · ' : '';
          button(prefix + '完成', { action: 'done' }, actor);
          button(prefix + '跳过', { action: 'skip' }, actor);
        }
      }
      line('small', '18+ · 先征得同意，随时可暂停或跳过');
    }
    if (local) {
      const label = line('label', '强度上限');
      const select = document.createElement('select');
      rules.levels.forEach((level, i) => {
        const option = new Option(['轻松', '进阶', '挑战'][i], level);
        option.disabled = view.phase !== 'setup' && i > rules.levels.indexOf(cap);
        select.add(option);
      });
      select.value = cap;
      select.onchange = () => {
        cap = select.value;
        if (view.phase !== 'setup') render(view, root);
      };
      label.append(select);
    }
    line('a', '规则参考与 MIT 署名').href = '/snakes-LICENSE.txt';
  }

  if (local) {
    const pause = document.getElementById('snakePause');
    pause.onclick = () => {
      paused = !paused;
      local.hidden = paused;
      pause.textContent = paused ? '全员同意后继续' : 'Freeze 暂停';
    };
    fetch('/snakes.json').then(response => response.json()).then(cards => {
      deck = cards;
      state = rules.createState();
      render(state, local);
    }).catch(() => { local.textContent = '加载失败，请刷新重试。'; });
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('snakes', { render });
  }
})();
