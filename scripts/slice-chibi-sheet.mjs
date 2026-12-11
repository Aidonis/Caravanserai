import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { chromium } from "playwright";

/**
 * Slice the Traveller-Chibi reference sheet into two runtime atlases.
 *
 * The sheet is one character in eight poses: four walk frames on the top row and
 * four seated frames on the bottom. The white paper is keyed away, then each
 * figure is found as its own silhouette (so an off-grid pose never gets cut),
 * trimmed to its outline, and redrawn at a shared scale and baseline so the
 * cycle neither jitters nor slides.
 *
 * Run: node scripts/slice-chibi-sheet.mjs
 */

const SOURCE = "assets/art/traveler-chibi-sheet.jpg";
const OUT_WALK = "public/sprites/traveler-walk.png";
const OUT_SIT = "public/sprites/traveler-sit.png";
const OUT_PREVIEW = "docs/art-style-experiment/sliced-atlases.png";

/** Atlas layout. Keep in step with the CELL_* constants in avatar-sprite.ts. */
const CELL_WIDTH = 256;
const CELL_HEIGHT = 340;
const BASELINE = 326;
const TOP_PAD = 14;
const SIDE_PAD = 8;

const COLUMNS = 4;
const ROWS = 2;
/** Anything smaller than this is a stray speck of ink, not a traveler. */
const MIN_AREA = 1200;

const source = await readFile(resolve(process.cwd(), SOURCE));
const dataUrl = "data:image/jpeg;base64," + source.toString("base64");

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<html><body style='margin:0;background:#111'></body></html>");

const result = await page.evaluate(
  async ({ dataUrl, CELL_WIDTH, CELL_HEIGHT, BASELINE, TOP_PAD, SIDE_PAD, COLUMNS, ROWS, MIN_AREA }) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();

    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const frame = ctx.getImageData(0, 0, width, height);
    const pixels = frame.data;

    const isPaper = (r, g, b) => Math.min(r, g, b) > 202 && Math.max(r, g, b) - Math.min(r, g, b) < 14;

    // Flood the white paper in from the border only: the ink outline seals each
    // character, so cream cloth and the pale eyes survive the fill.
    const keyed = new Uint8Array(width * height);
    const stack = [];
    for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x);
    for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1);
    while (stack.length > 0) {
      const index = stack.pop();
      if (keyed[index]) continue;
      const offset = index * 4;
      if (!isPaper(pixels[offset], pixels[offset + 1], pixels[offset + 2])) continue;
      keyed[index] = 1;
      const x = index % width;
      const y = (index - x) / width;
      if (x > 0) stack.push(index - 1);
      if (x < width - 1) stack.push(index + 1);
      if (y > 0) stack.push(index - width);
      if (y < height - 1) stack.push(index + width);
    }

    // Drop the light anti-aliased fringe the fill leaves along the outline.
    for (let index = 0; index < width * height; index++) {
      if (keyed[index]) continue;
      const offset = index * 4;
      const r = pixels[offset];
      const g = pixels[offset + 1];
      const b = pixels[offset + 2];
      if (Math.min(r, g, b) > 225 && Math.max(r, g, b) - Math.min(r, g, b) < 22) keyed[index] = 1;
    }

    for (let index = 0; index < width * height; index++) {
      pixels[index * 4 + 3] = keyed[index] ? 0 : 255;
    }

    // Label every silhouette, so poses that drift off the quarter grid still
    // travel with their own body instead of being clipped by a fixed cell.
    const seen = new Uint8Array(width * height);
    const parts = [];
    for (let start = 0; start < width * height; start++) {
      if (keyed[start] || seen[start]) continue;
      const queue = [start];
      seen[start] = 1;
      let area = 0;
      let minX = width, minY = height, maxX = -1, maxY = -1;
      while (queue.length > 0) {
        const index = queue.pop();
        area++;
        const x = index % width;
        const y = (index - x) / width;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        const neighbours = [index - 1, index + 1, index - width, index + width];
        for (const next of neighbours) {
          if (next < 0 || next >= width * height || seen[next] || keyed[next]) continue;
          if (Math.abs((next % width) - x) > 1) continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
      if (area >= 1200) parts.push({ area, minX, minY, maxX, maxY });
    }

    // Group parts into the four-by-two grid by their centre of mass.
    const groups = Array.from({ length: ROWS }, () => Array.from({ length: COLUMNS }, () => []));
    for (const part of parts) {
      const cx = (part.minX + part.maxX) / 2;
      const cy = (part.minY + part.maxY) / 2;
      const column = Math.min(COLUMNS - 1, Math.floor(cx / (width / COLUMNS)));
      const row = Math.min(ROWS - 1, Math.floor(cy / (height / ROWS)));
      groups[row][column].push(part);
    }

    const bboxOf = (group) => ({
      x: Math.min(...group.map((part) => part.minX)),
      y: Math.min(...group.map((part) => part.minY)),
      width: Math.max(...group.map((part) => part.maxX)) - Math.min(...group.map((part) => part.minX)) + 1,
      height: Math.max(...group.map((part) => part.maxY)) - Math.min(...group.map((part) => part.minY)) + 1,
    });

    const keyedCanvas = document.createElement("canvas");
    keyedCanvas.width = width;
    keyedCanvas.height = height;
    keyedCanvas.getContext("2d").putImageData(frame, 0, 0);

    const buildAtlas = (row) => {
      const boxes = groups[row].map(bboxOf);
      const tallest = Math.max(...boxes.map((box) => box.height));
      const widest = Math.max(...boxes.map((box) => box.width));
      const scale = Math.min((BASELINE - TOP_PAD) / tallest, (CELL_WIDTH - SIDE_PAD * 2) / widest);

      const atlas = document.createElement("canvas");
      atlas.width = CELL_WIDTH * COLUMNS;
      atlas.height = CELL_HEIGHT;
      const atlasCtx = atlas.getContext("2d");
      atlasCtx.imageSmoothingEnabled = true;
      atlasCtx.imageSmoothingQuality = "high";

      boxes.forEach((box, index) => {
        const drawWidth = box.width * scale;
        const drawHeight = box.height * scale;
        // Centre each trimmed silhouette in its own cell and stand it on the
        // shared baseline; the sheet spaces its figures unevenly, so a global
        // centre would drag the walk cycle sideways.
        const dx = index * CELL_WIDTH + CELL_WIDTH / 2 - drawWidth / 2;
        const dy = BASELINE - drawHeight;
        atlasCtx.drawImage(
          keyedCanvas,
          box.x,
          box.y,
          box.width,
          box.height,
          dx,
          dy,
          drawWidth,
          drawHeight,
        );
      });

      return atlas.toDataURL("image/png");
    };

    const walk = buildAtlas(0);
    const sit = buildAtlas(1);

    const preview = document.createElement("canvas");
    preview.width = CELL_WIDTH * COLUMNS;
    preview.height = CELL_HEIGHT * 2;
    const previewCtx = preview.getContext("2d");
    previewCtx.fillStyle = "#181322";
    previewCtx.fillRect(0, 0, preview.width, preview.height);
    const walkImage = new Image();
    walkImage.src = walk;
    await walkImage.decode();
    const sitImage = new Image();
    sitImage.src = sit;
    await sitImage.decode();
    previewCtx.drawImage(walkImage, 0, 0);
    previewCtx.drawImage(sitImage, 0, CELL_HEIGHT);

    return {
      walk,
      sit,
      preview: preview.toDataURL("image/png"),
      boxes: groups.map((row) => row.map((group) => (group.length > 0 ? bboxOf(group) : null))),
    };
  },
  { dataUrl, CELL_WIDTH, CELL_HEIGHT, BASELINE, TOP_PAD, SIDE_PAD, COLUMNS, ROWS, MIN_AREA },
);

await browser.close();

const writePng = async (path, dataUrl) => {
  const absolute = resolve(process.cwd(), path);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log("wrote", path);
};

await writePng(OUT_WALK, result.walk);
await writePng(OUT_SIT, result.sit);
await writePng(OUT_PREVIEW, result.preview);
console.log("boxes", JSON.stringify(result.boxes));