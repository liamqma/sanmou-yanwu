export interface BonusMeans {
  dealt: number[];
  reduction: number[];
}

export class ActionBonuses {
  record(prop: (id: number) => number): void;
  mean(): BonusMeans | null;
}
