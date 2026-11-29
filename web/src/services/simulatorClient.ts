import type { LineupSpec, SimOutput } from '../sim';
import { DEFAULT_SEEDS } from '../sim/meta';
import type { SimulatorRequest, SimulatorResponse } from '../workers/simulator.worker';

interface Pending {
  resolve: (output: SimOutput) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: number) => void;
}

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();

const failAll = (error: Error): void => {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
  worker?.terminate();
  worker = null;
};

const getWorker = (): Worker => {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/simulator.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<SimulatorResponse>) => {
    const request = pending.get(data.id);
    if (!request) return;
    if ('progress' in data) {
      request.onProgress?.(data.progress);
      return;
    }
    pending.delete(data.id);
    if ('output' in data) request.resolve(data.output);
    else request.reject(new Error(data.error));
  };
  worker.onerror = (event) => failAll(new Error(event.message || '战斗模拟加载失败'));
  return worker;
};

/** Simulate a lineup in the background worker. */
export function runSimulation(
  spec: LineupSpec,
  onProgress?: (progress: number) => void,
  options: { seeds?: number; seed?: number } = {}
): Promise<SimOutput> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(new Error('当前浏览器不支持后台计算'));
      return;
    }
    const id = ++nextId;
    pending.set(id, { resolve, reject, onProgress });
    const request: SimulatorRequest = { id, spec, seeds: options.seeds ?? DEFAULT_SEEDS, seed: options.seed ?? 1 };
    try {
      getWorker().postMessage(request);
    } catch (error) {
      pending.delete(id);
      reject(error as Error);
    }
  });
}
