import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AppSelectOption {
  value: string;
  label: string;
  subLabel?: string;
  subLabelTone?: 'default' | 'error' | 'success' | 'warning';
  badge?: {
    text: string;
    tone?: 'error' | 'warning' | 'success' | 'neutral';
  };
  disabled?: boolean;
}

interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  size?: 'md' | 'sm' | 'xs';
  variant?: 'default' | 'cell' | 'warning' | 'error';
  className?: string;
  id?: string;
  'aria-label'?: string;
}

const BADGE_TONE_CLASSES: Record<'error' | 'warning' | 'success' | 'neutral', string> = {
  error: 'bg-light-error-container/80 text-light-error border-light-error/30',
  warning: 'bg-warning-container/80 text-on-warning-container border-amber-400/50',
  success: 'bg-success-container/80 text-on-success-container border-success/30',
  neutral: 'bg-light-surface-container text-light-on-surface-variant border-light-outline-variant/60',
};

const SUBLABEL_TONE_CLASSES: Record<'default' | 'error' | 'success' | 'warning', string> = {
  default: 'text-light-on-surface-variant',
  error: 'text-light-error font-medium',
  success: 'text-success font-medium',
  warning: 'text-on-warning-container font-medium',
};

export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'اختر...',
  disabled = false,
  searchable,
  searchPlaceholder = 'ابحث في القائمة...',
  size = 'md',
  variant = 'default',
  className = '',
  id,
  'aria-label': ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [panelPos, setPanelPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 0, left: 0, width: 240, maxHeight: 280 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const showSearch = searchable ?? options.length >= 7;

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subLabel && o.subLabel.toLowerCase().includes(q)) ||
        (o.badge?.text && o.badge.text.toLowerCase().includes(q))
    );
  }, [options, searchQuery]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estimatedHeight = Math.min(300, Math.max(120, options.length * 46 + (showSearch ? 52 : 16)));
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(320, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estimatedHeight, maxHeight) - 4)
      : rect.bottom + 4;

    const minPanelWidth = size === 'xs' ? 230 : 200;
    const width = Math.min(Math.max(rect.width, minPanelWidth), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));

    setPanelPos({
      top,
      left,
      width,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || panelRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);

    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, options.length, showSearch]);

  const sizeClasses =
    size === 'xs'
      ? 'min-h-[32px] h-8 px-2 py-1 text-body-sm rounded-[4px]'
      : size === 'sm'
        ? 'min-h-[38px] px-2.5 py-1.5 text-body-sm rounded-sm'
        : 'min-h-[42px] px-3 py-2 text-body-md rounded-sm';

  const variantClasses =
    variant === 'error'
      ? 'border-light-error/70 bg-light-error-container/35 hover:border-light-error focus:border-light-error focus:ring-light-error/25'
      : variant === 'warning'
        ? 'border-amber-400/80 bg-warning-container/25 hover:border-light-primary focus:ring-light-primary/25'
        : variant === 'cell'
          ? 'border-transparent bg-transparent hover:border-light-outline-variant hover:bg-light-surface-container-lowest/60 focus:border-light-primary focus:bg-light-surface-container-lowest focus:ring-light-primary/20'
          : 'border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary focus:ring-light-primary/25';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full flex items-center justify-between gap-1.5 border text-right transition-colors focus:outline-none focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${sizeClasses} ${variantClasses} ${
          open ? '!border-light-primary !bg-light-surface-container-lowest ring-2 ring-light-primary/20' : ''
        } ${className}`}
      >
        <span className="min-w-0 flex-1 flex items-center gap-1.5">
          <span
            className={`truncate ${
              selectedOption ? 'text-light-on-surface' : 'text-light-on-surface-variant'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span
              className={`px-1.5 py-0.5 rounded-[4px] border text-[10px] font-label whitespace-nowrap shrink-0 ${
                BADGE_TONE_CLASSES[selectedOption.badge.tone || 'neutral']
              }`}
            >
              {selectedOption.badge.text}
            </span>
          )}
        </span>
        <span
          className={`material-symbols-outlined ${
            size === 'xs' ? 'text-[16px]' : 'text-[18px]'
          } text-light-on-surface-variant shrink-0 transition-transform duration-150 ${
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
            style={{
              position: 'fixed',
              top: panelPos.top,
              left: panelPos.left,
              width: panelPos.width,
              maxHeight: panelPos.maxHeight,
              zIndex: 90,
            }}
            className="animate-dropdown-in bg-light-surface-container-lowest border border-light-outline-variant rounded-md shadow-xl flex flex-col overflow-hidden"
          >
            {showSearch && (
              <div className="p-2 border-b border-light-outline-variant bg-light-surface-container-low shrink-0">
                <div className="relative">
                  <span className="material-symbols-outlined text-[16px] text-light-on-surface-variant absolute right-2.5 top-1/2 -translate-y-1/2">
                    search
                  </span>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-9 pr-8 pl-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary"
                  />
                </div>
              </div>
            )}

            <div className="overflow-y-auto flex-1 p-1.5 flex flex-col gap-0.5">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-body-sm text-light-on-surface-variant">
                  لا توجد نتائج مطابقة
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const subTone = opt.subLabelTone || 'default';
                  return (
                    <button
                      key={`${opt.value}-${opt.label}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full text-right px-3 py-2.5 sm:py-2 rounded-sm flex items-center justify-between gap-2 text-body-sm sm:text-body-md transition-colors ${
                        opt.disabled
                          ? 'bg-light-surface-container-high/85 text-light-on-surface-variant opacity-80 cursor-not-allowed border border-light-outline-variant/40 my-0.5'
                          : isSelected
                            ? 'bg-light-primary/12 text-light-primary font-label'
                            : 'text-light-on-surface hover:bg-light-surface-container-low active:bg-light-surface-container'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`truncate ${
                              opt.disabled
                                ? 'text-light-on-surface-variant line-through decoration-light-outline-variant'
                                : ''
                            }`}
                          >
                            {opt.label}
                          </span>
                          {opt.badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded-[4px] border text-[10px] font-label whitespace-nowrap shrink-0 ${
                                BADGE_TONE_CLASSES[opt.badge.tone || 'neutral']
                              }`}
                            >
                              {opt.badge.text}
                            </span>
                          )}
                        </div>
                        {opt.subLabel && (
                          <span
                            className={`block text-[11px] sm:text-body-sm truncate mt-0.5 ${
                              opt.disabled
                                ? 'text-light-on-surface-variant font-medium'
                                : SUBLABEL_TONE_CLASSES[subTone]
                            }`}
                          >
                            {opt.subLabel}
                          </span>
                        )}
                      </div>
                      {opt.disabled ? (
                        <span
                          className="material-symbols-outlined text-[16px] text-light-on-surface-variant shrink-0"
                          title="غير متاح"
                        >
                          person_off
                        </span>
                      ) : isSelected ? (
                        <span className="material-symbols-outlined text-[17px] text-light-primary shrink-0">
                          check
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
