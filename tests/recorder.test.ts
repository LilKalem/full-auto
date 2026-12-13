// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDER_HOST_ID, startRecorder, stopRecorder, updateRecorderCount } from '../src/content/recorder';
import { appendRecordedStep } from '../src/shared/scenario-ops';
import type { RecordedStepDraft } from '../src/shared/types';

describe('activity recorder and appendRecordedStep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    stopRecorder();
  });

  afterEach(() => {
    stopRecorder();
    vi.useRealTimers();
  });

  it('records click on button (via inner span), skips text input click, and debounces typing', () => {
    document.body.innerHTML = `
      <input id="userInput" type="text" placeholder="Username" />
      <select id="roleSelect">
        <option value="user">User</option>
        <option value="admin">Admin</option>
      </select>
      <button id="loginBtn"><span class="lbl">Masuk</span></button>
    `;

    const events: RecordedStepDraft[] = [];
    startRecorder(0, {
      onEvent: (draft) => events.push(draft),
      onStopClick: vi.fn(),
    });

    const input = document.querySelector('#userInput') as HTMLInputElement;
    // Focusing text input should NOT record a click step
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events).toHaveLength(0);

    // Rapid typing should debounce into a single type step
    input.value = 'b';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(200);
    input.value = 'budi';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(events).toHaveLength(0);

    vi.advanceTimersByTime(450);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'type',
      param: '#userInput',
      extra: 'budi',
    });

    // Change/blur with same value must NOT duplicate
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur', { bubbles: true }));
    expect(events).toHaveLength(1);

    // Typing then immediately clicking submit flushes type BEFORE click
    input.value = 'budi123';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#loginBtn .lbl')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    );
    expect(events).toHaveLength(3);
    expect(events[1]).toMatchObject({ action: 'type', param: '#userInput', extra: 'budi123' });
    expect(events[2]).toMatchObject({ action: 'click', param: '#loginBtn' });

    // Select dropdown
    const select = document.querySelector('#roleSelect') as HTMLSelectElement;
    select.value = 'admin';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(events[3]).toMatchObject({
      action: 'selectDropdown',
      param: '#roleSelect',
      extra: 'value:admin',
    });

    // Enter / Escape keypress
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(events[4]).toMatchObject({
      action: 'keypress',
      param: 'Enter',
      extra: '#userInput',
    });

    // Badge count updates & clicks inside recorder host are ignored
    updateRecorderCount(5);
    const host = document.getElementById(RECORDER_HOST_ID)!;
    expect(host.shadowRoot?.textContent).toContain('Merekam (5 step)');
    const badge = host.shadowRoot?.querySelector('.badge') as HTMLElement;
    badge.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events).toHaveLength(5);
  });

  it('stops cleanly via floating badge button and merges consecutive type drafts', () => {
    const onStopClick = vi.fn();
    startRecorder(2, {
      onEvent: vi.fn(),
      onStopClick,
    });

    const host = document.getElementById(RECORDER_HOST_ID)!;
    const stopBtn = host.shadowRoot?.querySelector('.stop-btn') as HTMLButtonElement;
    stopBtn.click();
    expect(onStopClick).toHaveBeenCalledTimes(1);
    expect(document.getElementById(RECORDER_HOST_ID)).toBeNull();

    // appendRecordedStep merges consecutive type drafts on same selector
    let steps = appendRecordedStep([], { action: 'type', param: '#q', extra: 'hal' });
    steps = appendRecordedStep(steps, { action: 'type', param: '#q', extra: 'halo dunia' });
    expect(steps).toHaveLength(1);
    expect(steps[0].extra).toBe('halo dunia');

    steps = appendRecordedStep(steps, { action: 'click', param: '#go' });
    expect(steps).toHaveLength(2);
    expect(steps[1].order).toBe(1);
  });

  it('shows hover highlight and action tooltip while recording, and hides on badge or scroll', () => {
    document.body.innerHTML = `
      <input id="userInput" type="text" placeholder="Username" />
      <select id="roleSelect"><option value="a">A</option></select>
      <button id="loginBtn"><span class="lbl">Masuk</span></button>
    `;

    startRecorder(0, {
      onEvent: vi.fn(),
      onStopClick: vi.fn(),
    });

    const host = document.getElementById(RECORDER_HOST_ID)!;
    const highlight = host.shadowRoot?.querySelector('.highlight') as HTMLDivElement;
    const tooltip = host.shadowRoot?.querySelector('.tooltip') as HTMLDivElement;

    document.querySelector('#loginBtn .lbl')!.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 20, clientY: 20 })
    );
    expect(highlight.style.display).toBe('block');
    expect(tooltip.style.display).toBe('block');
    expect(tooltip.textContent).toBe('klik · #loginBtn');

    document.querySelector('#userInput')!.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 30, clientY: 30 })
    );
    expect(tooltip.textContent).toBe('ketik · #userInput');

    document.querySelector('#roleSelect')!.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 40, clientY: 40 })
    );
    expect(tooltip.textContent).toBe('dropdown · #roleSelect');

    // Hovering recorder badge hides highlight (native mousemove is composed: true)
    const badge = host.shadowRoot?.querySelector('.badge') as HTMLElement;
    badge.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 50, clientY: 50 })
    );
    expect(highlight.style.display).toBe('none');
    expect(tooltip.style.display).toBe('none');

    // Show again then verify scroll hides highlight
    document.querySelector('#loginBtn')!.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 20, clientY: 20 })
    );
    expect(highlight.style.display).toBe('block');
    window.dispatchEvent(new Event('scroll'));
    expect(highlight.style.display).toBe('none');
    expect(tooltip.style.display).toBe('none');

    // Uses emerald green highlight theme matching Auto Map / Picker
    const styleText = host.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain('#10b981');
    expect(styleText).toContain('#6ee7b7');

    // Hovering document.body hides highlight instead of outlining whole page
    document.querySelector('#loginBtn')!.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 20, clientY: 20 })
    );
    expect(highlight.style.display).toBe('block');
    document.body.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 })
    );
    expect(highlight.style.display).toBe('none');
  });

  it('avoids duplicate click on label wrapping visible input and flushes draft on stopRecorder(false)', () => {
    document.body.innerHTML = `
      <input id="agreeChk" type="checkbox" />
      <label for="agreeChk" id="agreeLabel">Setuju</label>
      <input id="noteInput" type="text" placeholder="Catatan" />
    `;

    const events: RecordedStepDraft[] = [];
    startRecorder(0, {
      onEvent: (draft) => events.push(draft),
      onStopClick: vi.fn(),
    });

    // Clicking label associated with visible checkbox emits only the checkbox click (no duplicate label click)
    document.querySelector('#agreeLabel')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: 'click', param: '#agreeChk' });

    // Pending type draft is returned by stopRecorder(false) without double-emitting onEvent
    const noteInput = document.querySelector('#noteInput') as HTMLInputElement;
    noteInput.value = 'halo akhir';
    noteInput.dispatchEvent(new Event('input', { bubbles: true }));

    const flushed = stopRecorder(false);
    expect(events).toHaveLength(1);
    expect(flushed).toMatchObject({
      action: 'type',
      param: '#noteInput',
      extra: 'halo akhir',
    });
  });
});
