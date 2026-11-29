// Loader: battle reports + metadata + catalogue + database -> normalised battle objects.
// Zero dependencies. Run `node load.mjs` for a corpus summary, `node load.mjs --dump <battleID>` for a readable log.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = path.join(HERE, '..', 'web/public/game-data/database.json');

let _research = null;
/**
 * The directory of captured reports. It lives outside the repository: $SGMDTX_RESEARCH, else a directory named
 * `sgmdtx-research` next to this checkout or next to one of its parent directories (a git worktree sits deeper).
 */
export function researchDir() {
  if (_research) return _research;
  if (process.env.SGMDTX_RESEARCH) {
    const dir = path.resolve(process.env.SGMDTX_RESEARCH);
    if (!fs.existsSync(dir)) throw new Error(`SGMDTX_RESEARCH points to a missing directory: ${dir}`);
    return (_research = dir);
  }
  for (let dir = path.resolve(HERE, '..'); path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    const candidate = path.join(path.dirname(dir), 'sgmdtx-research');
    if (fs.existsSync(candidate)) return (_research = candidate);
  }
  throw new Error('captured reports not found: set SGMDTX_RESEARCH to the sgmdtx-research directory');
}
const reportsDir = () => path.join(researchDir(), 'reports');
const catalogPath = () => path.join(researchDir(), 'tools/direct-battle-import/catalog.json');
/** Whether the captured reports are there. Lineups typed by name are simulated without them. */
export function hasReports() {
  try { return fs.existsSync(reportsDir()); } catch { return false; }
}
// Other players' samples (knockout captures, no metadata.json) that were measured once as an untouched hold-out
// and then merged: half train, half held-out ("others"). A sample folder not listed here is still fresh: every
// battle of it is held out and reported as "new".
export const MERGED_SAMPLES = new Set(['2026-11-29-yanwu-cross-knockout']);

export const PROP = { 1: '武力', 2: '智力', 3: '统率', 4: '先攻' };
export const TROOP = { 1: '盾', 2: '弓', 3: '枪', 4: '骑' }; // basicArmsId; mapping checked against database troop field in summary()
export const LOSS_EVENTS = new Set(['SoldierNumLossNormal', 'SoldierNumLossByHeroSkill', 'SoldierNumLossByBuff']);

const readJson = (p) => JSON.parse(p.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(p)).toString('utf8') : fs.readFileSync(p, 'utf8'));

let _db = null;
/** The game database of the repository (heroes, skills, bonds). */
export function loadDatabase() {
  return (_db ??= readJson(DB_PATH));
}

let _static = null;
export function loadStatic() {
  if (_static) return _static;
  const catalog = readJson(catalogPath());
  const db = loadDatabase();
  const heroName = (id) => catalog.heroes[id]?.name ?? `hero${id}`;
  const skillName = (id) => (id === -1 || id === 0 || id == null ? '普攻' : catalog.skills[id]?.name ?? `skill${id}`);
  const skillInfo = (id) => {
    const name = skillName(id);
    const s = db.skills[name];
    return { id, name, type: s?.type ?? null, prob: s?.prob ?? null, desc: s?.desc ?? null };
  };
  // The catalogue (report ids) and the database (names) disagree on a few heroes: the database keeps two versions
  // of some heroes ("孙坚" / "孙坚2") and drops "夫人" ("祝融夫人" -> "祝融"). The version is identified by the
  // innate skill the hero actually carries; the name alone is only the fallback.
  const baseName = (n) => String(n).replace(/\d+$/, '').replace(/(?<=..)夫人$/, '');
  const dbHeroFor = (name, skillNames = []) => {
    const cands = Object.entries(db.heroes).filter(([k]) => k === name || baseName(k) === baseName(name));
    const pick = cands.find(([, v]) => skillNames.includes(v.skill)) ?? cands.find(([k]) => k === name) ?? cands[0] ?? null;
    return pick ? { dbName: pick[0], ...pick[1] } : null;
  };
  const heroInfo = (id, skillNames = []) => {
    const name = heroName(id);
    const h = dbHeroFor(name, skillNames);
    return { id, name, dbName: h?.dbName ?? null, camp: h?.camp ?? null, troop: h?.troop ?? null, stats: h?.stats ?? null, innate: h?.skill ?? null };
  };
  // name -> id as used by the captured reports (filled by loadAll); the catalogue lists several ids per name and
  // the fitted tables are keyed by the id the reports use, so the first catalogue id is only the fallback.
  const corpus = { skillIds: new Map(), heroIds: new Map(), heroNames: new Map() };
  const firstId = (name, table) => { const hit = Object.entries(table).find(([, v]) => v.name === name); return hit ? Number(hit[0]) : null; };
  const skillIdByName = (name) => corpus.skillIds.get(name) ?? firstId(name, catalog.skills);
  /** Database hero name -> { heroId, name (catalogue / report name) }; falls back to the catalogue by name. */
  const heroIdByDbName = (dbName) => {
    if (corpus.heroIds.has(dbName)) return { heroId: corpus.heroIds.get(dbName), name: corpus.heroNames.get(dbName) };
    const id = firstId(dbName, catalog.heroes) ?? firstId(baseName(dbName), catalog.heroes);
    return { heroId: id, name: id != null ? heroName(id) : dbName };
  };
  _static = { catalog, db, heroName, skillName, skillInfo, heroInfo, dbHeroFor, baseName, corpus, skillIdByName, heroIdByDbName };
  return _static;
}

/** Deterministic hold-out by battleID hash: one in `mod` battles. */
export function isHeldOut(battleId, mod = 5) {
  const h = createHash('sha1').update(String(battleId)).digest();
  return h.readUInt32BE(0) % mod === 0;
}

/** train | heldOut (own battles, 1 in 5) | others (merged samples of other players, 1 in 2) | new (fresh sample). */
function splitOf(battleId, folder) {
  if (fs.existsSync(path.join(reportsDir(), folder, 'metadata.json'))) return isHeldOut(battleId) ? 'heldOut' : 'train';
  if (!MERGED_SAMPLES.has(folder)) return 'new';
  return isHeldOut(battleId, 2) ? 'others' : 'train';
}

function listReportFiles() {
  const out = new Map(); // battleId -> {file, folder}
  for (const folder of fs.readdirSync(reportsDir()).sort()) {
    const dir = path.join(reportsDir(), folder, 'details');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      const m = f.match(/^(\d+)\.json(\.gz)?$/);
      if (m && !out.has(m[1])) out.set(m[1], { file: path.join(dir, f), folder });
    }
  }
  return out;
}

const _metaCache = new Map();
/** Lineup / result summaries by battle id: `metadata.json`, else the knockout capture's `raw/NNN.json` dumps (newest first). */
function folderMeta(folder, ids = []) {
  if (!_metaCache.has(folder)) {
    const dir = path.join(reportsDir(), folder);
    const p = path.join(dir, 'metadata.json');
    let meta = {};
    if (fs.existsSync(p)) meta = readJson(p);
    else if (fs.existsSync(path.join(dir, 'raw'))) {
      for (const f of fs.readdirSync(path.join(dir, 'raw')).filter((x) => /^\d+\.json$/.test(x)).sort().reverse()) {
        if (ids.every((id) => meta[id])) break;
        for (const [id, v] of Object.entries(readJson(path.join(dir, 'raw', f)))) if (!meta[id] && v?.battleSettlement) meta[id] = v;
      }
    }
    _metaCache.set(folder, meta);
  }
  return _metaCache.get(folder);
}

function normSide(raw, role, st) {
  const formation = st.catalog.formations[raw.formationId] ?? { name: `formation${raw.formationId}`, positions: [] };
  const heroes = [...raw.army_member]
    .sort((a, b) => a.index - b.index)
    .map((m) => {
      // red: 红度 of the skill card (orderLevel) / of the hero (evolutionNum); drafted cards are 0, support picks carry the player's own
      const skills = m.skills.map((s) => ({ ...st.skillInfo(s.skillId), level: s.level, red: s.orderLevel ?? 0 }));
      const info = st.heroInfo(m.heros_id, skills.map((k) => k.name));
      return {
        heroId: m.heros_id,
        name: info.name,
        dbName: info.dbName,
        camp: info.camp,
        dbTroop: info.troop,
        dbStats: info.stats,
        slot: m.index, // 1..3
        position: formation.positions[m.index - 1] ?? null,
        troopType: m.basicArmsId,
        troopName: TROOP[m.basicArmsId] ?? String(m.basicArmsId),
        level: m.hero_lv,
        red: m.evolutionNum ?? 0,
        originTroops: m.origin_troop_num,
        endTroops: m.troop_num,
        endDead: m.dead_num,
        endWound: m.wound_num,
        skills,
      };
    });
  return {
    teamId: Number(raw.army_id),
    role,
    player: raw.avatar_data?.avatar_name ?? null,
    leaderId: raw.army_leader_id,
    formationId: raw.formationId,
    formationName: formation.name,
    positions: formation.positions,
    morale: raw.morale,
    heroes,
  };
}

function normEvent(e, st) {
  const f = e.fields ?? {};
  return { i: e.index, id: e.eventId, tab: e.tab, name: e.eventName, f, ints: e.intList };
}

export function loadBattle(battleId, entry, st = loadStatic()) {
  const raw = readJson(entry.file);
  const b = raw.battles[0];
  const meta = folderMeta(entry.folder, entry.ids)[battleId];
  if (!meta) throw new Error(`no metadata for ${battleId} in ${entry.folder}`);
  const bs = meta.battleSettlement;
  const sides = [normSide(bs.attacker, 'attacker', st), normSide(bs.defensive, 'defensive', st)];
  const events = b.events.map((e) => normEvent(e, st));
  // split: setup (before first BattleRound), rounds
  const rounds = [];
  const setup = [];
  let cur = null;
  for (const e of events) {
    if (e.name === 'BattleRound') {
      cur = { round: e.f.round, events: [] };
      rounds.push(cur);
    }
    (cur ? cur.events : setup).push(e);
  }
  const winner = String(bs.winer);
  const heroIndex = new Map();
  for (const s of sides) for (const h of s.heroes) heroIndex.set(`${s.teamId}_${h.heroId}`, { side: s, hero: h });
  return {
    id: String(battleId),
    folder: entry.folder,
    split: splitOf(battleId, entry.folder),
    timeStamp: meta.timeStamp,
    endRound: meta.endRound,
    drawNum: meta.drawNum,
    battleJobId: meta.battleJobId,
    result: winner === '0' ? 'draw' : winner === String(sides[0].teamId) ? 'attacker' : 'defensive',
    winnerTeamId: winner === '0' ? null : Number(winner),
    sides,
    heroIndex,
    setup,
    rounds,
    events,
    statistics: b.statistics,
    heroTotals: b.heroTotals,
    decodeSummary: raw.decodeSummary,
  };
}

let _all = null;
export function loadAll() {
  if (_all) return _all;
  const st = loadStatic();
  const files = listReportFiles();
  const byFolder = new Map();
  for (const [id, entry] of files) { if (!byFolder.has(entry.folder)) byFolder.set(entry.folder, []); byFolder.get(entry.folder).push(id); }
  const battles = [];
  for (const [id, entry] of files) battles.push(loadBattle(id, { ...entry, ids: byFolder.get(entry.folder) }, st));
  battles.sort((a, b) => (a.timeStamp - b.timeStamp) || a.id.localeCompare(b.id));
  // identity tables only (which id a name has in the reports); no battle outcome or value is read here
  const sc = new Map(), hc = new Map();
  for (const b of battles) for (const s of b.sides) for (const h of s.heroes) {
    for (const k of h.skills) { if (!sc.has(k.name)) sc.set(k.name, new Map()); sc.get(k.name).set(k.id, (sc.get(k.name).get(k.id) ?? 0) + 1); }
    if (h.dbName) { if (!hc.has(h.dbName)) hc.set(h.dbName, new Map()); hc.get(h.dbName).set(h.heroId, (hc.get(h.dbName).get(h.heroId) ?? 0) + 1); }
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  for (const [n, m] of sc) st.corpus.skillIds.set(n, top(m));
  for (const [n, m] of hc) { const id = top(m); st.corpus.heroIds.set(n, id); st.corpus.heroNames.set(n, st.heroName(id)); }
  _all = { battles, ...st };
  return _all;
}

// ---------- readable dump ----------
export function fmtEvent(e, b, st = loadStatic()) {
  const f = e.f;
  const side = (t) => (Number(t) === b.sides[0].teamId ? 'A' : Number(t) === b.sides[1].teamId ? 'D' : '?');
  const H = (t, h) => `${side(t)}:${st.heroName(h)}`;
  const S = (id) => (id === -10000 ? 'sys' : st.skillName(id));
  const pad = '  '.repeat(e.tab);
  let s;
  switch (e.name) {
    case 'BattleRound': s = `===== ROUND ${f.round} =====`; break;
    case 'BattleStartAct': s = `ACT ${H(f.teamId, f.heroId)}`; break;
    case 'SkillLaunch': case 'SkillLaunchFailed': case 'PrepareSkillInitiate': case 'SkillDoubleLaunch': case 'SkillInterrupted':
      s = `${e.name} ${H(f.teamId, f.heroId)} [${S(f.skillId)} ${f.skillId}]${e.name === 'SkillInterrupted' ? ' int=' + f.isInterrupted : ''}`; break;
    case 'NormalAttack': s = `NormalAttack ${H(f.teamId, f.heroId)} -> ${H(f.targetTeamId, f.targetHeroId)}`; break;
    case 'NormalAttackDouble': s = `NormalAttackDouble ${H(f.teamId, f.heroId)}`; break;
    case 'SoldierNumLossNormal': s = `LOSS-NORMAL ${H(f.teamId, f.heroId)} -${f.changeSoldierNum} =${f.resultSoldierNum} wound=${f.woundSoldierNum} by ${H(f.srcTeamId, f.srcHeroId)} oh=${f.overHeadInfoType}`; break;
    case 'SoldierNumLossByHeroSkill': s = `LOSS-SKILL ${H(f.teamId, f.targetHeroId)} -${f.changeSoldierNum} =${f.resultSoldierNum} wound=${f.woundSoldierNum} by ${H(f.team2Id, f.heroId)} [${S(f.skillId)} ${f.skillId}] oh=${f.overHeadInfoType}`; break;
    case 'SoldierNumLossByBuff': s = `LOSS-BUFF ${H(f.teamId, f.targetHeroId)} -${f.changeSoldierNum} =${f.resultSoldierNum} wound=${f.woundSoldierNum} by ${H(f.srcTeamId, f.heroId)} [${S(f.skillId)} ${f.skillId}] buff=${f.buffId} oh=${f.overHeadInfoType} exec=${H(f.damageSourceTeamId, f.damageSourceHeroId)}`; break;
    case 'RecoverHeroSoldierNum': s = `HEAL ${H(f.teamId, f.heroId)} +${f.changeSoldierNum} =${f.resultSoldierNum} wound=${f.woundSoldierNum} by ${H(f.srcTeamId, f.srcHeroId)} reason=${f.sourceReason} [${S(f.skillId)} ${f.skillId}] buff=${f.buffId}`; break;
    case 'BuffAdd': s = `BuffAdd ${H(f.teamId, f.heroId)} buff=${f.buffId} src=${H(f.srcTeamId, f.srcHeroId)} [${S(f.skillId)} ${f.skillId}]`; break;
    case 'BuffRefresh': s = `BuffRefresh ${H(f.teamId, f.heroId)} buff=${f.buffId} src=${H(f.srcTeamId, f.srcHeroId)}`; break;
    case 'BuffMerge': s = `BuffMerge ${H(f.teamId, f.heroId)} buff=${f.buffId} cur=${f.curNum}/${f.totalNum} show=${f.showType}`; break;
    case 'BuffGone': s = `BuffGone ${H(f.teamId, f.heroId)} buff=${f.buffId} dispel=${f.dispel}`; break;
    case 'DoTargetSkillTargetBuff': s = `DoBuff ${H(f.teamId, f.heroId)} [${S(f.skillId)} ${f.skillId}] buff=${f.buffId} src=${H(f.srcTeamId, f.srcHeroId)}`; break;
    case 'HeroPorpertyIncrease': case 'HeroPorpertyDecrease': case 'HeroPorpertySetIncrease': case 'HeroPorpertySetDecrease':
      s = `${e.name.replace('HeroPorperty', 'Prop')} ${H(f.teamId, f.heroId)} p${f.propertyId}${PROP[f.propertyId] ? '(' + PROP[f.propertyId] + ')' : ''} chg=${f.changePropertyValue} => ${f.resultPropertyValue}${f.maxValue != null ? ' max=' + f.maxValue : ''}`; break;
    case 'HeroPropertyUnChanged': s = `PropUnchanged ${H(f.teamId, f.heroId)} p${f.propertyId} = ${f.resultPropertyValue} type=${f.type} max=${f.maxValue}`; break;
    case 'BattleHeroSpeedReady': {
      const xs = []; for (let i = 0; i < e.ints.length; i += 2) xs.push(H(e.ints[i], e.ints[i + 1]));
      s = `SpeedReady ${xs.join(' > ')}`; break;
    }
    default: {
      const parts = Object.entries(f).map(([k, v]) => {
        if (/eroId$/.test(k)) return `${k}=${st.heroName(v)}`;
        if (k === 'skillId') return `skill=${S(v)}(${v})`;
        if (/eamId$|^team2Id$/.test(k)) return `${k}=${side(v)}`;
        return `${k}=${v}`;
      });
      s = `${e.name} ${parts.join(' ')}`;
    }
  }
  return `${String(e.i).padStart(5)} ${pad}${s}`;
}

export function dumpBattle(b, st = loadStatic()) {
  const lines = [];
  lines.push(`battle ${b.id} folder=${b.folder} result=${b.result} endRound=${b.endRound} split=${b.split}`);
  for (const s of b.sides) {
    lines.push(`${s.role === 'attacker' ? 'A' : 'D'} team=${s.teamId} ${s.player} formation=${s.formationName}(${s.formationId}) pos=${s.positions}`);
    for (const h of s.heroes) lines.push(`   slot${h.slot} pos${h.position} ${h.name}(${h.heroId}) ${h.troopName} db=${JSON.stringify(h.dbStats)} start=${h.originTroops} end=${h.endTroops} dead=${h.endDead} wound=${h.endWound} skills=${h.skills.map((k) => `${k.name}[${k.type ?? '?'} ${k.prob ?? '?'}]`).join(' / ')}`);
  }
  for (const e of b.events) lines.push(fmtEvent(e, b, st));
  return lines.join('\n');
}

function summary() {
  const { battles } = loadAll();
  const res = { attacker: 0, defensive: 0, draw: 0 };
  const splits = {};
  const skillUse = new Map();
  const troopCheck = new Map();
  for (const b of battles) {
    res[b.result]++;
    splits[b.split] = (splits[b.split] ?? 0) + 1;
    for (const s of b.sides) for (const h of s.heroes) {
      const k = `${h.troopType}:${h.dbTroop}`; troopCheck.set(k, (troopCheck.get(k) ?? 0) + 1);
      for (const k2 of h.skills) skillUse.set(k2.name, (skillUse.get(k2.name) ?? 0) + 1);
    }
  }
  console.log(`battles=${battles.length} splits=${JSON.stringify(splits)} results=${JSON.stringify(res)}`);
  console.log('basicArmsId:dbTroop counts', Object.fromEntries(troopCheck));
  const top = [...skillUse.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`distinct skills=${top.length}; top:`, top.slice(0, 40).map(([n, c]) => `${n}×${c}`).join(' '));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--dump');
  if (i >= 0) {
    const { battles } = loadAll();
    const b = battles.find((x) => x.id === process.argv[i + 1]);
    if (!b) { console.error('unknown battle'); process.exit(1); }
    console.log(dumpBattle(b));
  } else summary();
}
