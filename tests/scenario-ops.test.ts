import { describe, expect, it } from 'vitest';
import {
  duplicateScenario,
  duplicateStepInList,
  hasRunnableRootSteps,
  renameFolderAndRefs,
} from '../src/shared/scenario-ops';
import { createEmptyScenario, createFolder, createStep } from '../src/shared/schema';

describe('scenario-ops', () => {
  it('deep-clones folders and remaps step.folderId + call_folder ID references on duplicate', () => {
    const scenario = createEmptyScenario('Asli');
    const folder = createFolder('Sub_A', 0, true);
    const callById = createStep({ action: 'call_folder', param: folder.id, order: 0 });
    const innerStep = createStep({
      folderId: folder.id,
      action: 'click',
      param: '#btn',
      order: 1,
      options: { retryCount: 2 },
    });
    scenario.folders = [folder];
    scenario.steps = [callById, innerStep];

    const copy = duplicateScenario(scenario);
    expect(copy.id).not.toBe(scenario.id);
    expect(copy.folders).toHaveLength(1);
    expect(copy.folders[0].id).not.toBe(folder.id);
    expect(copy.steps[0].param).toBe(copy.folders[0].id);
    expect(copy.steps[1].folderId).toBe(copy.folders[0].id);
    expect(copy.steps[1].id).not.toBe(innerStep.id);

    copy.steps[1].options!.retryCount = 9;
    expect(scenario.steps[1].options!.retryCount).toBe(2);
  });

  it('auto-updates call_folder references (case-insensitive) when renaming a folder', () => {
    const scenario = createEmptyScenario('RenameTest');
    const folder = createFolder('Sub_Lama', 0, true);
    scenario.folders = [folder];
    scenario.steps = [
      createStep({ action: 'call_folder', param: 'sub_lama', order: 0 }),
      createStep({ action: 'call_folder', param: 'Folder_Lain', order: 1 }),
    ];

    const updated = renameFolderAndRefs(scenario, folder.id, 'Sub_Baru');
    expect(updated.folders[0].name).toBe('Sub_Baru');
    expect(updated.steps[0].param).toBe('Sub_Baru');
    expect(updated.steps[1].param).toBe('Folder_Lain');
  });

  it('detects whether scenario has runnable root/non-subroutine steps', () => {
    const sub = createFolder('Sub', 0, true);
    const disabledFolder = createFolder('Off', 1, false);
    disabledFolder.enabled = false;

    const onlySub = createEmptyScenario('OnlySub');
    onlySub.folders = [sub, disabledFolder];
    onlySub.steps = [
      createStep({ folderId: sub.id, action: 'click', param: '#a' }),
      createStep({ folderId: disabledFolder.id, action: 'click', param: '#b' }),
    ];
    expect(hasRunnableRootSteps(onlySub)).toBe(false);

    const withRoot = createEmptyScenario('WithRoot');
    withRoot.folders = [sub];
    withRoot.steps = [
      createStep({ folderId: sub.id, action: 'click', param: '#a' }),
      createStep({ action: 'call_folder', param: 'Sub' }),
    ];
    expect(hasRunnableRootSteps(withRoot)).toBe(true);
  });

  it('duplicates a single step right after original with new ID and deep-cloned options', () => {
    const s1 = createStep({
      action: 'click',
      param: '#first',
      order: 0,
      options: { retryCount: 2 },
    });
    const s2 = createStep({ action: 'type', param: '#second', extra: 'ok', order: 1 });

    const next = duplicateStepInList([s1, s2], s1.id);
    expect(next).toHaveLength(3);
    expect(next[0].id).toBe(s1.id);
    expect(next[1].id).not.toBe(s1.id);
    expect(next[1].param).toBe('#first');
    expect(next[1].order).toBe(1);
    expect(next[2].id).toBe(s2.id);
    expect(next[2].order).toBe(2);

    next[1].options!.retryCount = 9;
    expect(s1.options!.retryCount).toBe(2);
  });
});
