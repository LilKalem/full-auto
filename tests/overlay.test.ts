import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hideOverlay, OVERLAY_HOST_ID, showOrUpdateOverlay } from '../src/content/overlay';

describe('Shadow Root execution overlay', () => {
  beforeEach(() => {
    hideOverlay();
  });

  it('mounts Shadow Root overlay, updates text/opacity, invokes stop, and unmounts cleanly', () => {
    const onStop = vi.fn();

    showOrUpdateOverlay(
      { visible: true, opacity: 0.75, message: 'Sedang proses...', progressText: 'Step 2/5' },
      onStop
    );

    const host = document.getElementById(OVERLAY_HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).not.toBeNull();
    expect(host?.shadowRoot?.querySelector('.title')?.textContent).toBe('Sedang proses...');
    expect(host?.shadowRoot?.querySelector('.progress')?.textContent).toBe('Step 2/5');

    // Update existing overlay without duplicating host
    showOrUpdateOverlay(
      { visible: true, opacity: 0.5, message: 'Update pesan', progressText: 'Step 3/5' },
      onStop
    );
    expect(document.querySelectorAll(`#${OVERLAY_HOST_ID}`)).toHaveLength(1);
    expect(host?.shadowRoot?.querySelector('.title')?.textContent).toBe('Update pesan');
    expect(host?.shadowRoot?.querySelector('.progress')?.textContent).toBe('Step 3/5');

    // Click stop button inside Shadow Root
    const stopBtn = host?.shadowRoot?.querySelector('.stop-btn') as HTMLButtonElement;
    stopBtn.click();
    expect(onStop).toHaveBeenCalledTimes(1);

    // Hide removes host from DOM
    hideOverlay();
    expect(document.getElementById(OVERLAY_HOST_ID)).toBeNull();
  });
});
