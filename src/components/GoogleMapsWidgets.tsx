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

interface SearchSuggestionItem {
  id: string;
  primaryText: string;
  secondaryText: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  viewport?: google.maps.LatLngBounds | null;
  toPlace?: () => google.maps.places.Place;
}

function parseCoordsOrMapsUrl(raw: string): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;

  // Direct "lat, lng"
  const direct = text.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (direct) {
    const lat = Number(direct[1]);
    const lng = Number(direct[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return { lat, lng };
  }

  // Google Maps URL patterns: @lat,lng | ?q=lat,lng | !3dlat!4dlng | ll=lat,lng
  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return { lat, lng };
    }
  }
  return null;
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
  const searchBoxWrapperRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(false);
  const skipNextAutocompleteRef = useRef(false);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (
        searchBoxWrapperRef.current &&
        !searchBoxWrapperRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const applyLocationToMap = (
    nextLat: number,
    nextLng: number,
    resolvedAddr: string,
    label?: string,
    viewport?: google.maps.LatLngBounds | null
  ) => {
    const cleanLat = Number(nextLat.toFixed(6));
    const cleanLng = Number(nextLng.toFixed(6));
    onSelectRef.current({
      lat: cleanLat,
      lng: cleanLng,
      address: resolvedAddr,
      label: label || resolvedAddr,
    });
    if (map) {
      if (viewport) {
        map.fitBounds(viewport);
      } else {
        map.panTo({ lat: cleanLat, lng: cleanLng });
        map.setZoom(16);
      }
    }
    setGeoError('');
  };

  // Debounced live autocomplete suggestions (Places New -> Classic AutocompleteService)
  useEffect(() => {
    if (skipNextAutocompleteRef.current) {
      skipNextAutocompleteRef.current = false;
      return;
    }
    const q = searchQuery.trim();
    if (q.length < 2 || parseCoordsOrMapsUrl(q)) {
      setSuggestions([]);
      setDropdownOpen(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const found: SearchSuggestionItem[] = [];

      // 1. Try Places API (New): AutocompleteSuggestion.fetchAutocompleteSuggestions
      if (
        placesLib &&
        'AutocompleteSuggestion' in placesLib &&
        typeof placesLib.AutocompleteSuggestion?.fetchAutocompleteSuggestions === 'function'
      ) {
        try {
          const resp = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: q,
            language: 'ar',
          });
          if (!cancelled && resp.suggestions?.length) {
            for (const s of resp.suggestions) {
              const pred = s.placePrediction;
              if (!pred) continue;
              found.push({
                id: pred.placeId || pred.text?.text || `${found.length}`,
                primaryText: pred.mainText?.text || pred.text?.text || q,
                secondaryText: pred.secondaryText?.text || '',
                placeId: pred.placeId,
                toPlace: () => pred.toPlace(),
              });
            }
          }
        } catch (err) {
          dispatchGmpQuotaIfNeeded(err);
        }
      }

      // 2. Fallback to Classic Places AutocompleteService
      if (!cancelled && found.length === 0 && placesLib?.AutocompleteService) {
        try {
          const svc = new placesLib.AutocompleteService();
          const preds = await new Promise<google.maps.places.AutocompletePrediction[]>(
            (resolve) => {
              svc.getPlacePredictions(
                { input: q, language: 'ar' },
                (results, status) => {
                  if (
                    status === google.maps.places.PlacesServiceStatus.OK &&
                    results?.length
                  ) {
                    resolve(results);
                  } else {
                    resolve([]);
                  }
                }
              );
            }
          );
          if (!cancelled) {
            for (const p of preds) {
              found.push({
                id: p.place_id,
                primaryText: p.structured_formatting?.main_text || p.description,
                secondaryText: p.structured_formatting?.secondary_text || '',
                placeId: p.place_id,
              });
            }
          }
        } catch (err) {
          dispatchGmpQuotaIfNeeded(err);
        }
      }

      if (!cancelled) {
        setSuggestions(found);
        setDropdownOpen(found.length > 0);
        setSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, placesLib]);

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

  const handlePickSuggestion = async (item: SearchSuggestionItem) => {
    setDropdownOpen(false);
    skipNextAutocompleteRef.current = true;
    setSearchQuery(item.primaryText);
    setGeoError('');

    if (item.lat != null && item.lng != null) {
      applyLocationToMap(
        item.lat,
        item.lng,
        item.secondaryText ? `${item.primaryText}، ${item.secondaryText}` : item.primaryText,
        item.primaryText,
        item.viewport
      );
      return;
    }

    setSearching(true);
    try {
      if (item.toPlace) {
        const place = item.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
        if (place.location) {
          const resolvedAddr =
            place.formattedAddress || place.displayName || item.primaryText;
          applyLocationToMap(
            place.location.lat(),
            place.location.lng(),
            resolvedAddr,
            place.displayName || item.primaryText,
            place.viewport ?? null
          );
          setSearching(false);
          return;
        }
      }

      if (item.placeId && geocodingLib) {
        const geocoder = new geocodingLib.Geocoder();
        const resp = await geocoder.geocode({ placeId: item.placeId, language: 'ar' });
        const first = resp.results?.[0];
        if (first?.geometry?.location) {
          applyLocationToMap(
            first.geometry.location.lat(),
            first.geometry.location.lng(),
            first.formatted_address || item.primaryText,
            item.primaryText,
            first.geometry.viewport ?? null
          );
          setSearching(false);
          return;
        }
      }

      setGeoError('تعذر جلب إحداثيات الموقع المختار. جرب اختيار نتيجة أخرى أو النقر على الخريطة.');
    } catch (err) {
      dispatchGmpQuotaIfNeeded(err);
      setGeoError('تعذر جلب تفاصيل الموقع المختار من خرائط Google.');
    } finally {
      setSearching(false);
    }
  };

  const handleManualSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;

    setGeoError('');
    setDropdownOpen(false);

    // 1. Direct coordinates or Google Maps URL pasted by user
    const parsed = parseCoordsOrMapsUrl(q);
    if (parsed) {
      if (map) {
        map.panTo(parsed);
        map.setZoom(16);
      }
      await reverseGeocodeCoords(parsed.lat, parsed.lng);
      return;
    }

    setSearching(true);
    try {
      // 2. Try Places API (New): Place.searchByText
      if (
        placesLib &&
        'Place' in placesLib &&
        typeof placesLib.Place?.searchByText === 'function'
      ) {
        try {
          const resp = await placesLib.Place.searchByText({
            textQuery: q,
            fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
            language: 'ar',
            maxResultCount: 5,
          });
          const places = resp.places || [];
          if (places.length === 1 && places[0].location) {
            const p = places[0];
            applyLocationToMap(
              p.location!.lat(),
              p.location!.lng(),
              p.formattedAddress || p.displayName || q,
              p.displayName || q,
              p.viewport ?? null
            );
            setSearching(false);
            return;
          }
          if (places.length > 1) {
            const items: SearchSuggestionItem[] = places
              .filter((p) => p.location)
              .map((p, idx) => ({
                id: p.id || `txt-${idx}`,
                primaryText: p.displayName || p.formattedAddress || q,
                secondaryText: p.formattedAddress || '',
                lat: p.location!.lat(),
                lng: p.location!.lng(),
                viewport: p.viewport ?? null,
              }));
            if (items.length > 0) {
              setSuggestions(items);
              setDropdownOpen(true);
              setSearching(false);
              return;
            }
          }
        } catch (err) {
          dispatchGmpQuotaIfNeeded(err);
        }
      }

      // 3. Fallback to Geocoder API (works even when Places API New is disabled)
      if (geocodingLib) {
        const geocoder = new geocodingLib.Geocoder();
        const resp = await geocoder.geocode({ address: q, language: 'ar' });
        const results = resp.results || [];
        if (results.length === 1 && results[0].geometry?.location) {
          const r = results[0];
          applyLocationToMap(
            r.geometry.location.lat(),
            r.geometry.location.lng(),
            r.formatted_address || q,
            q,
            r.geometry.viewport ?? null
          );
          setSearching(false);
          return;
        }
        if (results.length > 1) {
          const items: SearchSuggestionItem[] = results.slice(0, 5).map((r, idx) => ({
            id: r.place_id || `geo-${idx}`,
            primaryText: r.formatted_address || q,
            secondaryText: '',
            lat: r.geometry.location.lat(),
            lng: r.geometry.location.lng(),
            viewport: r.geometry.viewport ?? null,
          }));
          setSuggestions(items);
          setDropdownOpen(true);
          setSearching(false);
          return;
        }
      }

      setGeoError(
        'لم يتم العثور على نتائج لهذا البحث. جرب كتابة اسم المسجد مع الحي أو المدينة، أو الصق رابط خرائط Google مباشرة.'
      );
    } catch (err) {
      dispatchGmpQuotaIfNeeded(err);
      setGeoError(
        'تعذر إتمام البحث حالياً. يمكنك لصق إحداثيات/رابط خرائط Google أو النقر مباشرة على الخريطة.'
      );
    } finally {
      setSearching(false);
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
      <div className="flex flex-wrap items-stretch gap-2">
        <div ref={searchBoxWrapperRef} className="relative flex-1 min-w-[220px]">
          <div className="flex items-center rounded-sm border border-light-outline-variant bg-light-surface-container-lowest focus-within:border-light-primary focus-within:ring-1 focus-within:ring-light-primary/30 transition-colors">
            <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant pr-2.5 shrink-0">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => {
                if (suggestions.length > 0) setDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleManualSearch();
                } else if (e.key === 'Escape') {
                  setDropdownOpen(false);
                }
              }}
              placeholder="ابحث باسم الجامع أو الحي، أو الصق رابط خرائط Google..."
              className="w-full bg-transparent px-2.5 py-2 text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSuggestions([]);
                  setDropdownOpen(false);
                  setGeoError('');
                }}
                aria-label="مسح البحث"
                className="p-1.5 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
            <button
              type="button"
              disabled={searching || !searchQuery.trim()}
              onClick={() => void handleManualSearch()}
              className="px-3 py-2 bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-50 shrink-0 rounded-l-sm transition-colors"
            >
              {searching ? 'جارٍ...' : 'بحث'}
            </button>
          </div>

          {dropdownOpen && suggestions.length > 0 && (
            <ul
              role="listbox"
              className="absolute right-0 left-0 top-full mt-1 z-40 bg-light-surface-container-lowest border border-light-outline-variant rounded-sm shadow-lg max-h-60 overflow-y-auto divide-y divide-light-outline-variant/60"
            >
              {suggestions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void handlePickSuggestion(item)}
                    className="w-full text-right px-3 py-2.5 hover:bg-light-surface-container-low flex items-start gap-2 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-primary mt-0.5 shrink-0">
                      location_on
                    </span>
                    <div className="min-w-0">
                      <span className="block font-label text-label-md text-light-on-surface truncate">
                        {item.primaryText}
                      </span>
                      {item.secondaryText && (
                        <span className="block text-body-sm text-light-on-surface-variant truncate">
                          {item.secondaryText}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          disabled={locating}
          onClick={handleUseCurrentLocation}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 disabled:opacity-60 shrink-0"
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

  const originLat = originMosque?.latitude ?? null;
  const originLng = originMosque?.longitude ?? null;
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
      className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <div>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              مسار رحلة الباص: {bus.name}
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
              {originMosque?.name || 'موقع مسجد الباص'}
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
  const [openPin, setOpenPin] = useState<'origin' | 'dest' | null>(null);

  const effectiveOriginLat = originLat;
  const effectiveOriginLng = originLng;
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
  sequentialTripControls?: boolean;
}

class MapErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch() {
    // Prevent Google Maps runtime errors from unmounting the workspace
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 rounded border border-warning/40 bg-warning-container text-on-warning-container text-body-sm">
          تعذر تحميل معاينة الخريطة حالياً — يمكنك فتح المسار مباشرة عبر زر خرائط Google.
        </div>
      );
    }
    return this.props.children;
  }
}

export const LiveTripNavigationCard: React.FC<LiveTripNavigationCardProps> = ({
  mapElementId = 'live-trip-nav-map',
  originLat,
  originLng,
  originTitle,
  destLat,
  destLng,
  destTitle,
  language = 'ar',
  height = '300px',
  labels,
  onStartTrip,
  onArriveTrip,
  actionLabels,
  busy = false,
  tripStarted = false,
  tripArrived = false,
  sequentialTripControls = false,
}) => {
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState('');

  const parsedOrigLat = originLat !== null && originLat !== undefined ? Number(originLat) : NaN;
  const parsedOrigLng = originLng !== null && originLng !== undefined ? Number(originLng) : NaN;
  const parsedDestLat = destLat !== null && destLat !== undefined ? Number(destLat) : NaN;
  const parsedDestLng = destLng !== null && destLng !== undefined ? Number(destLng) : NaN;

  const hasOrigin = Number.isFinite(parsedOrigLat) && Number.isFinite(parsedOrigLng);
  const hasDest = Number.isFinite(parsedDestLat) && Number.isFinite(parsedDestLng);
  const effectiveOrigLat = hasOrigin ? parsedOrigLat : DEFAULT_RIYADH_CENTER.lat;
  const effectiveOrigLng = hasOrigin ? parsedOrigLng : DEFAULT_RIYADH_CENTER.lng;

  const googleMapsDirUrl = hasDest
    ? `https://www.google.com/maps/dir/?api=1&destination=${parsedDestLat},${parsedDestLng}${
        hasOrigin ? `&origin=${effectiveOrigLat},${effectiveOrigLng}` : ''
      }&travelmode=driving`
    : destTitle
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destTitle)}&travelmode=driving`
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
          <MapErrorBoundary>
            <div className="rounded overflow-hidden border border-light-outline-variant">
              <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language={language} region="SA">
                <GenericTripCanvas
                  mapIdKey={mapElementId}
                  originLat={hasOrigin ? effectiveOrigLat : parsedDestLat}
                  originLng={hasOrigin ? effectiveOrigLng : parsedDestLng}
                  destLat={parsedDestLat}
                  destLng={parsedDestLng}
                  originTitle={originTitle}
                  destTitle={destTitle}
                  height={height}
                  onRouteComputed={(res, err) => {
                    setSummary(res);
                    setRouteError(err);
                  }}
                />
              </APIProvider>
            </div>
          </MapErrorBoundary>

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
        </>
      )}

      {(sequentialTripControls || (GOOGLE_MAPS_API_KEY && hasDest)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {sequentialTripControls ? (
            <>
              {tripStarted && !tripArrived && googleMapsDirUrl ? (
                <a
                  href={googleMapsDirUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-sm border border-light-primary/40 bg-info-container text-on-info-container font-label text-label-md hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[18px]">directions</span>
                  <span>{labels?.openExternal || 'فتح الملاحة في خرائط Google'}</span>
                </a>
              ) : (
                <div className="text-body-sm text-light-on-surface-variant">
                  {tripArrived
                    ? 'اكتملت الرحلة وتم تأكيد الوصول للمقر.'
                    : 'اضغط «انطلق» لفتح الملاحة على خرائط Google وتفعيل زر الوصول.'}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!tripStarted && !tripArrived && onStartTrip && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onStartTrip}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                    <span>{actionLabels?.start || 'انطلق'}</span>
                  </button>
                )}

                {tripStarted && !tripArrived && onArriveTrip && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onArriveTrip}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-90 disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px]">check_circle</span>
                    <span>{actionLabels?.arrive || 'تم الوصول'}</span>
                  </button>
                )}

                {tripArrived && (
                  <span className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-sm bg-success-container text-on-success-container font-label text-label-md border border-success/30">
                    <span className="material-symbols-outlined text-[18px]">verified</span>
                    <span>تم الوصول للمقر بنجاح</span>
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      )}
    </div>
  );
};

