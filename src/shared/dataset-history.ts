export interface DatasetSnapshot {
  hasHeader: boolean;
  rows: string[][];
}

export interface DatasetHistory {
  past: DatasetSnapshot[];
  future: DatasetSnapshot[];
  maxDepth: number;
}

export function cloneSnapshot(snapshot: DatasetSnapshot): DatasetSnapshot {
  return {
    hasHeader: snapshot.hasHeader,
    rows: snapshot.rows.map((row) => [...row]),
  };
}

export function snapshotsEqual(a: DatasetSnapshot, b: DatasetSnapshot): boolean {
  if (a.hasHeader !== b.hasHeader) return false;
  if (a.rows.length !== b.rows.length) return false;
  for (let r = 0; r < a.rows.length; r++) {
    const rowA = a.rows[r];
    const rowB = b.rows[r];
    if (rowA.length !== rowB.length) return false;
    for (let c = 0; c < rowA.length; c++) {
      if (rowA[c] !== rowB[c]) return false;
    }
  }
  return true;
}

export function createDatasetHistory(maxDepth = 50): DatasetHistory {
  return {
    past: [],
    future: [],
    maxDepth: Math.max(1, Math.floor(maxDepth)),
  };
}

export function pushHistory(
  history: DatasetHistory,
  previous: DatasetSnapshot,
  next: DatasetSnapshot
): DatasetHistory {
  if (snapshotsEqual(previous, next)) return history;
  const past = [...history.past, cloneSnapshot(previous)];
  if (past.length > history.maxDepth) {
    past.splice(0, past.length - history.maxDepth);
  }
  return {
    ...history,
    past,
    future: [],
  };
}

export function undoHistory(
  history: DatasetHistory,
  current: DatasetSnapshot
): { history: DatasetHistory; snapshot: DatasetSnapshot } | null {
  if (history.past.length === 0) return null;
  const target = history.past[history.past.length - 1];
  const nextPast = history.past.slice(0, -1);
  const nextFuture = [...history.future, cloneSnapshot(current)];
  if (nextFuture.length > history.maxDepth) {
    nextFuture.splice(0, nextFuture.length - history.maxDepth);
  }
  return {
    history: {
      ...history,
      past: nextPast,
      future: nextFuture,
    },
    snapshot: cloneSnapshot(target),
  };
}

export function redoHistory(
  history: DatasetHistory,
  current: DatasetSnapshot
): { history: DatasetHistory; snapshot: DatasetSnapshot } | null {
  if (history.future.length === 0) return null;
  const target = history.future[history.future.length - 1];
  const nextFuture = history.future.slice(0, -1);
  const nextPast = [...history.past, cloneSnapshot(current)];
  if (nextPast.length > history.maxDepth) {
    nextPast.splice(0, nextPast.length - history.maxDepth);
  }
  return {
    history: {
      ...history,
      past: nextPast,
      future: nextFuture,
    },
    snapshot: cloneSnapshot(target),
  };
}
