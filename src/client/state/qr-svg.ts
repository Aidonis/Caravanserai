/**
 * A tiny zero-dependency QR Code generator (byte mode, error correction level
 * M, versions 1-10). The invite drawer renders a real, scannable code without
 * pulling in a package; the matrix stays pure so it is unit-testable in Node.
 */

const TOTAL_CODEWORDS: readonly number[] = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ECC_CODEWORDS_PER_BLOCK: readonly number[] = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const NUM_BLOCKS: readonly number[] = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const ALIGNMENT_POSITIONS: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const PAD_CODEWORDS = [0xec, 0x11] as const;

// ---------- GF(256) arithmetic ----------

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

{
  let value = 1;
  for (let index = 0; index < 255; index++) {
    GF_EXP[index] = value;
    GF_LOG[value] = index;
    value <<= 1;
    if ((value & 0x100) !== 0) value ^= 0x11d;
  }
  for (let index = 255; index < GF_EXP.length; index++) {
    GF_EXP[index] = GF_EXP[index - 255];
  }
}

function gfMultiply(left: number, right: number): number {
  if (left === 0 || right === 0) return 0;
  return GF_EXP[GF_LOG[left] + GF_LOG[right]];
}

const generatorCache = new Map<number, number[]>();

function reedSolomonGenerator(degree: number): number[] {
  const cached = generatorCache.get(degree);
  if (cached) return cached;

  let polynomial = [1];
  for (let index = 0; index < degree; index++) {
    const next = new Array<number>(polynomial.length + 1).fill(0);
    for (let term = 0; term < polynomial.length; term++) {
      next[term] ^= polynomial[term];
      next[term + 1] ^= gfMultiply(polynomial[term], GF_EXP[index]);
    }
    polynomial = next;
  }
  generatorCache.set(degree, polynomial);
  return polynomial;
}

function reedSolomonRemainder(data: readonly number[], generator: readonly number[]): number[] {
  const remainder = new Array<number>(generator.length - 1).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let index = 0; index < remainder.length; index++) {
      remainder[index] ^= gfMultiply(generator[index + 1], factor);
    }
  }
  return remainder;
}

// ---------- Data codewords ----------

function dataCodewordCount(version: number): number {
  return TOTAL_CODEWORDS[version] - ECC_CODEWORDS_PER_BLOCK[version] * NUM_BLOCKS[version];
}

function chooseVersion(byteLength: number): number {
  for (let version = 1; version <= 10; version++) {
    const headerBits = 4 + (version <= 9 ? 8 : 16);
    if (byteLength * 8 + headerBits <= dataCodewordCount(version) * 8) return version;
  }
  throw new Error("qr_payload_too_long");
}

function pushBits(target: number[], value: number, length: number): void {
  for (let index = length - 1; index >= 0; index--) {
    target.push((value >>> index) & 1);
  }
}

function buildDataCodewords(bytes: Uint8Array, version: number): number[] {
  const capacity = dataCodewordCount(version) * 8;
  const bits: number[] = [];

  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) pushBits(bits, byte, 8);

  pushBits(bits, 0, Math.min(4, capacity - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  for (let pad = 0; bits.length < capacity; pad++) {
    pushBits(bits, PAD_CODEWORDS[pad % PAD_CODEWORDS.length], 8);
  }

  const codewords: number[] = [];
  for (let offset = 0; offset < bits.length; offset += 8) {
    let value = 0;
    for (let index = 0; index < 8; index++) value = (value << 1) | bits[offset + index];
    codewords.push(value);
  }
  return codewords;
}

function interleaveWithEcc(data: readonly number[], version: number): number[] {
  const blockCount = NUM_BLOCKS[version];
  const eccLength = ECC_CODEWORDS_PER_BLOCK[version];
  const totalData = dataCodewordCount(version);
  const shortLength = Math.floor(totalData / blockCount);
  const longBlockCount = totalData % blockCount;
  const shortBlockCount = blockCount - longBlockCount;
  const generator = reedSolomonGenerator(eccLength);

  const blocks: { data: number[]; ecc: number[] }[] = [];
  let offset = 0;
  for (let block = 0; block < blockCount; block++) {
    const length = shortLength + (block >= shortBlockCount ? 1 : 0);
    const chunk = data.slice(offset, offset + length);
    offset += length;
    blocks.push({ data: chunk, ecc: reedSolomonRemainder(chunk, generator) });
  }

  const result: number[] = [];
  const longest = shortLength + (longBlockCount > 0 ? 1 : 0);
  for (let index = 0; index < longest; index++) {
    for (const block of blocks) {
      if (index < block.data.length) result.push(block.data[index]);
    }
  }
  for (let index = 0; index < eccLength; index++) {
    for (const block of blocks) result.push(block.ecc[index]);
  }
  return result;
}

// ---------- Matrix construction ----------

interface Grid {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
}

function createGrid(version: number): Grid {
  const size = 17 + version * 4;
  return {
    size,
    modules: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
    isFunction: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  };
}

function setFunction(grid: Grid, row: number, col: number, dark: boolean): void {
  if (row < 0 || col < 0 || row >= grid.size || col >= grid.size) return;
  grid.modules[row][col] = dark;
  grid.isFunction[row][col] = true;
}

function drawFinder(grid: Grid, top: number, left: number): void {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const row = top + dy;
      const col = left + dx;
      if (row < 0 || col < 0 || row >= grid.size || col >= grid.size) continue;
      const inRing =
        dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 && (dx === 0 || dx === 6 || dy === 0 || dy === 6);
      const inCore = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      setFunction(grid, row, col, inRing || inCore);
    }
  }
}

function drawFunctionPatterns(grid: Grid, version: number): void {
  drawFinder(grid, 0, 0);
  drawFinder(grid, 0, grid.size - 7);
  drawFinder(grid, grid.size - 7, 0);

  for (let index = 8; index < grid.size - 8; index++) {
    setFunction(grid, 6, index, index % 2 === 0);
    setFunction(grid, index, 6, index % 2 === 0);
  }

  const positions = ALIGNMENT_POSITIONS[version];
  for (const row of positions) {
    for (const col of positions) {
      const overlapsFinder =
        (row <= 7 && col <= 7) ||
        (row <= 7 && col >= grid.size - 8) ||
        (row >= grid.size - 8 && col <= 7);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const distance = Math.max(Math.abs(dy), Math.abs(dx));
          setFunction(grid, row + dy, col + dx, distance === 2 || distance === 0);
        }
      }
    }
  }

  drawFormatBits(grid, 0);

  if (version >= 7) {
    let remainder = version;
    for (let index = 0; index < 12; index++) {
      remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | remainder;
    for (let index = 0; index < 18; index++) {
      const bit = ((bits >>> index) & 1) === 1;
      const high = grid.size - 11 + (index % 3);
      const low = Math.floor(index / 3);
      setFunction(grid, low, high, bit);
      setFunction(grid, high, low, bit);
    }
  }
}

function formatBits(mask: number): number {
  const data = mask; // Error correction level M is format bits 00.
  let remainder = data;
  for (let index = 0; index < 10; index++) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function drawFormatBits(grid: Grid, mask: number): void {
  const bits = formatBits(mask);
  const bit = (index: number): boolean => ((bits >>> index) & 1) === 1;

  for (let index = 0; index <= 5; index++) setFunction(grid, index, 8, bit(index));
  setFunction(grid, 7, 8, bit(6));
  setFunction(grid, 8, 8, bit(7));
  setFunction(grid, 8, 7, bit(8));
  for (let index = 9; index < 15; index++) setFunction(grid, 8, 14 - index, bit(index));

  for (let index = 0; index < 8; index++) setFunction(grid, 8, grid.size - 1 - index, bit(index));
  for (let index = 8; index < 15; index++) setFunction(grid, grid.size - 15 + index, 8, bit(index));

  setFunction(grid, grid.size - 8, 8, true);
}

function drawCodewords(grid: Grid, codewords: readonly number[]): void {
  let index = 0;
  const totalBits = codewords.length * 8;

  for (let right = grid.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < grid.size; vertical++) {
      for (let pair = 0; pair < 2; pair++) {
        const col = right - pair;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? grid.size - 1 - vertical : vertical;
        if (grid.isFunction[row][col] || index >= totalBits) continue;
        const bit = (codewords[index >>> 3] >>> (7 - (index & 7))) & 1;
        grid.modules[row][col] = bit === 1;
        index += 1;
      }
    }
  }
}

function maskApplies(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function cloneGrid(grid: Grid): Grid {
  return {
    size: grid.size,
    modules: grid.modules.map((row) => [...row]),
    isFunction: grid.isFunction,
  };
}

function runPenalty(line: readonly boolean[]): number {
  let penalty = 0;
  let run = 1;
  for (let index = 1; index <= line.length; index++) {
    if (index < line.length && line[index] === line[index - 1]) {
      run += 1;
    } else {
      if (run >= 5) penalty += 3 + (run - 5);
      run = 1;
    }
  }
  return penalty;
}

const FINDER_PATTERNS = [
  [true, false, true, true, true, false, true, false, false, false, false],
  [false, false, false, false, true, false, true, true, true, false, true],
] as const;

function matchesFinder(line: readonly boolean[], start: number, pattern: readonly boolean[]): boolean {
  for (let index = 0; index < pattern.length; index++) {
    if (line[start + index] !== pattern[index]) return false;
  }
  return true;
}

function scoreGrid(grid: Grid): number {
  const { size, modules } = grid;
  let penalty = 0;

  for (let row = 0; row < size; row++) penalty += runPenalty(modules[row]);
  for (let col = 0; col < size; col++) {
    penalty += runPenalty(modules.map((row) => row[col]));
  }

  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const color = modules[row][col];
      if (
        modules[row][col + 1] === color &&
        modules[row + 1][col] === color &&
        modules[row + 1][col + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  for (let row = 0; row < size; row++) {
    for (let col = 0; col <= size - 11; col++) {
      for (const pattern of FINDER_PATTERNS) {
        if (matchesFinder(modules[row], col, pattern)) penalty += 40;
      }
    }
  }
  for (let col = 0; col < size; col++) {
    const line = modules.map((row) => row[col]);
    for (let row = 0; row <= size - 11; row++) {
      for (const pattern of FINDER_PATTERNS) {
        if (matchesFinder(line, row, pattern)) penalty += 40;
      }
    }
  }

  let dark = 0;
  for (const row of modules) for (const module of row) if (module) dark += 1;
  const total = size * size;
  penalty += Math.floor(Math.abs((dark * 100) / total - 50) / 5) * 10;

  return penalty;
}

/**
 * Return the QR modules as `true` = dark. A four-module quiet zone is added by
 * `qrSvg`, not by this matrix.
 */
export function createQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const codewords = interleaveWithEcc(buildDataCodewords(bytes, version), version);

  const base = createGrid(version);
  drawFunctionPatterns(base, version);
  drawCodewords(base, codewords);

  let best: Grid | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = cloneGrid(base);
    for (let row = 0; row < candidate.size; row++) {
      for (let col = 0; col < candidate.size; col++) {
        if (!candidate.isFunction[row][col] && maskApplies(mask, row, col)) {
          candidate.modules[row][col] = !candidate.modules[row][col];
        }
      }
    }
    drawFormatBits(candidate, mask);
    const score = scoreGrid(candidate);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return (best ?? base).modules;
}

export interface QrSvgOptions {
  size?: number;
  margin?: number;
  dark?: string;
  light?: string;
}

/** Render a scannable SVG QR code with a quiet zone and crisp module edges. */
export function qrSvg(text: string, options: QrSvgOptions = {}): string {
  const matrix = createQrMatrix(text);
  const margin = Math.max(0, Math.round(options.margin ?? 4));
  const dimension = matrix.length + margin * 2;
  const pixelSize = Math.max(1, Math.round(options.size ?? 220));
  // Standard polarity: dark modules on a light quiet zone scans reliably.
  const dark = options.dark ?? "#171221";
  const light = options.light ?? "#f8f3ea";

  const path: string[] = [];
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix.length; col++) {
      if (!matrix[row][col]) continue;
      path.push(`M${col + margin} ${row + margin}h1v1h-1z`);
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimension} ${dimension}" ` +
    `width="${pixelSize}" height="${pixelSize}" role="img" aria-label="Caravan invite QR code" ` +
    `shape-rendering="crispEdges"><rect width="${dimension}" height="${dimension}" fill="${light}"/>` +
    `<path d="${path.join("")}" fill="${dark}"/></svg>`
  );
}
