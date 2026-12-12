import { LineupScorer, type LineupModelMeta } from '../services/lineupModel';
import { LineupEngine } from '../services/lineupSearch';
import { lineupTasks } from '../services/lineupTasks';
import type { LineupRequest, LineupResponse } from '../services/lineupProtocol';

const scope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<LineupRequest>) => void) => void;
  postMessage: (message: LineupResponse) => void;
};

const MODEL_URL = '/game-data/lineup_model';

let engine: Promise<LineupEngine> | null = null;

const loadEngine = (): Promise<LineupEngine> => {
  engine ??= (async () => {
    const meta = (await (await fetch(`${MODEL_URL}.json`, { cache: 'no-cache' })).json()) as LineupModelMeta;
    const weights = await fetch(`${MODEL_URL}.bin?v=${encodeURIComponent(meta.version)}`);
    if (!weights.ok) throw new Error(`lineup model weights: HTTP ${weights.status}`);
    return new LineupEngine(new LineupScorer(meta, await weights.arrayBuffer()));
  })();
  engine.catch(() => {
    engine = null;
  });
  return engine;
};

const queue: LineupRequest[] = [];
let draining = false;

const drain = async (): Promise<void> => {
  const request = queue.shift();
  if (!request) {
    draining = false;
    return;
  }
  const { id, task } = request;
  if (queue.some((later) => later.task === task)) {
    scope.postMessage({ id, superseded: true });
  } else {
    try {
      const handler = lineupTasks[task] as (
        engine: LineupEngine,
        input: unknown,
        progress: (done: number, total: number) => void
      ) => unknown;
      const output = handler(await loadEngine(), request.input, (done, total) =>
        scope.postMessage({ id, progress: Math.min(done / total, 1) })
      );
      scope.postMessage({ id, output });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : 'Lineup model failed' });
    }
  }
  setTimeout(drain, 0);
};

scope.addEventListener('message', ({ data }) => {
  queue.push(data);
  if (!draining) {
    draining = true;
    setTimeout(drain, 0);
  }
});
