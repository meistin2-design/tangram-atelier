import React from 'react';
import { Grid3X3, Moon, Smartphone, Volume2, X } from 'lucide-react';
import type { AppSettings } from '../engine/types';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  const items: {
    key: keyof AppSettings;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }[] = [
    {
      key: 'soundEnabled',
      label: '효과음 (나무/자석)',
      desc: '조각 이동, 스냅, 클리어 효과음 재생',
      icon: <Volume2 className="w-5 h-5" />,
    },
    {
      key: 'hapticsEnabled',
      label: '촉각 진동 (Haptics)',
      desc: '스냅 및 회전 시 가벼운 진동 피드백',
      icon: <Smartphone className="w-5 h-5" />,
    },
    {
      key: 'darkMode',
      label: '다크 모드',
      desc: '어두운 환경에서 눈이 편안한 차콜 보드',
      icon: <Moon className="w-5 h-5" />,
    },
    {
      key: 'showInternalGuides',
      label: '내부 가이드선 기본 표시',
      desc: '실루엣 내부에 연한 조각 분할선 표시',
      icon: <Grid3X3 className="w-5 h-5" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="surface-card animate-modal-pop w-full max-w-sm rounded-3xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="settings-modal-title" className="text-lg font-bold">
            환경 설정
          </h2>
          <button
            type="button"
            id="btn-settings-close"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
            aria-label="설정 닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {items.map((item) => {
            const active = settings[item.key];
            return (
              <button
                key={item.key}
                type="button"
                id={`toggle-setting-${item.key}`}
                onClick={() => onChange({ ...settings, [item.key]: !active })}
                className="w-full flex items-center justify-between gap-3 rounded-2xl p-3.5 text-left transition cursor-pointer"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="p-2 rounded-xl shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: active ? 'var(--accent-warm)' : 'var(--text-muted)',
                    }}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{item.label}</div>
                    <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                      {item.desc}
                    </div>
                  </div>
                </div>
                <div
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                    active ? 'bg-amber-600' : 'bg-stone-300 dark:bg-stone-600'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      active ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
