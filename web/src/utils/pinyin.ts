import { pinyin } from 'pinyin-pro';

interface Keys {
  full: string;
  initials: string;
}

const cache = new Map<string, Keys>();

const keys = (text: unknown): Keys => {
  const key = String(text ?? '');
  const cached = cache.get(key);
  if (cached) return cached;

  let result: Keys;
  try {
    const syllables = pinyin(key, { toneType: 'none', type: 'array' });
    result = {
      full: syllables.join('').toLowerCase(),
      initials: syllables.map((syllable) => syllable[0] ?? '').join('').toLowerCase(),
    };
  } catch {
    result = { full: key.toLowerCase(), initials: '' };
  }
  cache.set(key, result);
  return result;
};

export const toPinyin = (text: unknown): string => keys(text).full;

export const filterByPinyin = (items: string[], query: string): string[] => {
  const wanted = query.toLowerCase().trim();
  if (!wanted) return [];

  const starts: string[] = [];
  const contains: string[] = [];
  for (const item of items) {
    const name = item.toLowerCase();
    const { full, initials } = keys(item);
    if (name.startsWith(wanted) || full.startsWith(wanted) || initials.startsWith(wanted)) {
      starts.push(item);
    } else if (name.includes(wanted) || full.includes(wanted)) {
      contains.push(item);
    }
  }
  return [...starts, ...contains];
};
