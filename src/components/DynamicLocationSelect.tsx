import { useEffect, useState } from 'react';
import bundledLocationsRaw from '../data/ghanaLocations.json';
import type { LocationTree } from '../types.ts';

const BUNDLED_LOCATIONS: LocationTree = {
  countries: Array.isArray(bundledLocationsRaw?.countries) ? bundledLocationsRaw.countries : [],
  regions: Array.isArray(bundledLocationsRaw?.regions) ? bundledLocationsRaw.regions : [],
  cities: Array.isArray(bundledLocationsRaw?.cities) ? bundledLocationsRaw.cities : [],
  areas: Array.isArray(bundledLocationsRaw?.areas) ? bundledLocationsRaw.areas : [],
  deliveryPoints: [],
  collectionCentres: [],
};

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

function getInitialSelection(data: LocationTree, valueAreaId: string) {
  if (valueAreaId) {
    const area = data.areas.find((a) => a.id === valueAreaId);
    if (area) {
      const city = data.cities.find((c) => c.id === area.cityId);
      const region = city ? data.regions.find((r) => r.id === city.regionId) : undefined;
      if (region && city) {
        return { countryId: region.countryId, regionId: region.id, cityId: city.id };
      }
    }
  }
  const firstCountry = data.countries[0];
  if (!firstCountry) return { countryId: '', regionId: '', cityId: '' };
  const countryRegions = sortByName(data.regions.filter((r) => r.countryId === firstCountry.id));
  const preferredRegion = countryRegions.find((r) => r.code === 'GA') || countryRegions[0];
  const regionCities = preferredRegion
    ? sortByName(data.cities.filter((c) => c.regionId === preferredRegion.id))
    : [];
  return {
    countryId: firstCountry.id,
    regionId: preferredRegion?.id ?? '',
    cityId: regionCities[0]?.id ?? '',
  };
}

interface Props {
  valueAreaId: string;
  onChangeArea: (areaId: string, covered: boolean, deliveryPointName?: string, deliveryCode?: string) => void;
  dark?: boolean;
}

export function DynamicLocationSelect({ valueAreaId, onChangeArea, dark = false }: Props) {
  const [tree, setTree] = useState<LocationTree>(BUNDLED_LOCATIONS);
  const [countryId, setCountryId] = useState(() => getInitialSelection(BUNDLED_LOCATIONS, valueAreaId).countryId);
  const [regionId, setRegionId] = useState(() => getInitialSelection(BUNDLED_LOCATIONS, valueAreaId).regionId);
  const [cityId, setCityId] = useState(() => getInitialSelection(BUNDLED_LOCATIONS, valueAreaId).cityId);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;

    const syncLiveLocations = async (attempt = 0) => {
      try {
        const r = await fetch('/api/locations/tree', {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const contentType = r.headers.get('content-type') || '';
        if (!r.ok || !contentType.includes('application/json')) {
          throw new Error(`HTTP ${r.status}`);
        }
        const raw = (await r.json()) as Partial<LocationTree>;
        if (!active) return;
        const hasLiveData =
          Array.isArray(raw?.countries) &&
          raw.countries.length > 0 &&
          Array.isArray(raw?.regions) &&
          raw.regions.length > 0 &&
          Array.isArray(raw?.cities) &&
          raw.cities.length > 0 &&
          Array.isArray(raw?.areas) &&
          raw.areas.length > 0;
        if (!hasLiveData) return;

        const live: LocationTree = {
          countries: raw.countries!,
          regions: raw.regions!,
          cities: raw.cities!,
          areas: raw.areas!,
          deliveryPoints: Array.isArray(raw.deliveryPoints) ? raw.deliveryPoints : [],
          collectionCentres: Array.isArray(raw.collectionCentres) ? raw.collectionCentres : [],
        };
        setTree(live);
        // Only fill selection if the user hasn't already picked a valid one
        setCountryId((prev) => (prev && live.countries.some((c) => c.id === prev) ? prev : getInitialSelection(live, valueAreaId).countryId));
        setRegionId((prev) => (prev && live.regions.some((x) => x.id === prev) ? prev : getInitialSelection(live, valueAreaId).regionId));
        setCityId((prev) => (prev && live.cities.some((c) => c.id === prev) ? prev : getInitialSelection(live, valueAreaId).cityId));
      } catch {
        if (!active) return;
        if (attempt < 2) {
          retryTimer = window.setTimeout(() => {
            if (active) void syncLiveLocations(attempt + 1);
          }, attempt === 0 ? 1200 : 3000);
        }
        // Keep the bundled Ghana location directory active seamlessly so users are never blocked
      }
    };

    void syncLiveLocations(0);

    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!valueAreaId) return;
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

  const countries = sortByName(tree.countries);
  const regions = sortByName(tree.regions.filter((r) => r.countryId === countryId));
  const cities = sortByName(tree.cities.filter((c) => c.regionId === regionId));
  const areas = sortByName(tree.areas.filter((a) => a.cityId === cityId));

  const selectClass = dark
    ? 'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none disabled:opacity-60'
    : 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400';

  const labelClass = dark ? 'mb-1 block text-xs font-medium text-slate-300' : 'mb-1 block text-xs font-medium text-slate-600';

  const handleAreaChange = (newAreaId: string) => {
    const dp = tree.deliveryPoints.find(
      (d) => d.active && (d.areaId === newAreaId || (d as unknown as { coverageAreaIds?: string[] }).coverageAreaIds?.includes(newAreaId)),
    );
    onChangeArea(newAreaId, Boolean(dp), dp?.name, dp?.deliveryCode);
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Country</label>
          <select
            className={selectClass}
            disabled={countries.length === 0}
            value={countryId}
            onChange={(e) => {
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
            <option value="">Select country</option>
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
            disabled={regions.length === 0}
            value={regionId}
            onChange={(e) => {
              const next = e.target.value;
              setRegionId(next);
              const nextCities = sortByName(tree.cities.filter((x) => x.regionId === next));
              setCityId(nextCities[0]?.id ?? '');
              onChangeArea('', false);
            }}
          >
            <option value="">Select region</option>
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
            disabled={cities.length === 0}
            value={cityId}
            onChange={(e) => {
              setCityId(e.target.value);
              onChangeArea('', false);
            }}
          >
            <option value="">Select city</option>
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
            disabled={areas.length === 0}
            value={valueAreaId}
            onChange={(e) => handleAreaChange(e.target.value)}
          >
            <option value="">Select area</option>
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
