import React, { useEffect, useMemo, useState } from 'react';
import {
  WORLD_COUNTRIES,
  detectPhoneParts,
  getCountryByIso,
  toLatinDigits,
} from '../utils/phoneUtils';
import { AppSelect, AppSelectOption } from './AppSelect';

interface PhoneInputProps {
  value: string;
  onChange: (normalizedE164: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  defaultCountryIso?: string;
  'aria-label'?: string;
}

export const PhoneInput: React.FC<PhoneInputProps> = ({
  value,
  onChange,
  placeholder = '05XXXXXXXX',
  required = false,
  disabled = false,
  id,
  className = '',
  defaultCountryIso = 'SA',
  'aria-label': ariaLabel,
}) => {
  const initialParts = useMemo(
    () => detectPhoneParts(value, defaultCountryIso, { autoDetectCountry: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [selectedIso, setSelectedIso] = useState<string>(initialParts.country.iso);
  const [draftInput, setDraftInput] = useState<string>(initialParts.nationalDigits);
  const selectedIsoRef = React.useRef<string>(initialParts.country.iso);
  const manualCountryLockRef = React.useRef<boolean>(false);
  const lastEmittedRef = React.useRef<string>(value || '');

  selectedIsoRef.current = selectedIso;

  // Sync external programmatic value changes (reset form, open edit modal, load legacy unprefixed numbers)
  useEffect(() => {
    const cleanVal = (value || '').trim();
    if (cleanVal === lastEmittedRef.current) return;
    lastEmittedRef.current = cleanVal;

    if (!cleanVal) {
      setDraftInput('');
      manualCountryLockRef.current = false;
      setSelectedIso(defaultCountryIso);
      return;
    }

    const parsed = detectPhoneParts(cleanVal, selectedIsoRef.current, { autoDetectCountry: true });
    manualCountryLockRef.current = false;
    setSelectedIso(parsed.country.iso);
    setDraftInput(parsed.nationalDigits);

    if (parsed.e164 && parsed.e164 !== cleanVal) {
      lastEmittedRef.current = parsed.e164;
      onChange(parsed.e164);
    }
  }, [value, defaultCountryIso, onChange]);

  const countryOptions: AppSelectOption[] = useMemo(
    () =>
      WORLD_COUNTRIES.map((c) => ({
        value: c.iso,
        label: `+${c.dialCode}`,
        subLabel: `${c.nameAr} (${c.nameEn})`,
      })),
    []
  );

  const selectedCountry = useMemo(() => getCountryByIso(selectedIso), [selectedIso]);

  const emitValue = (nextVal: string) => {
    lastEmittedRef.current = nextVal.trim();
    onChange(nextVal);
  };

  const handleCountryChange = (nextIso: string) => {
    manualCountryLockRef.current = true;
    setSelectedIso(nextIso);
    const nextCountry = getCountryByIso(nextIso);
    const cleanDigits = toLatinDigits(draftInput).replace(/\D/g, '');
    if (!cleanDigits) {
      emitValue('');
      return;
    }
    const national =
      nextCountry.hasTrunkZero !== false && cleanDigits.startsWith('0')
        ? cleanDigits.slice(1)
        : cleanDigits;
    emitValue(national ? `+${nextCountry.dialCode}${national}` : '');
  };

  const handleTextChange = (rawText: string) => {
    const latin = toLatinDigits(rawText);
    const trimmed = latin.replace(/[^\d+]/g, '');

    if (!trimmed) {
      manualCountryLockRef.current = false;
      setDraftInput('');
      emitValue('');
      return;
    }

    // Explicit international paste/input (+... or 00...)
    if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
      manualCountryLockRef.current = false;
      const detected = detectPhoneParts(trimmed, selectedIso, { autoDetectCountry: true });
      setSelectedIso(detected.country.iso);
      setDraftInput(detected.nationalDigits || trimmed);
      emitValue(detected.e164);
      return;
    }

    const digitsOnly = trimmed.replace(/\D/g, '');
    const allowAuto = !manualCountryLockRef.current && digitsOnly.length >= 8;
    const detected = detectPhoneParts(digitsOnly, selectedIso, { autoDetectCountry: allowAuto });
    if (allowAuto && detected.country.iso !== selectedIso) {
      setSelectedIso(detected.country.iso);
    }
    setDraftInput(digitsOnly);
    emitValue(detected.e164);
  };

  const handleBlur = () => {
    if (!draftInput.trim()) return;
    const detected = detectPhoneParts(draftInput, selectedIso, {
      autoDetectCountry: !manualCountryLockRef.current,
    });
    if (!manualCountryLockRef.current) {
      setSelectedIso(detected.country.iso);
    }
    if (detected.nationalDigits) {
      setDraftInput(detected.nationalDigits);
    }
    if (detected.e164) {
      emitValue(detected.e164);
    }
  };

  return (
    <div dir="ltr" className={`@container flex items-stretch gap-1.5 w-full min-w-0 max-w-full ${className}`}>
      <div className="w-[82px] sm:w-[88px] shrink-0">
        <AppSelect
          value={selectedIso}
          onChange={handleCountryChange}
          options={countryOptions}
          searchable
          searchPlaceholder="ابحث عن الدولة أو الرمز..."
          disabled={disabled}
          aria-label="رمز الدولة"
          className="h-11 min-h-[44px] font-mono text-label-md tabular-nums px-2 gap-1"
        />
      </div>
      <div className="relative flex-1 min-w-[100px]">
        <input
          id={id}
          type="tel"
          inputMode="tel"
          dir="ltr"
          required={required}
          disabled={disabled}
          value={draftInput}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          placeholder={placeholder}
          title={`${selectedCountry.nameAr} (+${selectedCountry.dialCode})`}
          aria-label={ariaLabel}
          className="w-full h-11 px-2.5 sm:px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md font-mono tabular-nums text-left focus:outline-none focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 disabled:opacity-50"
        />
      </div>
      <span
        dir="rtl"
        className="hidden @[310px]:inline-flex items-center px-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-[11px] text-light-on-surface-variant font-label shrink-0 whitespace-nowrap"
        title={`${selectedCountry.nameAr} (+${selectedCountry.dialCode})`}
      >
        {selectedCountry.nameAr}
      </span>
    </div>
  );
};
