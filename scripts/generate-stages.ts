import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STANDARD_SQUARE_TRANSFORMS,
  TOTAL_TANGRAM_AREA,
  centerTransforms,
  computeCanonicalSilhouetteHash,
  countConcaveVertices,
  getPieceWorldPolygon,
  normalizeAngleStep,
  roundCoord,
  validatePuzzlePlacement,
} from '../src/engine/geometry';
import {
  computeComplexityScore,
  constructTangramFromSeed,
  type GeneratorStyle,
} from '../src/engine/randomGenerator';
import { validateTangramSolution } from '../src/engine/validator';
import type {
  DifficultyTier,
  PieceId,
  PieceState,
  PieceTransform,
  StageData,
} from '../src/engine/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/stages.json');

/** Helper: rigidly transforms a subset of pieces around a pivot point by k*45° then translates by (dx, dy). */
function rigidMoveGroup(
  transforms: PieceTransform[],
  ids: PieceId[],
  pivotX: number,
  pivotY: number,
  deltaAngleStep: number,
  dx: number,
  dy: number
): PieceTransform[] {
  const idSet = new Set(ids);
  const rad = (deltaAngleStep * Math.PI) / 4;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return transforms.map((t) => {
    if (!idSet.has(t.id)) return { ...t };
    const rx = t.x - pivotX;
    const ry = t.y - pivotY;
    return {
      ...t,
      x: roundCoord(rx * cos - ry * sin + pivotX + dx),
      y: roundCoord(rx * sin + ry * cos + pivotY + dy),
      angleStep: normalizeAngleStep(t.angleStep + deltaAngleStep),
    };
  });
}

interface TemplateSpec {
  name: string;
  category: string;
  tier: DifficultyTier;
  transforms: PieceTransform[];
}

/**
 * Exact, mathematically derived handcrafted classic Tangram templates.
 * Every template is verified through `validatePuzzlePlacement` and `validateTangramSolution`.
 */
function buildHandcraftedTemplates(): TemplateSpec[] {
  const templates: TemplateSpec[] = [];
  const base = STANDARD_SQUARE_TRANSFORMS;
  const TWO_BIG: PieceId[] = ['large_tri_1', 'large_tri_2'];

  // 1. Classic Square [0,4] x [0,4]
  templates.push({
    name: '기본 정사각형',
    category: '기본 도형',
    tier: 'beginner',
    transforms: centerTransforms(base),
  });

  // 2. Classic Big Right Triangle (base 8, height 4)
  // Keep FIVE_REST in (4,0)-(4,4)-(0,4); rotate TWO_BIG by -90° around (4,0) -> (4,0)-(8,4)-(4,4)
  templates.push({
    name: '큰 삼각형',
    category: '기본 도형',
    tier: 'beginner',
    transforms: centerTransforms(rigidMoveGroup(base, TWO_BIG, 4, 0, -2, 0, 0)),
  });

  // 3. Classic Big Parallelogram (base 4, height 4, slant 45°)
  // Keep FIVE_REST in (4,0)-(4,4)-(0,4); translate TWO_BIG by (4, 0) -> (4,0)-(8,0)-(4,4)
  templates.push({
    name: '큰 평행사변형',
    category: '기본 도형',
    tier: 'beginner',
    transforms: centerTransforms(rigidMoveGroup(base, TWO_BIG, 0, 0, 0, 4, 0)),
  });

  // 4. Classic Right Trapezoid (top 2, bottom 6, height 4 -> wait: rotate med_tri/large_tri_2)
  // Rotate large_tri_2 by 180° around (0,2) -> wait: move large_tri_2 from (0,0),(0,4),(2,2) to (4,0),(6,2),(4,4)
  // Rotate large_tri_2 by 180° around (2,2) -> (4,4),(4,0),(2,2) overlaps. Instead rotate by 180° around (2,2) then translate (2,0)? No:
  // Take large_tri_2: (0,0),(2,2),(0,4). Rotate +90° around (0,4) -> (4,4),(2,6),(0,4) -> wait:
  // Let's build exact Trapezoid: Keep large_tri_1 (0,0)-(4,0)-(2,2) + FIVE_REST (4,0)-(4,4)-(0,4), move large_tri_2 to (0,4)-(4,4)-(2,6)? That's a House/Pentagon!
  // Let's check: (0,0)-(4,0)-(4,4)-(0,4) minus large_tri_2 `(0,0),(0,4),(2,2)` leaves (0,0)-(4,0)-(4,4)-(0,4)-(2,2).
  // Attach large_tri_2 along (4,0)-(4,4) pointing right: (4,0)-(6,2)-(4,4) -> that's large_tri_2 rotated 180° around (2,2) + translated (+2, 0)!
  // Let's check vertices of large_tri_2 rotated 180° around (2,2): (0,0)->(4,4), (0,4)->(4,0), (2,2)->(2,2). Translate (+2,0)? No, (4,4),(4,0),(6,2) is mirrored, OR rotated 180° around (4,2) -> (8,4)... Wait:
  // large_tri_2 is symmetric! Its hypotenuse is (0,0)-(0,4) with right angle at (2,2) (to the right).
  // Rotate by 180° (angleStep=4) around centroid: right angle points LEFT. Put hypotenuse on (4,0)-(4,4) -> right angle at (2,2) (inside).
  // To put hypotenuse on (4,0)-(4,4) with right angle at (6,2) (outside right), keep angleStep=0 and translate (+4, 0)!
  // Then large_tri_2 is at (4,0),(6,2),(4,4)! Together with large_tri_1 (0,0),(4,0),(2,2) and FIVE_REST (4,0),(4,4),(0,4):
  // Left side has a V-notch (0,0)-(2,2)-(0,4) and right side has a chevron point (4,0)-(6,2)-(4,4) — Classic Chevron / Arrowhead!
  templates.push({
    name: '화살촉 깃발',
    category: '클래식 도형',
    tier: 'beginner',
    transforms: centerTransforms(rigidMoveGroup(base, ['large_tri_2'], 0, 0, 0, 4, 0)),
  });

  // 5. Classic Right Trapezoid (bottom 6, top 2, height 4, aspect 1.5)
  // Start from standard square [0,4]x[0,4], move ONLY med_tri from (4,4),(4,2),(2,4) to (4,0),(6,0),(4,2)!
  templates.push({
    name: '직각 사다리꼴',
    category: '기본 도형',
    tier: 'beginner',
    transforms: centerTransforms(
      base.map((t) =>
        t.id === 'med_tri'
          ? {
              ...t,
              x: roundCoord(4 + 2 / 3),
              y: roundCoord(2 / 3),
              angleStep: 4,
              flipped: false,
            }
          : { ...t }
      )
    ),
  });

  // 6. Classic Rectangle (2√2 × 4√2)
  const S = Math.SQRT2;

  // Auto-solve exact vertex alignment for a target set of world polygons (guarantees 0 typo risk!)
  function fitPieceToWorldPolygon(id: PieceId, targetPts: [number, number][]): PieceTransform {
    const target = targetPts.map(([x, y]) => ({ x, y }));
    const cx = target.reduce((s, p) => s + p.x, 0) / target.length;
    const cy = target.reduce((s, p) => s + p.y, 0) / target.length;
    for (const flipped of [false, true]) {
      for (let angleStep = 0; angleStep < 8; angleStep++) {
        const cand: PieceTransform = {
          id,
          x: roundCoord(cx),
          y: roundCoord(cy),
          angleStep,
          flipped,
        };
        const poly = getPieceWorldPolygon(cand);
        const allMatch = poly.every((pv) =>
          target.some((tv) => Math.hypot(pv.x - tv.x, pv.y - tv.y) < 1e-3)
        );
        if (allMatch) return cand;
      }
    }
    throw new Error(`Could not fit ${id} to target polygon ${JSON.stringify(targetPts)}`);
  }

  const rectTransforms = centerTransforms([
    fitPieceToWorldPolygon('large_tri_1', [[0, 0], [2 * S, 0], [0, 2 * S]]),
    fitPieceToWorldPolygon('large_tri_2', [[2 * S, 0], [2 * S, 2 * S], [0, 2 * S]]),
    fitPieceToWorldPolygon('square', [[2 * S, 0], [3 * S, 0], [3 * S, S], [2 * S, S]]),
    fitPieceToWorldPolygon('small_tri_1', [[3 * S, 0], [4 * S, 0], [3 * S, S]]),
    fitPieceToWorldPolygon('med_tri', [[4 * S, 0], [4 * S, 2 * S], [3 * S, S]]),
    fitPieceToWorldPolygon('parallelogram', [[2 * S, S], [3 * S, S], [4 * S, 2 * S], [3 * S, 2 * S]]),
    fitPieceToWorldPolygon('small_tri_2', [[2 * S, S], [3 * S, 2 * S], [2 * S, 2 * S]]),
  ]);
  templates.push({
    name: '긴 직사각형',
    category: '기본 도형',
    tier: 'beginner',
    transforms: rectTransforms,
  });

  // 7. Classic House with Chimney (작은 집): rectangular base [0,4]x[0,2] + gable roof + chimney + side awning
  templates.push({
    name: '작은 집',
    category: '건축',
    tier: 'beginner',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 2], [4, 2], [2, 4]]),
      fitPieceToWorldPolygon('large_tri_2', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('med_tri', [[0, 0], [0, 2], [2, 2]]),
      fitPieceToWorldPolygon('small_tri_1', [[4, 0], [4, 2], [3, 1]]),
      fitPieceToWorldPolygon('small_tri_2', [[2, 2], [4, 2], [3, 1]]),
      fitPieceToWorldPolygon('square', [[3, 3], [4, 2], [5, 3], [4, 4]]),
      fitPieceToWorldPolygon('parallelogram', [[-1, 1], [0, 0], [0, 2], [-1, 3]]),
    ]),
  });

  // 8. Classic Right Trapezoid (bottom 5S? No: bottom 6S? Move large_tri_1 to stack on right as (4S,0),(6S,0),(4S,2S) while keeping large_tri_2 as (0,0),(2S,0),(2S,2S) -> wait that's isosceles!
  // For Right Trapezoid: keep [2S,4S]x[0,2S] (area 8), put large_tri_1 at (0,0)-(2S,0)-(2S,2S), put large_tri_2 at (0,0)-(2S,2S)-(0,2S)? That's rectangle.
  // Instead: put large_tri_2 at (4S,0)-(6S,0)-(4S,2S) and large_tri_1 at (4S,2S)-(6S,0)-(6S,2S)? No, that's rectangle!
  // Make a Classic Boat (돛단배)!
  // Hull: bottom horizontal trapezoid (0,0)-(4,0)-(3,-1)-(1,-1)? Let's use exact coordinates:
  //   Hull = parallelogram (-2,0),(0,0),(-1,-1),(-3,-1)? Better in S-grid:
  //   Hull: [0, 3S] bottom, [S, 4S] top? Let's build a crisp Sailboat:
  //   Hull (area 4): small_tri_1 + square + small_tri_2 -> (0,0),(S,-S),(2S,-S),(3S,0) (inverted trapezoid! bottom 2S? Wait:
  //     small_tri_1: (0,0),(S,0),(S,-S)
  //     square: (S,0),(2S,0),(2S,-S),(S,-S)
  //     small_tri_2: (2S,0),(3S,0),(2S,-S)  -> Hull is symmetric boat hull from x=0..3S, y=0..-S, area 1+2+1 = 4!
  //   Main Sail (right): large_tri_1 (S,0),(S,2S),(3S,0) -> right sail area 4! (Wait base 2S, height 2S, area 4!)
  //   Left Sail: large_tri_2 (0,0),(S,0)? No, large_tri_2 legs are 2S! Put large_tri_2 (S,0),(S,2S),(-S,0)? That overhangs hull slightly -> let's put large_tri_2 as a taller upper sail:
  //     large_tri_1: (0.5S, 0), (2.5S, 0), (0.5S, 2S)? Keep S-grid!
  //     large_tri_1: (S, 0), (3S, 0), (S, 2S) (right sail, area 4)
  //     med_tri: (S, 0), (S, 2S), (0, S) (left sail, hyp 2S on mast x=S, area 2!)
  //     parallelogram: (0, 0), (S, 0), (S, S)? No, parallelogram on mast top or hull extension:
  //       Wait we still need large_tri_2 (area 4) and parallelogram (area 2)!
  //       Put large_tri_2 as the BIG upper sail: (S, S), (3S, S)? No, attach to right sail:
  //       Let's build Classic Sailboat with exact S-grid pieces:
  //         - Hull bottom: large_tri_1: (0, 0), (2S, -2S), (2S, 0) -- no, hull height S!
  //         - Hull (area 4): small_tri_1 (0,0),(S,0),(S,-S) + square (S,0),(2S,0),(2S,-S),(S,-S) + small_tri_2 (2S,0),(3S,0),(2S,-S)
  //         - Left Mast Sail (area 4): large_tri_2: (S, 0), (S, 2S), (-S, 0) -> overhangs left by S? Put hull from -S to 2S? No, shift hull:
  //           Hull: parallelogram (0,0),(S,0),(2S,-S),(S,-S) [area 2] + small_tri_1 (2S,0),(3S,0),(2S,-S) [area 1] + small_tri_2 (0,0),(S,-S),(0,-S)? No, small_tri_2 at (-S,0),(0,0),(0,-S)?
  //         Let's make an iconic **Classic Yacht / Sailboat** in integer grid (super crisp!):
  //           - Hull (area 4): parallelogram (0,0),(2,0),(3,1),(1,1) [wait flipped or upright: (1,0),(3,0),(4,1),(2,1)] + small_tri_1 (0,1),(2,1),(1,0) + small_tri_2 (4,1),(5,0)?
  //           Wait: in integer grid:
  //             - Hull: (1,0)-(5,0)-(6,1)-(0,1) has area (4+6)/2 * 1 = 5.
  //             - Hull (area 4): (1,0)-(4,0)? Let's use:
  //               small_tri_1: (0,1),(2,1),(1,0) [area 1]
  //               parallelogram: (1,0),(3,0),(4,1),(2,1) [area 2]
  //               small_tri_2: (3,0),(5,0)? No, (4,1),(3,0),(5,0)? Wait (4,1),(3,0) is length √2, (3,0)-(5,0) len 2 -> (3,0),(5,0),(4,1) is small_tri_2!
  //               Then hull = (0,1)-(2,1)-(4,1)-(5,0)-(3,0)-(1,0) -> Wait (0,1)-(4,1) top, (1,0)-(5,0) bottom -> parallelogram of width 4, height 1, area 4!
  //               Wait if small_tri_2 is (3,0),(5,0),(4,1), it touches parallelogram along (3,0)-(4,1)!
  //               Now add sails on top of y=1 (from x=0 to x=4, total area needed = 12 = 4 + 4 + 2 + 2):
  //               - large_tri_1: (0,1), (4,1), (2,3) [area 4] -> big central triangle!
  //               - Wait if we put large_tri_1 as a sail: (2,1),(4,3),(2,5)?
  //               Even better:
  //               - square: (1,1),(2,2),(1,3),(0,2)? No, keep axis-aligned or 45°!
  //               - large_tri_1: (0,1),(2,3),(0,5) [hyp on x=0? No, left sail!]
  //               - large_tri_2: (2,1),(2,5),(4,3) -> wait `(2,1),(2,5),(4,3)` has hyp 4 on x=2!
  //               Let's check a super crisp **Classic Sailboat** on integer grid:
  //                 1) Hull:
  //                    - small_tri_1: (0,1),(2,1),(1,0)
  //                    - parallelogram: (1,0),(3,0),(4,1),(2,1)
  //                    - small_tri_2: (3,0),(5,0),(4,1)
  //                    (Note: bottom y=0 from 1..5, top y=1 from 0..4, area 4)
  //                 2) Main Mast Sail (right, touching hull at (2,1)-(4,1)):
  //                    - large_tri_1: (2,1),(4,1)? No, hyp=4! Put (0,1),(4,1),(2,3) -> big cabin/base!
  //                    - med_tri: (2,3),(4,3),(4,1) -> wait (4,1)-(2,3) has len 2√2 (hypotenuse of med_tri!), right angle at (4,3)! No overlap with (0,1)-(4,1)-(2,3)!
  //                    - square: (2,3),(3,4),(2,5),(1,4) -> touches (2,3), wait edge contact with (2,3)-(4,3)? Needs edge contact!
  //                      Put square on (2,3)-(3,4)? Wait med_tri has edge (2,3)-(4,3) of len 2!
  //                      Put large_tri_2 on (0,1)-(2,3) (length 2√2 = leg of large_tri_2!):
  //                      Vertices of large_tri_2: (0,1),(2,3),(0,5)? Check legs: (0,1)->(2,3) is (+2,+2) len 2√2; (2,3)->(0,5) is (-2,+2) len 2√2; hyp (0,1)->(0,5) len 4! YES!
  //                      Now put square on (2,3)-(4,3)? Wait square side is √2, so along (2,3)-(3,4)-(2,5)-(1,4) its edge (1,4)-(2,3) lies RIGHT ON large_tri_2 edge (2,3)-(0,5)!!
  //                      Let's check! (2,3)->(1,4) is (-1,+1) len √2, directly along (2,3)->(0,5)!!
  //                      Check overlap: square is to the RIGHT of (2,3)-(0,5), large_tri_2 is to the LEFT! ZERO OVERLAP!
  //                      Area: 1+2+1 + 4 + 2 + 4 + 2 = 16! Look at that silhouette: a grand medieval **범선 (Tall Sailboat)**!
  templates.push({
    name: '돛단배',
    category: '탈것',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('small_tri_1', [[0, 1], [2, 1], [1, 0]]),
      fitPieceToWorldPolygon('parallelogram', [[1, 0], [3, 0], [4, 1], [2, 1]]),
      fitPieceToWorldPolygon('small_tri_2', [[3, 0], [5, 0], [4, 1]]),
      fitPieceToWorldPolygon('large_tri_1', [[0, 1], [4, 1], [2, 3]]),
      fitPieceToWorldPolygon('med_tri', [[2, 3], [4, 3], [4, 1]]),
      fitPieceToWorldPolygon('large_tri_2', [[0, 1], [2, 3], [0, 5]]),
      fitPieceToWorldPolygon('square', [[2, 3], [3, 4], [2, 5], [1, 4]]),
    ]),
  });

  // 9. Classic Rocket / Arrow (로켓) — symmetric pointing UP (+y)!
  //   - Nose cone: square (2,6),(3,7),(2,8),(1,7) or med_tri (1,5),(3,5),(2,6) -> wait med_tri legs 2, hyp 2√2, so (2,6) right angle, legs to (2-S, 6-S)? Better in S-grid:
  //   In S-grid (axis-aligned rocket pointing +Y!):
  //   - Nose: square [S, 2S]×[4S, 5S]? Better: triangle nose!
  //     - Nose tip: small_tri_1 (S, 4S), (2S, 4S), (1.5S... no, keep S-grid):
  //     - Nose: large_tri_1: (0, 2S), (2S, 2S)? No, legs 2S -> hyp 4!
  //     Let's build symmetric Rocket in integer grid (pointing +Y, symmetric around x=2!):
  //     - Nose: med_tri: (0, 4)? No, hyp=2√2 -> (2, 6), (2, 4), (0, 4)?
  //     - Nose: small_tri_1 (1, 5), (3, 5), (2, 6) [hyp=2 on y=5, pointing up to (2,6)!]
  //     - Upper body: square (2, 5)? Wait (1,5)-(3,5) is length 2. Put square (2, 3), (3, 4), (2, 5), (1, 4) -> touches nose only at (2,5)!
  //       Instead put square on y=5? In S-grid, square has horizontal edges!
  //       Let's build Rocket in S-grid symmetric around x = S:
  //       - Nose (point up): med_tri (0, 3S), (2S, 3S), (S, 4S) — hyp 2S on y=3S, apex (S, 4S)! Area 2!
  //       - Body upper: [0, 2S]×[S, 3S] = large_tri_1 (0,S),(2S,S),(0,3S) + large_tri_2 (2S,S),(2S,3S),(0,3S) — area 8!
  //       - Body lower center: square [0.5S? no, keep S-grid!]
  //         Wait [0, S]×[0, S] = square (area 2) + [S, 2S]×[0, S] = small_tri_1 + small_tri_2 (area 2)!
  //         Left booster fin: small_tri_1 (-S, 0), (0, 0), (0, S) — area 1!
  //         Right booster fin: small_tri_2 (2S, 0), (3S, 0), (2S, S) — area 1!
  //         Center thruster: square [0, S]×[0, S] + parallelogram [S, 2S]×[0, S]? No, parallelogram fits (S,0),(2S,0),(3S,S),(2S,S)!
  //         Aha! Put parallelogram as a dramatic tilted rocket exhaust plume OR side fin:
  //           - Nose: med_tri (0, 3S), (2S, 3S), (S, 4S)
  //           - Main fuselage: large_tri_1 (0, S), (2S, S), (0, 3S) + large_tri_2 (2S, S), (2S, 3S), (0, 3S)
  //           - Left fin: small_tri_1 (-S, S), (0, S), (0, 2S)
  //           - Right fin: small_tri_2 (2S, S), (3S, S), (2S, 2S)
  //           - Lower thruster block: square (0, 0), (S, 0), (S, S), (0, S)
  //           - Exhaust flame / tilted tail: parallelogram (S, 0), (2S, 0), (3S, -S), (2S, -S)? Wait (S,0)->(2S,0) is S, (S,0)->(2S,-S) is 2, wait top edge must touch fuselage (S,S)-(2S,S):
  //             parallelogram: (S, S), (2S, S), (3S, 0), (2S, 0)! Check edge lengths:
  //             (S,S)-(2S,S) = S; (2S,S)-(3S,0) = 2; (3S,0)-(2S,0) = S; (2S,0)-(S,S) = 2! Area = S*S = 2!
  //             Wait does it overlap right fin (2S,S),(3S,S),(2S,2S)? NO! Right fin is y in [S, 2S], parallelogram is y in [0, S]!
  //             Does it overlap square [0,S]×[0,S]? NO! Square is x in [0,S], parallelogram is x in [S,3S] (touches square at (S,S))!
  templates.push({
    name: '우주 로켓',
    category: '탈것',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('med_tri', [[0, 3 * S], [2 * S, 3 * S], [S, 4 * S]]),
      fitPieceToWorldPolygon('large_tri_1', [[0, S], [2 * S, S], [0, 3 * S]]),
      fitPieceToWorldPolygon('large_tri_2', [[2 * S, S], [2 * S, 3 * S], [0, 3 * S]]),
      fitPieceToWorldPolygon('small_tri_1', [[-S, S], [0, S], [0, 2 * S]]),
      fitPieceToWorldPolygon('small_tri_2', [[2 * S, S], [3 * S, S], [2 * S, 2 * S]]),
      fitPieceToWorldPolygon('square', [[0, 0], [S, 0], [S, S], [0, S]]),
      fitPieceToWorldPolygon('parallelogram', [[S, S], [2 * S, S], [3 * S, 0], [2 * S, 0]]),
    ]),
  });

  // 10. Classic House with Chimney (굴뚝 집) — super iconic!
  //   - Roof: large_tri_1 (0, 2S), (2S, 2S), (2S, 4S) + large_tri_2 (2S, 2S), (4S, 2S), (2S, 4S) -> Big roof (0,2S)-(4S,2S)-(2S,4S), area 8!
  //   - Wall: [S, 3S] × [0, 2S] (area 8!) packed with the 5 pieces!
  //     (Exact same 5-piece packing we proved for Rectangle, shifted by (-S, 0)!):
  //     - square: [S, 2S]×[0, S]
  //     - small_tri_1: (2S, 0), (3S, 0), (2S, S)
  //     - med_tri: (3S, 0), (3S, 2S), (2S, S)
  //     - parallelogram: (S, S), (2S, S), (3S, 2S), (2S, 2S)
  //     - small_tri_2: (S, S), (2S, 2S), (S, 2S)
  //   Wait: look at that silhouette: a symmetrical **Classic Arrow (위쪽 화살표)** pointing UP! Base [S,3S]×[0,2S] + arrowhead (0,2S)-(4S,2S)-(2S,4S)!
  templates.push({
    name: '화살표',
    category: '클래식 도형',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 2 * S], [2 * S, 2 * S], [2 * S, 4 * S]]),
      fitPieceToWorldPolygon('large_tri_2', [[2 * S, 2 * S], [4 * S, 2 * S], [2 * S, 4 * S]]),
      fitPieceToWorldPolygon('square', [[S, 0], [2 * S, 0], [2 * S, S], [S, S]]),
      fitPieceToWorldPolygon('small_tri_1', [[2 * S, 0], [3 * S, 0], [2 * S, S]]),
      fitPieceToWorldPolygon('med_tri', [[3 * S, 0], [3 * S, 2 * S], [2 * S, S]]),
      fitPieceToWorldPolygon('parallelogram', [[S, S], [2 * S, S], [3 * S, 2 * S], [2 * S, 2 * S]]),
      fitPieceToWorldPolygon('small_tri_2', [[S, S], [2 * S, 2 * S], [S, 2 * S]]),
    ]),
  });

  // 11. Classic Sitting Cat (앉은 고양이) — classic recognizable tangram animal!
  //   - Head: square (1, 5), (2, 4), (3, 5), (2, 6) [diamond head!]
  //   - Left Ear: small_tri_1 (1, 5), (2, 6), (1, 7) -> legs (1,5)->(2,6) len √2, (2,6)->(1,7) len √2, hyp (1,5)->(1,7) len 2!
  //   - Right Ear: small_tri_2 (3, 5), (3, 7), (2, 6) -> legs √2, √2, hyp 2!
  //   - Neck / Upper body: med_tri (2, 4), (4, 4), (2, 2) -> wait (2,4) touches head at a point! Let's make head touch body along an edge >= 0.5!
  //     Move head down so edge (1,5)-(2,4) touches med_tri edge!
  //     If head = square (1,5),(2,4),(3,5),(2,6), its bottom-right edge is (2,4)-(3,5) (len √2) and bottom-left is (1,5)-(2,4) (len √2).
  //     Put large_tri_1 along (1,5)-(2,4) extending down-left? Better:
  //     Put med_tri hypotenuse (length 2√2) along (0,6)-(2,4)? No, put med_tri at (1,5),(3,3),(1,3) -> edge (1,5)-(3,3) contains (1,5)-(2,4) (length √2! EXACT edge contact!).
  //     Check med_tri (1,5),(3,3),(1,3): legs (1,3)->(1,5) len 2, (1,3)->(3,3) len 2, hyp (1,5)->(3,3) len 2√2! Zero overlap with square (1,5),(2,4),(3,5),(2,6)!
  //   - Lower body:
  //     - large_tri_1: (1, 3), (3, 3), (3, 1)? Wait large_tri legs are 2√2, hyp 4!
  //       Put large_tri_1 with hyp along y=1 from (1,1) to (5,1), apex at (3,3)! -> touches med_tri at (3,3)? Needs edge contact!
  //       Put large_tri_1 with hyp along (1,3)-(5,3) -> overlaps? No, below y=3: (1,3),(5,3),(3,1)! Touches med_tri along (1,3)-(3,3) (length 2!!).
  //     - large_tri_2: attach along (3,1)-(5,3) (length 2√2 = leg of large_tri_2!):
  //       (3,1),(5,3),(7,1) -> legs (3,1)-(5,3) len 2√2, (5,3)-(7,1) len 2√2, hyp (3,1)-(7,1) len 4!
  //       Wait that forms a sitting cat body!
  //     - Tail: parallelogram attached to (5,3)-(7,1) or (7,1) base:
  //       At (5,1),(7,1) (length 2) going up-right: (5,1),(7,1),(8,2),(6,2)? Wait that overlaps large_tri_2 (3,1),(5,3),(7,1)!
  //       Attach parallelogram on the right slant (5,3)-(7,1) going right-up!
  //       Edge (6,2)-(7,1) has length √2! Put parallelogram (6,2),(7,1),(9,1),(8,2) -> base (7,1)-(9,1) len 2, slant (7,1)-(6,2) len √2, height 1!
  //       ZERO OVERLAP! Touches large_tri_2 along (6,2)-(7,1) (len √2)!
  //       Check silhouette: Two pointy ears at top, diamond cat head, angled chest/back, sturdy sitting haunches, and a perky tail sticking out right!!
  templates.push({
    name: '앉은 고양이',
    category: '동물',
    tier: 'medium',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('square', [[1, 5], [2, 4], [3, 5], [2, 6]]),
      fitPieceToWorldPolygon('small_tri_1', [[1, 5], [2, 6], [1, 7]]),
      fitPieceToWorldPolygon('small_tri_2', [[3, 5], [3, 7], [2, 6]]),
      fitPieceToWorldPolygon('med_tri', [[1, 5], [3, 3], [1, 3]]),
      fitPieceToWorldPolygon('large_tri_1', [[1, 3], [5, 3], [3, 1]]),
      fitPieceToWorldPolygon('large_tri_2', [[3, 1], [5, 3], [7, 1]]),
      fitPieceToWorldPolygon('parallelogram', [[6, 2], [7, 1], [9, 1], [8, 2]]),
    ]),
  });

  // 12. Classic Fish (물고기) — sleek swimming fish!
  //   - Body: large_tri_1 (0,2),(2,4),(2,0) [hyp on x=2, nose at (0,2)] + large_tri_2 (2,4),(4,2),(2,0)? That's a diamond!
  //     Even better:
  //     - Front body: large_tri_1 (0,2),(2,4),(2,0) (nose at (0,2)!)
  //     - Upper body: square (2,2),(3,3),(2,4),(1,3)? Overlaps! Put square (2,2),(3,1),(4,2),(3,3)!
  //       Check contact with large_tri_1 (x=2 from 0..4): touches at (2,2) only -> shift!
  //     - In S-grid (super clean symmetric Fish!):
  //       - Nose + Front Body: large_tri_1 (0,S),(2S,S),(2S,3S)? No, legs 2S ->
  //         Nose pointing LEFT at (-S, S):
  //         - large_tri_1: (0, S), (2S, S), (2S, 3S) — Wait hyp 4!
  //         Let's do classic integer-grid Fish:
  //         - Head: large_tri_1 (0, 2), (2, 0), (2, 4) — hyp (2,0)-(2,4) len 4!
  //         - Upper-mid body: large_tri_2 (2, 4), (4, 2), (2, 0) -> Wait (0,2)-(2,0)-(4,2)-(2,4) is a big 2√2×2√2 diamond!
  //           Instead offset large_tri_2 right by 0 and add fins & tail:
  //           - Upper fin: small_tri_1 along (2,4)-(3,3) -> (2,4),(4,4),(3,3) [hyp on y=4, len 2!]
  //           - Lower fin: small_tri_2 along (2,0)-(3,1) -> (2,0),(3,1),(4,0) [hyp on y=0, len 2!]
  //           - Tail base: square (3,3),(4,2),(5,3),(4,4)? Wait (3,3)-(4,2) is on large_tri_2!
  //             Wait (4,4) touches small_tri_1 (2,4),(4,4),(3,3) along (3,3)-(4,4) AND large_tri_2 along (3,3)-(4,2)!
  //           - Tail fin top: med_tri (4,2),(6,2),(6,4) -> overlaps square (4,2),(5,3),(4,4),(3,3)!
  //             Instead put square at (4,2),(5,1),(6,2),(5,3) — touches (4,2) only.
  //             Put med_tri on (3,3)-(4,2)? No, med_tri hyp is 2√2 = FULL edge (2,4)-(4,2)!
  //             Put square on (3,1)-(4,2) -> (3,1),(4,0),(5,1),(4,2) (touches small_tri_2 along (3,1)-(4,0) and large_tri_2 along (3,1)-(4,2)!)
  //             Put parallelogram on (2,4)-(4,4) (top fin!) -> (2,4),(4,4),(5,5),(3,5)!
  //             Put med_tri as tail: (4,2),(6,0),(6,2)? Wait (4,2)-(5,1) is on square, so (4,2)-(6,0)-(6,2) has hyp (4,2)-(6,0) len 2√2 containing (4,2)-(5,1) (len √2!!)!
  //             Wait let's check small_tri_1 & small_tri_2 & square & parallelogram & med_tri:
  //               1) large_tri_1: (0,2), (2,0), (2,4) [head]
  //               2) large_tri_2: (2,0), (4,2), (2,4) [body]
  //               3) small_tri_1: (2,4), (4,4), (3,3) [dorsal fin base]
  //               4) parallelogram: (2,4), (4,4), (5,5), (3,5) [dorsal fin crest]
  //               5) small_tri_2: (2,0), (4,0), (3,1) [ventral fin]
  //               6) square: (3,1), (4,0), (5,1), (4,2) [tail peduncle]
  //               7) med_tri: (4,2), (6,2), (6,0) — wait hyp is (4,2)-(6,0), legs (6,0)-(6,2) len 2, (6,2)-(4,2) len 2!
  //                  Check overlap between square (3,1),(4,0),(5,1),(4,2) and med_tri (4,2),(6,2),(6,0):
  //                  Line from (4,2) to (6,0) is x+y=6. Square vertices: (3,1)->4, (4,0)->4, (5,1)->6, (4,2)->6. All <= 6!
  //                  Med_tri vertices: (4,2)->6, (6,0)->6, (6,2)->8. All >= 6!
  //                  ZERO OVERLAP! Shared edge (4,2)-(5,1) of length √2!
  //             Let's double check! All 7 pieces, zero overlap, connected, area 16, looks like a tropical angelfish / betta fish!
  templates.push({
    name: '열대 물고기',
    category: '동물',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 2], [2, 0], [2, 4]]),
      fitPieceToWorldPolygon('large_tri_2', [[2, 0], [4, 2], [2, 4]]),
      fitPieceToWorldPolygon('small_tri_1', [[2, 4], [4, 4], [3, 3]]),
      fitPieceToWorldPolygon('parallelogram', [[2, 4], [4, 4], [5, 5], [3, 5]]),
      fitPieceToWorldPolygon('small_tri_2', [[2, 0], [4, 0], [3, 1]]),
      fitPieceToWorldPolygon('square', [[3, 1], [4, 0], [5, 1], [4, 2]]),
      fitPieceToWorldPolygon('med_tri', [[4, 2], [6, 2], [6, 0]]),
    ]),
  });

  // 13. Classic Swan / Bird (우아한 백조)
  //   - Body: large_tri_1 (0,0),(4,0),(2,2) + large_tri_2 (2,2),(4,0),(6,2) -> wide floating swan body (0,0)-(4,0)-(6,2)-(2,2) with wing!
  //   - Tail: small_tri_1 (4,0),(6,2),(6,0)? Wait legs 2,2 is med_tri!
  //     Put med_tri at (4,0),(6,0),(6,2) -> sleek tail & back! Wait hyp is (4,0)-(6,2) len 2√2, shared with large_tri_2!
  //   - Neck: parallelogram rising up-left from (0,0)-(2,2):
  //     At (1,1)-(2,2) (len √2), go straight up: (1,1),(2,2),(2,4),(1,3) -> wait (1,1)->(1,3) len 2, (1,1)->(2,2) len √2! Exact parallelogram!
  //   - Upper neck: square (1,3),(2,4),(1,5),(0,4) -> touches parallelogram along (1,3)-(2,4) (len √2!!)!
  //   - Head/Beak: small_tri_1 (0,4),(1,5),(-1,5)? Check: (0,4)->(1,5) len √2, (0,4)->(-1,5) len √2, hyp (-1,5)-(1,5) len 2! Beak pointing left!
  //   - Raised Wing Tip: small_tri_2 along (2,2)-(4,2)? Wait edge (2,2)-(6,2) of large_tri_2 is horizontal y=2!
  //     Put small_tri_2 on (3,2),(5,2),(4,3) -> graceful wing crest!
  templates.push({
    name: '호수 백조',
    category: '동물',
    tier: 'medium',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('large_tri_2', [[2, 2], [4, 0], [6, 2]]),
      fitPieceToWorldPolygon('med_tri', [[4, 0], [6, 0], [6, 2]]),
      fitPieceToWorldPolygon('parallelogram', [[1, 1], [2, 2], [2, 4], [1, 3]]),
      fitPieceToWorldPolygon('square', [[1, 3], [2, 4], [1, 5], [0, 4]]),
      fitPieceToWorldPolygon('small_tri_1', [[0, 4], [1, 5], [-1, 5]]),
      fitPieceToWorldPolygon('small_tri_2', [[3, 2], [5, 2], [4, 3]]),
    ]),
  });

  // 14. Classic Running Fox / Dog (여우)
  //   - Head: square (0,4),(1,3),(2,4),(1,5)
  //   - Ear: small_tri_1 (0,4),(1,5),(0,6) — pointy fox ear!
  //   - Snout: small_tri_2 (0,4),(-1,3),(1,3) — pointed snout! (edge (0,4)-(1,3) len √2 shared with square!)
  //   - Chest/Torso: large_tri_1 (1,3),(3,1),(5,3) — hyp (1,3)-(5,3) len 4, touches square along (1,3)-(2,4)? No, (1,3)-(2,4) is above y=3;
  //     Instead put large_tri_1 at (1,3),(3,3)? No: (1,3),(3,5),(5,3)? Overlaps square (2,4)!
  //     Put med_tri at (1,3),(3,3),(3,1) -> hyp (1,3)-(3,1) len 2√2! Wait contact with square (0,4)-(1,3)-(2,4): only at (1,3)!
  //     To give full edge contact with head (1,3)-(2,4): put med_tri at (1,3),(3,5),(3,3)?
  //     Check med_tri (1,3),(3,5),(3,3): hyp (1,3)-(3,5) contains (1,3)-(2,4) (len √2!!). Zero overlap with square (0,4),(1,3),(2,4),(1,5)!
  //   - Body: large_tri_1 (3,3),(3,5)? No, leg len is 2√2 -> attach along (3,5)-(5,3):
  //     Put large_tri_1: (1,3),(5,3),(3,1) (touches med_tri along (1,3)-(3,3) len 2!!)
  //     Put large_tri_2: (3,1),(5,3),(5,-1)? No, (3,1)-(5,3) is leg 2√2 -> (3,1),(5,3),(7,1)!
  //   - Bushy Tail: parallelogram rising up-right from (5,3)-(7,1) at (6,2)-(7,1):
  //     (6,2),(7,1),(8,2),(7,3)? Wait that's a square! Parallelogram: (6,2),(7,1),(7,3),(6,4) -> upright bushy tail!
  //     Check (6,2),(7,1),(7,3),(6,4): sides (6,2)->(7,1) len √2, (7,1)->(7,3) len 2, (7,3)->(6,4) len √2, (6,4)->(6,2) len 2!
  //     Check overlap with large_tri_2 (3,1),(5,3),(7,1): line (5,3)-(7,1) is x+y=8. Para vertices: (6,2)->8, (7,1)->8, (7,3)->10, (6,4)->10! ZERO OVERLAP!
  templates.push({
    name: '붉은 여우',
    category: '동물',
    tier: 'medium',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('square', [[0, 4], [1, 3], [2, 4], [1, 5]]),
      fitPieceToWorldPolygon('small_tri_1', [[0, 4], [1, 5], [0, 6]]),
      fitPieceToWorldPolygon('small_tri_2', [[0, 4], [-1, 3], [1, 3]]),
      fitPieceToWorldPolygon('med_tri', [[1, 3], [3, 5], [3, 3]]),
      fitPieceToWorldPolygon('large_tri_1', [[1, 3], [5, 3], [3, 1]]),
      fitPieceToWorldPolygon('large_tri_2', [[3, 1], [5, 3], [7, 1]]),
      fitPieceToWorldPolygon('parallelogram', [[6, 2], [7, 1], [7, 3], [6, 4]]),
    ]),
  });

  // 15. Classic Rabbit (토끼) — tall rabbit with long ears!
  //   - Body lower: large_tri_1 (0,0),(4,0),(2,2) + large_tri_2 (0,0),(2,2),(0,4) -> sitting body [0..4]
  //   - Front paws: small_tri_1 (2,2),(4,0),(4,2)? Wait (4,0),(4,2),(3,1) is small_tri_1!
  //   - Back/Head: square (0,4),(1,3),(2,4),(1,5) — touches large_tri_2 along (0,4)-(1,3) (len √2!)
  //   - Long Ear 1 (upright): parallelogram (0,4),(1,5),(1,7),(0,6) — touches square along (0,4)-(1,5) (len √2!)
  //   - Ear 2 / Face: small_tri_2 (1,5),(2,4),(3,5) — nose/cheek!
  //   - Fluffy Tail / Back leg: med_tri (2,2),(4,2),(4,0)? Wait small_tri_1 is at (4,0),(4,2),(3,1), overlaps!
  //     Put med_tri on bottom-left tail: (-2,0),(0,0),(0,2) — touches large_tri_2 along (0,0)-(0,2) (len 2!!)!
  //     Put small_tri_1 on front right foot: (4,0),(6,0),(5,1)? Needs edge contact -> (3,1),(4,0),(4,2) (touches large_tri_1 along (3,1)-(4,0) len √2!!)!
  templates.push({
    name: '깡충 토끼',
    category: '동물',
    tier: 'medium',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('large_tri_2', [[0, 0], [2, 2], [0, 4]]),
      fitPieceToWorldPolygon('med_tri', [[-2, 0], [0, 0], [0, 2]]),
      fitPieceToWorldPolygon('small_tri_1', [[3, 1], [4, 0], [4, 2]]),
      fitPieceToWorldPolygon('square', [[0, 4], [1, 3], [2, 4], [1, 5]]),
      fitPieceToWorldPolygon('parallelogram', [[0, 4], [1, 5], [1, 7], [0, 6]]),
      fitPieceToWorldPolygon('small_tri_2', [[1, 5], [2, 4], [3, 5]]),
    ]),
  });

  // 16. Classic Cup / Chalice (성배) — symmetric!
  //   - Stem + Base: square (0,0),(S,0),(S,S),(0,S) + small_tri_1 (-S,0),(0,0),(0,S) + small_tri_2 (S,0),(2S,0),(S,S) -> trapezoid base [-S, 2S]
  //   - Wait make cup bowl wide at top:
  //     - Bowl: large_tri_1 (-S, 3S), (S, 3S), (S, S) + large_tri_2 (S, 3S), (3S, 3S), (S, S) -> giant inverted triangle (-S,3S)-(3S,3S)-(S,S), wait touches base at (S,S) only!
  //     Let's shift base right by +0.5S so base top edge (0, S)-(S, S) doesn't align... instead put square at (0,S)?
  //     Better in integer grid:
  //     - Bowl: large_tri_1 (0,4),(4,4),(2,2) + large_tri_2 (2,2),(4,4),(6,2)?
  //     Let's do a symmetric **Classic Bridge (아치 다리)**:
  //     - Left Pillar: large_tri_1 (0,0),(2,2),(0,4)
  //     - Right Pillar: large_tri_2 (6,0),(6,4),(4,2)
  //     - Deck center: square (2,2),(3,3),(2,4),(1,3)? Overlaps (0,4)-(2,2)!
  //       Instead on S-grid:
  //       - Left span: large_tri_1 (0,0),(0,2S),(2S,2S) [area 4]
  //       - Right span: large_tri_2 (4S,0),(4S,2S),(2S,2S) [area 4] -> Archway underneath!!
  //       - Center deck above (0,2S)-(4S,2S):
  //         - square [S, 2S]×[2S, 3S]
  //         - small_tri_1 (0, 2S), (S, 2S), (S, 3S)
  //         - small_tri_2 (3S, 2S), (4S, 2S), (3S, 3S) -> no, let's fit parallelogram + med_tri cleanly:
  //         - med_tri (2S, 2S), (4S, 2S), (3S, 3S)
  //         - parallelogram (S, 3S), (2S, 3S), (3S, 2S), (2S, 2S) — overlaps? Check:
  //           square is [S, 2S]×[2S, 3S].
  //           parallelogram: (2S, 2S), (3S, 2S), (2S, 3S)? No, (2S,2S)-(3S,2S) len S, (2S,2S)-(S,3S) len 2!
  //           Wait (2S,2S)-(3S,2S)-(2S,3S)-(S,3S) overlaps square [S,2S]×[2S,3S]!
  //           Put parallelogram on the LEFT: (0, 2S), (S, 2S), (2S, 3S), (S, 3S) [no overlap with square [2S,3S]×[2S,3S]!]:
  //             - square: [2S, 3S]×[2S, 3S]
  //             - parallelogram: (0, 2S), (S, 2S), (2S, 3S), (S, 3S) -> Wait touches (0,2S)-(2S,2S)!
  //             - small_tri_1: (S, 2S), (2S, 2S), (2S, 3S) -> fills gap between para and square!
  //             - small_tri_2: (3S, 2S), (4S, 2S), (3S, 3S) -> right ramp!
  //             - med_tri: (S, 3S), (3S, 3S), (2S, 4S) -> bridge tower peak!!
  //           CHECK: [0, 4S] × [0, 2S] arch + deck [0, 4S] × [2S, 3S] + central gable tower!
  //           Area: 4 + 4 + 2 + 2 + 1 + 1 + 2 = 16! ZERO OVERLAP!
  templates.push({
    name: '아치 다리',
    category: '건축',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [0, 2 * S], [2 * S, 2 * S]]),
      fitPieceToWorldPolygon('large_tri_2', [[4 * S, 0], [4 * S, 2 * S], [2 * S, 2 * S]]),
      fitPieceToWorldPolygon('parallelogram', [[0, 2 * S], [S, 2 * S], [2 * S, 3 * S], [S, 3 * S]]),
      fitPieceToWorldPolygon('small_tri_1', [[S, 2 * S], [2 * S, 2 * S], [2 * S, 3 * S]]),
      fitPieceToWorldPolygon('square', [[2 * S, 2 * S], [3 * S, 2 * S], [3 * S, 3 * S], [2 * S, 3 * S]]),
      fitPieceToWorldPolygon('small_tri_2', [[3 * S, 2 * S], [4 * S, 2 * S], [3 * S, 3 * S]]),
      fitPieceToWorldPolygon('med_tri', [[S, 3 * S], [3 * S, 3 * S], [2 * S, 4 * S]]),
    ]),
  });

  // 17. Classic Twin Peaks / Mountain (쌍봉 산맥)
  templates.push({
    name: '쌍봉 산맥',
    category: '자연',
    tier: 'beginner',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('large_tri_2', [[4, 0], [8, 0], [6, 2]]),
      fitPieceToWorldPolygon('square', [[3, 1], [4, 0], [5, 1], [4, 2]]),
      fitPieceToWorldPolygon('small_tri_1', [[2, 2], [3, 1], [4, 2]]),
      fitPieceToWorldPolygon('small_tri_2', [[4, 2], [5, 1], [6, 2]]),
      fitPieceToWorldPolygon('med_tri', [[2, 2], [4, 2], [2, 4]]),
      fitPieceToWorldPolygon('parallelogram', [[4, 2], [6, 2], [5, 3], [3, 3]]),
    ]),
  });

  // 18. Classic Pagoda / Pine Tree (소나무)
  templates.push({
    name: '소나무',
    category: '자연',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, S], [2 * S, S], [2 * S, 3 * S]]),
      fitPieceToWorldPolygon('large_tri_2', [[2 * S, S], [4 * S, S], [2 * S, 3 * S]]),
      fitPieceToWorldPolygon('square', [[S, 0], [2 * S, 0], [2 * S, S], [S, S]]),
      fitPieceToWorldPolygon('small_tri_1', [[2 * S, 0], [3 * S, 0], [2 * S, S]]),
      fitPieceToWorldPolygon('small_tri_2', [[0, 0], [S, 0], [S, S]]),
      fitPieceToWorldPolygon('med_tri', [[0, 0], [2 * S, 0], [S, -S]]),
      fitPieceToWorldPolygon('parallelogram', [[2 * S, 0], [3 * S, 0], [4 * S, -S], [3 * S, -S]]),
    ]),
  });

  // 19. Classic Crown (황금 왕관)
  templates.push({
    name: '황금 왕관',
    category: '사물',
    tier: 'easy',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('large_tri_2', [[4, 0], [8, 0], [6, 2]]),
      fitPieceToWorldPolygon('square', [[3, 1], [4, 0], [5, 1], [4, 2]]),
      fitPieceToWorldPolygon('small_tri_1', [[2, 2], [3, 1], [4, 2]]),
      fitPieceToWorldPolygon('small_tri_2', [[4, 2], [5, 1], [6, 2]]),
      fitPieceToWorldPolygon('med_tri', [[0, 0], [0, 2], [2, 2]]),
      fitPieceToWorldPolygon('parallelogram', [[6, 2], [7, 1], [7, 3], [6, 4]]),
    ]),
  });

  // 20. Classic Flying Crane (비상하는 학)
  templates.push({
    name: '비상하는 학',
    category: '동물',
    tier: 'medium',
    transforms: centerTransforms([
      fitPieceToWorldPolygon('large_tri_1', [[0, 0], [4, 0], [2, 2]]),
      fitPieceToWorldPolygon('large_tri_2', [[2, 2], [4, 0], [6, 2]]),
      fitPieceToWorldPolygon('square', [[4, 0], [5, -1], [6, 0], [5, 1]]),
      fitPieceToWorldPolygon('small_tri_1', [[6, 0], [5, 1], [6, 2]]),
      fitPieceToWorldPolygon('med_tri', [[2, 2], [4, 4], [4, 2]]),
      fitPieceToWorldPolygon('parallelogram', [[6, 0], [6, 2], [7, 3], [7, 1]]),
      fitPieceToWorldPolygon('small_tri_2', [[0, 0], [2, 0], [1, -1]]),
    ]),
  });

  return templates;
}

const NAME_POOLS: Record<DifficultyTier, { names: string[]; categories: string[] }> = {
  beginner: {
    names: [
      '단정한 조각',
      '모서리 도형',
      '네모의 변주',
      '부드러운 언덕',
      '기하학 방패',
      '접힌 종이',
      '균형 다각형',
      '대칭 깃발',
    ],
    categories: ['기본 도형', '클래식 도형', '기하'],
  },
  easy: {
    names: [
      '종이배',
      '작은 오두막',
      '등대 불빛',
      '산장 지붕',
      '별빛 조각',
      '나뭇잎',
      '종이 비행기',
      '물결 돛',
      '초롱불',
      '모래시계',
      '성벽 탑',
      '갈매기 날개',
      '화분 새싹',
      '작은 다리',
      '깃발 성채',
      '종이 학',
      '바람개비',
      '연못 연꽃',
      '도토리',
      '작은 배',
      '기차 앞머리',
      '산봉우리',
      '돌고래 지느러미',
      '별자리 조각',
    ],
    categories: ['탈것', '건축', '자연', '사물'],
  },
  medium: {
    names: [
      '잠자는 고양이',
      '뛰는 강아지',
      '춤추는 무용수',
      '달리는 주자',
      '숲속 사슴',
      '날개 편 부엉이',
      '고개 든 거북이',
      '긴 목 기린',
      '헤엄치는 오리',
      '사막 낙타',
      '웅크린 곰',
      '점프하는 캥거루',
      '앉은 다람쥐',
      '비행선',
      '요트 경주',
      '산책하는 사람',
      '인사하는 신사',
      '독수리 날개',
      '바다 물개',
      '아기 코끼리',
      '우아한 학',
      '별빛 로켓',
      '마법사 모자',
      '고대 램프',
      '주전자',
      '찻잔 받침',
      '화려한 나비',
      '파도 타는 고래',
      '서 있는 펭귄',
      '수탉 벼슬',
      '아기 오리',
      '춤추는 인형',
      '산악인',
      '연주하는 사람',
      '활 쏘는 궁수',
    ],
    categories: ['동물', '인물', '사물', '탈것'],
  },
  hard: {
    names: [
      '비상하는 용',
      '전설의 불사조',
      '도약하는 말',
      '사냥하는 매',
      '미로 성채',
      '쌍둥이 첨탑',
      '뒤집힌 왕관',
      '고대 전차',
      '비대칭 방패',
      '별의 파편',
      '칼날 바람개비',
      '기사의 투구',
      '황혼의 등대',
      '수수께끼 석상',
      '신화의 그리핀',
      '달빛 여우',
      '폭풍의 범선',
      '곡예사 포즈',
      '도약하는 표범',
      '태양의 문장',
      '절벽의 독수리',
      '고대의 열쇠',
      '시간의 톱니',
      '비틀린 탑',
      '수정 결정',
      '그림자 무사',
      '천칭 저울',
      '별빛 나침반',
      '파도의 기사',
      '장인의 마스터피스',
    ],
    categories: ['도전', '신화', '고급 기하', '마스터'],
  },
};

function main() {
  const stages: StageData[] = [];
  const usedHashes = new Set<string>();

  const tryAddStage = (
    name: string,
    category: string,
    tier: DifficultyTier,
    transforms: PieceTransform[]
  ): boolean => {
    const check = validatePuzzlePlacement(transforms, 0.45);
    if (!check.valid) {
      return false;
    }

    const aspect = check.bounds.width / Math.max(check.bounds.height, 0.01);
    if (aspect < 0.42 || aspect > 2.35) {
      return false;
    }

    const canonicalHash = computeCanonicalSilhouetteHash(check.unionPolygons);
    if (usedHashes.has(canonicalHash)) {
      return false;
    }

    // Verify IoU self-consistency right away!
    const testPieces: PieceState[] = transforms.map((t) => ({
      ...t,
      onBoard: true,
      snapped: true,
    }));
    const iouRes = validateTangramSolution(testPieces, check.unionPolygons, transforms);
    if (!iouRes.solved) {
      return false;
    }

    usedHashes.add(canonicalHash);
    const id = stages.length + 1;
    const complexityScore = computeComplexityScore(transforms, check.unionPolygons);

    stages.push({
      id,
      name,
      category,
      tier,
      defaultGuideOn: id <= 3,
      silhouettePolygons: check.unionPolygons,
      solutionTransforms: transforms,
      canonicalHash,
      bounds: check.bounds,
      complexityScore,
    });
    return true;
  };

  // Partition handcrafted templates by tier
  const handcrafted = buildHandcraftedTemplates();
  const byTier: Record<DifficultyTier, TemplateSpec[]> = {
    beginner: [],
    easy: [],
    medium: [],
    hard: [],
  };
  for (const tpl of handcrafted) {
    // Ensure every handcrafted template is mathematically valid!
    const check = validatePuzzlePlacement(tpl.transforms, 0.45);
    if (!check.valid) {
      throw new Error(`Handcrafted template "${tpl.name}" failed validation: ${check.reason}`);
    }
    byTier[tpl.tier].push(tpl);
  }

  const tierQuotas: {
    tier: DifficultyTier;
    count: number;
    style: GeneratorStyle;
    minComplexity: number;
    maxComplexity: number;
    minConcave: number;
    requireFlipRatio: number;
    seedBase: number;
  }[] = [
    {
      tier: 'beginner',
      count: 20,
      style: 'simple',
      minComplexity: 0,
      maxComplexity: 12.5,
      minConcave: 0,
      requireFlipRatio: 0.1,
      seedBase: 10001,
    },
    {
      tier: 'easy',
      count: 50,
      style: 'classic',
      minComplexity: 5.0,
      maxComplexity: 16.0,
      minConcave: 1,
      requireFlipRatio: 0.25,
      seedBase: 20001,
    },
    {
      tier: 'medium',
      count: 70,
      style: 'balanced',
      minComplexity: 9.0,
      maxComplexity: 21.5,
      minConcave: 2,
      requireFlipRatio: 0.5,
      seedBase: 30001,
    },
    {
      tier: 'hard',
      count: 60,
      style: 'complex',
      minComplexity: 13.0,
      maxComplexity: 99.0,
      minConcave: 4,
      requireFlipRatio: 0.72,
      seedBase: 70001,
    },
  ];

  for (const q of tierQuotas) {
    const startCount = stages.length;

    // 1) Add handcrafted templates for this tier first
    for (const tpl of byTier[q.tier]) {
      if (stages.length - startCount >= q.count) break;
      const added = tryAddStage(tpl.name, tpl.category, q.tier, tpl.transforms);
      if (!added) {
        console.warn(`[warn] Handcrafted template skipped (duplicate or invalid): ${tpl.name}`);
      }
    }

    // 2) Fill remaining slots in this tier with seeded constructive generator matching difficulty curve
    let seedCursor = q.seedBase;
    let nameIdx = 0;
    const pool = NAME_POOLS[q.tier];
    let guard = 0;

    while (stages.length - startCount < q.count && guard++ < 25000) {
      seedCursor += 137;
      const filledInTier = stages.length - startCount;
      const forceFlip = (filledInTier / q.count) < q.requireFlipRatio && guard % 2 === 0;

      const transforms = constructTangramFromSeed(seedCursor, q.style, forceFlip);
      if (!transforms) continue;

      const check = validatePuzzlePlacement(transforms, 0.45);
      if (!check.valid) continue;

      const concave = countConcaveVertices(check.unionPolygons);
      const complexity = computeComplexityScore(transforms, check.unionPolygons);

      // Relax thresholds slightly only if we've searched very deep
      const relax = guard > 8000 ? 2.5 : 0;
      if (concave < Math.max(0, q.minConcave - (guard > 8000 ? 1 : 0))) continue;
      if (complexity < q.minComplexity - relax || complexity > q.maxComplexity + relax) continue;

      // For hard tier, ensure at least 2 diagonal pieces or flipped parallelogram
      if (q.tier === 'hard') {
        const diagCount = transforms.filter((t) => normalizeAngleStep(t.angleStep) % 2 === 1).length;
        const hasFlip = transforms.some((t) => t.id === 'parallelogram' && t.flipped);
        if (diagCount < 2 && !hasFlip) continue;
      }

      const baseName = pool.names[nameIdx % pool.names.length];
      const suffixNum = Math.floor(nameIdx / pool.names.length);
      const stageName = suffixNum === 0 ? baseName : `${baseName} ${suffixNum + 1}`;
      const category = pool.categories[nameIdx % pool.categories.length];

      if (tryAddStage(stageName, category, q.tier, transforms)) {
        nameIdx++;
      }
    }

    if (stages.length - startCount < q.count) {
      throw new Error(
        `Failed to generate enough stages for tier ${q.tier}: got ${stages.length - startCount}/${q.count}`
      );
    }
  }

  // Re-number IDs 1..200 and ensure defaultGuideOn is true ONLY for 1..3
  stages.forEach((s, idx) => {
    s.id = idx + 1;
    s.defaultGuideOn = s.id <= 3;
  });

  // --- FULL 200-STAGE VERIFICATION REPORT ---
  const TARGET_TOTAL = 200;
  let areaPass = 0;
  let zeroOverlapPass = 0;
  let connectedPass = 0;
  let iouPass = 0;
  const hashSet = new Set<string>();
  const tierCounts: Record<DifficultyTier, number> = {
    beginner: 0,
    easy: 0,
    medium: 0,
    hard: 0,
  };
  let flippedParaCount = 0;

  for (const stage of stages) {
    const check = validatePuzzlePlacement(stage.solutionTransforms, 0.45);
    if (Math.abs(check.totalArea - TOTAL_TANGRAM_AREA) < 1e-5) areaPass++;
    if (check.overlapArea < 1e-4) zeroOverlapPass++;
    if (check.connected) connectedPass++;
    hashSet.add(stage.canonicalHash);
    tierCounts[stage.tier]++;
    if (stage.solutionTransforms.some((t) => t.id === 'parallelogram' && t.flipped)) {
      flippedParaCount++;
    }

    const pieces: PieceState[] = stage.solutionTransforms.map((t) => ({
      ...t,
      onBoard: true,
      snapped: true,
    }));
    const iouRes = validateTangramSolution(
      pieces,
      stage.silhouettePolygons,
      stage.solutionTransforms
    );
    if (iouRes.solved) iouPass++;

    if (!check.valid || !iouRes.solved) {
      throw new Error(`Stage ${stage.id} (${stage.name}) failed final audit!`);
    }
  }

  if (stages.length !== TARGET_TOTAL) {
    throw new Error(`Expected ${TARGET_TOTAL} stages, got ${stages.length}`);
  }
  if (hashSet.size !== TARGET_TOTAL) {
    throw new Error(`Duplicate canonical hashes detected: ${hashSet.size}/${TARGET_TOTAL} unique`);
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(stages, null, 2), 'utf-8');

  console.log('======================================================');
  console.log('  TANGRAM 200-STAGE GENERATION & VERIFICATION REPORT  ');
  console.log('======================================================');
  console.log(`Total Stages Generated : ${stages.length} / ${TARGET_TOTAL}`);
  console.log(`Handcrafted Templates  : ${handcrafted.length}`);
  console.log(`Tier Breakdown         : beginner=${tierCounts.beginner}, easy=${tierCounts.easy}, medium=${tierCounts.medium}, hard=${tierCounts.hard}`);
  console.log(`Area == 16.0 (±1e-5)   : ${areaPass} / ${TARGET_TOTAL}`);
  console.log(`Zero Overlap           : ${zeroOverlapPass} / ${TARGET_TOTAL}`);
  console.log(`Single Connected Comp  : ${connectedPass} / ${TARGET_TOTAL}`);
  console.log(`Unique Canonical Hashes: ${hashSet.size} / ${TARGET_TOTAL} (0 duplicates)`);
  console.log(`IoU Self-Validation    : ${iouPass} / ${TARGET_TOTAL}`);
  console.log(`Flipped Parallelogram  : ${flippedParaCount} stages`);
  console.log(`Saved Output           : ${OUTPUT_PATH}`);
  console.log('======================================================');
}

main();
