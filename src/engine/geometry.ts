import type {
  BoundingBox,
  PieceDef,
  PieceId,
  PieceTransform,
  Point,
  Polygon,
} from './types';

export const EPS = 1e-6;
export const TOTAL_TANGRAM_AREA = 16;

export const PIECE_IDS: PieceId[] = [
  'large_tri_1',
  'large_tri_2',
  'med_tri',
  'small_tri_1',
  'small_tri_2',
  'square',
  'parallelogram',
];

/** Signed area of a polygon in standard Cartesian coordinates.
 *  Positive => CCW, Negative => CW. */
export function signedPolygonArea(poly: Polygon): number {
  let sum = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

export function polygonArea(poly: Polygon): number {
  return Math.abs(signedPolygonArea(poly));
}

export function ensureCCW(poly: Polygon): Polygon {
  if (signedPolygonArea(poly) < 0) {
    return [...poly].reverse().map((p) => ({ x: p.x, y: p.y }));
  }
  return poly.map((p) => ({ x: p.x, y: p.y }));
}

export function polygonCentroid(poly: Polygon): Point {
  const n = poly.length;
  let cx = 0;
  let cy = 0;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) < 1e-12) {
    let sx = 0;
    let sy = 0;
    for (const p of poly) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / n, y: sy / n };
  }
  const factor = 1 / (3 * area2);
  return { x: cx * factor, y: cy * factor };
}

function createPieceDef(
  id: PieceId,
  nameKo: string,
  shapeGroup: PieceDef['shapeGroup'],
  rawCoords: [number, number][],
  color: string,
  colorLight: string,
  colorDark: string,
  isChiral = false
): PieceDef {
  const rawVertices: Polygon = rawCoords.map(([x, y]) => ({ x, y }));
  const baseVertices = ensureCCW(rawVertices);
  const baseCentroid = polygonCentroid(baseVertices);
  const localVertices = baseVertices.map((p) => ({
    x: p.x - baseCentroid.x,
    y: p.y - baseCentroid.y,
  }));
  return {
    id,
    nameKo,
    shapeGroup,
    area: Math.round(polygonArea(baseVertices) * 1e6) / 1e6,
    rawVertices,
    baseVertices,
    baseCentroid,
    localVertices,
    color,
    colorLight,
    colorDark,
    isChiral,
  };
}

/** Single Source of Truth for the 7 tangram pieces in [0, 4] x [0, 4] (Total Area = 16). */
export const PIECE_DEFS: Record<PieceId, PieceDef> = {
  large_tri_1: createPieceDef(
    'large_tri_1',
    '큰 삼각형 A',
    'large_tri',
    [
      [0, 0],
      [4, 0],
      [2, 2],
    ],
    '#D96B52',
    '#E88871',
    '#B54D36'
  ),
  large_tri_2: createPieceDef(
    'large_tri_2',
    '큰 삼각형 B',
    'large_tri',
    [
      [0, 0],
      [0, 4],
      [2, 2],
    ],
    '#2F6F7E',
    '#4A8E9E',
    '#1F505C'
  ),
  med_tri: createPieceDef(
    'med_tri',
    '중간 삼각형',
    'med_tri',
    [
      [4, 4],
      [4, 2],
      [2, 4],
    ],
    '#E2A83B',
    '#F0BE5C',
    '#BD8620'
  ),
  small_tri_1: createPieceDef(
    'small_tri_1',
    '작은 삼각형 A',
    'small_tri',
    [
      [4, 0],
      [4, 2],
      [3, 1],
    ],
    '#5B8C5A',
    '#78AB77',
    '#3F6B3E'
  ),
  small_tri_2: createPieceDef(
    'small_tri_2',
    '작은 삼각형 B',
    'small_tri',
    [
      [2, 2],
      [1, 3],
      [3, 3],
    ],
    '#8B5E83',
    '#A87B9F',
    '#6B4263'
  ),
  square: createPieceDef(
    'square',
    '정사각형',
    'square',
    [
      [2, 2],
      [3, 1],
      [4, 2],
      [3, 3],
    ],
    '#455A8A',
    '#6077AA',
    '#2E3F69'
  ),
  parallelogram: createPieceDef(
    'parallelogram',
    '평행사변형',
    'parallelogram',
    [
      [0, 4],
      [2, 4],
      [3, 3],
      [1, 3],
    ],
    '#C97A40',
    '#DE955E',
    '#A15B26',
    true
  ),
};

export const PIECE_LIST: PieceDef[] = PIECE_IDS.map((id) => PIECE_DEFS[id]);

/** Reference square transforms that reproduce the exact [0, 4] x [0, 4] layout. */
export const STANDARD_SQUARE_TRANSFORMS: PieceTransform[] = PIECE_IDS.map((id) => ({
  id,
  x: PIECE_DEFS[id].baseCentroid.x,
  y: PIECE_DEFS[id].baseCentroid.y,
  angleStep: 0,
  flipped: false,
}));

export function normalizeAngleStep(step: number): number {
  return ((Math.round(step) % 8) + 8) % 8;
}

export function normalizeAngleDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function transformPoint(
  p: Point,
  x: number,
  y: number,
  angleDeg: number,
  flipped: boolean
): Point {
  const px = flipped ? -p.x : p.x;
  const py = p.y;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: px * cos - py * sin + x,
    y: px * sin + py * cos + y,
  };
}

/** Computes the world-space CCW polygon for a piece given its transform (supports continuous angle override). */
export function getPieceWorldPolygon(
  transform: PieceTransform,
  overrideAngleDeg?: number
): Polygon {
  const def = PIECE_DEFS[transform.id];
  const angleDeg =
    overrideAngleDeg !== undefined
      ? overrideAngleDeg
      : normalizeAngleStep(transform.angleStep) * 45;
  const pts = def.localVertices.map((v) =>
    transformPoint(v, transform.x, transform.y, angleDeg, transform.flipped)
  );
  // Flip reverses orientation; reverse back so the output is always strictly CCW.
  return transform.flipped ? pts.reverse() : pts;
}

export function computeBoundingBox(polygons: Polygon[]): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polygons) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 4, maxY: 4, width: 4, height: 4 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function bboxesOverlap(a: BoundingBox, b: BoundingBox, pad = 0): boolean {
  return !(
    a.maxX + pad < b.minX ||
    b.maxX + pad < a.minX ||
    a.maxY + pad < b.minY ||
    b.maxY + pad < a.minY
  );
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function cross2(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Exact convex polygon intersection via Sutherland-Hodgman clipping. Both polygons must be CCW. */
export function convexPolygonIntersection(subject: Polygon, clip: Polygon): Polygon {
  let output = subject;
  const clipLen = clip.length;

  for (let i = 0; i < clipLen; i++) {
    const cp1 = clip[i];
    const cp2 = clip[(i + 1) % clipLen];
    const input = output;
    output = [];
    if (input.length === 0) break;

    let s = input[input.length - 1];
    let sInside = cross2(cp1, cp2, s) >= -1e-9;

    for (let j = 0; j < input.length; j++) {
      const e = input[j];
      const eInside = cross2(cp1, cp2, e) >= -1e-9;

      if (eInside) {
        if (!sInside) {
          const inter = lineSegmentIntersectionInfinite(s, e, cp1, cp2);
          if (inter) output.push(inter);
        }
        output.push(e);
      } else if (sInside) {
        const inter = lineSegmentIntersectionInfinite(s, e, cp1, cp2);
        if (inter) output.push(inter);
      }

      s = e;
      sInside = eInside;
    }
  }

  return output;
}

function lineSegmentIntersectionInfinite(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point
): Point | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((b1.x - a1.x) * dy2 - (b1.y - a1.y) * dx2) / denom;
  return {
    x: a1.x + t * dx1,
    y: a1.y + t * dy1,
  };
}

export function convexOverlapArea(a: Polygon, b: Polygon): number {
  const ba = computeBoundingBox([a]);
  const bb = computeBoundingBox([b]);
  if (!bboxesOverlap(ba, bb, -1e-7)) return 0;
  const inter = convexPolygonIntersection(a, b);
  if (inter.length < 3) return 0;
  return polygonArea(inter);
}

/** Total pairwise overlap area across a set of convex polygons. */
export function totalPairwiseOverlap(polygons: Polygon[]): number {
  let total = 0;
  for (let i = 0; i < polygons.length; i++) {
    for (let j = i + 1; j < polygons.length; j++) {
      total += convexOverlapArea(polygons[i], polygons[j]);
    }
  }
  return total;
}

/** Point-in-convex-polygon test (CCW polygon).
 *  margin > 0 shrinks polygon (strictly inside), margin < 0 expands slightly. */
export function pointInConvexPolygon(
  p: Point,
  poly: Polygon,
  margin = 0
): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-12) continue;
    const signedDist = (ex * (p.y - a.y) - ey * (p.x - a.x)) / len;
    if (signedDist < margin) return false;
  }
  return true;
}

/** Point-in-general-polygon (ray casting, supports non-convex and multi-loop with holes via even-odd rule). */
export function pointInPolygonsEvenOdd(p: Point, polygons: Polygon[]): boolean {
  let inside = false;
  for (const poly of polygons) {
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect =
        yi > p.y !== yj > p.y &&
        p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
  }
  return inside;
}

/** Computes total shared collinear edge length between two convex polygons. */
export function sharedEdgeLength(a: Polygon, b: Polygon, tol = 1e-3): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    const dx = a1.x - a0.x;
    const dy = a1.y - a0.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const ux = dx / len;
    const uy = dy / len;

    for (let j = 0; j < b.length; j++) {
      const b0 = b[j];
      const b1 = b[(j + 1) % b.length];

      // Perpendicular distance of b0 and b1 to line(a0, a1)
      const d0 = Math.abs((b0.x - a0.x) * -uy + (b0.y - a0.y) * ux);
      const d1 = Math.abs((b1.x - a0.x) * -uy + (b1.y - a0.y) * ux);
      if (d0 > tol || d1 > tol) continue;

      const t0 = (b0.x - a0.x) * ux + (b0.y - a0.y) * uy;
      const t1 = (b1.x - a0.x) * ux + (b1.y - a0.y) * uy;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(len, Math.max(t0, t1));
      if (hi - lo > tol) {
        total += hi - lo;
      }
    }
  }
  return total;
}

/** Checks whether all polygons form a single connected component via edge contact >= minSharedEdge. */
export function isSingleConnectedComponent(
  polygons: Polygon[],
  minSharedEdge = 0.45
): boolean {
  const n = polygons.length;
  if (n <= 1) return true;
  const visited = new Array<boolean>(n).fill(false);
  const queue: number[] = [0];
  visited[0] = true;
  let count = 1;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (let next = 0; next < n; next++) {
      if (visited[next]) continue;
      if (sharedEdgeLength(polygons[cur], polygons[next]) >= minSharedEdge) {
        visited[next] = true;
        count++;
        queue.push(next);
      }
    }
  }
  return count === n;
}

/** Centers a set of transforms so their union bounding box is centered at (0, 0). */
export function centerTransforms(transforms: PieceTransform[]): PieceTransform[] {
  const polys = transforms.map((t) => getPieceWorldPolygon(t));
  const box = computeBoundingBox(polys);
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  return transforms.map((t) => ({
    ...t,
    x: roundCoord(t.x - cx),
    y: roundCoord(t.y - cy),
  }));
}

export function roundCoord(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

interface DirectedSeg {
  a: Point;
  b: Point;
  aKey: string;
  bKey: string;
  used: boolean;
}

function pointWeldKey(p: Point): string {
  // 1e-4 resolution welding cleanly snaps identical geometric vertices from sqrt(2) arithmetic
  const qx = Math.round(p.x * 1e4);
  const qy = Math.round(p.y * 1e4);
  return `${qx === 0 ? 0 : qx},${qy === 0 ? 0 : qy}`;
}

function segmentIntersectionParam(
  a0: Point,
  a1: Point,
  b0: Point,
  b1: Point
): number | null {
  const dx1 = a1.x - a0.x;
  const dy1 = a1.y - a0.y;
  const dx2 = b1.x - b0.x;
  const dy2 = b1.y - b0.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-10) return null;
  const t = ((b0.x - a0.x) * dy2 - (b0.y - a0.y) * dx2) / denom;
  const u = ((b0.x - a0.x) * dy1 - (b0.y - a0.y) * dx1) / denom;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return Math.min(1, Math.max(0, t));
  }
  return null;
}

/**
 * Extracts exact union boundary loops (outer loops CCW + any holes CW)
 * from a collection of non-overlapping CCW convex polygons via planar edge splitting.
 */
export function computeUnionPolygons(polygons: Polygon[]): Polygon[] {
  const allEdges: { polyIdx: number; a: Point; b: Point }[] = [];
  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    const poly = polygons[pIdx];
    for (let i = 0; i < poly.length; i++) {
      allEdges.push({
        polyIdx: pIdx,
        a: poly[i],
        b: poly[(i + 1) % poly.length],
      });
    }
  }

  const boundarySegs: DirectedSeg[] = [];
  const segSet = new Set<string>();
  const weldedPoints = new Map<string, Point>();

  const weld = (p: Point): { pt: Point; key: string } => {
    const key = pointWeldKey(p);
    let existing = weldedPoints.get(key);
    if (!existing) {
      existing = { x: roundCoord(p.x), y: roundCoord(p.y) };
      weldedPoints.set(key, existing);
    }
    return { pt: existing, key };
  };

  for (let i = 0; i < allEdges.length; i++) {
    const e = allEdges[i];
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;

    const params: number[] = [0, 1];

    for (let j = 0; j < allEdges.length; j++) {
      if (allEdges[j].polyIdx === e.polyIdx) continue;
      const other = allEdges[j];

      // 1) Proper crossing
      const tCross = segmentIntersectionParam(e.a, e.b, other.a, other.b);
      if (tCross !== null) params.push(tCross);

      // 2) Endpoint projection onto collinear/touching edge
      for (const pt of [other.a, other.b]) {
        const perp = Math.abs((pt.x - e.a.x) * -uy + (pt.y - e.a.y) * ux);
        if (perp < 5e-4) {
          const proj = ((pt.x - e.a.x) * ux + (pt.y - e.a.y) * uy) / len;
          if (proj > 1e-5 && proj < 1 - 1e-5) {
            params.push(proj);
          }
        }
      }
    }

    params.sort((a, b) => a - b);
    const uniqueParams: number[] = [];
    for (const t of params) {
      if (
        uniqueParams.length === 0 ||
        t - uniqueParams[uniqueParams.length - 1] > 1e-5
      ) {
        uniqueParams.push(t);
      }
    }
    if (uniqueParams[uniqueParams.length - 1] < 1 - 1e-5) {
      uniqueParams.push(1);
    } else {
      uniqueParams[uniqueParams.length - 1] = 1;
    }

    // Outward normal (to the right of CCW directed edge)
    const nx = uy;
    const ny = -ux;

    for (let k = 0; k < uniqueParams.length - 1; k++) {
      const t0 = uniqueParams[k];
      const t1 = uniqueParams[k + 1];
      const subLen = (t1 - t0) * len;
      if (subLen < 5e-4) continue;

      const uPt = { x: e.a.x + dx * t0, y: e.a.y + dy * t0 };
      const vPt = { x: e.a.x + dx * t1, y: e.a.y + dy * t1 };
      const mid = { x: (uPt.x + vPt.x) * 0.5, y: (uPt.y + vPt.y) * 0.5 };

      // Probe slightly outside the edge; if inside any polygon, this is an internal seam.
      const probeDist = Math.min(2e-3, subLen * 0.25);
      const probeOut = { x: mid.x + nx * probeDist, y: mid.y + ny * probeDist };

      let isInternal = false;
      for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
        if (pointInConvexPolygon(probeOut, polygons[pIdx], 1e-5)) {
          isInternal = true;
          break;
        }
      }
      if (isInternal) continue;

      const wa = weld(uPt);
      const wb = weld(vPt);
      if (wa.key === wb.key) continue;

      const dirKey = `${wa.key}->${wb.key}`;
      if (segSet.has(dirKey)) continue;
      segSet.add(dirKey);

      boundarySegs.push({
        a: wa.pt,
        b: wb.pt,
        aKey: wa.key,
        bKey: wb.key,
        used: false,
      });
    }
  }

  // Adjacency by start vertex
  const outgoing = new Map<string, DirectedSeg[]>();
  for (const seg of boundarySegs) {
    let list = outgoing.get(seg.aKey);
    if (!list) {
      list = [];
      outgoing.set(seg.aKey, list);
    }
    list.push(seg);
  }

  const rawLoops: Polygon[] = [];

  for (const startSeg of boundarySegs) {
    if (startSeg.used) continue;
    const loop: Point[] = [];
    let curSeg: DirectedSeg | undefined = startSeg;
    let guard = 0;

    while (curSeg && !curSeg.used && guard++ < boundarySegs.length + 5) {
      curSeg.used = true;
      loop.push(curSeg.a);

      const candidates: DirectedSeg[] = (outgoing.get(curSeg.bKey) || []).filter(
        (s) => !s.used
      );
      if (candidates.length === 0) break;

      if (candidates.length === 1) {
        curSeg = candidates[0];
      } else {
        // Pinch vertex: pick outgoing segment with smallest CW sweep from backward direction (hugs interior on left)
        const backAngle = Math.atan2(curSeg.a.y - curSeg.b.y, curSeg.a.x - curSeg.b.x);
        let bestSeg = candidates[0];
        let bestDelta = Infinity;
        for (const cand of candidates) {
          const outAngle = Math.atan2(cand.b.y - cand.a.y, cand.b.x - cand.a.x);
          // CW angle from backAngle to outAngle in (0, 2pi]
          let delta = backAngle - outAngle;
          while (delta <= 1e-9) delta += Math.PI * 2;
          while (delta > Math.PI * 2 + 1e-9) delta -= Math.PI * 2;
          if (delta < bestDelta) {
            bestDelta = delta;
            bestSeg = cand;
          }
        }
        curSeg = bestSeg;
      }
    }

    if (loop.length >= 3) {
      const simplified = simplifyCollinearLoop(loop);
      if (simplified.length >= 3 && polygonArea(simplified) > 1e-3) {
        rawLoops.push(simplified);
      }
    }
  }

  // Sort outer loops (positive signed area, largest first) then hole loops (negative signed area)
  rawLoops.sort((a, b) => signedPolygonArea(b) - signedPolygonArea(a));
  return rawLoops;
}

/** Removes redundant collinear consecutive vertices from a closed polygon loop. */
export function simplifyCollinearLoop(poly: Polygon, tol = 1e-4): Polygon {
  let pts = poly.slice();
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    const next: Point[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const cur = pts[i];
      const nxt = pts[(i + 1) % n];
      const d1 = dist(prev, cur);
      const d2 = dist(cur, nxt);
      if (d1 < tol) {
        changed = true;
        continue;
      }
      const cross = Math.abs(cross2(prev, cur, nxt)) / (d1 * Math.max(d2, 1e-9));
      const dot =
        ((cur.x - prev.x) * (nxt.x - cur.x) + (cur.y - prev.y) * (nxt.y - cur.y)) /
        (d1 * Math.max(d2, 1e-9));
      // Collinear continuing forward
      if (cross < tol && dot > 0) {
        changed = true;
        continue;
      }
      next.push(cur);
    }
    pts = next;
  }
  return pts.map((p) => ({ x: roundCoord(p.x), y: roundCoord(p.y) }));
}

/** Counts the number of concave interior vertices across outer boundary loops (higher = trickier silhouette). */
export function countConcaveVertices(unionPolygons: Polygon[]): number {
  let concave = 0;
  for (const loop of unionPolygons) {
    const isOuter = signedPolygonArea(loop) > 0;
    const n = loop.length;
    for (let i = 0; i < n; i++) {
      const prev = loop[(i - 1 + n) % n];
      const cur = loop[i];
      const next = loop[(i + 1) % n];
      const c = cross2(prev, cur, next);
      if (isOuter && c < -1e-4) concave++;
      if (!isOuter && c > 1e-4) concave++;
    }
  }
  return concave;
}

/** Computes a compact FNV-1a 64-bit hex digest (via two 32-bit hashes) of a string. */
function hashStringHex(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a translation-, 45°-rotation-, and reflection-invariant canonical hash
 * of a silhouette across all 16 symmetries of the dihedral group D8.
 */
export function computeCanonicalSilhouetteHash(polygons: Polygon[]): string {
  let bestSignature = '';

  for (let flipIdx = 0; flipIdx < 2; flipIdx++) {
    const flipped = flipIdx === 1;
    for (let step = 0; step < 8; step++) {
      const rad = (step * Math.PI) / 4;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      const transformedLoops: Polygon[] = polygons.map((poly) => {
        const pts = poly.map((p) => {
          const px = flipped ? -p.x : p.x;
          const py = p.y;
          return {
            x: px * cos - py * sin,
            y: px * sin + py * cos,
          };
        });
        return flipped ? pts.reverse() : pts;
      });

      const box = computeBoundingBox(transformedLoops);
      const loopStrings: string[] = transformedLoops.map((loop) => {
        const quantized = loop.map((p) => {
          const qx = Math.round((p.x - box.minX) * 50);
          const qy = Math.round((p.y - box.minY) * 50);
          return `${qx === 0 ? 0 : qx}:${qy === 0 ? 0 : qy}`;
        });
        // Rotate cyclic vertex list to start at lexicographically minimal vertex
        let minIdx = 0;
        for (let i = 1; i < quantized.length; i++) {
          if (quantized[i] < quantized[minIdx]) {
            minIdx = i;
          }
        }
        const rotated: string[] = [];
        for (let i = 0; i < quantized.length; i++) {
          rotated.push(quantized[(minIdx + i) % quantized.length]);
        }
        const sign = signedPolygonArea(loop) >= 0 ? '+' : '-';
        return `${sign}[${rotated.join(',')}]`;
      });

      loopStrings.sort();
      const sig = loopStrings.join('|');
      if (bestSignature === '' || sig < bestSignature) {
        bestSignature = sig;
      }
    }
  }

  return hashStringHex(bestSignature);
}

/** Validates a 7-piece placement for exact area (16.0), zero overlap, single connected component, and clean union. */
export function validatePuzzlePlacement(
  transforms: PieceTransform[],
  minSharedEdge = 0.45
): {
  valid: boolean;
  reason?: string;
  totalArea: number;
  overlapArea: number;
  connected: boolean;
  unionPolygons: Polygon[];
  unionArea: number;
  bounds: BoundingBox;
} {
  if (transforms.length !== 7) {
    return {
      valid: false,
      reason: 'Expected 7 pieces',
      totalArea: 0,
      overlapArea: 0,
      connected: false,
      unionPolygons: [],
      unionArea: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  const uniqueIds = new Set(transforms.map((t) => t.id));
  if (uniqueIds.size !== 7) {
    return {
      valid: false,
      reason: 'Duplicate piece IDs',
      totalArea: 0,
      overlapArea: 0,
      connected: false,
      unionPolygons: [],
      unionArea: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  const polys = transforms.map((t) => getPieceWorldPolygon(t));
  const totalArea = polys.reduce((acc, p) => acc + polygonArea(p), 0);
  const overlapArea = totalPairwiseOverlap(polys);
  const connected = isSingleConnectedComponent(polys, minSharedEdge);
  const bounds = computeBoundingBox(polys);

  if (Math.abs(totalArea - TOTAL_TANGRAM_AREA) > 1e-5) {
    return {
      valid: false,
      reason: `Area mismatch: ${totalArea}`,
      totalArea,
      overlapArea,
      connected,
      unionPolygons: [],
      unionArea: 0,
      bounds,
    };
  }

  if (overlapArea > 1e-4) {
    return {
      valid: false,
      reason: `Overlap detected: ${overlapArea}`,
      totalArea,
      overlapArea,
      connected,
      unionPolygons: [],
      unionArea: 0,
      bounds,
    };
  }

  if (!connected) {
    return {
      valid: false,
      reason: 'Pieces do not form a single connected component',
      totalArea,
      overlapArea,
      connected,
      unionPolygons: [],
      unionArea: 0,
      bounds,
    };
  }

  const unionPolygons = computeUnionPolygons(polys);
  const unionArea = unionPolygons.reduce(
    (acc, loop) => acc + signedPolygonArea(loop),
    0
  );

  if (unionPolygons.length === 0 || Math.abs(unionArea - TOTAL_TANGRAM_AREA) > 2e-2) {
    return {
      valid: false,
      reason: `Union area mismatch: ${unionArea}`,
      totalArea,
      overlapArea,
      connected,
      unionPolygons,
      unionArea,
      bounds,
    };
  }

  return {
    valid: true,
    totalArea,
    overlapArea,
    connected,
    unionPolygons,
    unionArea,
    bounds,
  };
}

/** Converts union polygons into a single SVG path `d` string (compatible with fill-rule="evenodd"). */
export function polygonsToSvgPath(polygons: Polygon[]): string {
  return polygons
    .map((poly) => {
      if (poly.length === 0) return '';
      const head = `M ${poly[0].x.toFixed(4)} ${poly[0].y.toFixed(4)}`;
      const rest = poly
        .slice(1)
        .map((p) => `L ${p.x.toFixed(4)} ${p.y.toFixed(4)}`)
        .join(' ');
      return `${head} ${rest} Z`;
    })
    .filter(Boolean)
    .join(' ');
}
