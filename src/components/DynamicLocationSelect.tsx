import { useEffect, useState } from 'react';
import type { LocationTree } from '../types.ts';

interface Props {
  valueAreaId: string;
  onChangeArea: (areaId: string, covered: boolean, deliveryPointName?: string, deliveryCode?: string) => void;
  dark?: boolean;
}

export function DynamicLocationSelect({ valueAreaId, onChangeArea, dark = false }: Props) {
  const [tree, setTree] = useState<LocationTree | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [countryId, setCountryId] = useState('');
  const [regionId, setRegionId] = useState('');
  const [cityId, setCityId] = useState('');

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    setLoadError('');

    const loadLocations = async (attempt = 0) => {
      try {
        const r = await fetch('/api/locations/tree', {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const contentType = r.headers.get('content-type') || '';
        if (!r.ok) {
          let detail = `HTTP ${r.status}`;
          if (contentType.includes('application/json')) {
            const errBody = (await r.json().catch(() => null)) as { error?: string; code?: string } | null;
            if (errBody?.error || errBody?.code) {
              detail = `HTTP ${r.status}: ${[errBody.error, errBody.code ? `(${errBody.code})` : ''].filter(Boolean).join(' ')}`;
            }
          }
          throw new Error(detail);
        }
        if (!contentType.includes('application/json')) {
          throw new Error('Unexpected non-JSON response (preview session may need a refresh)');
        }
        const raw = (await r.json()) as Partial<LocationTree>;
        if (!active) return;
        const data: LocationTree = {
          countries: Array.isArray(raw?.countries) ? raw.countries : [],
          regions: Array.isArray(raw?.regions) ? raw.regions : [],
          cities: Array.isArray(raw?.cities) ? raw.cities : [],
          areas: Array.isArray(raw?.areas) ? raw.areas : [],
          deliveryPoints: Array.isArray(raw?.deliveryPoints) ? raw.deliveryPoints : [],
          collectionCentres: Array.isArray(raw?.collectionCentres) ? raw.collectionCentres : [],
        };
        setTree(data);
        if (valueAreaId) {
          const area = data.areas.find((a) => a.id === valueAreaId);
          if (area) {
            const city = data.cities.find((c) => c.id === area.cityId);
            const region = city ? data.regions.find((r) => r.id === city.regionId) : undefined;
            if (region) {
              setCountryId(region.countryId);
              setRegionId(region.id);
              setCityId(city!.id);
              return;
            }
          }
        }
        if (data.countries[0]) {
          const cid = data.countries[0].id;
          setCountryId(cid);
          const firstRegion = data.regions.find((r) => r.countryId === cid);
          if (firstRegion) {
            setRegionId(firstRegion.id);
            const firstCity = data.cities.find((c) => c.regionId === firstRegion.id);
            if (firstCity) {
              setCityId(firstCity.id);
            }
          }
        }
      } catch (err) {
        if (!active) return;
        if (attempt < 2) {
          retryTimer = window.setTimeout(() => {
            if (active) void loadLocations(attempt + 1);
          }, attempt === 0 ? 600 : 1500);
          return;
        }
        const detail = err instanceof Error && err.message ? err.message : 'Network error';
        setLoadError(`Could not load locations from the server (${detail}). Please retry.`);
      }
    };

    void loadLocations(0);

    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadNonce]);

  useEffect(() => {
    if (!tree || !valueAreaId) return;
    const area = tree.areas.find((a) => a.id === valueAreaId);
    if (!area) return;
    const city = tree.cities.find((c) => c.id === area.cityId);
    const region = city ? tree.regions.find((r) => r.id === city.regionId) : undefined;
    if (region && city) {
      setCountryId(region.countryId);
      setRegionId(region.id);
      setCityId(city.id);
    }
  }, [tree, valueAreaId]);

  const sortByName = <T extends { name: string }>(items: T[]): T[] =>
    [...items].sort((a, b) => a.name.localeCompare(b.name));

  const countries = tree ? sortByName(tree.countries) : [];
  const regions = tree ? sortByName(tree.regions.filter((r) => r.countryId === countryId)) : [];
  const cities = tree ? sortByName(tree.cities.filter((c) => c.regionId === regionId)) : [];
  const areas = tree ? sortByName(tree.areas.filter((a) => a.cityId === cityId)) : [];

  const selectClass = dark
    ? 'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none disabled:opacity-60'
    : 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400';

  const labelClass = dark ? 'mb-1 block text-xs font-medium text-slate-300' : 'mb-1 block text-xs font-medium text-slate-600';

  const handleAreaChange = (newAreaId: string) => {
    if (!tree) return;
    const dp = tree.deliveryPoints.find(
      (d) => d.active && (d.areaId === newAreaId || (d as unknown as { coverageAreaIds?: string[] }).coverageAreaIds?.includes(newAreaId)),
    );
    onChangeArea(newAreaId, Boolean(dp), dp?.name, dp?.deliveryCode);
  };

  const isLoading = !tree && !loadError;

  return (
    <div className="space-y-2.5">
      {loadError && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${dark ? 'border-red-900/60 bg-red-950/40 text-red-200' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span className="break-words">{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="shrink-0 rounded-md bg-[#07193f] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#102a63]"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Country</label>
          <select
            className={selectClass}
            disabled={isLoading || countries.length === 0}
            value={countryId}
            onChange={(e) => {
              if (!tree) return;
              const next = e.target.value;
              setCountryId(next);
              const nextRegions = sortByName(tree.regions.filter((x) => x.countryId === next));
              const r = nextRegions[0];
              setRegionId(r?.id ?? '');
              const nextCities = r ? sortByName(tree.cities.filter((x) => x.regionId === r.id)) : [];
              setCityId(nextCities[0]?.id ?? '');
              onChangeArea('', false);
            }}
          >
            <option value="">{isLoading ? 'Loading countries...' : 'Select country'}</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.currencyCode})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Region / State</label>
          <select
            className={selectClass}
            disabled={isLoading || regions.length === 0}
            value={regionId}
            onChange={(e) => {
              if (!tree) return;
              const next = e.target.value;
              setRegionId(next);
              const nextCities = sortByName(tree.cities.filter((x) => x.regionId === next));
              setCityId(nextCities[0]?.id ?? '');
              onChangeArea('', false);
            }}
          >
            <option value="">{isLoading ? 'Loading regions...' : 'Select region'}</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>City / District</label>
          <select
            className={selectClass}
            disabled={isLoading || cities.length === 0}
            value={cityId}
            onChange={(e) => {
              setCityId(e.target.value);
              onChangeArea('', false);
            }}
          >
            <option value="">{isLoading ? 'Loading cities...' : 'Select city'}</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Area / Neighbourhood</label>
          <select
            className={selectClass}
            disabled={isLoading || areas.length === 0}
            value={valueAreaId}
            onChange={(e) => handleAreaChange(e.target.value)}
          >
            <option value="">{isLoading ? 'Loading areas...' : 'Select area'}</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
