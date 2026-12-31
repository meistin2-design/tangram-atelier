export interface Point {
  x: number;
  y: number;
}

/** Simple closed polygon represented as an ordered list of vertices.
 *  Positive signed area = CCW outer loop (in standard math coords),
 *  Negative signed area = CW hole loop. */
export type Polygon = Point[];

export type PieceId =
  | 'large_tri_1'
  | 'large_tri_2'
  | 'med_tri'
  | 'small_tri_1'
  | 'small_tri_2'
  | 'square'
  | 'parallelogram';

export type PieceShapeGroup =
  | 'large_tri'
  | 'med_tri'
  | 'small_tri'
  | 'square'
  | 'parallelogram';

export interface PieceDef {
  id: PieceId;
  nameKo: string;
  shapeGroup: PieceShapeGroup;
  area: number;
  /** Exact reference coordinates in the [0, 4] x [0, 4] standard tangram square */
  rawVertices: Polygon;
  /** CCW-normalized reference coordinates */
  baseVertices: Polygon;
  /** Centroid of baseVertices in reference square coordinates */
  baseCentroid: Point;
  /** CCW vertices centered at (0, 0) */
  localVertices: Polygon;
  /** Colorblind-friendly tactile warm wood/paper palette */
  color: string;
  colorLight: string;
  colorDark: string;
  /** True when horizontal flip produces a genuinely chiral (non-rotatable) shape */
  isChiral: boolean;
}

export interface PieceTransform {
  id: PieceId;
  /** World X position of piece centroid */
  x: number;
  /** World Y position of piece centroid */
  y: number;
  /** Discrete 45-degree rotation index in [0..7] */
  angleStep: number;
  /** Horizontal mirror state in local coordinates */
  flipped: boolean;
}

export interface PieceState extends PieceTransform {
  /** Whether the piece is placed on the board (false = still in tray) */
  onBoard: boolean;
  /** Whether the last drop snapped into a magnetic target */
  snapped: boolean;
  /** Optional continuous rotation angle in degrees during active handle drag */
  visualAngleDeg?: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export type DifficultyTier = 'beginner' | 'easy' | 'medium' | 'hard';

export interface StageData {
  id: number;
  name: string;
  category: string;
  tier: DifficultyTier;
  /** True for introductory stages (1-3) where faint internal guidelines default ON */
  defaultGuideOn: boolean;
  /** Exact union silhouette boundary loops (outer loops CCW, holes CW) */
  silhouettePolygons: Polygon[];
  /** Reference valid 7-piece solution (used for hints, snap priority, and guidelines) */
  solutionTransforms: PieceTransform[];
  /** Translation/rotation/reflection invariant hash */
  canonicalHash: string;
  /** Bounding box of the silhouette */
  bounds: BoundingBox;
  /** Difficulty metric (concave vertices, diagonal steps, flipped parallelogram) */
  complexityScore: number;
}

export interface SnapResult {
  snapped: boolean;
  priority: 0 | 1 | 2; // 0 = none, 1 = solution slot, 2 = piece/silhouette vertex or edge
  x: number;
  y: number;
  angleStep: number;
  flipped: boolean;
  distance: number;
  /** World-space guide points or segments for visual highlight */
  highlightPoints: Point[];
  matchedSolutionId?: PieceId;
}

export interface ValidationResult {
  solved: boolean;
  placedCount: number;
  coverage: number;
  overflow: number;
  overlap: number;
  iou: number;
  nearMiss: boolean;
  /** Piece IDs contributing most to overflow or overlap when nearMiss is true */
  offendingPieceIds: PieceId[];
  /** Recommended cleanly aligned transforms for the 0.2s auto-settle animation */
  settleTransforms?: PieceTransform[];
}

export interface StageProgress {
  cleared: boolean;
  stars: number; // 1..3
  bestTimeSeconds: number;
  bestHintsUsed: number;
  clearedAt: number;
}

export type StageProgressMap = Record<number, StageProgress>;

export interface RandomPuzzleData {
  puzzleId: string;
  seed: number;
  silhouettePolygons: Polygon[];
  solutionTransforms: PieceTransform[];
  canonicalHash: string;
  bounds: BoundingBox;
}

export interface RandomSaveState {
  version: 1;
  puzzleId: string;
  seed: number;
  silhouettePolygons: Polygon[];
  solutionTransforms: PieceTransform[];
  canonicalHash: string;
  bounds: BoundingBox;
  pieceStates: PieceState[];
  elapsedSeconds: number;
  hintsUsed: number;
  status: 'in_progress' | 'completed';
  clearedCount: number;
  seenHashes: string[];
  updatedAt: number;
}

export interface AppSettings {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  darkMode: boolean;
  showInternalGuides: boolean;
}
