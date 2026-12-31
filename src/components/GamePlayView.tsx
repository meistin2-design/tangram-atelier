import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  FlipHorizontal2,
  Grid3X3,
  Lightbulb,
  RotateCcw,
  RotateCw,
  SkipForward,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  PIECE_DEFS,
  PIECE_IDS,
  dist,
  getPieceWorldPolygon,
  normalizeAngleDeg,
  normalizeAngleStep,
  polygonsToSvgPath,
  roundCoord,
} from '../engine/geometry';
import {
  applyAngularDetent,
  areOrientationsEquivalent,
  computeMagneticSnap,
} from '../engine/snap';
import { validateTangramSolution } from '../engine/validator';
import { calculateStars, createInitialTrayPieces } from '../engine/storage';
import type {
  AppSettings,
  BoundingBox,
  PieceId,
  PieceState,
  PieceTransform,
  Polygon,
  SnapResult,
  ValidationResult,
} from '../engine/types';
import { soundEngine } from '../audio/soundEngine';
import { ClearModal, formatTime } from './ClearModal';
import { ConfettiOverlay } from './ConfettiOverlay';

export interface ActivePuzzleConfig {
  mode: 'stage' | 'random';
  puzzleKey: string;
  title: string;
  subtitle: string;
  silhouettePolygons: Polygon[];
  solutionTransforms: PieceTransform[];
  bounds: BoundingBox;
  defaultGuideOn: boolean;
  initialPieces: PieceState[];
  initialElapsedSeconds: number;
  initialHintsUsed: number;
  hasNextStage?: boolean;
  randomClearedCount?: number;
}

interface GamePlayViewProps {
  puzzle: ActivePuzzleConfig;
  settings: AppSettings;
  onToggleMute: () => void;
  onBack: () => void;
  onPersistProgress?: (snapshot: {
    pieceStates: PieceState[];
    elapsedSeconds: number;
    hintsUsed: number;
  }) => void;
  onPuzzleSolved: (stats: {
    elapsedSeconds: number;
    hintsUsed: number;
    stars: number;
    settledPieces: PieceState[];
  }) => void;
  onNextPuzzle: () => void;
  onSkipRandomPuzzle?: () => void;
  onResetPiecesExternal?: () => void;
}

interface DragSession {
  type: 'move' | 'rotate';
  pieceId: PieceId;
  pointerId: number;
  pointerType: string;
  fromTray: boolean;
  startClientX: number;
  startClientY: number;
  grabOffsetWorldX: number;
  grabOffsetWorldY: number;
  moved: boolean;
  initialAngleDeg: number;
  startPointerAngleDeg: number;
  lastDetentStep: number;
  historySnapshot: PieceState[];
}

const HINT_PRIORITY_ORDER: PieceId[] = [
  'parallelogram',
  'large_tri_1',
  'large_tri_2',
  'med_tri',
  'square',
  'small_tri_1',
  'small_tri_2',
];

const TOUCH_DRAG_LIFT_PX = 46;

function polygonToPointsAttr(poly: Polygon): string {
  return poly.map((p) => `${p.x.toFixed(4)},${(-p.y).toFixed(4)}`).join(' ');
}

export const GamePlayView: React.FC<GamePlayViewProps> = ({
  puzzle,
  settings,
  onToggleMute,
  onBack,
  onPersistProgress,
  onPuzzleSolved,
  onNextPuzzle,
  onSkipRandomPuzzle,
  onResetPiecesExternal,
}) => {
  const [pieces, setPieces] = useState<PieceState[]>(() => puzzle.initialPieces);
  const [pieceOrder, setPieceOrder] = useState<PieceId[]>(() => [...PIECE_IDS]);
  const [selectedId, setSelectedId] = useState<PieceId | null>(null);
  const [history, setHistory] = useState<PieceState[][]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(puzzle.initialElapsedSeconds);
  const [hintsUsed, setHintsUsed] = useState<number>(puzzle.initialHintsUsed);
  const [revealedHintSlots, setRevealedHintSlots] = useState<PieceId[]>([]);
  const [showGuides, setShowGuides] = useState<boolean>(
    puzzle.defaultGuideOn || settings.showInternalGuides
  );

  // Interactive visual states
  const [activeDragId, setActiveDragId] = useState<PieceId | null>(null);
  const [isRotating, setIsRotating] = useState<boolean>(false);
  const [snapPreview, setSnapPreview] = useState<SnapResult | null>(null);
  const [snapGlowId, setSnapGlowId] = useState<PieceId | null>(null);
  const [springPieceId, setSpringPieceId] = useState<PieceId | null>(null);
  const [isOverTray, setIsOverTray] = useState<boolean>(false);
  const [isAutoSettling, setIsAutoSettling] = useState<boolean>(false);
  const [solved, setSolved] = useState<boolean>(false);
  const [showClearModal, setShowClearModal] = useState<boolean>(false);
  const [earnedStars, setEarnedStars] = useState<number>(3);
  const [nearMissInfo, setNearMissInfo] = useState<{
    active: boolean;
    offendingIds: PieceId[];
    coverage: number;
  }>({ active: false, offendingIds: [], coverage: 0 });
  const [showSkipConfirm, setShowSkipConfirm] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  // Always-fresh refs for timers, event listeners, and visibilitychange auto-save
  const piecesRef = useRef<PieceState[]>(pieces);
  const elapsedRef = useRef<number>(elapsedSeconds);
  const hintsRef = useRef<number>(hintsUsed);
  const solvedRef = useRef<boolean>(solved);
  const onPersistRef = useRef(onPersistProgress);

  piecesRef.current = pieces;
  elapsedRef.current = elapsedSeconds;
  hintsRef.current = hintsUsed;
  solvedRef.current = solved;
  onPersistRef.current = onPersistProgress;

  // Reset local state whenever puzzleKey changes (e.g., next stage / next random puzzle)
  useEffect(() => {
    setPieces(puzzle.initialPieces);
    setPieceOrder([...PIECE_IDS]);
    setSelectedId(null);
    setHistory([]);
    setElapsedSeconds(puzzle.initialElapsedSeconds);
    setHintsUsed(puzzle.initialHintsUsed);
    setRevealedHintSlots([]);
    setShowGuides(puzzle.defaultGuideOn || settings.showInternalGuides);
    setActiveDragId(null);
    setIsRotating(false);
    setSnapPreview(null);
    setSnapGlowId(null);
    setSpringPieceId(null);
    setIsOverTray(false);
    setIsAutoSettling(false);
    setSolved(false);
    setShowClearModal(false);
    setNearMissInfo({ active: false, offendingIds: [], coverage: 0 });
    setShowSkipConfirm(false);
  }, [puzzle.puzzleKey]);

  const flushPersist = useCallback(() => {
    if (solvedRef.current) return;
    onPersistRef.current?.({
      pieceStates: piecesRef.current,
      elapsedSeconds: elapsedRef.current,
      hintsUsed: hintsRef.current,
    });
  }, []);

  // Live 1-second timer + 5-second periodic persistence
  useEffect(() => {
    if (solved) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        elapsedRef.current = next;
        if (next % 5 === 0) {
          onPersistRef.current?.({
            pieceStates: piecesRef.current,
            elapsedSeconds: next,
            hintsUsed: hintsRef.current,
          });
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [solved, puzzle.puzzleKey]);

  // Persist immediately on visibilitychange / pagehide / beforeunload
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPersist();
      }
    };
    const handleUnload = () => {
      flushPersist();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      flushPersist();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [flushPersist]);

  // Compute SVG viewBox centered around the target silhouette with generous play margin
  const boardView = useMemo(() => {
    const b = puzzle.bounds;
    const maxSpan = Math.max(b.width, b.height, 4.2);
    const pad = Math.max(2.6, maxSpan * 0.42);
    const worldW = b.width + pad * 2;
    const worldH = b.height + pad * 2;
    const span = Math.max(worldW, worldH);
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = -(b.minY + b.maxY) * 0.5; // SVG Y is flipped
    return {
      minX: cx - span * 0.5,
      minY: cy - span * 0.5,
      width: span,
      height: span,
      viewBox: `${(cx - span * 0.5).toFixed(3)} ${(cy - span * 0.5).toFixed(3)} ${span.toFixed(3)} ${span.toFixed(3)}`,
      centerWorldX: (b.minX + b.maxX) * 0.5,
      centerWorldY: (b.minY + b.maxY) * 0.5,
    };
  }, [puzzle.bounds]);

  // Silhouette SVG path (Y-flipped to SVG space)
  const silhouettePathD = useMemo(() => {
    const flipped = puzzle.silhouettePolygons.map((poly) =>
      poly.map((p) => ({ x: p.x, y: -p.y }))
    );
    return polygonsToSvgPath(flipped);
  }, [puzzle.silhouettePolygons]);

  // Convert screen client coordinates into Engine World Coordinates (wx, wy)
  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    return { x: svgPt.x, y: -svgPt.y };
  }, []);

  const bringToFront = useCallback((id: PieceId) => {
    setPieceOrder((prev) => {
      if (prev[prev.length - 1] === id) return prev;
      return [...prev.filter((item) => item !== id), id];
    });
  }, []);

  const pushHistory = useCallback((snapshot: PieceState[]) => {
    setHistory((prev) => [...prev.slice(-29), snapshot]);
  }, []);

  const triggerSnapGlow = useCallback((id: PieceId) => {
    setSnapGlowId(null);
    setSpringPieceId(id);
    window.requestAnimationFrame(() => setSnapGlowId(id));
    window.setTimeout(() => {
      setSnapGlowId((cur) => (cur === id ? null : cur));
      setSpringPieceId((cur) => (cur === id ? null : cur));
    }, 380);
  }, []);

  // Run IoU validation after any completed board move/rotate/flip
  const evaluateBoard = useCallback(
    (nextPieces: PieceState[]) => {
      if (solvedRef.current) return;
      const result: ValidationResult = validateTangramSolution(
        nextPieces,
        puzzle.silhouettePolygons,
        puzzle.solutionTransforms
      );

      if (result.solved) {
        solvedRef.current = true;
        setSolved(true);
        setSelectedId(null);
        setNearMissInfo({ active: false, offendingIds: [], coverage: result.coverage });
        setIsAutoSettling(true);

        const settledMap = new Map(
          (result.settleTransforms || []).map((t) => [t.id, t])
        );
        const settledPieces: PieceState[] = nextPieces.map((p) => {
          const s = settledMap.get(p.id);
          return s
            ? {
                ...p,
                x: s.x,
                y: s.y,
                angleStep: s.angleStep,
                flipped: s.flipped,
                onBoard: true,
                snapped: true,
                visualAngleDeg: undefined,
              }
            : p;
        });

        setPieces(settledPieces);
        piecesRef.current = settledPieces;

        const stars = calculateStars(hintsRef.current, elapsedRef.current);
        setEarnedStars(stars);
        soundEngine.playClearFanfare();

        onPuzzleSolved({
          elapsedSeconds: elapsedRef.current,
          hintsUsed: hintsRef.current,
          stars,
          settledPieces,
        });

        // Show clear celebration modal cleanly after 0.2s auto-settle animation finishes
        window.setTimeout(() => {
          setIsAutoSettling(false);
          setShowClearModal(true);
        }, 280);
      } else if (result.nearMiss) {
        setNearMissInfo({
          active: true,
          offendingIds: result.offendingPieceIds,
          coverage: result.coverage,
        });
        soundEngine.playNearMiss();
      } else {
        setNearMissInfo({ active: false, offendingIds: [], coverage: result.coverage });
      }
    },
    [puzzle.silhouettePolygons, puzzle.solutionTransforms, onPuzzleSolved]
  );

  // Commit pieces + persist + validate
  const commitPieces = useCallback(
    (nextPieces: PieceState[], shouldValidate = true) => {
      setPieces(nextPieces);
      piecesRef.current = nextPieces;
      onPersistRef.current?.({
        pieceStates: nextPieces,
        elapsedSeconds: elapsedRef.current,
        hintsUsed: hintsRef.current,
      });
      if (shouldValidate) {
        evaluateBoard(nextPieces);
      }
    },
    [evaluateBoard]
  );

  // Global window pointer move/up handlers for smooth 60fps cross-region drag (tray -> board) & rotation
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const session = dragRef.current;
      if (!session || e.pointerId !== session.pointerId) return;

      if (session.type === 'move') {
        const moveDistPx = Math.hypot(
          e.clientX - session.startClientX,
          e.clientY - session.startClientY
        );
        if (!session.moved && moveDistPx > 4) {
          session.moved = true;
        }

        const liftY = session.pointerType === 'touch' ? -TOUCH_DRAG_LIFT_PX : 0;
        const worldPt = clientToWorld(e.clientX, e.clientY + liftY);
        const nextX = roundCoord(worldPt.x + session.grabOffsetWorldX);
        const nextY = roundCoord(worldPt.y + session.grabOffsetWorldY);

        // Check if dragging back over the bottom tray
        const trayRect = trayRef.current?.getBoundingClientRect();
        const overTray = Boolean(
          trayRect && e.clientY >= trayRect.top + 8 && !session.fromTray
        );
        setIsOverTray(overTray);

        let movedPiece: PieceState | undefined;
        const nextPieces = piecesRef.current.map((p) => {
          if (p.id !== session.pieceId) return p;
          movedPiece = {
            ...p,
            x: nextX,
            y: nextY,
            onBoard: true,
            snapped: false,
            visualAngleDeg: undefined,
          };
          return movedPiece;
        });

        setPieces(nextPieces);
        piecesRef.current = nextPieces;

        if (!overTray && movedPiece) {
          const preview = computeMagneticSnap({
            piece: movedPiece,
            otherPieces: nextPieces,
            solutionTransforms: puzzle.solutionTransforms,
            silhouettePolygons: puzzle.silhouettePolygons,
          });
          setSnapPreview(preview.snapped ? preview : null);
        } else {
          setSnapPreview(null);
        }
      } else if (session.type === 'rotate') {
        const currentPiece = piecesRef.current.find((p) => p.id === session.pieceId);
        if (!currentPiece) return;

        const pointerWorld = clientToWorld(e.clientX, e.clientY);
        const curPointerAngle =
          (Math.atan2(
            pointerWorld.y - currentPiece.y,
            pointerWorld.x - currentPiece.x
          ) *
            180) /
          Math.PI;
        const deltaDeg = curPointerAngle - session.startPointerAngleDeg;
        const rawAngle = normalizeAngleDeg(session.initialAngleDeg + deltaDeg);
        const detent = applyAngularDetent(rawAngle);

        if (detent.snapped && detent.angleStep !== session.lastDetentStep) {
          session.lastDetentStep = detent.angleStep;
          soundEngine.playRotateTick();
        }

        const nextPieces = piecesRef.current.map((p) =>
          p.id === session.pieceId
            ? {
                ...p,
                angleStep: detent.angleStep,
                visualAngleDeg: detent.angleDeg,
                snapped: false,
              }
            : p
        );
        setPieces(nextPieces);
        piecesRef.current = nextPieces;
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const session = dragRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      dragRef.current = null;
      setActiveDragId(null);
      setIsRotating(false);
      setSnapPreview(null);
      setIsOverTray(false);

      const currentPiece = piecesRef.current.find((p) => p.id === session.pieceId);
      if (!currentPiece) return;

      if (session.type === 'move') {
        const trayRect = trayRef.current?.getBoundingClientRect();
        const droppedOnTray = Boolean(trayRect && e.clientY >= trayRect.top + 8);

        // Quick tap on a tray piece -> place neatly near board center!
        if (session.fromTray && !session.moved) {
          pushHistory(session.historySnapshot);
          const placedCount = session.historySnapshot.filter((p) => p.onBoard).length;
          const offsetAngle = (placedCount * 1.15) % (Math.PI * 2);
          const dropX = roundCoord(
            boardView.centerWorldX + Math.cos(offsetAngle) * 1.1
          );
          const dropY = roundCoord(
            boardView.centerWorldY + Math.sin(offsetAngle) * 1.1
          );
          const candidate: PieceState = {
            ...currentPiece,
            x: dropX,
            y: dropY,
            onBoard: true,
            snapped: false,
          };
          const snap = computeMagneticSnap({
            piece: candidate,
            otherPieces: piecesRef.current,
            solutionTransforms: puzzle.solutionTransforms,
            silhouettePolygons: puzzle.silhouettePolygons,
          });
          const finalPiece: PieceState = snap.snapped
            ? { ...candidate, x: snap.x, y: snap.y, snapped: true }
            : candidate;

          if (snap.snapped) {
            soundEngine.playMagneticSnap(snap.priority === 1 ? 1 : 2);
            triggerSnapGlow(session.pieceId);
          } else {
            soundEngine.playWoodTap();
          }

          const nextPieces = piecesRef.current.map((p) =>
            p.id === session.pieceId ? finalPiece : p
          );
          commitPieces(nextPieces);
          return;
        }

        // If dragged back into tray -> return piece to tray
        if (droppedOnTray) {
          if (!session.fromTray) {
            pushHistory(session.historySnapshot);
          }
          soundEngine.playWoodTap();
          const nextPieces = piecesRef.current.map((p) =>
            p.id === session.pieceId
              ? { ...p, onBoard: false, snapped: false, visualAngleDeg: undefined }
              : p
          );
          setSelectedId(null);
          commitPieces(nextPieces, false);
          setNearMissInfo({ active: false, offendingIds: [], coverage: 0 });
          return;
        }

        // Only push history if piece actually moved or came from tray
        if (session.moved || session.fromTray) {
          pushHistory(session.historySnapshot);
          const snap = computeMagneticSnap({
            piece: currentPiece,
            otherPieces: piecesRef.current,
            solutionTransforms: puzzle.solutionTransforms,
            silhouettePolygons: puzzle.silhouettePolygons,
          });

          const finalPiece: PieceState = snap.snapped
            ? {
                ...currentPiece,
                x: snap.x,
                y: snap.y,
                angleStep: snap.angleStep,
                snapped: true,
                visualAngleDeg: undefined,
              }
            : {
                ...currentPiece,
                snapped: false,
                visualAngleDeg: undefined,
              };

          if (snap.snapped) {
            soundEngine.playMagneticSnap(snap.priority === 1 ? 1 : 2);
            triggerSnapGlow(session.pieceId);
          } else {
            soundEngine.playWoodTap();
          }

          const nextPieces = piecesRef.current.map((p) =>
            p.id === session.pieceId ? finalPiece : p
          );
          commitPieces(nextPieces);
        }
      } else if (session.type === 'rotate') {
        // Lock cleanly to nearest 45° step and run gentle magnetic snap!
        pushHistory(session.historySnapshot);
        const lockedStep = normalizeAngleStep(
          Math.round(
            (currentPiece.visualAngleDeg ?? currentPiece.angleStep * 45) / 45
          )
        );
        const rotatedPiece: PieceState = {
          ...currentPiece,
          angleStep: lockedStep,
          visualAngleDeg: undefined,
        };
        const snap = computeMagneticSnap({
          piece: rotatedPiece,
          otherPieces: piecesRef.current,
          solutionTransforms: puzzle.solutionTransforms,
          silhouettePolygons: puzzle.silhouettePolygons,
        });
        const finalPiece: PieceState = snap.snapped
          ? { ...rotatedPiece, x: snap.x, y: snap.y, snapped: true }
          : { ...rotatedPiece, snapped: false };

        if (snap.snapped) {
          soundEngine.playMagneticSnap(snap.priority === 1 ? 1 : 2);
          triggerSnapGlow(session.pieceId);
        } else {
          soundEngine.playRotateTick();
        }

        const nextPieces = piecesRef.current.map((p) =>
          p.id === session.pieceId ? finalPiece : p
        );
        commitPieces(nextPieces);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    boardView.centerWorldX,
    boardView.centerWorldY,
    clientToWorld,
    commitPieces,
    puzzle.silhouettePolygons,
    puzzle.solutionTransforms,
    pushHistory,
    triggerSnapGlow,
  ]);

  // Start dragging an existing board piece
  const handleBoardPiecePointerDown = (
    e: React.PointerEvent,
    piece: PieceState
  ) => {
    if (solved) return;
    e.stopPropagation();
    setSelectedId(piece.id);
    bringToFront(piece.id);
    soundEngine.playWoodTap();

    const liftY = e.pointerType === 'touch' ? -TOUCH_DRAG_LIFT_PX : 0;
    const worldPt = clientToWorld(e.clientX, e.clientY + liftY);

    // For mouse, preserve exact grab point; for touch, keep piece lifted smoothly above finger
    const grabOffsetWorldX = e.pointerType === 'touch' ? 0 : piece.x - worldPt.x;
    const grabOffsetWorldY = e.pointerType === 'touch' ? 0 : piece.y - worldPt.y;

    dragRef.current = {
      type: 'move',
      pieceId: piece.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      fromTray: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetWorldX,
      grabOffsetWorldY,
      moved: false,
      initialAngleDeg: piece.angleStep * 45,
      startPointerAngleDeg: 0,
      lastDetentStep: piece.angleStep,
      historySnapshot: piecesRef.current.map((p) => ({ ...p })),
    };
    setActiveDragId(piece.id);
  };

  // Start dragging a piece directly out of the bottom tray -> instant 1:1 board scale!
  const handleTrayPiecePointerDown = (
    e: React.PointerEvent,
    piece: PieceState
  ) => {
    if (solved) return;
    e.preventDefault();
    setSelectedId(piece.id);
    bringToFront(piece.id);
    soundEngine.playWoodTap();

    const liftY = e.pointerType === 'touch' ? -TOUCH_DRAG_LIFT_PX : 0;
    const worldPt = clientToWorld(e.clientX, e.clientY + liftY);

    const snapshot = piecesRef.current.map((p) => ({ ...p }));
    const nextPieces = piecesRef.current.map((p) =>
      p.id === piece.id
        ? {
            ...p,
            x: roundCoord(worldPt.x),
            y: roundCoord(worldPt.y),
            onBoard: true,
            snapped: false,
          }
        : p
    );
    setPieces(nextPieces);
    piecesRef.current = nextPieces;

    dragRef.current = {
      type: 'move',
      pieceId: piece.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      fromTray: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetWorldX: 0,
      grabOffsetWorldY: 0,
      moved: false,
      initialAngleDeg: piece.angleStep * 45,
      startPointerAngleDeg: 0,
      lastDetentStep: piece.angleStep,
      historySnapshot: snapshot,
    };
    setActiveDragId(piece.id);
  };

  // Start rotating selected board piece via the circular rotation ring handle
  const handleRotateRingPointerDown = (
    e: React.PointerEvent,
    piece: PieceState
  ) => {
    if (solved) return;
    e.stopPropagation();
    const pointerWorld = clientToWorld(e.clientX, e.clientY);
    const startPointerAngleDeg =
      (Math.atan2(pointerWorld.y - piece.y, pointerWorld.x - piece.x) * 180) /
      Math.PI;

    dragRef.current = {
      type: 'rotate',
      pieceId: piece.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      fromTray: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetWorldX: 0,
      grabOffsetWorldY: 0,
      moved: true,
      initialAngleDeg: piece.angleStep * 45,
      startPointerAngleDeg,
      lastDetentStep: piece.angleStep,
      historySnapshot: piecesRef.current.map((p) => ({ ...p })),
    };
    setActiveDragId(piece.id);
    setIsRotating(true);
  };

  // Quick Action Bar handlers: rotate -45° (CCW on screen = +1 math step), +45° (CW on screen = -1 math step), flip
  const rotateSelected = useCallback(
    (screenClockwise: boolean) => {
      if (solved || !selectedId) return;
      const target = piecesRef.current.find((p) => p.id === selectedId);
      if (!target || !target.onBoard) return;

      pushHistory(piecesRef.current.map((p) => ({ ...p })));
      // Because SVG Y is inverted from math Y, +1 math angleStep = screen CCW (-45°), -1 = screen CW (+45°)
      const delta = screenClockwise ? -1 : 1;
      const rotated: PieceState = {
        ...target,
        angleStep: normalizeAngleStep(target.angleStep + delta),
        visualAngleDeg: undefined,
      };
      const snap = computeMagneticSnap({
        piece: rotated,
        otherPieces: piecesRef.current,
        solutionTransforms: puzzle.solutionTransforms,
        silhouettePolygons: puzzle.silhouettePolygons,
      });
      const finalPiece: PieceState = snap.snapped
        ? { ...rotated, x: snap.x, y: snap.y, snapped: true }
        : { ...rotated, snapped: false };

      if (snap.snapped) {
        soundEngine.playMagneticSnap(snap.priority === 1 ? 1 : 2);
        triggerSnapGlow(target.id);
      } else {
        soundEngine.playRotateTick();
      }

      const nextPieces = piecesRef.current.map((p) =>
        p.id === target.id ? finalPiece : p
      );
      commitPieces(nextPieces);
    },
    [
      commitPieces,
      puzzle.silhouettePolygons,
      puzzle.solutionTransforms,
      pushHistory,
      selectedId,
      solved,
      triggerSnapGlow,
    ]
  );

  const flipSelected = useCallback(() => {
    if (solved || !selectedId) return;
    const target = piecesRef.current.find((p) => p.id === selectedId);
    if (!target || !target.onBoard) return;

    pushHistory(piecesRef.current.map((p) => ({ ...p })));
    const flippedPiece: PieceState = {
      ...target,
      flipped: !target.flipped,
      visualAngleDeg: undefined,
    };
    const snap = computeMagneticSnap({
      piece: flippedPiece,
      otherPieces: piecesRef.current,
      solutionTransforms: puzzle.solutionTransforms,
      silhouettePolygons: puzzle.silhouettePolygons,
    });
    const finalPiece: PieceState = snap.snapped
      ? { ...flippedPiece, x: snap.x, y: snap.y, snapped: true }
      : { ...flippedPiece, snapped: false };

    soundEngine.playFlip();
    if (snap.snapped) {
      triggerSnapGlow(target.id);
    }

    const nextPieces = piecesRef.current.map((p) =>
      p.id === target.id ? finalPiece : p
    );
    commitPieces(nextPieces);
  }, [
    commitPieces,
    puzzle.silhouettePolygons,
    puzzle.solutionTransforms,
    pushHistory,
    selectedId,
    solved,
    triggerSnapGlow,
  ]);

  const handleUndo = useCallback(() => {
    if (solved || history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    soundEngine.playWoodTap();
    commitPieces(prev, false);
    setNearMissInfo({ active: false, offendingIds: [], coverage: 0 });
  }, [commitPieces, history, solved]);

  const handleResetPieces = useCallback(() => {
    if (solved) return;
    const anyOnBoard = piecesRef.current.some((p) => p.onBoard);
    if (anyOnBoard) {
      pushHistory(piecesRef.current.map((p) => ({ ...p })));
    }
    soundEngine.playWoodTap();
    setSelectedId(null);
    setNearMissInfo({ active: false, offendingIds: [], coverage: 0 });
    const fresh = createInitialTrayPieces();
    commitPieces(fresh, false);
    onResetPiecesExternal?.();
  }, [commitPieces, onResetPiecesExternal, pushHistory, solved]);

  // Progressive Hint: 1st press reveals 1 hardest unplaced/misplaced piece; 2nd+ reveals up to 2 more
  const handleHint = useCallback(() => {
    if (solved) return;
    const placed = piecesRef.current.filter((p) => p.onBoard);

    const isSlotAlreadySolved = (slot: PieceTransform) =>
      placed.some(
        (p) =>
          areOrientationsEquivalent(
            p.id,
            p.angleStep,
            p.flipped,
            slot.id,
            slot.angleStep,
            slot.flipped
          ) && dist({ x: p.x, y: p.y }, { x: slot.x, y: slot.y }) < 0.28
      );

    const candidates = HINT_PRIORITY_ORDER.map((id) =>
      puzzle.solutionTransforms.find((s) => s.id === id)
    ).filter((s): s is PieceTransform => Boolean(s));

    const unrevealed = candidates.filter(
      (s) => !revealedHintSlots.includes(s.id) && !isSlotAlreadySolved(s)
    );
    const fallbackUnrevealed = candidates.filter(
      (s) => !revealedHintSlots.includes(s.id)
    );
    const source = unrevealed.length > 0 ? unrevealed : fallbackUnrevealed;
    if (source.length === 0) return;

    const addCount = hintsRef.current === 0 ? 1 : Math.min(2, source.length);
    const newlyRevealed = source.slice(0, addCount).map((s) => s.id);
    const nextRevealed = [...revealedHintSlots, ...newlyRevealed];
    const nextHintsUsed = hintsRef.current + 1;

    setRevealedHintSlots(nextRevealed);
    setHintsUsed(nextHintsUsed);
    hintsRef.current = nextHintsUsed;
    soundEngine.playMagneticSnap(1);

    onPersistRef.current?.({
      pieceStates: piecesRef.current,
      elapsedSeconds: elapsedRef.current,
      hintsUsed: nextHintsUsed,
    });
  }, [puzzle.solutionTransforms, revealedHintSlots, solved]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (solved || showSkipConfirm) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.key === 'q' || e.key === 'Q' || e.key === 'ArrowLeft') {
        rotateSelected(false);
      } else if (
        e.key === 'e' ||
        e.key === 'E' ||
        e.key === 'ArrowRight' ||
        e.key === ' '
      ) {
        if (selectedId) e.preventDefault();
        rotateSelected(true);
      } else if (e.key === 'f' || e.key === 'F') {
        flipSelected();
      } else if (e.key === 'h' || e.key === 'H') {
        handleHint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flipSelected,
    handleHint,
    handleUndo,
    rotateSelected,
    selectedId,
    showSkipConfirm,
    solved,
  ]);

  const boardPieces = useMemo(() => {
    const byId = new Map(pieces.map((p) => [p.id, p]));
    return pieceOrder
      .map((id) => byId.get(id))
      .filter((p): p is PieceState => Boolean(p && p.onBoard));
  }, [pieces, pieceOrder]);

  const trayPieces = useMemo(
    () => pieces.filter((p) => !p.onBoard),
    [pieces]
  );

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedId && p.onBoard) || null,
    [pieces, selectedId]
  );

  const isParallelogramSelected = selectedPiece?.id === 'parallelogram';

  // Rotation handle ring radius for the selected piece
  const selectedRingRadius = useMemo(() => {
    if (!selectedPiece) return 1.8;
    const def = PIECE_DEFS[selectedPiece.id];
    const maxR = Math.max(
      ...def.localVertices.map((v) => Math.hypot(v.x, v.y))
    );
    return maxR + 0.52;
  }, [selectedPiece]);

  const handleReplay = () => {
    setShowClearModal(false);
    setSolved(false);
    solvedRef.current = false;
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    setHintsUsed(0);
    hintsRef.current = 0;
    setRevealedHintSlots([]);
    setHistory([]);
    setSelectedId(null);
    const fresh = createInitialTrayPieces();
    commitPieces(fresh, false);
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col linen-texture overflow-hidden select-none">
      <ConfettiOverlay active={showClearModal} />

      {/* Top Header Bar */}
      <header
        className="shrink-0 z-20 border-b px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 90%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            id="btn-game-back"
            onClick={() => {
              flushPersist();
              onBack();
            }}
            className="p-2 rounded-xl transition hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 cursor-pointer shrink-0"
            aria-label="뒤로 가기"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md font-num shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--accent-warm)',
                }}
              >
                {puzzle.mode === 'stage' ? puzzle.subtitle : '무한 랜덤'}
              </span>
              <h1 className="text-sm sm:text-base font-bold truncate">
                {puzzle.title}
              </h1>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Timer */}
          <div
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold font-num"
            style={{ backgroundColor: 'var(--bg-surface-muted)' }}
          >
            <Clock className="w-3.5 h-3.5 opacity-70" />
            <span>{formatTime(elapsedSeconds)}</span>
          </div>

          {/* Guide toggle */}
          <button
            type="button"
            id="btn-toggle-guides"
            onClick={() => {
              soundEngine.playWoodTap();
              setShowGuides((v) => !v);
            }}
            className={`p-2 rounded-xl transition active:scale-95 cursor-pointer ${
              showGuides
                ? 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                : 'hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="내부 가이드선 표시"
            aria-label="내부 가이드선 토글"
          >
            <Grid3X3 className="w-4 h-4" />
          </button>

          {/* Skip button (Random mode only, always confirms!) */}
          {puzzle.mode === 'random' && onSkipRandomPuzzle && (
            <button
              type="button"
              id="btn-random-skip"
              onClick={() => setShowSkipConfirm(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="새 랜덤 퍼즐로 건너뛰기"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">건너뛰기</span>
            </button>
          )}

          {/* Mute toggle */}
          <button
            type="button"
            id="btn-game-mute"
            onClick={onToggleMute}
            className="p-2 rounded-xl transition hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 cursor-pointer"
            aria-label={settings.soundEnabled ? '음소거' : '소리 켜기'}
          >
            {settings.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 opacity-50" />
            )}
          </button>
        </div>
      </header>

      {/* Main Puzzle Board Canvas */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center p-2.5 sm:p-4">
        {/* Floating Feedback Toast (Near Miss or Parallelogram Hint) */}
        {nearMissInfo.active && !solved && (
          <div
            role="status"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold shadow-md bg-amber-600 text-white animate-modal-pop"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              조금만 더 정돈해 보세요! ({Math.round(nearMissInfo.coverage * 100)}%)
            </span>
          </div>
        )}

        {isParallelogramSelected && !nearMissInfo.active && !solved && (
          <div
            className="absolute top-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-semibold shadow-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              color: 'var(--accent-warm)',
            }}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            평행사변형은 아래 &apos;반전&apos; 버튼으로 좌우를 뒤집을 수 있어요
          </div>
        )}

        <div className="board-surface relative w-full h-full max-w-3xl rounded-3xl overflow-hidden flex items-center justify-center">
          <svg
            ref={svgRef}
            viewBox={boardView.viewBox}
            className="w-full h-full touch-none"
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={() => setSelectedId(null)}
          >
            <defs>
              {/* Subtle bevel gradients for each of the 7 pieces */}
              {PIECE_IDS.map((id) => {
                const def = PIECE_DEFS[id];
                return (
                  <linearGradient
                    key={id}
                    id={`grad-${id}`}
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor={def.colorLight} />
                    <stop offset="55%" stopColor={def.color} />
                    <stop offset="100%" stopColor={def.colorDark} />
                  </linearGradient>
                );
              })}

              {/* Soft elevation drop shadow for board pieces */}
              <filter id="piece-shadow" x="-25%" y="-25%" width="150%" height="150%">
                <feDropShadow dx="0" dy="0.06" stdDeviation="0.07" floodColor="#1A140E" floodOpacity="0.24" />
              </filter>
              {/* Elevated shadow when actively dragging */}
              <filter id="piece-shadow-lift" x="-35%" y="-35%" width="170%" height="170%">
                <feDropShadow dx="0" dy="0.18" stdDeviation="0.14" floodColor="#1A140E" floodOpacity="0.34" />
              </filter>
              {/* Recessed silhouette inner shadow effect */}
              <filter id="silhouette-inset" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="0.04" stdDeviation="0.05" floodColor="#000000" floodOpacity="0.28" />
              </filter>
            </defs>

            {/* Target Silhouette Recess */}
            <g filter="url(#silhouette-inset)">
              <path
                d={silhouettePathD}
                fill="var(--silhouette-fill)"
                fillRule="evenodd"
                stroke="var(--silhouette-stroke)"
                strokeWidth="0.04"
                strokeLinejoin="round"
              />
            </g>

            {/* Optional Internal Guide Lines (Default ON for Stages 1-3) */}
            {showGuides && (
              <g pointerEvents="none" opacity="0.24">
                {puzzle.solutionTransforms.map((slot) => {
                  const poly = getPieceWorldPolygon(slot);
                  return (
                    <polygon
                      key={`guide-${slot.id}`}
                      points={polygonToPointsAttr(poly)}
                      fill="none"
                      stroke="#F7F3EC"
                      strokeWidth="0.032"
                      strokeDasharray="0.14 0.1"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            )}

            {/* Progressive Revealed Hint Slots */}
            {revealedHintSlots.length > 0 && !solved && (
              <g pointerEvents="none">
                {revealedHintSlots.map((slotId) => {
                  const slot = puzzle.solutionTransforms.find((s) => s.id === slotId);
                  if (!slot) return null;
                  const def = PIECE_DEFS[slot.id];
                  const poly = getPieceWorldPolygon(slot);
                  return (
                    <polygon
                      key={`hint-${slot.id}`}
                      points={polygonToPointsAttr(poly)}
                      fill={def.color}
                      fillOpacity="0.26"
                      stroke={def.colorLight}
                      strokeWidth="0.055"
                      strokeDasharray="0.16 0.1"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            )}

            {/* Live Magnetic Snap Preview Ghost during Drag */}
            {snapPreview && snapPreview.snapped && activeDragId && (
              <g pointerEvents="none">
                {(() => {
                  const dragPiece = pieces.find((p) => p.id === activeDragId);
                  if (!dragPiece) return null;
                  const ghostPoly = getPieceWorldPolygon({
                    id: dragPiece.id,
                    x: snapPreview.x,
                    y: snapPreview.y,
                    angleStep: snapPreview.angleStep,
                    flipped: snapPreview.flipped,
                  });
                  return (
                    <>
                      <polygon
                        points={polygonToPointsAttr(ghostPoly)}
                        fill={PIECE_DEFS[dragPiece.id].colorLight}
                        fillOpacity="0.22"
                        stroke="#F6C86E"
                        strokeWidth="0.055"
                        strokeDasharray="0.14 0.08"
                        strokeLinejoin="round"
                      />
                      {snapPreview.highlightPoints.slice(0, 4).map((pt, i) => (
                        <circle
                          key={i}
                          cx={pt.x}
                          cy={-pt.y}
                          r="0.09"
                          fill="#F6C86E"
                          fillOpacity="0.88"
                        />
                      ))}
                    </>
                  );
                })()}
              </g>
            )}

            {/* Placed Tangram Pieces */}
            {boardPieces.map((piece) => {
              const def = PIECE_DEFS[piece.id];
              const isDragging = activeDragId === piece.id;
              const isSelected = selectedId === piece.id && !solved;
              const isGlowing = snapGlowId === piece.id;
              const isOffending =
                nearMissInfo.active && nearMissInfo.offendingIds.includes(piece.id);
              const angleDeg =
                piece.visualAngleDeg !== undefined
                  ? piece.visualAngleDeg
                  : piece.angleStep * 45;
              const localSvgPoints = def.localVertices
                .map((v) => `${v.x.toFixed(4)},${(-v.y).toFixed(4)}`)
                .join(' ');

              const useSpringClass =
                !isDragging && (isAutoSettling || springPieceId === piece.id);

              return (
                <g
                  key={piece.id}
                  id={`board-piece-${piece.id}`}
                  className={
                    isAutoSettling
                      ? 'piece-settle'
                      : useSpringClass
                        ? 'piece-spring'
                        : undefined
                  }
                  style={{
                    transform: `translate(${piece.x.toFixed(4)}px, ${(-piece.y).toFixed(4)}px) rotate(${(-angleDeg).toFixed(3)}deg) scaleX(${piece.flipped ? -1 : 1})`,
                    cursor: isDragging ? 'grabbing' : 'grab',
                    opacity: isDragging && isOverTray ? 0.55 : 1,
                  }}
                  filter={
                    isDragging
                      ? 'url(#piece-shadow-lift)'
                      : 'url(#piece-shadow)'
                  }
                  onPointerDown={(e) => handleBoardPiecePointerDown(e, piece)}
                >
                  {/* Main tactile wooden polygon */}
                  <polygon
                    points={localSvgPoints}
                    fill={`url(#grad-${piece.id})`}
                    stroke={
                      isSelected
                        ? '#FFF9EE'
                        : 'rgba(255, 250, 240, 0.35)'
                    }
                    strokeWidth={isSelected ? 0.055 : 0.024}
                    strokeLinejoin="round"
                  />

                  {/* Subtle inner bevel highlight */}
                  <polygon
                    points={localSvgPoints}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.25)"
                    strokeWidth="0.018"
                    transform="scale(0.955)"
                    pointerEvents="none"
                  />

                  {/* Snap rim flash highlight */}
                  {isGlowing && (
                    <polygon
                      points={localSvgPoints}
                      fill="none"
                      stroke="#FFE08A"
                      strokeLinejoin="round"
                      className="animate-snap-glow"
                      pointerEvents="none"
                    />
                  )}

                  {/* Near-miss offending edge pulse */}
                  {isOffending && (
                    <polygon
                      points={localSvgPoints}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="0.08"
                      strokeLinejoin="round"
                      className="animate-offending-pulse"
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}

            {/* Ergonomic Circular Rotation Ring Handle around Selected Piece */}
            {selectedPiece && !solved && (activeDragId === null || isRotating) && (
              <g
                transform={`translate(${selectedPiece.x.toFixed(4)}, ${(-selectedPiece.y).toFixed(4)})`}
              >
                {/* Faint rotation orbit guide */}
                <circle
                  cx={0}
                  cy={0}
                  r={selectedRingRadius}
                  fill="none"
                  stroke="var(--accent-warm)"
                  strokeOpacity="0.45"
                  strokeWidth="0.032"
                  strokeDasharray="0.14 0.1"
                  pointerEvents="none"
                />

                {/* Grab handle positioned at current rotation heading */}
                {(() => {
                  const activeDeg =
                    selectedPiece.visualAngleDeg !== undefined
                      ? selectedPiece.visualAngleDeg
                      : selectedPiece.angleStep * 45;
                  const rad = ((activeDeg + 90) * Math.PI) / 180;
                  const hx = Math.cos(rad) * selectedRingRadius;
                  const hy = -Math.sin(rad) * selectedRingRadius;
                  return (
                    <g
                      id="rotation-ring-handle"
                      transform={`translate(${hx.toFixed(4)}, ${hy.toFixed(4)})`}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) =>
                        handleRotateRingPointerDown(e, selectedPiece)
                      }
                    >
                      {/* Generous invisible hit area for touch */}
                      <circle cx={0} cy={0} r={0.55} fill="transparent" />
                      <circle
                        cx={0}
                        cy={0}
                        r={0.3}
                        fill="var(--bg-surface)"
                        stroke="var(--accent-warm)"
                        strokeWidth="0.06"
                      />
                      <circle cx={0} cy={0} r={0.09} fill="var(--accent-warm)" />
                    </g>
                  );
                })()}

                {/* Live degree badge while rotating */}
                {isRotating && (
                  <g transform={`translate(0, ${(-selectedRingRadius - 0.55).toFixed(3)})`}>
                    <rect
                      x={-0.65}
                      y={-0.26}
                      width={1.3}
                      height={0.46}
                      rx={0.22}
                      fill="var(--accent-warm)"
                    />
                    <text
                      x={0}
                      y={0.07}
                      textAnchor="middle"
                      fontSize="0.28"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      {Math.round(
                        selectedPiece.visualAngleDeg ?? selectedPiece.angleStep * 45
                      )}°
                    </text>
                  </g>
                )}
              </g>
            )}
          </svg>
        </div>
      </main>

      {/* Bottom Dock: Quick Action Controls + 7-Piece Tray */}
      <section
        ref={trayRef}
        className={`shrink-0 border-t px-3 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-colors ${
          isOverTray ? 'bg-amber-500/12' : ''
        }`}
        style={{
          backgroundColor: isOverTray
            ? undefined
            : 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-3xl mx-auto">
          {/* Quick Action Bar */}
          <div className="flex items-center justify-between gap-1.5 mb-2.5 overflow-x-auto no-scrollbar">
            {/* Piece Transform Controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                id="btn-rotate-ccw"
                disabled={!selectedPiece || solved}
                onClick={() => rotateSelected(false)}
                className="flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                aria-label="반시계 45도 회전"
              >
                <RotateCcw className="w-4 h-4" />
                <span className="font-num">-45°</span>
              </button>

              <button
                type="button"
                id="btn-rotate-cw"
                disabled={!selectedPiece || solved}
                onClick={() => rotateSelected(true)}
                className="flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                aria-label="시계 45도 회전"
              >
                <RotateCw className="w-4 h-4" />
                <span className="font-num">+45°</span>
              </button>

              <button
                type="button"
                id="btn-flip-piece"
                disabled={!selectedPiece || solved}
                onClick={flipSelected}
                className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed ${
                  isParallelogramSelected
                    ? 'text-white shadow-sm ring-2 ring-amber-400/50'
                    : ''
                }`}
                style={{
                  backgroundColor: isParallelogramSelected
                    ? 'var(--accent-warm)'
                    : 'var(--bg-surface-muted)',
                  color: isParallelogramSelected ? '#FFFFFF' : 'var(--text-primary)',
                }}
                aria-label="좌우 반전"
              >
                <FlipHorizontal2 className="w-4 h-4" />
                <span>반전</span>
              </button>
            </div>

            {/* Utility Controls: Hint / Undo / Reset Pieces */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                id="btn-hint"
                disabled={solved}
                onClick={handleHint}
                className="flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>힌트</span>
                {hintsUsed > 0 && (
                  <span className="font-num text-[10px] opacity-70">
                    ({hintsUsed})
                  </span>
                )}
              </button>

              <button
                type="button"
                id="btn-undo"
                disabled={history.length === 0 || solved}
                onClick={handleUndo}
                className="flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                aria-label="실행 취소"
              >
                <Undo2 className="w-4 h-4" />
                <span className="hidden sm:inline">되돌리기</span>
              </button>

              <button
                type="button"
                id="btn-reset-pieces"
                disabled={solved || boardPieces.length === 0}
                onClick={handleResetPieces}
                className="flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                title="조각만 트레이로 되돌리기 (퍼즐 유지)"
              >
                <Trash2 className="w-4 h-4" />
                <span>정리</span>
              </button>
            </div>
          </div>

          {/* 7-Piece Tactile Tray */}
          <div
            className="rounded-2xl p-2 min-h-[78px] sm:min-h-[86px] flex items-center justify-center touch-none"
            style={{ backgroundColor: 'var(--bg-board)' }}
          >
            {isOverTray ? (
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                놓으면 조각을 트레이로 되돌립니다
              </div>
            ) : trayPieces.length === 0 ? (
              <div
                className="text-xs font-medium flex items-center gap-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                모든 7조각이 보드 위에 놓였습니다! 조각을 미세 조정해 모양을 완성하세요.
              </div>
            ) : (
              <div className="w-full grid grid-cols-7 gap-1.5 sm:gap-2">
                {PIECE_IDS.map((id) => {
                  const p = pieces.find((item) => item.id === id)!;
                  if (p.onBoard) {
                    return (
                      <div
                        key={id}
                        className="aspect-square rounded-xl border border-dashed opacity-30"
                        style={{ borderColor: 'var(--border-strong)' }}
                      />
                    );
                  }
                  const def = PIECE_DEFS[id];
                  const localSvg = def.localVertices
                    .map((v) => `${v.x.toFixed(3)},${(-v.y).toFixed(3)}`)
                    .join(' ');
                  return (
                    <button
                      key={id}
                      type="button"
                      id={`tray-piece-${id}`}
                      onPointerDown={(e) => handleTrayPiecePointerDown(e, p)}
                      className="aspect-square rounded-xl p-1.5 flex items-center justify-center transition hover:scale-105 active:scale-95 cursor-grab touch-none"
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                      title={`${def.nameKo} (드래그하거나 탭해서 꺼내기)`}
                      aria-label={`${def.nameKo} 꺼내기`}
                    >
                      <svg viewBox="-2.3 -2.3 4.6 4.6" className="w-full h-full overflow-visible">
                        <polygon
                          points={localSvg}
                          fill={def.color}
                          stroke="rgba(255,250,240,0.5)"
                          strokeWidth="0.12"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Skip Random Puzzle Confirmation Modal */}
      {showSkipConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="surface-card animate-modal-pop w-full max-w-xs rounded-3xl p-5 text-center">
            <h2 className="text-lg font-bold mb-1.5">새 퍼즐로 건너뛸까요?</h2>
            <p className="text-xs leading-relaxed mb-5" style={{ color: 'var(--text-secondary)' }}>
              현재 진행 중인 랜덤 퍼즐을 포기하고 완전히 새로운 모양을 생성합니다.
              조각만 초기화하려면 &apos;정리&apos; 버튼을 사용해 주세요.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                id="btn-skip-cancel"
                onClick={() => setShowSkipConfirm(false)}
                className="rounded-2xl py-2.5 px-4 text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                계속 풀기
              </button>
              <button
                type="button"
                id="btn-skip-confirm"
                onClick={() => {
                  setShowSkipConfirm(false);
                  onSkipRandomPuzzle?.();
                }}
                className="rounded-2xl py-2.5 px-4 text-sm font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent-warm)' }}
              >
                새 퍼즐 받기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Celebration Modal */}
      <ClearModal
        open={showClearModal}
        mode={puzzle.mode}
        title={puzzle.title}
        subtitle={puzzle.subtitle}
        elapsedSeconds={elapsedSeconds}
        hintsUsed={hintsUsed}
        stars={earnedStars}
        hasNextStage={puzzle.hasNextStage}
        randomClearedCount={puzzle.randomClearedCount}
        onPrimaryNext={onNextPuzzle}
        onReplay={handleReplay}
        onGoHome={onBack}
      />
    </div>
  );
};
