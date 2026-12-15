export function unpackDraft(input) {
  if (typeof input.draft !== 'string') return input;
  const [heroes, skills, support, extra, ...groups] = input.draft.split('/').map(s => s ? s.split(' ') : []);
  if (support.length > 1 || groups.length !== (input.round === 11 ? 3 : 6)) throw Error('选牌数据不完整');
  return {
    ...input, heroes, skills, support: { hero: support[0] || '', skills: extra },
    locks: groups.slice(0, 3), options: groups.slice(3),
  };
}
