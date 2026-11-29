import fs from 'node:fs';
import path from 'node:path';
import { createSimulator, type LineupSpec, type SimDatabase } from '..';
import { ACCURACY, FORMATIONS, allocPoints } from '../meta';
import model from '../model.json';

const root = path.resolve(__dirname, '../../../..');
const database = JSON.parse(fs.readFileSync(path.join(root, 'web/public/game-data/database.json'), 'utf8')) as SimDatabase;
const simulator = createSimulator(database);

const spec: LineupSpec = {
  sides: [
    {
      formation: '雁形阵',
      heroes: [
        { name: '姜维', slot: 1, skills: ['胜敌益强', '惩前毖后'] },
        { name: '钟会', slot: 2, skills: ['指点乾坤', '蓄势待发'] },
        { name: '甄洛', slot: 3, skills: ['知人善任', '避其锐气'] },
      ],
    },
    {
      formation: '箕形阵',
      heroes: [
        { name: '貂蝉', slot: 1, skills: ['天下骁锐', '同舟共济'] },
        { name: '祝融', slot: 2, skills: ['锐不可当', '十面埋伏'] },
        { name: '朱儁', slot: 3, skills: ['运筹帷幄', '挫锐折锋'] },
      ],
    },
  ],
};

describe('battle simulator', () => {
  test('summarises a lineup: probabilities, six heroes, a sample battle', () => {
    const { summary, sample } = simulator.run(spec, { seeds: 40, seed: 7 });
    expect(summary.n).toBe(40);
    for (const chance of [summary.p, summary.calibrated]) {
      expect(chance.attacker + chance.defensive + chance.draw).toBeCloseTo(1, 6);
    }
    expect(summary.heroes.map((hero) => hero.name)).toEqual(['姜维', '钟会', '甄洛', '貂蝉', '祝融', '朱儁']);
    expect(summary.rounds).toBeGreaterThanOrEqual(1);
    expect(summary.rounds).toBeLessThanOrEqual(8);
    expect(summary.heroes[0].damage.mean).toBeGreaterThan(1000);
    expect(summary.bonds.map((bond) => bond.name)).toContain('三贤同殒');
    expect(sample.log.length).toBeGreaterThan(0);
    expect(sample.log.flatMap((round) => round.lines).some((line) => /^我方·\S+ 普通攻击 对方·/.test(line.text))).toBe(true);
  });

  test('is deterministic for a seed and varies with it', () => {
    const first = simulator.run(spec, { seeds: 20, seed: 3 }).summary;
    expect(simulator.run(spec, { seeds: 20, seed: 3 }).summary).toEqual(first);
    expect(simulator.run(spec, { seeds: 20, seed: 4 }).summary.heroes[0].damage.mean).not.toBe(first.heroes[0].damage.mean);
  });

  test('a stronger roster wins more: 红度 on one side raises its chance', () => {
    const boosted: LineupSpec = {
      sides: [spec.sides[0], { ...spec.sides[1], heroes: spec.sides[1].heroes.map((hero) => ({ ...hero, red: 5, skillRed: [3, 5, 5] })) }],
    };
    const base = simulator.run(spec, { seeds: 120 }).summary.p.defensive;
    expect(simulator.run(boosted, { seeds: 120 }).summary.p.defensive).toBeGreaterThan(base);
  });

  test('reports progress and names skills that are only parsed from the description', () => {
    const steps: number[] = [];
    const { summary } = simulator.run(
      { sides: [{ formation: '一字阵', heroes: [{ name: '姜维', slot: 1, skills: ['决水破敌'] }] }, { formation: '一字阵', heroes: [{ name: '貂蝉', slot: 2, skills: [] }] }] },
      { seeds: 40, onProgress: (done) => steps.push(done) }
    );
    expect(steps).toEqual([20, 40]);
    expect(summary.notes.generic).toContain('决水破敌');
    expect(summary.heroes).toHaveLength(2);
  });

  test('rejects names the database does not have', () => {
    const broken = (name: string, skill: string): LineupSpec => ({ sides: [{ formation: '一字阵', heroes: [{ name, slot: 1, skills: [skill] }] }, spec.sides[1]] });
    expect(() => simulator.run(broken('不存在的人', '胜敌益强'))).toThrow('未知武将');
    expect(() => simulator.run(broken('姜维', '不存在的战法'))).toThrow('未知战法');
    expect(() => simulator.run({ sides: [{ ...spec.sides[0], formation: '八卦阵' }, spec.sides[1]] })).toThrow('未知阵型');
  });

  test('formations and allocation points', () => {
    expect(FORMATIONS.map((formation) => formation.name)).toEqual(['一字阵', '箕形阵', '雁形阵', '鱼鳞阵', '锥形阵', '方圆阵', '钩行阵', '偃月阵']);
    expect(FORMATIONS.find((formation) => formation.name === '雁形阵')?.front).toEqual([false, true, true]);
    expect(allocPoints()).toBe(50);
    expect(allocPoints(5)).toBe(100);
  });

  test('every database skill has an id the fitted tables can be keyed by, and the accuracy figures are shares', () => {
    const ids = model.skillIds as Record<string, number>;
    expect(Object.keys(database.skills).filter((name) => !(name in ids))).toEqual([]);
    for (const value of [ACCURACY.winnerRight, ACCURACY.outcomeRight, ACCURACY.sideDamageInBand, ACCURACY.sideDamageMedianError]) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(1);
    }
  });

  test('model.json is the export of sim/fitted.json', () => {
    const fitted = JSON.parse(fs.readFileSync(path.join(root, 'sim/fitted.json'), 'utf8')) as { engine: unknown; calibration: unknown; props: Record<string, { mode: number; a: number; b: number }> };
    expect(model.engine).toEqual(fitted.engine);
    expect(model.calibration).toEqual(fitted.calibration);
    expect(Object.keys(model.props).sort()).toEqual(Object.keys(fitted.props).sort());
  });

  test('the shared engine files stay browser-safe', () => {
    for (const file of ['engine.mjs', 'formations.mjs', 'formulas.mjs', 'skills.mjs', 'lineup.mjs']) {
      expect(fs.readFileSync(path.join(root, 'web/src/sim', file), 'utf8')).not.toMatch(/from 'node:|process\.|require\(/);
    }
  });
});
