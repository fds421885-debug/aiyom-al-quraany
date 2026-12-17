import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MosqueRecord } from '../types';

interface ActiveMosqueSwitcherProps {
  mosques: MosqueRecord[];
  activeMosque: MosqueRecord | null;
  onSelectMosque: (mosqueId: string) => void;
}

export const ActiveMosqueSwitcher: React.FC<ActiveMosqueSwitcherProps> = ({
  mosques,
  activeMosque,
  onSelectMosque,
}) => {
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 260,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const current = activeMosque || mosques[0] || null;
  const canSwitch = mosques.length > 1;
  const currentIndex = current ? Math.max(0, mosques.findIndex((m) => m.id === current.id)) : 0;

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 250), Math.min(320, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 220);
    setPanelPos({ top, left, width });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const onScrollOrResize = () => updatePosition();
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || panelRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!current) return null;

  if (!canSwitch) {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface shrink-0 max-w-[230px] sm:max-w-[280px]"
        title={current.name}
      >
        <span className="material-symbols-outlined text-[16px] text-light-primary shrink-0">
          mosque
        </span>
        <span className="hidden md:inline text-label-sm text-light-on-surface-variant whitespace-nowrap shrink-0">
          المسجد الحالي:
        </span>
        <span className="font-label text-label-md text-light-on-surface truncate">
          {current.name}
        </span>
      </div>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`المسجد الحالي: ${current.name} — اضغط للتبديل بين المساجد`}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border transition-colors whitespace-nowrap shrink-0 max-w-[240px] sm:max-w-[320px] ${
          open
            ? 'border-light-primary bg-light-primary/10 text-light-on-surface'
            : 'border-light-outline-variant bg-light-surface-container-low hover:border-light-primary/60 hover:bg-light-surface-container text-light-on-surface'
        }`}
      >
        <span className="material-symbols-outlined text-[16px] text-light-primary shrink-0">
          mosque
        </span>
        <span className="hidden md:inline text-label-sm text-light-on-surface-variant whitespace-nowrap shrink-0">
          المسجد الحالي:
        </span>
        <span className="font-label text-label-md text-light-on-surface truncate">
          {current.name}
        </span>
        <span className="text-label-sm text-light-on-surface-variant tabular-nums border-r border-light-outline-variant pr-1.5 mr-0.5 shrink-0">
          {currentIndex + 1}/{mosques.length}
        </span>
        <span
          className={`material-symbols-outlined text-[17px] text-light-on-surface-variant shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-light-primary' : ''
          }`}
          aria-hidden="true"
        >
          expand_more
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            dir="rtl"
            role="listbox"
            aria-label="التبديل بين المساجد المربوطة"
            style={{
              position: 'fixed',
              top: panelPos.top,
              left: panelPos.left,
              width: panelPos.width,
              zIndex: 95,
            }}
            className="animate-dropdown-in bg-light-surface-container-lowest border border-light-outline-variant rounded-md shadow-xl overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-2">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                المساجد المربوطة ({mosques.length})
              </span>
              <span className="text-label-sm text-light-on-surface-variant">
                كل مسجد مستقل
              </span>
            </div>

            <div className="max-h-64 overflow-y-auto p-1 flex flex-col gap-0.5">
              {mosques.map((mosque) => {
                const isSelected = mosque.id === current.id;
                return (
                  <button
                    key={mosque.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectMosque(mosque.id);
                      setOpen(false);
                    }}
                    className={`w-full text-right px-2.5 py-2 rounded-sm flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-light-primary/12 text-light-primary font-label'
                        : 'text-light-on-surface hover:bg-light-surface-container-low'
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      <span
                        className={`material-symbols-outlined text-[17px] shrink-0 ${
                          isSelected ? 'text-light-primary' : 'text-light-on-surface-variant'
                        }`}
                      >
                        mosque
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block text-body-md truncate">{mosque.name}</span>
                        {(mosque.location || mosque.mosqueType) && (
                          <span className="block text-label-sm text-light-on-surface-variant truncate">
                            {mosque.mosqueType}
                            {mosque.location ? ` • ${mosque.location}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <span className="material-symbols-outlined text-[17px] text-light-primary shrink-0">
                        check
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
