import { ACTION_CATALOG, type SupportedActionCategory } from './actions';
import { maskSensitiveText, maskVariablesForDebug, sanitizeUrlForPrompt } from './ai-privacy';
import type { AiValidationReport } from './ai-validator';
import { indexToColLetters } from './template';
import type {
  DatasetModel,
  PageFrameSnapshot,
  PageStateSnapshot,
  RunState,
  ScenarioFile,
} from './types';

const CATEGORY_ORDER: SupportedActionCategory[] = [
  'browser',
  'mouse',
  'keyboard',
  'form',
  'wait',
  'loop',
  'logic',
  'variable',
  'advanced',
];

const COMPACT_ACTION_NOTES: Record<string, string> = {
  navigate: '(url | waitLoad=true/false)',
  open_tab: '(url? | activate=true/false)',
  reload_tab: '(bypassCache=true/false | waitLoad=true/false)',
  switch_tab: '(1-based index | last | next | prev | *url*)',
  close_tab: '()',
  close_tab_by_index: '(index | last | all_others)',
  download_file: '(urlOrSelector | customSubfolderFilename?)',
  show_fullscreen_overlay: '(messageOrHide | opacity 0.1..0.95?)',
  click: '(selector)',
  click_by_text: '(exactText | *wildcard* | Text | 2 | Text | last)',
  click_each: '(selector | delayMs=500)',
  click_open_new_tab: '(linkSelector | activate=true/false)',
  hover: '(selector)',
  scroll: '(300 | #el|intoView | #area|down|200)',
  type: '(selector | text or append:text)',
  keypress: '(Enter/Escape/Control+A | focusSelector?)',
  selectDropdown: '(selectSelector | OptionText or value:code)',
  waitForElement: '(selector | timeoutMs?)',
  waitForPageLoad: '(timeoutMs?)',
  waitForNetworkIdle: '(idleMs=500 | timeoutMs?)',
  wait_until: '(condition | timeoutMs?)',
  wait_for_value_change: '(selector | timeoutMs?)',
  countdown: '(ms or min-max | note?)',
  loop_start: '(auto | integer>=1)',
  loop_while_start: '(condition | maxCap=500)',
  loop_end: '()',
  break: '(condition?)',
  continue: '(condition?)',
  call_folder: '(folderNameOrId | repeat=1)',
  if_start: '(condition)',
  else: '()',
  if_end: '()',
  stop_scenario: '(reason? | success/error)',
  getVariable: '(#sel|text/value/html/href/attr | varName)',
  setVariable: '(varName | value)',
  writeDataset: '(CellRef like D2+ | value)',
  collectData: '(#sel|text/value/href/attr | CellRef like A2+ or varName)',
  http_request: '(METHOD url | varName or JSON {headers,body,varName})',
  click_cdp: '(selector | single/double/right)',
  type_cdp: '(selector | text or append:text)',
  keypress_cdp: '(keyCombo | focusSelector?)',
  debug_evaluate: '(jsExpr | varName?)',
  debug_upload: '(fileInputSelector | absPath;absPath2)',
  debug_event: '(Domain.method or eventName | jsonPayload?)',
  debug_wait_for: '(jsExprOrSelector | timeoutMs?)',
  click_iframe: '(*url* >> #sel or frame:1 >> #sel)',
  type_iframe: '(*url* >> #sel or frame:1 >> #sel | text)',
  waitForElement_iframe: '(*url* >> #sel or frame:1 >> #sel | timeoutMs?)',
};

export function buildCompactActionSpec(): string {
  const byCategory = new Map<SupportedActionCategory, string[]>();
  for (const meta of ACTION_CATALOG) {
    const list = byCategory.get(meta.category) ?? [];
    const note = COMPACT_ACTION_NOTES[meta.id] ?? (meta.hasExtra ? '(param | extra)' : '(param)');
    list.push(`${meta.id} ${note}`);
    byCategory.set(meta.category, list);
  }

  const actionLines = CATEGORY_ORDER.map((cat) => {
    const items = byCategory.get(cat) ?? [];
    return `- ${cat}: ${items.join('; ')}`;
  }).join('\n');

  return [
    '# Full Auto Extension — AI Scenario Authoring Spec',
    'You generate valid automation scenarios for the Full Auto Chrome MV3 extension.',
    'Return ONLY a single valid JSON object (no prose outside JSON).',
    '',
    '## Supported Actions (48 total)',
    actionLines,
    '',
    '## Condition Grammar (NO &&, ||, or !)',
    'Allowed forms ONLY:',
    '- `exists #selector`',
    '- `not_exists #selector`',
    '- `visible #selector`',
    '- `text #selector <op> expected`',
    '- `value #selector <op> expected`',
    '- `var varName <op> expected`',
    '- `url <op> expected`',
    'Operators: `==`, `!=`, `contains`, `not_contains`, `>`, `<`, `>=`, `<=`.',
    'For multiple conditions, nest `if_start` blocks.',
    '',
    '## Template Placeholders',
    '- Dataset header: `{{ColumnName}}` (exact case-sensitive match, row follows loop index when Header ON)',
    '- Excel cell ref: `{{A2+}}` (down per loop), `{{A+1}}` (right per loop), `{{A1}}` (fixed)',
    '- Loop meta: `{{row}}` (1-based), `{{index}}` (0-based), `{{line}}` (col A current row)',
    '- Runtime vars: `{{varName}}` (from setVariable / getVariable / debug_evaluate / http_request / collectData)',
    '',
    '## Best Practices',
    '1. Use exact CSS/XPath/Shadow DOM (`>>>`) selectors from the captured Page States below.',
    '2. For elements inside child iFrames, use `click_iframe` / `type_iframe` / `waitForElement_iframe` with `frame:N >> selector` or `*url* >> selector`.',
    '3. Add `waitForElement` after clicks or navigations that open modals/new views.',
    '4. Prefer `click_cdp` / `type_cdp` only when standard DOM actions fail on strict custom widgets.',
    '5. Use `debug_upload` for `<input type="file">`. Never hardcode real passwords/API keys — use dataset placeholders like `{{Password}}`.',
    '6. For bulk row processing, wrap steps in `loop_start` (`"auto"`) ... `loop_end`. Write results back with `writeDataset` using column letters matching `output` columns (e.g. `D2+`).',
    '7. Keep JSON keys, action IDs, and condition operators exact. Write `scenario.name`, `step.label`, `notes`, and new dataset column names in the user\'s language (default: Indonesian).',
    '',
    '## Output JSON Contract',
    '```json',
    '{',
    '  "format": "full-auto-ai-bundle",',
    '  "bundleVersion": 1,',
    '  "notes": "Brief summary & manual steps if any",',
    '  "scenario": {',
    '    "schemaVersion": 1,',
    '    "name": "Scenario Name",',
    '    "settings": { "defaultStepDelayMs": 300, "defaultTimeoutMs": 30000, "stopOnError": true },',
    '    "folders": [],',
    '    "steps": [',
    '      { "action": "navigate", "param": "https://example.com", "extra": "true", "label": "Buka halaman" }',
    '    ]',
    '  },',
    '  "datasetTemplate": {',
    '    "name": "Template Dataset",',
    '    "hasHeader": true,',
    '    "columns": [',
    '      { "name": "Nama", "direction": "input", "required": true, "example": "Budi" },',
    '      { "name": "Status", "direction": "output", "required": false, "example": "" }',
    '    ],',
    '    "sampleRows": [["Budi", ""]]',
    '  }',
    '}',
    '```',
    'Omit `datasetTemplate` only if no spreadsheet/dataset is needed.',
  ].join('\n');
}

function formatFrameSnapshot(
  frame: PageFrameSnapshot,
  privacyMode: boolean,
  prefixLabel: string
): { markdown: string; elementCount: number } {
  const lines: string[] = [];
  const safeUrl = sanitizeUrlForPrompt(frame.url, privacyMode);
  lines.push(`#### ${prefixLabel} — ${safeUrl}`);
  if (frame.frameIndex > 0) {
    lines.push(`iFrame prefix: \`frame:${frame.frameIndex} >> <selector>\``);
  }

  if (frame.interactive.length > 0) {
    lines.push('Interactive elements:');
    for (const el of frame.interactive) {
      const attrs: string[] = [`\`${el.selector}\``, el.tag];
      if (el.inputType) attrs.push(`type=${el.inputType}`);
      if (el.role) attrs.push(`role=${el.role}`);
      if (el.required) attrs.push('required');
      if (el.disabled) attrs.push('disabled');
      if (el.inShadowDom) attrs.push('shadowDOM');
      if (el.section) attrs.push(`section="${el.section}"`);
      if (el.valuePreview) attrs.push(`val=${el.valuePreview}`);
      if (el.uniqueText) attrs.push(`uniqueText="${el.uniqueText}"`);

      let line = `- [${el.suggestedAction}] ${attrs.join(' | ')} — "${el.label}"`;
      if (el.options && el.options.length > 0) {
        const opts = el.options
          .slice(0, 15)
          .map((o) => `${o.value}:${o.text}`)
          .join(', ');
        line += ` | options: [${opts}${el.options.length > 15 ? ', ...' : ''}]`;
      }
      lines.push(line);
    }
    if (frame.truncated) {
      lines.push('- *(element list truncated to keep prompt compact)*');
    }
  } else {
    lines.push('Interactive elements: (none detected)');
  }

  if (frame.tables.length > 0) {
    lines.push('Tables:');
    for (const tbl of frame.tables) {
      lines.push(
        `- \`${tbl.selector}\` (${tbl.rowCount} rows, rowSelector=\`${tbl.rowSelector}\`) headers=[${tbl.headers.join(', ')}]${
          tbl.sampleRow ? ` sample=[${tbl.sampleRow.join(' | ')}]` : ''
        }`
      );
    }
  }

  if (frame.notices.length > 0) {
    lines.push('Headings & status notices:');
    for (const n of frame.notices) {
      lines.push(`- [${n.kind}] \`${n.selector}\`: "${n.text}"`);
    }
  }

  return {
    markdown: lines.join('\n'),
    elementCount: frame.interactive.length,
  };
}

export function buildAiPromptPacket(input: {
  goal: string;
  states: PageStateSnapshot[];
  activeDataset: DatasetModel | null;
  includeActiveDataset: boolean;
  activeScenario: ScenarioFile | null;
  includeActiveSteps: boolean;
  privacyMode: boolean;
}): {
  text: string;
  approxTokens: number;
  stats: { stateCount: number; elementCount: number; frameCount: number };
} {
  const sections: string[] = [buildCompactActionSpec()];

  sections.push(
    `\n## User Goal\n${input.goal.trim() || '(Infer the cleanest workflow from the captured Page States below.)'}`
  );

  if (input.includeActiveDataset && input.activeDataset && input.activeDataset.rows.length > 0) {
    const ds = input.activeDataset;
    const headers = ds.hasHeader ? ds.rows[0] : [];
    const dataRows = ds.hasHeader ? ds.rows.slice(1) : ds.rows;
    const colCount = Math.max(
      headers.length,
      ds.rows.reduce((max, r) => Math.max(max, r.length), 0)
    );
    const colDesc = Array.from({ length: colCount }, (_, i) => {
      const letter = indexToColLetters(i);
      return headers[i] ? `${letter}="${headers[i]}"` : letter;
    }).join(', ');

    const lines = [
      `## Existing Active Dataset (Reuse these exact columns — do NOT rename)`,
      `- Name: ${ds.name}`,
      `- hasHeader: ${ds.hasHeader}`,
      `- Data rows: ${dataRows.length}`,
      `- Columns: ${colDesc}`,
    ];
    if (dataRows.length > 0) {
      const sample = dataRows[0].map((cell) =>
        input.privacyMode ? maskSensitiveText(cell) : cell.slice(0, 40)
      );
      lines.push(`- Sample row 1: [${sample.join(' | ')}]`);
    }
    sections.push(`\n${lines.join('\n')}`);
  }

  if (input.includeActiveSteps && input.activeScenario && input.activeScenario.steps.length > 0) {
    const sorted = input.activeScenario.steps.slice().sort((a, b) => a.order - b.order);
    const stepLines = sorted.slice(0, 60).map((s, idx) => {
      const extraPart = s.extra
        ? ` | extra=${JSON.stringify(input.privacyMode ? maskSensitiveText(s.extra) : s.extra.slice(0, 60))}`
        : '';
      return `${idx + 1}. ${s.action} param=${JSON.stringify(s.param)}${extraPart}${s.label ? ` // ${s.label}` : ''}`;
    });
    sections.push(
      `\n## Existing / Recorded Steps Draft (Refactor into clean loop/if/dataset scenario)\n${stepLines.join('\n')}`
    );
  }

  let elementCount = 0;
  let frameCount = 0;

  if (input.states.length > 0) {
    const stateBlocks: string[] = ['## Captured Page States'];
    input.states.forEach((st, idx) => {
      stateBlocks.push(`### State ${idx + 1}: ${st.label}`);
      const top = formatFrameSnapshot(st.topFrame, input.privacyMode, 'Top Frame');
      stateBlocks.push(top.markdown);
      elementCount += top.elementCount;
      frameCount += 1;

      for (const cf of st.childFrames) {
        const child = formatFrameSnapshot(cf, input.privacyMode, `Child iFrame #${cf.frameIndex}`);
        stateBlocks.push(child.markdown);
        elementCount += child.elementCount;
        frameCount += 1;
      }
    });
    sections.push(`\n${stateBlocks.join('\n\n')}`);
  }

  const text = sections.join('\n');
  return {
    text,
    approxTokens: Math.ceil(text.length / 4),
    stats: {
      stateCount: input.states.length,
      elementCount,
      frameCount,
    },
  };
}

export function buildValidationFeedbackPrompt(report: AiValidationReport): string {
  const lines: string[] = [
    '# Full Auto — Fix Scenario Validation Errors',
    'The JSON scenario you produced failed validation in Full Auto.',
    'Please fix ALL issues below and return ONLY the corrected complete `full-auto-ai-bundle` JSON.',
  ];

  if (report.scenario) {
    lines.push(`\nScenario: "${report.scenario.name}" (${report.scenario.steps.length} steps)`);
  }

  if (report.errors.length > 0) {
    lines.push('\n## Hard Block Errors (MUST fix)');
    for (const err of report.errors) {
      lines.push(`- [${err.code}] ${err.message}${err.suggestion ? ` | Fix: ${err.suggestion}` : ''}`);
    }
  }

  const preflightIssues = report.preflightResults.filter(
    (r) => r.status === 'invalid_syntax' || r.status === 'ambiguous' || r.status === 'missing_initial'
  );
  if (preflightIssues.length > 0) {
    lines.push(
      `\n## Live DOM Preflight Findings${report.preflightPageUrl ? ` (${report.preflightPageUrl})` : ''}`
    );
    for (const r of preflightIssues) {
      lines.push(
        `- Step #${r.stepIndex + 1} (${r.action}) selector=\`${r.rawTarget}\` -> ${r.status} (matches=${r.matchCount}): ${r.detail}`
      );
    }
  }

  const otherWarnings = report.warnings.filter((w) => !w.code.startsWith('PREFLIGHT_'));
  if (otherWarnings.length > 0) {
    lines.push('\n## Warnings (Review & fix if unintended)');
    for (const w of otherWarnings.slice(0, 20)) {
      lines.push(`- [${w.code}] ${w.message}${w.suggestion ? ` | Hint: ${w.suggestion}` : ''}`);
    }
  }

  lines.push('\nRemember: no `&&`/`||` in conditions (nest `if_start` instead), exact action IDs, exact dataset column names.');
  return lines.join('\n');
}

export function buildRuntimeDebugPrompt(input: {
  scenario: ScenarioFile;
  runState: RunState;
  activeDataset: DatasetModel | null;
  currentSnapshot: PageStateSnapshot | null;
  privacyMode: boolean;
}): string {
  const { scenario, runState, activeDataset, currentSnapshot, privacyMode } = input;
  const sorted = scenario.steps.slice().sort((a, b) => a.order - b.order);
  const failedIdx = runState.failedStepId
    ? sorted.findIndex((s) => s.id === runState.failedStepId)
    : -1;
  const failedStep = failedIdx >= 0 ? sorted[failedIdx] : null;

  const lines: string[] = [
    '# Full Auto — Runtime Failure Debug Report',
    'Please diagnose why this scenario failed and return a corrected complete `full-auto-ai-bundle` JSON.',
    '',
    `Scenario: "${scenario.name}" (status=${runState.status}, progress=${runState.currentIndex}/${runState.totalSteps})`,
  ];

  if (failedStep) {
    lines.push('\n## Failed Step');
    lines.push(
      `- Step #${failedIdx + 1} (${failedStep.action})${failedStep.label ? ` — ${failedStep.label}` : ''}`
    );
    lines.push(`- param: ${JSON.stringify(failedStep.param)}`);
    if (failedStep.extra !== undefined) {
      lines.push(
        `- extra: ${JSON.stringify(privacyMode ? maskSensitiveText(failedStep.extra) : failedStep.extra)}`
      );
    }
    if (failedStep.options) {
      lines.push(`- options: ${JSON.stringify(failedStep.options)}`);
    }
  }

  if (runState.activeLoop) {
    lines.push(
      `\nActive Loop: mode=${runState.activeLoop.mode}, iteration=${runState.activeLoop.iteration}/${runState.activeLoop.maxIterations}, depth=${runState.activeLoop.depth}`
    );
  }

  const recentLogs = runState.logs.slice(-15);
  if (recentLogs.length > 0) {
    lines.push('\n## Last Execution Logs');
    for (const entry of recentLogs) {
      lines.push(`- [${entry.timestamp}] [${entry.level.toUpperCase()}] ${entry.message}`);
    }
  }

  const maskedVars = maskVariablesForDebug(runState.variables, privacyMode);
  const varEntries = Object.entries(maskedVars);
  if (varEntries.length > 0) {
    lines.push('\n## Runtime Variables (Masked)');
    for (const [k, v] of varEntries) {
      lines.push(`- {{${k}}} = ${JSON.stringify(v)}`);
    }
  }

  if (activeDataset?.hasHeader && activeDataset.rows.length > 0) {
    lines.push(`\nDataset Headers (${activeDataset.name}): [${activeDataset.rows[0].join(', ')}]`);
  }

  if (currentSnapshot) {
    const top = formatFrameSnapshot(currentSnapshot.topFrame, privacyMode, 'Current Top Frame');
    lines.push('\n## Live Page State at Failure');
    lines.push(top.markdown);
    for (const cf of currentSnapshot.childFrames) {
      const child = formatFrameSnapshot(cf, privacyMode, `Current iFrame #${cf.frameIndex}`);
      lines.push(child.markdown);
    }
  }

  return lines.join('\n');
}
