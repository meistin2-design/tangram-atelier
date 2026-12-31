import { describe, expect, it } from 'vitest';
import stagesRaw from '../src/data/stages.json';
import {
  PIECE_DEFS,
  PIECE_IDS,
  STANDARD_SQUARE_TRANSFORMS,
  TOTAL_TANGRAM_AREA,
  computeCanonicalSilhouetteHash,
  getPieceWorldPolygon,
  isSingleConnectedComponent,
  normalizeAngleStep,
  polygonArea,
  totalPairwiseOverlap,
  validatePuzzlePlacement,
} from '../src/engine/geometry';
import {
  applyAngularDetent,
  areOrientationsEquivalent,
  computeMagneticSnap,
} from '../src/engine/snap';
import { validateTangramSolution } from '../src/engine/validator';
import { generateRandomPuzzle } from '../src/engine/randomGenerator';
import {
  RANDOM_STORAGE_KEY,
  createNextRandomPuzzle,
  getOrCreateActiveRandomState,
  loadRandomState,
  markRandomPuzzleCompleted,
  resetRandomPieces,
  saveRandomState,
  type StorageLike,
} from '../src/engine/storage';
import type { PieceState, StageData } from '../src/engine/types';

const STAGES = stagesRaw as StageData[];

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('1. Tangram 7-Piece Mathematical Single Source of Truth', () => {
  it('has exact individual areas summing to 16.0 with zero overlap and single connectivity', () => {
    const expectedAreas: Record<string, number> = {
      large_tri_1: 4,
      large_tri_2: 4,
      med_tri: 2,
      small_tri_1: 1,
      small_tri_2: 1,
      square: 2,
      parallelogram: 2,
    };

    const polys = STANDARD_SQUARE_TRANSFORMS.map((t) => getPieceWorldPolygon(t));
    let totalArea = 0;
    for (let i = 0; i < PIECE_IDS.length; i++) {
      const id = PIECE_IDS[i];
      const area = polygonArea(polys[i]);
      expect(area).toBeCloseTo(expectedAreas[id], 6);
      totalArea += area;
    }

    expect(totalArea).toBeCloseTo(TOTAL_TANGRAM_AREA, 6);
    expect(totalPairwiseOverlap(polys)).toBeCloseTo(0, 6);
    expect(isSingleConnectedComponent(polys, 0.45)).toBe(true);

    const check = validatePuzzlePlacement(STANDARD_SQUARE_TRANSFORMS);
    expect(check.valid).toBe(true);
    expect(check.unionPolygons.length).toBe(1);
    expect(check.unionPolygons[0].length).toBe(4); // Exact 4-vertex square
    expect(check.bounds.width).toBeCloseTo(4, 5);
    expect(check.bounds.height).toBeCloseTo(4, 5);
  });

  it('produces identical canonical silhouette hash under translation, rotation, and reflection', () => {
    const stage = STAGES[10]; // Asymmetric easy/classic stage
    const baseHash = computeCanonicalSilhouetteHash(stage.silhouettePolygons);

    // Rotate 135°, reflect horizontally, and translate by (+12.3, -7.8)
    const rad = (135 * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const transformed = stage.silhouettePolygons.map((loop) =>
      loop
        .map((p) => {
          const fx = -p.x;
          const fy = p.y;
          return {
            x: fx * cos - fy * sin + 12.3,
            y: fx * sin + fy * cos - 7.8,
          };
        })
        .reverse()
    );

    expect(computeCanonicalSilhouetteHash(transformed)).toBe(baseHash);
  });
});

describe('2. Exhaustive Audit of All 200 Generated Stages', () => {
  it('contains exactly 200 valid, zero-overlap, single-connected, unique stages', () => {
    expect(STAGES.length).toBe(200);

    const hashes = new Set<string>();
    const tierCounts = { beginner: 0, easy: 0, medium: 0, hard: 0 };

    for (let i = 0; i < STAGES.length; i++) {
      const stage = STAGES[i];
      expect(stage.id).toBe(i + 1);
      expect(stage.defaultGuideOn).toBe(stage.id <= 3);
      tierCounts[stage.tier]++;

      const placementCheck = validatePuzzlePlacement(stage.solutionTransforms, 0.45);
      expect(placementCheck.valid, `Stage ${stage.id} (${stage.name}): ${placementCheck.reason}`).toBe(true);
      expect(placementCheck.totalArea).toBeCloseTo(16.0, 5);
      expect(placementCheck.overlapArea).toBeLessThan(1e-4);
      expect(placementCheck.connected).toBe(true);

      const recomputedHash = computeCanonicalSilhouetteHash(stage.silhouettePolygons);
      expect(recomputedHash).toBe(stage.canonicalHash);
      expect(hashes.has(recomputedHash), `Duplicate hash at stage ${stage.id}`).toBe(false);
      hashes.add(recomputedHash);

      // Verify exact solution passes IoU validation
      const placed: PieceState[] = stage.solutionTransforms.map((t) => ({
        ...t,
        onBoard: true,
        snapped: true,
      }));
      const val = validateTangramSolution(
        placed,
        stage.silhouettePolygons,
        stage.solutionTransforms
      );
      expect(val.solved, `Stage ${stage.id} failed IoU self-validation`).toBe(true);
      expect(val.coverage).toBeGreaterThanOrEqual(0.965);
      expect(val.overflow).toBeLessThanOrEqual(0.035);
      expect(val.overlap).toBeLessThanOrEqual(0.035);
    }

    expect(hashes.size).toBe(200);
    expect(tierCounts).toEqual({ beginner: 20, easy: 50, medium: 70, hard: 60 });
  });
});

describe('3. Tolerant IoU Validation & Dual Magnetic Snapping', () => {
  it('passes IoU validation when small_tri_1 & small_tri_2 are swapped, square rotated 90°, and offset by 0.06 unit', () => {
    const stage1 = STAGES[0]; // Classic Square
    const solMap = new Map(stage1.solutionTransforms.map((t) => [t.id, t]));
    const st1 = solMap.get('small_tri_1')!;
    const st2 = solMap.get('small_tri_2')!;

    // Find angleStep so small_tri_1 matches small_tri_2's exact orientation and vice versa
    let step1Into2 = 0;
    for (let s = 0; s < 8; s++) {
      if (areOrientationsEquivalent('small_tri_1', s, false, 'small_tri_2', st2.angleStep, st2.flipped)) {
        step1Into2 = s;
        break;
      }
    }
    let step2Into1 = 0;
    for (let s = 0; s < 8; s++) {
      if (areOrientationsEquivalent('small_tri_2', s, false, 'small_tri_1', st1.angleStep, st1.flipped)) {
        step2Into1 = s;
        break;
      }
    }

    const perturbed: PieceState[] = stage1.solutionTransforms.map((t) => {
      if (t.id === 'small_tri_1') {
        return {
          id: 'small_tri_1',
          x: st2.x + 0.06,
          y: st2.y,
          angleStep: step1Into2,
          flipped: false,
          onBoard: true,
          snapped: false,
        };
      }
      if (t.id === 'small_tri_2') {
        return {
          id: 'small_tri_2',
          x: st1.x - 0.05,
          y: st1.y + 0.03,
          angleStep: step2Into1,
          flipped: false,
          onBoard: true,
          snapped: false,
        };
      }
      if (t.id === 'square') {
        return {
          ...t,
          x: t.x + 0.04,
          y: t.y - 0.04,
          angleStep: normalizeAngleStep(t.angleStep + 2), // +90° rotation
          onBoard: true,
          snapped: false,
        };
      }
      return {
        ...t,
        x: t.x + 0.02,
        y: t.y - 0.02,
        onBoard: true,
        snapped: false,
      };
    });

    const result = validateTangramSolution(
      perturbed,
      stage1.silhouettePolygons,
      stage1.solutionTransforms
    );

    expect(result.solved).toBe(true);
    expect(result.coverage).toBeGreaterThanOrEqual(0.965);
    expect(result.overflow).toBeLessThanOrEqual(0.035);
    expect(result.overlap).toBeLessThanOrEqual(0.035);
    expect(result.settleTransforms).toBeDefined();
    expect(result.settleTransforms!.length).toBe(7);
  });

  it('enforces angular detent within ±15° of 45° multiples and twin-aware magnetic slot snap', () => {
    expect(applyAngularDetent(42).snapped).toBe(true);
    expect(applyAngularDetent(42).angleDeg).toBe(45);
    expect(applyAngularDetent(59).snapped).toBe(true);
    expect(applyAngularDetent(59).angleDeg).toBe(45);
    expect(applyAngularDetent(65).snapped).toBe(false);

    // Priority 1 snap should snap small_tri_1 into small_tri_2's slot when within threshold
    const stage1 = STAGES[0];
    const st2 = stage1.solutionTransforms.find((t) => t.id === 'small_tri_2')!;
    let matchingStep = 0;
    for (let s = 0; s < 8; s++) {
      if (areOrientationsEquivalent('small_tri_1', s, false, 'small_tri_2', st2.angleStep, st2.flipped)) {
        matchingStep = s;
        break;
      }
    }

    const snap = computeMagneticSnap({
      piece: {
        id: 'small_tri_1',
        x: st2.x + 0.18,
        y: st2.y - 0.12,
        angleStep: matchingStep,
        flipped: false,
      },
      otherPieces: [],
      solutionTransforms: stage1.solutionTransforms,
      silhouettePolygons: stage1.silhouettePolygons,
    });

    expect(snap.snapped).toBe(true);
    expect(snap.priority).toBe(1);
    expect(snap.x).toBeCloseTo(st2.x, 4);
    expect(snap.y).toBeCloseTo(st2.y, 4);
  });

  it('respects parallelogram chirality (flipping changes orientation equivalence)', () => {
    expect(areOrientationsEquivalent('parallelogram', 0, false, 'parallelogram', 4, false)).toBe(true);
    for (let s = 0; s < 8; s++) {
      expect(areOrientationsEquivalent('parallelogram', 0, false, 'parallelogram', s, true)).toBe(false);
    }
    expect(PIECE_DEFS.parallelogram.isChiral).toBe(true);
  });
});

describe('4. Random Generator & Persistent Auto-Save / Restore', () => {
  it('generates valid unique random puzzles rapidly without duplicating any of the 100 stages', () => {
    const stageHashes = new Set(STAGES.map((s) => s.canonicalHash));
    const start = performance.now();
    const puzzle = generateRandomPuzzle({
      seed: 987654,
      excludedHashes: stageHashes,
    });
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(200);
    expect(stageHashes.has(puzzle.canonicalHash)).toBe(false);

    const check = validatePuzzlePlacement(puzzle.solutionTransforms, 0.45);
    expect(check.valid).toBe(true);
    const aspect = check.bounds.width / check.bounds.height;
    expect(aspect).toBeGreaterThanOrEqual(0.45);
    expect(aspect).toBeLessThanOrEqual(2.2);
  });

  it('persists active random puzzle and restores identical puzzleId and 3 moved piece positions after simulated reload', () => {
    const storage = new MemoryStorage();
    const stageHashes = STAGES.map((s) => s.canonicalHash);

    // 1. Create initial random puzzle
    const initial = getOrCreateActiveRandomState(stageHashes, storage, 424242);
    expect(initial.status).toBe('in_progress');
    expect(initial.pieceStates.every((p) => !p.onBoard)).toBe(true);

    // 2. Move 3 pieces onto the board with specific coordinates, rotations, and flip
    const movedPieces = initial.pieceStates.map((p) => {
      if (p.id === 'large_tri_1') {
        return { ...p, x: 1.25, y: -0.75, angleStep: 3, onBoard: true, snapped: true };
      }
      if (p.id === 'square') {
        return { ...p, x: -1.5, y: 0.5, angleStep: 1, onBoard: true, snapped: false };
      }
      if (p.id === 'parallelogram') {
        return { ...p, x: 0.25, y: 2.0, angleStep: 5, flipped: true, onBoard: true, snapped: true };
      }
      return p;
    });

    saveRandomState(
      {
        ...initial,
        pieceStates: movedPieces,
        elapsedSeconds: 47,
        hintsUsed: 1,
        status: 'in_progress',
      },
      storage
    );

    // 3. Simulate full page reload — must return EXACT SAME puzzleId and EXACT SAME 3 piece positions!
    const restored = getOrCreateActiveRandomState(stageHashes, storage, 999999);
    expect(restored.puzzleId).toBe(initial.puzzleId);
    expect(restored.seed).toBe(initial.seed);
    expect(restored.status).toBe('in_progress');
    expect(restored.elapsedSeconds).toBe(47);
    expect(restored.hintsUsed).toBe(1);

    const pLarge = restored.pieceStates.find((p) => p.id === 'large_tri_1')!;
    const pSquare = restored.pieceStates.find((p) => p.id === 'square')!;
    const pPara = restored.pieceStates.find((p) => p.id === 'parallelogram')!;

    expect(pLarge).toMatchObject({ x: 1.25, y: -0.75, angleStep: 3, onBoard: true, snapped: true });
    expect(pSquare).toMatchObject({ x: -1.5, y: 0.5, angleStep: 1, onBoard: true, snapped: false });
    expect(pPara).toMatchObject({ x: 0.25, y: 2.0, angleStep: 5, flipped: true, onBoard: true, snapped: true });

    // 4. Reset Pieces ONLY returns pieces to tray while keeping the exact same puzzleId
    const afterReset = resetRandomPieces(restored, storage);
    expect(afterReset.puzzleId).toBe(initial.puzzleId);
    expect(afterReset.pieceStates.every((p) => !p.onBoard)).toBe(true);

    // 5. Completing & advancing creates a brand-new puzzle with incremented clearedCount
    const completed = markRandomPuzzleCompleted(afterReset, storage);
    expect(completed.status).toBe('completed');
    expect(completed.clearedCount).toBe(1);

    const nextPuzzle = createNextRandomPuzzle(completed, stageHashes, storage, 555555);
    expect(nextPuzzle.puzzleId).not.toBe(initial.puzzleId);
    expect(nextPuzzle.canonicalHash).not.toBe(initial.canonicalHash);
    expect(nextPuzzle.clearedCount).toBe(1);

    // 6. Corrupted JSON recovery
    storage.setItem(RANDOM_STORAGE_KEY, '{corrupted-json!!!');
    expect(loadRandomState(storage)).toBeNull();
  });
});
