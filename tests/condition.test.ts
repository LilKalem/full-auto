import { describe, expect, it } from 'vitest';
import { compareConditionValues, parseCondition } from '../src/shared/condition';

describe('condition parser & evaluator', () => {
  it('parses all supported condition kinds', () => {
    expect(parseCondition('exists #hiddenElement')).toEqual({
      kind: 'exists',
      selector: '#hiddenElement',
    });
    expect(parseCondition('not_exists .spinner')).toEqual({
      kind: 'not_exists',
      selector: '.spinner',
    });
    expect(parseCondition('visible .modal')).toEqual({
      kind: 'visible',
      selector: '.modal',
    });
    expect(parseCondition('text #whileCounter < 3')).toEqual({
      kind: 'text',
      selector: '#whileCounter',
      op: '<',
      expected: '3',
    });
    expect(parseCondition('value #email == "a@b.com"')).toEqual({
      kind: 'value',
      selector: '#email',
      op: '==',
      expected: 'a@b.com',
    });
    expect(parseCondition('var status contains selesai')).toEqual({
      kind: 'var',
      name: 'status',
      op: 'contains',
      expected: 'selesai',
    });
    expect(parseCondition('url contains ghosthands-index')).toEqual({
      kind: 'url',
      op: 'contains',
      expected: 'ghosthands-index',
    });
    expect(parseCondition('invalid')).toBeNull();
  });

  it('evaluates string and numeric operators accurately', () => {
    expect(compareConditionValues('  Halo Dunia ', '==', 'Halo Dunia')).toBe(true);
    expect(compareConditionValues('Halo', '!=', 'Dunia')).toBe(true);
    expect(compareConditionValues('Iterasi ke-3', 'contains', 'iterasi')).toBe(true);
    expect(compareConditionValues('Sukses', 'not_contains', 'error')).toBe(true);
    expect(compareConditionValues('2', '<', '3')).toBe(true);
    expect(compareConditionValues('3', '<', '3')).toBe(false);
    expect(compareConditionValues('3', '<=', '3')).toBe(true);
    expect(compareConditionValues('Teks contoh: 42', '>=', '42')).toBe(true);
    expect(compareConditionValues('100', '>', '50')).toBe(true);
    expect(compareConditionValues('abc', '>', '1')).toBe(false);
  });
});
