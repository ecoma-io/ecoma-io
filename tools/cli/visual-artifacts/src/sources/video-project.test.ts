import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_FPS,
  checkArgs,
  effectiveFps,
  findExternalUrls,
  infoArgs,
  parseInfoJson,
  rootCompositionsOf,
  videoSubprocessTimeoutMs,
} from './video-project';

const INFO_JSON = {
  name: 'video-mini',
  resolution: '320x240',
  width: 320,
  height: 240,
  duration: 1,
  elements: 3,
  tracks: 1,
  types: ['block'],
  size: 1200,
  _meta: { version: '0.10.25', generatedAt: '2026-12-09T00:00:00.000Z' },
};

describe('parseInfoJson', () => {
  it('parses the required fields from a serialized info --json document and ignores _meta', () => {
    const info = parseInfoJson(JSON.stringify(INFO_JSON));
    expect(info).toEqual({
      name: 'video-mini',
      width: 320,
      height: 240,
      duration: 1,
    });
  });

  it('returns undefined for output missing a required field', () => {
    for (const field of ['name', 'width', 'height', 'duration'] as const) {
      const partial = { ...INFO_JSON, [field]: undefined };
      expect(parseInfoJson(JSON.stringify(partial))).toBeUndefined();
    }
  });

  it('returns undefined for invalid JSON, non-objects and invalid field types', () => {
    expect(parseInfoJson('not json {')).toBeUndefined();
    expect(parseInfoJson('[]')).toBeUndefined();
    expect(parseInfoJson('null')).toBeUndefined();
    expect(
      parseInfoJson(JSON.stringify({ ...INFO_JSON, width: '320' })),
    ).toBeUndefined();
    expect(
      parseInfoJson(JSON.stringify({ ...INFO_JSON, duration: 0 })),
    ).toBeUndefined();
    expect(
      parseInfoJson(JSON.stringify({ ...INFO_JSON, name: '' })),
    ).toBeUndefined();
  });
});

describe('rootCompositionsOf', () => {
  it('collects the single root composition with its data-fps', () => {
    const html = `<html><body><div data-composition-id="mini" data-fps="29.97"></div></body></html>`;
    expect(rootCompositionsOf(html)).toEqual([{ id: 'mini', dataFps: 29.97 }]);
  });

  it('skips nested compositions declared via data-composition-src', () => {
    const html = `<html><body><div data-composition-id="outer"><div data-composition-src="inner.html" data-composition-id="inner"></div></div></body></html>`;
    expect(rootCompositionsOf(html)).toEqual([
      { id: 'outer', dataFps: undefined },
    ]);
  });

  it('counts inline-nested compositions as non-roots of their outer composition', () => {
    const html = `<html><body><div data-composition-id="outer"><div data-composition-id="inner"></div></div></body></html>`;
    expect(rootCompositionsOf(html)).toEqual([
      { id: 'outer', dataFps: undefined },
    ]);
  });

  it('returns every root composition when several declare a composition id', () => {
    const html = `<html><body><div data-composition-id="a"></div><div data-composition-id="b"></div></body></html>`;
    expect(rootCompositionsOf(html)).toEqual([
      { id: 'a', dataFps: undefined },
      { id: 'b', dataFps: undefined },
    ]);
  });

  it('returns an empty list for markup without compositions', () => {
    expect(rootCompositionsOf('<html><body><p>none</p></body></html>')).toEqual(
      [],
    );
  });

  it('keeps only positive finite data-fps values', () => {
    const html = `<div data-composition-id="a" data-fps="0"></div><div data-composition-id="b" data-fps="abc"></div><div data-composition-id="c" data-fps="24"></div><div data-composition-id="d"></div>`;
    expect(rootCompositionsOf(html)).toEqual([
      { id: 'a', dataFps: undefined },
      { id: 'b', dataFps: undefined },
      { id: 'c', dataFps: 24 },
      { id: 'd', dataFps: undefined },
    ]);
  });
});

describe('effectiveFps', () => {
  it('falls back to the default fps when the composition declares none or zero', () => {
    expect(effectiveFps(undefined)).toBe(DEFAULT_FPS);
    expect(effectiveFps(0)).toBe(DEFAULT_FPS);
  });

  it('keeps the declared fps when positive', () => {
    expect(effectiveFps(24)).toBe(24);
    expect(effectiveFps(29.97)).toBe(29.97);
  });
});

describe('adapter subprocess argv', () => {
  it('builds the info argv', () => {
    expect(infoArgs()).toEqual(['info', '--json']);
  });

  it('builds the check argv without cache or browser gpu', () => {
    expect(checkArgs()).toEqual(['check', '--no-cache', '--no-browser-gpu']);
  });
});

describe('videoSubprocessTimeoutMs', () => {
  afterEach(() => {
    delete process.env.VA_VIDEO_CHECK_TIMEOUT_MS;
  });

  it('uses the default when the env var is unset', () => {
    expect(videoSubprocessTimeoutMs(120_000)).toBe(120_000);
    expect(videoSubprocessTimeoutMs(60_000)).toBe(60_000);
  });

  it('uses the default when the env var does not parse to a positive integer', () => {
    for (const value of ['abc', '0', '-5', '']) {
      process.env.VA_VIDEO_CHECK_TIMEOUT_MS = value;
      expect(videoSubprocessTimeoutMs(120_000)).toBe(120_000);
    }
  });

  it('uses a positive parsed env value', () => {
    process.env.VA_VIDEO_CHECK_TIMEOUT_MS = '500';
    expect(videoSubprocessTimeoutMs(120_000)).toBe(500);
  });
});

describe('findExternalUrls', () => {
  it('finds absolute http(s) URLs and protocol-relative URLs', () => {
    const html = `<html><body><script src="https://cdn.example/x.js"></script><img src="//img.example/p.png"><a href="http://plain.example/a">link</a></body></html>`;
    const urls = findExternalUrls(html);

    expect(urls).toHaveLength(3);
    expect(urls[0]).toBe('https://cdn.example/x.js');
    expect(urls[1]).toBe('//img.example/p.png');
    expect(urls[2]).toBe('http://plain.example/a');
  });

  it('ignores same-origin paths, data URLs, anchors and bare // comments', () => {
    const html = `<html><body><script src="/local.js"></script><img src="data:image/png;base64,AAAA"><a href="#anchor">a</a><a href="./sibling.html">b</a><script>const note = "// not a url";</script></body></html>`;

    expect(findExternalUrls(html)).toEqual([]);
  });

  it('finds URLs in attributes and in inline text alike', () => {
    const html = `<html><body><div data-note="fetched from https://cdn.example/x.js">see //mirror.example/y.js</div></body></html>`;
    const urls = findExternalUrls(html);

    expect(urls).toHaveLength(2);
  });
});
