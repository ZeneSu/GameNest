(() => {
  const local = document.getElementById('ldLocal');
  const pause = document.getElementById('ldFreeze');
  const rules = '<details data-rules><summary>玩法与边界</summary><p>每人五骰，猜全桌至少有多少颗指定点数。数量增加可任选点，同数量按 2 → 3 → 4 → 5 → 6 → 1 递增。1 万能，叫 1 只数 1，不改变后续规则。</p><p>开盅达到上一叫，质疑者输，否则叫数者输。输家抽任务，可换或跳过。每轮重摇，输家先叫。三人起为绿帽剧场，旁白也参与叫数。只演虚构剧情，无需联系他人。</p></details>';
  const consent = '<small>18+ · 全部角色均为虚构成年人。互动先征得同意，随时可停。</small>';
  let root = local;
  let state, me, names, cap;
  let frozen = false;

  function name(i) {
    const value = local ? names[i] : window.getPlayerName(i);
    const safe = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return PartyUI.avatarLabel(i, value, safe);
  }

  function setup() {
    root.innerHTML = `<section class="ps-panel ld">
      <div class="ld-cup"></div><h1>吹牛骰</h1>
      <label>同屏人数 <select id="ldCount"><option>2</option><option>3</option><option>4</option></select></label>
      <label>任务上限 <select id="ldCap"><option value="light">轻松</option><option value="medium">进阶</option><option value="heavy">挑战</option></select></label>
      <div id="ldNames"></div>${consent}${rules}
      <button class="ps-primary">全员同意，摇骰</button></section>`;
    const count = root.querySelector('#ldCount');
    count.onchange = () => {
      const roles = LoveDice.roles(+count.value);
      root.querySelector('#ldNames').innerHTML = `<h2>${roles.length === 2 ? '情侣对局' : '绿帽剧场'}</h2>` +
        roles.map(role => `<label>${role} <input maxlength="12" placeholder="${role}"></label>`).join('');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      names = Array.from(root.querySelectorAll('input'), input => input.value.trim() || input.placeholder);
      cap = root.querySelector('#ldCap').value;
      state = {};
      LoveDice.initGame(state, names.length);
      pause.hidden = false;
      handoff();
    };
    pause.onclick = () => { frozen = true; handoff(); };
  }

  function handoff() {
    me = state.currentPlayer;
    root.innerHTML = `<section class="ld-mask"><div class="ps-panel ld">
      <div class="ld-cup"></div><h2>${frozen ? '全桌已暂停' : '请把设备交给 ' + name(me)}</h2>
      <p>${state.roles[me]} · 第 ${state.round} 轮</p>
      <button class="ps-primary">${frozen ? '全员同意解除暂停' : '已接手'}</button>
      ${frozen ? '' : '<button id="ldStop">暂停一下</button>'}
      <p><a href="/">离开房间</a></p></div></section>`;
    root.querySelector('button').onclick = () => {
      if (frozen) { frozen = false; handoff(); }
      else draw();
    };
    if (!frozen) root.querySelector('#ldStop').onclick = pause.onclick;
  }

  function dice(hand, face) {
    const pips = ['', '5', '19', '159', '1379', '13579', '134679'];
    return hand.map(n => {
      const hit = n === face || (face && n === 1);
      const dots = Array.from(pips[n], cell =>
        `<i style="grid-area:${Math.ceil(cell / 3)} / ${(cell - 1) % 3 + 1}"></i>`).join('');
      return `<span role="img" aria-label="${n}点" class="ld-die ${hit ? 'hit' : ''} ${n === 1 ? 'one' : ''}">${dots}</span>`;
    }).join('');
  }

  function conceal() {
    const tray = root?.querySelector('.ld-secret');
    if (tray) tray.replaceChildren();
  }

  function bindCup(button) {
    const show = () => {
      if (frozen || !button.isConnected) return;
      const view = local ? LoveDice.playerView(state, me) : state;
      if (view.mine) root.querySelector('.ld-secret').innerHTML = dice(view.mine);
    };
    button.onpointerdown = event => {
      if (event.button === 0 && event.isPrimary) show();
    };
    button.onkeydown = event => {
      if (event.repeat) return;
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); show(); }
    };
    button.onkeyup = button.onblur = button.onpointerleave = button.onpointercancel = button.onpointerup = conceal;
    button.oncontextmenu = event => event.preventDefault();
    button.onpointermove = event => {
      if (document.elementFromPoint(event.clientX, event.clientY) !== button) conceal();
    };
  }

  function bidding() {
    const { bid, currentPlayer, roles } = state;
    const max = roles.length * 5;
    let html = '<div class="ld-secret"></div><button class="ld-hold">按住查看我的骰盅</button>';
    if (me !== currentPlayer) return html;
    const choices = [];
    for (let qty = bid?.qty || 1; qty <= max; qty++) {
      if (LoveDice.legal(bid, qty, 1, max)) choices.push(`<option>${qty}</option>`);
    }
    if (choices.length) html += `<p><select aria-label="数量" id="ldQty">${choices.join('')}</select> 个
      <select aria-label="点数" id="ldFace"></select> 点 <button class="ps-primary" data-action="bid">叫数</button></p>`;
    if (bid) html += '<button data-action="open">开盅质疑</button>';
    return html;
  }

  function reveal() {
    const { result, task, bid } = state;
    const rows = result.hands.map((hand, i) => `<div>${name(i)} · ${dice(hand, bid.face)} = ${result.counts[i]}</div>`);
    return `<p>${name(result.challenger)} 开盅 · ${result.total >= bid.qty ? '叫数成立' : '叫数不成立'}</p>
      ${rows.join('')}<p>合计 ${result.total} 个 ${bid.face} 点</p>
      <div class="ld-task">${task ? LoveDice.levels[task.level] + ' · ' + task.text : '上限已降低，原任务取消。'}</div>
      ${me === result.loser || local ? '<button data-action="skip">跳过并重摇</button><button data-action="redraw">换一张</button><button class="ps-primary" data-action="next">下一轮</button>' : '等待输家选择'}`;
  }

  function draw() {
    const { bid, currentPlayer, roles, result, revision } = state;
    const scores = roles.map((role, i) => `<div class="${currentPlayer === i ? 'active' : ''}">
      ${name(i)}${!local && i === me ? '（我）' : ''}<small>${role} · 输 ${state.losses[i]} 局</small></div>`);
    root.innerHTML = `<section class="ps-panel ld">
      <small>吹牛骰 · 第 ${state.round} 轮 · ${roles.length} 人 · ${frozen ? '已暂停' : '进行中'}</small>
      <details><summary>查看战绩</summary><div class="ld-scores">${scores.join('')}</div></details>
      <h2>${currentPlayer < 0 ? '玩家已离开，本局结束' : (result ? '输家 · ' : '轮到 ') + name(currentPlayer)}</h2>
      <p>${bid ? '上一叫 · ' + name(bid.seat) + ' 叫 ' + bid.qty + ' 个 ' + bid.face + ' 点' : '首叫 · 全桌共 ' + roles.length * 5 + ' 颗骰子'}</p>
      ${currentPlayer < 0 ? '' : result ? reveal() : bidding()}
      ${rules}${consent}${local ? '' : '<button id="ldLeave">离开房间</button>'}</section>`;
    if (!local) root.querySelector('#ldLeave').onclick = window.doLeaveRoom;
    const cup = root.querySelector('.ld-hold');
    if (cup) bindCup(cup);
    const qty = root.querySelector('#ldQty');
    const face = root.querySelector('#ldFace');
    if (qty) {
      qty.onchange = () => {
        face.innerHTML = LoveDice.faces.filter(n => LoveDice.legal(bid, +qty.value, n, roles.length * 5))
          .map(n => `<option>${n}</option>`).join('');
      };
      qty.onchange();
    }
    for (const button of root.querySelectorAll('[data-action]')) {
      button.onclick = () => {
        if (frozen || !button.isConnected) return;
        conceal();
        const move = { action: button.dataset.action, revision };
        if (move.action === 'bid') Object.assign(move, { qty: +qty.value, face: +face.value });
        if (!local) return window.makeGameMove(move);
        if (LoveDice.handleMove(move, state, me, cap)) return;
        me = state.currentPlayer;
        if (state.result) draw();
        else handoff();
      };
    }
  }

  window.addEventListener('blur', conceal);
  window.addEventListener('pagehide', conceal);
  document.addEventListener('visibilitychange', conceal);
  if (local) setup();
  else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('lovedice', {
      render(next, container, index) {
        root = container;
        state = next;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        draw();
      },
      onSafety(common) {
        if (frozen === common.frozen) return;
        frozen = common.frozen;
        if (root && state) draw();
      },
      onReturnToLobby() { root = state = null; }
    });
  }
})();
