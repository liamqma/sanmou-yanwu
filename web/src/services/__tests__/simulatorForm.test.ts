import {
  HERO_OPTIONS,
  SIMULATOR_STORAGE_KEY,
  SKILL_OPTIONS,
  emptyForm,
  exampleForm,
  formError,
  loadForm,
  saveForm,
  storedTeams,
  toSpec,
} from '../simulatorForm';
import { TEAM_BUILDER_STORAGE_KEY } from '../../utils/storage';

describe('simulator form', () => {
  beforeEach(() => localStorage.clear());

  test('the example is valid and maps to a spec with slots', () => {
    const form = exampleForm();
    expect(formError(form)).toBeNull();
    const spec = toSpec(form);
    expect(spec.sides[0].formation).toBe('雁形阵');
    expect(spec.sides[0].heroes.map((hero) => [hero.name, hero.slot, hero.skills])).toEqual([
      ['姜维', 1, ['胜敌益强', '惩前毖后']],
      ['钟会', 2, ['指点乾坤', '蓄势待发']],
      ['甄洛', 3, ['知人善任', '避其锐气']],
    ]);
  });

  test('empty slots keep the position of the heroes that are set', () => {
    const form = emptyForm();
    form[0].heroes[2] = { ...form[0].heroes[2], hero: '姜维', skills: [null, '胜敌益强'], skillRed: [1, 2, 3] };
    form[1].heroes[0] = { ...form[1].heroes[0], hero: '貂蝉', troop: '弓', alloc: 'zl', red: 2 };
    const spec = toSpec(form);
    expect(spec.sides[0].heroes).toEqual([{ name: '姜维', slot: 3, skills: ['胜敌益强'], red: 0, skillRed: [1, 3] }]);
    expect(spec.sides[1].heroes).toEqual([{ name: '貂蝉', slot: 1, skills: [], troop: '弓', alloc: 'zl', red: 2, skillRed: [0] }]);
  });

  test('says what is missing or duplicated', () => {
    const form = emptyForm();
    expect(formError(form)).toBe('我方至少需要一名武将');
    form[0].heroes[0].hero = '姜维';
    expect(formError(form)).toBe('对方至少需要一名武将');
    form[1].heroes[0].hero = '貂蝉';
    form[1].heroes[1].hero = '貂蝉';
    expect(formError(form)).toBe('对方有重复的武将');
    form[1].heroes[1].hero = '朱儁';
    form[1].heroes[0].skills = ['同舟共济', null];
    form[1].heroes[1].skills = [null, '同舟共济'];
    expect(formError(form)).toBe('对方有重复的战法');
    form[1].heroes[1].skills = [null, null];
    form[0].heroes[0].skills = ['九伐中原', null];
    expect(formError(form)).toBe('姜维不能再携带自带战法');
  });

  test('option lists: every hero, and carried skills without signature skills', () => {
    expect(HERO_OPTIONS).toContain('姜维');
    expect(SKILL_OPTIONS).toContain('胜敌益强');
    expect(SKILL_OPTIONS).not.toContain('九伐中原');
  });

  test('the draft survives a reload and a damaged store is ignored', () => {
    expect(loadForm()).toBeNull();
    saveForm(exampleForm());
    expect(loadForm()).toEqual(exampleForm());
    localStorage.setItem(SIMULATOR_STORAGE_KEY, '{"version":1,"form":[1,2]}');
    expect(loadForm()).toBeNull();
  });

  test('reads the teams of 队伍编排 that hold a hero', () => {
    expect(storedTeams()).toEqual([]);
    const slot = (hero: string | null, skills: [string | null, string | null] = [null, null]) => ({ hero, skills });
    localStorage.setItem(
      TEAM_BUILDER_STORAGE_KEY,
      JSON.stringify({ layout: [[slot('姜维', ['胜敌益强', null]), slot(null), slot('钟会')], [slot(null), slot(null), slot(null)], [slot('貂蝉'), slot(null), slot(null)]] })
    );
    const teams = storedTeams();
    expect(teams.map((team) => team.index)).toEqual([0, 2]);
    expect(teams[0].heroes.map((hero) => [hero.hero, hero.skills])).toEqual([['姜维', ['胜敌益强', null]], [null, [null, null]], ['钟会', [null, null]]]);
  });
});
