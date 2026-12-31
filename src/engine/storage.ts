import { PIECE_IDS } from './geometry';
import { generateRandomPuzzle } from './randomGenerator';
import type {
  AppSettings,
  PieceId,
  PieceState,
  RandomSaveState,
  StageProgress,
  StageProgressMap,
} from './types';

export const RANDOM_STORAGE_KEY = 'tangram_random_state_v1';
export const STAGE_PROGRESS_KEY = 'tangram_stage_progress_v1';
export const SETTINGS_KEY = 'tangram_settings_v1';
export const LAST_STAGE_KEY = 'tangram_last_stage_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const MAX_SEEN_HASHES = 200;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function createInitialTrayPieces(): PieceState[] {
  return PIECE_IDS.map((id) => ({
    id,
    x: 0,
    y: 0,
    angleStep: 0,
    flipped: false,
    onBoard: false,
    snapped: false,
  }));
}

function isValidPieceState(item: unknown): item is PieceState {
  if (!item || typeof item !== 'object') return false;
  const p = item as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    PIECE_IDS.includes(p.id as PieceId) &&
    typeof p.x === 'number' &&
    Number.isFinite(p.x) &&
    typeof p.y === 'number' &&
    Number.isFinite(p.y) &&
    typeof p.angleStep === 'number' &&
    Number.isFinite(p.angleStep) &&
    typeof p.flipped === 'boolean' &&
    typeof p.onBoard === 'boolean' &&
    typeof p.snapped === 'boolean'
  );
}

function isValidRandomSaveState(data: unknown): data is RandomSaveState {
  if (!data || typeof data !== 'object') return false;
  const s = data as Record<string, unknown>;
  if (s.version !== 1) return false;
  if (typeof s.puzzleId !== 'string' || s.puzzleId.length === 0) return false;
  if (typeof s.seed !== 'number' || !Number.isFinite(s.seed)) return false;
  if (!Array.isArray(s.silhouettePolygons) || s.silhouettePolygons.length === 0) return false;
  if (!Array.isArray(s.solutionTransforms) || s.solutionTransforms.length !== 7) return false;
  if (!Array.isArray(s.pieceStates) || s.pieceStates.length !== 7) return false;
  if (!s.pieceStates.every(isValidPieceState)) return false;
  if (s.status !== 'in_progress' && s.status !== 'completed') return false;
  if (typeof s.elapsedSeconds !== 'number' || !Number.isFinite(s.elapsedSeconds)) return false;
  if (typeof s.hintsUsed !== 'number' || !Number.isFinite(s.hintsUsed)) return false;
  if (typeof s.clearedCount !== 'number' || !Number.isFinite(s.clearedCount)) return false;
  if (!Array.isArray(s.seenHashes)) return false;
  if (!s.bounds || typeof s.bounds !== 'object') return false;
  return true;
}

/** Loads persisted random mode state safely, returning null if absent or corrupted JSON. */
export function loadRandomState(storage: StorageLike | null = getDefaultStorage()): RandomSaveState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RANDOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidRandomSaveState(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    // Recover gracefully from corrupted JSON
    try {
      storage.removeItem(RANDOM_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    return null;
  }
}

/** Saves random mode state immediately to storage. */
export function saveRandomState(
  state: RandomSaveState,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    const payload: RandomSaveState = {
      ...state,
      version: 1,
      seenHashes: state.seenHashes.slice(-MAX_SEEN_HASHES),
      updatedAt: Date.now(),
    };
    storage.setItem(RANDOM_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the active in-progress random puzzle if one exists (NEVER replacing an unfinished puzzle),
 * or creates and persists a new random puzzle if none exists or the previous one was completed.
 */
export function getOrCreateActiveRandomState(
  stageHashes: Iterable<string> = [],
  storage: StorageLike | null = getDefaultStorage(),
  seedOverride?: number
): RandomSaveState {
  const existing = loadRandomState(storage);
  if (existing && existing.status === 'in_progress') {
    return existing;
  }

  const prevClearedCount = existing?.clearedCount ?? 0;
  const prevSeen = existing?.seenHashes ?? [];
  const excluded = new Set<string>(stageHashes);
  for (const h of prevSeen) excluded.add(h);
  if (existing?.canonicalHash) excluded.add(existing.canonicalHash);

  const puzzle = generateRandomPuzzle({
    seed: seedOverride,
    excludedHashes: excluded,
    style: 'balanced',
  });

  const nextState: RandomSaveState = {
    version: 1,
    puzzleId: puzzle.puzzleId,
    seed: puzzle.seed,
    silhouettePolygons: puzzle.silhouettePolygons,
    solutionTransforms: puzzle.solutionTransforms,
    canonicalHash: puzzle.canonicalHash,
    bounds: puzzle.bounds,
    pieceStates: createInitialTrayPieces(),
    elapsedSeconds: 0,
    hintsUsed: 0,
    status: 'in_progress',
    clearedCount: prevClearedCount,
    seenHashes: prevSeen.slice(-MAX_SEEN_HASHES),
    updatedAt: Date.now(),
  };

  saveRandomState(nextState, storage);
  return nextState;
}

/** Resets ONLY the 7 pieces back to the tray while preserving the current random puzzle. */
export function resetRandomPieces(
  state: RandomSaveState,
  storage: StorageLike | null = getDefaultStorage()
): RandomSaveState {
  const updated: RandomSaveState = {
    ...state,
    pieceStates: createInitialTrayPieces(),
    updatedAt: Date.now(),
  };
  saveRandomState(updated, storage);
  return updated;
}

/** Marks the active random puzzle as completed, increments clearedCount, and records its hash. */
export function markRandomPuzzleCompleted(
  state: RandomSaveState,
  storage: StorageLike | null = getDefaultStorage()
): RandomSaveState {
  const alreadyCompleted = state.status === 'completed';
  const nextSeen = state.seenHashes.includes(state.canonicalHash)
    ? state.seenHashes
    : [...state.seenHashes, state.canonicalHash].slice(-MAX_SEEN_HASHES);

  const updated: RandomSaveState = {
    ...state,
    status: 'completed',
    clearedCount: alreadyCompleted ? state.clearedCount : state.clearedCount + 1,
    seenHashes: nextSeen,
    updatedAt: Date.now(),
  };
  saveRandomState(updated, storage);
  return updated;
}

/** Explicitly starts a fresh random puzzle (used for Skip confirmation or Next Random Puzzle after clear). */
export function createNextRandomPuzzle(
  prevState: RandomSaveState | null,
  stageHashes: Iterable<string> = [],
  storage: StorageLike | null = getDefaultStorage(),
  seedOverride?: number
): RandomSaveState {
  const prevClearedCount = prevState?.clearedCount ?? 0;
  const prevSeen = prevState?.seenHashes ?? [];
  const excluded = new Set<string>(stageHashes);
  for (const h of prevSeen) excluded.add(h);
  if (prevState?.canonicalHash) excluded.add(prevState.canonicalHash);

  const puzzle = generateRandomPuzzle({
    seed: seedOverride,
    excludedHashes: excluded,
    style: 'balanced',
  });

  const nextState: RandomSaveState = {
    version: 1,
    puzzleId: puzzle.puzzleId,
    seed: puzzle.seed,
    silhouettePolygons: puzzle.silhouettePolygons,
    solutionTransforms: puzzle.solutionTransforms,
    canonicalHash: puzzle.canonicalHash,
    bounds: puzzle.bounds,
    pieceStates: createInitialTrayPieces(),
    elapsedSeconds: 0,
    hintsUsed: 0,
    status: 'in_progress',
    clearedCount: prevClearedCount,
    seenHashes: prevSeen.slice(-MAX_SEEN_HASHES),
    updatedAt: Date.now(),
  };

  saveRandomState(nextState, storage);
  return nextState;
}

// --- Stage Progress Persistence ---

export function calculateStars(hintsUsed: number, elapsedSeconds: number): number {
  if (hintsUsed === 0 && elapsedSeconds <= 180) return 3;
  if (hintsUsed <= 1) return 2;
  return 1;
}

export function loadStageProgress(
  storage: StorageLike | null = getDefaultStorage()
): StageProgressMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STAGE_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: StageProgressMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const id = Number(k);
      if (!Number.isInteger(id) || id < 1 || !v || typeof v !== 'object') continue;
      const entry = v as Record<string, unknown>;
      if (
        typeof entry.cleared === 'boolean' &&
        typeof entry.stars === 'number' &&
        typeof entry.bestTimeSeconds === 'number'
      ) {
        result[id] = {
          cleared: entry.cleared,
          stars: Math.max(1, Math.min(3, Math.round(entry.stars))),
          bestTimeSeconds: Math.max(0, entry.bestTimeSeconds),
          bestHintsUsed: typeof entry.bestHintsUsed === 'number' ? entry.bestHintsUsed : 0,
          clearedAt: typeof entry.clearedAt === 'number' ? entry.clearedAt : Date.now(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordStageClear(
  stageId: number,
  elapsedSeconds: number,
  hintsUsed: number,
  storage: StorageLike | null = getDefaultStorage()
): { progress: StageProgressMap; entry: StageProgress } {
  const current = loadStageProgress(storage);
  const prev = current[stageId];
  const stars = calculateStars(hintsUsed, elapsedSeconds);

  const entry: StageProgress = {
    cleared: true,
    stars: prev ? Math.max(prev.stars, stars) : stars,
    bestTimeSeconds: prev ? Math.min(prev.bestTimeSeconds, elapsedSeconds) : elapsedSeconds,
    bestHintsUsed: prev ? Math.min(prev.bestHintsUsed, hintsUsed) : hintsUsed,
    clearedAt: Date.now(),
  };

  const next: StageProgressMap = { ...current, [stageId]: entry };
  if (storage) {
    try {
      storage.setItem(STAGE_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return { progress: next, entry };
}

export function loadLastStageId(
  storage: StorageLike | null = getDefaultStorage()
): number {
  if (!storage) return 1;
  try {
    const raw = storage.getItem(LAST_STAGE_KEY);
    const num = Number(raw);
    if (Number.isInteger(num) && num >= 1 && num <= 200) return num;
  } catch {
    // ignore
  }
  return 1;
}

export function saveLastStageId(
  stageId: number,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(LAST_STAGE_KEY, String(stageId));
  } catch {
    // ignore
  }
}

// --- Settings Persistence ---

export const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  hapticsEnabled: true,
  darkMode: false,
  showInternalGuides: false,
};

export function loadSettings(
  storage: StorageLike | null = getDefaultStorage()
): AppSettings {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
      hapticsEnabled: typeof parsed.hapticsEnabled === 'boolean' ? parsed.hapticsEnabled : DEFAULT_SETTINGS.hapticsEnabled,
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : DEFAULT_SETTINGS.darkMode,
      showInternalGuides:
        typeof parsed.showInternalGuides === 'boolean'
          ? parsed.showInternalGuides
          : DEFAULT_SETTINGS.showInternalGuides,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(
  settings: AppSettings,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
