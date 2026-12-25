import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const through = JSON.parse(fs.readFileSync(path.join(here, 'fitted.json'), 'utf8')).trainedThrough ?? '2026-12-20';
const first = '2099-01-01-first', later = '2099-02-01-next';
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};

function corpus(t, names = ['曹操', '关羽', '赵云', '张飞', '孙权', '吕布']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-reports-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(path.join(root, 'tools/direct-battle-import/catalog.json'), {
    formations: { 201: { name: '箕形阵', positions: [5, 6, 10] } },
    heroes: Object.fromEntries(names.map((name, i) => [i + 1, { name }])),
    skills: { 101901: { name: '勇冠贲育' } },
  });
  const report = (folder, id, { turn = 0, swap = false, draw = false, grade = 0, gap = 0, events = [] } = {}) => {
    const dir = path.join(root, 'reports', folder);
    const team = (army) => ({
      army_id: army, formationId: 201, avatar_data: { avatar_name: army === 1 ? 'A' : 'B' },
      army_member: [1, 2, 3].map((slot) => ({
        index: slot, heros_id: slot + 3 * (army - 1), basicArmsId: slot, enlighten: grade,
        skills: slot === 1 ? [{ skillId: 101901, orderLevel: grade, level: 10 }] : [],
        origin_troop_num: 10000 - 100 * turn + gap,
        troop_num: draw || army === 1 ? 10000 - 100 * (turn + 1) : 0,
      })),
    });
    const attacker = team(swap ? 2 : 1), defensive = team(swap ? 1 : 2);
    const settlement = { attacker, defensive, winer: draw ? 0 : 1 };
    const metaFile = path.join(dir, 'metadata.json');
    const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
    meta[id] = { timeStamp: Date.parse(folder.slice(0, 10)) / 1000, battleSettlement: settlement, endRound: draw ? 8 : 6 };
    write(metaFile, meta);
    const heroTotals = [attacker, defensive].flatMap((s) => s.army_member.map((m) => ({
      teamHeroKey: `${s.army_id}_${m.heros_id}`, totalDamage: s.army_id === 1 && !draw ? m.origin_troop_num + 50 : 150,
      totalHealing: 50,
    })));
    write(path.join(dir, 'details', id + '.json'), {
      battles: [{ heroTotals, events: events.map(([eventName, fields, tab], index) => ({ index, tab, eventName, fields })) }],
    });
    return { battleId: String(id) };
  };
  const index = (folder, chains) => write(path.join(root, 'reports', folder, 'matches.json'), chains.map((teams) => ({ opponent: 'B', chains: teams })));
  const run = (file, args, status = 0) => {
    const job = spawnSync(process.execPath, [file, ...args], { cwd: here, env: { ...process.env, SGMDTX_RESEARCH: root }, encoding: 'utf8' });
    assert.equal(job.status, status, job.stderr);
    return status ? job.stderr : JSON.parse(job.stdout);
  };
  const series = (extra = [], status) => run('series.mjs', ['--through', through, '--batch', first, '--seeds', '8', ...extra], status);
  return { root, report, index, run, series };
}

test('full series keep distinct opening and final totals when roles change between draws', (t) => {
  const { report, index, series } = corpus(t);
  const game = [
    [report(first, 101, { draw: true }), report(first, 102, { turn: 1, draw: true, swap: true }), report(first, 103, { turn: 2 })],
    [report(first, 104, { swap: true })],
    [report(first, 105)],
  ];
  const broken = [
    [report(first, 106, { draw: true }), report(first, 107, { turn: 1, gap: 1 })],
    [report(first, 108)], [report(first, 109)],
  ];
  index(first, [game, game, broken, [[report(first, 110)], [{ battleId: '111' }], [report(first, 112)]]]);
  const summary = series(['--season', '1']);
  assert.equal(summary.counts.incomplete, 2);
  assert.equal(summary.counts.repeated, 1);
  const result = summary.results['1/development'];
  assert.equal(result.segments, 5);
  assert.equal(result.teams.n, 3);
  assert.equal(result.teams.wins, 3);
  assert.equal(result.games.wins, 1);
  assert.equal(result.firstDraws.actual, 1);
  assert.equal(result.first.rounds.actual, 20);
  assert.equal(result.final.rounds.actual, 34);
  assert.equal(result.first.healing.actual, 900);
  assert.equal(result.final.healing.actual, 1500);
  assert.equal(result.final.troops.actual, 88500);
  assert.equal(result.final.bonuses, null);
  assert.equal(result.teams.accuracyCluster95, null);
  assert.deepEqual(series(['--season', '1']), summary);
  assert.match(series(['--seeds', '0'], 1), /Usage/);
  assert.match(series(['--season', '0'], 1), /Usage/);
  assert.match(series(['--test-from', '2099-02-31'], 1), /Usage/);
  assert.match(series(['--test-from', through], 1), /Usage/);
  assert.match(series(['--offset', '0.1'], 1), /Usage/);
  assert.match(series(['--input', 'unknown'], 1), /Usage/);
});

test('action bonuses follow the acting hero across draws and separate reductions from vulnerability', (t) => {
  const { report, index, series } = corpus(t);
  const actor = { teamId: 1, heroId: 1 };
  const start = ['BattleStartAct', actor, 1];
  const change = (propertyId, amount) => [
    amount > 0 ? 'HeroPorpertySetIncrease' : 'HeroPorpertySetDecrease',
    { ...actor, propertyId, changePropertyValue: Math.abs(amount), resultPropertyValue: amount }, 1,
  ];
  const one = report(first, 101, { draw: true, events: [
    change(10, 1000), change(14, -800), change(15, 500),
    ['BattleRound', { round: 1 }, 0], start,
    ['BattleStartAct', { teamId: 1, heroId: 2 }, 1],
  ] });
  const two = report(first, 102, { turn: 1, swap: true, events: [
    change(10, 2000), ['BattleRound', { round: 1 }, 0], start,
  ] });
  index(first, [[[one, two], [report(first, 103)], [report(first, 104)]]]);
  const result = series(['--season', '1']).results['1/development'];
  const { dealt, reduction, sides } = result.first.bonuses;
  assert.equal(sides, 1);
  assert.equal(dealt.all.actualPct, 5);
  assert.equal(reduction.physical.actualPct, 4);
  assert.equal(reduction.magic.actualPct, -2.5);
  assert.ok(Math.abs(result.final.bonuses.dealt.all.actualPct - 10) < 1e-8);
  assert.ok(Number.isFinite(result.final.bonuses.dealt.all.maePoints));
});

test('a repeated team links three-team games and the whole best-of series across the date boundary', (t) => {
  const { root, report, index, series } = corpus(t);
  index(first, [[[report(first, 201)], [report(first, 202)], [report(first, 203)]]]);
  const game = (id, grades) => ({
    teams: grades.map((grade, i) => ({ battleIds: [report(later, id + i, { grade, swap: true }).battleId] })),
  });
  const record = (...games) => ({ players: [{ name: 'A' }, { name: 'B' }], games });
  write(path.join(root, 'reports', later, 'manifest.json'), {
    season: 1, records: [record(game(301, [0, 1, 1]), game(304, [2, 2, 2])), record(game(307, [3, 3, 3]))],
  });
  const summary = series(['--season', '1', '--batch', later, '--test-from', '2099-02-01']);
  assert.equal(summary.results['1/development'].groups, 1);
  assert.equal(summary.results['1/development'].games.n, 3);
  assert.equal(summary.counts.linkedToDevelopment, 2);
  assert.equal(summary.results['1/test'].games.n, 1);
  assert.equal(summary.results['1/test'].teams.wins, 3);
  assert.equal(summary.results['1/test'].teams.brierCluster95, null);
  assert.match(series(['--batch', later, '--season', '2'], 1), /Season mismatch/);
});

test('season rules apply to inferred and default attributes without changing the match data', (t) => {
  const { report, index, series } = corpus(t, ['刘备', '关羽', '赵云', '张飞', '孙权', '吕布']);
  const events = [
    ['BattleCountryBuff', { teamId: 1, countryP: 100 }, 1],
    ['BattleRound', { round: 1 }, 0],
  ];
  index(first, [[201, 202, 203].map((id) => [report(first, id, { events })])]);
  for (const input of ['opening', 'defaults']) {
    const read = (season) => series(['--season', season, '--input', input]).results[season + '/development'].first.damage;
    const early = read('1'), second = read('2'), third = read('3');
    assert.deepEqual(early, second);
    assert.equal(early.actual, third.actual);
    assert.notEqual(early.predicted, third.predicted, input);
  }
});

test('training overlap removes every linked match but not the other configurations', (t) => {
  const { report, index, series } = corpus(t);
  report('2026-12-17-fit', 501);
  index(first, [
    [[report(first, 601)], [report(first, 602, { grade: 1 })], [report(first, 603, { grade: 1 })]],
    [[report(first, 604, { grade: 1 })], [report(first, 605, { grade: 2 })], [report(first, 606, { grade: 2 })]],
    [[report(first, 607, { grade: 3 })], [report(first, 608, { grade: 3 })], [report(first, 609, { grade: 3 })]],
  ]);
  const summary = series(['--season', '1', '--input', 'defaults']);
  assert.equal(summary.counts.train, 1);
  assert.equal(summary.counts.trainingOverlap, 2);
  assert.equal(summary.results['1/development'].teams.n, 3);
});

test('process diagnostics leave unobserved choices unknown and compute losses independently', (t) => {
  const { report, run } = corpus(t);
  const actor = { teamId: 1, heroId: 1 };
  for (let id = 501; id <= 510; id++) report(first, id, { events: [
    ['BattleRound', { round: 1 }, 0],
    ['BattleStartAct', actor, 1],
    ['SkillLaunchFailed', { ...actor, skillId: 101901 }, 2],
    ['NormalAttack', { ...actor, targetTeamId: 2, targetHeroId: 4 }, 2],
    ['SoldierNumLossNormal', { teamId: 2, heroId: 4, srcTeamId: 1, srcHeroId: 1, changeSoldierNum: 999999, overHeadInfoType: 0 }, 3],
  ] });
  const output = run('process.mjs', ['--from', '2099-01-01', '--through', '2099-01-01', '--details']);
  assert.equal(output.battles, 8);
  assert.equal(output.decisions.launch.observed, output.battles);
  assert.equal(output.decisions.normalTarget.observed, output.battles);
  assert.ok(output.decisions.launch.unknown > 0);
  assert.equal(output.matched.loss.n, output.battles);
  assert.equal(output.matched.loss.within5 ?? 0, 0);
  assert.equal(output.observed.普攻.damage, output.battles * 999999);
  assert.ok(output.computed.普攻.damage < output.observed.普攻.damage);
  assert.equal(output.details.length, output.battles);
  assert.match(run('process.mjs', ['--seed', 'bad'], 1), /Usage/);
  assert.match(run('refit.mjs', ['--through', '2098-12-30', '--check'], 1), /No reports/);
});

test('same-day reserved batches stay out of fitting, calibration and attribute lookup', (t) => {
  const { root, report, index } = corpus(t);
  const training = '2099-01-01-training';
  const today = training.slice(0, 10);
  report(training, 501);
  report(later, 502, { grade: 3 });
  index(first, [[[report(first, 701, { grade: 1 })], [report(first, 702, { grade: 1 })], [report(first, 703, { grade: 2 })]]]);
  const batch = path.join(root, 'reports', first);
  fs.mkdirSync(path.join(batch, 'raw'));
  fs.renameSync(path.join(batch, 'metadata.json'), path.join(batch, 'raw', '1.json'));
  const sim = path.join(root, 'sim');
  fs.cpSync(here, sim, { recursive: true });
  fs.mkdirSync(path.join(root, 'web/public/game-data'), { recursive: true });
  const database = 'web/public/game-data/database.json';
  fs.copyFileSync(path.join(here, '..', database), path.join(root, database));
  const command = (args, status = 0) => {
    const job = spawnSync(process.execPath, args, { cwd: sim, env: { ...process.env, SGMDTX_RESEARCH: root }, encoding: 'utf8' });
    assert.equal(job.status, status, job.stderr);
    return status ? job.stderr : job.stdout;
  };
  const fit = ['refit.mjs', '--through', today];
  assert.match(command(fit), /1 training report,/);
  const fitted = JSON.parse(fs.readFileSync(path.join(sim, 'fitted.json'), 'utf8'));
  assert.equal(fitted.trainingSet.reports, 1);
  assert.equal(fitted.calibration.n, 1);
  assert.equal(fitted.trainedThrough, today);
  assert.equal(fitted.training.勇冠贲育, 1);
  const series = ['series.mjs', '--season', '1', '--seeds', '4', '--batch', first];
  assert.match(command(series, 1), /after the training cutoff/);
  const result = JSON.parse(command([...series, '--reserved', '--stats-through', '2098-12-31']));
  assert.equal(result.results['1/test'].teams.n, 3);
  assert.equal(result.counts.reference, 0);
  assert.match(command([...series, '--reserved', '--test-from', '2099-02-01'], 1), /Usage/);
  assert.match(command([...series, '--stats-through', '2099-02-01'], 1), /Usage/);
  assert.match(command([...series, '--reserved', '--batch', training], 1), /unmerged batches/);
  command([...fit, '--check']);
  report(training, 503);
  assert.match(command([...series, '--reserved'], 1), /same training reports/);
  assert.match(command([...fit, '--check'], 1), /differs from this fit/);
});
