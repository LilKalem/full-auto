// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeRepeatingSelector,
  generateBestSelector,
  isDynamicId,
  PICKER_HOST_ID,
  scanInteractiveElements,
  startPicker,
  stopPicker,
} from '../src/content/picker';

describe('picker, suggest scanner, and auto map', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    stopPicker();
  });

  afterEach(() => {
    stopPicker();
  });

  it('detects dynamic framework IDs accurately', () => {
    expect(isDynamicId('react-select-123')).toBe(true);
    expect(isDynamicId('item-998877')).toBe(true);
    expect(isDynamicId(':r1a:')).toBe(true);
    expect(isDynamicId('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isDynamicId('loginBtn')).toBe(false);
    expect(isDynamicId('btnLoop-1')).toBe(false);
  });

  it('generates stable selectors in priority order and pierces open Shadow DOM', () => {
    document.body.innerHTML = `
      <form id="loginForm">
        <button id="submitBtn" class="btn primary">Kirim</button>
        <input id="react-select-123" data-testid="email-field" name="email" type="text" />
        <input id="item-998877" name="username" type="text" />
        <button aria-label="Tutup dialog" class="active css-1a2b3c4">X</button>
        <button class="active css-1a2b3c4 action-save">Simpan</button>
      </form>
      <div id="list">
        <span class="badge">Satu</span>
        <span class="badge">Dua</span>
      </div>
    `;

    expect(generateBestSelector(document.querySelector('#submitBtn')!)).toBe('#submitBtn');
    expect(generateBestSelector(document.querySelector('[data-testid="email-field"]')!)).toBe(
      '[data-testid="email-field"]'
    );
    expect(generateBestSelector(document.querySelector('input[name="username"]')!)).toBe(
      'input[name="username"]'
    );
    expect(generateBestSelector(document.querySelector('[aria-label="Tutup dialog"]')!)).toBe(
      'button[aria-label="Tutup dialog"]'
    );
    expect(generateBestSelector(document.querySelector('.action-save')!)).toBe(
      'button.action-save'
    );

    const secondBadge = document.querySelectorAll('#list .badge')[1];
    expect(generateBestSelector(secondBadge)).toContain(':nth-of-type(2)');

    // Open Shadow DOM piercing
    const host = document.createElement('div');
    host.id = 'widgetHost';
    const shadow = host.attachShadow({ mode: 'open' });
    const innerBtn = document.createElement('button');
    innerBtn.className = 'inner-action';
    innerBtn.textContent = 'Jalankan';
    shadow.appendChild(innerBtn);
    document.body.appendChild(host);

    expect(generateBestSelector(innerBtn)).toBe('#widgetHost >>> button.inner-action');
  });

  it('scans visible interactive elements including Shadow DOM and skips picker host', () => {
    document.body.innerHTML = `
      <button id="btnOk">OK</button>
      <button id="btnHidden" style="display:none">Tersembunyi</button>
      <input id="emailInput" type="email" placeholder="Email" />
      <a id="docsLink" href="https://example.com">Docs</a>
      <select id="roleSelect"><option>Admin</option></select>
    `;

    const shadowHost = document.createElement('div');
    shadowHost.id = 'cardHost';
    const sr = shadowHost.attachShadow({ mode: 'open' });
    const shadowBtn = document.createElement('button');
    shadowBtn.className = 'shadow-confirm';
    shadowBtn.textContent = 'Konfirmasi';
    sr.appendChild(shadowBtn);
    document.body.appendChild(shadowHost);

    // Picker host should be ignored
    const pickerHost = document.createElement('div');
    pickerHost.id = PICKER_HOST_ID;
    const psr = pickerHost.attachShadow({ mode: 'open' });
    const hudBtn = document.createElement('button');
    hudBtn.textContent = 'Batal';
    psr.appendChild(hudBtn);
    document.body.appendChild(pickerHost);

    const items = scanInteractiveElements(document);
    const selectors = items.map((i) => i.selector);

    expect(selectors).toContain('#btnOk');
    expect(selectors).toContain('#emailInput');
    expect(selectors).toContain('#docsLink');
    expect(selectors).toContain('#roleSelect');
    expect(selectors).toContain('#cardHost >>> button.shadow-confirm');
    expect(selectors).not.toContain('#btnHidden');
    expect(items.some((i) => i.label === 'Batal')).toBe(false);
    expect(items.find((i) => i.selector.includes('>>>'))?.inShadowDom).toBe(true);
  });

  it('computes repeating selectors for buttons, table columns, cards, and shadow items', () => {
    document.body.innerHTML = `
      <div id="btns">
        <button class="loop-btn">A</button>
        <button class="loop-btn">B</button>
        <button class="loop-btn">C</button>
      </div>
      <table id="dataTbl">
        <thead><tr><th>Nama</th><th>Harga</th></tr></thead>
        <tbody>
          <tr><td>Apel</td><td>10000</td></tr>
          <tr><td>Jeruk</td><td>15000</td></tr>
          <tr><td>Mangga</td><td>20000</td></tr>
        </tbody>
      </table>
      <div id="cards">
        <div class="card"><h3 class="title">Produk 1</h3></div>
        <div class="card"><h3 class="title">Produk 2</h3></div>
      </div>
      <p id="alone">Sendiri</p>
      <div id="other"><span>Beda</span></div>
    `;

    const loopBtns = document.querySelectorAll('.loop-btn');
    const btnRes = computeRepeatingSelector(loopBtns[0], loopBtns[1]);
    expect(btnRes).not.toBeNull();
    expect(btnRes?.values).toEqual(['A', 'B', 'C']);

    const priceCells = document.querySelectorAll('#dataTbl tbody tr td:nth-of-type(2)');
    const tblRes = computeRepeatingSelector(priceCells[0], priceCells[1]);
    expect(tblRes).not.toBeNull();
    expect(tblRes?.values).toEqual(['10000', '15000', '20000']);
    expect(tblRes?.headerHint).toBe('Harga');

    const titles = document.querySelectorAll('#cards .card .title');
    const cardRes = computeRepeatingSelector(titles[0], titles[1]);
    expect(cardRes).not.toBeNull();
    expect(cardRes?.values).toEqual(['Produk 1', 'Produk 2']);

    // Shadow DOM repeating items
    const host = document.createElement('div');
    host.id = 'listHost';
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<ul><li class="item">X</li><li class="item">Y</li></ul>';
    document.body.appendChild(host);
    const items = sr.querySelectorAll('.item');
    const shadowRes = computeRepeatingSelector(items[0], items[1]);
    expect(shadowRes).not.toBeNull();
    expect(shadowRes?.selector.startsWith('#listHost >>>')).toBe(true);
    expect(shadowRes?.values).toEqual(['X', 'Y']);

    // Unrelated elements return null
    expect(
      computeRepeatingSelector(
        document.querySelector('#alone')!,
        document.querySelector('#other span')!
      )
    ).toBeNull();
  });

  it('handles single, pick_data, auto_map, and Escape cancel lifecycle cleanly', () => {
    document.body.innerHTML = `
      <button id="targetA">Item A</button>
      <div id="group">
        <span class="row-val">10</span>
        <span class="row-val">20</span>
      </div>
    `;

    // Single mode
    const onPicked = vi.fn();
    const onCancelled = vi.fn();
    startPicker('single', {
      onPicked,
      onAutoMapped: vi.fn(),
      onCancelled,
      onError: vi.fn(),
    });
    expect(document.getElementById(PICKER_HOST_ID)).not.toBeNull();
    document.querySelector('#targetA')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(onPicked).toHaveBeenCalledTimes(1);
    expect(onPicked.mock.calls[0][0]).toBe('single');
    expect(onPicked.mock.calls[0][1].selector).toBe('#targetA');
    expect(document.getElementById(PICKER_HOST_ID)).toBeNull();

    // Pick data mode stays active until Escape
    const onDataPicked = vi.fn();
    const onDataCancelled = vi.fn();
    startPicker('pick_data', {
      onPicked: onDataPicked,
      onAutoMapped: vi.fn(),
      onCancelled: onDataCancelled,
      onError: vi.fn(),
    });
    const rowVals = document.querySelectorAll('.row-val');
    rowVals[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    rowVals[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onDataPicked).toHaveBeenCalledTimes(2);
    expect(document.getElementById(PICKER_HOST_ID)).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onDataCancelled).toHaveBeenCalledTimes(1);
    expect(document.getElementById(PICKER_HOST_ID)).toBeNull();

    // Auto map mode completes on 2nd click (and handles scroll safely after 1st pick)
    const onAutoMapped = vi.fn();
    startPicker('auto_map', {
      onPicked: vi.fn(),
      onAutoMapped,
      onCancelled: vi.fn(),
      onError: vi.fn(),
    });
    rowVals[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onAutoMapped).not.toHaveBeenCalled();

    const pickerHost = document.getElementById(PICKER_HOST_ID)!;
    const pHighlight = pickerHost.shadowRoot?.querySelector('.highlight') as HTMLDivElement;
    const pTooltip = pickerHost.shadowRoot?.querySelector('.tooltip') as HTMLDivElement;
    pHighlight.style.display = 'block';
    pTooltip.style.display = 'block';
    window.dispatchEvent(new Event('scroll'));
    expect(pHighlight.style.display).toBe('none');
    expect(pTooltip.style.display).toBe('none');

    rowVals[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onAutoMapped).toHaveBeenCalledTimes(1);
    expect(onAutoMapped.mock.calls[0][0].values).toEqual(['10', '20']);
    expect(document.getElementById(PICKER_HOST_ID)).toBeNull();
  });
});
