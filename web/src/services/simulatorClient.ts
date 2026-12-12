import type {
  CommonTeamResult,
  SimulatorResponse,
  SimulatorTask,
  SimulatorTasks,
} from './simulatorProtocol';

interface Pending {
  resolve: (output: never) => void;
  reject: (error: Error) => void;
  onProgress?: (done: number, total: number, team?: CommonTeamResult) => void;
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
      request.onProgress?.(data.progress.done, data.progress.total, data.progress.team);
      return;
    }
    pending.delete(data.id);
    if ('output' in data) request.resolve(data.output as never);
    else request.reject(new Error(data.error));
  };
  worker.onerror = (event) => failAll(new Error(event.message || '模拟器加载失败'));
  return worker;
};

export function runSimulator<Task extends SimulatorTask>(
  task: Task,
  input: SimulatorTasks[Task]['input'],
  onProgress?: Pending['onProgress']
): Promise<SimulatorTasks[Task]['output']> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(new Error('当前浏览器不支持后台计算'));
      return;
    }
    const id = ++nextId;
    pending.set(id, { resolve, reject, onProgress });
    try {
      getWorker().postMessage({ id, task, input });
    } catch (error) {
      pending.delete(id);
      reject(error as Error);
    }
  });
}
