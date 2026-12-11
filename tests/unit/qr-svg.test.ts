import { describe, expect, it } from "vitest";

import { createQrMatrix, qrSvg } from "../../src/client/state/qr-svg";

const JOIN_LINK = "https://caravan.example/join/cav_2f1c9a44-6a4a-4a1f-9b5e-3d5d9f0a1b2c.9f8e7d6c5b4a3210";

function finderAt(matrix: boolean[][], row: number, col: number): boolean[][] {
  return Array.from({ length: 7 }, (_, dy) =>
    Array.from({ length: 7 }, (_, dx) => matrix[row + dy][col + dx]),
  );
}

const FINDER = [
  [true, true, true, true, true, true, true],
  [true, false, false, false, false, false, true],
  [true, false, true, true, true, false, true],
  [true, false, true, true, true, false, true],
  [true, false, true, true, true, false, true],
  [true, false, false, false, false, false, true],
  [true, true, true, true, true, true, true],
];

describe("Zero-dependency QR matrix", () => {
  it("builds a square matrix with finder patterns in three corners", () => {
    const matrix = createQrMatrix(JOIN_LINK);

    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect((matrix.length - 17) % 4).toBe(0);
    for (const row of matrix) expect(row).toHaveLength(matrix.length);

    expect(finderAt(matrix, 0, 0)).toEqual(FINDER);
    expect(finderAt(matrix, 0, matrix.length - 7)).toEqual(FINDER);
    expect(finderAt(matrix, matrix.length - 7, 0)).toEqual(FINDER);
  });

  it("renders a deterministic, self-contained SVG with a quiet zone", () => {
    const svg = qrSvg(JOIN_LINK, { size: 220, margin: 4 });

    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 ');
    expect(svg).toContain('role="img"');
    expect(svg).toContain("<path");
    expect(qrSvg(JOIN_LINK, { size: 220, margin: 4 })).toBe(svg);
    expect(qrSvg(`${JOIN_LINK}x`, { size: 220, margin: 4 })).not.toBe(svg);
  });
});
