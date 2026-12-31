import React from 'react';
import {
  ChevronRight,
  Layers,
  Moon,
  Play,
  Settings,
  Shuffle,
  Star,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AppSettings,
  RandomSaveState,
  StageData,
  StageProgressMap,
} from '../engine/types';
import { SilhouettePreview } from './SilhouettePreview';
import { formatTime } from './ClearModal';

interface HomeViewProps {
  stages: StageData[];
  stageProgress: StageProgressMap;
  lastStageId: number;
  randomState: RandomSaveState | null;
  settings: AppSettings;
  onStartStage: (stageId: number) => void;
  onOpenStageSelect: () => void;
  onStartRandom: () => void;
  onToggleSetting: (key: keyof AppSettings) => void;
  onOpenSettings: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  stages,
  stageProgress,
  lastStageId,
  randomState,
  settings,
  onStartStage,
  onOpenStageSelect,
  onStartRandom,
  onToggleSetting,
  onOpenSettings,
}) => {
  const clearedStagesCount = Object.values(stageProgress).filter((p) => p.cleared).length;
  const totalStars = Object.values(stageProgress).reduce((sum, p) => sum + (p.stars || 0), 0);

  // Recommend next uncompleted stage or last played stage
  const continueStage =
    stages.find((s) => s.id === lastStageId) ||
    stages.find((s) => !stageProgress[s.id]?.cleared) ||
    stages[0];

  const hasInProgressRandom =
    randomState !== null && randomState.status === 'in_progress';
  const randomPlacedCount = hasInProgressRandom
    ? randomState.pieceStates.filter((p) => p.onBoard).length
    : 0;
  const randomClearedCount = randomState?.clearedCount ?? 0;

  return (
    <div className="min-h-full linen-texture flex flex-col">
      <div className="w-full max-w-xl mx-auto px-4 sm:px-6 py-5 sm:py-8 flex-1 flex flex-col">
        {/* Top Bar */}
        <header className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl surface-card p-1.5 flex items-center justify-center shrink-0">
              <svg viewBox="0 0 4 4" className="w-full h-full">
                <polygon points="0,0 4,0 2,2" fill="#D96B52" />
                <polygon points="0,0 0,4 2,2" fill="#2F6F7E" />
                <polygon points="4,4 4,2 2,4" fill="#E2A83B" />
                <polygon points="4,0 4,2 3,1" fill="#5B8C5A" />
                <polygon points="2,2 1,3 3,3" fill="#8B5E83" />
                <polygon points="2,2 3,1 4,2 3,3" fill="#455A8A" />
                <polygon points="0,4 2,4 3,3 1,3" fill="#C97A40" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight leading-tight">
                칠교 아틀리에
              </h1>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                7조각 원목 감성 칠교놀이 퍼즐
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              id="btn-home-mute"
              onClick={() => onToggleSetting('soundEnabled')}
              className="p-2.5 rounded-xl surface-card transition active:scale-95 cursor-pointer"
              aria-label={settings.soundEnabled ? '음소거' : '소리 켜기'}
            >
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 opacity-50" />
              )}
            </button>
            <button
              type="button"
              id="btn-home-theme"
              onClick={() => onToggleSetting('darkMode')}
              className="p-2.5 rounded-xl surface-card transition active:scale-95 cursor-pointer"
              aria-label={settings.darkMode ? '라이트 모드' : '다크 모드'}
            >
              {settings.darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              id="btn-home-settings"
              onClick={onOpenSettings}
              className="p-2.5 rounded-xl surface-card transition active:scale-95 cursor-pointer"
              aria-label="설정 열기"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Continue Card */}
        <section className="mb-5">
          <button
            type="button"
            id="btn-continue-play"
            onClick={() => onStartStage(continueStage.id)}
            className="w-full surface-card rounded-3xl p-5 text-left transition hover:translate-y-[-1px] active:scale-[0.99] cursor-pointer flex items-center gap-4"
          >
            <div
              className="w-20 h-20 rounded-2xl p-2.5 shrink-0 flex items-center justify-center"
              style={{ backgroundColor: 'var(--bg-board)' }}
            >
              <SilhouettePreview
                polygons={continueStage.silhouettePolygons}
                bounds={continueStage.bounds}
                fill="var(--silhouette-fill)"
              />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent-warm)' }}
                >
                  <Play className="w-3 h-3 fill-current" />
                  이어하기
                </span>
                <span className="font-num text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  STAGE {continueStage.id}
                </span>
              </div>
              <div className="text-lg font-bold truncate">{continueStage.name}</div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {continueStage.category} ·{' '}
                {stageProgress[continueStage.id]?.cleared
                  ? `최고 기록 ${formatTime(stageProgress[continueStage.id].bestTimeSeconds)}`
                  : '도전해 보세요'}
              </p>
            </div>

            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--bg-surface-muted)' }}
            >
              <ChevronRight className="w-5 h-5" />
            </div>
          </button>
        </section>

        {/* Mode Cards */}
        <main className="grid grid-cols-1 gap-4 flex-1">
          {/* 100-Stage Mode Card */}
          <button
            type="button"
            id="btn-mode-stages"
            onClick={onOpenStageSelect}
            className="surface-card rounded-3xl p-5 text-left transition hover:translate-y-[-1px] active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center bg-teal-700/12 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold leading-snug">스테이지 모드</h2>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    입문부터 마스터까지 검증된 {stages.length}개 퍼즐
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 mt-1 shrink-0 opacity-60" />
            </div>

            {/* Progress bar */}
            <div className="mt-4">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  진행도{' '}
                  <strong className="font-num text-sm" style={{ color: 'var(--text-primary)' }}>
                    {clearedStagesCount} / {stages.length}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1 font-num font-semibold text-amber-600 dark:text-amber-400">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  {totalStars} / {stages.length * 3}
                </span>
              </div>
              <div
                className="w-full h-2.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(clearedStagesCount > 0 ? 3 : 0, (clearedStagesCount / stages.length) * 100)}%`,
                    backgroundColor: '#2F6F7E',
                  }}
                />
              </div>
            </div>
          </button>

          {/* Infinite Random Mode Card */}
          <button
            type="button"
            id="btn-mode-random"
            onClick={onStartRandom}
            className="surface-card rounded-3xl p-5 text-left transition hover:translate-y-[-1px] active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center bg-amber-600/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
                  <Shuffle className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center flex-wrap gap-2">
                    <h2 className="text-lg font-bold leading-snug">무한 랜덤 모드</h2>
                    {hasInProgressRandom && (
                      <span
                        id="badge-random-in-progress"
                        className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-600/15 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-300"
                      >
                        진행 중 이어하기
                      </span>
                    )}
                  </div>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    매번 새로운 모양 · 완료 전까지 자동 저장
                  </p>
                </div>
              </div>

              {hasInProgressRandom && randomState ? (
                <div
                  className="w-14 h-14 rounded-2xl p-1.5 shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-board)' }}
                >
                  <SilhouettePreview
                    polygons={randomState.silhouettePolygons}
                    bounds={randomState.bounds}
                    fill="var(--silhouette-fill)"
                  />
                </div>
              ) : (
                <ChevronRight className="w-5 h-5 mt-1 shrink-0 opacity-60" />
              )}
            </div>

            <div
              className="mt-4 pt-3 border-t flex items-center justify-between text-xs"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <span>
                누적 클리어{' '}
                <strong className="font-num text-sm" style={{ color: 'var(--text-primary)' }}>
                  {randomClearedCount}회
                </strong>
              </span>
              {hasInProgressRandom && randomState ? (
                <span className="font-num">
                  배치 {randomPlacedCount}/7 · {formatTime(randomState.elapsedSeconds)}
                </span>
              ) : (
                <span>새 랜덤 퍼즐 생성하기</span>
              )}
            </div>
          </button>
        </main>

        {/* Minimal Footer Tip */}
        <footer className="mt-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          조각을 드래그해 보드 위에 놓고, 회전 링이나 45° 버튼·반전으로 모양을 완성하세요.
        </footer>
      </div>
    </div>
  );
};
