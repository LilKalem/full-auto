import type { StepItem } from '../shared/types';

export interface CompiledControlFlow {
  startToEnd: Map<number, number>;
  endToStart: Map<number, number>;
  ifToElse: Map<number, number>;
  ifToEnd: Map<number, number>;
  elseToEnd: Map<number, number>;
  depthByIndex: number[];
}

type BlockEntry =
  | { kind: 'loop'; startIndex: number }
  | { kind: 'if'; startIndex: number; elseIndex: number | null };

export function compileControlFlow(
  steps: StepItem[]
): { ok: true; map: CompiledControlFlow } | { ok: false; error: string } {
  const startToEnd = new Map<number, number>();
  const endToStart = new Map<number, number>();
  const ifToElse = new Map<number, number>();
  const ifToEnd = new Map<number, number>();
  const elseToEnd = new Map<number, number>();
  const depthByIndex: number[] = [];
  const stack: BlockEntry[] = [];

  for (let i = 0; i < steps.length; i++) {
    const action = steps[i].action;

    if (action === 'loop_start' || action === 'loop_while_start') {
      depthByIndex.push(stack.length);
      stack.push({ kind: 'loop', startIndex: i });
      continue;
    }

    if (action === 'loop_end') {
      const top = stack[stack.length - 1];
      if (!top) {
        return {
          ok: false,
          error: `Step #${i + 1} (loop_end) tidak memiliki pasangan loop_start / loop_while_start.`,
        };
      }
      if (top.kind !== 'loop') {
        return {
          ok: false,
          error: `Step #${i + 1} (loop_end) menutup blok if_start #${top.startIndex + 1} secara salah. Tutup if dengan if_end terlebih dahulu.`,
        };
      }
      stack.pop();
      startToEnd.set(top.startIndex, i);
      endToStart.set(i, top.startIndex);
      depthByIndex.push(stack.length);
      continue;
    }

    if (action === 'if_start') {
      depthByIndex.push(stack.length);
      stack.push({ kind: 'if', startIndex: i, elseIndex: null });
      continue;
    }

    if (action === 'else') {
      const top = stack[stack.length - 1];
      if (!top || top.kind !== 'if') {
        return {
          ok: false,
          error: `Step #${i + 1} (else) tidak memiliki pasangan if_start terdekat.`,
        };
      }
      if (top.elseIndex !== null) {
        return {
          ok: false,
          error: `Step #${i + 1} (else) ganda untuk blok if_start #${top.startIndex + 1}.`,
        };
      }
      top.elseIndex = i;
      ifToElse.set(top.startIndex, i);
      depthByIndex.push(Math.max(0, stack.length - 1));
      continue;
    }

    if (action === 'if_end') {
      const top = stack[stack.length - 1];
      if (!top) {
        return {
          ok: false,
          error: `Step #${i + 1} (if_end) tidak memiliki pasangan if_start.`,
        };
      }
      if (top.kind !== 'if') {
        return {
          ok: false,
          error: `Step #${i + 1} (if_end) menutup blok loop #${top.startIndex + 1} secara salah. Tutup loop dengan loop_end terlebih dahulu.`,
        };
      }
      stack.pop();
      ifToEnd.set(top.startIndex, i);
      if (top.elseIndex !== null) {
        elseToEnd.set(top.elseIndex, i);
      }
      depthByIndex.push(stack.length);
      continue;
    }

    if (action === 'break' || action === 'continue') {
      const insideLoop = stack.some((entry) => entry.kind === 'loop');
      if (!insideLoop) {
        return {
          ok: false,
          error: `Step #${i + 1} (${action}) hanya boleh digunakan di dalam blok loop.`,
        };
      }
    }

    depthByIndex.push(stack.length);
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    const closer = unclosed.kind === 'loop' ? 'loop_end' : 'if_end';
    return {
      ok: false,
      error: `Step #${unclosed.startIndex + 1} (${steps[unclosed.startIndex].action}) belum ditutup dengan ${closer}.`,
    };
  }

  return {
    ok: true,
    map: { startToEnd, endToStart, ifToElse, ifToEnd, elseToEnd, depthByIndex },
  };
}

export const compileLoops = compileControlFlow;
