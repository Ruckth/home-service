// Self-contained QR Code generator (byte mode) implementing the ISO/IEC 18004
// encoding steps: data encoding, Reed-Solomon error correction, function
// pattern placement, and data masking with penalty-based mask selection.
//
// It is intentionally dependency-free so the PromptPay payment QR can render on
// the client without a runtime package or a network round-trip. Only the byte
// (8-bit) segment mode is supported, which is all a PromptPay payload needs.

export type QrEcc = "L" | "M" | "Q" | "H";

// Number of error-correction codewords per block, indexed [eclOrdinal][version].
// eclOrdinal order: L=0, M=1, Q=2, H=3. Index 0 of each row is unused padding.
const ECC_CODEWORDS_PER_BLOCK: number[][] = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

// Number of error-correction blocks, indexed [eclOrdinal][version].
const NUM_ERROR_CORRECTION_BLOCKS: number[][] = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

const ECL_ORDINAL: Record<QrEcc, number> = { L: 0, M: 1, Q: 2, H: 3 };
// Format-info bits value per ECC level (per spec, not the same as the ordinal).
const ECL_FORMAT_BITS: Record<QrEcc, number> = { L: 1, M: 0, Q: 3, H: 2 };

const MIN_VERSION = 1;
const MAX_VERSION = 40;

function getNumRawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function getNumDataCodewords(version: number, ecc: QrEcc): number {
  const ord = ECL_ORDINAL[ecc];
  return (
    Math.floor(getNumRawDataModules(version) / 8) -
    ECC_CODEWORDS_PER_BLOCK[ord][version] *
      NUM_ERROR_CORRECTION_BLOCKS[ord][version]
  );
}

function charCountBits(version: number): number {
  // Byte mode: 8 bits for versions 1-9, 16 bits for versions 10-40.
  return version <= 9 ? 8 : 16;
}

// --- Reed-Solomon over GF(256) with the QR primitive polynomial 0x11D. -------

function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function reedSolomonDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < result.length; j += 1) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function reedSolomonRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ (result.shift() as number);
    result.push(0);
    for (let i = 0; i < divisor.length; i += 1) {
      result[i] ^= gfMultiply(divisor[i], factor);
    }
  }
  return result;
}

// --- Bit buffer --------------------------------------------------------------

class BitBuffer {
  bits: number[] = [];
  append(value: number, length: number) {
    for (let i = length - 1; i >= 0; i -= 1) {
      this.bits.push((value >>> i) & 1);
    }
  }
}

// --- Data encoding -----------------------------------------------------------

function encodeToBytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function chooseVersion(dataLen: number, ecc: QrEcc): number {
  for (let version = MIN_VERSION; version <= MAX_VERSION; version += 1) {
    const capacityBits = getNumDataCodewords(version, ecc) * 8;
    const usedBits = 4 + charCountBits(version) + dataLen * 8;
    if (usedBits <= capacityBits) return version;
  }
  throw new Error("Data too long for a QR code.");
}

function buildCodewords(data: number[], version: number, ecc: QrEcc): number[] {
  const bb = new BitBuffer();
  bb.append(0x4, 4); // Byte mode indicator.
  bb.append(data.length, charCountBits(version));
  for (const b of data) bb.append(b, 8);

  const dataCapacityBits = getNumDataCodewords(version, ecc) * 8;
  // Terminator (up to 4 zero bits).
  bb.append(0, Math.min(4, dataCapacityBits - bb.bits.length));
  // Pad to a byte boundary.
  while (bb.bits.length % 8 !== 0) bb.bits.push(0);
  // Pad bytes alternate between 0xEC and 0x11 until capacity is filled.
  for (let pad = 0xec; bb.bits.length < dataCapacityBits; pad ^= 0xec ^ 0x11) {
    bb.append(pad, 8);
  }

  // Pack bits into codeword bytes.
  const dataCodewords: number[] = [];
  for (let i = 0; i < bb.bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bb.bits[i + j];
    dataCodewords.push(byte);
  }

  // Split into blocks, compute ECC per block, then interleave.
  const ord = ECL_ORDINAL[ecc];
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ord][version];
  const eccLen = ECC_CODEWORDS_PER_BLOCK[ord][version];
  const rawCodewords = Math.floor(getNumRawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const divisor = reedSolomonDivisor(eccLen);
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < numBlocks; i += 1) {
    const dataLen = shortBlockLen - eccLen + (i < numShortBlocks ? 0 : 1);
    const dat = dataCodewords.slice(offset, offset + dataLen);
    offset += dataLen;
    dataBlocks.push(dat);
    eccBlocks.push(reedSolomonRemainder(dat, divisor));
  }

  // Interleave: all data codewords column-by-column across blocks first, then
  // all ECC codewords column-by-column.
  const result: number[] = [];
  const maxDataLen = shortBlockLen - eccLen + 1;
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < eccLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      result.push(eccBlocks[b][i]);
    }
  }
  return result;
}

// --- Module placement --------------------------------------------------------

function alignmentPatternPositions(version: number): number[] {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const step =
    version === 32
      ? 26
      : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result: number[] = [6];
  for (let pos = version * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos);
  }
  return result;
}

class QrMatrix {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
  version: number;

  constructor(version: number) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = Array.from({ length: this.size }, () =>
      new Array<boolean>(this.size).fill(false)
    );
    this.isFunction = Array.from({ length: this.size }, () =>
      new Array<boolean>(this.size).fill(false)
    );
  }

  private setFunction(x: number, y: number, dark: boolean) {
    this.modules[y][x] = dark;
    this.isFunction[y][x] = true;
  }

  private drawFinder(cx: number, cy: number) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= this.size || y < 0 || y >= this.size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        this.setFunction(x, y, dist !== 2 && dist !== 4);
      }
    }
  }

  private drawAlignment(cx: number, cy: number) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        this.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  drawFunctionPatterns() {
    // Timing patterns.
    for (let i = 0; i < this.size; i += 1) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    // Three finder patterns + separators.
    this.drawFinder(3, 3);
    this.drawFinder(this.size - 4, 3);
    this.drawFinder(3, this.size - 4);
    // Alignment patterns.
    const positions = alignmentPatternPositions(this.version);
    const last = positions.length - 1;
    for (let i = 0; i <= last; i += 1) {
      for (let j = 0; j <= last; j += 1) {
        // Skip the three corners occupied by finder patterns.
        if (
          (i === 0 && j === 0) ||
          (i === 0 && j === last) ||
          (i === last && j === 0)
        )
          continue;
        this.drawAlignment(positions[i], positions[j]);
      }
    }
    // Reserve format + version areas as function modules (filled later).
    this.reserveFormatInfo();
    if (this.version >= 7) this.reserveVersionInfo();
  }

  private reserveFormatInfo() {
    for (let i = 0; i <= 8; i += 1) {
      if (i !== 6) {
        this.isFunction[8][i] = true;
        this.isFunction[i][8] = true;
      }
    }
    for (let i = 0; i < 8; i += 1) {
      this.isFunction[8][this.size - 1 - i] = true;
      this.isFunction[this.size - 1 - i][8] = true;
    }
    // Dark module.
    this.setFunction(8, this.size - 8, true);
  }

  private reserveVersionInfo() {
    for (let i = 0; i < 18; i += 1) {
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.isFunction[b][a] = true;
      this.isFunction[a][b] = true;
    }
  }

  drawVersionInfo() {
    if (this.version < 7) return;
    let rem = this.version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = ((this.version << 12) | rem) >>> 0;
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.modules[b][a] = bit;
      this.modules[a][b] = bit;
    }
  }

  drawFormatInfo(ecc: QrEcc, mask: number) {
    const data = (ECL_FORMAT_BITS[ecc] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (n: number) => ((bits >>> n) & 1) === 1;

    // First copy, around the top-left finder (matrix is indexed [y][x]).
    for (let i = 0; i <= 5; i += 1) this.modules[i][8] = bit(i);
    this.modules[7][8] = bit(6);
    this.modules[8][8] = bit(7);
    this.modules[8][7] = bit(8);
    for (let i = 9; i < 15; i += 1) this.modules[8][14 - i] = bit(i);

    // Second copy, split across the top-right and bottom-left finders.
    for (let i = 0; i < 8; i += 1) this.modules[8][this.size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i += 1) this.modules[this.size - 15 + i][8] = bit(i);
    this.modules[this.size - 8][8] = true; // Always-dark module.
  }

  drawCodewords(codewords: number[]) {
    let i = 0; // Bit index into the codewords array.
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // Skip the vertical timing column at x=6.
      for (let vert = 0; vert < this.size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? this.size - 1 - vert : vert;
          if (this.isFunction[y][x]) continue;
          if (i < codewords.length * 8) {
            this.modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          }
          i += 1;
        }
      }
    }
  }

  applyMask(mask: number) {
    for (let y = 0; y < this.size; y += 1) {
      for (let x = 0; x < this.size; x += 1) {
        if (this.isFunction[y][x]) continue;
        let invert = false;
        switch (mask) {
          case 0: invert = (x + y) % 2 === 0; break;
          case 1: invert = y % 2 === 0; break;
          case 2: invert = x % 3 === 0; break;
          case 3: invert = (x + y) % 3 === 0; break;
          case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: break;
        }
        if (invert) this.modules[y][x] = !this.modules[y][x];
      }
    }
  }

  penaltyScore(): number {
    const size = this.size;
    let penalty = 0;
    const mod = this.modules;

    // Rule 1: runs of 5+ same-color modules in rows and columns.
    for (let y = 0; y < size; y += 1) {
      let runColor = mod[y][0];
      let runLen = 1;
      for (let x = 1; x < size; x += 1) {
        if (mod[y][x] === runColor) {
          runLen += 1;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = mod[y][x];
          runLen = 1;
        }
      }
    }
    for (let x = 0; x < size; x += 1) {
      let runColor = mod[0][x];
      let runLen = 1;
      for (let y = 1; y < size; y += 1) {
        if (mod[y][x] === runColor) {
          runLen += 1;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = mod[y][x];
          runLen = 1;
        }
      }
    }

    // Rule 2: 2x2 blocks of the same color.
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const c = mod[y][x];
        if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) {
          penalty += 3;
        }
      }
    }

    // Rule 3: finder-like 1:1:3:1:1 patterns in rows and columns.
    const pattern = [true, false, true, true, true, false, true];
    const hasPattern = (cells: boolean[], i: number): boolean => {
      // Requires 4 light modules on one side of the 1:1:3:1:1 core.
      const core = pattern.every((p, k) => cells[i + k] === p);
      if (!core) return false;
      const before = i - 4 >= 0 && cells.slice(i - 4, i).every((c) => !c);
      const after =
        i + 7 + 4 <= cells.length && cells.slice(i + 7, i + 11).every((c) => !c);
      return before || after;
    };
    for (let y = 0; y < size; y += 1) {
      const row = mod[y];
      for (let x = 0; x + 7 <= size; x += 1) if (hasPattern(row, x)) penalty += 40;
    }
    for (let x = 0; x < size; x += 1) {
      const col = mod.map((row) => row[x]);
      for (let y = 0; y + 7 <= size; y += 1) if (hasPattern(col, y)) penalty += 40;
    }

    // Rule 4: overall balance of dark modules.
    let dark = 0;
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) if (mod[y][x]) dark += 1;
    const total = size * size;
    const ratio = (dark * 100) / total;
    const k = Math.floor(Math.abs(ratio - 50) / 5);
    penalty += k * 10;

    return penalty;
  }
}

// Produces a boolean matrix (true = dark module) for the given text.
export function encodeQr(text: string, ecc: QrEcc = "M"): boolean[][] {
  const data = encodeToBytes(text);
  const version = chooseVersion(data.length, ecc);
  const codewords = buildCodewords(data, version, ecc);

  let best: QrMatrix | null = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const qr = new QrMatrix(version);
    qr.drawFunctionPatterns();
    qr.drawCodewords(codewords);
    qr.drawFormatInfo(ecc, mask);
    qr.drawVersionInfo();
    qr.applyMask(mask);
    const penalty = qr.penaltyScore();
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = qr;
    }
  }
  return (best as QrMatrix).modules;
}

// Renders a QR matrix as a compact SVG path string plus the module count so a
// caller can build an <svg> with a single dark <path>.
export function qrToSvg(text: string, ecc: QrEcc = "M"): { size: number; path: string } {
  const matrix = encodeQr(text, ecc);
  const size = matrix.length;
  let path = "";
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (matrix[y][x]) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size, path };
}
