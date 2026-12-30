import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasReports, loadAll, loadDatabase } from './load.mjs';
import { loadEngineModel, loadModel } from './model.mjs';
import { engineData, lineupFromBattle, simulate } from './lineup.mjs';
import { replayBattle, chainedReplay } from './replay.mjs';
import { battleReport, buildLineup, parseSide, simulateMany, sampleBattle, skillNotes } from './engine/lineup.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_DIR = path.join(HERE, 'engine');
const side = (formation, ...heroes) => ({ formation, heroes: heroes.map(([name, ...skills]) => ({ name, skills })) });
const SPEC = {
  sides: [
    side('雁形阵', ['姜维', '胜敌益强', '惩前毖后'], ['钟会', '指点乾坤', '蓄势待发'], ['甄洛', '知人善任', '避其锐气']),
    side('箕形阵', ['貂蝉', '天下骁锐', '同舟共济'], ['祝融', '锐不可当', '十面埋伏'], ['朱儁', '运筹帷幄', '挫锐折锋']),
  ],
};
const S19 = {
  sides: [
    side('箕形阵', ['张辽2', '战而弥勇', '势如破竹'], ['吕玲绮', '威名显赫', '破阵驰围'], ['诸葛亮2', '雾笼山河', '奇正相生']),
    SPEC.sides[1],
  ],
};
const model = loadEngineModel();
const data = engineData(model);
const build = (spec) => buildLineup(spec, loadDatabase(), { skillId: data.skillId });

test('the engine directory does not depend on Node', () => {
  const files = fs.readdirSync(ENGINE_DIR).filter((name) => name.endsWith('.mjs'));
  assert.deepEqual(files.sort(), ['engine.mjs', 'formations.mjs', 'formulas.mjs', 'lineup.mjs', 'skills.mjs']);
  for (const name of files) assert.doesNotMatch(fs.readFileSync(path.join(ENGINE_DIR, name), 'utf8'), /from 'node:|process\.|require\(/, name);
});

test('a lineup typed by name gives the same result for the same seed', () => {
  const lineup = build(SPEC);
  const run = (seed) => simulateMany(lineup, { seeds: 20, seed, model, data, constants: model.C });
  const first = run(3);
  assert.deepEqual(run(3), first);
  assert.notDeepEqual(run(4).heroes.map((hero) => hero.damage.mean), first.heroes.map((hero) => hero.damage.mean));
  assert.equal(first.n, 20);
  assert.ok(Math.abs(first.p.attacker + first.p.defensive + first.p.draw - 1) < 1e-9);
  assert.deepEqual(first.heroes.map((hero) => hero.name), ['姜维', '钟会', '甄洛', '貂蝉', '祝融', '朱儁']);
  assert.ok(first.rounds >= 1 && first.rounds <= 8);
  assert.ok(first.heroes[0].damage.mean > 1000);
  assert.ok(sampleBattle(lineup, { seed: 3, model, data, constants: model.C }).log.length > 0);
});

for (const [cards, spec] of [['earlier cards', SPEC], ['the S19 cards', S19]]) test(`a battle report with ${cards} adds up: troops follow its lines and dead troops are what is neither left nor wounded`, () => {
  const lineup = build(spec);
  for (const seed of [1, 2, 3, 4, 5]) {
    const report = battleReport(lineup, { seed, model, data, constants: model.C });
    assert.ok(report.rounds >= 1 && report.rounds <= 8);
    assert.deepEqual(report.log.map((round) => round.round), [...Array(report.rounds + 1).keys()]);
    const lines = report.log.flatMap((round) => round.turns.flatMap((turn) => turn.lines));
    report.sides.forEach((side, s) => side.heroes.forEach((hero, slot) => {
      const own = lines.filter((line) => line.target?.side === s && line.target.slot === slot && line.left != null);
      const lost = own.filter((line) => line.kind === 'loss').reduce((total, line) => total + line.amount, 0);
      const healed = own.filter((line) => line.kind === 'heal').reduce((total, line) => total + line.amount, 0);
      assert.equal(own.at(-1)?.left ?? hero.start, hero.troops);
      assert.equal(hero.start - lost + healed, hero.troops);
      assert.equal(hero.dead, hero.start - hero.troops - hero.wounded);
      assert.equal(hero.skillDamage + hero.normalDamage, hero.damage);
      assert.equal(hero.skills[0].name, lineup.sides[s].heroes[slot].skills[0].name);
    }));
    const dealt = lines.filter((line) => line.kind === 'loss' && line.actor && line.actor.side !== line.target.side);
    report.sides.forEach((side, s) => assert.equal(
      dealt.filter((line) => line.actor.side === s).reduce((total, line) => total + line.amount, 0),
      side.heroes.reduce((total, hero) => total + hero.damage, 0),
    ));
    const wiped = report.sides.some((side) => side.heroes.every((hero) => hero.troops === 0));
    assert.ok(report.log.slice(1).every((round) => round.turns.some((turn) => turn.actor) || (wiped && round.round === report.rounds)));
    const known = new Set(lineup.sides.flatMap((side) => side.heroes.flatMap((hero) => hero.skills.map((skill) => skill.name))));
    for (const turn of report.log.flatMap((round) => round.turns)) {
      let cause = null;
      for (const line of turn.lines) {
        if (['launch', 'prepare', 'effect'].includes(line.kind)) {
          assert.ok(line.actor && line.skill, line.kind);
          cause = line;
        }
        if ((line.kind === 'loss' || line.kind === 'heal') && known.has(line.skill)) {
          assert.equal(cause?.skill, line.skill);
          if (cause.kind === 'effect') assert.equal(line.indent, cause.indent + 1);
        }
      }
    }
    assert.ok(lines.some((line) => line.kind === 'effect'));
  }
});

test('the S19 skills act in battles typed by name', () => {
  const lineup = build(S19);
  assert.deepEqual(skillNotes(lineup), { none: [], generic: [] });
  const seen = new Set();
  for (const seed of [1, 2, 3, 4, 5]) {
    const report = battleReport(lineup, { seed, model, data, constants: model.C });
    for (const line of report.log.flatMap((round) => round.turns.flatMap((turn) => turn.lines))) if (line.skill) seen.add(`${line.kind} ${line.skill}`);
  }
  for (const effect of ['launch 雁门逐猎', 'loss 雁门逐猎', 'loss 红缨破阵', 'heal 红缨破阵', 'heal 雾笼山河', 'launch 战而弥勇', 'heal 战而弥勇']) assert.ok(seen.has(effect), effect);
});

test('lineups by name: 红度 adds allocation points, unknown names are rejected', () => {
  const stats = (red) => build({ sides: [side('一字阵', ['姜维']), side('一字阵', ['貂蝉'])].map((s, i) => (i ? s : { ...s, heroes: [{ ...s.heroes[0], red }] })) }).sides[0].heroes[0].stats;
  assert.equal(Math.max(...stats(5)) - Math.max(...stats(0)), 50);
  assert.deepEqual([parseSide('姜维*2^3:', '一字阵').heroes[0]].map((h) => [h.red, h.grade, build({ sides: [{ formation: '一字阵', heroes: [h] }, SPEC.sides[1]] }).sides[0].heroes[0].skills[0].red]), [[2, 3, 3]]);
  assert.throws(() => build({ sides: [side('一字阵', ['不存在的人']), SPEC.sides[1]] }), /未知武将/);
  assert.throws(() => build({ sides: [side('一字阵', ['姜维', '不存在的战法']), SPEC.sides[1]] }), /未知战法/);
  assert.throws(() => build({ sides: [side('八卦阵', ['姜维']), SPEC.sides[1]] }), /未知阵型/);
});

test('a captured report replays and simulates', { skip: hasReports() ? false : 'captured reports not found: set SGMDTX_RESEARCH' }, () => {
  const { battles } = loadAll();
  const full = loadModel();
  const battle = battles[0];
  const { recs } = replayBattle(battle, full);
  const damage = recs.filter((rec) => rec.check === 'damage');
  assert.ok(damage.length > 0);
  for (const rec of recs) if (rec.pred != null) assert.ok(Number.isFinite(rec.pred), `event ${rec.i}`);
  assert.equal(chainedReplay(battle, full).heroes.length, battle.sides.reduce((count, s) => count + s.heroes.length, 0));
  const result = simulate(lineupFromBattle(battle, full), { seed: 1, constants: full.C, model: full });
  assert.ok(['attacker', 'defensive', 'draw'].includes(result.winner));
});

test('two configurations of a team are compared against the captured teams', { skip: hasReports() ? false : 'captured reports not found: set SGMDTX_RESEARCH' }, () => {
  const heroes = '姜维:胜敌益强,惩前毖后; 钟会:指点乾坤,蓄势待发; 甄洛:知人善任,避其锐气';
  const output = path.join(os.tmpdir(), `versus-${process.pid}.json`);
  const printed = execFileSync(process.execPath, [path.join(HERE, 'versus.mjs'), '--team', `雁形|雁形阵|${heroes}`, '--team', `箕形|箕形阵|${heroes}`, '--seeds', '2', '--json', output], { encoding: 'utf8' });
  const result = JSON.parse(fs.readFileSync(output, 'utf8'));
  fs.rmSync(output);
  assert.match(printed, /雁形 minus 箕形/);
  assert.deepEqual(result.teams.map((team) => team.label), ['雁形', '箕形']);
  assert.ok(result.opponents.length > 10);
  for (const team of result.teams) {
    assert.equal(team.perOpponent.length, result.opponents.length);
    assert.ok(Math.abs(team.win + team.draw + team.loss - 1) < 1e-9);
  }
});
