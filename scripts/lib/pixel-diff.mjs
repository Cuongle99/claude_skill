import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

/**
 * Decode an 8-bit, non-interlaced PNG (color types 0, 2, 3, 4, 6) into RGBA.
 * Throws on unsupported formats instead of silently resizing/resampling.
 */
export function decodePng(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG image (missing PNG signature).');
  }
  let offset = 8;
  let ihdr = null;
  let palette = null;
  let transparency = null;
  const idatParts = [];
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) throw new Error(`Truncated PNG chunk "${type}".`);
    if (type === 'IHDR') {
      ihdr = {
        width: buf.readUInt32BE(dataStart),
        height: buf.readUInt32BE(dataStart + 4),
        bitDepth: buf[dataStart + 8],
        colorType: buf[dataStart + 9],
        compression: buf[dataStart + 10],
        filter: buf[dataStart + 11],
        interlace: buf[dataStart + 12],
      };
    } else if (type === 'PLTE') {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      transparency = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatParts.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }
  if (!ihdr) throw new Error('PNG is missing its IHDR chunk.');
  if (ihdr.width < 1 || ihdr.height < 1) throw new Error('PNG has an empty size.');
  if (ihdr.bitDepth !== 8) throw new Error(`Unsupported PNG bit depth ${ihdr.bitDepth}; only 8-bit PNG can be compared without resizing.`);
  if (ihdr.interlace !== 0) throw new Error('Interlaced PNG is not supported for pixel comparison.');
  const channelCounts = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelCounts[ihdr.colorType];
  if (!channels) throw new Error(`Unsupported PNG color type ${ihdr.colorType}.`);
  const stride = ihdr.width * channels;
  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  const expectedLength = ihdr.height * (stride + 1);
  if (inflated.length < expectedLength) throw new Error('PNG pixel data is shorter than expected.');
  const rgba = Buffer.alloc(ihdr.width * ihdr.height * 4);
  let previous = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < ihdr.height; y += 1) {
    const filter = inflated[pos];
    pos += 1;
    const row = Buffer.from(inflated.subarray(pos, pos + stride));
    pos += stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = row[x];
      if (filter === 1) value = (value + left) & 0xff;
      else if (filter === 2) value = (value + up) & 0xff;
      else if (filter === 3) value = (value + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) value = (value + paeth(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error(`Unsupported PNG filter type ${filter}.`);
      row[x] = value;
    }
    for (let x = 0; x < ihdr.width; x += 1) {
      const out = (y * ihdr.width + x) * 4;
      if (ihdr.colorType === 0) {
        const g = row[x];
        rgba[out] = g; rgba[out + 1] = g; rgba[out + 2] = g; rgba[out + 3] = 255;
      } else if (ihdr.colorType === 2) {
        rgba[out] = row[x * 3]; rgba[out + 1] = row[x * 3 + 1]; rgba[out + 2] = row[x * 3 + 2]; rgba[out + 3] = 255;
      } else if (ihdr.colorType === 3) {
        if (!palette) throw new Error('Indexed PNG is missing its PLTE palette.');
        const index = row[x];
        if (index * 3 + 2 >= palette.length) throw new Error(`PNG palette index ${index} is out of range.`);
        rgba[out] = palette[index * 3]; rgba[out + 1] = palette[index * 3 + 1]; rgba[out + 2] = palette[index * 3 + 2];
        rgba[out + 3] = transparency && index < transparency.length ? transparency[index] : 255;
      } else if (ihdr.colorType === 4) {
        const g = row[x * 2];
        rgba[out] = g; rgba[out + 1] = g; rgba[out + 2] = g; rgba[out + 3] = row[x * 2 + 1];
      } else {
        rgba[out] = row[x * 4]; rgba[out + 1] = row[x * 4 + 1]; rgba[out + 2] = row[x * 4 + 2]; rgba[out + 3] = row[x * 4 + 3];
      }
    }
    previous = row;
  }
  return { width: ihdr.width, height: ihdr.height, data: rgba };
}

/** Encode an RGBA image ({width, height, data}) as a non-interlaced 8-bit PNG. */
export function encodePng(image) {
  const { width, height } = image;
  const data = Buffer.isBuffer(image.data)
    ? image.data
    : Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  if (data.length !== width * height * 4) {
    throw new Error(`encodePng expects RGBA data of ${width * height * 4} bytes, got ${data.length}.`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    data.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const LAYOUT_TOLERANCE_CAP_PX = 2;

function sameRgba(dataA, indexA, dataB, indexB) {
  return dataA[indexA] === dataB[indexB]
    && dataA[indexA + 1] === dataB[indexB + 1]
    && dataA[indexA + 2] === dataB[indexB + 2]
    && dataA[indexA + 3] === dataB[indexB + 3];
}

/**
 * Verify that every pixel difference can be explained by a local layout shift of
 * at most `maxShiftPx` CSS pixels (exact RGBA, threshold 0), without resizing.
 *
 * A differing pixel at p is accepted only when some integer shift (dx, dy) with
 * max(|dx|, |dy|) <= maxShiftPx satisfies both directions:
 *   actual(p) === expected(p - shift) and expected(p) === actual(p + shift)
 * This rejects color/font/content changes (new colors/shapes that no neighbor in
 * the other image has) and offsets larger than the cap. Non-overlapping strips
 * caused by an image-size difference are allowed only when every dimension delta
 * is <= maxShiftPx and each strip pixel matches a neighbor in the other image.
 */
export function verifyLayoutOnlyDiff(expectedInput, actualInput, options = {}) {
  const expected = expectedInput?.data && expectedInput?.width ? expectedInput : decodePng(expectedInput);
  const actual = actualInput?.data && actualInput?.width ? actualInput : decodePng(actualInput);
  const rawMaxShift = Number(options.maxShiftPx ?? options.layoutTolerancePx ?? LAYOUT_TOLERANCE_CAP_PX);
  const maxShiftPx = Number.isFinite(rawMaxShift) ? Math.max(0, Math.floor(rawMaxShift)) : LAYOUT_TOLERANCE_CAP_PX;
  const widthDelta = Math.abs(expected.width - actual.width);
  const heightDelta = Math.abs(expected.height - actual.height);
  const sizeDeltaPx = Math.max(widthDelta, heightDelta);
  const sameSize = widthDelta === 0 && heightDelta === 0;
  if (!sameSize && sizeDeltaPx > maxShiftPx) {
    return {
      applicable: false,
      verified: false,
      layoutOnly: false,
      identical: false,
      sameSize: false,
      sizeWithinTolerance: false,
      sizeDeltaPx,
      widthDelta,
      heightDelta,
      maxShiftPx,
      reason: 'size_mismatch_exceeds_tolerance',
      shiftsUsed: [],
      explainablePixels: 0,
      firstUnexplained: null,
    };
  }
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const inExpected = (x, y) => x >= 0 && y >= 0 && x < expected.width && y < expected.height;
  const inActual = (x, y) => x >= 0 && y >= 0 && x < actual.width && y < actual.height;
  const shiftsUsed = new Set();
  let differingPixels = 0;
  let explainablePixels = 0;
  const fail = (x, y, kind, reason = 'unexplained_difference') => {
    const expectedPixel = inExpected(x, y) ? [...expected.data.subarray((y * expected.width + x) * 4, (y * expected.width + x) * 4 + 4)] : null;
    const actualPixel = inActual(x, y) ? [...actual.data.subarray((y * actual.width + x) * 4, (y * actual.width + x) * 4 + 4)] : null;
    return {
      applicable: true,
      verified: false,
      layoutOnly: false,
      identical: false,
      sameSize,
      sizeWithinTolerance: true,
      sizeDeltaPx,
      widthDelta,
      heightDelta,
      maxShiftPx,
      reason,
      shiftsUsed: [...shiftsUsed],
      explainablePixels,
      differingPixels,
      firstUnexplained: { x, y, kind, expected: expectedPixel, actual: actualPixel },
    };
  };
  const candidateShifts = (x, y) => {
    const candidates = [];
    const eo = (y * expected.width + x) * 4;
    const ao = (y * actual.width + x) * 4;
    for (let dy = -maxShiftPx; dy <= maxShiftPx; dy += 1) {
      for (let dx = -maxShiftPx; dx <= maxShiftPx; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const ex = x - dx;
        const ey = y - dy;
        const ax = x + dx;
        const ay = y + dy;
        if (!inExpected(ex, ey) || !inActual(ax, ay)) continue;
        const eNeighbor = (ey * expected.width + ex) * 4;
        const aNeighbor = (ay * actual.width + ax) * 4;
        if (sameRgba(actual.data, ao, expected.data, eNeighbor)
          && sameRgba(expected.data, eo, actual.data, aNeighbor)) {
          candidates.push([dx, dy]);
        }
      }
    }
    return candidates;
  };
  // Mark overlap-difference pixels; non-overlap strips are checked separately.
  const diffMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const ie = inExpected(x, y);
      const ia = inActual(x, y);
      if (ie && ia) {
        const eo = (y * expected.width + x) * 4;
        const ao = (y * actual.width + x) * 4;
        if (sameRgba(expected.data, eo, actual.data, ao)) continue;
        differingPixels += 1;
        if (!candidateShifts(x, y).length) return fail(x, y, 'overlap_difference');
        diffMask[y * width + x] = 1;
      } else if (ie) {
        // Pixel exists only in expected (e.g. expected section is 1-2px taller/wider).
        differingPixels += 1;
        const eo = (y * expected.width + x) * 4;
        let found = false;
        for (let dy = -maxShiftPx; dy <= maxShiftPx && !found; dy += 1) {
          for (let dx = -maxShiftPx; dx <= maxShiftPx; dx += 1) {
            const ax = x + dx;
            const ay = y + dy;
            if (!inActual(ax, ay)) continue;
            if (sameRgba(expected.data, eo, actual.data, (ay * actual.width + ax) * 4)) {
              found = true;
              shiftsUsed.add(`${-dx},${-dy}`);
              break;
            }
          }
        }
        if (!found) return fail(x, y, 'expected_only_pixel');
        explainablePixels += 1;
      } else {
        // Pixel exists only in actual.
        differingPixels += 1;
        const ao = (y * actual.width + x) * 4;
        let found = false;
        for (let dy = -maxShiftPx; dy <= maxShiftPx && !found; dy += 1) {
          for (let dx = -maxShiftPx; dx <= maxShiftPx; dx += 1) {
            const ex = x + dx;
            const ey = y + dy;
            if (!inExpected(ex, ey)) continue;
            if (sameRgba(actual.data, ao, expected.data, (ey * expected.width + ex) * 4)) {
              found = true;
              shiftsUsed.add(`${dx},${dy}`);
              break;
            }
          }
        }
        if (!found) return fail(x, y, 'actual_only_pixel');
        explainablePixels += 1;
      }
    }
  }
  // Every connected difference region must be explained by one consistent shift.
  // This rejects content/font/shape changes even when individual pixels happen to
  // match a neighbor color (e.g. a small shape growing into another shape).
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const start = y * width + x;
      if (diffMask[start] !== 1) continue;
      const queue = [start];
      diffMask[start] = 2;
      let intersection = null;
      for (let head = 0; head < queue.length; head += 1) {
        const pos = queue[head];
        const px = pos % width;
        const py = (pos - px) / width;
        const candidates = candidateShifts(px, py);
        if (!candidates.length) return fail(px, py, 'overlap_difference');
        if (intersection === null) {
          intersection = new Set(candidates.map(([dx, dy]) => `${dx},${dy}`));
        } else {
          for (const key of [...intersection]) {
            if (!candidates.some(([dx, dy]) => `${dx},${dy}` === key)) intersection.delete(key);
          }
        }
        if (!intersection || intersection.size === 0) {
          return fail(px, py, 'inconsistent_layout_shift', 'inconsistent_layout_shift');
        }
        for (let ny = Math.max(0, py - 1); ny <= Math.min(height - 1, py + 1); ny += 1) {
          for (let nx = Math.max(0, px - 1); nx <= Math.min(width - 1, px + 1); nx += 1) {
            if (nx === px && ny === py) continue;
            const neighbor = ny * width + nx;
            if (diffMask[neighbor] === 1) {
              diffMask[neighbor] = 2;
              queue.push(neighbor);
            }
          }
        }
      }
      if (intersection && intersection.size) {
        const chosen = [...intersection].sort((a, b) => {
          const [ax, ay] = a.split(',').map(Number);
          const [bx, by] = b.split(',').map(Number);
          const da = Math.abs(ax) + Math.abs(ay);
          const db = Math.abs(bx) + Math.abs(by);
          return da - db || ax - bx || ay - by;
        })[0];
        shiftsUsed.add(chosen);
      }
      explainablePixels += queue.length;
    }
  }
  if (differingPixels === 0) {
    return {
      applicable: false,
      verified: true,
      layoutOnly: false,
      identical: true,
      sameSize: true,
      sizeWithinTolerance: true,
      sizeDeltaPx: 0,
      widthDelta: 0,
      heightDelta: 0,
      maxShiftPx,
      reason: 'identical',
      shiftsUsed: [],
      explainablePixels: 0,
      differingPixels: 0,
      firstUnexplained: null,
    };
  }
  return {
    applicable: true,
    verified: true,
    layoutOnly: true,
    identical: false,
    sameSize,
    sizeWithinTolerance: true,
    sizeDeltaPx,
    widthDelta,
    heightDelta,
    maxShiftPx,
    reason: 'layout_shift_only',
    shiftsUsed: [...shiftsUsed],
    explainablePixels,
    differingPixels,
    firstUnexplained: null,
  };
}

/**
 * Compare two decoded or encoded images without resizing either side.
 * Pixels outside the overlapping area count as different (missing/extra area).
 *
 * Two separate counts are reported:
 * - `absoluteDiffPixels` / `absoluteOverlapDiffPixels`: exact RGBA comparison at
 *   threshold 0, including the non-overlapping area. This is the only count that
 *   may confirm two images are identical.
 * - `toleranceExceededPixels` / `overlapToleranceExceededPixels`: pixels whose
 *   channel delta is greater than `options.threshold` (diagnostic only), plus
 *   non-overlapping pixels (always structurally different). The threshold never
 *   hides an absolute difference or makes `identical` true.
 */
export function diffImages(expectedInput, actualInput, options = {}) {
  const expected = expectedInput?.data && expectedInput?.width ? expectedInput : decodePng(expectedInput);
  const actual = actualInput?.data && actualInput?.width ? actualInput : decodePng(actualInput);
  const rawThreshold = Number(options.threshold);
  const threshold = Number.isFinite(rawThreshold) ? Math.max(0, rawThreshold) : 0;
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const buildDiff = options.buildDiff !== false;
  const diffData = buildDiff ? Buffer.alloc(width * height * 4) : null;
  let absoluteOverlapDiffPixels = 0;
  let overlapToleranceExceededPixels = 0;
  let nonOverlapPixels = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inExpected = x < expected.width && y < expected.height;
      const inActual = x < actual.width && y < actual.height;
      const diffOffset = (y * width + x) * 4;
      if (inExpected && inActual) {
        const eo = (y * expected.width + x) * 4;
        const ao = (y * actual.width + x) * 4;
        let exactChanged = false;
        let exceedsTolerance = false;
        for (let c = 0; c < 4; c += 1) {
          const delta = Math.abs(expected.data[eo + c] - actual.data[ao + c]);
          if (delta > 0) exactChanged = true;
          if (delta > threshold) exceedsTolerance = true;
        }
        if (exactChanged) absoluteOverlapDiffPixels += 1;
        if (exceedsTolerance) overlapToleranceExceededPixels += 1;
        if (diffData) {
          if (exactChanged) {
            diffData[diffOffset] = 255; diffData[diffOffset + 1] = 0; diffData[diffOffset + 2] = 0; diffData[diffOffset + 3] = 255;
          } else {
            const a = actual.data[ao];
            const b = actual.data[ao + 1];
            const c = actual.data[ao + 2];
            const luma = 0.299 * a + 0.587 * b + 0.114 * c;
            const shade = Math.max(0, Math.min(255, Math.round(245 - luma * 0.18)));
            diffData[diffOffset] = shade; diffData[diffOffset + 1] = shade; diffData[diffOffset + 2] = shade; diffData[diffOffset + 3] = 255;
          }
        }
      } else {
        nonOverlapPixels += 1;
        if (diffData) {
          // Orange marks area present in only one of the two images (never resized away).
          diffData[diffOffset] = 255; diffData[diffOffset + 1] = 153; diffData[diffOffset + 2] = 0; diffData[diffOffset + 3] = 255;
        }
      }
    }
  }
  const absoluteDiffPixels = absoluteOverlapDiffPixels + nonOverlapPixels;
  const toleranceExceededPixels = overlapToleranceExceededPixels + nonOverlapPixels;
  const totalPixels = width * height;
  const sizeMatch = expected.width === actual.width && expected.height === actual.height;
  const identical = sizeMatch && absoluteDiffPixels === 0;
  const rawMatchPercent = totalPixels ? ((totalPixels - absoluteDiffPixels) / totalPixels) * 100 : 100;
  // Never let 4-decimal rounding turn a non-zero absolute difference into 100%.
  const matchPercent = absoluteDiffPixels === 0
    ? 100
    : Math.min(99.9999, Math.round(rawMatchPercent * 10000) / 10000);
  const layoutAnalysis = options.analyzeLayout === false
    ? {
      applicable: false,
      verified: false,
      layoutOnly: false,
      identical,
      sameSize,
      sizeWithinTolerance: sizeMatch,
      sizeDeltaPx: Math.max(Math.abs(expected.width - actual.width), Math.abs(expected.height - actual.height)),
      widthDelta: Math.abs(expected.width - actual.width),
      heightDelta: Math.abs(expected.height - actual.height),
      maxShiftPx: Number.isFinite(Number(options.maxShiftPx ?? options.layoutTolerancePx))
        ? Math.max(0, Math.floor(Number(options.maxShiftPx ?? options.layoutTolerancePx)))
        : LAYOUT_TOLERANCE_CAP_PX,
      reason: 'not_analyzed',
      shiftsUsed: [],
      explainablePixels: 0,
      firstUnexplained: null,
    }
    : verifyLayoutOnlyDiff(
      { width: expected.width, height: expected.height, data: expected.data },
      { width: actual.width, height: actual.height, data: actual.data },
      {
        maxShiftPx: options.maxShiftPx ?? options.layoutTolerancePx ?? LAYOUT_TOLERANCE_CAP_PX,
      },
    );
  return {
    width,
    height,
    expectedSize: { width: expected.width, height: expected.height },
    actualSize: { width: actual.width, height: actual.height },
    sizeMatch,
    resized: false,
    threshold,
    totalPixels,
    // Absolute (exact RGBA, threshold 0, includes non-overlap).
    absoluteDiffPixels,
    absoluteOverlapDiffPixels,
    nonOverlapPixels,
    // Tolerance diagnostic (threshold applied; non-overlap always exceeds tolerance).
    toleranceExceededPixels,
    toleranceDiffPixels: toleranceExceededPixels,
    overlapToleranceExceededPixels,
    // Backwards-compatible names: `diffPixels`/`overlapDiffPixels` now always mean absolute.
    diffPixels: absoluteDiffPixels,
    overlapDiffPixels: absoluteOverlapDiffPixels,
    diffRatio: totalPixels ? absoluteDiffPixels / totalPixels : 0,
    matchPercent,
    identical,
    layoutOnly: layoutAnalysis.applicable === true && layoutAnalysis.layoutOnly === true,
    layoutAnalysis,
    diffImage: diffData ? { width, height, data: diffData } : null,
  };
}

export function diffPngBuffers(expectedBuffer, actualBuffer, options = {}) {
  return diffImages(decodePng(expectedBuffer), decodePng(actualBuffer), options);
}
