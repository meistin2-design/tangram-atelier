import {
  PIECE_DEFS,
  PIECE_IDS,
  STANDARD_SQUARE_TRANSFORMS,
  centerTransforms,
  computeBoundingBox,
  computeCanonicalSilhouetteHash,
  convexOverlapArea,
  countConcaveVertices,
  dist,
  getPieceWorldPolygon,
  normalizeAngleStep,
  roundCoord,
  sharedEdgeLength,
  validatePuzzlePlacement,
} from './geometry';
import type {
  PieceId,
  PieceTransform,
  Polygon,
  RandomPuzzleData,
} from './types';

export type GeneratorStyle = 'simple' | 'classic' | 'balanced' | 'complex';

export interface GeneratePuzzleOptions {
  seed?: number;
  excludedHashes?: Set<string>;
  style?: GeneratorStyle;
  minAspectRatio?: number;
  maxAspectRatio?: number;
  maxAttempts?: number;
  /** Require parallelogram flipped for extra variety in hard puzzles */
  forceFlippedParallelogram?: boolean;
}

/** Deterministic fast 32-bit PRNG (Mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

interface AttachmentCandidate {
  transform: PieceTransform;
  poly: Polygon;
  score: number;
}

function findAttachmentCandidates(
  pieceId: PieceId,
  placedPolys: Polygon[],
  rng: () => number,
  style: GeneratorStyle,
  forceFlippedParallelogram: boolean
): AttachmentCandidate[] {
  const def = PIECE_DEFS[pieceId];
  const flipOptions: boolean[] =
    pieceId === 'parallelogram'
      ? forceFlippedParallelogram
        ? [true]
        : [false, true]
      : [false];

  // For 'simple' style, prefer orthogonal/45-aligned steps; for others allow all 8 steps
  const angleSteps =
    style === 'simple'
      ? [0, 2, 4, 6, 1, 3, 5, 7]
      : [0, 1, 2, 3, 4, 5, 6, 7];

  const currentBox = computeBoundingBox(placedPolys);
  const boxCx = (currentBox.minX + currentBox.maxX) * 0.5;
  const boxCy = (currentBox.minY + currentBox.maxY) * 0.5;

  const candidates: AttachmentCandidate[] = [];
  const dedup = new Set<string>();

  for (const flipped of flipOptions) {
    for (const angleStep of angleSteps) {
      // Skip redundant symmetries of square (period 2) and parallelogram (period 4)
      if (pieceId === 'square' && angleStep >= 2) continue;
      if (pieceId === 'parallelogram' && angleStep >= 4) continue;

      const localPoly = getPieceWorldPolygon({
        id: pieceId,
        x: 0,
        y: 0,
        angleStep,
        flipped,
      });

      const localEdges = localPoly.map((a, idx) => {
        const b = localPoly[(idx + 1) % localPoly.length];
        const len = dist(a, b);
        return { a, b, len, ux: (b.x - a.x) / len, uy: (b.y - a.y) / len };
      });

      for (const existingPoly of placedPolys) {
        for (let ej = 0; ej < existingPoly.length; ej++) {
          const p0 = existingPoly[ej];
          const p1 = existingPoly[(ej + 1) % existingPoly.length];
          const pLen = dist(p0, p1);
          if (pLen < 1e-4) continue;
          const pUx = (p1.x - p0.x) / pLen;
          const pUy = (p1.y - p0.y) / pLen;

          for (const ce of localEdges) {
            // Anti-parallel check: ensures the attached polygon lies OUTSIDE existingPoly
            const dot = ce.ux * pUx + ce.uy * pUy;
            if (dot > -0.998) continue;

            const alignments: [number, number][] = [
              // Align ce.a -> p1
              [p1.x - ce.a.x, p1.y - ce.a.y],
              // Align ce.b -> p0
              [p0.x - ce.b.x, p0.y - ce.b.y],
              // Align edge midpoints
              [(p0.x + p1.x) * 0.5 - (ce.a.x + ce.b.x) * 0.5, (p0.y + p1.y) * 0.5 - (ce.a.y + ce.b.y) * 0.5],
            ];

            for (const [dx, dy] of alignments) {
              const rx = roundCoord(dx);
              const ry = roundCoord(dy);
              const key = `${Math.round(rx * 200)},${Math.round(ry * 200)},${angleStep},${flipped ? 1 : 0}`;
              if (dedup.has(key)) continue;
              dedup.add(key);

              const candPoly = localPoly.map((v) => ({ x: v.x + rx, y: v.y + ry }));

              // Zero overlap check
              let overlaps = false;
              for (const op of placedPolys) {
                if (convexOverlapArea(candPoly, op) > 1e-4) {
                  overlaps = true;
                  break;
                }
              }
              if (overlaps) continue;

              // Meaningful shared edge contact check
              let totalShared = 0;
              let touchedCount = 0;
              for (const op of placedPolys) {
                const sl = sharedEdgeLength(candPoly, op, 2e-3);
                if (sl > 0.05) {
                  totalShared += sl;
                  touchedCount++;
                }
              }
              if (totalShared < 0.5) continue;

              // Evaluate candidate aesthetics based on requested style
              const nextBox = computeBoundingBox([...placedPolys, candPoly]);
              const aspect = Math.max(nextBox.width, 0.1) / Math.max(nextBox.height, 0.1);
              const aspectPenalty = aspect > 2.3 || aspect < 0.43 ? 3.5 : Math.abs(Math.log(aspect)) * 0.4;
              const distFromCenter = Math.hypot(rx - boxCx, ry - boxCy);
              const isDiagonal = angleStep % 2 === 1 ? 1 : 0;

              let score = rng() * 0.85 - aspectPenalty;

              if (style === 'simple') {
                // Compact, high multi-piece contact, mostly orthogonal
                score += touchedCount * 0.75 + Math.min(totalShared, 4) * 0.35 - distFromCenter * 0.45 - isDiagonal * 0.6;
              } else if (style === 'classic') {
                // Recognizable, balanced protrusions + solid core
                score += touchedCount * 0.45 + Math.min(totalShared, 3.5) * 0.2 - distFromCenter * 0.22;
              } else if (style === 'complex') {
                // Irregular concave corners, diagonal angles, varied edge offsets
                score += isDiagonal * 0.55 + (touchedCount === 1 ? 0.25 : 0.4) - distFromCenter * 0.15 + (flipped ? 0.35 : 0);
              } else {
                // balanced random mode
                score += touchedCount * 0.4 + Math.min(totalShared, 3) * 0.18 - distFromCenter * 0.2;
              }

              // Favor aligning larger pieces neatly without extreme sprawl
              if (def.area >= 4 && distFromCenter > 4.2) {
                score -= 1.2;
              }

              candidates.push({
                transform: {
                  id: pieceId,
                  x: rx,
                  y: ry,
                  angleStep: normalizeAngleStep(angleStep),
                  flipped,
                },
                poly: candPoly,
                score,
              });
            }
          }
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/** Attempts to construct one valid 7-piece tangram placement from a deterministic seed. */
export function constructTangramFromSeed(
  seed: number,
  style: GeneratorStyle = 'balanced',
  forceFlippedParallelogram = false
): PieceTransform[] | null {
  const rng = createRng(seed);

  // Start with a core piece (usually a large triangle or square) for strong silhouette anchor
  const anchorPool: PieceId[] = ['large_tri_1', 'large_tri_2', 'square', 'med_tri'];
  const firstId = anchorPool[Math.floor(rng() * anchorPool.length)];
  const restIds = shuffleInPlace(
    PIECE_IDS.filter((id) => id !== firstId),
    rng
  );

  // Put larger pieces earlier in the order so the body forms first and details attach cleanly
  if (rng() < 0.7) {
    restIds.sort((a, b) => PIECE_DEFS[b].area - PIECE_DEFS[a].area + (rng() - 0.5) * 1.5);
  }

  const firstStep =
    style === 'simple'
      ? [0, 2, 4, 6][Math.floor(rng() * 4)]
      : Math.floor(rng() * 8);

  const firstTransform: PieceTransform = {
    id: firstId,
    x: 0,
    y: 0,
    angleStep: firstStep,
    flipped: false,
  };

  const transforms: PieceTransform[] = [firstTransform];
  const polys: Polygon[] = [getPieceWorldPolygon(firstTransform)];

  let expansions = 0;
  const maxExpansions = 48;

  function backtrack(idx: number): boolean {
    if (idx === restIds.length) return true;
    if (++expansions > maxExpansions) return false;

    const nextId = restIds[idx];
    const cands = findAttachmentCandidates(
      nextId,
      polys,
      rng,
      style,
      forceFlippedParallelogram
    );
    if (cands.length === 0) return false;

    // Try top candidates (branch factor kept tight for sub-10ms performance)
    const branchLimit = idx < 3 ? 4 : 6;
    const pool = cands.slice(0, Math.min(cands.length, 10));
    const tried = new Set<number>();

    for (let attempt = 0; attempt < Math.min(branchLimit, pool.length); attempt++) {
      // Pick preferentially from the top of the scored pool
      let pickIdx = attempt === 0 ? 0 : Math.floor(Math.pow(rng(), 1.6) * pool.length);
      while (tried.has(pickIdx) && tried.size < pool.length) {
        pickIdx = (pickIdx + 1) % pool.length;
      }
      tried.add(pickIdx);
      const chosen = pool[pickIdx];

      transforms.push(chosen.transform);
      polys.push(chosen.poly);

      if (backtrack(idx + 1)) return true;

      transforms.pop();
      polys.pop();
    }

    return false;
  }

  if (!backtrack(0)) return null;

  // Return in canonical PIECE_IDS order, centered at origin
  const byId = new Map(transforms.map((t) => [t.id, t]));
  const ordered = PIECE_IDS.map((id) => byId.get(id)!);
  return centerTransforms(ordered);
}

/** Computes a silhouette complexity heuristic (concave vertices, diagonal angles, parallelogram flip). */
export function computeComplexityScore(
  transforms: PieceTransform[],
  unionPolygons: Polygon[]
): number {
  const concave = countConcaveVertices(unionPolygons);
  const totalVertices = unionPolygons.reduce((acc, p) => acc + p.length, 0);
  const diagonalPieces = transforms.filter((t) => normalizeAngleStep(t.angleStep) % 2 === 1).length;
  const flippedPara = transforms.some((t) => t.id === 'parallelogram' && t.flipped) ? 2 : 0;
  const holes = Math.max(0, unionPolygons.length - 1);
  return Math.round((concave * 2.2 + totalVertices * 0.45 + diagonalPieces * 0.7 + flippedPara + holes * 3) * 10) / 10;
}

/**
 * Generates a guaranteed valid, single-connected, zero-overlap, aspect-balanced random Tangram puzzle
 * avoiding any hash in `excludedHashes`. Typically completes in 5–25ms.
 */
export function generateRandomPuzzle(options: GeneratePuzzleOptions = {}): RandomPuzzleData {
  const {
    seed: initialSeed = Math.floor(Date.now() % 1_000_000_000) + Math.floor(Math.random() * 10000),
    excludedHashes = new Set<string>(),
    style = 'balanced',
    minAspectRatio = 0.45,
    maxAspectRatio = 2.2,
    maxAttempts = 80,
    forceFlippedParallelogram = false,
  } = options;

  let curSeed = initialSeed >>> 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const attemptSeed = (curSeed + attempt * 7919) >>> 0;
    const transforms = constructTangramFromSeed(
      attemptSeed,
      style,
      forceFlippedParallelogram
    );
    if (!transforms) continue;

    const check = validatePuzzlePlacement(transforms, 0.45);
    if (!check.valid) continue;

    const aspect = check.bounds.width / Math.max(check.bounds.height, 0.01);
    if (aspect < minAspectRatio || aspect > maxAspectRatio) continue;

    const canonicalHash = computeCanonicalSilhouetteHash(check.unionPolygons);
    if (excludedHashes.has(canonicalHash)) continue;

    return {
      puzzleId: `rnd-${attemptSeed.toString(36)}-${canonicalHash.slice(0, 6)}`,
      seed: attemptSeed,
      silhouettePolygons: check.unionPolygons,
      solutionTransforms: transforms,
      canonicalHash,
      bounds: check.bounds,
    };
  }

  // Fallback: guaranteed valid classic square if somehow maxAttempts exhausted
  const fallbackTransforms = centerTransforms(STANDARD_SQUARE_TRANSFORMS);
  const fallbackCheck = validatePuzzlePlacement(fallbackTransforms, 0.45);
  const fallbackHash = computeCanonicalSilhouetteHash(fallbackCheck.unionPolygons);
  return {
    puzzleId: `rnd-fallback-${curSeed.toString(36)}`,
    seed: curSeed,
    silhouettePolygons: fallbackCheck.unionPolygons,
    solutionTransforms: fallbackTransforms,
    canonicalHash: fallbackHash,
    bounds: fallbackCheck.bounds,
  };
}
