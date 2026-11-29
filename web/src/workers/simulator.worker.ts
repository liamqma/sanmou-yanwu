import { createSimulator, type LineupSpec, type SimDatabase, type SimOutput, type Simulator } from '../sim';

export interface SimulatorRequest {
  id: number;
  spec: LineupSpec;
  seeds: number;
  seed: number;
}
export type SimulatorResponse =
  | { id: number; progress: number }
  | { id: number; output: SimOutput }
  | { id: number; error: string };

const scope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<SimulatorRequest>) => void) => void;
  postMessage: (message: SimulatorResponse) => void;
};

let simulator: Promise<Simulator> | null = null;

const load = (): Promise<Simulator> => {
  simulator ??= (async () => {
    const response = await fetch('/game-data/database.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`游戏数据加载失败（HTTP ${response.status}）`);
    return createSimulator((await response.json()) as SimDatabase);
  })();
  simulator.catch(() => {
    simulator = null;
  });
  return simulator;
};

scope.addEventListener('message', ({ data }) => {
  const { id, spec, seeds, seed } = data;
  void load()
    .then((sim) => {
      const output = sim.run(spec, {
        seeds,
        seed,
        onProgress: (done, total) => scope.postMessage({ id, progress: done / total }),
      });
      scope.postMessage({ id, output });
    })
    .catch((error: unknown) => {
      scope.postMessage({ id, error: error instanceof Error ? error.message : '模拟失败' });
    });
});
