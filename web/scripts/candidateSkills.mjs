export function heroSkills(db) {
  const signatures = new Set(Object.values(db.heroes).map(hero => hero.skill));
  return new Set(Object.keys(db.skills).filter(name => db.skills[name].shadow || signatures.has(name)));
}

export function candidateSkills(db) {
  const excluded = heroSkills(db);
  return new Set(Object.keys(db.skills).filter(name => db.skills[name].color === 'orange' && !excluded.has(name)));
}
