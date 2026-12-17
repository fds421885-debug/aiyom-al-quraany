import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AppSelectOption {
  value: string;
  label: string;
  subLabel?: string;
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
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'اختر...',
  disabled = false,
  searchable,
  searchPlaceholder = 'ابحث في القائمة...',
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
  }>({ top: 0, left: 0, width: 240, maxHeight: 260 });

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
        (o.subLabel && o.subLabel.toLowerCase().includes(q))
    );
  }, [options, searchQuery]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estimatedHeight = Math.min(280, Math.max(120, options.length * 42 + (showSearch ? 52 : 16)));
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(300, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estimatedHeight, maxHeight) - 4)
      : rect.bottom + 4;

    const width = Math.min(Math.max(rect.width, 190), window.innerWidth - 16);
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
        className={`w-full min-h-[40px] flex items-center justify-between gap-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md text-right transition-colors hover:border-light-primary focus:outline-none focus:ring-2 focus:ring-light-primary/25 disabled:opacity-50 disabled:cursor-not-allowed ${
          open ? 'border-light-primary ring-2 ring-light-primary/20' : ''
        } ${className}`}
      >
        <span
          className={`truncate ${
            selectedOption ? 'text-light-on-surface' : 'text-light-on-surface-variant'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span
          className={`material-symbols-outlined text-[18px] text-light-on-surface-variant shrink-0 transition-transform duration-150 ${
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
                    autoFocus
                    className="w-full h-8 pr-8 pl-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm focus:outline-none focus:border-light-primary"
                  />
                </div>
              </div>
            )}

            <div className="overflow-y-auto flex-1 p-1">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-body-sm text-light-on-surface-variant">
                  لا توجد نتائج مطابقة
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={`${opt.value}-${opt.label}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full text-right px-3 py-2 rounded-sm flex items-center justify-between gap-2 text-body-md transition-colors ${
                        opt.disabled
                          ? 'bg-light-surface-container-high/85 text-light-on-surface-variant opacity-80 cursor-not-allowed border border-light-outline-variant/40 my-0.5'
                          : isSelected
                            ? 'bg-light-primary/12 text-light-primary font-label'
                            : 'text-light-on-surface hover:bg-light-surface-container-low'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <span
                          className={`block truncate ${
                            opt.disabled ? 'text-light-on-surface-variant line-through decoration-light-outline-variant' : ''
                          }`}
                        >
                          {opt.label}
                        </span>
                        {opt.subLabel && (
                          <span
                            className={`block text-body-sm truncate ${
                              opt.disabled
                                ? 'text-light-on-surface-variant font-medium'
                                : 'text-light-on-surface-variant'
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
