'use strict';

const deck = [
  {
    id: 'lamp-01',
    title: '三词夜报',
    text: '{A} 用三个词形容今晚，{B} 把它们收成一句报纸标题。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '报幕',
        sex: 'any',
      },
      {
        label: '编辑',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-02',
    title: '静音导游',
    text: '{A} 只做手势，介绍桌上的一件东西，{B} 猜出它被当成了什么景点。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '导游',
        sex: 'any',
      },
      {
        label: '游客',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-03',
    title: '对席问答',
    text: '{A} 问一个只能回答“左边”或“右边”的问题，{B} 立刻作答，再解释一句。',
    tier: 1,
    mode: 'opposite',
    minPlayers: 2,
    roles: [
      {
        label: '提问',
        sex: 'any',
      },
      {
        label: '作答',
        sex: 'any',
        relation: 'opposite',
      },
    ],
  },
  {
    id: 'lamp-04',
    title: '一人乐队',
    text: '{A} 用敲桌子当鼓点，{其余} 跟着节奏拍手两轮。',
    tier: 1,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '鼓手',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-05',
    title: '圆桌定格',
    text: '{全员} 一起数到三，同时摆出一个乐队封面的姿势。',
    tier: 1,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'lamp-06',
    title: '错位介绍',
    text: '{A} 用一句完全不像自己的话介绍 {B}，{B} 只能点头承认。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '司仪',
        sex: 'any',
      },
      {
        label: '来宾',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-07',
    title: '七个字',
    text: '{全员} 从国王开始顺时针接一句故事，每人只说七个字。',
    tier: 1,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'lamp-08',
    title: '夸奖抽签',
    text: '{其余} 各用一个词夸 {A}，由 {A} 选出最意外的那个。',
    tier: 1,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '主角',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-09',
    title: '慢动作',
    text: '{A} 做一个三拍动作，{B} 用慢动作重做一遍，然后两人一起做原速。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '领做',
        sex: 'any',
      },
      {
        label: '重播',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-10',
    title: '天气播报',
    text: '{A} 播一句正经天气预报，{B} 接一句完全跑题的出行建议。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '主播',
        sex: 'any',
      },
      {
        label: '嘉宾',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-11',
    title: '传声筒',
    text: '{A} 做一串动作只给 {B} 看，{B} 再教给 {C}，三人对比差别。',
    tier: 1,
    mode: 'roles',
    minPlayers: 3,
    roles: [
      {
        label: '起点',
        sex: 'any',
      },
      {
        label: '接力',
        sex: 'any',
      },
      {
        label: '终点',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-12',
    title: '五秒采访',
    text: '{其余} 一起想一个怪问题，{A} 必须在五秒内回答。',
    tier: 1,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '嘉宾',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-13',
    title: '杯沿指挥',
    text: '{A} 指挥 {其余} 用掌声演出小雨变成雷阵雨。',
    tier: 1,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '指挥',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-14',
    title: '片名接龙',
    text: '{A} 说出三个不相干的东西，{B} 把它们编成一部电影的名字。',
    tier: 1,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '出题',
        sex: 'any',
      },
      {
        label: '编剧',
        sex: 'any',
      },
    ],
  },
  {
    id: 'lamp-15',
    title: '对席默契',
    text: '{A} 提出一个二选一，和 {B} 倒数后同时说出答案。',
    tier: 1,
    mode: 'opposite',
    minPlayers: 2,
    roles: [
      {
        label: '提问',
        sex: 'any',
      },
      {
        label: '搭档',
        sex: 'any',
        relation: 'opposite',
      },
    ],
  },
  {
    id: 'lamp-16',
    title: '灯下合唱',
    text: '{全员} 选一句大家都知道的歌词，只哼旋律，不许唱出字。',
    tier: 1,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'night-01',
    title: '借一个称呼',
    text: '{A} 给 {B} 起一个只限今晚的称呼，再用这个称呼说两句话。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '起名',
        sex: 'any',
      },
      {
        label: '听众',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-02',
    title: '十秒对视',
    text: '{A} 和 {B} 对视十秒，先笑的人认真夸对方一个细节。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '先看',
        sex: 'any',
      },
      {
        label: '对视',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-03',
    title: '隔席慢舞',
    text: '{A} 邀请 {B} 站起来，两人牵手转半圈，再停住对视三秒。',
    tier: 2,
    mode: 'opposite',
    minPlayers: 2,
    roles: [
      {
        label: '邀请',
        sex: 'any',
      },
      {
        label: '舞伴',
        sex: 'any',
        relation: 'opposite',
      },
    ],
  },
  {
    id: 'night-04',
    title: '耳边一句',
    text: '{A} 靠近 {B}，用只有对方听得见的声音说一句今晚的夸奖。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '耳语',
        sex: 'any',
      },
      {
        label: '听众',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-05',
    title: '邻座晚安',
    text: '{全员} 对右边的人说一句只限今晚的晚安，语气不能重复。',
    tier: 2,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'night-06',
    title: '手心写字',
    text: '{A} 在 {B} 手心写一个字，{B} 猜中后决定要不要告诉大家。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '写字',
        sex: 'any',
      },
      {
        label: '猜字',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-07',
    title: '背后一句',
    text: '{A} 站到 {B} 身后，隔着肩膀说一句今晚最想一起做的小事。',
    tier: 2,
    mode: 'opposite',
    minPlayers: 2,
    roles: [
      {
        label: '靠近',
        sex: 'any',
      },
      {
        label: '倾听',
        sex: 'any',
        relation: 'opposite',
      },
    ],
  },
  {
    id: 'night-08',
    title: '魅力投票',
    text: '{其余} 各用一个词形容 {A} 今晚的样子，{A} 选出最意外的一个并回一句。',
    tier: 2,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '主角',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-09',
    title: '三种语气',
    text: '{A} 用三种语气向 {B} 要一个拥抱，{B} 决定给不给。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '请求',
        sex: 'any',
      },
      {
        label: '决定',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-10',
    title: '秘密加工',
    text: '{A} 把一句悄悄话告诉 {B}，{B} 改一个词后告诉 {C}，由 {C} 决定是否公开。',
    tier: 2,
    mode: 'roles',
    minPlayers: 3,
    roles: [
      {
        label: '起点',
        sex: 'any',
      },
      {
        label: '加工',
        sex: 'any',
      },
      {
        label: '公开',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-11',
    title: '额头三秒',
    text: '{A} 和 {B} 额头相抵三秒。任何一方都可以改成击掌。',
    tier: 2,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '靠近',
        sex: 'any',
      },
      {
        label: '搭档',
        sex: 'any',
      },
    ],
  },
  {
    id: 'night-12',
    title: '今晚想听',
    text: '{全员} 轮流说一句“我想听你……”，后面的话不能重复。',
    tier: 2,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'late-01',
    title: '自愿靠近',
    text: '{A} 问 {B} 愿不愿意靠近一步。{B} 可以答应、改成握手，或直接跳过。',
    tier: 3,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '询问',
        sex: 'any',
      },
      {
        label: '决定',
        sex: 'any',
      },
    ],
  },
  {
    id: 'late-02',
    title: '只描述',
    text: '{A} 向 {B} 描述一个双方都同意才做的亲近动作，只描述，不执行。',
    tier: 3,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '描述',
        sex: 'any',
      },
      {
        label: '听众',
        sex: 'any',
      },
    ],
  },
  {
    id: 'late-03',
    title: '对席约定',
    text: '{A} 和 {B} 各自说一个今晚的边界，再一起选一件双方都愿意的小事。',
    tier: 3,
    mode: 'opposite',
    minPlayers: 2,
    roles: [
      {
        label: '一方',
        sex: 'any',
      },
      {
        label: '另一方',
        sex: 'any',
        relation: 'opposite',
      },
    ],
  },
  {
    id: 'late-04',
    title: '真心一问',
    text: '{其余} 每人问 {A} 一个问题，{A} 只回答自己愿意回答的那一题。',
    tier: 3,
    mode: 'rest',
    minPlayers: 2,
    roles: [
      {
        label: '嘉宾',
        sex: 'any',
      },
    ],
  },
  {
    id: 'late-05',
    title: '并肩十秒',
    text: '{A} 邀请 {B} 并肩坐十秒。{B} 可以答应，也可以改成隔一个座位说话。',
    tier: 3,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '邀请',
        sex: 'any',
      },
      {
        label: '决定',
        sex: 'any',
      },
    ],
  },
  {
    id: 'late-06',
    title: '末席一句',
    text: '{全员} 对右边的人说一句感谢。不想说的人可以直接跳过自己的那一句。',
    tier: 3,
    mode: 'all',
    minPlayers: 2,
    roles: [],
  },
  {
    id: 'late-07',
    title: '低声约定',
    text: '{A} 问 {B} 一个关于靠近的问题。{B} 可以回答、反问，或跳过。',
    tier: 3,
    mode: 'roles',
    minPlayers: 2,
    roles: [
      {
        label: '提问',
        sex: 'any',
      },
      {
        label: '回答',
        sex: 'any',
      },
    ],
  },
  {
    id: 'late-08',
    title: '三人边界',
    text: '{A} 提出一个场景，{B} 和 {C} 各自说出自己愿意做到哪一步。',
    tier: 3,
    mode: 'roles',
    minPlayers: 3,
    roles: [
      {
        label: '提议',
        sex: 'any',
      },
      {
        label: '回应',
        sex: 'any',
      },
      {
        label: '回应',
        sex: 'any',
      },
    ],
  },
];

module.exports = { deck };
