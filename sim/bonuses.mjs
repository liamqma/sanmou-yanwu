import { PROP as P } from './engine/formulas.mjs';

const dealt = [P.DMG_DEALT, P.PHYS_DEALT, P.MAG_DEALT];
const taken = [P.DMG_TAKEN, P.PHYS_TAKEN, P.MAG_TAKEN];

export class ActionBonuses {
  actions = 0;
  dealt = [0, 0, 0];
  reduction = [0, 0, 0];

  record(prop) {
    this.actions++;
    for (let i = 0; i < 3; i++) {
      this.dealt[i] += prop(dealt[i]);
      this.reduction[i] -= prop(taken[i]);
    }
  }

  mean() {
    if (!this.actions) return null;
    const average = (n) => n / this.actions;
    return { dealt: this.dealt.map(average), reduction: this.reduction.map(average) };
  }
}
