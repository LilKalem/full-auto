import { isElementVisible, queryElementsDeep } from './selector';

export function waitForElement(selector: string, timeoutMs = 30000): Promise<Element> {
  const trimmed = selector.trim();
  if (!trimmed) {
    return Promise.reject(new Error('Selector waitForElement tidak boleh kosong.'));
  }

  const findVisible = (): Element | null => {
    const matches = queryElementsDeep(trimmed);
    return matches.find((el) => isElementVisible(el)) ?? null;
  };

  const immediate = findVisible();
  if (immediate) return Promise.resolve(immediate);

  const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 30000;

  return new Promise<Element>((resolve, reject) => {
    let done = false;

    const cleanup = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearInterval(intervalId);
      clearTimeout(timerId);
    };

    const check = () => {
      if (done) return;
      try {
        const el = findVisible();
        if (el) {
          cleanup();
          resolve(el);
        }
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const observer = new MutationObserver(check);
    observer.observe(document.documentElement || document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });

    const intervalId = window.setInterval(check, 150);
    const timerId = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout (${effectiveTimeout}ms): elemen "${trimmed}" tidak muncul.`));
    }, effectiveTimeout);
  });
}
