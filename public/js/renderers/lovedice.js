(() => {
  const local = document.getElementById('ldLocal');
  const pause = document.getElementById('ldFreeze');
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const rulesHtml = () => currentMode() === 'couple'
    ? '<details data-rules><summary>玩法与边界</summary><p>每人五骰，猜全桌至少有多少颗指定点数。数量增加可任选点，同数量按 2 → 3 → 4 → 5 → 6 → 1 递增。1 万能，叫 1 只数 1，不改变后续规则。</p><p>开盅达到上一叫，质疑者输，否则叫数者输。输家抽任务，可换或跳过。每轮重摇，输家先叫。</p></details>'
    : '<details data-rules><summary>玩法与边界</summary><p>每人五骰，猜全桌至少有多少颗指定点数。数量增加可任选点，同数量按 2 → 3 → 4 → 5 → 6 → 1 递增。1 万能，叫 1 只数 1，不改变后续规则。</p><p>开盅达到上一叫，质疑者输，否则叫数者输。输家抽任务，可换或跳过。每轮重摇，输家先叫。三人起为绿帽剧场，旁白也参与叫数。只演虚构剧情，无需联系他人。</p></details>';
  const consent = '<small>18+ · 仅限成年人自愿参与。互动先征得同意，随时可停。</small>';
  let root = local;
  let state, me, names, cap, count;
  let frozen = false;
  let screen = 'handoff';
  const saveKey = currentMode() === 'couple' ? 'lovedice.local.couple.v1' : 'lovedice.local.v1';

  function escape(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  }

  function activeCount(game = state) {
    return game.roles.filter((_, i) => !game.left?.[i]).length;
  }

  function save() {
    try {
      const hands = state && !state.result ? LoveDice.exportHands(state) : null;
      localStorage.setItem(saveKey, JSON.stringify({
        count: count || names?.length || 2, cap: cap || 'light', names: names || null, state, hands,
        pause: frozen ? { frozen: true, condition: 'all_agree', screen } : null,
      }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validBid(bid, total, max) {
    return bid === null || (Number.isInteger(bid?.qty) && bid.qty >= LoveDice.minBid(total) &&
      bid.qty <= max && LoveDice.faces.includes(bid.face) &&
      Number.isInteger(bid.seat) && bid.seat >= 0 && bid.seat < total);
  }

  function validHand(hand) {
    return Array.isArray(hand) && hand.length === 5 &&
      hand.every(die => Number.isInteger(die) && die >= 1 && die <= 6);
  }

  function validGame(saved) {
    const n = saved?.count;
    const game = saved?.state;
    const seat = index => Number.isInteger(index) && index >= 0 && index < n;
    if (![2, 3, 4].includes(n) || !Object.hasOwn(LoveDice.levels, saved.cap) ||
        !Array.isArray(saved.names) || saved.names.length !== n ||
        !saved.names.every(label => typeof label === 'string' && label.length > 0 && label.length <= 12)) return false;
    const expected = LoveDice.roles(n, currentMode());
    if (!Array.isArray(game?.roles) || game.roles.length !== n ||
        game.roles.some((role, i) => role !== expected[i]) ||
        !Array.isArray(game.losses) || game.losses.length !== n ||
        !game.losses.every(loss => Number.isInteger(loss) && loss >= 0) ||
        !Array.isArray(game.left) || game.left.length !== n || !game.left.every(left => left === false) ||
        game.winner !== null || !seat(game.currentPlayer) ||
        !Number.isInteger(game.round) || game.round < 1 ||
        !Number.isSafeInteger(game.revision) || game.revision < 0 ||
        !validBid(game.bid, n, n * 5)) return false;
    if (!game.result) {
      return game.task === null && Array.isArray(saved.hands) && saved.hands.length === n &&
        saved.hands.every(validHand);
    }
    const res = game.result;
    return game.bid !== null && Array.isArray(res?.hands) && res.hands.length === n &&
      res.hands.every(validHand) && Array.isArray(res.counts) && res.counts.length === n &&
      res.counts.every(c => Number.isInteger(c) && c >= 0 && c <= 5) &&
      Number.isInteger(res.total) && res.total >= 0 && seat(res.challenger) && seat(res.loser) &&
      (game.task === null || (Object.hasOwn(LoveDice.levels, game.task?.level) && typeof game.task.text === 'string'));
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    if ((currentMode() === 'couple' ? [2] : [2, 3, 4]).includes(saved?.count)) count = saved.count;
    if (Object.hasOwn(LoveDice.levels, saved?.cap)) cap = saved.cap;
    if (Array.isArray(saved?.names) && saved.names.length === count &&
        saved.names.every(label => typeof label === 'string')) names = saved.names.slice();
    if (freshEntry || (currentMode() === 'couple' && saved?.count !== 2) || !validGame(saved)) {
      frozen = false;
      screen = 'handoff';
      if (freshEntry) {
        state = null;
        save();
      }
      return setup();
    }
    state = saved.state;
    if (!state.result) LoveDice.restoreHands(state, saved.hands);
    frozen = !!(saved.pause && saved.pause.frozen === true);
    screen = saved.pause?.screen === 'play' ? 'play' : (state.result ? 'play' : 'handoff');
    pause.hidden = false;
    pause.onclick = () => { conceal(); frozen = true; save(); handoff(); };
    me = state.currentPlayer;
    if (frozen) handoff();
    else if (state.result) draw();
    else handoff();
  }

  function name(i) {
    const value = local ? names[i] : window.getPlayerName(i);
    const tagged = (i + 1) + '号·' + value;
    return PartyUI.avatarLabel(i, value, escape(tagged));
  }

  function setup() {
    state = null;
    root.innerHTML = `<section class="ps-panel ld">
      <div class="ld-cup"></div><h1>吹牛骰</h1>
      <label>同屏人数 <select id="ldCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
      <label>任务上限 <select id="ldCap"><option value="light">轻松</option><option value="medium">进阶</option><option value="heavy">挑战</option></select></label>
      <div id="ldNames"></div>${consent}${rulesHtml()}
      <button class="ps-primary">${currentMode() === 'couple' ? '双方' : '全员'}同意，摇骰</button></section>`;
    const countSelect = root.querySelector('#ldCount');
    const capSelect = root.querySelector('#ldCap');
    if (currentMode() === 'couple') count = 2;
    if (count) countSelect.value = String(count);
    if (cap) capSelect.value = cap;
    function readNames() {
      const inputs = Array.from(root.querySelectorAll('input'));
      if (!inputs.length) return names;
      return inputs.map(input => input.value.trim() || input.placeholder);
    }
    countSelect.onchange = () => {
      const mode = currentMode();
      const nextCount = Number(countSelect.value);
      const roles = LoveDice.roles(nextCount, mode);
      const preserved = count === nextCount && Array.isArray(names) && names.length === nextCount ? names : null;
      count = nextCount;
      cap = capSelect.value;
      const heading = mode === 'couple'
        ? (roles.length === 2 ? '情侣对局' : '多人对局')
        : (roles.length === 2 ? '情侣对局' : '绿帽剧场');
      root.querySelector('#ldNames').innerHTML = `<h2>${heading}</h2>` +
        roles.map((role, i) => {
          const savedName = preserved && preserved[i] && preserved[i] !== role ? preserved[i] : '';
          return `<label>${i + 1}号 · ${role} <input maxlength="12" placeholder="${role}" value="${escape(savedName)}"></label>`;
        }).join('');
      for (const input of root.querySelectorAll('input')) {
        input.oninput = () => { names = readNames(); save(); };
      }
      names = preserved || roles.slice();
      save();
    };
    capSelect.onchange = () => {
      cap = capSelect.value;
      names = readNames();
      save();
    };
    countSelect.onchange();
    root.querySelector('button').onclick = () => {
      count = Number(countSelect.value);
      names = readNames();
      cap = capSelect.value;
      frozen = false;
      screen = 'handoff';
      state = { _mode: currentMode() };
      LoveDice.initGame(state, names.length, currentMode());
      save();
      pause.hidden = false;
      handoff();
    };
    pause.onclick = () => { conceal(); frozen = true; save(); handoff(); };
  }

  function handoff() {
    if (!frozen) screen = 'handoff';
    me = state.currentPlayer;
    root.innerHTML = `<section class="ld-mask"><div class="ps-panel ld">
      <div class="ld-cup"></div><h2>${frozen ? '全桌已暂停' : '请把设备交给 ' + name(me)}</h2>
      <p>${state.roles[me]} · 第 ${state.round} 轮</p>
      <button class="ps-primary">${frozen ? (currentMode() === 'couple' ? '双方' : '全员') + '同意解除暂停' : '已接手'}</button>
      ${frozen ? '' : '<button id="ldStop">暂停一下</button>'}
      <p><a href="/">离开房间</a></p></div></section>`;
    root.querySelector('button').onclick = () => {
      if (frozen) {
        frozen = false;
        save();
        if (screen === 'play' || state.result) draw();
        else handoff();
      } else draw();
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
    const { bid, currentPlayer } = state;
    const active = activeCount();
    const max = active * 5;
    const min = LoveDice.minBid(active);
    let html = '<div class="ld-secret"></div><button class="ld-hold">按住查看我的骰盅</button>';
    if (me !== currentPlayer) return html;
    const choices = [];
    for (let qty = bid?.qty || min; qty <= max; qty++) {
      if (LoveDice.legal(bid, qty, 1, max)) choices.push(`<option>${qty}</option>`);
    }
    if (choices.length) html += `<p><select aria-label="数量" id="ldQty">${choices.join('')}</select> 个
      <select aria-label="点数" id="ldFace"></select> 点 <button class="ps-primary" data-action="bid">叫数</button></p>`;
    if (bid) html += '<button data-action="open">开盅质疑</button>';
    return html;
  }

  function reveal() {
    const { result, task, bid } = state;
    const rows = result.hands.flatMap((hand, i) =>
      hand?.length ? [`<div>${name(i)} · ${dice(hand, bid.face)} = ${result.counts[i]}</div>`] : []
    );
    return `<p>${name(result.challenger)} 开盅 · ${result.total >= bid.qty ? '叫数成立' : '叫数不成立'}</p>
      ${rows.join('')}<p>合计 ${result.total} 个 ${bid.face} 点</p>
      <div class="ld-task">${task ? LoveDice.levels[task.level] + ' · ' + task.text : '上限已降低，原任务取消。'}</div>
      ${me === result.loser || local ? '<button data-action="skip">跳过并重摇</button><button data-action="redraw">换一张</button><button class="ps-primary" data-action="next">下一轮</button>' : '等待输家选择'}`;
  }

  function draw() {
    if (local) screen = 'play';
    const { bid, currentPlayer, roles, result, revision } = state;
    const active = activeCount();
    const max = active * 5;
    const ended = state.winner != null;
    const turn = ended ? '' : `<p>${bid ? '上一叫 · ' + name(bid.seat) + ' 叫 ' + bid.qty + ' 个 ' + bid.face + ' 点' : '首叫 · 全桌共 ' + max + ' 颗骰子，至少叫 ' + LoveDice.minBid(active) + ' 个'}</p>
      ${result ? reveal() : bidding()}`;
    const scores = roles.map((role, i) => `<div class="${currentPlayer === i ? 'active' : ''}">
      ${name(i)}${!local && i === me ? '（我）' : ''}<small>${role}${state.left?.[i] ? ' · 已离房' : ''} · 输 ${state.losses[i]} 局</small></div>`);
    root.innerHTML = `<section class="ps-panel ld">
      <small>吹牛骰 · 第 ${state.round} 轮 · ${active} 人 · ${ended ? '已结束' : frozen ? '已暂停' : '进行中'}</small>
      <details><summary>查看战绩</summary><div class="ld-scores">${scores.join('')}</div></details>
      <h2>${ended ? '玩家已离开，本局结束' : (result ? '输家 · ' : '轮到 ') + name(currentPlayer)}</h2>
      ${turn}
      ${rulesHtml()}${consent}${local ? '<button data-again>重新开局</button>' : '<button id="ldLeave">离开房间</button>'}</section>`;
    if (!local) root.querySelector('#ldLeave').onclick = window.doLeaveRoom;
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = () => {
      if (frozen) return;
      const reset = () => {
        state = null;
        frozen = false;
        screen = 'handoff';
        pause.hidden = true;
        save();
        setup();
      };
      if (typeof PartyUI !== 'undefined' && typeof PartyUI.dialog === 'function') {
        PartyUI.dialog('重新开局', '确定重新开局吗？当前累计战绩将会清零。', reset);
      } else {
        reset();
      }
    };
    const cup = root.querySelector('.ld-hold');
    if (cup) bindCup(cup);
    const qty = root.querySelector('#ldQty');
    const face = root.querySelector('#ldFace');
    if (qty) {
      qty.onchange = () => {
        face.innerHTML = LoveDice.faces.filter(n => LoveDice.legal(bid, +qty.value, n, max))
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
        save();
        me = state.currentPlayer;
        if (state.result) draw();
        else handoff();
      };
    }
  }

  window.addEventListener('blur', conceal);
  window.addEventListener('pagehide', conceal);
  document.addEventListener('visibilitychange', conceal);
  if (local) {
    if (typeof PartyUI !== 'undefined') PartyUI.guardLocalLobbyExit?.(() => state?.winner === null, save);
    restore();
  } else {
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
