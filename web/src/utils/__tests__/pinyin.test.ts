import { filterByPinyin, toPinyin } from '../pinyin';

describe('toPinyin', () => {
  test('transliterates Chinese to lowercase pinyin', () => {
    expect(toPinyin('孙权')).toBe('sunquan');
    expect(toPinyin('诸葛亮')).toBe('zhugeliang');
  });

  test('is stable/cached across repeated calls (same result each time)', () => {
    const a = toPinyin('陆逊');
    const b = toPinyin('陆逊');
    expect(a).toBe(b);
    expect(a).toBe('luxun');
  });

  test('handles non-Chinese and empty input gracefully', () => {
    expect(toPinyin('ABC')).toBe('abc');
    expect(toPinyin('')).toBe('');
    expect(toPinyin(null)).toBe('');
  });
});

describe('filterByPinyin', () => {
  const items = ['孙权', '陆逊', '诸葛亮', '关羽', '甘宁', '孙尚香'];

  test('returns [] for an empty query', () => {
    expect(filterByPinyin(items, '')).toEqual([]);
    expect(filterByPinyin(items, '  ')).toEqual([]);
  });

  test('matches by Chinese substring', () => {
    expect(filterByPinyin(items, '孙权')).toEqual(['孙权']);
    expect(filterByPinyin(items, '葛')).toEqual(['诸葛亮']);
  });

  test('matches by pinyin prefix', () => {
    expect(filterByPinyin(items, 'sunq')).toEqual(['孙权']);
    expect(filterByPinyin(items, 'zhuge')).toEqual(['诸葛亮']);
  });

  test('matches by the first letter of each syllable', () => {
    expect(filterByPinyin(items, 'gy')).toEqual(['关羽']);
    expect(filterByPinyin(items, 'zgl')).toEqual(['诸葛亮']);
    expect(filterByPinyin(items, 'SQ')).toEqual(['孙权']);
  });

  test('lists items that start with the query before other matches, in the given order', () => {
    // 孙权 and 孙尚香 start with "sun"; nothing else contains it.
    expect(filterByPinyin(items, 'sun')).toEqual(['孙权', '孙尚香']);
    // 关羽 and 甘宁 start with "g"; 诸葛亮 and 孙尚香 only contain it.
    expect(filterByPinyin(items, 'g')).toEqual(['关羽', '甘宁', '诸葛亮', '孙尚香']);
  });
});
