import { describe, expect, it } from 'vitest';
import { compileControlFlow, compileLoops } from '../src/background/compiler';
import { createStep } from '../src/shared/schema';

describe('control flow compiler (loop + if/else)', () => {
  it('pairs single and nested loops accurately', () => {
    const steps = [
      createStep({ action: 'loop_start', param: '3' }),              // 0
      createStep({ action: 'loop_while_start', param: 'var a < 2' }), // 1
      createStep({ action: 'break', param: '' }),                    // 2
      createStep({ action: 'continue', param: '' }),                 // 3
      createStep({ action: 'loop_end', param: '' }),                 // 4
      createStep({ action: 'loop_end', param: '' }),                 // 5
    ];

    const compiled = compileLoops(steps);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.map.startToEnd.get(0)).toBe(5);
      expect(compiled.map.startToEnd.get(1)).toBe(4);
      expect(compiled.map.endToStart.get(4)).toBe(1);
      expect(compiled.map.endToStart.get(5)).toBe(0);
    }
  });

  it('pairs if_start / else / if_end and allows break inside an if inside a loop', () => {
    const steps = [
      createStep({ action: 'loop_start', param: '5' }),         // 0
      createStep({ action: 'if_start', param: 'var x == 1' }),  // 1
      createStep({ action: 'break', param: '' }),               // 2
      createStep({ action: 'else', param: '' }),                // 3
      createStep({ action: 'setVariable', param: 'a', extra: '1' }), // 4
      createStep({ action: 'if_end', param: '' }),              // 5
      createStep({ action: 'loop_end', param: '' }),            // 6
    ];

    const compiled = compileControlFlow(steps);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.map.ifToElse.get(1)).toBe(3);
      expect(compiled.map.ifToEnd.get(1)).toBe(5);
      expect(compiled.map.elseToEnd.get(3)).toBe(5);
      expect(compiled.map.startToEnd.get(0)).toBe(6);
    }
  });

  it('rejects orphan closers, cross-nesting, duplicate else, and stray break/continue', () => {
    expect(compileControlFlow([createStep({ action: 'loop_end', param: '' })]).ok).toBe(false);
    expect(compileControlFlow([createStep({ action: 'if_end', param: '' })]).ok).toBe(false);
    expect(compileControlFlow([createStep({ action: 'else', param: '' })]).ok).toBe(false);
    expect(compileControlFlow([createStep({ action: 'break', param: '' })]).ok).toBe(false);
    expect(compileControlFlow([createStep({ action: 'continue', param: '' })]).ok).toBe(false);

    // Cross nesting: if_start closed by loop_end
    const cross = compileControlFlow([
      createStep({ action: 'if_start', param: 'var a == 1' }),
      createStep({ action: 'loop_end', param: '' }),
    ]);
    expect(cross.ok).toBe(false);

    // Duplicate else
    const dupElse = compileControlFlow([
      createStep({ action: 'if_start', param: 'var a == 1' }),
      createStep({ action: 'else', param: '' }),
      createStep({ action: 'else', param: '' }),
      createStep({ action: 'if_end', param: '' }),
    ]);
    expect(dupElse.ok).toBe(false);

    // Unclosed if_start
    const unclosedIf = compileControlFlow([
      createStep({ action: 'if_start', param: 'var a == 1' }),
      createStep({ action: 'click', param: '#x' }),
    ]);
    expect(unclosedIf.ok).toBe(false);
  });
});
