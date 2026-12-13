import { describe, expect, it } from 'vitest';
import { detectScenarioCredentials } from '../src/shared/credential-scan';
import {
  createPhase2DemoBundle,
  createPhase3DemoBundle,
  createPhase4DemoBundle,
  createSandboxDemoScenario,
} from '../src/shared/demo-scenario';
import { createEmptyScenario, createStep } from '../src/shared/schema';

describe('detectScenarioCredentials', () => {
  it('flags literal passwords, sensitive vars, auth headers, query tokens, JWT, and API keys', () => {
    const s = createEmptyScenario('Auth Test');
    s.steps = [
      createStep({ action: 'type', param: '#password', extra: 'Rahasia123!', order: 0 }),
      createStep({ action: 'type', param: '#pwd', extra: '{{A2+}}', order: 1 }), // safe placeholder
      createStep({ action: 'setVariable', param: 'apiToken', extra: 'abc123literal', order: 2 }),
      createStep({
        action: 'http_request',
        param: 'GET https://api.example.com/me',
        extra: '{"headers":{"Authorization":"Bearer my-secret-token-xyz"}}',
        order: 3,
      }),
      createStep({
        action: 'http_request',
        param: 'GET https://api.example.com/data?api_key=realkey999',
        order: 4,
      }),
      createStep({
        action: 'setVariable',
        param: 'catatan',
        extra: 'ghp_1234567890abcdefghijklmnop',
        order: 5,
      }),
      createStep({
        action: 'setVariable',
        param: 'jwtVar',
        extra: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF1234567890',
        order: 6,
      }),
      createStep({
        action: 'navigate',
        param: 'https://admin:secret@example.com/dashboard',
        order: 7,
      }),
    ];

    const findings = detectScenarioCredentials(s);
    const flaggedIndexes = findings.map((f) => f.stepIndex);
    expect(flaggedIndexes).toContain(0);
    expect(flaggedIndexes).not.toContain(1);
    expect(flaggedIndexes).toContain(2);
    expect(flaggedIndexes).toContain(3);
    expect(flaggedIndexes).toContain(4);
    expect(flaggedIndexes).toContain(5);
    expect(flaggedIndexes).toContain(6);
    expect(flaggedIndexes).toContain(7);
  });

  it('produces zero false positives across all 4 built-in demo scenarios', () => {
    expect(detectScenarioCredentials(createSandboxDemoScenario())).toHaveLength(0);
    expect(detectScenarioCredentials(createPhase2DemoBundle().scenario)).toHaveLength(0);
    expect(detectScenarioCredentials(createPhase3DemoBundle())).toHaveLength(0);
    expect(detectScenarioCredentials(createPhase4DemoBundle().scenario)).toHaveLength(0);
  });
});
