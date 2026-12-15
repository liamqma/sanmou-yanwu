export function candidateSkills(db) {
  const signatures = new Set(Object.values(db.heroes).map(hero => hero.skill));
  return new Set(Object.keys(db.skills).filter(name => {
    const skill = db.skills[name];
    return skill.color === 'orange' && !skill.shadow && !signatures.has(name);
  }));
}
