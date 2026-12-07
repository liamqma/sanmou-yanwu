import { useCallback, useEffect, useRef } from 'react';
import { LineupSuperseded, runLineup } from '../services/lineupClient';
import type { SupportRanking } from '../services/lineupProtocol';
import type { SupportPick } from '../services/lineupSearch';

export const SUPPORT_LIST_LENGTH = 10;

export interface SupportRequest {
  progress: number;
  result: SupportRanking | null;
  error: string | null;
}

export const useSupportRequest = (heroes: string[], skills: string[]) => {
  const requestRef = useRef(0);
  useEffect(
    () => () => {
      requestRef.current++;
    },
    []
  );

  const start = (
    pick: SupportPick,
    count: number,
    candidates: string[],
    update: (request: SupportRequest) => void,
    done: (recommended: string[]) => void
  ) => {
    const requestId = ++requestRef.current;
    const current = () => requestId === requestRef.current;
    update({ progress: 0, result: null, error: null });
    runLineup(
      'support',
      { heroes, skills, pick, count, candidates },
      (progress) => current() && update({ progress, result: null, error: null })
    ).then(
      (result) => {
        if (!current()) return;
        update({ progress: 1, result, error: null });
        done(result.recommended);
      },
      (failure: Error) => {
        if (current() && !(failure instanceof LineupSuperseded)) {
          update({ progress: 0, result: null, error: failure.message });
        }
      }
    );
  };

  const cancel = useCallback(() => {
    requestRef.current++;
  }, []);

  return { start, cancel };
};
