import { pinyin } from 'pinyin-pro';

// The pinyin transliteration of a given string never changes, so cache it
// module-wide. Without this, every keystroke re-transliterated the entire
// hero/skill list (and renderOption re-transliterated each visible row again).
const pinyinCache = new Map<string, string>();

export const toPinyin = (text: unknown): string => {
  const key = String(text ?? '');
  const cached = pinyinCache.get(key);
  if (cached !== undefined) return cached;

  let result: string;
  try {
    result = pinyin(key, { toneType: 'none', type: 'array' }).join('').toLowerCase();
  } catch {
    result = key.toLowerCase();
  }
  pinyinCache.set(key, result);
  return result;
};

/** Pinyin conversion and filtering. */
export const usePinyin = () => {
  /** Items whose name or pinyin contains the query. */
  const filterByPinyin = (items: string[], query: string): string[] => {
    if (!query) return [];
    const lowerQuery = query.toLowerCase().trim();
    return items.filter(
      (item) => item.toLowerCase().includes(lowerQuery) || toPinyin(item).includes(lowerQuery)
    );
  };

  return { toPinyin, filterByPinyin };
};
