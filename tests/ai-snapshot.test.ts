// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { captureFrameSnapshot, checkSelectorsInFrame } from '../src/content/ai-snapshot';

describe('ai-snapshot & selector preflight', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('captures rich elements, labels, select options, Shadow DOM, hidden file input, tables, and respects privacy', () => {
    document.body.innerHTML = `
      <h1>Form Pengajuan</h1>
      <div role="alert">Data wajib lengkap</div>
      <form id="appForm">
        <label for="emailInput">Alamat Email</label>
        <input id="emailInput" type="email" value="pegawai@kantor.id" required />
        <label for="pwInput">Kata Sandi</label>
        <input id="pwInput" type="password" value="RahasiaBanget!" />
        <select id="citySelect">
          <option value="jkt">Jakarta</option>
          <option value="bdg">Bandung</option>
        </select>
        <input id="docUpload" type="file" style="display:none" />
        <button id="saveBtn">Simpan</button>
        <div role="combobox" id="customCombo" aria-label="Pilih Divisi">IT</div>
      </form>
      <table id="dataTable">
        <thead><tr><th>Nama</th><th>Email</th></tr></thead>
        <tbody><tr><td>Budi</td><td>budi@kantor.id</td></tr></tbody>
      </table>
      <div id="full-auto-overlay-host">
        <button id="shouldBeIgnored">Stop Overlay</button>
      </div>
    `;

    const shadowHost = document.createElement('div');
    shadowHost.id = 'shHost';
    const sr = shadowHost.attachShadow({ mode: 'open' });
    const innerBtn = document.createElement('button');
    innerBtn.className = 'shadow-go';
    innerBtn.textContent = 'Lanjut';
    sr.appendChild(innerBtn);
    document.body.appendChild(shadowHost);

    const priv = captureFrameSnapshot(document, {
      frameId: 0,
      frameIndex: 0,
      privacyMode: true,
    });

    const emailEl = priv.interactive.find((e) => e.selector === '#emailInput');
    expect(emailEl?.label).toBe('Alamat Email');
    expect(emailEl?.required).toBe(true);
    expect(emailEl?.valuePreview).toBe('[MASKED:email]');

    const pwEl = priv.interactive.find((e) => e.selector === '#pwInput');
    expect(pwEl?.valuePreview).toBeUndefined();

    const selectEl = priv.interactive.find((e) => e.selector === '#citySelect');
    expect(selectEl?.suggestedAction).toBe('selectDropdown');
    expect(selectEl?.options).toHaveLength(2);
    expect(selectEl?.options?.[1]).toEqual({ value: 'bdg', text: 'Bandung' });

    const fileEl = priv.interactive.find((e) => e.selector === '#docUpload');
    expect(fileEl?.suggestedAction).toBe('debug_upload');

    const comboEl = priv.interactive.find((e) => e.selector === '#customCombo');
    expect(comboEl?.role).toBe('combobox');

    const shadowEl = priv.interactive.find((e) => e.selector.includes('>>>'));
    expect(shadowEl?.inShadowDom).toBe(true);

    expect(priv.interactive.some((e) => e.selector === '#shouldBeIgnored')).toBe(false);

    expect(priv.tables).toHaveLength(1);
    expect(priv.tables[0].headers).toEqual(['Nama', 'Email']);
    expect(priv.tables[0].sampleRow).toEqual(['[MASKED:text(4)]', '[MASKED:email]']);

    expect(priv.notices.some((n) => n.kind === 'heading' && n.text === 'Form Pengajuan')).toBe(true);
    expect(priv.notices.some((n) => n.kind === 'alert' && n.text === 'Data wajib lengkap')).toBe(true);

    // Privacy OFF still never leaks password value, but keeps non-password input value
    const open = captureFrameSnapshot(document, {
      frameId: 0,
      frameIndex: 0,
      privacyMode: false,
    });
    expect(open.interactive.find((e) => e.selector === '#emailInput')?.valuePreview).toBe('pegawai@kantor.id');
    expect(open.interactive.find((e) => e.selector === '#pwInput')?.valuePreview).toBeUndefined();
  });

  it('checks CSS selectors, invalid syntax, hidden file inputs, and ambiguous vs indexed text queries', () => {
    document.body.innerHTML = `
      <button id="uniqueBtn">Kirim</button>
      <button class="dup">Simpan</button>
      <button class="dup">Simpan</button>
      <input id="fileHidden" type="file" style="display:none" />
    `;

    const hits = checkSelectorsInFrame([
      { id: '1', kind: 'selector', query: '#uniqueBtn' },
      { id: '2', kind: 'selector', query: '.dup' },
      { id: '3', kind: 'selector', query: '#missing' },
      { id: '4', kind: 'selector', query: '#[invalid' },
      { id: '5', kind: 'selector', query: '#fileHidden' },
      { id: '6', kind: 'text', query: 'Simpan' },
      { id: '7', kind: 'text', query: 'Simpan | 2' },
    ]);

    expect(hits[0]).toEqual({ id: '1', matchCount: 1 });
    expect(hits[1]).toEqual({ id: '2', matchCount: 2 });
    expect(hits[2]).toEqual({ id: '3', matchCount: 0 });
    expect(hits[3].matchCount).toBe(-1);
    expect(hits[3].syntaxError).toBeTruthy();
    expect(hits[4]).toEqual({ id: '5', matchCount: 1 });
    expect(hits[5]).toMatchObject({ id: '6', matchCount: 2, totalMatches: 2, hasExplicitIndex: false });
    expect(hits[6]).toMatchObject({ id: '7', matchCount: 1, totalMatches: 2, hasExplicitIndex: true });
  });
});
