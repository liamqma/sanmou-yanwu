export const latestSeason = ({ heroes, skills }) =>
  [...Object.values(heroes), ...Object.values(skills)].reduce(
    (latest, card) => Number.isInteger(card.season) ? Math.max(latest, card.season) : latest,
    1
  );
