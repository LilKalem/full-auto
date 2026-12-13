import { createId, createStep } from './schema';
import type { FolderItem, RecordedStepDraft, ScenarioFile, StepItem } from './types';

export function duplicateScenario(scenario: ScenarioFile): ScenarioFile {
  const now = new Date().toISOString();
  const folderIdMap = new Map<string, string>();

  const folders: FolderItem[] = scenario.folders.map((folder) => {
    const newId = createId();
    folderIdMap.set(folder.id, newId);
    return {
      ...folder,
      id: newId,
    };
  });

  const steps: StepItem[] = scenario.steps.map((step) => {
    const remappedFolderId = step.folderId ? (folderIdMap.get(step.folderId) ?? null) : null;
    const remappedParam =
      step.action === 'call_folder' && folderIdMap.has(step.param.trim())
        ? folderIdMap.get(step.param.trim())!
        : step.param;

    return {
      ...step,
      id: createId(),
      folderId: remappedFolderId,
      param: remappedParam,
      options: step.options ? { ...step.options } : undefined,
    };
  });

  return {
    ...scenario,
    id: createId(),
    name: `${scenario.name} (Salinan)`,
    createdAt: now,
    updatedAt: now,
    settings: { ...scenario.settings },
    folders,
    steps,
  };
}

export function renameFolderAndRefs(
  scenario: ScenarioFile,
  folderId: string,
  newName: string
): ScenarioFile {
  const trimmed = newName.trim();
  const target = scenario.folders.find((f) => f.id === folderId);
  if (!target || !trimmed || target.name === trimmed) return scenario;

  const oldNameLower = target.name.trim().toLowerCase();

  const folders = scenario.folders.map((f) =>
    f.id === folderId ? { ...f, name: trimmed } : f
  );

  const steps = scenario.steps.map((s) => {
    if (s.action === 'call_folder' && s.param.trim().toLowerCase() === oldNameLower) {
      return { ...s, param: trimmed };
    }
    return s;
  });

  return { ...scenario, folders, steps };
}

export function hasRunnableRootSteps(scenario: ScenarioFile): boolean {
  const folderMap = new Map(scenario.folders.map((f) => [f.id, f]));
  return scenario.steps.some((step) => {
    if (!step.enabled) return false;
    if (step.folderId) {
      const folder = folderMap.get(step.folderId);
      if (folder && (!folder.enabled || folder.isSubroutine)) {
        return false;
      }
    }
    return true;
  });
}

export function appendRecordedStep(steps: StepItem[], draft: RecordedStepDraft): StepItem[] {
  const sorted = steps.slice().sort((a, b) => a.order - b.order);
  const last = sorted[sorted.length - 1];

  if (
    last &&
    last.action === 'type' &&
    draft.action === 'type' &&
    last.param === draft.param &&
    last.folderId === null
  ) {
    const merged: StepItem = {
      ...last,
      extra: draft.extra !== undefined && draft.extra !== '' ? draft.extra : undefined,
      label: draft.label?.trim() || last.label,
    };
    const next = sorted.slice();
    next[next.length - 1] = merged;
    return next.map((s, order) => ({ ...s, order }));
  }

  const created = createStep({
    action: draft.action,
    param: draft.param,
    extra: draft.extra,
    label: draft.label,
    folderId: null,
    order: sorted.length,
  });
  return [...sorted, created].map((s, order) => ({ ...s, order }));
}

export function duplicateStepInList(steps: StepItem[], stepId: string): StepItem[] {
  const sorted = steps.slice().sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((s) => s.id === stepId);
  if (idx === -1) return sorted;

  const orig = sorted[idx];
  const clone: StepItem = {
    ...orig,
    id: createId(),
    options: orig.options ? { ...orig.options } : undefined,
  };
  sorted.splice(idx + 1, 0, clone);
  return sorted.map((s, order) => ({ ...s, order }));
}
