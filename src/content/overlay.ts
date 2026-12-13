import type { OverlayPayload } from '../shared/types';

export const OVERLAY_HOST_ID = 'full-auto-overlay-host';

export function showOrUpdateOverlay(payload: OverlayPayload, onStopClick: () => void): void {
  if (!payload.visible) {
    hideOverlay();
    return;
  }

  let host = document.getElementById(OVERLAY_HOST_ID);
  let shadow: ShadowRoot;

  if (!host) {
    host = document.createElement('div');
    host.id = OVERLAY_HOST_ID;
    host.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:all;';
    shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        color: #f1f5f9;
        backdrop-filter: blur(2px);
      }
      .card {
        max-width: 420px;
        width: 100%;
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 12px;
        padding: 20px 22px;
        box-shadow: 0 20px 45px rgba(0, 0, 0, 0.5);
        text-align: center;
        display: flex;
        flex-direction: column;
        gap: 10px;
        align-items: center;
      }
      .title {
        font-size: 15px;
        font-weight: 700;
        color: #f8fafc;
      }
      .progress {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        color: #6ee7b7;
        background: rgba(16, 185, 129, 0.14);
        border: 1px solid rgba(16, 185, 129, 0.45);
        padding: 3px 10px;
        border-radius: 999px;
      }
      .stop-btn {
        margin-top: 6px;
        background: #ef4444;
        border: none;
        color: #fff;
        font-size: 12px;
        font-weight: 700;
        padding: 8px 16px;
        border-radius: 8px;
        cursor: pointer;
      }
      .stop-btn:hover {
        background: #dc2626;
      }
    `;

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';

    const card = document.createElement('div');
    card.className = 'card';

    const title = document.createElement('div');
    title.className = 'title';

    const progress = document.createElement('div');
    progress.className = 'progress';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'stop-btn';
    stopBtn.textContent = '■ Hentikan';
    stopBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onStopClick();
    });

    card.append(title, progress, stopBtn);
    backdrop.appendChild(card);
    shadow.append(style, backdrop);

    const mount = document.documentElement || document.body;
    mount.appendChild(host);
  } else {
    shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  }

  const clampedOpacity = Math.min(0.95, Math.max(0.1, payload.opacity));
  const backdrop = shadow.querySelector('.backdrop') as HTMLElement | null;
  if (backdrop) {
    backdrop.style.background = `rgba(15, 23, 42, ${clampedOpacity})`;
  }

  const titleEl = shadow.querySelector('.title') as HTMLElement | null;
  if (titleEl) {
    titleEl.textContent = payload.message || 'Otomasi sedang berjalan...';
  }

  const progressEl = shadow.querySelector('.progress') as HTMLElement | null;
  if (progressEl) {
    if (payload.progressText) {
      progressEl.style.display = 'inline-block';
      progressEl.textContent = payload.progressText;
    } else {
      progressEl.style.display = 'none';
    }
  }
}

export function hideOverlay(): void {
  const host = document.getElementById(OVERLAY_HOST_ID);
  host?.remove();
}
