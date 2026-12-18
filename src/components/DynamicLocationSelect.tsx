import { useEffect, useState } from 'react';
import type { LocationTree } from '../types.ts';

interface Props {
  valueAreaId: string;
  onChangeArea: (areaId: string, covered: boolean, deliveryPointName?: string, deliveryCode?: string) => void;
  dark?: boolean;
}

export function DynamicLocationSelect({ valueAreaId, onChangeArea, dark = false }: Props) {
  const [tree, setTree] = useState<LocationTree | null>(null);
  const [countryId, setCountryId] = useState('');
  const [regionId, setRegionId] = useState('');
  const [cityId, setCityId] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/locations/tree')
      .then((r) => r.json())
      .then((data: LocationTree) => {
        if (!active) return;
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
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  if (!tree) {
    return <p className={`text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Loading locations from database...</p>;
  }

  const regions = tree.regions.filter((r) => r.countryId === countryId);
  const cities = tree.cities.filter((c) => c.regionId === regionId);
  const areas = tree.areas.filter((a) => a.cityId === cityId);

  const selectClass = dark
    ? 'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none'
    : 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-600 focus:outline-none';

  const labelClass = dark ? 'mb-1 block text-xs font-medium text-slate-300' : 'mb-1 block text-xs font-medium text-slate-600';

  const handleAreaChange = (newAreaId: string) => {
    const dp = tree.deliveryPoints.find(
      (d) => d.active && (d.areaId === newAreaId || (d as unknown as { coverageAreaIds?: string[] }).coverageAreaIds?.includes(newAreaId)),
    );
    onChangeArea(newAreaId, Boolean(dp), dp?.name, dp?.deliveryCode);
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className={labelClass}>Country</label>
        <select
          className={selectClass}
          value={countryId}
          onChange={(e) => {
            const next = e.target.value;
            setCountryId(next);
            const r = tree.regions.find((x) => x.countryId === next);
            setRegionId(r?.id ?? '');
            const c = r ? tree.cities.find((x) => x.regionId === r.id) : undefined;
            setCityId(c?.id ?? '');
            onChangeArea('', false);
          }}
        >
          <option value="">Select country</option>
          {tree.countries.map((c) => (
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
          value={regionId}
          onChange={(e) => {
            const next = e.target.value;
            setRegionId(next);
            const c = tree.cities.find((x) => x.regionId === next);
            setCityId(c?.id ?? '');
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
  );
}
