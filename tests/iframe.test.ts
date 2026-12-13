import { describe, expect, it } from 'vitest';
import { filterChildFrames, parseIframeTarget, type FrameSummary } from '../src/shared/iframe';

const frames: FrameSummary[] = [
  { frameId: 0, url: 'https://portal.example.com/main', parentFrameId: -1 },
  { frameId: 11, url: 'https://portal.example.com/embed/form', parentFrameId: 0 },
  { frameId: 22, url: 'https://pay.bpjs.example/checkout', parentFrameId: 0 },
];

describe('iFrame target parser & child frame filter', () => {
  it('parses direct selector, frame:N, and wildcard URL filters', () => {
    expect(parseIframeTarget('#btn')).toEqual({
      frameFilter: null,
      frameIndex: null,
      selector: '#btn',
    });
    expect(parseIframeTarget('frame:2 >> #payBtn')).toEqual({
      frameFilter: null,
      frameIndex: 1,
      selector: '#payBtn',
    });
    expect(parseIframeTarget('*bpjs* >> input[name="otp"]')).toEqual({
      frameFilter: '*bpjs*',
      frameIndex: null,
      selector: 'input[name="otp"]',
    });
  });

  it('always excludes top frame (frameId 0) and applies index or wildcard filter', () => {
    expect(filterChildFrames(frames, parseIframeTarget('#btn')).map((f) => f.frameId)).toEqual([
      11,
      22,
    ]);
    expect(filterChildFrames(frames, parseIframeTarget('frame:2 >> #btn')).map((f) => f.frameId)).toEqual([
      22,
    ]);
    expect(filterChildFrames(frames, parseIframeTarget('*bpjs* >> #btn')).map((f) => f.frameId)).toEqual([
      22,
    ]);
    expect(filterChildFrames(frames, parseIframeTarget('frame:9 >> #btn'))).toEqual([]);
  });
});
