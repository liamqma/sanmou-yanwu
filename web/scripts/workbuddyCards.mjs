import { pinyin } from 'pinyin-pro';

export function searchDictionary(names) {
  const readings = new Map();
  const endings = new Map();
  for (const name of names) {
    const sounds = pinyin(name, { toneType: 'none', type: 'array' });
    Array.from(name).forEach((char, i) => {
      if (/\d/.test(char)) return;
      const sound = sounds[i].replaceAll('ü', 'v');
      if (readings.has(char)) {
        if (readings.get(char) !== sound) throw new Error('多音字需按卡名区分：' + name);
        return;
      }
      readings.set(char, sound);
      const [, initial, ending] = sound.match(/^([bpmfdtnlgkhjqxzcsryw]h?)?([a-z]+)$/);
      if (!endings.has(ending)) endings.set(ending, new Map());
      const group = endings.get(ending);
      group.set(initial, (group.get(initial) || '') + char);
    });
  }
  return Array.from(endings, ([ending, group]) => ending.toUpperCase() +
    Array.from(group, ([initial, chars]) => (initial || '-') + chars).join('')).join('');
}

export const seasonLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function seasonCards(names, catalog) {
  return names.map(name => {
    const { season } = catalog[name];
    if (/[a-z]/i.test(name) || !Number.isInteger(season) || !seasonLetters[season - 1]) {
      throw new Error('无法编码卡牌赛季：' + name);
    }
    return name + seasonLetters[season - 1];
  }).join('');
}
