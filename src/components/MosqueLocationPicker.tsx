import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';

export interface MosqueLocationValue {
  latitude: number | null;
  longitude: number | null;
  address: string;
}

interface MosqueLocationPickerProps {
  value: MosqueLocationValue;
  onChange: (next: MosqueLocationValue) => void;
  onFillLocationTextIfEmpty?: (text: string) => void;
  compact?: boolean;
}

const DEFAULT_CENTER: google.maps.LatLngLiteral = { lat: 24.7136, lng: 46.6753 };
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

function notifyGmpQuotaIfApplicable(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const upper = msg.toUpperCase();
  if (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('429') ||
    msg.includes('OverQuotaMapError')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export function parseGoogleMapsCoordinatesFromText(
  raw: string
): { lat: number; lng: number } | null {
  const clean = raw.trim();
  if (!clean) return null;

  const isValidCoord = (lat: number, lng: number) =>
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180;

  // Match !3dLAT!4dLNG (Google Maps embed / place URLs)
  const bangMatch = clean.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (bangMatch) {
    const lat = Number(bangMatch[1]);
    const lng = Number(bangMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // Match @LAT,LNG
  const atMatch = clean.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // Match ?q=LAT,LNG or query=LAT,LNG or ll=LAT,LNG
  const qMatch = clean.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
  if (qMatch) {
    const lat = Number(qMatch[1]);
    const lng = Number(qMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // Match plain "LAT, LNG"
  const plainMatch = clean.match(/^(-?\d+(?:\.\d+)?)\s*[,،\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (plainMatch) {
    const lat = Number(plainMatch[1]);
    const lng = Number(plainMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  return null;
}

function useAutocompleteSuggestions(inputString: string) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        language: 'ar',
        region: 'SA',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          notifyGmpQuotaIfApplicable(err);
          setError('تعذر جلب اقتراحات البحث الآن.');
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, retry, resetSession };
}

const MapViewportController: React.FC<{
  lat: number | null;
  lng: number | null;
  viewportSeq: number;
}> = ({ lat, lng, viewportSeq }) => {
  const map = useMap();

  useEffect(() => {
    if (!map || lat === null || lng === null) return;
    map.panTo({ lat, lng });
    const currentZoom = map.getZoom() ?? 11;
    if (currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, lat, lng, viewportSeq]);

  return null;
};

const InteractiveGoogleMapSection: React.FC<{
  value: MosqueLocationValue;
  onChange: (next: MosqueLocationValue) => void;
  onFillLocationTextIfEmpty?: (text: string) => void;
  heightClass: string;
}> = ({ value, onChange, onFillLocationTextIfEmpty, heightClass }) => {
  const placesLib = useMapsLibrary('places');
  const [searchText, setSearchText] = useState('');
  const [viewportSeq, setViewportSeq] = useState(0);
  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(searchText);

  const hasCoords = value.latitude !== null && value.longitude !== null;

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });
      const loc = place.location;
      if (loc) {
        const lat = Number(loc.lat().toFixed(6));
        const lng = Number(loc.lng().toFixed(6));
        const formatted = place.formattedAddress || place.displayName || '';
        onChange({
          latitude: lat,
          longitude: lng,
          address: formatted || value.address,
        });
        if (formatted) {
          onFillLocationTextIfEmpty?.(formatted);
        }
        setViewportSeq((s) => s + 1);
      }
      setSearchText('');
      resetSession();
    } catch (err) {
      notifyGmpQuotaIfApplicable(err);
    }
  };

  const handleMapClick = (ev: MapMouseEvent) => {
    const ll = ev.detail?.latLng;
    if (!ll) return;
    onChange({
      ...value,
      latitude: Number(ll.lat.toFixed(6)),
      longitude: Number(ll.lng.toFixed(6)),
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Places (New) Search Box */}
      <div className="relative">
        <div className="relative flex items-center">
          <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 pointer-events-none">
            search
          </span>
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="ابحث عن اسم المسجد أو الحي على خرائط جوجل..."
            className="w-full h-10 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm focus:border-light-primary focus:outline-none"
          />
          {isLoading && (
            <span className="text-[11px] text-light-on-surface-variant absolute left-3">
              جارٍ البحث...
            </span>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-1 px-3 py-1.5 rounded-sm bg-light-error-container text-light-on-error-container text-body-sm flex items-center justify-between gap-2"
          >
            <span>{error}</span>
            <button type="button" onClick={retry} className="underline font-label text-label-sm">
              إعادة المحاولة
            </button>
          </div>
        )}

        {suggestions.length > 0 && (
          <ul className="mt-1 max-h-48 overflow-y-auto rounded-sm border border-light-outline-variant bg-light-surface-container-lowest shadow-md divide-y divide-light-outline-variant z-20 relative">
            {suggestions.map((s) => {
              const pred = s.placePrediction;
              if (!pred) return null;
              return (
                <li key={pred.placeId || pred.text.text}>
                  <button
                    type="button"
                    onClick={() => void handleSelectSuggestion(s)}
                    className="w-full text-right px-3 py-2 hover:bg-light-surface-container-low text-body-sm flex items-center gap-2 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px] text-light-primary shrink-0">
                      location_on
                    </span>
                    <span className="truncate">{pred.text.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Interactive Google Map */}
      <div
        className={`w-full ${heightClass} rounded-sm overflow-hidden border border-light-outline-variant bg-light-surface-container-low relative`}
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={
            hasCoords
              ? { lat: value.latitude!, lng: value.longitude! }
              : DEFAULT_CENTER
          }
          defaultZoom={hasCoords ? 16 : 11}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={true}
          fullscreenControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={handleMapClick}
          className="w-full h-full"
        >
          <MapViewportController
            lat={value.latitude}
            lng={value.longitude}
            viewportSeq={viewportSeq}
          />
          {hasCoords && (
            <AdvancedMarker
              position={{ lat: value.latitude!, lng: value.longitude! }}
              draggable={true}
              title="موقع المسجد المحدد"
              onDragEnd={(ev) => {
                const lat = ev.latLng?.lat();
                const lng = ev.latLng?.lng();
                if (typeof lat === 'number' && typeof lng === 'number') {
                  onChange({
                    ...value,
                    latitude: Number(lat.toFixed(6)),
                    longitude: Number(lng.toFixed(6)),
                  });
                }
              }}
            >
              <Pin background="#065f46" borderColor="#022c22" glyphColor="#ffffff" scale={1.15} />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </div>
    </div>
  );
};

export const MosqueLocationPicker: React.FC<MosqueLocationPickerProps> = ({
  value,
  onChange,
  onFillLocationTextIfEmpty,
  compact = false,
}) => {
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [showManual, setShowManual] = useState(!MAPS_API_KEY);
  const [manualError, setManualError] = useState<string | null>(null);

  const hasCoords = value.latitude !== null && value.longitude !== null;

  const handleUseMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('المتصفح لا يدعم تحديد الموقع الجغرافي (GPS).');
      return;
    }
    setGpsError(null);
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        onChange({
          ...value,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        setLocatingGps(false);
        setGpsError('تعذر الوصول للموقع الحالي؛ تأكد من السماح بصلاحية الموقع.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleApplyManual = () => {
    const parsed = parseGoogleMapsCoordinatesFromText(manualInput);
    if (!parsed) {
      setManualError('يرجى لصق رابط خرائط جوجل صالح أو إحداثيات بصيغة: 24.7136, 46.6753');
      return;
    }
    setManualError(null);
    onChange({
      ...value,
      latitude: Number(parsed.lat.toFixed(6)),
      longitude: Number(parsed.lng.toFixed(6)),
    });
    setManualInput('');
  };

  const heightClass = compact ? 'h-[220px]' : 'h-[260px]';

  return (
    <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low/60 p-3.5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[19px] text-light-primary">
            pin_drop
          </span>
          <div>
            <h3 className="font-label text-label-md text-light-on-surface font-semibold">
              تحديد موقع المسجد على الخريطة
            </h3>
            <p className="text-[12px] text-light-on-surface-variant">
              ابحث عن المسجد، أو انقر مباشرة على الخريطة لوضع الدبوس، أو اسحبه للمكان الدقيق.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={locatingGps}
            onClick={handleUseMyLocation}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-primary/35 bg-light-surface-container-lowest text-light-primary font-label text-label-sm hover:bg-info-container/40 disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">my_location</span>
            <span>{locatingGps ? 'جارٍ التحديد...' : 'موقعي الحالي'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowManual((p) => !p)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-sm hover:bg-light-surface-container"
          >
            <span className="material-symbols-outlined text-[16px]">link</span>
            <span>لصق رابط / إحداثيات</span>
          </button>

          {hasCoords && (
            <button
              type="button"
              onClick={() => onChange({ ...value, latitude: null, longitude: null })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-error/30 text-light-error font-label text-label-sm hover:bg-light-error-container/30"
            >
              <span className="material-symbols-outlined text-[15px]">close</span>
              <span>مسح</span>
            </button>
          )}
        </div>
      </div>

      {gpsError && (
        <div className="px-3 py-1.5 rounded-sm bg-light-error-container text-light-on-error-container text-body-sm">
          {gpsError}
        </div>
      )}

      {showManual && (
        <div className="flex flex-col gap-1.5 bg-light-surface-container-lowest border border-light-outline-variant rounded-sm p-2.5">
          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              dir="ltr"
              placeholder="الصق رابط خرائط جوجل أو اكتب الإحداثيات مثل: 24.7136, 46.6753"
              className="flex-1 min-w-0 h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono"
            />
            <button
              type="button"
              onClick={handleApplyManual}
              className="px-3 h-9 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm shrink-0 hover:bg-light-primary-container"
            >
              تطبيق الموقع
            </button>
          </div>
          {manualError && (
            <span className="text-[12px] text-light-error">{manualError}</span>
          )}
        </div>
      )}

      {MAPS_API_KEY ? (
        <APIProvider apiKey={MAPS_API_KEY} libraries={['places', 'marker']} language="ar" region="SA">
          <InteractiveGoogleMapSection
            value={value}
            onChange={onChange}
            onFillLocationTextIfEmpty={onFillLocationTextIfEmpty}
            heightClass={heightClass}
          />
        </APIProvider>
      ) : (
        <div className="rounded-sm border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-4 text-center text-body-sm text-light-on-surface-variant">
          مفتاح الخريطة غير مفعّل في البيئة الحالية — يمكنك استخدام زر «موقعي الحالي» أو لصق رابط خرائط جوجل أعلاه لتحديد الإحداثيات بدقة.
        </div>
      )}

      {/* Selected Coordinates + Address Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
        <div className="flex items-center gap-2 text-body-sm">
          <span
            className={`px-2.5 py-1 rounded-full font-label text-label-sm ${
              hasCoords
                ? 'bg-success-container text-on-success-container'
                : 'bg-light-surface-container text-light-on-surface-variant'
            }`}
          >
            {hasCoords ? 'الموقع الجغرافي محدد' : 'لم يُحدد موقع على الخريطة بعد'}
          </span>
          {hasCoords && (
            <span dir="ltr" className="font-mono text-[12px] text-light-on-surface-variant tabular-nums">
              {value.latitude!.toFixed(5)}, {value.longitude!.toFixed(5)}
            </span>
          )}
        </div>

        <input
          type="text"
          value={value.address}
          onChange={(e) => onChange({ ...value, address: e.target.value })}
          placeholder="العنوان التفصيلي على الخريطة (اختياري)"
          className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
        />
      </div>
    </div>
  );
};
