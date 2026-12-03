import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FRAME_COUNT = 30;
const FRAME_WIDTH = 720;
const FRAME_HEIGHT = 405;
const FRAME_DIR = join(process.cwd(), 'public', 'scroll-scrub');

const expectedFrameNames = Array.from({ length: FRAME_COUNT }, (_, index) =>
  `frame-${String(index + 1).padStart(3, '0')}.webp`
);

function readWebpSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') {
    return null;
  }
  if (bytes.subarray(8, 12).toString('ascii') !== 'WEBP') {
    return null;
  }

  const fourcc = bytes.subarray(12, 16).toString('ascii');

  if (fourcc === 'VP8X') {
    return {
      width: 1 + bytes.readUIntLE(24, 3),
      height: 1 + bytes.readUIntLE(27, 3),
    };
  }

  if (fourcc === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      return null;
    }
    return {
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }

  if (fourcc === 'VP8L') {
    const b0 = bytes[21];
    const b1 = bytes[22];
    const b2 = bytes[23];
    const b3 = bytes[24];
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    };
  }

  return null;
}

describe('scroll scrub frame sequence', () => {
  const frames = readdirSync(FRAME_DIR).filter((file) => file.endsWith('.webp'));

  test('ships the 30 frames the ScrollScrub component indexes', () => {
    expect(frames.sort()).toEqual(expectedFrameNames);
  });

  test('every frame is a 720x405 WebP image', () => {
    for (const name of expectedFrameNames) {
      const bytes = readFileSync(join(FRAME_DIR, name));
      expect(readWebpSize(bytes)).toEqual({
        width: FRAME_WIDTH,
        height: FRAME_HEIGHT,
      });
    }
  });
});
