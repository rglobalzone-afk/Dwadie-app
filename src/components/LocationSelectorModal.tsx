import { useEffect, useMemo, useState } from 'react';
import { Globe, MapPin, Navigation, Search, X, ChevronRight, ArrowLeft, Check } from 'lucide-react';
import type { LocationTree, ShopLocation } from '../types';
import bundledLocations from '../data/ghanaLocations.json';

interface Props {
  open: boolean;
  onClose: () => void;
  value: ShopLocation;
  onSelect: (loc: ShopLocation) => void;
}

// Reference coordinates strictly for nearest-town geolocation suggestion (city IDs come live from DB)
const TOWN_COORDS: Record<string, [number, number]> = {
  accra: [5.6037, -0.1870],
  tema: [5.6698, -0.0166],
  madina: [5.6736, -0.1667],
  adenta: [5.7069, -0.1592],
  kasoa: [5.5345, -0.4168],
  amasaman: [5.7024, -0.2981],
  achimota: [5.6197, -0.2314],
  lapaz: [5.6061, -0.2493],
  dansoman: [5.5416, -0.2610],
  nungua: [5.6011, -0.0771],
  teshie: [5.5836, -0.1072],
  spintex: [5.6378, -0.0977],
  dodowa: [5.8825, -0.0981],
  prampram: [5.7145, 0.1145],
  kumasi: [6.6885, -1.6244],
  obuasi: [6.2023, -1.6679],
  ejisu: [6.7167, -1.4667],
  mampong: [7.0627, -1.4001],
  konongo: [6.6167, -1.2167],
  bekwai: [6.4519, -1.5786],
  offinso: [6.9175, -1.7875],
  agogo: [6.8000, -1.0833],
  nkawie: [6.6716, -1.8195],
  'cape coast': [5.1315, -1.2795],
  winneba: [5.3511, -0.6231],
  swedru: [5.5371, -0.6998],
  mankessim: [5.2683, -1.0156],
  saltpond: [5.2091, -1.0606],
  elmina: [5.0847, -1.3509],
  'assin fosu': [5.7012, -1.2866],
  koforidua: [6.0941, -0.2591],
  nsawam: [5.8089, -0.3503],
  suhum: [6.0409, -0.4500],
  nkawkaw: [6.5512, -0.7662],
  akosombo: [6.2981, 0.0561],
  aburi: [5.8480, -0.1745],
  somanya: [6.1069, -0.0153],
  akwatia: [6.0402, -0.8088],
  'sekondi-takoradi': [4.8986, -1.7554],
  tarkwa: [5.3018, -1.9886],
  axim: [4.8667, -2.2400],
  'sefwi wiawso': [6.2158, -2.4893],
  bibiani: [6.4635, -2.3194],
  ho: [6.6101, 0.4785],
  hohoe: [7.1518, 0.4736],
  keta: [5.9179, 0.9879],
  aflao: [6.1198, 1.1901],
  kpando: [6.9954, 0.2931],
  sogakope: [6.0085, 0.5988],
  dambai: [8.0667, 0.1833],
  tamale: [9.4034, -0.8424],
  yendi: [9.4427, -0.0099],
  savelugu: [9.6244, -0.8253],
  nalerigu: [10.5284, -0.3694],
  walewale: [10.3526, -0.8012],
  damongo: [9.0846, -1.8250],
  salaga: [8.5508, -0.5188],
  bole: [9.0333, -2.4833],
  buipe: [8.7654, -1.4910],
  bolgatanga: [10.7856, -0.8514],
  navrongo: [10.8956, -1.0921],
  bawku: [11.0616, -0.2417],
  wa: [10.0601, -2.5099],
  sunyani: [7.3349, -2.3123],
  berekum: [7.4534, -2.5840],
  wenchi: [7.7392, -2.1046],
  techiman: [7.5831, -1.9391],
  kintampo: [8.0563, -1.7306],
  goaso: [6.8037, -2.5172],
  bechem: [7.0900, -2.0250],
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function LocationSelectorModal({ open, onClose, value, onSelect }: Props) {
  const [tree, setTree] = useState<LocationTree>(bundledLocations as unknown as LocationTree);
  const [query, setQuery] = useState('');
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(value.regionId);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedRegionId(value.regionId);
    setGeoMessage(null);
    let active = true;
    fetch('/api/locations/tree')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.regions?.length) {
          setTree(data);
        }
      })
      .catch(() => {
        // Keep bundled real-UUID fallback quietly
      });
    return () => {
      active = false;
    };
  }, [open, value.regionId]);

  const activeRegions = useMemo(
    () => tree.regions.filter((r) => r.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
    [tree.regions],
  );

  const activeCities = useMemo(
    () => tree.cities.filter((c) => c.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
    [tree.cities],
  );

  const cityCountByRegion = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of activeCities) m.set(c.regionId, (m.get(c.regionId) ?? 0) + 1);
    return m;
  }, [activeCities]);

  const selectedRegion = useMemo(
    () => activeRegions.find((r) => r.id === selectedRegionId) ?? null,
    [activeRegions, selectedRegionId],
  );

  const q = query.trim().toLowerCase();

  const matchingRegions = useMemo(() => {
    if (!q) return activeRegions;
    return activeRegions.filter((r) => r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q));
  }, [activeRegions, q]);

  const matchingCitiesGlobal = useMemo(() => {
    if (!q) return [];
    const regionMap = new Map(activeRegions.map((r) => [r.id, r]));
    return activeCities
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 12)
      .map((c) => ({ city: c, region: regionMap.get(c.regionId) }));
  }, [activeCities, activeRegions, q]);

  const townsInRegion = useMemo(() => {
    if (!selectedRegionId) return [];
    return activeCities.filter((c) => c.regionId === selectedRegionId);
  }, [activeCities, selectedRegionId]);

  const handleUseDeviceLocation = () => {
    if (!navigator.geolocation) {
      setGeoMessage('Location services are not available in this browser. Pick your region below.');
      return;
    }
    setGeoLoading(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        let bestCity: (typeof activeCities)[number] | null = null;
        let bestDist = Infinity;
        for (const c of activeCities) {
          const coord = TOWN_COORDS[c.name.toLowerCase()];
          if (!coord) continue;
          const d = haversineKm(latitude, longitude, coord[0], coord[1]);
          if (d < bestDist) {
            bestDist = d;
            bestCity = c;
          }
        }
        setGeoLoading(false);
        if (bestCity) {
          const reg = activeRegions.find((r) => r.id === bestCity!.regionId);
          setGeoMessage(`Nearest town found: ${bestCity.name}${reg ? `, ${reg.name}` : ''}.`);
          onSelect({
            regionId: bestCity.regionId,
            regionName: reg?.name ?? null,
            cityId: bestCity.id,
            cityName: bestCity.name,
            scope: 'location',
          });
          onClose();
        } else {
          setGeoMessage('Could not match your coordinates to a registered town yet. Choose a region below.');
        }
      },
      () => {
        setGeoLoading(false);
        setGeoMessage('Location permission denied. You can choose any region or town below.');
      },
      { timeout: 8000, maximumAge: 60000 },
    );
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07193f]/70 p-3 backdrop-blur-xs sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#07193f]/10 bg-[#07193f] px-5 py-4 text-white sm:px-6">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#f5c418]">Dwadie Ghana Locations</p>
            <h2 className="mt-0.5 font-display text-xl font-black tracking-tight sm:text-2xl">
              Where are you shopping from?
            </h2>
            <p className="mt-1 text-xs text-white/75">
              Choose a region and town to see nearby shops, or browse all of Ghana anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location picker"
            className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search + Quick Actions */}
        <div className="border-b border-[#07193f]/10 bg-[#f6f9fd] px-5 py-3 sm:px-6">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#07193f]/45" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search region or town (e.g. Kumasi, Accra, Tamale)..."
                className="w-full rounded-xl border border-[#07193f]/15 bg-white py-2.5 pl-9 pr-3 text-sm text-[#07193f] placeholder:text-[#07193f]/45 focus:border-[#07193f] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUseDeviceLocation}
                disabled={geoLoading}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#066e5e]/30 bg-white px-3 py-2.5 text-xs font-bold text-[#066e5e] transition hover:bg-[#066e5e] hover:text-white disabled:opacity-60"
              >
                <Navigation className="h-3.5 w-3.5" />
                {geoLoading ? 'Locating…' : 'Use My Location'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelect({ regionId: null, regionName: null, cityId: null, cityName: null, scope: 'all' });
                  onClose();
                }}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                  value.scope === 'all'
                    ? 'bg-[#07193f] text-white'
                    : 'border border-[#07193f]/20 bg-white text-[#07193f] hover:bg-[#07193f]/5'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                All Ghana
              </button>
            </div>
          </div>
          {geoMessage && <p className="mt-2 text-xs font-medium text-[#066e5e]">{geoMessage}</p>}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Global search town matches */}
          {q && matchingCitiesGlobal.length > 0 && (
            <div className="mb-5">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#07193f]/55">
                Matching Towns & Cities
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {matchingCitiesGlobal.map(({ city, region }) => {
                  const selected = value.scope === 'location' && value.cityId === city.id;
                  return (
                    <button
                      key={city.id}
                      type="button"
                      onClick={() => {
                        onSelect({
                          regionId: city.regionId,
                          regionName: region?.name ?? null,
                          cityId: city.id,
                          cityName: city.name,
                          scope: 'location',
                        });
                        onClose();
                      }}
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                        selected
                          ? 'border-[#07193f] bg-[#07193f] text-white'
                          : 'border-[#07193f]/12 bg-white text-[#07193f] hover:border-[#f5c418] hover:bg-[#fffbea]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <MapPin className={`h-4 w-4 ${selected ? 'text-[#f5c418]' : 'text-[#066e5e]'}`} />
                        <span>
                          <span className="block text-sm font-bold">{city.name}</span>
                          <span className={`block text-[11px] ${selected ? 'text-white/75' : 'text-[#07193f]/55'}`}>
                            {region?.name ?? 'Ghana'}
                          </span>
                        </span>
                      </span>
                      {selected ? <Check className="h-4 w-4 text-[#f5c418]" /> : <ChevronRight className="h-4 w-4 opacity-45" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Region -> Towns drilldown */}
          {!q && selectedRegion ? (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedRegionId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#07193f] hover:text-[#066e5e]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  All 16 Regions
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelect({
                      regionId: selectedRegion.id,
                      regionName: selectedRegion.name,
                      cityId: null,
                      cityName: null,
                      scope: 'location',
                    });
                    onClose();
                  }}
                  className="rounded-lg bg-[#f5c418] px-3 py-1.5 text-xs font-extrabold text-[#07193f] transition hover:bg-[#e5b610]"
                >
                  Browse all of {selectedRegion.name}
                </button>
              </div>

              <h3 className="mb-3 font-display text-lg font-black text-[#07193f]">
                {selectedRegion.name}
                <span className="ml-2 text-xs font-semibold text-[#07193f]/50">
                  {townsInRegion.length} {townsInRegion.length === 1 ? 'town' : 'towns'}
                </span>
              </h3>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {townsInRegion.map((city) => {
                  const isSelected = value.scope === 'location' && value.cityId === city.id;
                  return (
                    <button
                      key={city.id}
                      type="button"
                      onClick={() => {
                        onSelect({
                          regionId: selectedRegion.id,
                          regionName: selectedRegion.name,
                          cityId: city.id,
                          cityName: city.name,
                          scope: 'location',
                        });
                        onClose();
                      }}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition ${
                        isSelected
                          ? 'border-[#07193f] bg-[#07193f] text-white'
                          : 'border-[#07193f]/12 bg-white text-[#07193f] hover:border-[#07193f]/40 hover:bg-[#eef3fb]'
                      }`}
                    >
                      <span className="truncate">{city.name}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#f5c418]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[#07193f]/55">
                {q ? 'Matching Regions' : `All ${activeRegions.length} Regions of Ghana`}
              </p>
              {matchingRegions.length === 0 ? (
                <p className="rounded-xl bg-[#f6f9fd] p-4 text-center text-sm text-[#07193f]/65">
                  No regions or towns matched &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {matchingRegions.map((reg) => {
                    const count = cityCountByRegion.get(reg.id) ?? 0;
                    const isSelected = value.scope === 'location' && value.regionId === reg.id;
                    return (
                      <button
                        key={reg.id}
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setSelectedRegionId(reg.id);
                        }}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                          isSelected
                            ? 'border-[#07193f] bg-[#eef3fb] text-[#07193f]'
                            : 'border-[#07193f]/12 bg-white text-[#07193f] hover:border-[#f5c418] hover:bg-[#fffbea]'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-bold">{reg.name}</span>
                          <span className="block text-[11px] font-medium text-[#07193f]/55">
                            {count} {count === 1 ? 'town' : 'towns'} · {reg.code}
                          </span>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#07193f]/40" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
