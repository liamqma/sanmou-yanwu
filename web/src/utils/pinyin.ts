import { pinyin } from 'pinyin-pro';

interface Keys {
  full: string;
  loose: string;
  initials: string;
}

const cache = new Map<string, Keys>();

const keys = (text: unknown): Keys => {
  const key = String(text ?? '');
  const cached = cache.get(key);
  if (cached) return cached;

  let result: Keys;
  try {
    const syllables = pinyin(key, { toneType: 'none', type: 'array', v: true }).map((syllable) => syllable.toLowerCase());
    result = {
      full: syllables.join(''),
      loose: syllables.map((syllable) => syllable.replace(/^([ln])ve$/, '$1ue')).join(''),
      initials: syllables.map((syllable) => syllable[0] ?? '').join(''),
    };
  } catch {
    result = { full: key.toLowerCase(), loose: key.toLowerCase(), initials: '' };
  }
  cache.set(key, result);
  return result;
};

export const toPinyin = (text: unknown): string => keys(text).full;

export const filterByPinyin = (items: string[], query: string, display: (item: string) => string): string[] => {
  const wanted = query.toLowerCase().trim().replace(/ü/g, 'v');
  if (!wanted) return [];

  const starts: string[] = [];
  const contains: string[] = [];
  for (const item of items) {
    const name = display(item).toLowerCase();
    const { full, loose, initials } = keys(name);
    if (name.startsWith(wanted) || item.startsWith(wanted) || full.startsWith(wanted) || loose.startsWith(wanted) || initials.startsWith(wanted)) {
      starts.push(item);
    } else if (name.includes(wanted) || item.includes(wanted) || full.includes(wanted) || loose.includes(wanted)) {
      contains.push(item);
    }
  }
  return [...starts, ...contains];
};
