/**
 * Pure-TypeScript ISO/IEC 18004 QR Code matrix generator (Byte mode, EC Level M, Versions 1–10).
 * Generates real, camera-scannable QR codes completely offline with zero external API calls.
 */

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

// Capacity & RS block layout for Error Correction Level M (ISO/IEC 18004 Table 9)
// [version]: [totalDataCodewords, ecPerBlock, g1Blocks, g1DataCodewords, g2Blocks, g2DataCodewords]
const EC_M_SPECS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 0, 0, 0, 0, 0], // placeholder index 0
  [16, 10, 1, 16, 0, 0], // V1 (21x21)
  [28, 16, 1, 28, 0, 0], // V2 (25x25)
  [44, 26, 1, 44, 0, 0], // V3 (29x29)
  [64, 18, 2, 32, 0, 0], // V4 (33x33)
  [86, 24, 2, 43, 0, 0], // V5 (37x37)
  [108, 16, 4, 27, 0, 0], // V6 (41x41)
  [124, 18, 4, 31, 0, 0], // V7 (45x45)
  [154, 22, 2, 38, 2, 39], // V8 (49x49)
  [182, 22, 3, 36, 2, 37], // V9 (53x53)
  [216, 26, 4, 43, 1, 44], // V10 (57x57)
];

// Alignment pattern center coordinates per version (ISO/IEC 18004 Annex E)
const ALIGNMENT_POSITIONS: ReadonlyArray<ReadonlyArray<number>> = [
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

// GF(256) log/exp tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function pickVersion(byteLength: number): number {
  for (let v = 1; v <= 10; v++) {
    const totalDataCodewords = EC_M_SPECS[v][0];
    const countBits = v <= 9 ? 8 : 16;
    const overheadBits = 4 + countBits;
    const capacityBytes = Math.floor((totalDataCodewords * 8 - overheadBits) / 8);
    if (byteLength <= capacityBytes) return v;
  }
  return 10;
}

function encodeDataCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const totalData = EC_M_SPECS[version][0];
  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) {
      bits.push((value >>> i) & 1);
    }
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  const countBits = version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((totalData * 8 - 4 - countBits) / 8);
  const payload = bytes.length > maxBytes ? bytes.slice(0, maxBytes) : bytes;
  pushBits(payload.length, countBits);

  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const totalBits = totalData * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);

  // Byte alignment
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(totalData);
  const numBytes = bits.length / 8;
  for (let i = 0; i < numBytes; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    codewords[i] = b;
  }

  // Pad bytes: 0xEC, 0x11 alternating
  let padToggle = true;
  for (let i = numBytes; i < totalData; i++) {
    codewords[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return codewords;
}

function buildFinalBitStream(dataCodewords: Uint8Array, version: number): number[] {
  const [, ecPerBlock, g1Blocks, g1Len, g2Blocks, g2Len] = EC_M_SPECS[version];
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < g1Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + g1Len);
    offset += g1Len;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + g2Len);
    offset += g2Len;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }

  const maxDataLen = Math.max(g1Len, g2Len);
  const interleaved: number[] = [];
  for (let col = 0; col < maxDataLen; col++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (col < dataBlocks[b].length) interleaved.push(dataBlocks[b][col]);
    }
  }
  for (let col = 0; col < ecPerBlock; col++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      interleaved.push(ecBlocks[b][col]);
    }
  }

  const bits: number[] = [];
  for (let i = 0; i < interleaved.length; i++) {
    for (let bit = 7; bit >= 0; bit--) {
      bits.push((interleaved[i] >>> bit) & 1);
    }
  }

  // Remainder zero bits (V2-V6: 7 bits; V7-V10: 0 bits; V1: 0 bits)
  const remainder = version >= 2 && version <= 6 ? 7 : 0;
  for (let i = 0; i < remainder; i++) bits.push(0);
  return bits;
}

function bchFormatBits(maskPattern: number): number {
  // EC level M = 00
  const data = (0b00 << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function bchVersionBits(version: number): number {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function createBaseMatrix(version: number): { size: number; modules: boolean[][]; reserved: boolean[][] } {
  const size = 17 + version * 4;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setModule = (r: number, c: number, dark: boolean) => {
    modules[r][c] = dark;
    reserved[r][c] = true;
  };

  const placeFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inSeparator = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const dark =
          !inSeparator &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns (skip only the 3 finder pattern corners, not timing-line centers)
  const centers = ALIGNMENT_POSITIONS[version];
  const firstCenter = centers[0];
  const lastCenter = centers[centers.length - 1];
  for (const cr of centers) {
    for (const cc of centers) {
      if (
        (cr === firstCenter && cc === firstCenter) ||
        (cr === firstCenter && cc === lastCenter) ||
        (cr === lastCenter && cc === firstCenter)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Reserve format info areas
  for (let i = 0; i <= 8; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    if (i < 7) reserved[size - 1 - i][8] = true;
  }

  // Dark module
  setModule(4 * version + 9, 8, true);

  // Version info (V7+)
  if (version >= 7) {
    const vBits = bchVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setModule(r, c, dark);
      setModule(c, r, dark);
    }
  }

  return { size, modules, reserved };
}

function applyFormatInfo(modules: boolean[][], size: number, mask: number): void {
  const fBits = bchFormatBits(mask);
  const bit = (i: number) => ((fBits >>> i) & 1) === 1;

  // Top-left horizontal + vertical
  const topH = [0, 1, 2, 3, 4, 5, 7, 8];
  for (let i = 0; i < topH.length; i++) {
    modules[8][topH[i]] = bit(14 - i);
  }
  const topV = [7, 5, 4, 3, 2, 1, 0];
  for (let i = 0; i < topV.length; i++) {
    modules[topV[i]][8] = bit(6 - i);
  }

  // Bottom-left vertical + top-right horizontal
  for (let i = 0; i < 7; i++) {
    modules[size - 1 - i][8] = bit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    modules[8][size - 8 + i] = bit(7 - i);
  }
}

function scorePenalty(modules: boolean[][], size: number): number {
  let penalty = 0;

  // Rule 1: Runs of >= 5 same-color modules in rows/cols
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === modules[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: Dark ratio balance
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const pct = (darkCount * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, version);
  const bits = buildFinalBitStream(dataCodewords, version);
  const base = createBaseMatrix(version);
  const { size, reserved } = base;

  // Place data bits in zig-zag order
  const unmasked = base.modules.map((row) => row.slice());
  let bitIdx = 0;
  let goingUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = goingUp ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!reserved[r][c]) {
          unmasked[r][c] = bitIdx < bits.length ? bits[bitIdx++] === 1 : false;
        }
      }
    }
    goingUp = !goingUp;
  }

  let bestMatrix = unmasked;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = unmasked.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!reserved[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    applyFormatInfo(candidate, size, mask);
    const s = scorePenalty(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      bestMatrix = candidate;
    }
  }

  return { size, modules: bestMatrix };
}
