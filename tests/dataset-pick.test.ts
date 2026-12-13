import { describe, expect, it } from 'vitest';
import { appendPickedValueToRows, applyAutoMapColumnToRows } from '../src/shared/dataset-pick';

describe('dataset pick & auto map helpers', () => {
  it('appends picked values into first empty row and expands rows when full', () => {
    // Header ON, empty column
    let res = appendPickedValueToRows([['']], true, 'Apel', 0, 'Buah');
    expect(res.rows).toEqual([['Buah'], ['Apel']]);
    expect(res.rowIndex).toBe(1);

    // Next pick appends new row
    res = appendPickedValueToRows(res.rows, true, 'Jeruk', 0);
    expect(res.rows).toEqual([['Buah'], ['Apel'], ['Jeruk']]);
    expect(res.rowIndex).toBe(2);

    // Header OFF writes to row 0
    const noHeader = appendPickedValueToRows([['']], false, 'Item 1', 0);
    expect(noHeader.rows).toEqual([['Item 1']]);
    expect(noHeader.rowIndex).toBe(0);

    // Specific column expands width
    const colB = appendPickedValueToRows([['Nama'], ['Budi']], true, 'budi@x.id', 1, 'Email');
    expect(colB.rows).toEqual([
      ['Nama', 'Email'],
      ['Budi', 'budi@x.id'],
    ]);
    expect(colB.colIndex).toBe(1);
  });

  it('applies auto-mapped column values to empty column or adds a new column', () => {
    const emptyRes = applyAutoMapColumnToRows([['']], true, ['A', 'B', 'C'], 'Label');
    expect(emptyRes.colIndex).toBe(0);
    expect(emptyRes.addedCount).toBe(3);
    expect(emptyRes.rows).toEqual([['Label'], ['A'], ['B'], ['C']]);

    // When preferred column already has data, adds new column to the right
    const addedRes = applyAutoMapColumnToRows(emptyRes.rows, true, ['10', '20'], 'Harga', 0);
    expect(addedRes.colIndex).toBe(1);
    expect(addedRes.addedCount).toBe(2);
    expect(addedRes.rows).toEqual([
      ['Label', 'Harga'],
      ['A', '10'],
      ['B', '20'],
      ['C', ''],
    ]);
  });
});
