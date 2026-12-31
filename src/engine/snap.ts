import {
  PIECE_DEFS,
  convexOverlapArea,
  dist,
  getPieceWorldPolygon,
  normalizeAngleDeg,
  normalizeAngleStep,
  roundCoord,
  sharedEdgeLength,
} from './geometry';
import type {
  PieceId,
  PieceState,
  PieceTransform,
  Point,
  Polygon,
  SnapResult,
} from './types';

export const ANGULAR_DETENT_DEG = 15;
export const BASE_SNAP_THRESHOLD = 0.34;
export const MAX_SNAP_OVERLAP_AREA = 0.08;

export interface AngularDetentResult {
  snapped: boolean;
  angleDeg: number;
  angleStep: number;
  deltaDeg: number;
}

/**
 * Stage 1 Magnetic Snap: Angular Detent.
 * Snaps continuous angle to nearest 45° multiple when within ±detentDeg (default ±15°).
 */
export function applyAngularDetent(
  angleDeg: number,
  detentDeg = ANGULAR_DETENT_DEG
): AngularDetentResult {
  const norm = normalizeAngleDeg(angleDeg);
  const nearestIdx = Math.round(norm / 45);
  const snappedStep = normalizeAngleStep(nearestIdx);
  const targetDeg = nearestIdx * 45;
  const deltaDeg = Math.abs(norm - targetDeg);

  if (deltaDeg <= detentDeg) {
    return {
      snapped: true,
      angleDeg: snappedStep * 45,
      angleStep: snappedStep,
      deltaDeg,
    };
  }
  return {
    snapped: false,
    angleDeg: norm,
    angleStep: snappedStep,
    deltaDeg,
  };
}

/**
 * Checks whether pieceA at (angleStepA, flippedA) has the exact same centered shape & orientation
 * as pieceB at (angleStepB, flippedB) — automatically handling twin triangles, square 90° symmetry,
 * isosceles triangle flip symmetry, and parallelogram 180° symmetry / chirality.
 */
export function areOrientationsEquivalent(
  idA: PieceId,
  angleStepA: number,
  flippedA: boolean,
  idB: PieceId,
  angleStepB: number,
  flippedB: boolean,
  tol = 2e-2
): boolean {
  if (PIECE_DEFS[idA].shapeGroup !== PIECE_DEFS[idB].shapeGroup) {
    return false;
  }
  const polyA = getPieceWorldPolygon({
    id: idA,
    x: 0,
    y: 0,
    angleStep: normalizeAngleStep(angleStepA),
    flipped: flippedA,
  });
  const polyB = getPieceWorldPolygon({
    id: idB,
    x: 0,
    y: 0,
    angleStep: normalizeAngleStep(angleStepB),
    flipped: flippedB,
  });
  if (polyA.length !== polyB.length) return false;

  for (const va of polyA) {
    let matched = false;
    for (const vb of polyB) {
      if (dist(va, vb) <= tol) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

/** Scales snap threshold gently with piece size so both small and large pieces feel crisp. */
export function getPieceSnapThreshold(pieceId: PieceId, baseThreshold = BASE_SNAP_THRESHOLD): number {
  const area = PIECE_DEFS[pieceId].area;
  if (area >= 4) return baseThreshold * 1.1; // ~0.37
  if (area >= 2) return baseThreshold; // ~0.34
  return baseThreshold * 0.9; // ~0.30
}

function overlapWithPolygons(poly: Polygon, others: Polygon[]): number {
  let total = 0;
  for (const other of others) {
    total += convexOverlapArea(poly, other);
    if (total > MAX_SNAP_OVERLAP_AREA * 1.5) return total;
  }
  return total;
}

export interface ComputeSnapOptions {
  /** Active piece being dragged or released */
  piece: PieceTransform;
  /** All other pieces currently on the board (excluding the active piece) */
  otherPieces: PieceState[];
  /** Reference solution transforms for Priority 1 slot snapping */
  solutionTransforms: PieceTransform[];
  /** Target silhouette boundary loops for Priority 2 snapping */
  silhouettePolygons: Polygon[];
  /** Optional custom positional threshold in world units */
  threshold?: number;
}

/**
 * Stage 2 Magnetic Snap: Dual-Priority Positional Magnet.
 * Priority 1: Unoccupied compatible solution slots (twin & symmetry aware).
 * Priority 2: Vertex-to-Vertex & Edge-to-Edge alignment against other placed pieces and target silhouette.
 * Rejects candidates that overlap significantly with already-placed pieces.
 */
export function computeMagneticSnap(options: ComputeSnapOptions): SnapResult {
  const {
    piece,
    otherPieces,
    solutionTransforms,
    silhouettePolygons,
    threshold: customThreshold,
  } = options;

  const angleStep = normalizeAngleStep(piece.angleStep);
  const threshold = customThreshold ?? getPieceSnapThreshold(piece.id);
  const placedOthers = otherPieces.filter((p) => p.onBoard && p.id !== piece.id);
  const otherPolys = placedOthers.map((p) => getPieceWorldPolygon(p));

  const noSnap: SnapResult = {
    snapped: false,
    priority: 0,
    x: roundCoord(piece.x),
    y: roundCoord(piece.y),
    angleStep,
    flipped: piece.flipped,
    distance: Infinity,
    highlightPoints: [],
  };

  // --- PRIORITY 1: Unoccupied compatible solution slots ---
  let bestP1: SnapResult | null = null;

  for (const slot of solutionTransforms) {
    if (
      !areOrientationsEquivalent(
        piece.id,
        angleStep,
        piece.flipped,
        slot.id,
        slot.angleStep,
        slot.flipped
      )
    ) {
      continue;
    }

    const d = dist({ x: piece.x, y: piece.y }, { x: slot.x, y: slot.y });
    if (d > threshold) continue;

    // Check if another placed piece already occupies this slot
    const occupied = placedOthers.some(
      (o) =>
        PIECE_DEFS[o.id].shapeGroup === PIECE_DEFS[slot.id].shapeGroup &&
        dist({ x: o.x, y: o.y }, { x: slot.x, y: slot.y }) < 0.25
    );
    if (occupied) continue;

    const candTransform: PieceTransform = {
      id: piece.id,
      x: slot.x,
      y: slot.y,
      angleStep,
      flipped: piece.flipped,
    };
    const candPoly = getPieceWorldPolygon(candTransform);
    const ov = overlapWithPolygons(candPoly, otherPolys);
    if (ov > MAX_SNAP_OVERLAP_AREA) continue;

    if (!bestP1 || d < bestP1.distance) {
      bestP1 = {
        snapped: true,
        priority: 1,
        x: roundCoord(slot.x),
        y: roundCoord(slot.y),
        angleStep,
        flipped: piece.flipped,
        distance: d,
        highlightPoints: candPoly,
        matchedSolutionId: slot.id,
      };
    }
  }

  if (bestP1) {
    return bestP1;
  }

  // --- PRIORITY 2: Vertex-to-Vertex & Edge-to-Edge against placed pieces + target silhouette ---
  const currentPoly = getPieceWorldPolygon({ ...piece, angleStep });
  const targetPolys: Polygon[] = [...otherPolys, ...silhouettePolygons];

  const targetVertices: Point[] = [];
  const targetEdges: { a: Point; b: Point; ux: number; uy: number; len: number }[] = [];

  for (const poly of targetPolys) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      targetVertices.push(a);
      const len = dist(a, b);
      if (len > 1e-4) {
        targetEdges.push({
          a,
          b,
          ux: (b.x - a.x) / len,
          uy: (b.y - a.y) / len,
          len,
        });
      }
    }
  }

  interface Candidate {
    dx: number;
    dy: number;
    moveDist: number;
    highlightPoints: Point[];
  }

  const candidates: Candidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (dx: number, dy: number, hl: Point[]) => {
    const d = Math.hypot(dx, dy);
    if (d > threshold) return;
    const key = `${Math.round(dx * 500)},${Math.round(dy * 500)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ dx, dy, moveDist: d, highlightPoints: hl });
  };

  // 2A) Vertex-to-Vertex candidates
  for (const v of currentPoly) {
    for (const tv of targetVertices) {
      const dx = tv.x - v.x;
      const dy = tv.y - v.y;
      if (Math.abs(dx) <= threshold && Math.abs(dy) <= threshold) {
        pushCandidate(dx, dy, [tv]);
      }
    }
  }

  // 2B) Edge-to-Edge parallel alignment candidates (project perpendicular + midpoint/overlap check)
  for (let i = 0; i < currentPoly.length; i++) {
    const a0 = currentPoly[i];
    const a1 = currentPoly[(i + 1) % currentPoly.length];
    const lenA = dist(a0, a1);
    if (lenA < 1e-4) continue;
    const uxA = (a1.x - a0.x) / lenA;
    const uyA = (a1.y - a0.y) / lenA;

    for (const te of targetEdges) {
      // Must be nearly parallel
      const cross = Math.abs(uxA * te.uy - uyA * te.ux);
      if (cross > 0.03) continue;

      // Signed perpendicular distance from a0 to line(te.a, te.b)
      const nx = -te.uy;
      const ny = te.ux;
      const perp = (a0.x - te.a.x) * nx + (a0.y - te.a.y) * ny;
      if (Math.abs(perp) > threshold) continue;

      // Check longitudinal projection overlap along te
      const t0 = (a0.x - te.a.x) * te.ux + (a0.y - te.a.y) * te.uy;
      const t1 = (a1.x - te.a.x) * te.ux + (a1.y - te.a.y) * te.uy;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(te.len, Math.max(t0, t1));
      if (hi - lo < 0.35) continue;

      // Pure perpendicular snap onto the line
      const dx = -perp * nx;
      const dy = -perp * ny;
      const midT = (lo + hi) * 0.5;
      pushCandidate(dx, dy, [
        { x: te.a.x + te.ux * midT, y: te.a.y + te.uy * midT },
      ]);
    }
  }

  let bestP2: SnapResult | null = null;
  let bestScore = Infinity;

  for (const cand of candidates) {
    const nx = piece.x + cand.dx;
    const ny = piece.y + cand.dy;
    const candPoly = getPieceWorldPolygon({
      id: piece.id,
      x: nx,
      y: ny,
      angleStep,
      flipped: piece.flipped,
    });

    const ov = overlapWithPolygons(candPoly, otherPolys);
    if (ov > MAX_SNAP_OVERLAP_AREA * 0.75) continue;

    // Reward strong edge contact with existing pieces or silhouette
    let contactLen = 0;
    for (const op of otherPolys) {
      contactLen += sharedEdgeLength(candPoly, op, 2e-2);
    }
    let vertexHits = 0;
    for (const v of candPoly) {
      for (const tv of targetVertices) {
        if (dist(v, tv) < 2e-2) {
          vertexHits++;
          break;
        }
      }
    }

    // Require either a real vertex hit or meaningful edge contact
    if (contactLen < 0.15 && vertexHits === 0) continue;

    const score =
      cand.moveDist - Math.min(contactLen, 4) * 0.045 - Math.min(vertexHits, 3) * 0.035;

    if (score < bestScore) {
      bestScore = score;
      bestP2 = {
        snapped: true,
        priority: 2,
        x: roundCoord(nx),
        y: roundCoord(ny),
        angleStep,
        flipped: piece.flipped,
        distance: cand.moveDist,
        highlightPoints: cand.highlightPoints,
      };
    }
  }

  return bestP2 ?? noSnap;
}
