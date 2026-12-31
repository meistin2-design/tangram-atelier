import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, Star } from 'lucide-react';
import type { DifficultyTier, StageData, StageProgressMap } from '../engine/types';
import { SilhouettePreview } from './SilhouettePreview';
import { formatTime } from './ClearModal';

interface StageSelectViewProps {
  stages: StageData[];
  stageProgress: StageProgressMap;
  onSelectStage: (stageId: number) => void;
  onBack: () => void;
}

type TierFilter = 'all' | DifficultyTier;

const TIER_TABS: { id: TierFilter; label: string; range: string }[] = [
  { id: 'all', label: '전체', range: '1–200' },
  { id: 'beginner', label: '입문', range: '1–20' },
  { id: 'easy', label: '초급', range: '21–70' },
  { id: 'medium', label: '중급', range: '71–140' },
  { id: 'hard', label: '고급', range: '141–200' },
];

export const StageSelectView: React.FC<StageSelectViewProps> = ({
  stages,
  stageProgress,
  onSelectStage,
  onBack,
}) => {
  const [filter, setFilter] = useState<TierFilter>('all');

  const filteredStages = useMemo(() => {
    if (filter === 'all') return stages;
    return stages.filter((s) => s.tier === filter);
  }, [stages, filter]);

  const clearedInView = useMemo(
    () => filteredStages.filter((s) => stageProgress[s.id]?.cleared).length,
    [filteredStages, stageProgress]
  );

  return (
    <div className="min-h-full linen-texture flex flex-col">
      {/* Sticky Top Header */}
      <header
        className="sticky top-0 z-20 backdrop-blur-md border-b"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-page) 86%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-4xl mx-auto px-4 py-3.5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                id="btn-stages-back"
                onClick={onBack}
                className="p-2 rounded-xl surface-card transition active:scale-95 cursor-pointer"
                aria-label="홈으로 돌아가기"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-lg font-bold leading-tight">스테이지 선택</h1>
                <p className="text-xs font-num" style={{ color: 'var(--text-secondary)' }}>
                  클리어 {clearedInView} / {filteredStages.length}
                </p>
              </div>
            </div>
          </div>

          {/* Difficulty Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {TIER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`tab-tier-${tab.id}`}
                  onClick={() => setFilter(tab.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    active ? 'text-white shadow-xs' : ''
                  }`}
                  style={{
                    backgroundColor: active
                      ? 'var(--accent-warm)'
                      : 'var(--bg-surface-muted)',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  {tab.label}{' '}
                  <span className="font-num opacity-80 ml-0.5">{tab.range}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* 100-Stage Responsive Grid */}
      <main className="max-w-4xl w-full mx-auto px-4 py-5 flex-1">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {filteredStages.map((stage) => {
            const prog = stageProgress[stage.id];
            const cleared = Boolean(prog?.cleared);
            return (
              <button
                key={stage.id}
                type="button"
                id={`stage-card-${stage.id}`}
                onClick={() => onSelectStage(stage.id)}
                className="surface-card rounded-2xl p-3 text-left transition hover:translate-y-[-2px] active:scale-[0.98] cursor-pointer flex flex-col"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-num text-xs font-bold px-2 py-0.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    #{stage.id}
                  </span>
                  {cleared ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {stage.category}
                    </span>
                  )}
                </div>

                {/* Silhouette Thumbnail */}
                <div
                  className="w-full aspect-square rounded-xl p-2.5 mb-2.5 flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-board)' }}
                >
                  <SilhouettePreview
                    polygons={stage.silhouettePolygons}
                    bounds={stage.bounds}
                    fill={cleared ? '#2F6F7E' : 'var(--silhouette-fill)'}
                  />
                </div>

                <div className="text-sm font-semibold truncate">{stage.name}</div>

                <div className="mt-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3].map((sIdx) => (
                      <Star
                        key={sIdx}
                        className={`w-3.5 h-3.5 ${
                          cleared && sIdx <= (prog?.stars ?? 0)
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-stone-300 dark:text-stone-700'
                        }`}
                      />
                    ))}
                  </div>
                  {cleared && prog && (
                    <span
                      className="font-num text-[11px] flex items-center gap-0.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Clock className="w-3 h-3" />
                      {formatTime(prog.bestTimeSeconds)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </main>
    </div>
  );
};
