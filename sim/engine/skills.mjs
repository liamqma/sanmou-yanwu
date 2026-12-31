import { PROP as P, C, healMode, redScale } from './formulas.mjs';
import { FORMATIONS, FRONT_POS as FRONT } from './formations.mjs';

const FEMALE = new Set(['甘夫人', '小乔', '大乔', '张春华', '步练师', '祝融夫人', '祝融', '貂蝉', '甄洛', '张宁', '黄月英', '王异', '马云禄', '糜夫人', '关银屏', '吴国太', '蔡文姬', '卞夫人', '孙尚香', '邹氏', '吕玲绮']);
export const isFemale = (name) => FEMALE.has(name);
export const yinyangRate = (names) => 0.25 + 0.1 * names.filter(isFemale).length;
const ambushHolder = (x) => { const p = x.t.parent(); return p ? x.t.hero(p.f.teamId, p.f.heroId) : x.credited; };
export const NEGATIVE_BUFFS = new Set([1000, 1002, 1003, 1004, 1005, 1006, 1022, 1026, 90000, 90001, 90002, 90003, 90004, 90008]);
const STATE_KIND = { 1000: 1, 1012: 1, 1002: 2, 1013: 2, 1003: 3, 1014: 3, 1004: 4, 1015: 4, 1005: 5, 1016: 5, 1006: 6, 1017: 6, 1029: 6, 1022: 7, 1026: 7, 90000: 8, 90001: 9, 90008: 9, 90002: 10, 90003: 11, 90010: 11, 90004: 12, 90011: 12 };
const stateKinds = (h) => new Set([...h.buffs.keys()].map((b) => STATE_KIND[b]).filter(Boolean)).size;
const negativeCount = (x) => {
  const h = x.defender;
  const skills = new Set();
  for (const [id, buff] of h.buffs) {
    if (STATE_KIND[id]) continue;
    const source = x.t.heroes.get(buff.src);
    if (source && source.side !== h.side) skills.add(buff.skillId || id);
  }
  return stateKinds(h) + skills.size;
};
export const statusBondRate = (content) => Number(String(content).replace(/\s/g, '').match(/^部队中缘分武将对持有异常状态的目标造成的伤害提升(\d+)%$/)?.[1] ?? 0) / 100;
export function hasStatusBuff(h) {
  const clear = h.buffs.has(1007) || h.buffs.has(1018) || h.buffs.has(1050);
  for (const id of h.buffs.keys()) if (STATE_KIND[id] > (clear ? 7 : 0)) return true;
  return false;
}
const layoutCount = (h) => { let n = 0; for (const b of h.buffs.keys()) if (b >= 1050 && b <= 1057) n++; if (h.buffs.has(1021)) n++; return n; };
const lin = (text, k, X) => (x) => { const v = X(x); return v == null ? null : text * Math.max(0.1, 1 + k * v); };
const diff = (a, b) => (a == null || b == null ? null : a - b);
const siegeRate = lin(1.8, 0.0029, (delta) => delta);
const bingdongRate = lin(2.6, 0.0020, (delta) => delta);
const isYi = (bonds, name) => bonds?.南疆烽沏?.members.includes(name) ?? false;
export const xionghuScale = (bonds, name) => isYi(bonds, name) ? 1.5 : 1;
const southRate = (gap, red) => {
  const bonus = (gap + Math.max(0, gap - 4000)) / 20000;
  return 0.9 * redScale(red) + Math.max(-0.4, Math.min(0.6, bonus));
};
const K_XG = 0.0017;
const GANGLIE_TS = { stat: P.TS, attack: (x) => x.a.ts, share: 0.655 / 0.8 };
const BINGGUI_XG = { stat: P.XG, attack: (x) => x.a.xg, share: 0.8 / 1.8 };
const QUANQING_TS = { stat: P.TS, attack: (x) => x.a.ts, share: 0.2465 / 0.6 };
const isLowestTroops = (x) => { for (const h of x.t.heroes.values()) if (h.side === x.victim.side && h.troops > 0 && h.troops < x.victim.troops) return false; return true; };
const stacksOn = (x, buffId) => x.victim.buffs.get(buffId)?.stacks ?? 0;
const huaifengRate = (attack, defence) => 0.45 + 0.001 * Math.max(0, attack - defence);
const higher = (x) => ((x.a.wl ?? 0) >= (x.a.zl ?? 0) ? 'phys' : 'mag');
const mixed = (first, second) => (x) => (x.targetHit % 2 === 0 ? first : second);
export const mouStep = (red, round) => (0.4 + 0.12 * (round - 1)) * redScale(red);
const chargeRate = (round) => Math.max(0, 4 - 0.25 * (round - 1));
const yongguanDeserters = (zl) => Math.ceil(193.5 + 0.331 * zl + 0.002917 * zl * zl);
export const xiongniDeserters = (wl, lost) => Math.min(1000, Math.ceil(125.2 + 0.405 * wl + 0.001193 * wl * wl + 0.11 * Math.max(0, lost)));
const taipingHealShare = (zl) => Math.max(0.4, 0.04760498 * Math.sqrt(Math.max(0, zl) + 569.837) - 0.865198);
export const yunshenFactor = (zl, layers, red, c = C) => {
  const base = Math.max(0.2, 0.038958 + 0.01247026 * Math.sqrt(Math.max(0, zl) + 141.178));
  return 1 - base * redScale(red, c) - 0.01 * layers;
};
export const baojingFactor = (zl, red) => 1 - (0.0254 + 0.013655 * Math.sqrt(137.4 + Math.max(0, zl))) * redScale(red);
export const wentaoBonus = (ts, layers, red) => (0.0638 + 0.000071 * ts) * layers * redScale(red);
export const nanjiangHealShare = (wl) => 0.201 + 0.0046006 * Math.pow(Math.max(0, wl), 0.638);
const healingBonus = (healing) => healing / (9000 + healing);
const teamHealing = (bt, h) => bt.sides[h.side].heroes.reduce((sum, x) => sum + x.totals.healing, 0);
const chainDamage = (loss, zl) => Math.ceil(0.25 * (1 + C.STAT_K * zl) * loss);
const dragonRate = (round) => ({ 4: 3.4, 6: 3.8, 8: 4.2 })[round];
const jiufaDeserters = (sum) => Math.round(201.9 + 0.2872 * sum + 0.001502 * sum * sum);
const weizhenDeserters = (wl) => Math.ceil(203 + 0.3204 * wl + 0.001625 * wl * wl);
const xinjiRate = (layers) => 0.7 + 0.03 * layers;
const fushiRate = (layers) => 1.1 + 0.25 * layers;
export const DAMAGE_RULES = {
  '401101|4011011': { type: () => 'mag', coef: (x) => 3 + 0.3 * Math.min(3, negativeCount(x)) },
  '201401|2014012': { type: () => 'phys', attack: (x) => x.a.ts, coef: (x) => fushiRate(stacksOn(x, 2014011)) },
  '101701|1017010': { type: () => 'mag', coef: (x) => xinjiRate(x.attacker.buffs.get(1017012)?.stacks ?? 0) },
  '301201|3012011': { type: (x) => x.defender === x.credited ? 'phys' : 'mag', coef: (x) => x.defender === x.credited ? 0.6 : 2.2 },
  '101901|1019010': { direct: (x) => x.a.zl == null ? null : yongguanDeserters(x.a.zl) },
  '101901|1019012': { type: () => 'mag', coef: () => 3.6 },
  '101901|1019013': { type: () => 'mag', coef: () => 4.4 },
  '301901|3019015': { type: higher, coef: () => 1.2 },
  '202201|2022032': { type: higher, coef: () => 1.6 },
  '20260|202601': { type: () => 'mag', coef: (x) => 0.8 * (x.defender.buffs.has(90003) || x.defender.buffs.has(90010) ? 1.3 : 1) },
  '20980|209801': { coef: (x) => 0.5 + healingBonus(x.t.teamHealingDone[x.attacker.side]) },
  '20850|208501': { type: higher, coef: (x) => dragonRate(x.round) },
  '200101|2001015|逃兵': { direct: (x) => (x.a.wl == null ? null : weizhenDeserters(x.a.wl)) },
  谋而后动: { ownRed: true, coef: (x) => mouStep(x.red, x.round) },
  文武双全: { type: (x) => (x.attemptIndex === 0 ? 'mag' : 'phys'), coef: () => 2.2 },
  '800118|2012011': { coef: (x) => Math.max(0.1, 0.9 - 0.1 * x.trigIndex) },
  '201201|2012011': { coef: (x) => Math.max(0.1, 0.9 - 0.1 * x.trigIndex) },
  '20910|209102': { type: higher, coef: (x) => 0.5 + 0.1 * Math.min(5, x.t.prop(x.attacker, 506) / 10000) },
  '301801|3018014': { takenScale: 0.6, coef: (x) => 0.52 + 0.07 * stacksOn(x, 3018013) },
  '202101|2021012': { type: mixed('phys', 'mag'), coef: (x) => 0.4 + 0.05 * Math.min(9, x.t.prop(x.credited, 174) / 10000) },
  '202101|2021013': { type: mixed('phys', 'mag'), coef: (x) => 0.4 + 0.05 * Math.min(9, x.t.prop(x.credited, 174) / 10000) },
  '202101|2021014': { type: mixed('phys', 'mag'), coef: (x) => 0.4 + 0.05 * Math.min(9, x.t.prop(x.credited, 174) / 10000) },
  '400601|4006010': { ownRed: true, coef: (x) => southRate(x.defenderTroops - x.troops, x.red) },
  '400501|4005012': { ownRed: true, coef: (x) => southRate(isYi(x.t.st.db.bonds, x.attacker.meta.dbName) ? x.defenderTroops - x.troops : 0, x.red) },
  '20440|204401': { coef: () => 1.8, also: BINGGUI_XG },
  '402101|4021011': { type: mixed('phys', 'mag'), coef: lin(1.4, K_XG, (x) => diff(x.a.xg, x.v.xg)) },
  '400701|4007011': { coef: (x) => siegeRate(diff(x.a.ts, x.v.ts)) },
  '403001|4030014': { coef: (x) => bingdongRate(diff(x.a.ts, x.v.ts)) },
  '102501|1025014': { type: mixed('phys', 'mag'), coef: (x) => x.targetHit % 2 === 0 ? huaifengRate(x.a.wl, x.v.wl) : huaifengRate(x.a.zl, x.v.zl) },
  '402801|4028010': { type: mixed('phys', 'mag'), coef: () => 0.6, also: QUANQING_TS },
  '201501|2015011': { defence: () => 0, coef: (x) => 0.6 * (negativeCount(x) ? 1.2 : 1) },
  '402301|4023014': { defence: () => 0, coef: () => 0.45 },
  '101301|1013010': { coef: (x) => 3.5 * (x.victim.buffs.has(1003) || isLowestTroops(x) ? 1.3 : 1) },
  '20810|208100': { coef: (x) => 0.9 + healingBonus(x.t.teamHealingDone[x.attacker.side]) },
  '401001|4010010': { coef: (x) => 0.8 * Math.max(1, x.t.prop(x.victim, 128) / 10000) },
  '300801|3008011': { coef: (x) => 0.6 * Math.max(1, x.t.prop(x.defender, 129) / 10000) },
  '505501|5055010': { coef: (x) => 2.8 * (x.victim.buffs.has(90000) ? 1.35 : 1) },
  '20150|201500': { coef: (x) => 3.5 * (negativeCount(x) ? 1.25 : 1) },
  '20170|201700': { coef: (x) => 2.5 + 0.25 * Math.min(5, stateKinds(x.victim)) },
  '70160|701600': { coef: (x) => 1.296 + 0.105 * (x.round - 1) },
  '100901|1009012': { coef: (x) => 0.5 + 0.2 * layoutCount(x.attacker) },
  '402701|4027015': { attack: (x) => x.a.ts },
  '202101|2021016': { direct: (x) => { const c = x.credited; const wl = x.t.stat(c, 1), zl = x.t.stat(c, 2); return wl == null || zl == null ? null : jiufaDeserters(wl + zl); } },
  '21040|209601': { direct: (x) => ambushHolder(x)?.lastAbsorb ?? null },
  '20960|209601': { direct: (x) => ambushHolder(x)?.lastAbsorb ?? null },
  '21040|210400': { direct: (x) => Math.ceil(0.1 * x.victimTroops) },
  '200401|2004012': { direct: (x) => { const hit = x.t.chainTransfers.get(x.t.parent()?.i); return hit?.zl == null ? null : chainDamage(hit.loss, hit.zl); } },
  '403401|4034013': { type: () => 'mag', attack: (x) => x.t.stat(x.attacker, x.attacker.firstStatUp ?? 2) },
  伏兵四起: { coef: () => 1.2 },
  铁骑横冲: { type: () => 'phys', coef: (x) => chargeRate(x.round) },
  千里突袭: { coef: (x) => (x.seq === 0 ? lin(2.8, K_XG, (y) => diff(y.a.xg, y.v.xg))(x) : 1.0) },
  及锋而试: { coef: (x) => 1.6 * (x.victim.statDownRound === x.round ? 1.3 : 1) },
  弓腰姬: { coef: (x) => { let n = 0; for (const h of x.t.heroes.values()) if (h.side !== x.attacker.side && h.troops > 0 && isFemale(h.name) !== isFemale(x.attacker.name)) n++; return 3.2 * (1 + 0.3 * n); } },
  刚烈: { also: GANGLIE_TS },
  合聚群雄: { type: (x) => (x.attemptIndex % 2 === 0 ? 'phys' : 'mag'), coef: () => 0.75 },
  文治武功: { type: mixed('phys', 'mag'), coef: () => 1.0 },
  烈火张天: { type: mixed('mag', 'phys'), coef: () => 0.9 },
  '400101|4001011': { direct: (x) => { const v = x.t.lastLossBy.get(x.attacker.key); return v == null ? null : Math.ceil(0.5 * v); } },
  '201701|2023013': { coef: (x) => 0.6 * Math.max(1, x.t.prop(x.defender, 154) / 10000) },
  '201701|2023016': { coef: (x) => 0.6 * Math.max(1, x.t.prop(x.defender, 154) / 10000) },
  '403201|4032013|逃兵': { direct: (x) => (x.a.wl == null ? null : xiongniDeserters(x.a.wl, x.victim.startTroops - x.victimTroops)) },
  '503301|5033015': { type: higher, coef: (x) => 0.2 + 0.2 * (x.attacker.buffs.get(5033012)?.stacks ?? 0) },
};

export const TAKEN_RULES = {
  固镇襄樊: (x) => (x.round % 2 === 1 ? (FRONT.has(x.attacker.position) ? 0.825 : 0.655) : 1),
};

const CHESS_FRONT_FACTOR = 1.16;
export const DEALT_BUFF_RULES = [
  { buff: 2022031, when: (x) => FRONT.has(x.defender.position), factor: CHESS_FRONT_FACTOR },
];

export const TAKEN_BUFF_RULES = [
  { buff: 1025010, when: (x) => x.kind !== 'normal' && x.credited?.skills[0]?.id === x.skillId, factor: (x) => 1 - (x.defender.shiceReduction ?? 0) },
];

const buquFactor = (ts) => ts == null ? 0.405 : Math.max(0, 0.5 - 0.00041 * Math.max(0, ts));
export const UNDER_RULES = {
  不屈意志: (x) => buquFactor(x.t.stat(x.victim, P.TS)),
};

export const SHARE_BUFF_RULES = [
  { buff: 3019011, rate: 0.33 },
];

const kuiranMode = { zl: 0.6, ts: 0.8 };
const kuiranRate = (layers) => (3 + Math.min(3, layers)) / 5;
export const HEAL_RULES = {
  '20990|209902': { mode: kuiranMode, rateOf: (x) => kuiranRate(x.t.prop(x.src, 298) / 10000) },
  '402401|4024012': { ownRed: true, share: (x) => (x.stats.zl == null ? null : taipingHealShare(x.stats.zl)) },
  '400601|4006013': { beforeCap: true, share: (x) => (x.stats.wl == null ? null : nanjiangHealShare(x.stats.wl)) },
  '20930|209301': { mode: 'zl', rateOf: (x) => yinyangRate([...x.t.heroes.values()].filter((h) => h.side === x.src.side).map((h) => h.name)) },
  '20930|209302': { mode: 'zl', rateOf: (x) => yinyangRate([...x.t.heroes.values()].filter((h) => h.side === x.src.side).map((h) => h.name)) },
  '200001|2000011': { mode: 'zl', rateOf: (x) => (x.trigIndex ? 0.9 : 1) },
};

const CN = { 一: 1, 两: 2, 二: 2, 三: 3 };
const CONTROL_STATES = ['震慑', '缴械', '技穷', '混乱', '虚弱', '断粮', '嘲讽'];
const CONTROL = [...CONTROL_STATES, '畏惧', '妖术', '洪水', '风暴', '火攻'];

function targetSpec(s) {
  if (/全体/.test(s)) return 'enemy_all';
  const st = s.match(/(武力|智力|统率|先攻)最([低高])/);
  if (st) return `enemy_stat_${{ 武力: 1, 智力: 2, 统率: 3, 先攻: 4 }[st[1]]}_${st[2] === '低' ? 'min' : 'max'}`;
  const m = s.match(/随机([一两二三\d])人/);
  if (m) return `enemy_${CN[m[1]] ?? Number(m[1])}`;
  if (/两人/.test(s)) return 'enemy_2';
  if (/兵力最低/.test(s)) return 'enemy_lowest';
  return 'enemy_1';
}

export function generic(skill) {
  const d = (skill.desc ?? '').replace(/％/g, '%');
  const effects = [];
  const push = (idx, ef) => effects.push({ idx, ...ef });
  const reD = /(?:有(\d+)%概率额外)?对((?:(?:武力|智力|统率|先攻|兵力)最[低高]的)?(?:敌军|敌方|敌人)[^，。；造]{0,14}?)造成(\d+(?:\.\d+)?)%的?(兵刃和谋[略酪]|谋[略酪]和兵刃|兵刃|谋[略酪])伤害/g;
  let m;
  const dmg = (idx, target, coef, t) => { if (t.includes('和')) { push(idx, { kind: 'damage', target, coef, type: 'phys' }); push(idx + 0.1, { kind: 'damage', target, coef, type: 'mag', sameTargets: true }); } else push(idx, { kind: 'damage', target, coef, type: t === '兵刃' ? 'phys' : 'mag' }); };
  while ((m = reD.exec(d))) { dmg(m.index, targetSpec(m[2]), Number(m[3]) / 100, m[4]); if (m[1]) for (const e of effects.filter((x) => Math.floor(x.idx) === m.index)) e.chance = Number(m[1]) / 100; }
  const reD3 = /对(?:敌军|敌方|敌人)([^，。；造]{0,14}?)造成(兵刃|谋[略酪])伤害[（(]伤害率(\d+(?:\.\d+)?)%/g;
  while ((m = reD3.exec(d))) dmg(m.index, targetSpec(m[1]), Number(m[3]) / 100, m[2]);
  const reD4 = /对(?:攻击目标|当前目标)造成(\d+(?:\.\d+)?)%的?(兵刃和谋[略酪]|谋[略酪]和兵刃|兵刃|谋[略酪])伤害/g;
  while ((m = reD4.exec(d))) dmg(m.index, 'attack_target', Number(m[1]) / 100, m[2]);
  const reD2 = /(?:然后|随后|并|同时)(?:对其)?造成(\d+(?:\.\d+)?)%的?(兵刃和谋[略酪]|谋[略酪]和兵刃|兵刃|谋[略酪])伤害/g;
  while ((m = reD2.exec(d))) if (!effects.some((e) => Math.abs(e.idx - m.index) < 12)) dmg(m.index, /两人/.test(d.slice(0, m.index)) ? 'enemy_2' : /对敌军全体|敌方全体/.test(d.slice(0, m.index)) ? 'enemy_all' : /普通攻击后/.test(d) ? 'attack_target' : 'enemy_1', Number(m[1]) / 100, m[2]);
  const reD5 = /有(\d+)%概率额外(?:再)?造成(\d+(?:\.\d+)?)%的?(兵刃和谋[略酪]|谋[略酪]和兵刃|兵刃|谋[略酪])伤害/g;
  while ((m = reD5.exec(d))) { const n0 = effects.length; dmg(m.index, 'attack_target', Number(m[2]) / 100, m[3]); for (const e of effects.slice(n0)) { e.chance = Number(m[1]) / 100; e.sameTargets = true; } }
  const reH = /恢复([^，。；（(]{0,12}?)兵力[（(]治疗率(?:为)?[:：]?(\d+(?:\.\d+)?)%[，,]?受?([^）)]*)/g;
  while ((m = reH.exec(d))) {
    const t = m[1];
    const target = /全体/.test(t) ? 'ally_all' : /随机两人|两名/.test(t) ? 'ally_2' : /自身和/.test(t) ? 'self_and_ally' : /自身/.test(t) ? 'self' : /最低|其/.test(t) ? 'ally_lowest' : 'ally_1';
    const heal = { kind: 'heal', rate: Number(m[2]) / 100, mode: healMode(m[3]) };
    if (t === '自身和己方随机单体') {
      push(m.index, { ...heal, target: 'self' });
      push(m.index + 0.1, { ...heal, target: 'ally_1' });
    } else push(m.index, { ...heal, target });
  }
  const reC = new RegExp(`(?:有?(\\d+)%概率)?[^，。；]{0,10}?(?:施加|使[^，。；]{0,10}?)(${CONTROL.join('|')})[^。；]{0,14}?持续(\\d)回合`, 'g');
  while ((m = reC.exec(d))) {
    const before = d.slice(0, m.index + m[0].length);
    const target = /对敌军全体|敌方全体|嘲讽全体/.test(before) ? 'enemy_all' : /随机两人|两人/.test(before) ? 'enemy_2' : /普通攻击后/.test(d) ? 'attack_target' : 'enemy_1';
    const pm = m[0].match(/(\d+)%概率/);
    const cond = d.slice(Math.max(0, m.index - 14), m.index + m[0].length).match(new RegExp(`若目标已?处于(${CONTROL.join('|')})状态`));
    push(m.index + 0.2, { kind: 'control', target, state: m[2], rounds: Number(m[3]), each: m[1] ? Number(m[1]) / 100 : pm ? Number(pm[1]) / 100 : null, requires: cond ? cond[1] : null, sameTargets: true });
  }
  effects.sort((a, b) => a.idx - b.idx);
  const times = /施放5次/.test(d) ? 5 : /(?:施放|执行|，触发)2次/.test(d) ? 2 : 1;
  let all = [];
  for (let i = 0; i < times; i++) all = all.concat(effects);
  return { effects: all, prepare: /准备1回合/.test(d), generic: true };
}

const timed = (bt, h, name, changes, duration, max = 1, clock = 'rounds') => {
  if (bt.curOwner && !bt.curOwner.alive) return;
  for (const [id, v, mode] of changes) {
    const tag = `${name}|${id}|${v < 0}`;
    const held = h.buffs.filter((b) => b.tag === tag);
    for (const b of held) b[clock] = duration;
    if (held.length < max) bt.addBuff(h, { name, [clock]: duration, tag, undo: bt.addProp(h, id, v, mode) });
    else if (bt.harmful(id, v)) bt.negative(h);
  }
};
const untilAction = (bt, h, name, changes, rounds, max = 1) =>
  timed(bt, h, name, changes, rounds + Number(h !== bt.actor), max, 'actions');
const maxBy = (list, f) => list.reduce((a, b) => (f(b) > f(a) ? b : a));
const minBy = (list, f) => list.reduce((a, b) => (f(b) < f(a) ? b : a));
const stack = (sk, key, max) => { sk.counters[key] = sk.counters[key] ?? 0; if (sk.counters[key] >= max) return false; sk.counters[key]++; return true; };
const perRound = (bt, sk, key, max) => { const k = `${key}@${bt.round}`; sk.counters[k] = (sk.counters[k] ?? 0) + 1; return sk.counters[k] <= max; };
const roll = (bt, sk, key, max, p) => { const k = `${key}@${bt.round}`; if ((sk.counters[k] ?? 0) >= max || !bt.chance(p)) return false; sk.counters[k] = (sk.counters[k] ?? 0) + 1; return true; };
const byHigher = (h) => (h.stat[1] >= h.stat[2] ? 'phys' : 'mag');
const stateCount = (v) => { let n = 0; for (const k of v.states.keys()) if (k !== '清醒') n++; return n; };
const mag = (bt) => bt.C.MAG_SCALE;
const LAYOUTS = [
  [P.RESIST_LAYERS], ['清醒'], [P.MAG_PEN, 0.2], [P.MAG_DEALT, 0.08],
  [P.LIFESTEAL_MAG, 0.1], [P.TS, 20], [P.ZL, 20], [P.MAGCRIT_RATE, 0.15],
];
const resist = (bt, t) => {
  const layers = t.p(P.RESIST_LAYERS);
  if (layers >= 2) {
    if (t.alive) bt.fire('resistOverflow', t);
  } else t.prop.set(P.RESIST_LAYERS, layers + 1);
};
const gainLayout = (bt, h) => {
  const layouts = h.layouts ??= new Set();
  const missing = LAYOUTS.filter(([id]) => id === P.RESIST_LAYERS ? !h.prop.has(id) : !layouts.has(id));
  if (!missing.length) return resist(bt, h);
  const [id, value] = bt.pick(missing);
  if (id === P.RESIST_LAYERS) return resist(bt, h);
  layouts.add(id);
  if (id !== '清醒') bt.addProp(h, id, value);
};

export const DAMAGE_BONDS = {
  枭鸾同谋: {
    onDealt(bt, h, bond, type) {
      if (type === 'mag' && bond.lastRound !== bt.round && bt.roll(0.35)) {
        bond.lastRound = bt.round;
        gainLayout(bt, h);
      }
    },
  },
  懿德芳姿: {
    onDamaged(bt, h, bond, source) {
      if (!source.alive || !bt.roll(0.35)) return;
      const highest = maxBy([P.WL, P.ZL, P.TS, P.XG], (id) => source.stat[id]);
      const tag = `${bond.name}|${highest}`;
      if (source.buffs.filter((layer) => layer.tag === tag).length >= 5) return;
      bt.addBuff(source, { name: bond.name, tag, undo: bt.addProp(source, highest, -5) });
    },
  },
  苦肉计: {
    onDamaged(bt, h, bond, source) {
      if (source.side !== h.side || bond.applied) return;
      bond.applied = true;
      bt.addProp(h, P.ACTIVE_TAKEN, -0.12);
    },
  },
};

const clearBuffs = (t, gone) => {
  if (gone[0]?.tag === '践墨随敌') gone = gone.slice(-1);
  else if (gone[0]?.tag === '运筹帷幄' || gone[0]?.tag === '三军夺气' || gone[0]?.tag === '凶逆' || gone[0]?.tag === SLOW || gone[0]?.name === '调和阴阳' || gone[0]?.name === '风助火势' || gone[0]?.name === '巧策引锋') gone.length = 1;
  t.buffs = t.buffs.filter((b) => !gone.includes(b));
  for (const b of gone) b.undo?.();
};

const dispel = (bt, t, n) => {
  for (let i = 0; i < n; i++) {
    const foreign = (b) => b.owner && b.owner.side !== t.side;
    const kinds = [...[...t.states.keys()].filter((k) => k !== '清醒').map((state) => ({ state })), ...[...new Set(t.buffs.filter(foreign).map((b) => b.name))].map((name) => ({ name }))];
    if (!kinds.length) return;
    const x = bt.pick(kinds);
    if (x.state) { t.removeState(x.state); continue; }
    const gone = t.buffs.filter((b) => b.name === x.name && foreign(b));
    clearBuffs(t, gone);
  }
};
const RANDOM_CONTROL = ['断粮', '断粮', '断粮', '混乱', '混乱', '混乱', '缴械', '缴械', '技穷', '技穷', '嘲讽', '嘲讽', '震慑', '虚弱'];
const V = (bt, sk, prop, sign, rel, src, text) => bt.pval(sk, prop, sign, rel, src, text);
const sampleEnemies = (bt, h, n) => {
  const enemies = bt.enemies(h);
  return bt.sampleFormation(h, enemies, n) ?? bt.sample(enemies, n);
};
const others = (bt, h) => bt.allies(h).filter((x) => x !== h);
const healBy = (bt, src, tgt, sk, rate, mode = 'zl') => { const s = bt.healSpec(sk, rate, mode); return bt.heal(src, tgt, s.rate, s.mode, sk); };
const BLEED_CHANCE = 0.33;
const bleedTick = (bt, h, sk, v, b) => {
  bt.hit(h, v, { coef: 0.6 * b.n, type: 'phys', cat: '指挥', skill: sk });
  if (!stack(sk, 'kg', 15)) return;
  bt.addProp(h, P.LIFESTEAL_PHYS, 0.03);
  if (sk.counters.settling) return;
  for (const at of [9, 15]) {
    if (sk.counters.kg < at || sk.counters[`kg${at}`]) continue;
    sk.counters[`kg${at}`] = true; sk.counters.settling = true;
    for (const x of bt.heroes) { const c = sk.counters.bleed.get(x.key); if (x.alive && h.alive && c && bt.round < c.last + 2) bleedTick(bt, h, sk, x, c); }
    sk.counters.settling = false;
  }
};
const SLOW = '迟滞';
const slowed = (h) => h.buffs.filter((b) => b.tag === SLOW);
const slow = (bt, src, sk, v) => {
  const held = slowed(v);
  const actions = 2 + Number(v !== bt.actor);
  for (const b of held) b.actions = actions;
  if (held.length >= 9) return;
  const undo = [P.COMMAND_DMG, P.PASSIVE_DMG].map((id) => bt.addProp(v, id, -V(bt, sk, id, -1, 'enemy', src, 0.04)));
  bt.addBuff(v, { name: SLOW, actions, tag: SLOW, undo: () => undo.forEach((u) => u()) });
};

const cutSupplies = (bt, h, sk, v, cat, base, extra) => {
  const held = v.states.has('断粮');
  bt.hit(h, v, { coef: base * mag(bt), type: 'mag', cat, skill: sk, tab: 3 });
  if (held && h.alive && v.alive) bt.hit(h, v, { coef: extra * mag(bt), type: 'mag', cat, skill: sk, tab: 4 });
  if (h.alive && v.alive) bt.control(v, '断粮', 2);
};

export const HAND = {
  破阵驰围: {
    prepare: true,
    skipFirstPreparation: true,
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      untilAction(bt, v, sk.name, [[P.DMG_TAKEN, 0.3 * redScale(sk.red, bt.C)]], 2);
      bt.hit(h, v, { coef: 4.4, type: 'phys', cat: '主动', skill: sk, tab: 3 });
    },
  },
  冲锐巧变: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      bt.hit(h, v, { coef: 3.6, type: 'phys', cat: '主动', skill: sk, tab: 3 });
      if (h.alive && !bt.over()) h.preparationSkips = (h.preparationSkips ?? 0) + 1;
    },
  },
  黄天当立: {
    prepare: true,
    onLaunch(bt, h, sk) {
      h.huangTianUntil = bt.round + 3;
      for (const v of bt.castTargets(h, 'enemy_all')) {
        if (!h.alive) break;
        bt.hit(h, v, { coef: (3 + 0.3 * Math.min(3, bt.negativeCount(v))) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  水淹七军: {
    prepare: true,
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) {
        bt.debuff(v, '洪水', 2);
        bt.hit(h, v, { coef: 2.6, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (!h.alive) return;
        if (v.alive && bt.chance(0.65)) bt.control(v, '技穷', 1);
        if (v.alive && bt.chance(0.65)) bt.control(v, '缴械', 1);
      }
    },
  },
  知人善任: { onLaunch(bt, h, sk) { const al = bt.allies(h); if (!al.length) return; const t = bt.castTarget(h, maxBy(al, (x) => x.stat[2]), true); untilAction(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.25)]], 2); resist(bt, t); } },
  御敌临前: {
    onLaunch(bt, h, sk) {
      const rate = Math.max(0.2, 0.03543 * Math.sqrt(699.03 + h.stat[P.XG]) - 0.8516) * redScale(sk.red, bt.C);
      for (const t of bt.castTargets(h, 'self_and_ally')) untilAction(bt, t, sk.name, [[P.DMG_TAKEN, -rate]], 1);
      if (h.front) healBy(bt, h, h, sk, 1.2);
    },
  },
  青囊急救: { onLaunch(bt, h, sk) { const [t] = bt.castTargets(h, 'ally_lowest'); if (!t) return; dispel(bt, t, 3); healBy(bt, h, t, sk, 2.6); } },
  清风驱疾: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'ally_2')) { dispel(bt, t, 1); healBy(bt, h, t, sk, 1.8); } } },
  直谏固政: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'ally_2')) { dispel(bt, t, 2); healBy(bt, h, t, sk, 1.8); } for (const v of bt.castTargets(h, 'enemy_all')) untilAction(bt, v, sk.name, [[P.DMG_DEALT, -V(bt, sk, 10, -1, 'enemy', h, 0.24)]], 2); } },
  明其虚实: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive) return;
        if (!v.alive) continue;
        const amount = V(bt, sk, P.ZL, -1, 'enemy', h, 20);
        untilAction(bt, v, sk.name, [[P.ZL, -amount], [P.TS, -amount]], 2);
        untilAction(bt, h, sk.name, [[P.ZL, amount], [P.TS, amount]], 2, 2);
        bt.hit(h, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  谈笑诛心: {
    onNegativeApplied(bt, h, sk, src, target) {
      if (target.side === h.side || !roll(bt, sk, 'n', 2, 0.6)) return;
      const [v] = bt.targets(h, 'enemy_1');
      if (v) bt.hit(h, v, { coef: 1.1 * mag(bt), type: 'mag', cat: '被动', skill: sk });
    },
  },
  未雨绸缪: {
    onLaunch(bt, h, sk) {
      resist(bt, h);
      if (!h.alive || bt.over()) return;
      clearBuffs(h, h.buffs.filter((b) => b.name === sk.name));
      const kinds = Math.min(8, Number(h.prop.has(P.RESIST_LAYERS)) + (h.layouts?.size ?? 0) + Number(h.ambush > 0));
      const base = Math.max(0.08, 0.02 + 0.004537 * Math.sqrt(150.2 + h.stat[P.ZL]));
      const gain = (base + 0.02 * kinds) * redScale(sk.red, bt.C);
      const chance = Math.min(gain, Math.max(0, 1 - h.p(P.MAGCRIT_RATE)));
      untilAction(bt, h, sk.name, [[P.MAGCRIT_RATE, chance], [P.MAGCRIT_DMG, gain]], 2);
      for (const v of bt.castTargets(h, 'enemy_2')) bt.hit(h, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
    },
  },
  威名显赫: { onLaunch(bt, h, sk) { untilAction(bt, h, sk.name, [[P.LIFESTEAL_PHYS, 0.3]], 2); for (const v of bt.castTargets(h, 'enemy_2')) bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '主动', skill: sk, tab: 3 }); } },
  经天纬地: { prepare: true, onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) { bt.hit(h, v, { coef: 2.6 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); if (!h.alive) return; if (v.alive && bt.chance(0.8)) { const state = bt.pick(RANDOM_CONTROL); if (bt.control(v, state, 2) && state === '嘲讽') v.taunter = h; } } } },
  十面埋伏: { onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) { bt.hit(h, v, { coef: 1.5, type: 'phys', cat: '主动', skill: sk, tab: 3 }); if (!h.alive) return; if (bt.chance(0.75)) bt.control(v, '断粮', 1); } } },
  斩将夺旗: { onLaunch(bt, h, sk) { const [v] = bt.castTargets(h, 'enemy_stat_3_min'); if (!v) return; const had = v.states.has('断粮'); bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '主动', skill: sk, tab: 3 }); if (had) bt.hit(h, v, { coef: 0.8, type: 'phys', cat: '主动', skill: sk, tab: 3 }); bt.control(v, '断粮', 2); } },
  奇门遁甲: { prepare: true, onLaunch(bt, h, sk) {
      const counts = new Map(bt.heroes.map((v) => [v, Math.min(5, stateCount(v))])), tg = [];
      for (const v of bt.castTargets(h, 'enemy_all')) {
        tg.push(v);
        bt.hit(h, v, { coef: (2.5 + 0.25 * counts.get(v)) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
      for (const v of tg) if (bt.chance(0.25 + 0.08 * counts.get(v))) bt.control(v, '震慑', 1);
    } },
  穷追不舍: { onAct(bt, h, sk) { for (const v of bt.enemies(h)) if (hasActiveStatus(v) && bt.chance(0.6)) bt.hit(h, v, { coef: 1.2, type: 'phys', cat: '被动', skill: sk }); } },
  运筹帷幄: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        const held = v.buffs.filter((b) => b.tag === sk.name);
        const actions = 2 + Number(v !== bt.actor);
        for (const b of held) b.actions = actions;
        const stats = [P.WL, P.ZL, P.TS, P.XG];
        if (held.length >= 2) {
          for (const _ of stats) bt.negative(v);
          continue;
        }
        const amount = V(bt, sk, P.XG, -1, 'enemy', h, 25);
        const undo = stats.map((id) => bt.addProp(v, id, -amount));
        bt.addBuff(v, { name: sk.name, tag: sk.name, actions, undo() { for (const drop of undo) drop(); } });
      }
    },
  },
  无难之志: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'allies_2_other')) untilAction(bt, t, sk.name, [[P.DOUBLE_RATE, 0.45 * redScale(sk.red)], [P.LIFESTEAL_PHYS, 0.2]], 2); } },
  任人唯贤: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'ally_2')) timed(bt, t, sk.name, [[P.DMG_DEALT, 0.15], [P.TS, 25]], 2); } },
  来好息师: {
    onRoundEnd(bt, h, sk) {
      for (const t of bt.targetOrder(bt.allies(h).filter((x) => x.front))) healBy(bt, h, t, sk, 0.9);
    },
  },
  洞若观火: {
    onLaunch(bt, h, sk) {
      const allies = bt.allies(h);
      const front = allies.filter((t) => t.front);
      const t = bt.castTarget(h, bt.pick(front.length ? front : allies), true);
      if (!t?.alive) return;
      healBy(bt, h, t, sk, 2.6);
      bt.applyState(t, '清醒', 2);
    },
  },
  淑懿之德: {
    onLaunch(bt, h, sk) {
      for (const t of bt.castTargets(h, 'allies_2_other')) {
        const rate = V(bt, sk, P.MAG_DEALT, 1, 'ally', h, 0.2);
        untilAction(bt, t, sk.name, [[P.MAG_DEALT, rate]], 2);
        sk.counters[t.key] = 2;
      }
    },
    onAnyAct(bt, h, sk, actor) {
      if (!actor.alive || !sk.counters[actor.key]) return;
      sk.counters[actor.key]--;
      healBy(bt, h, actor, sk, 3);
    },
  },
  诛凶殄逆: {
    repeat: (bt, h) => bt.roll(0.5 + 0.00081 * h.stat[P.WL]),
    onLaunch(bt, h, sk) {
      const en = [...bt.enemies(h)].sort((a, b) => a.stat[3] - b.stat[3]).slice(0, 2);
      for (const v of bt.castTargets(h, en)) {
        if (!h.alive) break;
        const layers = v.buffs.filter((b) => b.tag === '凶逆' && b.owner === h).length;
        if (layers < 5) {
          const rate = V(bt, sk, P.DMG_TAKEN, 1, 'enemy', h, 0.03);
          bt.addBuff(v, { name: sk.name, tag: '凶逆', undo: bt.addProp(v, P.DMG_TAKEN, rate) });
        }
        bt.hit(h, v, { coef: 1.5, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (layers >= 4 && v.alive) bt.desert(v, xiongniDeserters(h.stat[1], v.maxStart - v.troops), h, sk, '主动', 3);
      }
    },
  },
  鸩饮毒弑: {
    damagePhase: 'late',
    onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_2')) v.poison = { n: Math.min(5, (v.poison?.n ?? 0) + 1), by: h, sk, until: bt.round + 1 }; for (const t of bt.castTargets(h, 'ally_all')) t.poisoner = { sk, until: bt.round + 1 }; },
    onAnyDealt(bt, h, sk, att, vic) { const p = att.poisoner; if (p && p.sk === sk && bt.round <= p.until && vic.poison && vic.alive && bt.chance(0.5)) { vic.poison.n = Math.min(5, vic.poison.n + 1); vic.poison.until = bt.round + 1; } },
    onAnyAct(bt, h, sk, actor) { const p = actor.poison; if (p && p.sk === sk && h.alive) { if (bt.round > p.until) { actor.poison = null; return; } bt.hit(h, actor, { coef: 0.8 * p.n * mag(bt), type: 'mag', cat: '主动', skill: sk, noEvade: true }); } },
  },
  鹰视狼顾: {
    onLaunch(bt, h, sk) {
      gainLayout(bt, h);
      if (bt.chance(0.5 * sc(h, P.ZL) * redScale(sk.red, bt.C))) gainLayout(bt, h);
      const layouts = h.layouts;
      for (const v of bt.castTargets(h, 'enemy_2')) {
        const count = layouts.size + Number(h.prop.has(P.RESIST_LAYERS));
        bt.hit(h, v, { coef: (0.5 + 0.2 * count) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  火烧连营: {
    onLaunch(bt, h, sk) { const [t] = bt.castTargets(h, 'enemy_1'); if (!t) return; bt.debuff(t, '火攻', 2); for (const v of bt.castTargets(h, 'enemy_all')) if (v.states.has('火攻') || v.burn?.sk === sk) { const add = 1 + (bt.chance(0.4 * sc(h, 2)) ? 1 : 0); bt.negative(v); v.burn = { n: Math.min(5, (v.burn?.sk === sk ? v.burn.n : 0) + add), sk, left: 2 }; bt.hit(h, v, { coef: 2.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); } },
    onAnyAct(bt, h, sk, actor) { const b = actor.burn; if (!b || b.sk !== sk) return; if (b.left-- <= 0) { actor.burn = null; return; } bt.hit(h, actor, { coef: 0.6 * b.n * mag(bt), type: 'mag', cat: '主动', skill: sk }); },
  },
  黄天惑心: { onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) { const had = v.states.has('妖术'); bt.hit(h, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); bt.debuff(v, '妖术', 2); if (had) untilAction(bt, v, sk.name, [[P.DMG_DEALT, -0.16 * redScale(sk.red)]], 1); } } },
  妖风大作: { onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_2')) { const had = v.states.has('妖术'); bt.hit(h, v, { coef: 2.8 * (had ? 1.35 : 1) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); bt.debuff(v, '妖术', 2); bt.debuff(v, '风暴', 2); } } },
  出其不意: { onLaunch(bt, h, sk) { const [v] = bt.castTargets(h, 'enemy_1'); if (v) bt.hit(h, v, { coef: 3.5 * (bt.hasNegative(v) ? 1.25 : 1) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); } },
  神略制变: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'ally_2')) healBy(bt, h, t, sk, 0.9); sk.counters.n = (sk.counters.n ?? 0) + 1; if (sk.counters.n > 4) for (const v of bt.castTargets(h, 'enemy_2')) bt.hit(h, v, { coef: 1.6 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); } },
  谋而后动: { repeat: (bt) => bt.chance(0.5), onLaunch(bt, h, sk) { const coef = mouStep(sk.red ?? 0, bt.round) * mag(bt); for (const v of bt.castTargets(h, 'enemy_all')) bt.hit(h, v, { coef, type: 'mag', cat: '追击', skill: sk, tab: 3, noRed: true }); } },
  三军夺气: {
    onLaunch(bt, h, sk) {
      const v = bt.castTarget(h, h.lastTarget);
      if (!v?.alive) return;
      const held = v.buffs.filter((b) => b.tag === sk.name);
      const actions = 3 + Number(v !== bt.actor);
      for (const b of held) b.actions = actions;
      if (held.length < 5) {
        const undo = [P.WL, P.ZL, P.TS].map((id) => bt.addProp(v, id, -30, 'grouped'));
        bt.addBuff(v, { name: sk.name, tag: sk.name, actions, undo() { for (const drop of undo) drop(); } });
      }
      bt.negative(v);
    },
  },
  悲愤诗: {
    onLaunch(bt, h, sk) {
      for (const t of bt.castTargets(h, 'ally_all')) {
        if (!h.alive) return;
        if (!t.alive) continue;
        bt.heal(h, t, 1.2, 'zl', sk, 3);
        if (t.front) bt.heal(h, t, 0.5, 'zl', sk, 3);
        resist(bt, t);
      }
    },
  },
  及锋而试: {
    onLaunch(bt, h, sk) {
      untilAction(bt, h, sk.name, [[P.PHYS_DEALT, 0.2 * redScale(sk.red, bt.C)]], 2);
      for (const v of bt.castTargets(h, 'enemy_2')) {
        const coef = 1.6 * redScale(sk.red, bt.C) + (v.statDowns > 0 ? 0.3 : 0);
        bt.hit(h, v, { coef, type: 'phys', cat: '主动', skill: sk, tab: 3, noRed: true });
      }
    },
  },
  横扫千军: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) bt.hit(h, v, { coef: 1.2, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (h.alive && stack(sk, 'pursuit', 5)) bt.addProp(h, P.PURSUIT_DMG, 0.08);
    },
  },
  烈火张天: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) {
        if (!h.alive || bt.over()) return;
        bt.debuff(v, '火攻', 2);
        bt.hit(h, v, { coef: 0.9 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
        bt.hit(h, v, { coef: 0.9, type: 'phys', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  白衣渡江: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        cutSupplies(bt, h, sk, v, '主动', 1.8, 0.8);
      }
    },
  },
  攻其不备: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'attack_target');
      if (!v) return;
      const silenced = v.controlled('技穷');
      bt.hit(h, v, { coef: 2.8, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (!h.alive || !v.alive || bt.over()) return;
      if (silenced && bt.roll(0.5)) bt.control(v, '震慑', 1);
      bt.control(v, '技穷', 1);
    },
  },
  计袭粮仓: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'attack_target');
      if (v) cutSupplies(bt, h, sk, v, '追击', 3, 1);
    },
  },
  恃勇克敌: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_stat_1_max');
      if (!v) return;
      bt.hit(h, v, { coef: 2.5, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (!h.alive || bt.over()) return;
      if (v.alive) untilAction(bt, v, sk.name, [[P.DMG_DEALT, -V(bt, sk, P.DMG_DEALT, -1, 'enemy', h, 0.2)]], 1);
      if (!bt.roll(0.5)) return;
      const [t] = bt.castTargets(h, 'enemy_lowest');
      if (!t) return;
      bt.hit(h, t, { coef: 2.5, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (h.alive && t.alive) bt.control(t, '断粮', 1);
    },
  },
  万军辟易: {
    onLaunch(bt, h, sk) {
      const bonus = bt.round > 1 && !sk.counters[bt.round - 1] ? 1.5 : 1;
      sk.counters[bt.round] = true;
      for (const v of bt.castTargets(h, 'enemy_all')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 1.4 * bonus, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      }
      if (bt.round % 2 || !h.alive || bt.over()) return;
      const [t] = bt.castTargets(h, 'enemy_lowest');
      if (t) bt.hit(h, t, { coef: bonus, type: 'phys', cat: '追击', skill: sk, tab: 3 });
    },
  },
  咏歌尝酒: {
    onLaunch(bt, h, sk) {
      for (const t of bt.castTargets(h, 'ally_2')) {
        bt.heal(h, t, 1.3, 'zl', sk, 3);
        untilAction(bt, t, sk.name, [[P.TS, 16 * redScale(sk.red, bt.C)]], 2);
      }
    },
  },
  临阵突袭: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'attack_target');
      if (!v) return;
      untilAction(bt, v, sk.name, [[P.TS, -30 * redScale(sk.red, bt.C)]], 2);
      bt.hit(h, v, { coef: 2.5, type: 'phys', cat: '追击', skill: sk, tab: 3 });
    },
  },
  长驱直入: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const low = minBy(bt.enemies(h), (t) => t.troops);
      const boosted = v === low || v.states.has('技穷');
      bt.hit(h, v, { coef: 3.5 * (boosted ? 1.3 : 1), type: 'phys', cat: '主动', skill: sk, tab: 3 });
      if (h.alive && v.alive) bt.control(v, '技穷', 1);
    },
  },
  大破街亭: {
    onLaunch(bt, h, sk) {
      if (stack(sk, 'penetration', 4)) bt.addProp(h, P.ARMOR_PEN, 0.05 * redScale(sk.red, bt.C));
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 2.2 * (v.states.has('缴械') ? 1.3 : 1), type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (h.alive && v.alive && bt.roll(0.65)) bt.control(v, '缴械', 1);
      }
    },
  },
  妖武: {
    onLaunch(bt, h, sk) {
      const rate = 0.25 * redScale(sk.red, bt.C);
      untilAction(bt, h, sk.name, [[P.LIFESTEAL_PHYS, rate], [P.EVADE, rate]], 2);
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (h.alive && v.alive) bt.debuff(v, '妖术', 2);
      }
    },
  },
  虎步连环: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 1.1, type: 'phys', cat: '追击', skill: sk, tab: 3 });
        if (!h.alive || !v.alive || !bt.roll(0.6)) continue;
        const name = bt.pick(RANDOM_CONTROL);
        if (bt.control(v, name, 1) && name === '嘲讽') v.taunter = h;
      }
    },
  },
  乘间投隙: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const held = v.controlled('混乱');
      bt.hit(h, v, { coef: 1.8 * mag(bt), type: 'mag', cat: '追击', skill: sk, tab: 3 });
      if (!h.alive || !v.alive) return;
      if (held) {
        const allies = others(bt, v);
        if (allies.length) bt.hit(h, bt.pick(allies), { coef: mag(bt), type: 'mag', cat: '追击', skill: sk, tab: 4 });
      }
      if (h.alive && v.alive) bt.control(v, '混乱', 1);
    },
  },
  古之恶来: {
    damagePhase: 'last',
    onSetup(bt, h, sk) { bt.addProp(h, P.COUNTER_RATE, 0.6 * redScale(sk.red, bt.C)); },
    onEachDamaged(bt, h, sk) {
      untilAction(bt, h, sk.name, [[P.COUNTER_DMG, 0.2], [P.TS, 20]], 2, 5);
    },
  },
  龙吟四海: {
    onEachDealt(bt, h, sk, v, dmg, info) {
      if (info.type !== 'phys' || !v.alive || !dmg) return;
      const key = `roar@${bt.round}`;
      if ((sk.counters[key] ?? 0) >= 4 || !bt.roll(0.75)) return;
      sk.counters[key] = (sk.counters[key] ?? 0) + 1;
      if (v.states.has('畏惧')) bt.hit(h, v, { coef: 1, type: 'phys', cat: '被动', skill: sk });
      else bt.debuff(v, '畏惧', 2);
    },
  },
  弦无虛发: {
    onRoundStart(bt, h, sk) { if (bt.roll(0.9)) stack(sk, 'charges', 10); },
    onBlockedNormal(bt, h, sk) { if (bt.roll(0.9)) stack(sk, 'charges', 10); },
    afterNormal(bt, h, sk, v, damage) {
      if (!damage || !sk.counters.charges) return;
      const n = sk.counters.charges;
      sk.counters.charges = 0;
      for (let i = 0; i < n && h.alive && !bt.over(); i++) bt.normalAttack(h);
    },
  },
  智令从计: {
    onRoundStart(bt, h, sk) {
      const t = maxBy(bt.allies(h), (a) => a.stat[P.WL]);
      const rate = V(bt, sk, P.MAG_TAKEN, -1, t === h ? 'self' : 'ally', h, 0.15 * sc(h, P.ZL));
      untilAction(bt, t, sk.name, [[P.MAG_TAKEN, -rate]], 1);
    },
    onPursuitLaunched(bt, h, sk, actor) {
      if (actor.side !== h.side || !actor.buffs.some((b) => b.name === sk.name && (b.owner ?? actor) === h)) return;
      const [v] = bt.targets(actor, 'enemy_1');
      if (v) bt.hit(actor, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h, attackStat: P.WL });
    },
  },
  威震塞外: {
    onLaunch(bt, h, sk) {
      const rate = V(bt, sk, P.EVADE, 1, 'self', h, 0.24 * sc(h, P.XG));
      untilAction(bt, h, sk.name, [[P.EVADE, rate]], 2);
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        const coef = 1.4 * Math.max(0.1, 1 + K_XG * (h.stat[P.XG] - v.stat[P.XG]));
        bt.hit(h, v, { coef, type: 'phys', cat: '追击', skill: sk, tab: 3 });
        if (h.alive && v.alive) bt.hit(h, v, { coef: coef * mag(bt), type: 'mag', cat: '追击', skill: sk, tab: 3 });
      }
    },
  },
  智破千军: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        const boost = bt.roll(0.35 * sc(h, P.ZL)) ? 1.2 : 1;
        bt.hit(h, v, { coef: 1.8 * boost * mag(bt), type: 'mag', cat: '追击', skill: sk, tab: 3 });
      }
    },
  },
  乘虚而入: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const held = v.states.has('虚弱');
      bt.hit(h, v, { coef: 2.8 * (held ? 1.3 : 1), type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (!held && h.alive && v.alive && bt.roll(0.8)) bt.control(v, '虚弱', 1);
    },
  },
  武烈破虏: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const top = Math.max(h.stat[P.WL], h.stat[P.TS]);
      const boost = v.stat[P.TS] > h.stat[P.TS] ? 1.5 : 1;
      const loss = (44 + 0.0874 * top) * boost * redScale(sk.red, bt.C);
      untilAction(bt, v, sk.name, [[P.TS, -loss]], 2);
      bt.control(v, '震慑', 1);
      bt.hit(h, v, { coef: 2.5, extraAttack: { stat: P.TS, share: 0.4 }, type: 'phys', cat: '主动', skill: sk, tab: 3 });
    },
  },
  趁火打劫: {
    prepare: true,
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 2.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
        if (h.alive && v.alive) bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (h.alive && v.alive && v.states.has('火攻')) bt.control(v, '混乱', 2);
      }
    },
  },
  势如破竹: {
    onLaunch(bt, h, sk) {
      untilAction(bt, h, sk.name, [[P.CRIT_RATE, 0.2 * redScale(sk.red, bt.C)]], 2);
      for (const v of bt.castTargets(h, 'enemy_all')) bt.hit(h, v, { coef: 1.4, type: 'phys', cat: '主动', skill: sk, tab: 3 });
    },
  },
  五雷轰顶: {
    prepare: true,
    onLaunch(bt, h, sk) {
      for (let i = 0; i < 5 && h.alive; i++) {
        const [v] = bt.castTargets(h, 'enemy_1');
        if (!v) return;
        bt.hit(h, v, { coef: 1.6 * (v.states.has('洪水') ? 1.4 : 1) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  上智为间: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const confused = v.controlled('混乱');
      bt.hit(h, v, { coef: 3 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      if (confused) bt.hit(h, v, { coef: 1.5 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 4 });
      if (h.alive) bt.control(v, '混乱', 1);
    },
  },
  轻装驰援: { onLaunch(bt, h, sk) { for (const t of bt.castTargets(h, 'ally_2')) { resist(bt, t); untilAction(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.2)]], 2); } } },
  避其锐气: {
    onSetup(bt, h, sk) {
      const rate = 0.26 * redScale(sk.red, bt.C);
      for (const t of [h, ...bt.sampleAllies(h, 1, true)]) timed(bt, t, sk.name, [[P.DMG_TAKEN, -rate]], 4);
    },
  },
  折冲御侮: {
    onSetup(bt, h, sk) { for (const t of bt.sampleAllies(h, 2)) timed(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.24)]], 3); },
    onRoundStart(bt, h, sk) { if (bt.round === 4) for (const t of bt.targets(h, 'ally_all')) healBy(bt, h, t, sk, 3.6); },
  },
  同舟共济: { onAct(bt, h, sk) { for (const t of bt.targets(h, 'self_and_ally')) healBy(bt, h, t, sk, 0.9, 'zlts'); } },
  胜敌益强: {
    onEachDealt(bt, h, sk, v, dmg, info) {
      if (info.type === 'transfer') return;
      const k = info.type === 'phys' ? P.WL : P.ZL;
      if (stack(sk, 's' + k, 8)) bt.addProp(h, k, V(bt, sk, k, 1, 'self', h, 16));
    },
  },
  洗筋伐髓: {
    onRoundStart(bt, h, sk) { if (stack(sk, 'd', 3)) bt.addProp(h, P.DMG_DEALT, 0.1 * redScale(sk.red, bt.C)); },
    onAct(bt, h, sk) {
      if (bt.skillRoll(sk, 0.55, 'healBias')) healBy(bt, h, h, sk, 2.0, 'max');
      if (bt.skillRoll(sk, 0.55, 'reductionBias')) untilAction(bt, h, sk.name, [[P.DMG_TAKEN, -0.2 * redScale(sk.red, bt.C)]], 1);
    },
  },
  天下骁锐: {
    onAnyNormal(bt, h, sk, att) { if (att.side === h.side && (att.troopType === 3 || att.troopType === 4)) { sk.counters[att.key] = sk.counters[att.key] ?? 0; if (sk.counters[att.key] < 6) { sk.counters[att.key]++; bt.addProp(att, P.DMG_DEALT, V(bt, sk, 10, 1, 'self', att, 0.05)); } } },
    onAnyAct(bt, h, sk, actor) { if (bt.round >= 2 && actor.side === h.side && (actor.troopType === 3 || actor.troopType === 4)) { const [v] = bt.targets(actor, 'enemy_1'); if (v) bt.hit(actor, v, { coef: 1.4, type: 'phys', cat: '指挥', skill: sk, tab: 2, credit: h }); } },
  },
  断敌粮道: {
    onRoundStart(bt, h, sk) { const [v] = bt.targets(h, 'enemy_1'); if (v) bt.control(v, '断粮', 2); },
    onRoundEnd(bt, h, sk) { for (const v of bt.enemies(h)) if (v.states.has('断粮')) bt.hit(h, v, { coef: 1.1 * mag(bt), type: 'mag', cat: '指挥', skill: sk }); },
  },
  横江破阵: {
    damagePhase: 'late',
    onRoundStart(bt, h, sk) { const [v] = bt.targets(h, 'enemy_lowest'); if (!v) return; bt.addBuff(v, { name: sk.name, rounds: 1, undo: bt.addProp(v, P.HIT_RATE, 0.85) }); v.pozhan = { by: h, sk, round: bt.round, n: 0 }; },
    onAnyDealt(bt, h, sk, att, vic, dmg, info) { const p = vic.pozhan; if (!p || p.sk !== sk || p.round !== bt.round || !vic.alive || !h.alive || (info.cat !== '主动' && info.cat !== '追击') || bt.depth > 2) return; if (p.n < 5) { p.n++; bt.addBuff(vic, { name: sk.name, rounds: 1, undo: bt.addProp(vic, P.DMG_TAKEN, V(bt, sk, 13, 1, 'enemy', h, 0.05)) }); } bt.hit(h, vic, { coef: 1.0, type: 'phys', cat: '指挥', skill: sk }); },
  },
  草船借箭: {
    damagePhase: 'either',
    onSetup(bt, h, sk) { bt.addProp(h, P.LIFESTEAL_MAG, V(bt, sk, 57, 1, 'self', h, 0.24)); },
    trigger(bt, h, sk, slot) {
      const key = `n@${bt.round}`;
      const count = sk.counters[key] ?? 0;
      if (count >= 5 || !bt.skillRoll(sk, 0.5, slot)) return;
      sk.counters[key] = count + 1;
      const [v] = bt.targets(h, 'enemy_1');
      if (v) bt.hit(h, v, { coef: 0.8 * mag(bt), type: 'mag', cat: '指挥', skill: sk });
    },
    onDealt(bt, h, sk) { this.trigger(bt, h, sk, 'dealt'); },
    onDamaged(bt, h, sk) { this.trigger(bt, h, sk, 'taken'); },
  },
  惩前毖后: {
    onRoundStart(bt, h, sk) {
      const coef = 0.9 + healingBonus(teamHealing(bt, h));
      for (const v of bt.targets(h, 'enemy_2')) bt.hit(h, v, { coef: coef * mag(bt), type: 'mag', cat: '指挥', skill: sk });
    },
    onRoundEnd(bt, h, sk) { for (const t of bt.allies(h).filter((x) => x.front)) healBy(bt, h, t, sk, 0.5); },
  },
  木牛流马: { onRoundStart(bt, h, sk) { if (bt.round % 2 === 1) for (const t of bt.allies(h)) timed(bt, t, sk.name, [[P.DMG_DEALT, V(bt, sk, 10, 1, t === h ? 'self' : 'ally', h, 0.25)]], 1); else for (const t of bt.targets(h, 'ally_all')) healBy(bt, h, t, sk, 2.2); } },
  步步为营: { onRoundStart(bt, h, sk) { const p = Math.min(1, 0.6 + 0.1 * (bt.round - 1)); for (const t of [h, ...bt.sampleAllies(h, 1, true)]) if (bt.chance(p)) timed(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.24)]], 1); } },
  七进七出: {
    onSetup(bt, h, sk) { bt.addProp(h, P.EVADE, V(bt, sk, 42, 1, 'self', h, 0.35)); },
    onEvade(bt, h, sk) { const k = `n@${bt.round}`; const n = sk.counters[k] ?? 0; if (n >= 7) return; sk.counters[k] = n + 1; for (const v of bt.targets(h, 'enemy_2')) bt.hit(h, v, { coef: Math.max(0.1, 0.9 - 0.1 * n), type: 'phys', cat: '被动', skill: sk }); },
  },
  南疆烈刃: {
    onAct(bt, h, sk) {
      for (const v of bt.targets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) return;
        if (!v.alive) continue;
        const amount = () => V(bt, sk, P.WL, 1, 'self', h, 20);
        const cut = amount();
        for (const k of [P.WL, P.TS]) if (v.alive && h.alive) bt.addBuff(v, { name: sk.name, rounds: 1, undo: bt.addProp(v, k, -cut) });
        if (!v.alive || !h.alive) continue;
        const gain = amount();
        for (const k of [P.WL, P.TS]) if (h.alive) bt.addBuff(h, { name: sk.name, rounds: 1, undo: bt.addProp(h, k, gain) });
      }
      for (const v of bt.targets(h, 'enemy_all')) bt.hit(h, v, { coef: southRate(v.troops - h.troops, sk.red), noRed: true, type: 'phys', cat: '被动', skill: sk });
    },
    critRoll(bt, h, sk, vic, type) { return type === 'phys' && vic.statDowns > 0 && bt.skillRoll(sk, 0.4); },
    onForcedCrit(bt, h, sk, beforeCap) { const al = bt.allies(h); if (al.length) bt.recover(minBy(al, (x) => x.troops), nanjiangHealShare(h.stat[1]) * redScale(sk.red) * beforeCap, h, sk, 2, 6, Math.ceil); },
  },
  锐不可当: { onSetup(bt, h, sk) { bt.addProp(h, P.ARMOR_PEN, V(bt, sk, 48, 1, 'self', h, 0.16)); bt.addProp(h, P.DMG_DEALT, V(bt, sk, 10, 1, 'self', h, 0.35)); } },
  如有神助: { onSetup(bt, h, sk) { bt.addProp(h, P.ACTIVE_RATE, V(bt, sk, 52, 1, 'self', h, 0.08)); bt.addProp(h, P.ACTIVE_DMG, V(bt, sk, 63, 1, 'self', h, 0.15)); } },
  金城汤池: { onRoundStart(bt, h) { const p = Math.max(0, 0.8 - 0.08 * (bt.round - 1)); for (const t of bt.allies(h)) if (bt.chance(p)) resist(bt, t); } },
  铸甲销戈: { onRoundStart(bt, h) { if (bt.round <= 3) for (const t of bt.allies(h)) if (bt.chance(0.65)) resist(bt, t); } },
  忘私相助: {
    onIncoming(bt, h, sk) {
      const mates = others(bt, h);
      if (mates.length && bt.skillRoll(sk, 0.5)) for (const t of mates) healBy(bt, h, t, sk, 0.5, 'zlts');
    },
  },
  风急雨晦: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) {
        bt.hit(h, v, { coef: 1.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
        if (!h.alive || bt.over()) return;
        if (v.alive) bt.control(v, '洪水', 2);
      }
      const allies = others(bt, h), same = allies.filter((v) => v.front === h.front);
      const mate = allies.length ? bt.castTarget(h, bt.pick(same.length ? same : allies)) : null;
      for (const v of [h, mate]) {
        if (!v?.alive) continue;
        const first = Math.floor(bt.rand() * 3);
        const count = bt.roll(0.5) ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const effect = (first + i) % 3;
          if (effect === 0) healBy(bt, h, v, sk, 2);
          else if (effect === 1) {
            const held = v.buffs.find((b) => b.tag === '免疫技穷');
            const actions = 2 + Number(v !== bt.actor);
            if (held) held.actions = actions;
            else bt.addBuff(v, { name: sk.name, tag: '免疫技穷', actions });
          } else untilAction(bt, v, sk.name, [[P.ACTIVE_RATE, 0.1 * redScale(sk.red, bt.C)]], 2);
        }
      }
    },
  },
  运智铺谋: {
    afterNormal(bt, h, sk) { if (stack(sk, 'm', 5)) bt.addProp(h, P.MAG_DEALT, V(bt, sk, 12, 1, 'self', h, 0.07)); },
    onDealt(bt, h, sk, v, dmg, info) { if (info.type === 'mag' && roll(bt, sk, 'n', 1, 0.5)) bt.normalAttack(h, true); },
  },
  屯田令: {
    onSetup(bt, h, sk) { for (const t of bt.heroes) timed(bt, t, sk.name, [[P.DMG_DEALT, -0.35]], 3); },
    onRoundStart(bt, h, sk) { for (const t of bt.targets(h, 'ally_all')) { bt.addProp(t, P.HEAL_TAKEN, 0.1); healBy(bt, h, t, sk, 1.0); } },
  },
  驱兽御象: {
    onActiveAttempt(bt, h, sk, actor) {
      if (actor !== h) return;
      const top = Math.max(h.stat[P.WL], h.stat[P.ZL], h.stat[P.TS], h.stat[P.XG]);
      if (!roll(bt, sk, 'n', 2, 0.5 + 0.00081 * top)) return;
      const scale = redScale(sk.red, bt.C);
      const rate = 0.08 * scale;
      const cut = Math.max(0.06, 0.018166 + 0.00324165 * Math.sqrt(140.88 + top)) * scale;
      for (const v of sampleEnemies(bt, h, 1 + Number(bt.roll(336 / 573)))) {
        if (!h.alive || bt.over()) break;
        if (v.alive) {
          const k = [1, 2, 3, 4].reduce((a, i) => (v.stat[i] > v.stat[a] ? i : a), 1);
          bt.addBuff(v, { name: sk.name, rounds: 1, undo: bt.addProp(v, k, -cut * v.stat[k]) });
        }
        if (v.alive) timed(bt, v, sk.name, [[P.DMG_TAKEN, rate]], 1, 4);
        if (!h.alive) break;
        timed(bt, h, sk.name, [[P.DMG_TAKEN, -rate]], 1, 4);
        bt.hit(h, v, { coef: 0.8 * mag(bt), type: 'mag', cat: '指挥', skill: sk });
      }
    },
  },
  掠阵破军: {
    onSetup(bt, h, sk) { bt.addProp(h, P.ARMOR_PEN, 0.15 * redScale(sk.red, bt.C) + 0.35 * h.p(P.EVADE)); },
    onEvade(bt, h, sk) { const k = `e@${bt.round}`; sk.counters[k] = Math.min(5, (sk.counters[k] ?? 0) + 1); },
    onRoundEnd(bt, h, sk) { const type = byHigher(h); const coef = (0.5 + 0.1 * (sk.counters[`e@${bt.round}`] ?? 0)) * (type === 'mag' ? mag(bt) : 1); for (const v of bt.targets(h, 'enemy_all')) bt.hit(h, v, { coef, type, cat: '被动', skill: sk }); },
  },
  九伐中原: {
    onAnyEachDealt(bt, h, sk, att, vic, dmg, info) {
      if (info.skill !== sk && att.side === h.side) stack(sk, `c@${bt.round}`, 9);
    },
    onRoundEnd(bt, h, sk) {
      const roll = bt.rand();
      const times = roll < 0.2 ? 1 : roll < 0.8 ? 2 : 3;
      const coef = 0.4 + 0.05 * (sk.counters[`c@${bt.round}`] ?? 0);
      for (let i = 0; i < times && h.alive && !bt.over(); i++) {
        for (const v of bt.targets(h, 'enemy_2')) {
          bt.hit(h, v, { coef, type: 'phys', cat: '指挥', skill: sk });
          bt.hit(h, v, { coef: coef * mag(bt), type: 'mag', cat: '指挥', skill: sk });
        }
        sk.counters.total = (sk.counters.total ?? 0) + 1;
        if (sk.counters.total % 3 === 0 && h.alive && !bt.over()) {
          const v = minBy(bt.enemies(h), (x) => x.troops);
          bt.desert(v, jiufaDeserters(h.stat[P.WL] + h.stat[P.ZL]), h, sk, '指挥');
        }
      }
    },
  },
  僭号天子: {
    onSetup(bt, h, sk) {
      const mates = others(bt, h);
      if (mates.length > 1 && bt.pickWeighted(mates) !== mates[0]) mates.reverse();
      for (const t of [h, ...mates]) {
        const ts = h.stat[P.TS];
        const amount = (62.5 + ts * (0.13387 - 0.00002903 * ts)) * redScale(sk.red, bt.C);
        bt.addBuff(t, { name: sk.name, rounds: 4, undo: bt.addProp(t, P.TS, amount) });
      }
    },
    onRoundEnd(bt, h, sk) {
      if (bt.round > 3) return;
      for (const t of bt.allies(h)) bt.addBuff(t, { name: sk.name, rounds: 5 - bt.round, undo: bt.addProp(t, P.TS, -15) });
    },
    onRoundStart(bt, h, sk) {
      if (bt.round !== 4) return;
      const al = others(bt, h);
      if (!al.length) return;
      const t = maxBy(al, (x) => x.stat[P.TS]);
      sk.counters.holder = t.key;
      const ts = h.stat[P.TS];
      bt.addProp(t, P.DMG_DEALT, (0.1223 + ts * (0.0002127 - 0.00000004216 * ts)) * redScale(sk.red, bt.C));
    },
    onAnyActEnd(bt, h, sk, actor) { if (bt.round >= 4 && actor.key === sk.counters.holder && actor.alive) for (const v of bt.targets(actor, 'enemy_all')) bt.hit(actor, v, { coef: 1.285, type: 'phys', cat: '指挥', skill: sk, attackStat: 3, credit: h }); },
  },
  披坚执锐: {
    selfRecovery: true,
    onSetup(bt, h, sk) { const al = bt.allies(h); const fr = al.filter((x) => x.front); const a = bt.pick(fr.length ? fr : al); sk.counters.pj = a.key; bt.addProp(a, P.PHYS_TAKEN, -0.2); sk.counters.zr = maxBy(al, (x) => x.stat[1]).key; },
    onAnyAct(bt, h, sk, actor) { if (actor.key === sk.counters.pj) healBy(bt, h, actor, sk, 0.8, 'zlts'); },
    onAnyNormal(bt, h, sk, att) { if (att.key === sk.counters.zr && bt.chance(0.5)) { const [v] = bt.targets(att, 'enemy_1'); if (v) bt.hit(att, v, { coef: 1.0, type: 'phys', cat: '指挥', skill: sk, credit: h }); } },
  },
  固镇襄樊: {
    takenFactor(bt, h, sk, att) { return bt.round % 2 === 1 ? (att.front ? 0.825 : 0.655) : 1; },
    onRoundStart(bt, h, sk) { if (bt.round % 2 === 0) for (const v of bt.targets(h, 'enemy_2')) if (bt.chance(0.75)) bt.control(v, '技穷', 1); },
  },
  闭月: {
    damagePhase: 'last',
    onSetup(bt, h, sk) { sk.counters.reduction = V(bt, sk, P.OPP_SEX_TAKEN, 1, 'self', h, 0.3); },
    takenFactor(bt, h, sk, att) { return isFemale(att.name) === isFemale(h.name) ? 1 : 1 - sk.counters.reduction; },
    onEachDamaged(bt, h, sk, att) {
      if (att.side !== h.side) (sk.counters[`a@${bt.round}`] ??= new Set()).add(att);
    },
    onRoundEnd(bt, h, sk) {
      const mates = others(bt, h);
      if (!mates.length) return;
      const a = maxBy(mates, (x) => x.stat[P.WL]);
      untilAction(bt, a, sk.name, [[P.PHYS_DEALT, 0.15 * redScale(sk.red)]], 1);
      const attackers = [...(sk.counters[`a@${bt.round}`] ?? [])].filter((v) => v.alive);
      for (const v of bt.targetOrder(attackers)) {
        if (!a.alive || !h.alive || bt.over()) return;
        if (v.alive) bt.hit(a, v, { coef: 0.6, type: 'phys', cat: '被动', skill: sk, ignoreDef: true, noCrit: true, credit: h });
      }
    },
  },
  百战不殆: {
    onSetup(bt, h, sk) {
      const allies = bt.allies(h);
      sk.counters.targets = [P.TS, P.ZL, P.WL].map((id) => ({ id, key: maxBy(allies, (v) => v.stat[id]).key }));
    },
    onAnyDamaged(bt, h, sk, vic) {
      if (!vic.alive || vic.side !== h.side) return;
      for (const { id, key } of sk.counters.targets) {
        if (key !== vic.key || !bt.skillRoll(sk, 0.6, 'roll' + id) || !stack(sk, 'layers' + id, 8)) continue;
        bt.addProp(vic, id, V(bt, sk, id, 1, vic === h ? 'self' : 'ally', h, 7));
      }
    },
  },
  瞋目横矛: {
    damagePhase: 'late',
    onSetup(bt, h, sk) {
      const al = bt.allies(h);
      const fr = al.filter((x) => x.front);
      sk.counters.holder = bt.pick(fr.length ? fr : al).key;
    },
    onAnyDealt(bt, h, sk, att, vic) {
      if (att.key !== sk.counters.holder || att.side === vic.side || !att.alive || !vic.alive) return;
      const key = `${vic.key}@${bt.round}`;
      if (sk.counters[key] || !bt.roll(Math.min(1, 0.5 + 2 * (Math.max(0, att.stat[P.WL]) / 1000) ** 2))) return;
      sk.counters[key] = 1;
      const feared = vic.states.has('畏惧');
      bt.debuff(vic, '畏惧', 1);
      if (feared && h.alive && att.alive && vic.alive) {
        const amount = 37.27 + 12.508 * Math.sqrt(142.43 + Math.max(0, att.stat[P.WL])) + 6 * (sk.red ?? 0);
        bt.addProp(att, P.PHYS_DEALT, amount / 10000);
      }
    },
  },
  焰燎江天: {
    onSetup(bt, h, sk) { const al = others(bt, h); if (al.length) sk.counters.partner = maxBy(al, (x) => x.stat[2]).key; },
    redirect(bt, h, sk) {
      const p = bt.heroes.find((x) => x.key === sk.counters.partner);
      if (!p?.alive || !bt.skillRoll(sk, 0.5, 'redirectBias')) return null;
      const rate = 0.02822 + 0.028285 * Math.sqrt(148.13 + Math.max(0, h.stat[P.ZL]));
      return { to: p, factor: Math.max(0, 1 - rate) };
    },
    onBeforeHit(bt, h, sk, att, vic, type, skill) {
      if (att.key !== sk.counters.partner || type !== 'mag' || skill !== att.skills[0]) return;
      const key = `n@${bt.round}`;
      if ((sk.counters[key] ?? 0) >= 2 || !bt.skillRoll(sk, 0.42, 'slowBias')) return;
      sk.counters[key] = (sk.counters[key] ?? 0) + 1;
      for (const v of bt.targets(h, 'enemy_all')) slow(bt, h, sk, v);
      for (const v of bt.targets(h, 'enemy_all')) {
        if (!h.alive) break;
        const n = slowed(v).length;
        if (n) bt.hit(h, v, { coef: (0.52 + 0.07 * n) * mag(bt), type: 'mag', cat: '指挥', skill: sk, takenScale: 0.6 });
      }
    },
  },
  兵动若神: {
    damagePhase: 'last',
    onSetup(bt, h, sk) {
      bt.addProp(h, P.DMG_TAKEN, -V(bt, sk, 13, -1, 'self', h, 0.24));
      Object.assign(sk.counters, { initialTS: h.stat[P.TS], statOrders: 0, orders: 0, selfGrants: 0 });
    },
    order(bt, h, sk, count = 1) {
      const c = sk.counters;
      count = Math.min(count, 10 - c.orders);
      c.orders += count;
      const amt = V(bt, sk, P.TS, 1, 'self', h, 25);
      for (const t of bt.allies(h)) for (let i = 0; i < count; i++) {
        if (!h.alive || bt.over()) return;
        if (!t.alive) break;
        const fire = t === h && ++c.selfGrants === 10;
        bt.addProp(t, P.TS, amt);
        if (fire) for (const v of bt.targets(h, 'enemy_all')) bt.hit(h, v, { coef: bingdongRate(h.stat[P.TS] - v.stat[P.TS]), type: 'phys', cat: '指挥', skill: sk });
      }
    },
    onEachDamaged(bt, h, sk) { if (sk.counters.orders < 10 && perRound(bt, sk, 'first', 1) && !bt.over()) this.order(bt, h, sk); },
    onStatUp(bt, h, sk, stat) {
      const c = sk.counters;
      if (stat !== P.TS || c.initialTS == null || c.orders >= 10) return;
      const reached = Math.floor(Math.round((h.stat[P.TS] - c.initialTS) * 10000) / (60 * 10000));
      const count = reached - c.statOrders;
      if (count <= 0) return;
      c.statOrders = reached;
      this.order(bt, h, sk, count);
    },
  },
  巧策引锋: {
    proc(bt, h, sk, slot) {
      if (bt.depth > 2 || !bt.skillRoll(sk, 0.4 * sc(h, P.ZL), slot)) return;
      for (const v of bt.targets(h, 'enemy_2')) {
        bt.hit(h, v, { coef: 1.0 * mag(bt), type: 'mag', cat: '被动', skill: sk });
        if (h.alive && v.alive) timed(bt, v, sk.name, [[P.DMG_TAKEN, V(bt, sk, 13, 1, 'enemy', h, 0.04)]], 0, 4);
      }
    },
    afterNormal(bt, h, sk) { this.proc(bt, h, sk, 'normal'); },
    afterPursuit(bt, h, sk) { this.proc(bt, h, sk, 'pursuit'); },
  },
  合聚群雄: { onAct(bt, h, sk) { for (const k of [1, 2, 4]) { const al = bt.allies(h), en = bt.enemies(h); if (!al.length || !en.length) return; const a = maxBy(al, (x) => x.stat[k]), v = minBy(en, (x) => x.stat[k]); bt.hit(a, v, { coef: 0.75, type: 'phys', cat: '指挥', skill: sk, credit: h }); bt.hit(a, v, { coef: 0.75 * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h }); } } },
  雄护南疆: {
    onSetup(bt, h, sk) {
      for (const t of bt.allies(h)) {
        const rate = V(bt, sk, P.PHYS_TAKEN, -1, t === h ? 'self' : 'ally', h, 0.08 * sc(h, P.TS));
        bt.addProp(t, P.PHYS_TAKEN, -rate * xionghuScale(bt.data.bonds, t.dbName));
      }
    },
    onStatDown(bt, h, sk, vic) {
      if (vic.side === h.side || !vic.alive || !bt.skillRoll(sk, 0.35 + 0.000328 * h.stat[P.TS])) return;
      const a = maxBy(bt.allies(h), (x) => x.stat[1]);
      const gap = isYi(bt.data.bonds, a.dbName) ? vic.troops - a.troops : 0;
      bt.hit(a, vic, { coef: southRate(gap, sk.red), noRed: true, type: 'phys', cat: '指挥', skill: sk, credit: h });
    },
  },
  太平余响: {
    onActiveLaunched(bt, h, sk, actor) {
      if (actor.side !== h.side) return;
      const k = `n@${bt.round}`, n = sk.counters[k] ?? 0;
      if (!bt.chance(Math.max(0, 0.8 - 0.1 * n))) return;
      const targets = bt.targets(h, 'enemy_2');
      sk.counters[k] = n + targets.length;
      const afterLoss = (target, lost) => {
        if (!lost || !target.alive || !target.states.has('妖术') || !h.alive) return;
        const ally = minBy(bt.allies(h), (x) => x.troops);
        bt.recover(ally, taipingHealShare(h.stat[2]) * lost, h, sk, 2, 6, Math.ceil);
      };
      for (const v of targets) bt.hit(h, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '指挥', skill: sk, afterLoss });
    },
  },
  暗渡阴平: {
    onRoundEnd(bt, h, sk) {
      if (bt.round % 2 !== 1) return;
      bt.desert(h, Math.ceil(h.troops / 10), h, sk, '被动');
      if (!h.alive) return;
      const pool = Math.ceil(h.troops / 10);
      const al = others(bt, h);
      for (const t of al.length ? [h, minBy(al, (x) => x.troops)] : [h]) bt.grantAmbush(t, h, sk, pool, { actions: 2 });
    },
  },
  流风回雪: {
    onRoundStart(bt, h, sk) {
      const mates = others(bt, h);
      if (mates.length) {
        const back = mates.filter((x) => !x.front);
        const t = bt.pick(back.length ? back : mates);
        untilAction(bt, t, sk.name, [[P.DMG_DEALT, 0.25]], 1);
        healBy(bt, h, t, sk, 1.4);
        const gift = t.buffs.find((b) => b.tag === '洛神');
        if (gift) gift.actions = 2;
        else bt.addBuff(t, { name: sk.name, tag: '洛神', actions: 2 });
      }
      healBy(bt, h, h, sk, 1.4);
    },
  },
  国色: { onRoundStart(bt, h, sk) { for (const v of bt.targets(h, 'enemy_2')) untilAction(bt, v, sk.name, [[P.DMG_TAKEN, 0.2, 'fixed']], 1); for (const t of bt.targets(h, 'ally_2')) healBy(bt, h, t, sk, 1.8); } },
  奇正相生: { onRoundStart(bt, h, sk) { if (bt.round >= 2 && bt.chance(0.65)) for (const t of bt.targets(h, 'ally_2')) healBy(bt, h, t, sk, 1.5); }, onRoundEnd(bt, h, sk) { if (bt.round >= 2 && bt.chance(0.65)) for (const v of bt.targets(h, 'enemy_2')) bt.hit(h, v, { coef: 1.5 * mag(bt), type: 'mag', cat: '指挥', skill: sk }); } },
  蹈锋饮血: {
    damagePhase: 'late',
    onDamaged(bt, h, sk, att) {
      const key = `n@${bt.round}`;
      if ((sk.counters[key] ?? 0) >= 4 || !bt.skillRoll(sk, 0.55 * redScale(sk.red, bt.C), `roll@${bt.round}`)) return;
      sk.counters[key] = (sk.counters[key] ?? 0) + 1;
      if (stack(sk, 's', 15)) bt.addProp(h, P.WL, V(bt, sk, P.WL, 1, 'self', h, 5));
      if (!att.alive) return;
      const feared = att.states.has('畏惧');
      bt.debuff(att, '畏惧', 2);
      if (feared && h.alive && att.alive) untilAction(bt, att, sk.name, [[P.DMG_TAKEN, 0.08 * redScale(sk.red, bt.C)]], 2, 2);
    },
  },
  挫锐折锋: { onSetup(bt, h, sk) { const en = bt.enemies(h); if (!en.length) return; const r = V(bt, sk, 11, -1, 'enemy', h, 0.25); timed(bt, maxBy(en, (x) => x.stat[1]), sk.name, [[P.PHYS_DEALT, -r]], 3); timed(bt, maxBy(en, (x) => x.stat[2]), sk.name, [[P.MAG_DEALT, -r]], 3); } },
  拔刀相向: { onActiveAttempt(bt, h, sk, actor) { if (actor !== h || !stack(sk, 's', 5)) return; const k = [1, 2, 3, 4].reduce((a, i) => (h.stat[i] > h.stat[a] ? i : a), 1); bt.addProp(h, k, 10); bt.addProp(h, P.DMG_DEALT, V(bt, sk, 10, 1, 'self', h, 0.07)); } },
  践墨随敌: {
    onDamaged(bt, h, sk, att) {
      if (bt.round > 3 || !att.alive || !bt.skillRoll(sk, 0.6 * redScale(sk.red, bt.C))) return;
      if (att.buffs.filter((b) => b.tag === sk.name).length >= 3) return;
      const drop = (stat) => -Math.max(50, 17.21 + 2.593 * Math.sqrt(133.3 + h.stat[stat])) * redScale(sk.red, bt.C);
      const wl = bt.addProp(att, P.WL, drop(P.ZL));
      const zl = bt.addProp(att, P.ZL, drop(P.TS));
      bt.addBuff(att, { name: sk.name, tag: sk.name, rounds: 1, undo() { zl(); wl(); } });
    },
  },
  不屈意志: {
    preventLethal(bt, h, sk) {
      const saved = sk.counters.saved ?? 0;
      if (!others(bt, h).length || !bt.roll(1 - saved * 0.1)) return false;
      sk.counters.saved = saved + 1;
      return true;
    },
    redirectAlly(bt, h, sk, vic, att, dmg) { if (vic === h || dmg <= 0.1 * vic.troops) return null; const k = `p:${vic.key}@${bt.round}`; if ((sk.counters[k] ?? 0) >= 3 || !bt.chance(0.8)) return null; sk.counters[k] = (sk.counters[k] ?? 0) + 1; return { to: h, factor: buquFactor(h.stat[P.TS]) }; },
  },
};

Object.assign(HAND, {
  围师必阙: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive) return;
        if (!v.alive) continue;
        const amount = V(bt, sk, P.TS, -1, 'enemy', h, 26);
        untilAction(bt, v, sk.name, [[P.TS, -amount]], 2);
        untilAction(bt, h, sk.name, [[P.TS, amount / 2]], 2, 2);
        const mates = others(bt, h);
        if (mates.length) untilAction(bt, maxBy(mates, (x) => x.stat[P.TS]), sk.name, [[P.TS, amount / 2]], 2, 2);
        const rate = siegeRate(h.stat[P.TS] - v.stat[P.TS]);
        bt.hit(h, v, { coef: rate * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
      }
    },
  },
  刚烈: { onDamaged(bt, h, sk, att) { if (!att.alive || att === h || !bt.skillRoll(sk, 0.4)) return; bt.hit(h, att, { coef: 0.8, extraAttack: GANGLIE_TS, type: 'phys', cat: '被动', skill: sk }); untilAction(bt, att, sk.name, [[P.DMG_DEALT, -0.3]], 2); } },
  风袭逍遥: {
    onSetup(bt, h, sk) { bt.addProp(h, P.ARMOR_PEN, V(bt, sk, 48, 1, 'self', h, 0.2)); },
    onRoundStart(bt, h) {
      const loss = Math.max(0, 1 - h.troops / h.maxStart);
      if (bt.roll(Math.min(1, 0.6 + 0.68 * loss))) bt.applyState(h, '清醒', 1);
    },
    onDealt(bt, h, sk, v, dmg, info) {
      if (!h.front || !v.alive || info.type === 'transfer' || dmg <= 0) return;
      const en = bt.enemies(h);
      if (!en.length) return;
      const bk = en.filter((x) => !x.front);
      const target = bt.pick(bk.length ? bk : en);
      bt.transfer(h, target, Math.ceil(0.5 * dmg), sk, '被动');
    },
  },
  久砺成锋: {
    damagePhase: 'late',
    onAnyDamaged(bt, h, sk, vic) { if (bt.round > 3 || vic.side !== h.side || !bt.chance(0.5)) return; const k = `n@${bt.round}`; if ((sk.counters[k] ?? 0) >= 10) return; sk.counters[k] = (sk.counters[k] ?? 0) + 1; for (const t of bt.allies(h)) timed(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.05)]], 1, 10); },
    onRoundEnd(bt, h, sk) {
      const n = sk.counters[`n@${bt.round}`] ?? 0;
      const add = Math.min(n, 10 - (sk.counters.total ?? 0));
      if (add <= 0) return;
      sk.counters.total = (sk.counters.total ?? 0) + add;
      const rate = Math.max(0.02, 0.00501934 * Math.sqrt(452.78 + Math.max(0, h.stat[P.ZL])) - 0.09906);
      for (const t of bt.allies(h)) bt.addProp(t, P.DOUBLE_RATE, rate * add);
    },
  },
  云行雨施: {
    takenFactor(bt, h, sk) {
      return yunshenFactor(h.stat[P.ZL], sk.counters.cloud ?? 10, sk.red, bt.C);
    },
    reroll(bt, h, sk) {
      const left = sk.counters.cloud ?? 10;
      if (left <= 0 || !bt.chance(0.596)) return;
      return () => { sk.counters.cloud = left - 1; };
    },
  },
  保境安民: {
    damagePhase: 'late',
    takenFactorFor(bt, h, sk, vic) {
      if (bt.round > 2 || (vic !== h && vic.key !== sk.counters.mate) || !bt.skillRoll(sk, 0.5, vic === h ? 'selfBias' : 'mateBias')) return 1;
      return baojingFactor(h.stat[P.ZL], sk.red);
    },
    onSetup(bt, h, sk) {
      bt.pending.push({ round: 1, run() {
        const team = others(bt, h);
        sk.counters.mate = team.length ? minBy(team, (x) => x.stat[P.TS]).key : null;
      } });
    },
    onRoundStart(bt, h, sk) {
      if (bt.round === 3 || bt.round === 4) sk.counters.healingRound = bt.round;
    },
    onAnyDamaged(bt, h, sk, vic, att, dmg, info) {
      if (sk.counters.healingRound !== bt.round || info.type === 'transfer' || !vic.alive) return;
      if ((vic === h || vic.key === sk.counters.mate) && perRound(bt, sk, vic.key, 4)) healBy(bt, h, vic, sk, 0.8);
    },
  },
  算无遗策: { onSetup(bt, h, sk) { const al = others(bt, h); for (const t of new Set([h, al.length ? maxBy(al, (x) => x.stat[2]) : h])) bt.addProp(t, P.ACTIVE_RATE, 0.06); }, repeatActive: (bt) => bt.chance(0.7) },
  机变无穷: { damagePhase: 'innate', onDealt(bt, h, sk, v, dmg, info) { if (info.skill !== h.skills[0] || !roll(bt, sk, 'n', 4, Math.min(1, 0.6 * (1 + C.STAT_K * h.stat[2])))) return; timed(bt, h, sk.name, [[P.MAG_DEALT, 0.1 * redScale(sk.red, bt.C)]], 1, 4); const [t] = bt.targets(h, 'enemy_1'); if (t) bt.hit(h, t, { coef: 0.6 * mag(bt), type: 'mag', cat: '被动', skill: sk }); } },
  上兵伐谋: { onRoundStart(bt, h, sk) { const [v] = bt.targets(h, 'enemy_1'); if (v) bt.hit(h, v, { coef: (1.296 + 0.105 * (bt.round - 1)) * mag(bt), type: 'mag', cat: '指挥', skill: sk }); } },
  狂风大作: { onRoundStart(bt, h, sk) {
    if (bt.round === 2 || bt.round === 4) for (const t of bt.heroes) if (t.alive) bt.debuff(t, '风暴', 2);
    if (!bt.chance(0.6)) return;
    if (bt.round % 2 === 1) for (const v of bt.targets(h, 'enemy_all')) bt.hit(h, v, { coef: 1.0 * mag(bt), type: 'mag', cat: '指挥', skill: sk });
    else { const [v] = bt.targets(h, 'enemy_1'); if (v) bt.hit(h, v, { coef: 2.8 * mag(bt), type: 'mag', cat: '指挥', skill: sk }); }
  } },
  巧利天灾: { onLaunch(bt, h, sk) { for (const v of bt.heroes) { if (v === h || !v.alive) continue; bt.hit(h, v, { coef: 1.4 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); if (v.side === h.side || !v.alive) continue; for (const [st, ctl] of [['火攻', '混乱'], ['洪水', '缴械'], ['风暴', '技穷']]) if (v.states.has(st) && bt.chance(0.35)) bt.control(v, ctl, 1); } } },
  指点乾坤: { onLaunch(bt, h, sk) {
      const al = bt.allies(h);
      if (!al.length) return;
      const a = bt.castTarget(h, maxBy(al, (x) => x.stat[1]), true), bestMage = maxBy(al, (x) => x.stat[2]);
      for (const v of bt.castTargets(a, 'enemy_all')) bt.hit(a, v, { coef: 0.8, type: 'phys', cat: '主动', skill: sk, credit: h, tab: 3 });
      const m = bt.castTarget(h, bestMage, true);
      for (const v of bt.castTargets(m, 'enemy_all')) bt.hit(m, v, { coef: 0.8 * mag(bt), type: 'mag', cat: '主动', skill: sk, credit: h, tab: 3 });
    } },
  筹策夺锋: {
    prepare: true,
    onLaunch(bt, h, sk) {
      untilAction(bt, h, sk.name, [[P.ZL, 0.08 * h.stat[P.ZL] * redScale(sk.red)]], 2, 99);
      const targets = [...bt.castTargets(h, 'enemy_2')];
      for (const v of targets) {
        const amt = V(bt, sk, P.DMG_DEALT, -1, 'enemy', h, 0.06);
        const full = v.buffs.filter((b) => b.tag === `${sk.name}|${P.DMG_DEALT}|true`).length >= 2;
        untilAction(bt, v, sk.name, [[P.DMG_DEALT, -amt]], 2, 2);
        if (!full) untilAction(bt, h, sk.name, [[P.DMG_DEALT, amt]], 2, 2);
      }
      for (const v of targets) bt.hit(h, v, { coef: 3.0 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
    },
  },
});

const ABNORMAL = new Set(['畏惧', '洪水', '火攻', '风暴', '妖术']);
export const hasActiveStatus = (h) => CONTROL.some((name) => ABNORMAL.has(name) ? h.states.has(name) : h.controlled(name));
const taunt = (bt, h, rounds) => { for (const v of bt.castTargets(h, 'enemy_all')) if (bt.control(v, '嘲讽', rounds)) v.taunter = h; };
const hiType = (h) => (h.stat[1] >= h.stat[2] ? 'phys' : 'mag');
const hiHit = (bt, a, v, coef, sk, cat, credit) => { const type = hiType(a); return bt.hit(a, v, { coef: coef * (type === 'mag' ? mag(bt) : 1), type, cat, skill: sk, credit }); };
const both = (bt, a, v, coef, sk, cat, credit) => { bt.hit(a, v, { coef, type: 'phys', cat, skill: sk, credit }); bt.hit(a, v, { coef: coef * mag(bt), type: 'mag', cat, skill: sk, credit }); };
const frontOnly = (bt, h) => { const al = bt.allies(h); const fr = al.filter((x) => x.front); return fr.length ? fr : al; };
Object.assign(HAND, {
  坚如磐石: { onLaunch(bt, h, sk) { taunt(bt, h, 2); untilAction(bt, h, sk.name, [[P.DMG_TAKEN, -0.3]], 2); } },
  荐计阻敌: { onLaunch(bt, h, sk) { const al = bt.allies(h), en = bt.enemies(h); if (al.length) { const t = bt.castTarget(h, maxBy(al, (x) => x.stat[3]), true); resist(bt, t); for (const k of [1, 2, 4]) untilAction(bt, t, sk.name, [[k, V(bt, sk, k, 1, t === h ? 'self' : 'ally', h, 40)]], 2); } if (en.length) { const v = bt.castTarget(h, minBy(en, (x) => x.stat[3])); for (const k of [1, 2, 4]) untilAction(bt, v, sk.name, [[k, -V(bt, sk, k, -1, 'enemy', h, 40)]], 2); } } },
  诱敌深入: {
    onLaunch(bt, h, sk) {
      taunt(bt, h, 1);
      const rate = 0.007629 * Math.sqrt(303 + Math.max(0, h.stat[P.XG])) - 0.08695;
      bt.grantAmbush(h, h, sk, Math.ceil(rate * h.troops), { rounds: 1 });
    },
  },
  托孤赴义: { onLaunch(bt, h, sk) { const al = bt.allies(h); if (!al.length) return; const t = bt.castTarget(h, maxBy(al, (x) => x.stat[1]), true); untilAction(bt, t, sk.name, [[P.DOUBLE_RATE, 0.5]], 2); for (const [k, id] of [['a', P.PURSUIT_DMG], ['b', P.LIFESTEAL_PHYS], ['c', P.PURSUIT_RATE]]) if (bt.chance(0.5) && stack(sk, k, 4)) bt.addProp(t, id, 0.1); } },
  折节学问: { onLaunch(bt, h, sk) { const [v] = bt.castTargets(h, 'enemy_1'); if (!v) return; bt.hit(h, v, { coef: 2.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '主动', skill: sk, tab: 3 }); bt.control(v, v.stat[1] > v.stat[2] ? '缴械' : '技穷', 1); } },
  横征暴敛: {
    onNegativeApplied(bt, h, sk, src) {
      if (src !== h || !perRound(bt, sk, 'n', 10)) return;
      untilAction(bt, h, sk.name, [[P.DMG_TAKEN, -0.1 * redScale(sk.red, bt.C)]], 2, 4);
      healBy(bt, h, h, sk, 0.4, 'zlts');
    },
  },
  星罗棋布: {
    onSetup(bt, h, sk) {
      const al = bt.allies(h);
      for (const t of al) bt.addProp(t, P.MAG_TAKEN, -V(bt, sk, 15, -1, t === h ? 'self' : 'ally', h, t === h ? 0.13 : 0.1));
      const formation = FORMATIONS[bt.sides[h.side].formationId];
      const nf = formation ? formation.positions.filter((p) => FRONT.has(p)).length : al.filter((x) => x.front).length;
      sk.counters.nf = nf;
      if (nf === 1) for (const t of al.filter((x) => x.front)) { bt.addProp(t, P.DMG_TAKEN, -0.12 * (1 + 0.00207 * h.stat[P.ZL])); bt.addProp(t, P.HIT_RATE, 0.85); }
      else if (nf === 2) sk.counters.chess = minBy(al, (x) => x.stat[3]).key;
    },
    formationBoost(bt, h, sk) { return (0.577 + 0.00183 * h.stat[P.ZL]) * redScale(sk.red, bt.C); },
    dealtFactor(bt, h, sk, att, vic) { return att.key === sk.counters.chess && vic.front ? CHESS_FRONT_FACTOR : 1; },
    onAnyAct(bt, h, sk, actor) { if (actor.key === sk.counters.chess) for (const v of sampleEnemies(bt, actor, 1 + (bt.chance(0.5) ? 1 : 0))) hiHit(bt, actor, v, 1.6, sk, '指挥', h); },
    onRoundEnd(bt, h, sk) { if (sk.counters.nf === 3) { const a = maxBy(bt.allies(h), (x) => x.stat[2]); for (const v of bt.enemies(h)) bt.hit(a, v, { coef: 0.6 * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h }); } },
  },
  太平授道: {
    onGrant(bt, h) { const GRANT = { 1: '斩将夺旗', 2: '黄天惑心', 3: '固若金汤', 4: '兵贵神速' }; for (const t of others(bt, h)) { const k = [1, 2, 3, 4].reduce((a, i) => (t.stat[i] > t.stat[a] ? i : a), 1); const g = bt.grantSkill?.(t, GRANT[k]); if (g) bt.emit('BattleHeroGrantedSkill', { teamId: t.teamId, giverHeroId: h.heroId, targetHeroId: t.heroId, skillId: g.id, skillName: g.name, skillType: g.type }, 1); } },
    onAnyStatUp(bt, h, sk, who, stat) { if (who === h || who.side !== h.side || !who.alive || bt.round < 1) return; const k = `u:${who.key}@${bt.round}`; if (sk.counters[k]) return; sk.counters[k] = 1; if (bt.chance(Math.min(1, 0.5 * (1 + C.STAT_K * h.stat[2])))) for (const v of bt.targets(who, 'enemy_all')) bt.hit(who, v, { coef: 1.0 * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h, attackStat: stat }); },
  },
  岿然不动: {
    onResistUsed(bt, h, sk, who) { if (who.side !== h.side) return; sk.counters.used = (sk.counters.used ?? 0) + 1; const k = `g@${bt.round}`; if (sk.counters.used % 2 === 0 && (sk.counters[k] ?? 0) < 3) { sk.counters[k] = (sk.counters[k] ?? 0) + 1; for (const t of bt.allies(h)) bt.addBuff(t, { name: sk.name, rounds: 1, undo: bt.addProp(t, 3, V(bt, sk, 3, 1, t === h ? 'self' : 'ally', h, 24)) }); } },
    onRoundEnd(bt, h, sk) { const al = bt.allies(h); if (al.length) bt.heal(h, minBy(al, (x) => x.troops), kuiranRate(sk.counters[`g@${bt.round}`] ?? 0), kuiranMode, sk); },
  },
  调和阴阳: {
    onSetup(bt, h, sk) { sk.counters.mate = bt.sampleAllies(h, 1, true)[0]?.key; },
    onBeforeHit(bt, h, sk, att, vic, type) {
      if ((vic !== h && vic.key !== sk.counters.mate) || !att.alive || !vic.alive) return;
      if (!roll(bt, sk, `n:${vic.key}`, 3, 0.35)) return;
      timed(bt, att, sk.name, [[type === 'phys' ? P.PHYS_DEALT : P.MAG_DEALT, -0.03]], 0, 10);
      bt.heal(h, vic, yinyangRate(bt.sides[h.side].heroes.map((x) => x.name)), 'zl', sk);
    },
  },
  潜龙在渊: {
    onSetup(bt, h) { h.lockForRounds('无法普攻', 3); },
    onEachDamaged(bt, h, sk) {
      if (bt.round > 3 || !stack(sk, 'growth', 8)) return;
      const stat = h.stat[P.WL] >= h.stat[P.ZL] ? P.WL : P.ZL;
      bt.addProp(h, stat, 4 * redScale(sk.red));
    },
    onRoundEnd(bt, h, sk) {
      const coef = dragonRate(bt.round);
      if (coef) for (const v of bt.targets(h, 'enemy_all')) hiHit(bt, h, v, coef, sk, '指挥');
    },
  },
  以静制动: {
    onRoundStart(bt, h, sk) { const odd = bt.round % 2 === 1; const [mate] = bt.sampleAllies(h, 1, true); h.lockForRounds(odd ? '无法普攻' : '无法主动', 1); for (const t of [h, mate].filter(Boolean)) timed(bt, t, sk.name, odd ? [[P.PHYS_TAKEN, -0.22], [P.NORMAL_TAKEN, -0.22], [P.PURSUIT_TAKEN, -0.22]] : [[P.MAG_TAKEN, -0.22], [P.ACTIVE_TAKEN, -0.22]], 1); },
  },
  文治武功: { onAct(bt, h, sk) { if (bt.chance(0.6)) for (const v of bt.targets(h, 'enemy_2')) both(bt, h, v, 1.0, sk, '指挥'); } },
  誓死无退: { onAnyDamaged(bt, h, sk, vic, att, dmg) { if (vic.side !== h.side) return; sk.counters.acc = (sk.counters.acc ?? 0) + dmg; while (sk.counters.acc >= 5000) { sk.counters.acc -= 5000; for (const t of bt.allies(h).filter((x) => x.troopType === 1)) if (bt.chance(0.5)) { if (stack(sk, `s:${t.key}`, 5)) { bt.addProp(t, P.DMG_DEALT, 0.04); bt.addProp(t, P.DMG_TAKEN, -0.04); } for (const v of bt.targets(t, 'enemy_2')) bt.hit(t, v, { coef: 0.85, attackStat: P.TS, type: 'phys', cat: '指挥', skill: sk, credit: h }); } } } },
  决堰倾涛: {
    damagePhase: 'late',
    layers(v) { return v.buffs.filter((b) => b.name === '决堰').length; },
    perLayer(bt, h, sk) { return V(bt, sk, P.DMG_DEALT, -1, 'enemy', h, 0.02); },
    onActiveLaunched(bt, h, sk, actor) {
      if (actor.side !== h.side) return;
      const open = bt.enemies(h).filter((v) => this.layers(v) < 15);
      for (const v of bt.sample(open, 2)) {
        const undo = bt.addProp(v, P.DMG_DEALT, -this.perLayer(bt, h, sk));
        bt.addBuff(v, { name: '决堰', undo });
      }
    },
    onRoundStart(bt, h, sk) {
      if (bt.round !== 3) return;
      const rate = this.perLayer(bt, h, sk);
      for (const v of bt.enemies(h)) untilAction(bt, v, '摧锋', [[P.DMG_TAKEN, rate * this.layers(v)]], 3);
    },
    onAnyEachDealt(bt, h, sk, actor) {
      if (!actor.alive || actor.side === h.side || !actor.buffs.some((b) => b.name === '摧锋' && b.owner === h)) return;
      if (bt.roll(0.08 + 0.009087 * this.layers(actor))) bt.control(actor, '虚弱', 'roundEnd');
    },
  },
  释权御下: {
    onSetup(bt, h, sk) {
      h.specialLossFactor = Math.max(0, 1 - 0.3 * (1 + 0.001466 * h.stat[P.TS]));
      const front = frontOnly(bt, h).filter((x) => x !== h);
      const to = bt.pick(front.length ? front : others(bt, h));
      if (!to) return;
      const give = Math.min(h.troops - 1, Math.round(this.share(h) * h.troops));
      sk.counters.to = to;
      sk.counters.edicts = [];
      bt.lend(h, to, give);
    },
    share(h) { return 0.4 * (1 + 0.001558 * h.stat[P.TS]); },
    redirect(bt, h, sk) {
      const { to } = sk.counters;
      return to?.alive && bt.roll(this.share(h)) ? { to, factor: 1, canEvade: true } : null;
    },
    onRoundStart(bt, h, sk) {
      const { to, edicts } = sk.counters;
      if (!to?.alive) return;
      const count = bt.chance(0.5) ? 2 : 1;
      for (let i = 0; i < count; i++) {
        edicts.push([
          bt.addProp(to, P.DMG_TAKEN, -V(bt, sk, P.DMG_TAKEN, -1, 'ally', h, 0.1)),
          bt.addProp(to, P.ARMOR_PEN, V(bt, sk, P.ARMOR_PEN, 1, 'ally', h, 0.03)),
          bt.addProp(to, P.MAG_PEN, V(bt, sk, P.MAG_PEN, 1, 'ally', h, 0.03)),
        ]);
      }
    },
    onAnyDamaged(bt, h, sk, vic, att, dmg) {
      if (vic === sk.counters.to && dmg > 0) {
        for (const undo of sk.counters.edicts.pop() ?? []) undo();
      }
    },
    onRoundEnd(bt, h, sk) {
      const { to, edicts } = sk.counters;
      if (!to?.alive) return;
      for (let i = 0; i < edicts.length && to.alive && h.alive && !bt.over(); i++) {
        const [v] = bt.targets(to, 'enemy_1');
        if (v) hiHit(bt, to, v, 1.0, sk, '指挥', h);
      }
    },
  },
  权御九锡: {
    onSetup(bt, h, sk) { const r = V(bt, sk, 13, -1, 'self', h, 0.1); for (const v of bt.targets(h, 'enemy_2')) { bt.addProp(v, P.DMG_TAKEN, r); bt.addProp(h, P.DMG_TAKEN, -r); } const al = bt.allies(h); if (al.length) sk.counters.xi = minBy(al, (x) => x.stat[4]).key; },
    onAnyAct(bt, h, sk, actor) { if (actor.key !== sk.counters.xi) return; for (const v of bt.targets(actor, 'enemy_2')) { const amt = V(bt, sk, 2, -1, 'enemy', h, 10); bt.addProp(v, 2, -amt); bt.addProp(actor, 2, amt); } },
  },
  纵马横枪: { onSetup(bt, h, sk) { bt.addProp(h, P.CRIT_RATE, 0.45); }, onCrit(bt, h, sk, vic, dmg, info) { if (info.skill === sk || !vic.alive || !perRound(bt, sk, 'n', 5)) return; bt.hit(h, vic, { coef: 0.6 * (bt.hasNegative(vic) ? 1.2 : 1), type: 'phys', cat: '被动', skill: sk, ignoreDef: true, noCrit: true }); } },
  皇思淑仁: {
    onRoundStart(bt, h, sk) {
      if (!bt.chance(0.6 * (1 + 0.000535 * h.stat[P.ZL]))) return;
      for (const t of bt.sample(bt.allies(h), 2 + Number(bt.roll(0.5)))) {
        untilAction(bt, t, sk.name, [[P.EVADE, V(bt, sk, 42, 1, t === h ? 'self' : 'ally', h, 0.18)]], 2);
      }
    },
    onRoundEnd(bt, h, sk) { for (const t of bt.targets(h, 'ally_2')) healBy(bt, h, t, sk, 1.2); },
  },
  荼蘼心计: {
    onSetup(bt, h, sk) { if (h.alive) sk.counters.target = maxBy(bt.allies(h), (x) => x.stat[2]).key; },
    onAnyNormal(bt, h, sk, att, vic) {
      if (att.key !== sk.counters.target || !att.alive || !vic.alive) return;
      const n = sk.counters.n ?? 0;
      bt.hit(att, vic, { coef: xinjiRate(n) * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h });
      if (att.alive && h.alive && n < 10 && bt.roll(0.25 * sc(h, P.ZL))) {
        sk.counters.n = n + 1;
        bt.addProp(att, P.MAG_DEALT, 0.03);
      }
    },
    onAnyActEnd(bt, h, sk, actor) { if (actor.key === sk.counters.target && actor.alive && !actor.disarmed()) bt.normalAttack(actor, (sk.counters.n ?? 0) >= 6); },
  },
  睿虑合图: { onAnyDamaged(bt, h, sk, vic) { if (vic.side !== h.side || !vic.front) return; for (const t of bt.targets(h, 'ally_2')) if (stack(sk, `s:${t.key}`, 15)) bt.addProp(t, P.MAGCRIT_RATE, V(bt, sk, 36, 1, t === h ? 'self' : 'ally', h, 0.02)); } },
  摧坚克难: { onSetup(bt, h) { bt.addProp(h, P.CRIT_RATE, 0.2); }, onAnyActEnd(bt, h, sk, actor) { if (actor === h) for (const v of bt.targets(h, 'enemy_2')) bt.hit(h, v, { coef: 1.1, type: 'phys', cat: '被动', skill: sk }); } },
  百里疑城: {
    onThreat(bt, h, sk, vic) {
      if (bt.round > 4 || !bt.roll(0.25 * sc(h, P.TS))) return false;
      resist(bt, vic);
      return true;
    },
    onRoundStart(bt, h, sk) { if (bt.round === 4) { for (const t of bt.allies(h)) bt.addProp(t, 3, V(bt, sk, 3, 1, t === h ? 'self' : 'ally', h, 40)); for (const v of bt.enemies(h)) bt.debuff(v, '洪水', 2); } },
  },
  怀锋献策: {
    onSetup(bt, h, sk) {
      const al = others(bt, h); if (!al.length) return;
      const bk = al.filter((x) => !x.front);
      const t = bt.pick(bk.length ? bk : al);
      sk.counters.to = t.key;
      sk.counters.reduction = V(bt, sk, 42, -1, 'ally', h, 0.1 * sc(h, 3));
      const r = 0.131 + 0.000266 * h.stat[3];
      bt.addProp(t, 1, r * h.stat[1]); bt.addProp(t, 2, r * h.stat[2]);
    },
    takenFactorFor(bt, h, sk, vic, att, skill, owner) { return vic.key === sk.counters.to && skill && skill === owner.skills[0] ? 1 - sk.counters.reduction : 1; },
    onBeforeHit(bt, h, sk, att, vic, type) {
      if (att.key !== sk.counters.to) return;
      const c = sk.counters;
      if (type === 'phys') c.wentao = Math.min(3, (c.wentao ?? 0) + 1);
      else if ((c.wentao ?? 0) > 0) {
        c.wentao--;
        if ((c.wulve ?? 0) < 5) {
          c.wulve = (c.wulve ?? 0) + 1;
          const v = V(bt, sk, 48, 1, 'ally', h, 0.12 * (1 + C.STAT_K * h.stat[3]));
          (c.undo ??= []).push(bt.addProp(att, P.ARMOR_PEN, v), bt.addProp(att, P.MAG_PEN, v));
        }
        return wentaoBonus(h.stat[P.TS], c.wentao, sk.red);
      }
    },
    onAnyAct(bt, h, sk, actor) { if (bt.round < 2 || actor.key !== sk.counters.to) return; for (let i = 0; i < 2; i++) { const en = bt.enemies(actor); if (!en.length) return; const v = bt.chance(0.6) ? minBy(en, (x) => x.stat[i === 0 ? 1 : 2]) : bt.pick(en); bt.hit(actor, v, { coef: huaifengRate(actor.stat[1], v.stat[1]), type: 'phys', cat: '指挥', skill: sk, credit: h }); bt.hit(actor, v, { coef: huaifengRate(actor.stat[2], v.stat[2]) * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h }); } for (const u of sk.counters.undo ?? []) u(); sk.counters.undo = []; sk.counters.wulve = 0; },
  },
  顾盼生姿: {
    damagePhase: 'last',
    onSetup(bt, h, sk) {
      const steps = sk.counters.steps = new Map();
      for (const t of bt.allies(h)) {
        const amounts = [P.DMG_TAKEN, P.PURSUIT_TAKEN, P.ACTIVE_TAKEN].map((id) => {
          const before = t.p(id);
          bt.addProp(t, id, -0.16 * redScale(sk.red));
          return [id, (before - t.p(id)) / 8];
        });
        steps.set(t, amounts);
      }
    },
    onEachDamaged(bt, h, sk) {
      if (!perRound(bt, sk, 'hits', 8)) return;
      for (const [t, amounts] of sk.counters.steps) {
        if (!t.alive) continue;
        for (const [id, amount] of amounts) {
          bt.addBuff(t, { name: sk.name, rounds: 1, undo: bt.addProp(t, id, amount, 'weaken') });
        }
      }
    },
    onAct(bt, h, sk) {
      if (bt.round >= 4) for (const t of bt.sampleAllies(h, 2)) bt.heal(h, t, 1.4, 'zl', sk);
    },
  },
  千机重城: {
    onAnyAct(bt, h, sk, actor) {
      if (actor.side !== h.side || !actor.alive) return;
      const rate = (0.402662 + 0.001167 * h.stat[P.TS]) * redScale(sk.red);
      if (!bt.roll(rate)) return;
      const extra = actor.troops * 2 < actor.maxStart;
      resist(bt, actor);
      if (extra && h.alive && actor.alive && !bt.over()) resist(bt, actor);
    },
    onResistUsed(bt, h, sk, who) {
      if (!who.alive || who.side !== h.side) return;
      const target = who === h ? 'self' : 'ally';
      const reduction = V(bt, sk, P.DMG_TAKEN, -1, target, h, 0.08);
      const bonus = V(bt, sk, P.MAG_DEALT, 1, target, h, 0.08);
      timed(bt, who, sk.name, [[P.DMG_TAKEN, -reduction], [P.MAG_DEALT, bonus]], 1, 2);
    },
    onResistOverflow(bt, h, sk, who) {
      if (who.side !== h.side || bt.depth > 2) return;
      for (const v of bt.targets(who, 'enemy_all')) {
        if (!h.alive || !who.alive) break;
        bt.hit(who, v, { coef: 0.4 * mag(bt), type: 'mag', cat: '指挥', skill: sk, credit: h });
      }
    },
  },
  凤仪淑慎: {
    lateAct: true,
    onSetup(bt, h, sk) {
      for (const t of bt.allies(h)) if (isFemale(t.name)) {
        timed(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.2)]], 3);
        t.blessed = sk;
      }
    },
    onRoundStart(bt, h, sk) { if (bt.round <= 3) for (const t of bt.allies(h)) if (t.blessed === sk) t.blessReady = true; if (bt.round === 3) for (const t of bt.allies(h)) if (isFemale(t.name)) bt.addProp(t, P.DMG_DEALT, V(bt, sk, 10, 1, t === h ? 'self' : 'ally', h, 0.15)); },
    shareRate(bt, h, sk, vic, dmg) { if (vic.blessed !== sk || !vic.blessReady || dmg <= 0.08 * vic.troops) return 0; vic.blessReady = false; return 0.33; },
    onAnyAct(bt, h, sk, actor) { if (bt.round >= 3 && actor.side === h.side && isFemale(actor.name)) { const [v] = bt.targets(actor, 'enemy_1'); if (v) hiHit(bt, actor, v, 1.2, sk, '指挥', h); } },
  },
  每战先登: {
    onSetup(bt, h, sk) {
      const mates = others(bt, h), same = mates.filter((t) => t.front === h.front);
      const mate = bt.pick(same.length ? same : mates);
      const rate = () => 0.1469 + 0.000246 * h.stat[P.XG];
      for (const t of [h, mate].filter(Boolean)) {
        const base = rate();
        bt.addProp(t, P.XG, 30);
        bt.addProp(t, P.DMG_DEALT, base);
        bt.addProp(t, P.DMG_TAKEN, -base);
        if (h.front) {
          const extra = 0.3 * rate();
          timed(bt, t, sk.name, [[P.XG, 9], [P.DMG_DEALT, extra], [P.DMG_TAKEN, -extra]], 2);
        }
      }
    },
  },
  建计举人: {
    doubleHeal(bt, h, sk) { return bt.skillRoll(sk, 0.3 + 0.63 * Math.max(0, h.p(P.MAGCRIT_RATE))); },
    onSetup(bt, h, sk) { for (const t of bt.allies(h)) { bt.addProp(t, P.MAGCRIT_RATE, V(bt, sk, 36, 1, t === h ? 'self' : 'ally', h, 0.15)); bt.addProp(t, P.MAG_PEN, V(bt, sk, 49, 1, t === h ? 'self' : 'ally', h, 0.15)); } },
  },
  恩威并行: {
    onInnateHeal(bt, h, sk, t) {
      if (bt.round < 1 || bt.round > 3 || !stack(sk, t.key, 6)) return;
      const rate = (187.439 + 4.451 * Math.max(0, h.stat[2]) ** (2 / 3) + 5.919 * Math.max(0, h.stat[3]) ** (2 / 3)) / 10000;
      bt.addProp(t, P.DMG_TAKEN, -rate * redScale(sk.red));
    },
    onAct(bt, h, sk) {
      if (bt.round < 3 || !h.alive) return;
      for (const v of bt.targets(h, 'enemy_2')) {
        const coef = 0.5 + healingBonus(teamHealing(bt, h));
        bt.hit(h, v, { coef: coef * mag(bt), type: 'mag', cat: '指挥', skill: sk });
        if (!h.alive) break;
        if (v.alive) bt.debuff(v, '畏惧', 1);
      }
    },
  },
  威震华夏: {
    onAct(bt, h, sk) {
      for (const group of ['base', 'extra']) {
        const held = sk.counters[group];
        if (held && bt.round >= held.until) {
          for (const undo of held.layers) undo();
          delete sk.counters[group];
        }
      }
    },
    onLaunch(bt, h, sk) {
      const add = (group, rate, cap) => {
        const held = sk.counters[group] ??= { layers: [] };
        held.until = bt.round + 2;
        if (held.layers.length < cap) held.layers.push(bt.addProp(h, P.ACTIVE_RATE, rate));
      };
      const enemies = bt.targets(h, 'enemy_all');
      add('base', 0.08, 1);
      for (const v of enemies) if (v.states.has('畏惧')) add('extra', 0.03, 3);
      for (const v of bt.castTargets(h, enemies)) {
        bt.hit(h, v, { coef: 1.8, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (!h.alive) break;
        if (v.alive && CONTROL_STATES.some((state) => v.controlled(state))) bt.desert(v, weizhenDeserters(h.stat[1]), h, sk, '主动', 3);
      }
    },
  },
  万人之敌: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) {
        bt.hit(h, v, { coef: 1.4, type: 'phys', cat: '主动', skill: sk, tab: 3 });
        if (!h.alive) break;
        if (!v.alive) continue;
        if (v.states.has('畏惧') && bt.chance(0.3)) bt.control(v, '震慑', 1);
        bt.debuff(v, '畏惧', 2);
      }
    },
  },
  随机应变: {
    onRoundStart(bt, h, sk) {
      if (bt.round < 2) return;
      const en = bt.enemies(h);
      if (!en.length) return;
      const scale = (1 + 0.08 * (bt.round - 2)) * redScale(sk.red, bt.C);
      const bonus = (x) => Math.min(20, Math.max(0, 5.1035 * Math.sqrt(Math.max(0, x - 22.72)) - 61.78));
      const loss = (20 + bonus(h.stat[P.WL]) + bonus(h.stat[P.ZL])) * scale;
      const dealt = Math.min(0.18, Math.max(0.1, 0.008153 * Math.sqrt(145.13 + h.stat[P.TS]) - 0.006466)) * scale;
      const targets = [P.WL, P.ZL].map((id) => maxBy(en, (v) => v.stat[id]));
      for (const v of targets) {
        if (!h.alive || bt.over()) break;
        if (!v.alive || !bt.chance(0.4)) continue;
        const k = [P.WL, P.ZL, P.TS, P.XG].reduce((a, i) => v.stat[i] > v.stat[a] ? i : a);
        timed(bt, v, sk.name, [[k, -loss], [P.DMG_DEALT, -dealt]], 1);
      }
    },
  },
  蓄势待发: { onRoundStart(bt, h, sk) { for (const t of bt.targets(h, 'allies_2_other')) bt.addProp(t, P.DMG_DEALT, 0.07); } },
  舍生取义: {
    onRoundStart(bt, h, sk) {
      if (bt.round !== 1) return;
      const al = bt.allies(h);
      for (const t of al) untilAction(bt, t, sk.name, [[P.DOUBLE_RATE, 0.3 * redScale(sk.red)]], 2);
      if (al.length) bt.applyState(maxBy(al, (x) => x.stat[1]), '清醒', 2);
      bt.control(h, '缴械', 2);
    },
  },
  空城计: {
    onSetup(bt, h, sk) {
      const rate = V(bt, sk, P.ACTIVE_RATE, -1, 'self', h, 0.12 * sc(h, P.ZL));
      for (const t of bt.heroes) timed(bt, t, sk.name, [[P.ACTIVE_RATE, -rate]], 3);
    },
    onRoundStart(bt, h, sk) {
      if (bt.round !== 4) return;
      const al = bt.allies(h);
      if (!al.length) return;
      const rate = V(bt, sk, P.MAG_DEALT, 1, 'ally', h, 0.18 * sc(h, P.ZL));
      bt.addProp(maxBy(al, (x) => x.stat[P.ZL]), P.MAG_DEALT, rate);
      bt.addProp(minBy(al, (x) => x.stat[P.ZL]), P.MAG_TAKEN, -rate);
    },
  },
  权倾朝野: {
    onAct(bt, h, sk) {
      const amount = 20 * Math.max(0, 1 - 0.1 * (bt.round - 1));
      const targets = [...bt.targets(h, 'enemy_all'), ...bt.targetOrder(others(bt, h))];
      let total = 0;
      for (const t of targets) {
        if (!h.alive || bt.over()) return;
        if (!t.alive) continue;
        const loss = Math.min(amount, t.stat[P.TS]);
        total += loss;
        bt.addBuff(t, { name: sk.name, rounds: 1, undo: bt.addProp(t, P.TS, -loss) });
      }
      if (total) bt.addBuff(h, { name: sk.name, rounds: 1, undo: bt.addProp(h, P.TS, total) });
      for (const v of bt.targets(h, 'enemy_all')) {
        bt.hit(h, v, { coef: 0.6, extraAttack: QUANQING_TS, type: 'phys', cat: '指挥', skill: sk });
        bt.hit(h, v, { coef: 0.6 * mag(bt), extraAttack: QUANQING_TS, type: 'mag', cat: '指挥', skill: sk });
      }
    },
  },
  韬光养晦: { onSetup(bt, h, sk) { const own = h.skills[0]; if (own?.type === '主动') own.rateBonus = (own.rateBonus ?? 0) + 0.06; }, onRoundStart(bt, h, sk) { bt.addProp(h, P.MAG_DEALT, V(bt, sk, 12, 1, 'self', h, 0.08)); } },
  如沐春风: { onAct(bt, h, sk) { healBy(bt, h, h, sk, 1.4, 'zlts'); } },
  陷阵蹈难: { onRoundStart(bt, h, sk) { if (bt.round !== 3 && bt.round !== 5) return; for (const v of bt.enemies(h)) { for (const k of [2, 3]) bt.addBuff(v, { name: sk.name, rounds: 2, undo: bt.addProp(v, k, -30) }); bt.hit(h, v, { coef: 3.4, type: 'phys', cat: '被动', skill: sk }); } } },
  王佐之才: {
    onSetup(bt, h, sk) { bt.addProp(h, P.MAGCRIT_RATE, V(bt, sk, 36, 1, 'self', h, 0.2)); },
    onEachDealt(bt, h, sk, v, dmg, info) { if (info.type === 'mag' && bt.chance(0.5)) untilAction(bt, h, sk.name, [[P.ZL, 10]], 2, 4); },
  },
  虎啸生威: { onActiveLaunched(bt, h, sk, actor) { if (actor !== h || !perRound(bt, sk, 'n', 1) || !bt.chance(0.4)) return; for (const v of bt.targets(h, 'enemy_2')) { bt.hit(h, v, { coef: 2.6, type: 'phys', cat: '被动', skill: sk }); bt.control(v, '虚弱', 1); } } },
  锦帆渠魁: { onSetup(bt, h, sk) { bt.addProp(h, P.NORMAL_DMG, V(bt, sk, 70, 1, 'self', h, 1.4)); }, beforeNormal(bt, h, sk) { if (stack(sk, `s@${Math.ceil(bt.round / 2)}`, 4)) bt.addBuff(h, { name: sk.name, rounds: 2, undo: bt.addProp(h, 1, 10) }); } },
  勇冠三军: {
    onSetup(bt, h, sk) { bt.addProp(h, P.LIFESTEAL_PHYS, 0.3 * redScale(sk.red)); },
    afterNormal(bt, h, sk) {
      if (!h.alive) return;
      const n = sk.counters.attacks = (sk.counters.attacks ?? 0) + 1;
      if (n <= 6) bt.addProp(h, P.PHYS_DEALT, 0.06 * redScale(sk.red));
      if (n % 3 !== 0) return;
      const [v] = bt.targets(h, 'enemy_1');
      if (v) bt.hit(h, v, { coef: 2, type: 'phys', cat: '被动', skill: sk });
    },
  },
  缮甲厉兵: {
    onSetup(bt, h, sk) {
      const rate = 0.5 * (1 + 0.000675 * h.stat[P.WL]) * redScale(sk.red);
      bt.addProp(h, P.COUNTER_RATE, rate);
    },
    afterNormal(bt, h, sk, target, damage) {
      if (h.alive && damage > 0) untilAction(bt, h, sk.name, [[P.PHYS_TAKEN, -0.05 * redScale(sk.red)]], 2, 6);
    },
  },
  持军毅重: { onSetup(bt, h) { bt.addProp(h, 3, 30); }, onDamaged(bt, h, sk, att) { if (!perRound(bt, sk, 'n', 1)) return; for (const v of bt.targets(h, 'enemy_2')) timed(bt, v, sk.name, [[P.DMG_TAKEN, 0.08]], 2); if (att.alive && att.side !== h.side && bt.chance(0.6)) bt.control(att, '缴械', 2); } },
  神速奔袭: {
    onAct(bt, h, sk) {
      const old = h.buffs.filter((b) => b.name === sk.name);
      h.buffs = h.buffs.filter((b) => b.name !== sk.name);
      for (const b of old) b.undo();
      bt.addBuff(h, { name: sk.name, undo: bt.addProp(h, 1, 0.4 * h.stat[4]) });
      for (const v of bt.targets(h, 'enemy_all')) {
        if (!h.alive) break;
        if (!v.alive || h.stat[P.XG] <= v.stat[P.XG]) continue;
        const rate = V(bt, sk, P.DMG_DEALT, 1, 'self', h, 0.0384 + 0.00009 * h.stat[4]);
        const damage = bt.addProp(h, P.DMG_DEALT, rate);
        const crit = bt.addProp(h, P.CRIT_RATE, rate);
        bt.addBuff(h, { name: sk.name, undo() { crit(); damage(); } });
        bt.hit(h, v, { coef: 0.31, type: 'phys', cat: '被动', skill: sk });
      }
    },
  },
  连环计: {
    damagePhase: 'transfer',
    onSetup(bt, h, sk) { bt.addProp(h, P.MAG_PEN, V(bt, sk, P.MAG_PEN, 1, 'self', h, 0.2)); },
    marked(v, h) { return v.buffs.some((b) => b.tag === '连环' && b.owner === h); },
    onRoundStart(bt, h, sk) {
      if (bt.round % 2 === 0) return;
      for (const v of bt.enemies(h)) if (!this.marked(v, h)) bt.addBuff(v, { name: sk.name, tag: '连环' });
    },
    onAnyDamaged(bt, h, sk, vic, att, dmg, info) {
      if (bt.round % 2 !== 1 || !vic.alive || info.skill === sk || dmg <= 0 || !this.marked(vic, h)) return;
      const amount = chainDamage(dmg, h.stat[2]);
      for (const t of others(bt, vic)) {
        if (!h.alive) break;
        if (!t.alive) continue;
        bt.transfer(h, t, amount, sk, '指挥');
      }
    },
  },
  十二奇策: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, bt.roll(0.5) ? 'enemy_2' : 'enemy_3')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: 2.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
        if (!v.alive || !h.alive) continue;
        const missing = CONTROL.filter((state) => !v.states.has(state));
        const state = bt.pick(missing.length ? missing : CONTROL);
        if (bt.control(v, state, 2) && state === '嘲讽') v.taunter = h;
      }
    },
  },
  辕门射戟: {
    onLaunch(bt, h, sk) {
      const v = bt.castTarget(h, h.lastTarget);
      if (v?.alive) bt.hit(h, v, { coef: 2.2, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      if (h.alive && !h.front && bt.roll(0.75)) untilAction(bt, h, sk.name, [[P.ACTIVE_RATE, 0.1 * redScale(sk.red)]], 2, 3);
    },
  },
  勇冠贲育: {
    onLaunch(bt, h, sk) {
      const [v] = bt.castTargets(h, 'enemy_1');
      if (!v) return;
      const z = h.stat[P.ZL];
      bt.desert(v, yongguanDeserters(z), h, sk, '主动', 3);
      if (v.alive) bt.hit(h, v, { coef: (v.front ? 4.4 : 3.6) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
    },
  },
  乐不思蜀: {
    onLaunch(bt, h, sk) {
      for (const t of bt.castTargets(h, 'self_and_ally')) {
        untilAction(bt, t, sk.name, [[P.EVADE, V(bt, sk, 42, 1, t === h ? 'self' : 'ally', h, 0.1 * sc(h, P.TS))]], 1);
      }
      if (!bt.chance(0.3)) return;
      const enemies = bt.enemies(h);
      const back = enemies.filter((v) => !v.front);
      const v = bt.castTarget(h, bt.pick(back.length ? back : enemies));
      if (v) bt.control(v, '虚弱', 1);
    },
  },
  决水破敌: {
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_2')) {
        if (!h.alive || bt.over()) break;
        bt.hit(h, v, { coef: mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 });
        if (!h.alive || !v.alive || bt.over()) continue;
        if (v.states.has('洪水')) bt.hit(h, v, { coef: 0.6 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 4 });
        else bt.debuff(v, '洪水', 2);
      }
    },
  },
  临机制胜: {
    onStateApplied(bt, h, sk, who, name) {
      const round = Math.max(1, bt.round);
      if (!CONTROL.includes(name) || (sk.counters[round] ?? 0) >= 4 || !bt.roll(0.7)) return;
      sk.counters[round] = (sk.counters[round] ?? 0) + 1;
      sk.counters.total = (sk.counters.total ?? 0) + 1;
      const restore = sk.counters.total % 4 === 0;
      for (const v of sampleEnemies(bt, h, 2)) bt.hit(h, v, { coef: 0.6 * mag(bt), type: 'mag', cat: '指挥', skill: sk });
      if (restore && h.alive && !bt.over()) for (const t of bt.targets(h, 'ally_all')) healBy(bt, h, t, sk, 0.4);
    },
  },
  子午奇谋: {
    onStateApplied(bt, h, sk, who, name, src) { if (name !== '畏惧' || src?.side !== h.side || who.side === h.side || !who.alive) return; bt.hit(h, who, { coef: 0.6, type: 'phys', cat: '指挥', skill: sk }); if (who.alive && bt.chance(BLEED_CHANCE)) { bt.negative(who); const m = (sk.counters.bleed ??= new Map()); const b = m.get(who.key); m.set(who.key, { n: Math.min(5, (b && bt.round < b.last + 2 ? b.n : 0) + 1), last: bt.round }); } },
    onAnyAct(bt, h, sk, actor) { const b = sk.counters.bleed?.get(actor.key); if (!b || !h.alive) return; if (bt.round >= b.last + 2) { sk.counters.bleed.delete(actor.key); return; } bleedTick(bt, h, sk, actor, b); },
  },
  千里突袭: { onLaunch(bt, h, sk) { const en = bt.enemies(h); if (!en.length) return; const v = bt.castTarget(h, minBy(en, (x) => x.stat[4])); bt.hit(h, v, { coef: 2.8 * Math.max(0.1, 1 + K_XG * (h.stat[4] - v.stat[4])), type: 'phys', cat: '追击', skill: sk, tab: 3 }); if (v.alive && !v.front) bt.hit(h, v, { coef: 1.0, type: 'phys', cat: '追击', skill: sk, tab: 3 }); } },
  兵贵神速: {
    onLaunch(bt, h, sk) {
      untilAction(bt, h, sk.name, [[P.XG, 30]], 2);
      for (const v of bt.castTargets(h, 'enemy_2')) {
        bt.hit(h, v, { coef: 1.8, extraAttack: BINGGUI_XG, type: 'phys', cat: '追击', skill: sk, tab: 3 });
      }
    },
  },
  定军扬威: { onLaunch(bt, h, sk) { const v = bt.castTarget(h, h.lastTarget); if (!v?.alive) return; for (const k of [4, 1]) bt.addBuff(v, { name: sk.name, rounds: 2, undo: bt.addProp(v, k, -V(bt, sk, k, -1, 'enemy', h, 18)) }); bt.hit(h, v, { coef: 1.8, type: 'phys', cat: '追击', skill: sk, tab: 3 }); } },
  铁骑横冲: { onLaunch(bt, h, sk) { untilAction(bt, h, sk.name, [[P.CRIT_RATE, 0.2 * redScale(sk.red, bt.C)]], 2); const v = bt.castTarget(h, h.lastTarget); const c = chargeRate(bt.round); if (v?.alive && c > 0) bt.hit(h, v, { coef: c, type: 'phys', cat: '追击', skill: sk, tab: 3 }); } },
});

const sc = (h, stat) => 1 + C.STAT_K * h.stat[stat];
const opposite = (bt, h) => bt.enemies(h).filter((x) => isFemale(x.name) !== isFemale(h.name)).length;
Object.assign(HAND, {
  伏兵四起: { onLaunch(bt, h, sk) { const undo = bt.addProp(h, P.CRIT_RATE, 0.25); for (let i = 0; i < 4 && h.alive; i++) { const [v] = bt.castTargets(h, 'enemy_1'); if (v) bt.hit(h, v, { coef: 1.0 + 0.4 * bt.rand(), type: 'phys', cat: '主动', skill: sk, tab: 3 }); } undo(); } },
  潜师袭远: {
    damagePhase: 'innate',
    onAnyDealt(bt, h, sk, att, vic, dmg, info) {
      if (att.side !== h.side || !info.skill || info.skill !== att.skills[0]) return;
      const c = sk.counters, n = `n@${bt.round}`, l = `l@${bt.round}`;
      c[n] = (c[n] ?? 0) + 1; if (c[n] % 2) return;
      c[l] = (c[l] ?? 0) + 1;
      if (c[l] <= 4) timed(bt, h, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, 'self', h, 0.05 * sc(h, 2))]], 1, 4);
      if (c[l] < 4) return;
      for (const t of bt.allies(h)) {
        let b = t.buffs.find((x) => x.tag === sk.name);
        if (!b) { bt.addBuff(t, { name: sk.name, tag: sk.name, undo: bt.addProp(t, P.DMG_DEALT, V(bt, sk, 10, 1, t === h ? 'self' : 'ally', h, 0.1 * sc(h, 2))) }); b = t.buffs[t.buffs.length - 1]; }
        b.until = bt.round + (c[`d:${t.key}`] === bt.round ? 2 : 1);
      }
    },
    onAnyAct(bt, h, sk, actor) { if (actor.side !== h.side) return; const i = actor.buffs.findIndex((x) => x.tag === sk.name && bt.round >= x.until); if (i >= 0) { actor.buffs[i].undo?.(); actor.buffs.splice(i, 1); } },
    onAnyActEnd(bt, h, sk, actor) { if (actor.side === h.side) sk.counters[`d:${actor.key}`] = bt.round; },
    onRoundEnd(bt, h, sk) { const al = bt.allies(h); if (al.length && bt.chance(0.5 + 0.1 * Math.min(4, sk.counters[`l@${bt.round}`] ?? 0))) healBy(bt, h, minBy(al, (x) => x.troops), sk, 1.6); },
  },
  旋略勇进: {
    onLaunch(bt, h, sk) {
      const tag = `${sk.name}|13|true`, up = `${sk.name}|10|false`;
      for (const t of bt.castTargets(h, 'ally_all')) {
        const k = redScale(sk.red, bt.C) * (1 + 0.8 * Math.min(1, t.p(P.DOUBLE_RATE))), late = sk.counters[`d:${t.key}`] === bt.round ? 1 : 0;
        const held = t.buffs.filter((b) => b.tag === tag);
        if (held.length < 4) { bt.addBuff(t, { name: sk.name, tag, undo: bt.addProp(t, P.DMG_TAKEN, -0.05 * k) }); held.push(t.buffs[t.buffs.length - 1]); }
        else { let b = t.buffs.find((x) => x.tag === up); if (!b) { bt.addBuff(t, { name: sk.name, tag: up, undo: bt.addProp(t, P.DMG_DEALT, 0.2 * k) }); b = t.buffs[t.buffs.length - 1]; } b.until = bt.round + 1 + late; }
        for (const b of held) b.until = bt.round + 2 + late;
      }
      for (const v of bt.castTargets(h, 'enemy_all')) bt.hit(h, v, { coef: 0.8, type: 'phys', cat: '追击', skill: sk, tab: 3 });
    },
    onAnyAct(bt, h, sk, actor) { if (actor.side !== h.side) return; const gone = actor.buffs.filter((b) => b.name === sk.name && b.until <= bt.round); if (!gone.length) return; actor.buffs = actor.buffs.filter((b) => !gone.includes(b)); for (const b of gone) b.undo?.(); },
    onAnyActEnd(bt, h, sk, actor) { if (actor.side === h.side) sk.counters[`d:${actor.key}`] = bt.round; },
  },
  任人择势: {
    damagePhase: 'critical',
    onRoundStart(bt, h, sk) {
      if (bt.round !== 3) return;
      const k = redScale(sk.red, bt.C), rate = (t, id) => bt.addProp(t, id, Math.max(0, Math.min(0.8 * k, 1 - t.p(id))));
      for (const t of others(bt, h)) { sk.counters[`n:${t.key}`] = 0; rate(t, P.CRIT_RATE); rate(t, P.MAGCRIT_RATE); bt.addProp(t, P.CRIT_DMG, 0.4 * k); bt.addProp(t, P.MAGCRIT_DMG, 0.4 * k); }
    },
    onAnyEachDealt(bt, h, sk, att, vic, dmg, info) {
      if (!info.crit || sk.counters[`n:${att.key}`] == null || !stack(sk, `n:${att.key}`, 8)) return;
      bt.addProp(att, P.CRIT_RATE, -0.1); bt.addProp(att, P.MAGCRIT_RATE, -0.1);
    },
  },
  雄踞西凉: {
    onSetup(bt, h, sk) { const mates = bt.sample(others(bt, h), 2); sk.counters.mates = mates.map((x) => x.key); for (const t of mates) timed(bt, t, sk.name, [[P.PURSUIT_DMG, V(bt, sk, 64, 1, 'ally', h, 0.2 * sc(h, 3))]], 3); },
    onAnyActEnd(bt, h, sk, actor) { if (bt.round <= 3 && sk.counters.mates?.includes(actor.key) && actor.alive && !actor.disarmed() && bt.chance(Math.min(1, 0.5 * sc(h, 3)))) bt.normalAttack(actor); },
  },
  骁勇之姿: {
    onSetup(bt, h, sk) {
      const scale = redScale(sk.red, bt.C);
      bt.addProp(h, P.DOUBLE_RATE, 0.6 * scale);
      bt.addProp(h, P.DMG_DEALT, 0.1 * scale);
    },
  },
  素衣约俭: { onAnyDamaged(bt, h, sk, vic, att, dmg) { if (bt.round > 4 || vic.side !== h.side) return; const c = sk.counters; c.acc = (c.acc ?? 0) + dmg; while (c.acc >= 2000) { c.acc -= 2000; const low = [...bt.allies(h)].sort((a, b) => a.troops - b.troops).slice(0, 2); for (const t of low) { if (stack(sk, `s:${t.key}@${bt.round}`, 4)) timed(bt, t, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, 0.15 * sc(h, 2))]], 1, 4); if (bt.chance(0.5)) resist(bt, t); } } } },
  无当飞军: {
    onSetup(bt, h, sk) {
      for (const t of bt.allies(h)) if (t.troopType === 2) {
        const value = V(bt, sk, P.DMG_DEALT, 1, t === h ? 'self' : 'ally', h, 0.14 * sc(h, P.TS));
        const undo = bt.addProp(t, P.DMG_DEALT, value);
        t.wudang = sk;
        bt.addBuff(t, { name: sk.name, actions: 4, undo() { t.wudang = null; undo(); } });
      }
    },
    onAnyDealt(bt, h, sk, att, vic, dmg, info) {
      if (att.wudang !== sk || info.type === 'transfer' || !vic.alive || !bt.chance(0.35 * sc(h, P.TS))) return;
      const key = `f:${vic.key}@${bt.round}`;
      if (stack(sk, key, 3)) timed(bt, vic, sk.name, [[P.DMG_TAKEN, 0.04]], 1, 3);
    },
    onRoundEnd(bt, h, sk) {
      const marked = bt.enemies(h).filter((v) => sk.counters[`f:${v.key}@${bt.round}`]);
      for (const v of bt.targetOrder(marked)) {
        const n = sk.counters[`f:${v.key}@${bt.round}`] ?? 0;
        if (n) bt.hit(h, v, { coef: fushiRate(n), attackStat: P.TS, type: 'phys', cat: '指挥', skill: sk });
      }
    },
  },
  骁勇无前: { onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) { if (!h.alive) return; bt.hit(h, v, { coef: 1, type: 'phys', cat: 'normal', tab: 3 }); if (v.alive && h.alive) bt.hit(v, h, { coef: 1, type: 'phys', cat: 'normal', tab: 3 }); if (v.alive && h.alive && h.stat[1] > v.stat[1]) bt.hit(h, v, { coef: 1.0, type: 'phys', cat: '主动', skill: sk, tab: 3 }); } } },
  乱世奸雄: {
    onSetup(bt, h, sk) { const al = bt.allies(h); for (const t of al) { const rel = t === h ? 'self' : 'ally'; bt.addProp(t, P.DMG_TAKEN, -V(bt, sk, 13, -1, rel, h, 0.14 * sc(h, 2))); const ls = V(bt, sk, 56, 1, rel, h, 0.06 * sc(h, 2)); bt.addProp(t, P.LIFESTEAL_PHYS, ls); bt.addProp(t, P.LIFESTEAL_MAG, ls); } if (al.length) sk.counters.holder = maxBy(al, (x) => x.stat[3]).key; },
    onAnyDamaged(bt, h, sk, vic) { if (vic.key === sk.counters.holder && vic.alive && bt.skillRoll(sk, 0.3, `roll@${bt.round}`)) healBy(bt, h, vic, sk, 0.4, 'zlts'); },
  },
  固若金汤: {
    onSetup(bt, h, sk) { bt.addProp(h, P.TS, 0.2 * h.stat[P.TS] * redScale(sk.red)); },
    onRoundStart(bt, h) {
      if (bt.round < 2 || !bt.roll(0.6 * (1 + 0.00162 * h.stat[P.TS]))) return;
      for (const v of sampleEnemies(bt, h, 2 + Number(bt.roll(0.5)))) {
        if (bt.control(v, '嘲讽', 2)) v.taunter = h;
      }
    },
  },
  划湘分荆: { onLaunch(bt, h, sk) { const r = 0.2 * sc(h, 2); for (const t of bt.sample(bt.heroes.filter((x) => x.alive), 4)) { bt.control(t, '缴械', 1); untilAction(bt, t, sk.name, [[P.DMG_TAKEN, t.side === h.side ? -V(bt, sk, 13, -1, t === h ? 'self' : 'ally', h, r) : V(bt, sk, 13, 1, 'enemy', h, r)]], 1); } } },
  弓腰姬: { onLaunch(bt, h, sk) { const en = bt.enemies(h); if (!en.length) return; const bk = en.filter((x) => !x.front); const v = bt.castTarget(h, bk.length && bt.chance(0.75) ? bt.pick(bk) : bt.pick(en)); bt.hit(h, v, { coef: 3.2 * (1 + 0.3 * opposite(bt, h)), type: 'phys', cat: '追击', skill: sk, tab: 3 }); } },
  睹事知机: {
    damagePhase: 'late',
    onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) bt.addBuff(v, { name: sk.name, tag: sk.name }); },
    onAnyDamaged(bt, h, sk, vic, att, dmg, info) { if (info.cat === 'normal' || info.skill === sk || att.side !== h.side || !vic.alive) return; const i = vic.buffs.findIndex((b) => b.tag === sk.name && b.owner === h); if (i < 0) return; vic.buffs.splice(i, 1); healBy(bt, h, att, sk, 0.8); bt.hit(h, vic, { coef: 1.2 * mag(bt), type: 'mag', cat: '主动', skill: sk }); },
  },
});

Object.assign(HAND, {
  苦肉计: { onLaunch(bt, h, sk) { untilAction(bt, h, sk.name, [[P.DMG_TAKEN, -V(bt, sk, 13, -1, 'self', h, 0.3 * sc(h, 3))]], 2); const al = others(bt, h); if (!al.length) return; const m = bt.castTarget(h, maxBy(al, (x) => x.stat[2])); bt.hit(m, h, { coef: 0.6, type: 'phys', cat: '主动', skill: sk, tab: 3, credit: h }); for (const v of bt.castTargets(m, 'enemy_2')) { bt.hit(m, v, { coef: 2.2 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3, credit: h }); bt.debuff(v, '火攻', 2); } } },
  烈火焚营: { onLaunch(bt, h, sk) { for (const v of bt.castTargets(h, 'enemy_all')) { bt.hit(h, v, { coef: 0.8 * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); bt.debuff(v, '火攻', 2); } for (let i = 0; i < 3 && h.alive; i++) { const [v] = bt.castTargets(h, 'enemy_1'); if (v) bt.hit(h, v, { coef: 0.8 * (v.states.has('风暴') ? 1.3 : 1) * mag(bt), type: 'mag', cat: '主动', skill: sk, tab: 3 }); } } },
  风助火势: {
    onLaunch(bt, h, sk) {
      const apply = (v, state, id) => {
        const had = v.states.has(state);
        bt.control(v, state, 1);
        if (!had || !v.alive || !h.alive) return;
        const amount = Math.max(20, 7.795 + 0.9799 * Math.sqrt(128.07 + h.stat[id])) * redScale(sk.red, bt.C);
        untilAction(bt, v, sk.name, [[id, -amount]], 1);
      };
      for (const v of bt.castTargets(h, 'enemy_all')) {
        if (!h.alive || bt.over()) break;
        apply(v, '风暴', P.WL);
        if (v.alive && h.alive && !bt.over()) apply(v, '火攻', P.ZL);
      }
    },
  },
});

const cleanse = (bt, t) => {
  const st = [...t.states.keys()].find((k) => k !== '清醒' && t.states.get(k).actions);
  if (st) { t.removeState(st); return; }
  const harm = (b) => { if (b.tag === '践墨随敌' || b.tag === '运筹帷幄' || b.tag === '三军夺气') return true; const [, id, neg] = (b.tag ?? '').split('|'); return neg != null && bt.harmful(Number(id), neg === 'true' ? -1 : 1); };
  const first = t.buffs.find(harm);
  if (!first) return;
  const gone = t.buffs.filter((b) => b.name === first.name && harm(b));
  clearBuffs(t, gone);
};
Object.assign(HAND, {
  携民渡江: {
    onSetup(bt, h, sk) { const v = (8.536 + 0.07271 * h.stat[2]) * redScale(sk.red); for (const t of bt.allies(h)) bt.addProp(t, 3, v); },
    onRoundEnd(bt, h, sk) { const al = bt.allies(h); const low = minBy(al, (x) => x.troops); for (const t of bt.targetOrder(al)) bt.heal(h, t, 1.0, 'zl', sk); cleanse(bt, low); bt.heal(h, low, 0.9, 'zl', sk); },
  },
  诡道玄机: {
    takenFactorFor(bt, h, sk, vic, att) { return att.side === vic.side ? 0.4 : 1; },
    onRoundStart(bt, h, sk) {
      if (!bt.chance(0.9)) return;
      const mates = others(bt, h), fr = mates.filter((x) => x.front), bk = mates.filter((x) => !x.front);
      const t = fr.length && bk.length ? bt.pick(bt.rand() < 67 / 214 ? bk : fr) : bt.pick(mates);
      if (t) { if (t.states.has('混乱')) { healBy(bt, h, t, sk, 1.1); healBy(bt, h, h, sk, 1.1); } bt.control(t, '混乱', 2); }
      const [v] = bt.targets(h, 'enemy_1');
      if (v) { if (v.states.has('混乱')) bt.hit(h, v, { coef: 3.0 * mag(bt), type: 'mag', cat: '指挥', skill: sk }); bt.control(v, '混乱', 2); }
    },
  },
  慎思笃行: {
    damagePhase: 'innate',
    onAnyEachDealt(bt, h, sk, att, vic, dmg, info) {
      if (!info.skill || info.skill === sk) return;
      const t = others(bt, h).find((x) => x.skills[0] === info.skill);
      if (!t) return;
      const layers = (sk.counters.layers ??= new Map());
      const own = layers.get(t.key) ?? [];
      if (own.length >= 15) return;
      own.push(bt.addProp(t, P.DMG_TAKEN, -V(bt, sk, 13, -1, 'ally', h, 0.04 * sc(h, 2))), bt.addProp(t, P.CRIT_DMG, 0.15), bt.addProp(t, P.MAGCRIT_DMG, 0.15));
      layers.set(t.key, own);
    },
    onRoundEnd(bt, h, sk) {
      const layers = sk.counters.layers;
      if (!layers) return;
      for (const t of others(bt, h)) {
        const n = (layers.get(t.key)?.length ?? 0) / 3;
        if (!n) continue;
        const undo = [bt.addProp(t, P.CRIT_RATE, 0.1 * n), bt.addProp(t, P.MAGCRIT_RATE, 0.1 * n)];
        const [v] = bt.targets(t, 'enemy_1');
        if (v) hiHit(bt, t, v, 0.2 + 0.2 * n, sk, '指挥', h);
        for (const u of undo) u();
      }
      for (const own of layers.values()) for (const u of own) u();
      layers.clear();
    },
  },
  虎踞江东: {
    onSetup(bt, h, sk) {
      const own = h.skills.filter((k, i) => i > 0 && k !== sk && !k.granted);
      const a = own.filter((k) => k.type === '主动').length, n = own.length - a;
      const top = Math.max(h.stat[1], h.stat[2], h.stat[3], h.stat[4]), r = redScale(sk.red);
      for (const t of bt.allies(h)) {
        if (a) { bt.addProp(t, P.ACTIVE_RATE, a * 0.07 * (0.8611 + 0.001038 * top) * r); bt.addProp(t, P.PHYS_TAKEN, -a * 0.05 * (0.8535 + 0.001105 * top) * r); }
        if (n) { bt.addProp(t, P.DOUBLE_RATE, n * 0.28 * r); bt.addProp(t, P.MAG_TAKEN, -n * 0.05 * r); }
      }
    },
  },
});

const marks = (v, h, tag) => v.buffs.filter((b) => b.tag === tag && b.owner === h);
Object.assign(HAND, {
  雁门逐猎: {
    repeat: (bt, h, sk) => bt.chance(0.5 * sc(h, P.WL) * redScale(sk.red, bt.C)),
    onLaunch(bt, h, sk) {
      for (const v of bt.castTargets(h, 'enemy_all')) {
        const actions = 2 + Number(v !== bt.actor);
        for (const b of marks(v, h, '逐猎')) b.actions = actions;
        bt.addBuff(v, { name: sk.name, tag: '逐猎', actions });
      }
    },
    onAnyNormal(bt, h, sk, att, v, damage) {
      const layers = marks(v, h, '逐猎').length;
      if (!damage || !v.alive || !layers || !perRound(bt, sk, v.key, 2)) return;
      bt.hit(h, v, { coef: 2 + 0.3 * layers, type: 'phys', cat: '追击', skill: sk });
    },
  },
  红缨破阵: {
    onSetup(bt, h, sk) { sk.counters.bonus = 0.1 * sc(h, P.WL) * redScale(sk.red, bt.C); },
    dealtFactor(bt, h, sk, att, vic) { return att === h && isFemale(vic.name) !== isFemale(h.name) ? 1 + sk.counters.bonus : 1; },
    onEachDealt(bt, h, sk, v, dmg, info) {
      if (info.type !== 'phys' || v.side === h.side || !v.alive || !stack(sk, `s@${bt.round}`, 8)) return;
      const amount = Math.min(v.stat[P.WL], V(bt, sk, P.WL, 1, 'self', h, 20));
      bt.addBuff(v, { name: sk.name, rounds: 1, undo: bt.addProp(v, P.WL, -amount) });
      if (h.alive) bt.addBuff(h, { name: sk.name, rounds: 1, undo: bt.addProp(h, P.WL, amount) });
    },
    onRoundEnd(bt, h, sk) {
      const women = bt.sides[h.side].heroes.filter((t) => t !== h && isFemale(t.name)).length;
      const share = 0.2 * redScale(sk.red, bt.C) + 0.1 * women;
      for (const v of bt.targets(h, 'enemy_all')) {
        if (!h.alive || bt.over()) return;
        const before = v.troops;
        bt.desert(v, weizhenDeserters(h.stat[P.WL]), h, sk, '被动');
        const al = bt.allies(h);
        if (al.length) bt.recover(minBy(al, (t) => t.troops), share * (before - v.troops), h, sk, 2, 6, Math.ceil);
      }
    },
  },
  雾笼山河: {
    onSetup(bt, h, sk) { for (const t of others(bt, h)) bt.addBuff(t, { name: sk.name, tag: '大雾', rounds: 4 }); },
    fog(bt, h, sk, t) { return marks(t, h, '大雾').length > 0 && bt.chance(0.3 * sc(t, P.ZL) * redScale(sk.red, bt.C)); },
    preventState(bt, h, sk, t, name) { return CONTROL_STATES.includes(name) && this.fog(bt, h, sk, t); },
    onActiveLaunched(bt, h, sk, actor, launched) {
      for (let i = 0; i <= Number(!!launched.def.prepare); i++) {
        if (!h.alive || !actor.alive || bt.over()) return;
        if (!this.fog(bt, h, sk, actor)) continue;
        healBy(bt, h, actor, sk, 1);
        untilAction(bt, actor, sk.name, [[P.DMG_TAKEN, -V(bt, sk, P.DMG_TAKEN, -1, 'ally', h, 0.1)]], 2, 3);
      }
    },
  },
  战而弥勇: {
    onLaunch(bt, h, sk) {
      const v = bt.castTarget(h, h.lastTarget);
      if (!v?.alive) return;
      const rate = 0.04 * sc(h, P.WL);
      untilAction(bt, v, sk.name, [[P.DMG_TAKEN, V(bt, sk, P.DMG_TAKEN, 1, 'enemy', h, rate)]], 2, 5);
      if (h.alive) untilAction(bt, h, sk.name, [[P.DMG_TAKEN, -V(bt, sk, P.DMG_TAKEN, -1, 'self', h, rate)]], 2, 5);
    },
    onAnyDamaged(bt, h, sk, vic, att, dmg) {
      const layers = marks(vic, h, `${sk.name}|${P.DMG_TAKEN}|false`).length;
      if (!dmg || !layers) return;
      bt.recover(minBy(bt.allies(h), (t) => t.troops), (0.08 + 0.08 * layers) * redScale(sk.red, bt.C) * dmg, h, sk, 2, 6, Math.ceil);
    },
  },
});

const NOOP = { effects: [], noop: true };

export const PROB_FIX = { 旋略勇进: 70 };

export function skillDef(skill) {
  if (HAND[skill.name]) return HAND[skill.name];
  if (skill.type === '主动' || skill.type === '追击') { const g = generic(skill); if (g.effects.length) return g; return { ...NOOP, prepare: g.prepare }; }
  return NOOP;
}

export function coverage(skills) {
  const out = { hand: [], generic: [], none: [] };
  for (const s of skills) { const d = skillDef(s); (HAND[s.name] ? out.hand : d.noop ? out.none : out.generic).push(s.name); }
  return out;
}
