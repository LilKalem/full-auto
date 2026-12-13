import type { BgToContentMessage, ContentToBgMessage } from '../shared/types';
import { captureFrameSnapshot, checkSelectorsInFrame } from './ai-snapshot';
import {
  collectElementsData,
  evaluateDomCondition,
  executeDomAction,
  getElementHref,
  readElementValue,
} from './dom-actions';
import { hideOverlay, showOrUpdateOverlay } from './overlay';
import { scanInteractiveElements, startPicker, stopPicker } from './picker';
import { startRecorder, stopRecorder, updateRecorderCount } from './recorder';

const GUARD_KEY = '__FULL_AUTO_CONTENT_LOADED__';
const g = globalThis as Record<string, unknown>;

if (!g[GUARD_KEY]) {
  g[GUARD_KEY] = true;

  chrome.runtime.onMessage.addListener((message: BgToContentMessage, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'PING') {
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'OVERLAY_UPDATE') {
      try {
        if (message.payload.visible) {
          showOrUpdateOverlay(message.payload, () => {
            void chrome.runtime.sendMessage({ type: 'STOP_RUN_FROM_PAGE' } satisfies ContentToBgMessage);
          });
        } else {
          hideOverlay();
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (
      message.type === 'PICKER_START' ||
      message.type === 'PICKER_STOP' ||
      message.type === 'SUGGEST_SCAN' ||
      message.type === 'RECORDER_START' ||
      message.type === 'RECORDER_UPDATE_COUNT' ||
      message.type === 'RECORDER_STOP'
    ) {
      if (window !== window.top) {
        return false;
      }

      try {
        if (message.type === 'PICKER_START') {
          stopRecorder();
          startPicker(message.mode, {
            onPicked: (mode, item) => {
              void chrome.runtime.sendMessage({
                type: 'PICKER_PICKED',
                mode,
                item,
              } satisfies ContentToBgMessage);
            },
            onAutoMapped: (result) => {
              void chrome.runtime.sendMessage({
                type: 'PICKER_AUTO_MAPPED',
                selector: result.selector,
                values: result.values,
                headerHint: result.headerHint,
              } satisfies ContentToBgMessage);
            },
            onCancelled: () => {
              void chrome.runtime.sendMessage({
                type: 'PICKER_CANCELLED',
              } satisfies ContentToBgMessage);
            },
            onError: (error) => {
              void chrome.runtime.sendMessage({
                type: 'PICKER_ERROR',
                error,
              } satisfies ContentToBgMessage);
            },
          });
          sendResponse({ ok: true });
          return false;
        }

        if (message.type === 'PICKER_STOP') {
          stopPicker();
          sendResponse({ ok: true });
          return false;
        }

        if (message.type === 'SUGGEST_SCAN') {
          const items = scanInteractiveElements(document);
          sendResponse({ ok: true, items });
          return false;
        }

        if (message.type === 'RECORDER_START') {
          stopPicker();
          startRecorder(message.count, {
            onEvent: (draft) => {
              void chrome.runtime.sendMessage({
                type: 'RECORDER_EVENT',
                draft,
              } satisfies ContentToBgMessage);
            },
            onStopClick: () => {
              void chrome.runtime.sendMessage({
                type: 'RECORDER_STOP_FROM_PAGE',
              } satisfies ContentToBgMessage);
            },
          });
          sendResponse({ ok: true });
          return false;
        }

        if (message.type === 'RECORDER_UPDATE_COUNT') {
          updateRecorderCount(message.count);
          sendResponse({ ok: true });
          return false;
        }

        if (message.type === 'RECORDER_STOP') {
          const flushedDraft = stopRecorder(false);
          sendResponse({ ok: true, flushedDraft });
          return false;
        }
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
    }

    if (message.type === 'AI_CAPTURE_FRAME_SNAPSHOT') {
      try {
        const frame = captureFrameSnapshot(document, {
          frameId: 0,
          frameIndex: 0,
          privacyMode: message.privacyMode,
          maxInteractive: message.maxInteractive,
        });
        sendResponse({ ok: true, frame });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'AI_CHECK_SELECTORS') {
      try {
        const hits = checkSelectorsInFrame(message.queries, document);
        sendResponse({ ok: true, hits });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'COLLECT_DATA') {
      try {
        sendResponse(collectElementsData(message.selector, message.mode));
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'READ_ELEMENT_VALUE') {
      try {
        sendResponse(readElementValue(message.selector));
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'GET_ELEMENT_URL') {
      try {
        sendResponse(getElementHref(message.selector));
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'EVALUATE_CONDITION') {
      try {
        sendResponse(evaluateDomCondition(message.expr));
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }

    if (message.type === 'EXECUTE_DOM_ACTION') {
      executeDomAction(message.step, message.defaultTimeoutMs)
        .then((res) => sendResponse(res))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      return true;
    }

    return false;
  });
}
