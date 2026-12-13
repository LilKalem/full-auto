import { matchWildcardText } from './text-match';

export interface FrameSummary {
  frameId: number;
  url: string;
  parentFrameId: number;
}

export interface ParsedIframeTarget {
  frameFilter: string | null;
  frameIndex: number | null;
  selector: string;
}

export function parseIframeTarget(raw: string): ParsedIframeTarget {
  const trimmed = raw.trim();
  const sepIdx = trimmed.indexOf('>>');
  if (sepIdx === -1) {
    return { frameFilter: null, frameIndex: null, selector: trimmed };
  }

  const head = trimmed.slice(0, sepIdx).trim();
  const selector = trimmed.slice(sepIdx + 2).trim();

  const indexMatch = /^frame\s*:\s*(\d+)$/i.exec(head);
  if (indexMatch) {
    const oneBased = Number.parseInt(indexMatch[1], 10);
    return {
      frameFilter: null,
      frameIndex: Number.isFinite(oneBased) && oneBased >= 1 ? oneBased - 1 : 0,
      selector,
    };
  }

  return {
    frameFilter: head || null,
    frameIndex: null,
    selector,
  };
}

export function filterChildFrames(
  frames: FrameSummary[],
  parsed: ParsedIframeTarget
): FrameSummary[] {
  const children = frames.filter((f) => f.frameId !== 0);
  if (parsed.frameIndex !== null) {
    const target = children[parsed.frameIndex];
    return target ? [target] : [];
  }
  if (parsed.frameFilter) {
    const pattern = parsed.frameFilter.includes('*')
      ? parsed.frameFilter
      : `*${parsed.frameFilter}*`;
    return children.filter((f) => matchWildcardText(f.url, pattern));
  }
  return children;
}
