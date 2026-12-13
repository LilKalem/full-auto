import { describe, expect, it } from 'vitest';
import {
  createDatasetHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type DatasetSnapshot,
} from '../src/shared/dataset-history';
import {
  BOTTOM_PANEL_COLLAPSE_MARGIN,
  clampBottomPanelDragHeight,
  clampBottomPanelHeight,
  resolveBottomPanelDragRelease,
} from '../src/shared/storage';

const snap = (rows: string[][], hasHeader = true): DatasetSnapshot => ({ hasHeader, rows });

describe('dataset Undo/Redo history & panel resize bounds', () => {
  it('pushes changes, ignores identical snapshots, and supports undo/redo', () => {
    let h = createDatasetHistory(50);
    const s0 = snap([['A'], ['1']]);
    const s1 = snap([['A'], ['2']]);
    const s2 = snap([['A'], ['3']]);

    // Identical snapshot ignored
    h = pushHistory(h, s0, snap([['A'], ['1']]));
    expect(h.past).toHaveLength(0);

    h = pushHistory(h, s0, s1);
    h = pushHistory(h, s1, s2);
    expect(h.past).toHaveLength(2);
    expect(h.future).toHaveLength(0);

    const u1 = undoHistory(h, s2);
    expect(u1).not.toBeNull();
    expect(u1!.snapshot).toEqual(s1);

    const u2 = undoHistory(u1!.history, u1!.snapshot);
    expect(u2).not.toBeNull();
    expect(u2!.snapshot).toEqual(s0);
    expect(undoHistory(u2!.history, u2!.snapshot)).toBeNull();

    const r1 = redoHistory(u2!.history, u2!.snapshot);
    expect(r1).not.toBeNull();
    expect(r1!.snapshot).toEqual(s1);
  });

  it('clears redo stack when a new edit happens after undo', () => {
    let h = createDatasetHistory(50);
    const s0 = snap([['1']]);
    const s1 = snap([['2']]);
    const s2 = snap([['3']]);

    h = pushHistory(h, s0, s1);
    const u = undoHistory(h, s1)!;
    expect(u.history.future).toHaveLength(1);

    const branched = pushHistory(u.history, s0, s2);
    expect(branched.future).toHaveLength(0);
    expect(branched.past).toHaveLength(1);
    expect(branched.past[0]).toEqual(s0);
  });

  it('caps history depth and keeps snapshots immutable', () => {
    let h = createDatasetHistory(2);
    const a = snap([['a']]);
    const b = snap([['b']]);
    const c = snap([['c']]);
    const d = snap([['d']]);

    h = pushHistory(h, a, b);
    h = pushHistory(h, b, c);
    h = pushHistory(h, c, d);
    expect(h.past).toHaveLength(2);
    expect(h.past[0]).toEqual(b);
    expect(h.past[1]).toEqual(c);

    // Mutate returned snapshot — must not corrupt stored history
    const u = undoHistory(h, d)!;
    u.snapshot.rows[0][0] = 'MUTATED';
    expect(h.past[1].rows[0][0]).toBe('c');
  });

  it('clamps bottom panel height within 90px and 70% viewport', () => {
    expect(clampBottomPanelHeight(40, 800)).toBe(90);
    expect(clampBottomPanelHeight(700, 800)).toBe(560);
    expect(clampBottomPanelHeight(240.4, 800)).toBe(240);
    expect(clampBottomPanelHeight(Number.NaN, 800)).toBe(195);
  });

  it('clamps drag height continuously from collapsed header height to 70% viewport', () => {
    expect(clampBottomPanelDragHeight(20, 44, 800)).toBe(44);
    expect(clampBottomPanelDragHeight(72, 44, 800)).toBe(72);
    expect(clampBottomPanelDragHeight(700, 44, 800)).toBe(560);
    expect(clampBottomPanelDragHeight(Number.NaN, 44, 800)).toBe(195);
  });

  it('resolves drag release to collapse or expand without overwriting saved height', () => {
    expect(resolveBottomPanelDragRelease(44, 44, 800)).toEqual({ collapsed: true });
    expect(resolveBottomPanelDragRelease(44 + BOTTOM_PANEL_COLLAPSE_MARGIN, 44, 800)).toEqual({
      collapsed: true,
    });
    expect(resolveBottomPanelDragRelease(44 + BOTTOM_PANEL_COLLAPSE_MARGIN + 1, 44, 800)).toEqual({
      collapsed: false,
      height: 90,
    });
    expect(resolveBottomPanelDragRelease(240, 44, 800)).toEqual({
      collapsed: false,
      height: 240,
    });
    expect(resolveBottomPanelDragRelease(Number.NaN, 44, 800)).toEqual({ collapsed: true });
  });
});
