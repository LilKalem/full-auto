import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectElementsData,
  evaluateDomCondition,
  executeDomAction,
  readElementValue,
} from '../src/content/dom-actions';
import { createStep } from '../src/shared/schema';

describe('DOM action executor (ghosthands-index simulation)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input id="demoInput" type="text" value="" />
      <textarea id="demoTextarea"></textarea>
      <select id="demoSelect">
        <option value="opt1">Pilihan 1 (Opt1)</option>
        <option value="opt2">Pilihan 2 (Opt2)</option>
        <option value="opt3">Pilihan 3 (Opt3)</option>
      </select>
      <button id="btnClickMe">Klik Saya</button>
      <button id="btnSave">💾 Simpan</button>
      <div id="hoverTarget">Arahkan mouse ke sini</div>
      <div id="scrollArea" style="height:100px;overflow:auto;">
        <div style="height:600px;">konten</div>
      </div>
      <div id="scrollTarget">Target</div>
      <div id="hiddenElement" style="display:none;">Muncul!</div>
    `;
  });

  it('executes click and click_by_text', async () => {
    const clicked = vi.fn();
    const saved = vi.fn();
    document.querySelector('#btnClickMe')?.addEventListener('click', clicked);
    document.querySelector('#btnSave')?.addEventListener('click', saved);

    const res1 = await executeDomAction(createStep({ action: 'click', param: '#btnClickMe' }));
    expect(res1.ok).toBe(true);
    expect(clicked).toHaveBeenCalledTimes(1);

    const res2 = await executeDomAction(createStep({ action: 'click_by_text', param: '*Simpan*' }));
    expect(res2.ok).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('types into input/textarea with input+change events and supports append:', async () => {
    const input = document.querySelector('#demoInput') as HTMLInputElement;
    const onInput = vi.fn();
    const onChange = vi.fn();
    input.addEventListener('input', onInput);
    input.addEventListener('change', onChange);

    const r1 = await executeDomAction(
      createStep({ action: 'type', param: '#demoInput', extra: 'Halo' })
    );
    expect(r1.ok).toBe(true);
    expect(input.value).toBe('Halo');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    const r2 = await executeDomAction(
      createStep({ action: 'type', param: '#demoInput', extra: 'append: Dunia' })
    );
    expect(r2.ok).toBe(true);
    expect(input.value).toBe('Halo Dunia');
  });

  it('selects dropdown by text, value: prefix, and shorthand pipe format', async () => {
    const select = document.querySelector('#demoSelect') as HTMLSelectElement;
    const onChange = vi.fn();
    select.addEventListener('change', onChange);

    const r1 = await executeDomAction(
      createStep({ action: 'selectDropdown', param: '#demoSelect', extra: 'Pilihan 2 (Opt2)' })
    );
    expect(r1.ok).toBe(true);
    expect(select.value).toBe('opt2');

    const r2 = await executeDomAction(
      createStep({ action: 'selectDropdown', param: '#demoSelect', extra: 'value:opt3' })
    );
    expect(r2.ok).toBe(true);
    expect(select.value).toBe('opt3');

    const r3 = await executeDomAction(
      createStep({ action: 'selectDropdown', param: '#demoSelect|value:opt1' })
    );
    expect(r3.ok).toBe(true);
    expect(select.value).toBe('opt1');
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('supports scroll intoView, container direction scroll, and page scroll', async () => {
    const target = document.querySelector('#scrollTarget') as HTMLElement;
    const scrollIntoViewMock = vi.fn();
    target.scrollIntoView = scrollIntoViewMock;

    const r1 = await executeDomAction(
      createStep({ action: 'scroll', param: '#scrollTarget|intoView' })
    );
    expect(r1.ok).toBe(true);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

    const area = document.querySelector('#scrollArea') as HTMLElement;
    const r2 = await executeDomAction(
      createStep({ action: 'scroll', param: '#scrollArea|down|120' })
    );
    expect(r2.ok).toBe(true);
    expect(area.scrollTop).toBe(120);

    const pageScrollMock = vi.fn();
    window.scrollBy = pageScrollMock;
    const r3 = await executeDomAction(createStep({ action: 'scroll', param: '300' }));
    expect(r3.ok).toBe(true);
    expect(pageScrollMock).toHaveBeenCalledWith({ top: 300, behavior: 'auto' });
  });

  it('dispatches hover and keypress modifier events', async () => {
    const hovered = vi.fn();
    document.querySelector('#hoverTarget')?.addEventListener('mouseenter', hovered);
    const rHover = await executeDomAction(createStep({ action: 'hover', param: '#hoverTarget' }));
    expect(rHover.ok).toBe(true);
    expect(hovered).toHaveBeenCalledTimes(1);

    const keyEvents: KeyboardEvent[] = [];
    document.querySelector('#demoInput')?.addEventListener('keydown', (e) => {
      keyEvents.push(e as KeyboardEvent);
    });
    const rKey = await executeDomAction(
      createStep({ action: 'keypress', param: 'Control+A', extra: '#demoInput' })
    );
    expect(rKey.ok).toBe(true);
    expect(keyEvents).toHaveLength(1);
    expect(keyEvents[0].ctrlKey).toBe(true);
    expect(keyEvents[0].key).toBe('A');
    expect(keyEvents[0].code).toBe('KeyA');
  });

  it('waits for asynchronously shown element and fails on timeout', async () => {
    const hidden = document.querySelector('#hiddenElement') as HTMLElement;
    setTimeout(() => {
      hidden.style.display = 'block';
    }, 80);

    const rOk = await executeDomAction(
      createStep({ action: 'waitForElement', param: '#hiddenElement', extra: '1000' })
    );
    expect(rOk.ok).toBe(true);

    const rTimeout = await executeDomAction(
      createStep({ action: 'waitForElement', param: '#tidakAda', extra: '200' })
    );
    expect(rTimeout.ok).toBe(false);
    expect(rTimeout.error).toContain('Timeout');
  });

  it('executes click_each across all visible matching elements', async () => {
    document.body.innerHTML += `
      <button class="batch">Item 1</button>
      <button class="batch">Item 2</button>
      <button class="batch" style="display:none">Hidden</button>
    `;
    const clicked: string[] = [];
    document.querySelectorAll('.batch').forEach((btn) => {
      btn.addEventListener('click', () => clicked.push(btn.textContent ?? ''));
    });

    const res = await executeDomAction(
      createStep({ action: 'click_each', param: '.batch', extra: '0' })
    );
    expect(res.ok).toBe(true);
    expect(clicked).toEqual(['Item 1', 'Item 2']);
  });

  it('extracts variable via getVariable (text, value, html, href, attr)', async () => {
    document.body.innerHTML += `
      <div id="varSource" data-custom="ghost-data">
        <span id="varText">Teks contoh: 42</span>
        <input id="varInput" value="Nilai Input" />
        <a id="varLink" href="https://example.com/a">Link</a>
      </div>
    `;

    const rText = await executeDomAction(
      createStep({ action: 'getVariable', param: '#varText|text', extra: 'v1' })
    );
    expect(rText.ok && rText.value).toBe('Teks contoh: 42');

    const rVal = await executeDomAction(
      createStep({ action: 'getVariable', param: '#varInput|value', extra: 'v2' })
    );
    expect(rVal.ok && rVal.value).toBe('Nilai Input');

    const rAttr = await executeDomAction(
      createStep({ action: 'getVariable', param: '#varSource|data-custom', extra: 'v3' })
    );
    expect(rAttr.ok && rAttr.value).toBe('ghost-data');

    const rHref = await executeDomAction(
      createStep({ action: 'getVariable', param: '#varLink|href', extra: 'v4' })
    );
    expect(rHref.ok && rHref.value).toBe('https://example.com/a');
  });

  it('evaluates DOM conditions accurately', () => {
    document.body.innerHTML += `<div id="counter">2</div><div id="ghost" style="display:none">hi</div>`;
    expect(evaluateDomCondition('exists #counter')).toEqual({ ok: true, matched: true });
    expect(evaluateDomCondition('not_exists #none')).toEqual({ ok: true, matched: true });
    expect(evaluateDomCondition('visible #ghost')).toEqual({ ok: true, matched: false });
    expect(evaluateDomCondition('text #counter < 3')).toEqual({ ok: true, matched: true });
    expect(evaluateDomCondition('text #counter == 5')).toEqual({ ok: true, matched: false });
  });

  it('collects multiple elements and reads single element value snapshot', () => {
    document.body.innerHTML += `
      <button class="col-item" data-code="A">Satu</button>
      <button class="col-item" data-code="B">Dua</button>
      <input id="snapInput" value="awal" />
    `;
    expect(collectElementsData('.col-item', 'text')).toEqual({
      ok: true,
      values: ['Satu', 'Dua'],
      message: 'Collect 2 item dari ".col-item".',
    });
    expect(collectElementsData('.col-item', 'data-code').values).toEqual(['A', 'B']);
    expect(readElementValue('#snapInput')).toEqual({ ok: true, value: 'awal' });
    expect(readElementValue('#demoSelect')).toEqual({ ok: true, value: 'opt1' });
  });
});
