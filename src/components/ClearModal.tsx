import React from 'react';
import { ArrowRight, Clock, Lightbulb, RotateCcw, Sparkles, Star } from 'lucide-react';

interface ClearModalProps {
  open: boolean;
  mode: 'stage' | 'random';
  title: string;
  subtitle?: string;
  elapsedSeconds: number;
  hintsUsed: number;
  stars: number;
  hasNextStage?: boolean;
  randomClearedCount?: number;
  onPrimaryNext: () => void;
  onReplay: () => void;
  onGoHome: () => void;
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ClearModal: React.FC<ClearModalProps> = ({
  open,
  mode,
  title,
  subtitle,
  elapsedSeconds,
  hintsUsed,
  stars,
  hasNextStage = true,
  randomClearedCount,
  onPrimaryNext,
  onReplay,
  onGoHome,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-modal-title"
    >
      <div className="surface-card animate-modal-pop w-full max-w-sm rounded-3xl p-6 text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tracking-wide bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <Sparkles className="w-3.5 h-3.5" />
          퍼즐 완성!
        </div>

        <h2
          id="clear-modal-title"
          className="text-2xl font-bold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        )}

        {/* Animated Stars */}
        <div className="my-5 flex items-center justify-center gap-3">
          {[1, 2, 3].map((idx) => {
            const earned = idx <= stars;
            return (
              <div
                key={idx}
                className="animate-star-bounce"
                style={{ animationDelay: `${idx * 100}ms` }}
              >
                <Star
                  className={`w-10 h-10 ${
                    earned
                      ? 'fill-amber-400 text-amber-500 drop-shadow-sm'
                      : 'text-stone-300 dark:text-stone-700'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {/* Metrics */}
        <div
          className="grid grid-cols-2 gap-3 rounded-2xl p-3.5 mb-5"
          style={{ backgroundColor: 'var(--bg-surface-muted)' }}
        >
          <div className="flex flex-col items-center">
            <span
              className="flex items-center gap-1 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Clock className="w-3.5 h-3.5" />
              클리어 시간
            </span>
            <span className="font-num text-xl font-bold mt-0.5">
              {formatTime(elapsedSeconds)}
            </span>
          </div>
          <div className="flex flex-col items-center">
            <span
              className="flex items-center gap-1 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              힌트 사용
            </span>
            <span className="font-num text-xl font-bold mt-0.5">
              {hintsUsed}회
            </span>
          </div>
        </div>

        {mode === 'random' && randomClearedCount !== undefined && (
          <p className="text-xs mb-4 font-medium" style={{ color: 'var(--text-secondary)' }}>
            무한 랜덤 누적 클리어{' '}
            <span className="font-num font-bold text-amber-700 dark:text-amber-300">
              {randomClearedCount}회
            </span>
          </p>
        )}

        <div className="flex flex-col gap-2.5">
          {(mode === 'random' || hasNextStage) && (
            <button
              type="button"
              id="btn-clear-next"
              onClick={onPrimaryNext}
              className="w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 px-5 font-semibold text-white transition active:scale-[0.98] cursor-pointer"
              style={{ backgroundColor: 'var(--accent-warm)' }}
            >
              {mode === 'random' ? '다음 랜덤 퍼즐' : '다음 스테이지'}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              id="btn-clear-replay"
              onClick={onReplay}
              className="flex items-center justify-center gap-1.5 rounded-2xl py-2.5 px-4 text-sm font-medium border transition active:scale-[0.98] cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <RotateCcw className="w-4 h-4" />
              다시 풀기
            </button>
            <button
              type="button"
              id="btn-clear-home"
              onClick={onGoHome}
              className="flex items-center justify-center gap-1.5 rounded-2xl py-2.5 px-4 text-sm font-medium transition active:scale-[0.98] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                color: 'var(--text-primary)',
              }}
            >
              {mode === 'stage' ? '스테이지 목록' : '홈으로'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
