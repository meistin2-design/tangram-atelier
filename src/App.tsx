import React, { useCallback, useEffect, useMemo, useState } from 'react';
import rawStages from './data/stages.json';
import {
  createInitialTrayPieces,
  createNextRandomPuzzle,
  getOrCreateActiveRandomState,
  loadLastStageId,
  loadRandomState,
  loadSettings,
  loadStageProgress,
  markRandomPuzzleCompleted,
  recordStageClear,
  resetRandomPieces,
  saveLastStageId,
  saveRandomState,
  saveSettings,
} from './engine/storage';
import type {
  AppSettings,
  PieceState,
  RandomSaveState,
  StageData,
  StageProgressMap,
} from './engine/types';
import { soundEngine } from './audio/soundEngine';
import { HomeView } from './components/HomeView';
import { StageSelectView } from './components/StageSelectView';
import { GamePlayView, type ActivePuzzleConfig } from './components/GamePlayView';
import { SettingsModal } from './components/SettingsModal';

const STAGES = rawStages as StageData[];
const STAGE_HASHES = STAGES.map((s) => s.canonicalHash);

type Screen =
  | { view: 'home' }
  | { view: 'stages' }
  | { view: 'play_stage'; stageId: number }
  | { view: 'play_random' };

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>({ view: 'home' });
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [stageProgress, setStageProgress] = useState<StageProgressMap>(() =>
    loadStageProgress()
  );
  const [lastStageId, setLastStageId] = useState<number>(() => loadLastStageId());
  const [randomState, setRandomState] = useState<RandomSaveState | null>(() =>
    loadRandomState()
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Sync dark mode class & Web Audio settings
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.darkMode);
    soundEngine.soundEnabled = settings.soundEnabled;
    soundEngine.hapticsEnabled = settings.hapticsEnabled;
    saveSettings(settings);
  }, [settings]);

  const handleToggleSetting = useCallback((key: keyof AppSettings) => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleStartStage = useCallback((stageId: number) => {
    saveLastStageId(stageId);
    setLastStageId(stageId);
    setScreen({ view: 'play_stage', stageId });
  }, []);

  const handleStartRandom = useCallback(() => {
    const active = getOrCreateActiveRandomState(STAGE_HASHES);
    setRandomState(active);
    setScreen({ view: 'play_random' });
  }, []);

  const activePuzzleConfig: ActivePuzzleConfig | null = useMemo(() => {
    if (screen.view === 'play_stage') {
      const stage = STAGES.find((s) => s.id === screen.stageId) || STAGES[0];
      return {
        mode: 'stage',
        puzzleKey: `stage-${stage.id}`,
        title: stage.name,
        subtitle: `STAGE ${stage.id}`,
        silhouettePolygons: stage.silhouettePolygons,
        solutionTransforms: stage.solutionTransforms,
        bounds: stage.bounds,
        defaultGuideOn: stage.defaultGuideOn,
        initialPieces: createInitialTrayPieces(),
        initialElapsedSeconds: 0,
        initialHintsUsed: 0,
        hasNextStage: stage.id < STAGES.length,
      };
    }

    if (screen.view === 'play_random' && randomState) {
      return {
        mode: 'random',
        puzzleKey: `random-${randomState.puzzleId}`,
        title: `랜덤 퍼즐 #${randomState.clearedCount + 1}`,
        subtitle: `SEED ${randomState.seed.toString(36).toUpperCase().slice(0, 6)}`,
        silhouettePolygons: randomState.silhouettePolygons,
        solutionTransforms: randomState.solutionTransforms,
        bounds: randomState.bounds,
        defaultGuideOn: false,
        initialPieces: randomState.pieceStates,
        initialElapsedSeconds: randomState.elapsedSeconds,
        initialHintsUsed: randomState.hintsUsed,
        randomClearedCount: randomState.clearedCount,
      };
    }

    return null;
  }, [screen, randomState]);

  const handlePersistRandom = useCallback(
    (snapshot: {
      pieceStates: PieceState[];
      elapsedSeconds: number;
      hintsUsed: number;
    }) => {
      if (screen.view !== 'play_random') return;
      setRandomState((prev) => {
        if (!prev || prev.status === 'completed') return prev;
        const updated: RandomSaveState = {
          ...prev,
          pieceStates: snapshot.pieceStates,
          elapsedSeconds: snapshot.elapsedSeconds,
          hintsUsed: snapshot.hintsUsed,
          updatedAt: Date.now(),
        };
        saveRandomState(updated);
        return updated;
      });
    },
    [screen.view]
  );

  const handlePuzzleSolved = useCallback(
    (stats: {
      elapsedSeconds: number;
      hintsUsed: number;
      stars: number;
      settledPieces: PieceState[];
    }) => {
      if (screen.view === 'play_stage') {
        const { progress } = recordStageClear(
          screen.stageId,
          stats.elapsedSeconds,
          stats.hintsUsed
        );
        setStageProgress(progress);
      } else if (screen.view === 'play_random') {
        setRandomState((prev) => {
          if (!prev) return prev;
          const withPieces: RandomSaveState = {
            ...prev,
            pieceStates: stats.settledPieces,
            elapsedSeconds: stats.elapsedSeconds,
            hintsUsed: stats.hintsUsed,
          };
          return markRandomPuzzleCompleted(withPieces);
        });
      }
    },
    [screen]
  );

  const handleNextPuzzle = useCallback(() => {
    if (screen.view === 'play_stage') {
      const nextId = Math.min(STAGES.length, screen.stageId + 1);
      handleStartStage(nextId);
    } else if (screen.view === 'play_random') {
      const next = createNextRandomPuzzle(randomState, STAGE_HASHES);
      setRandomState(next);
    }
  }, [screen, handleStartStage, randomState]);

  const handleSkipRandom = useCallback(() => {
    const next = createNextRandomPuzzle(randomState, STAGE_HASHES);
    setRandomState(next);
  }, [randomState]);

  const handleResetRandomPieces = useCallback(() => {
    if (screen.view !== 'play_random') return;
    setRandomState((prev) => (prev ? resetRandomPieces(prev) : prev));
  }, [screen.view]);

  return (
    <>
      {screen.view === 'home' && (
        <HomeView
          stages={STAGES}
          stageProgress={stageProgress}
          lastStageId={lastStageId}
          randomState={randomState}
          settings={settings}
          onStartStage={handleStartStage}
          onOpenStageSelect={() => setScreen({ view: 'stages' })}
          onStartRandom={handleStartRandom}
          onToggleSetting={handleToggleSetting}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {screen.view === 'stages' && (
        <StageSelectView
          stages={STAGES}
          stageProgress={stageProgress}
          onSelectStage={handleStartStage}
          onBack={() => setScreen({ view: 'home' })}
        />
      )}

      {(screen.view === 'play_stage' || screen.view === 'play_random') &&
        activePuzzleConfig && (
          <GamePlayView
            puzzle={activePuzzleConfig}
            settings={settings}
            onToggleMute={() => handleToggleSetting('soundEnabled')}
            onBack={() =>
              setScreen(
                screen.view === 'play_stage'
                  ? { view: 'stages' }
                  : { view: 'home' }
              )
            }
            onPersistProgress={
              screen.view === 'play_random' ? handlePersistRandom : undefined
            }
            onPuzzleSolved={handlePuzzleSolved}
            onNextPuzzle={handleNextPuzzle}
            onSkipRandomPuzzle={
              screen.view === 'play_random' ? handleSkipRandom : undefined
            }
            onResetPiecesExternal={
              screen.view === 'play_random' ? handleResetRandomPieces : undefined
            }
          />
        )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
};

export default App;
