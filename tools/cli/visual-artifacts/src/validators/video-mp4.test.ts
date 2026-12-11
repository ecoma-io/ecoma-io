import { describe, expect, it } from 'vitest';

import {
  parseProbe,
  packetCountFindings,
  packetCountOf,
  probeFindings,
  type VideoProbe,
} from './video-mp4';

const PROBE_JSON = {
  streams: [
    {
      index: 0,
      codec_name: 'h264',
      codec_type: 'video',
      width: 320,
      height: 240,
      r_frame_rate: '30/1',
      duration: '1.000000',
    },
    {
      index: 1,
      codec_name: 'aac',
      codec_type: 'audio',
    },
  ],
  format: {
    filename: 'artifact.mp4',
    duration: '1.000000',
    size: '2600',
  },
};

const EXPECTED = { fps: 30, width: 320, height: 240, duration_s: 1 };

describe('parseProbe', () => {
  it('parses codec, dimensions, fps and duration from an ffprobe document', () => {
    expect(parseProbe(PROBE_JSON)).toEqual({
      codecName: 'h264',
      width: 320,
      height: 240,
      fps: 30,
      durationS: 1,
    });
  });

  it('parses fractional r_frame_rate values', () => {
    const probe = parseProbe({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1,
          height: 1,
          r_frame_rate: '2997/100',
        },
      ],
      format: { duration: '1.0' },
    });
    expect(probe?.fps).toBeCloseTo(29.97, 6);
  });

  it('returns undefined when the video stream or container facts are missing', () => {
    expect(parseProbe({ streams: [] })).toBeUndefined();
    expect(
      parseProbe({ streams: [{ codec_type: 'audio', codec_name: 'aac' }] }),
    ).toBeUndefined();
    expect(
      parseProbe({
        streams: [
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 320,
            height: 240,
            r_frame_rate: 'abc',
          },
        ],
        format: { duration: '1.0' },
      }),
    ).toBeUndefined();
    expect(
      parseProbe({
        streams: [
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 320,
            height: 240,
            r_frame_rate: '30/1',
          },
        ],
      }),
    ).toBeUndefined();
    expect(
      parseProbe({
        streams: [
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 320,
            height: 240,
            r_frame_rate: '30/1',
          },
        ],
        format: { duration: 'abc' },
      }),
    ).toBeUndefined();
  });
});

describe('probeFindings', () => {
  const probe: VideoProbe = {
    codecName: 'h264',
    width: 320,
    height: 240,
    fps: 30,
    durationS: 1,
  };

  it('passes an output that matches the expected render block', () => {
    expect(probeFindings(probe, EXPECTED)).toEqual([]);
  });

  it('fails the duration when it drifts by more than 0.1s', () => {
    expect(probeFindings({ ...probe, durationS: 1.2 }, EXPECTED)).toHaveLength(
      1,
    );
    expect(probeFindings({ ...probe, durationS: 1.05 }, EXPECTED)).toEqual([]);
  });

  it('fails mismatched width, height and fps', () => {
    for (const mutated of [
      { ...probe, width: 640 },
      { ...probe, height: 480 },
      { ...probe, fps: 24 },
    ]) {
      expect(probeFindings(mutated, EXPECTED)).toHaveLength(1);
    }
  });

  it('fails a codec other than h264', () => {
    const findings = probeFindings({ ...probe, codecName: 'vp9' }, EXPECTED);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('vp9');
  });

  it('fails when the output cannot be probed at all', () => {
    const findings = probeFindings(undefined, EXPECTED);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe('VA-VIDEO-OUTPUT-INVALID');
  });
});

describe('packetCountOf', () => {
  it('reads the packet count from the video stream as a number or string', () => {
    expect(
      packetCountOf({
        streams: [{ codec_type: 'video', nb_read_packets: 30 }],
      }),
    ).toBe(30);
    expect(
      packetCountOf({
        streams: [{ codec_type: 'video', nb_read_packets: '30' }],
      }),
    ).toBe(30);
  });

  it('returns undefined without a video stream or an integer count', () => {
    expect(packetCountOf({ streams: [] })).toBeUndefined();
    expect(packetCountOf({})).toBeUndefined();
    expect(
      packetCountOf({
        streams: [{ codec_type: 'video', nb_read_packets: 'abc' }],
      }),
    ).toBeUndefined();
    expect(
      packetCountOf({
        streams: [{ codec_type: 'video', nb_read_packets: -1 }],
      }),
    ).toBeUndefined();
  });
});

describe('packetCountFindings', () => {
  it('passes when the packet count matches the render target', () => {
    expect(packetCountFindings(30, EXPECTED)).toEqual([]);
    expect(packetCountFindings(32, EXPECTED)).toEqual([]);
  });

  it('fails a zero packet count and an unreadable count', () => {
    expect(packetCountFindings(0, EXPECTED)).toHaveLength(1);
    expect(packetCountFindings(undefined, EXPECTED)).toHaveLength(1);
  });

  it('fails a count far from the duration-times-fps target', () => {
    const findings = packetCountFindings(5, EXPECTED);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('render target is 30');
  });
});
