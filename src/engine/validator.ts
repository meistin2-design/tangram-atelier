import {
  PIECE_DEFS,
  computeBoundingBox,
  dist,
  getPieceWorldPolygon,
  normalizeAngleStep,
  roundCoord,
} from './geometry';
import { areOrientationsEquivalent } from './snap';
import type {
  PieceId,
  PieceState,
  PieceTransform,
  Polygon,
  ValidationResult,
} from './types';

export const RASTER_RESOLUTION = 256;
export const MIN_COVERAGE_THRESHOLD = 0.965;
export const MAX_OVERFLOW_THRESHOLD = 0.035;
export const MAX_OVERLAP_THRESHOLD = 0.035;
export const NEAR_MISS_COVERAGE_MIN = 0.85;

interface RasterGrid {
  size: number;
  originX: number;
  originY: number;
  scale: number;
}

/**
 * Pure TypeScript scanline polygon rasterizer (even-odd fill rule, supports holes).
 * Increments buffer cells covered by `polygons` by 1 and returns number of covered pixels.
 */
function rasterizePolygonsToBuffer(
  polygons: Polygon[],
  grid: RasterGrid,
  buffer: Uint8Array,
  mode: 'set1' | 'increment'
): number {
  const { size, originX, originY, scale } = grid;
  const invScale = 1 / scale;

  // Pre-collect edges for fast scanline intersection
  const edges: { x0: number; y0: number; x1: number; y1: number; minY: number; maxY: number }[] = [];
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  for (const poly of polygons) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      if (a.y === b.y) continue; // horizontal edges do not cross scanlines
      const minY = a.y < b.y ? a.y : b.y;
      const maxY = a.y > b.y ? a.y : b.y;
      edges.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, minY, maxY });
      if (minY < globalMinY) globalMinY = minY;
      if (maxY > globalMaxY) globalMaxY = maxY;
    }
  }

  if (edges.length === 0) return 0;

  const yStart = Math.max(0, Math.floor((globalMinY - originY) * scale) - 1);
  const yEnd = Math.min(size - 1, Math.ceil((globalMaxY - originY) * scale) + 1);
  const xs: number[] = [];
  let filledCount = 0;

  for (let py = yStart; py <= yEnd; py++) {
    const wy = originY + (py + 0.5) * invScale;
    xs.length = 0;

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      // Half-open rule: includes minY, excludes maxY so vertices are never double-counted
      if (wy >= e.minY && wy < e.maxY) {
        const t = (wy - e.y0) / (e.y1 - e.y0);
        xs.push(e.x0 + t * (e.x1 - e.x0));
      }
    }

    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);

    const rowOffset = py * size;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const wx0 = xs[k];
      const wx1 = xs[k + 1];
      const px0 = Math.max(0, Math.ceil((wx0 - originX) * scale - 0.5));
      const px1 = Math.min(size - 1, Math.floor((wx1 - originX) * scale - 0.5));
      if (px1 < px0) continue;

      if (mode === 'set1') {
        for (let px = px0; px <= px1; px++) {
          if (buffer[rowOffset + px] === 0) {
            buffer[rowOffset + px] = 1;
            filledCount++;
          }
        }
      } else {
        for (let px = px0; px <= px1; px++) {
          buffer[rowOffset + px] += 1;
          filledCount++;
        }
      }
    }
  }

  return filledCount;
}

function buildRasterGrid(silhouettePolygons: Polygon[], resolution = RASTER_RESOLUTION): RasterGrid {
  const box = computeBoundingBox(silhouettePolygons);
  const maxSpan = Math.max(box.width, box.height, 1);
  // Keep silhouette cleanly occupying ~62% of grid while leaving generous margin for overflow
  const pad = maxSpan * 0.3;
  const worldSize = maxSpan + pad * 2;
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  return {
    size: resolution,
    originX: cx - worldSize * 0.5,
    originY: cy - worldSize * 0.5,
    scale: resolution / worldSize,
  };
}

/**
 * Attempts to match the player's 7 placed pieces cleanly to `solutionTransforms`
 * (allowing twin swaps and symmetric rotations) for the 0.2s Auto-Settle animation.
 * If the player discovered an alternative valid multi-solution, preserves their layout cleanly.
 */
export function computeAutoSettleTransforms(
  placedPieces: PieceState[],
  solutionTransforms?: PieceTransform[]
): PieceTransform[] {
  const fallback = placedPieces.map((p) => ({
    id: p.id,
    x: roundCoord(p.x),
    y: roundCoord(p.y),
    angleStep: normalizeAngleStep(p.angleStep),
    flipped: p.flipped,
  }));

  if (!solutionTransforms || solutionTransforms.length !== 7 || placedPieces.length !== 7) {
    return fallback;
  }

  // Greedy optimal assignment per shape group (at most 2 pieces in any group)
  const usedSlots = new Set<number>();
  const settled: PieceTransform[] = [];

  for (const piece of placedPieces) {
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < solutionTransforms.length; i++) {
      if (usedSlots.has(i)) continue;
      const slot = solutionTransforms[i];
      if (
        !areOrientationsEquivalent(
          piece.id,
          piece.angleStep,
          piece.flipped,
          slot.id,
          slot.angleStep,
          slot.flipped
        )
      ) {
        continue;
      }
      const d = dist({ x: piece.x, y: piece.y }, { x: slot.x, y: slot.y });
      if (d < 0.45 && d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) {
      // Player solved via an alternative multi-solution! Preserve their exact valid placement.
      return fallback;
    }

    usedSlots.add(bestIdx);
    const matched = solutionTransforms[bestIdx];
    settled.push({
      id: piece.id,
      x: roundCoord(matched.x),
      y: roundCoord(matched.y),
      angleStep: normalizeAngleStep(piece.angleStep),
      flipped: piece.flipped,
    });
  }

  return settled;
}

/**
 * Tolerant IoU / Silhouette Area Overlap Validator using a 256×256 pure offscreen raster mask.
 * Never compares piece IDs directly — handles twin swaps, symmetric rotations, and multi-solutions.
 */
export function validateTangramSolution(
  pieces: PieceState[],
  silhouettePolygons: Polygon[],
  solutionTransforms?: PieceTransform[],
  resolution = RASTER_RESOLUTION
): ValidationResult {
  const placed = pieces.filter((p) => p.onBoard);
  const placedCount = placed.length;

  const grid = buildRasterGrid(silhouettePolygons, resolution);
  const totalCells = resolution * resolution;
  const targetMask = new Uint8Array(totalCells);
  const countMask = new Uint8Array(totalCells);

  const targetPixels = rasterizePolygonsToBuffer(
    silhouettePolygons,
    grid,
    targetMask,
    'set1'
  );

  if (targetPixels === 0 || placedCount === 0) {
    return {
      solved: false,
      placedCount,
      coverage: 0,
      overflow: 0,
      overlap: 0,
      iou: 0,
      nearMiss: false,
      offendingPieceIds: [],
    };
  }

  const pixelsPerUnitSq = grid.scale * grid.scale;
  let offGridOverflowPixels = 0;

  // Rasterize each placed piece and track per-piece buffers only if needed for near-miss diagnostics
  const piecePolys: { id: PieceId; poly: Polygon; expectedPixels: number; rasterizedPixels: number }[] = [];

  for (const piece of placed) {
    const poly = getPieceWorldPolygon(piece);
    const rasterizedPixels = rasterizePolygonsToBuffer([poly], grid, countMask, 'increment');
    const expectedPixels = PIECE_DEFS[piece.id].area * pixelsPerUnitSq;

    // Any area of a piece extending beyond the raster viewport counts directly as overflow
    const clippedOut = Math.max(0, expectedPixels - rasterizedPixels - Math.sqrt(expectedPixels) * 1.5);
    offGridOverflowPixels += clippedOut;

    piecePolys.push({
      id: piece.id,
      poly,
      expectedPixels,
      rasterizedPixels,
    });
  }

  let intersectionPixels = 0;
  let outsidePixels = offGridOverflowPixels;
  let multiCoveredPixels = 0;
  let unionPixels = offGridOverflowPixels;

  for (let i = 0; i < totalCells; i++) {
    const inTarget = targetMask[i] > 0;
    const count = countMask[i];
    if (inTarget && count > 0) {
      intersectionPixels++;
      unionPixels++;
    } else if (inTarget) {
      unionPixels++;
    } else if (count > 0) {
      outsidePixels++;
      unionPixels++;
    }
    if (count >= 2) {
      multiCoveredPixels++;
    }
  }

  const coverage = intersectionPixels / targetPixels;
  const overflow = outsidePixels / targetPixels;
  const overlap = multiCoveredPixels / targetPixels;
  const iou = unionPixels > 0 ? intersectionPixels / unionPixels : 0;

  const solved =
    placedCount === 7 &&
    coverage >= MIN_COVERAGE_THRESHOLD &&
    overflow <= MAX_OVERFLOW_THRESHOLD &&
    overlap <= MAX_OVERLAP_THRESHOLD;

  const nearMiss = !solved && placedCount === 7 && coverage >= NEAR_MISS_COVERAGE_MIN;
  const offendingPieceIds: PieceId[] = [];

  if (nearMiss) {
    const singleBuf = new Uint8Array(totalCells);
    const scores: { id: PieceId; badRatio: number }[] = [];

    for (const item of piecePolys) {
      singleBuf.fill(0);
      const pxCount = rasterizePolygonsToBuffer([item.poly], grid, singleBuf, 'set1');
      let bad = Math.max(0, item.expectedPixels - pxCount);
      for (let i = 0; i < totalCells; i++) {
        if (singleBuf[i] > 0) {
          if (targetMask[i] === 0 || countMask[i] >= 2) {
            bad++;
          }
        }
      }
      const badRatio = bad / Math.max(item.expectedPixels, 1);
      if (badRatio > 0.03) {
        scores.push({ id: item.id, badRatio });
      }
    }
    scores.sort((a, b) => b.badRatio - a.badRatio);
    for (const s of scores.slice(0, 3)) {
      offendingPieceIds.push(s.id);
    }
  }

  return {
    solved,
    placedCount,
    coverage,
    overflow,
    overlap,
    iou,
    nearMiss,
    offendingPieceIds,
    settleTransforms: solved
      ? computeAutoSettleTransforms(placed, solutionTransforms)
      : undefined,
  };
}
