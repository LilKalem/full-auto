import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findElementsByText, queryElementsDeep } from '../src/content/selector';

describe('selector & deep shadow DOM lookup', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('finds elements via CSS and XPath', () => {
    document.body.innerHTML = `
      <div class="box">
        <button id="saveBtn">Simpan</button>
        <button class="alt">Batal</button>
      </div>
    `;

    expect(queryElementsDeep('#saveBtn')).toHaveLength(1);
    expect(queryElementsDeep('.alt')[0]?.textContent).toBe('Batal');

    // happy-dom has no native document.evaluate, so verify XPath delegation with a faithful stub
    const saveBtn = document.querySelector('#saveBtn') as Element;
    const evalMock = vi.fn((expr: string) => ({
      snapshotLength: expr.includes('saveBtn') ? 1 : 0,
      snapshotItem: () => saveBtn,
    }));
    const originalEvaluate = document.evaluate;
    Object.defineProperty(document, 'evaluate', { configurable: true, value: evalMock });
    try {
      expect(queryElementsDeep('xpath://button[@id="saveBtn"]')[0]?.id).toBe('saveBtn');
      expect(evalMock).toHaveBeenCalledWith('//button[@id="saveBtn"]', document, null, 7, null);
    } finally {
      Object.defineProperty(document, 'evaluate', { configurable: true, value: originalEvaluate });
    }
  });

  it('pierces open shadow roots via >>> and automatic fallback', () => {
    const host = document.createElement('div');
    host.id = 'shadowHost';
    const shadow = host.attachShadow({ mode: 'open' });
    const innerBtn = document.createElement('button');
    innerBtn.className = 'shadow-btn';
    innerBtn.textContent = 'Di Dalam Shadow';
    shadow.appendChild(innerBtn);
    document.body.appendChild(host);

    const explicit = queryElementsDeep('#shadowHost >>> button.shadow-btn');
    expect(explicit).toHaveLength(1);
    expect(explicit[0]).toBe(innerBtn);

    const autoDeep = queryElementsDeep('button.shadow-btn');
    expect(autoDeep).toHaveLength(1);
    expect(autoDeep[0]).toBe(innerBtn);
  });

  it('avoids matching ancestor wrapper div in findElementsByText and respects index', () => {
    document.body.innerHTML = `
      <div id="wrapper">
        <div>
          <button id="b1">Simpan</button>
        </div>
        <button id="b2">Simpan</button>
        <button id="b3" style="display:none">Simpan</button>
      </div>
    `;

    const first = findElementsByText('Simpan');
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe('b1');

    const second = findElementsByText('Simpan | 2');
    expect(second).toHaveLength(1);
    expect(second[0].id).toBe('b2');

    const last = findElementsByText('Simpan | last');
    expect(last).toHaveLength(1);
    expect(last[0].id).toBe('b2');
  });
});
