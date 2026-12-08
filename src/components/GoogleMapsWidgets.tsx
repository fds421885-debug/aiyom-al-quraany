/// <reference types="google.maps" />
import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MosqueRecord, QuranDayScheduleRecord, TransportBusRecord } from '../types';

export const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
export const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
export const DEFAULT_RIYADH_CENTER = { lat: 24.7136, lng: 46.6753 };

export function dispatchGmpQuotaIfNeeded(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
      ? err
      : JSON.stringify(err ?? '');
  if (
    /429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|QuotaExceededError|OverQuotaMapError|QUOTA/i.test(text)
  ) {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', {
        detail: { reason: 'api_error', message: text },
      })
    );
    return true;
  }
  return false;
}

export const MapsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (!GOOGLE_MAPS_API_KEY) {
    return <>{children}</>;
  }
  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="ar" region="SA">
      {children}
    </APIProvider>
  );
};

interface LocationResult {
  lat: number;
  lng: number;
  address?: string;
  label?: string;
}

interface MosqueLocationPickerInnerProps {
  lat: number | null;
  lng: number | null;
  address: string;
  onSelect: (loc: LocationResult) => void;
}

const MosqueLocationPickerInner: React.FC<MosqueLocationPickerInnerProps> = ({
  lat,
  lng,
  address,
  onSelect,
}) => {
  const map = useMap('mosque-picker-map');
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(false);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!placesLib || !searchContainerRef.current) return;
    const container = searchContainerRef.current;
    container.innerHTML = '';

    let cancelled = false;
    try {
      const autocompleteEl = new placesLib.PlaceAutocompleteElement({
        includedRegionCodes: ['sa'],
      });
      autocompleteEl.setAttribute(
        'internal-usage-attribution-ids',
        'gmp_mcp_codeassist_v1_aistudio'
      );
      autocompleteEl.setAttribute('placeholder', 'ابحث عن اسم المسجد أو الحي أو معلم قريب...');
      autocompleteEl.style.width = '100%';

      const handlePlaceSelect = async (evt: Event) => {
        if (cancelled) return;
        const customEvt = evt as unknown as {
          placePrediction?: {
            toPlace: () => google.maps.places.Place;
          };
        };
        const prediction = customEvt.placePrediction;
        if (!prediction) return;
        try {
          const place = prediction.toPlace();
          await place.fetchFields({
            fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
          });
          if (cancelled) return;
          const loc = place.location;
          if (loc) {
            const nextLat = loc.lat();
            const nextLng = loc.lng();
            const resolvedAddr = place.formattedAddress || place.displayName || '';
            onSelectRef.current({
              lat: nextLat,
              lng: nextLng,
              address: resolvedAddr,
              label: place.displayName || resolvedAddr,
            });
            if (map) {
              if (place.viewport) {
                map.fitBounds(place.viewport);
              } else {
                map.panTo({ lat: nextLat, lng: nextLng });
                map.setZoom(16);
              }
            }
            setGeoError('');
          }
        } catch (err) {
          dispatchGmpQuotaIfNeeded(err);
          setGeoError('تعذر جلب تفاصيل الموقع المختار من خرائط Google.');
        }
      };

      autocompleteEl.addEventListener('gmp-select', handlePlaceSelect);
      container.appendChild(autocompleteEl);

      return () => {
        cancelled = true;
        autocompleteEl.removeEventListener('gmp-select', handlePlaceSelect);
        container.innerHTML = '';
      };
    } catch (err) {
      dispatchGmpQuotaIfNeeded(err);
      return undefined;
    }
  }, [placesLib, map]);

  const reverseGeocodeCoords = async (targetLat: number, targetLng: number) => {
    if (!geocodingLib) {
      onSelectRef.current({ lat: targetLat, lng: targetLng });
      return;
    }
    try {
      const geocoder = new geocodingLib.Geocoder();
      const response = await geocoder.geocode({
        location: { lat: targetLat, lng: targetLng },
        language: 'ar',
      });
      const formatted = response.results?.[0]?.formatted_address || '';
      onSelectRef.current({
        lat: targetLat,
        lng: targetLng,
        address: formatted,
      });
    } catch (err) {
      dispatchGmpQuotaIfNeeded(err);
      onSelectRef.current({ lat: targetLat, lng: targetLng });
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGeoError('المتصفح لا يدعم تحديد الموقع الجغرافي الحالي.');
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        if (map) {
          map.panTo({ lat: nextLat, lng: nextLng });
          map.setZoom(16);
        }
        await reverseGeocodeCoords(nextLat, nextLng);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setGeoError('تعذر الوصول لموقعك الحالي. يمكنك البحث بالاسم أو النقر على الخريطة مباشرة.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const center =
    lat !== null && lng !== null
      ? { lat, lng }
      : DEFAULT_RIYADH_CENTER;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div
          ref={searchContainerRef}
          className="flex-1 min-w-[210px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden"
        />
        <button
          type="button"
          disabled={locating}
          onClick={handleUseCurrentLocation}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 disabled:opacity-60 shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">my_location</span>
          <span>{locating ? 'جاري التحديد...' : 'تحديد موقعي الآن'}</span>
        </button>
      </div>

      {geoError && <p className="text-body-sm text-light-error">{geoError}</p>}

      <div className="rounded overflow-hidden border border-light-outline-variant">
        <GoogleMap
          id="mosque-picker-map"
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
          defaultCenter={center}
          defaultZoom={lat !== null && lng !== null ? 15 : 11}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          style={{ width: '100%', height: '260px' }}
          onClick={(evt) => {
            const clicked = evt.detail?.latLng;
            if (!clicked) return;
            const nextLat = Number(clicked.lat.toFixed(6));
            const nextLng = Number(clicked.lng.toFixed(6));
            reverseGeocodeCoords(nextLat, nextLng);
          }}
        >
          {lat !== null && lng !== null && (
            <>
              <AdvancedMarker
                ref={markerRef}
                position={{ lat, lng }}
                title="موقع المسجد المحدد"
                onClick={() => setInfoOpen((v) => !v)}
              >
                <Pin background="#004352" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
              </AdvancedMarker>
              {infoOpen && (
                <InfoWindow anchor={marker} onCloseClick={() => setInfoOpen(false)}>
                  <div className="text-right text-body-sm p-1 max-w-[220px]">
                    <strong className="block text-light-primary">موقع المسجد المحدد</strong>
                    <span>{address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}</span>
                  </div>
                </InfoWindow>
              )}
            </>
          )}
        </GoogleMap>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-light-on-surface-variant bg-light-surface-container-low px-3 py-2 rounded">
        <span className="truncate">
          {address ? `العنوان: ${address}` : 'انقر على الخريطة أو ابحث لتثبيت موقع المسجد بدقة'}
        </span>
        <span className="font-mono tabular-nums shrink-0" dir="ltr">
          {lat !== null && lng !== null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'غير محدد'}
        </span>
      </div>
    </div>
  );
};

export const MosqueLocationPickerMap: React.FC<{
  lat: number | null;
  lng: number | null;
  address: string;
  onSelect: (loc: LocationResult) => void;
}> = (props) => {
  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="p-3 rounded border border-warning/40 bg-warning-container text-on-warning-container text-body-sm">
        مفتاح خرائط Google غير مضبوط في البيئة الحالية (`VITE_GOOGLE_MAPS_API_KEY`).
      </div>
    );
  }
  return (
    <MapsProvider>
      <MosqueLocationPickerInner {...props} />
    </MapsProvider>
  );
};

interface RouteSummary {
  durationMinutes: number;
  distanceKm: string;
  trafficNote: string;
}

interface LiveRouteCanvasProps {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  originTitle: string;
  destTitle: string;
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string) => void;
}

const LiveRouteCanvas: React.FC<LiveRouteCanvasProps> = ({
  originLat,
  originLng,
  destLat,
  destLng,
  originTitle,
  destTitle,
  onRouteComputed,
}) => {
  const map = useMap('bus-live-route-map');
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const inFlightRef = useRef(false);
  const lastFetchedKeyRef = useRef('');
  const onRouteRef = useRef(onRouteComputed);
  onRouteRef.current = onRouteComputed;

  const [originMarkerRef, originMarker] = useAdvancedMarkerRef();
  const [destMarkerRef, destMarker] = useAdvancedMarkerRef();
  const [openPin, setOpenPin] = useState<'origin' | 'dest' | null>(null);

  useEffect(() => {
    if (!routesLib || !map) return;

    const reqKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(
      5
    )},${destLng.toFixed(5)}`;
    if (inFlightRef.current || lastFetchedKeyRef.current === reqKey) {
      return;
    }

    inFlightRef.current = true;
    lastFetchedKeyRef.current = reqKey;
    let cancelled = false;

    const runCompute = async () => {
      try {
        const result = await routesLib.Route.computeRoutes({
          origin: { lat: originLat, lng: originLng },
          destination: { lat: destLat, lng: destLng },
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        });

        if (cancelled) return;

        for (const p of polylinesRef.current) {
          p.setMap(null);
        }
        polylinesRef.current = [];

        const primaryRoute = result.routes?.[0];
        if (!primaryRoute) {
          onRouteRef.current(null, 'لم يتم العثور على مسار مروري متاح بين الموقعين.');
          return;
        }

        const created = primaryRoute.createPolylines();
        created.forEach((poly: google.maps.Polyline) => {
          poly.setOptions({
            strokeColor: '#004352',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          poly.setMap(map);
        });
        polylinesRef.current = created;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const durationMs = primaryRoute.durationMillis ?? 0;
        const durationMinutes = Math.max(1, Math.round(durationMs / 60000));
        const distanceMeters = primaryRoute.distanceMeters ?? 0;
        const distanceKm = (distanceMeters / 1000).toFixed(1);
        const avgSpeedKmh =
          durationMinutes > 0 ? (distanceMeters / 1000) / (durationMinutes / 60) : 45;
        const trafficNote =
          avgSpeedKmh < 24
            ? 'حركة المرور مزدحمة في المسار'
            : avgSpeedKmh < 40
            ? 'حركة المرور متوسطة'
            : 'الطريق سالك';

        onRouteRef.current({ durationMinutes, distanceKm, trafficNote }, '');
      } catch (err) {
        if (cancelled) return;
        dispatchGmpQuotaIfNeeded(err);
        onRouteRef.current(null, 'تعذر احتساب المسار والزمن المتوقع من خرائط Google حالياً.');
      } finally {
        inFlightRef.current = false;
      }
    };

    runCompute();

    return () => {
      cancelled = true;
      for (const p of polylinesRef.current) {
        p.setMap(null);
      }
      polylinesRef.current = [];
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng]);

  const midpoint = {
    lat: (originLat + destLat) / 2,
    lng: (originLng + destLng) / 2,
  };

  return (
    <GoogleMap
      id="bus-live-route-map"
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
      defaultCenter={midpoint}
      defaultZoom={12}
      gestureHandling="greedy"
      streetViewControl={false}
      style={{ width: '100%', height: '340px' }}
    >
      <AdvancedMarker
        ref={originMarkerRef}
        position={{ lat: originLat, lng: originLng }}
        title={originTitle}
        onClick={() => setOpenPin(openPin === 'origin' ? null : 'origin')}
      >
        <Pin background="#0F5C6E" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
      </AdvancedMarker>
      {openPin === 'origin' && (
        <InfoWindow anchor={originMarker} onCloseClick={() => setOpenPin(null)}>
          <div className="text-right text-body-sm p-1">
            <strong className="block text-light-primary">نقطة انطلاق الباص</strong>
            <span>{originTitle}</span>
          </div>
        </InfoWindow>
      )}

      <AdvancedMarker
        ref={destMarkerRef}
        position={{ lat: destLat, lng: destLng }}
        title={destTitle}
        onClick={() => setOpenPin(openPin === 'dest' ? null : 'dest')}
      >
        <Pin background="#136F4A" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
      </AdvancedMarker>
      {openPin === 'dest' && (
        <InfoWindow anchor={destMarker} onCloseClick={() => setOpenPin(null)}>
          <div className="text-right text-body-sm p-1">
            <strong className="block text-success">المسجد المستضيف لليوم القرآني</strong>
            <span>{destTitle}</span>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const LiveBusRouteMapModal: React.FC<{
  bus: TransportBusRecord | null;
  mosques: MosqueRecord[];
  schedule: QuranDayScheduleRecord | null;
  onClose: () => void;
}> = ({ bus, mosques, schedule, onClose }) => {
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState('');

  useEffect(() => {
    setSummary(null);
    setRouteError('');
  }, [bus?.id]);

  if (!bus) return null;

  const originMosque = bus.mosqueId ? mosques.find((m) => m.id === bus.mosqueId) || null : null;
  const hostMosque =
    (schedule?.hostMosqueId && mosques.find((m) => m.id === schedule.hostMosqueId)) ||
    mosques.find((m) => m.mosqueType === 'مسجد رئيسي') ||
    mosques[0] ||
    null;

  const originLat = bus.currentLat ?? originMosque?.latitude ?? null;
  const originLng = bus.currentLng ?? originMosque?.longitude ?? null;
  const destLat = hostMosque?.latitude ?? null;
  const destLng = hostMosque?.longitude ?? null;

  const minsToStart = schedule
    ? Math.round((new Date(schedule.startsAt).getTime() - Date.now()) / 60000)
    : null;
  const lateWarning =
    summary && minsToStart !== null && minsToStart > 0 && summary.durationMinutes > minsToStart;
  const alreadyLate =
    summary &&
    minsToStart !== null &&
    minsToStart <= 0 &&
    bus.status !== 'وصل للمقر';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
    >
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-5 sm:p-6 flex flex-col gap-4 shadow-md max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <div>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              متابعة رحلة الباص: {bus.name}
            </h2>
            <span className="text-body-sm text-light-on-surface-variant">
              السائق: {bus.driverName} • الحالة الحالية: {bus.status}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-light-on-surface-variant"
            aria-label="إغلاق"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm">
          <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
            <span className="text-light-on-surface-variant block">نقطة الانطلاق</span>
            <strong className="text-light-primary">
              {originMosque?.name || 'موقع الباص المسجل'}
            </strong>
          </div>
          <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
            <span className="text-light-on-surface-variant block">الوجهة (المسجد المستضيف)</span>
            <strong className="text-success">
              {hostMosque?.name || 'غير محدد بعد'}
            </strong>
          </div>
        </div>

        {!GOOGLE_MAPS_API_KEY ? (
          <div className="p-4 rounded border border-warning/40 bg-warning-container text-on-warning-container text-body-md">
            مفتاح خرائط Google غير مفعّل لعرض الخريطة الحية.
          </div>
        ) : originLat === null || originLng === null || destLat === null || destLng === null ? (
          <div className="p-5 rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-2 text-body-md">
            <div className="flex items-center gap-2 text-warning font-label">
              <span className="material-symbols-outlined text-[20px]">location_off</span>
              <span>تعذر رسم المسار لعدم تحديد إحداثيات الخريطة بعد</span>
            </div>
            <p className="text-body-sm text-light-on-surface-variant">
              يرجى التأكد من تحديد موقع «{originMosque?.name || 'مسجد الباص'}» وموقع «
              {hostMosque?.name || 'المسجد المستضيف'}» عبر خرائط Google من قسم المساجد ثم اختيار
              المسجد المستضيف في قسم اليوم القرآني.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded overflow-hidden border border-light-outline-variant">
              <MapsProvider>
                <LiveRouteCanvas
                  originLat={originLat}
                  originLng={originLng}
                  destLat={destLat}
                  destLng={destLng}
                  originTitle={originMosque?.name || bus.name}
                  destTitle={hostMosque?.name || 'المقر المستضيف'}
                  onRouteComputed={(res, err) => {
                    setSummary(res);
                    setRouteError(err);
                  }}
                />
              </MapsProvider>
            </div>

            {routeError ? (
              <div className="p-3 rounded bg-light-error-container text-light-on-error-container text-body-sm">
                {routeError}
              </div>
            ) : summary ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded bg-info-container text-on-info-container">
                  <span className="text-body-sm block">الوقت المتوقع للوصول</span>
                  <strong className="font-headline text-title-md tabular-nums">
                    {summary.durationMinutes} دقيقة
                  </strong>
                </div>
                <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                  <span className="text-body-sm text-light-on-surface-variant block">المسافة</span>
                  <strong className="font-headline text-title-md tabular-nums">
                    {summary.distanceKm} كم
                  </strong>
                </div>
                <div className="p-3 rounded bg-success-container text-on-success-container">
                  <span className="text-body-sm block">حالة الطريق</span>
                  <strong className="font-label text-label-md">{summary.trafficNote}</strong>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded bg-light-surface-container-low text-body-sm text-light-on-surface-variant">
                جارٍ حساب المسار المروري وزمن الوصول المتوقع...
              </div>
            )}

            {(lateWarning || alreadyLate) && (
              <div className="p-3.5 rounded bg-warning-container text-on-warning-container border border-warning/30 flex items-center gap-2.5 text-body-md">
                <span className="material-symbols-outlined text-[22px] shrink-0">warning</span>
                <span>
                  {lateWarning
                    ? `تنبيه تأخر متوقع: زمن الوصول (${summary?.durationMinutes} د) يتجاوز الوقت المتبقي على بدء اليوم القرآني (${minsToStart} د).`
                    : 'تنبيه: بدأ وقت اليوم القرآني ولم يصل الباص إلى المقر بعد — يُوصى بمتابعة السائق.'}
                </span>
              </div>
            )}
          </>
        )}

        <div className="flex justify-end pt-2 border-t border-light-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};

interface GenericTripCanvasProps {
  mapIdKey: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  originTitle: string;
  destTitle: string;
  liveGpsCoords?: { lat: number; lng: number } | null;
  height?: string;
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string) => void;
}

const GenericTripCanvas: React.FC<GenericTripCanvasProps> = ({
  mapIdKey,
  originLat,
  originLng,
  destLat,
  destLng,
  originTitle,
  destTitle,
  liveGpsCoords,
  height = '300px',
  onRouteComputed,
}) => {
  const map = useMap(mapIdKey);
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const inFlightRef = useRef(false);
  const lastFetchedKeyRef = useRef('');
  const onRouteRef = useRef(onRouteComputed);
  onRouteRef.current = onRouteComputed;

  const [originMarkerRef, originMarker] = useAdvancedMarkerRef();
  const [destMarkerRef, destMarker] = useAdvancedMarkerRef();
  const [gpsMarkerRef, gpsMarker] = useAdvancedMarkerRef();
  const [openPin, setOpenPin] = useState<'origin' | 'dest' | 'gps' | null>(null);

  const effectiveOriginLat = liveGpsCoords?.lat ?? originLat;
  const effectiveOriginLng = liveGpsCoords?.lng ?? originLng;
  const originKey = `${effectiveOriginLat.toFixed(4)},${effectiveOriginLng.toFixed(4)}`;
  const destKey = `${destLat.toFixed(4)},${destLng.toFixed(4)}`;

  useEffect(() => {
    if (!routesLib || !map) return;
    const reqKey = `${originKey}->${destKey}`;
    if (inFlightRef.current || lastFetchedKeyRef.current === reqKey) return;

    inFlightRef.current = true;
    lastFetchedKeyRef.current = reqKey;
    let cancelled = false;

    const runCompute = async () => {
      try {
        const result = await routesLib.Route.computeRoutes({
          origin: { lat: effectiveOriginLat, lng: effectiveOriginLng },
          destination: { lat: destLat, lng: destLng },
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        });
        if (cancelled) return;

        for (const p of polylinesRef.current) p.setMap(null);
        polylinesRef.current = [];

        const primaryRoute = result.routes?.[0];
        if (!primaryRoute) {
          onRouteRef.current(null, 'تعذر العثور على مسار مروري متاح بين النقطتين.');
          return;
        }

        const created = primaryRoute.createPolylines();
        created.forEach((poly: google.maps.Polyline) => {
          poly.setOptions({
            strokeColor: '#004352',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          poly.setMap(map);
        });
        polylinesRef.current = created;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const durationMs = primaryRoute.durationMillis ?? 0;
        const durationMinutes = Math.max(1, Math.round(durationMs / 60000));
        const distanceMeters = primaryRoute.distanceMeters ?? 0;
        const distanceKm = (distanceMeters / 1000).toFixed(1);
        const avgSpeedKmh =
          durationMinutes > 0 ? (distanceMeters / 1000) / (durationMinutes / 60) : 45;
        const trafficNote =
          avgSpeedKmh < 24
            ? 'حركة المرور مزدحمة'
            : avgSpeedKmh < 40
            ? 'حركة المرور متوسطة'
            : 'الطريق سالك';

        onRouteRef.current({ durationMinutes, distanceKm, trafficNote }, '');
      } catch (err) {
        if (cancelled) return;
        dispatchGmpQuotaIfNeeded(err);
        onRouteRef.current(null, 'تعذر احتساب المسار والزمن المتوقع من خرائط Google.');
      } finally {
        inFlightRef.current = false;
      }
    };

    runCompute();
    return () => {
      cancelled = true;
      for (const p of polylinesRef.current) p.setMap(null);
      polylinesRef.current = [];
    };
  }, [routesLib, map, originKey, destKey, effectiveOriginLat, effectiveOriginLng, destLat, destLng]);

  const midpoint = {
    lat: (effectiveOriginLat + destLat) / 2,
    lng: (effectiveOriginLng + destLng) / 2,
  };

  return (
    <GoogleMap
      id={mapIdKey}
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
      defaultCenter={midpoint}
      defaultZoom={12}
      gestureHandling="greedy"
      streetViewControl={false}
      style={{ width: '100%', height }}
    >
      <AdvancedMarker
        ref={originMarkerRef}
        position={{ lat: originLat, lng: originLng }}
        title={originTitle}
        onClick={() => setOpenPin(openPin === 'origin' ? null : 'origin')}
      >
        <Pin background="#0F5C6E" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
      </AdvancedMarker>
      {openPin === 'origin' && (
        <InfoWindow anchor={originMarker} onCloseClick={() => setOpenPin(null)}>
          <div className="text-right text-body-sm p-1">
            <strong className="block text-light-primary">{originTitle}</strong>
          </div>
        </InfoWindow>
      )}

      {liveGpsCoords && (
        <>
          <AdvancedMarker
            ref={gpsMarkerRef}
            position={liveGpsCoords}
            title="الموقع المباشر الآن"
            onClick={() => setOpenPin(openPin === 'gps' ? null : 'gps')}
          >
            <Pin background="#C46B00" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
          </AdvancedMarker>
          {openPin === 'gps' && (
            <InfoWindow anchor={gpsMarker} onCloseClick={() => setOpenPin(null)}>
              <div className="text-right text-body-sm p-1">
                <strong className="block text-warning">الموقع الحي المباشر (GPS)</strong>
              </div>
            </InfoWindow>
          )}
        </>
      )}

      <AdvancedMarker
        ref={destMarkerRef}
        position={{ lat: destLat, lng: destLng }}
        title={destTitle}
        onClick={() => setOpenPin(openPin === 'dest' ? null : 'dest')}
      >
        <Pin background="#136F4A" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
      </AdvancedMarker>
      {openPin === 'dest' && (
        <InfoWindow anchor={destMarker} onCloseClick={() => setOpenPin(null)}>
          <div className="text-right text-body-sm p-1">
            <strong className="block text-success">{destTitle}</strong>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export interface LiveTripNavigationCardProps {
  mapElementId?: string;
  originLat?: number | null;
  originLng?: number | null;
  originTitle: string;
  destLat?: number | null;
  destLng?: number | null;
  destTitle: string;
  liveGpsCoords?: { lat: number; lng: number } | null;
  language?: string;
  height?: string;
  labels?: {
    duration?: string;
    distance?: string;
    traffic?: string;
    missingCoords?: string;
    computing?: string;
    openExternal?: string;
  };
  onStartTrip?: () => void;
  onArriveTrip?: () => void;
  actionLabels?: {
    start?: string;
    arrive?: string;
  };
  busy?: boolean;
  tripStarted?: boolean;
  tripArrived?: boolean;
}

export const LiveTripNavigationCard: React.FC<LiveTripNavigationCardProps> = ({
  mapElementId = 'live-trip-nav-map',
  originLat,
  originLng,
  originTitle,
  destLat,
  destLng,
  destTitle,
  liveGpsCoords,
  language = 'ar',
  height = '300px',
  labels,
  onStartTrip,
  onArriveTrip,
  actionLabels,
  busy = false,
  tripStarted = false,
  tripArrived = false,
}) => {
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState('');

  const effectiveOrigLat = liveGpsCoords?.lat ?? originLat ?? DEFAULT_RIYADH_CENTER.lat;
  const effectiveOrigLng = liveGpsCoords?.lng ?? originLng ?? DEFAULT_RIYADH_CENTER.lng;
  const hasOrigin =
    liveGpsCoords != null || (originLat != null && originLng != null);
  const hasDest = destLat != null && destLng != null;

  const googleMapsDirUrl = hasDest
    ? `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}${
        hasOrigin ? `&origin=${effectiveOrigLat},${effectiveOrigLng}` : ''
      }&travelmode=driving`
    : '';

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-body-sm">
        <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
          <span className="text-light-on-surface-variant block">من</span>
          <strong className="text-light-primary">{originTitle}</strong>
        </div>
        <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
          <span className="text-light-on-surface-variant block">إلى</span>
          <strong className="text-success">{destTitle}</strong>
        </div>
      </div>

      {!GOOGLE_MAPS_API_KEY ? (
        <div className="p-3 rounded border border-warning/40 bg-warning-container text-on-warning-container text-body-sm">
          مفتاح خرائط Google غير مفعّل في البيئة الحالية (`VITE_GOOGLE_MAPS_API_KEY`).
        </div>
      ) : !hasDest ? (
        <div className="p-4 rounded border border-light-outline-variant bg-light-surface-container-low flex items-center gap-2 text-body-sm text-warning">
          <span className="material-symbols-outlined text-[20px]">location_off</span>
          <span>
            {labels?.missingCoords ||
              'لم يتم تثبيت إحداثيات الوجهة على الخريطة من إعدادات المسجد بعد.'}
          </span>
        </div>
      ) : (
        <>
          <div className="rounded overflow-hidden border border-light-outline-variant">
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language={language} region="SA">
              <GenericTripCanvas
                mapIdKey={mapElementId}
                originLat={hasOrigin ? effectiveOrigLat : destLat!}
                originLng={hasOrigin ? effectiveOrigLng : destLng!}
                destLat={destLat!}
                destLng={destLng!}
                originTitle={originTitle}
                destTitle={destTitle}
                liveGpsCoords={liveGpsCoords}
                height={height}
                onRouteComputed={(res, err) => {
                  setSummary(res);
                  setRouteError(err);
                }}
              />
            </APIProvider>
          </div>

          {routeError ? (
            <div className="p-3 rounded bg-light-error-container text-light-on-error-container text-body-sm">
              {routeError}
            </div>
          ) : summary ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded bg-info-container text-on-info-container">
                <span className="text-body-sm block">
                  {labels?.duration || 'الزمن المتوقع للوصول'}
                </span>
                <strong className="font-headline text-title-md tabular-nums">
                  {summary.durationMinutes} دقيقة
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-body-sm text-light-on-surface-variant block">
                  {labels?.distance || 'المسافة المتبقية'}
                </span>
                <strong className="font-headline text-title-md tabular-nums">
                  {summary.distanceKm} كم
                </strong>
              </div>
              <div className="p-3 rounded bg-success-container text-on-success-container">
                <span className="text-body-sm block">
                  {labels?.traffic || 'حالة المسار'}
                </span>
                <strong className="font-label text-label-md">{summary.trafficNote}</strong>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded bg-light-surface-container-low text-body-sm text-light-on-surface-variant">
              {labels?.computing || 'جارٍ رسم المسار المروري المباشر...'}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {googleMapsDirUrl && (
              <a
                href={googleMapsDirUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-primary font-label text-label-md hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[18px]">directions</span>
                <span>{labels?.openExternal || 'فتح الملاحة في خرائط Google'}</span>
              </a>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {onStartTrip && (
                <button
                  type="button"
                  disabled={busy || tripStarted || tripArrived}
                  onClick={onStartTrip}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                  <span>{actionLabels?.start || 'انطلق'}</span>
                </button>
              )}
              {onArriveTrip && (
                <button
                  type="button"
                  disabled={busy || tripArrived}
                  onClick={onArriveTrip}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  <span>{actionLabels?.arrive || 'تم الوصول'}</span>
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

