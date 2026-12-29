import React, { useCallback, useEffect, useState } from 'react';
import {
  Crosshair,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Send,
  Truck,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import {
  buildExternalMapUrl,
  getDeliveryJobStatusLabel,
  getGhanaGpsRegionHint,
} from '../lib/ghanaGps.ts';

interface VehicleRow {
  id: string;
  vehicleCode: string;
  plateNumber: string;
  vehicleType: string;
  assignedZone: string;
  status: string;
}

interface DriverRow {
  id: string;
  staffCode: string;
  fullName: string;
  phone: string;
  licenceNumber: string;
  assignedVehicleId: string | null;
  availability: string;
}

interface DeliveryJobRow {
  id: string;
  jobCode: string;
  subOrderId: string;
  parentOrderId: string;
  deliveryMethod: string;
  serviceLevel: string;
  driverId: string | null;
  vehicleId: string | null;
  status: string;
  updatedAt: string;
}

interface GpsEventRow {
  id: string;
  vehicleId: string;
  driverId: string | null;
  lat: number;
  lng: number;
  speedKmh: number | null;
  recordedAt: string;
}

interface DispatchableOrderRow {
  subOrderId: string;
  subOrderRef: string;
  parentOrderId: string;
  orderRef: string;
  deliveryMethod: string;
  serviceLevel: string;
  snapshotRegionName: string;
  snapshotCityName: string;
  snapshotAreaName: string;
  snapshotGhanaPostGps: string;
  snapshotDeliveryPointName: string | null;
}

export function GhanaGpsDeliveryPanel() {
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [jobs, setJobs] = useState<DeliveryJobRow[]>([]);
  const [gpsEvents, setGpsEvents] = useState<GpsEventRow[]>([]);
  const [orders, setOrders] = useState<DispatchableOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Vehicle form
  const [vehPlate, setVehPlate] = useState('');
  const [vehType, setVehType] = useState<'MOTORCYCLE' | 'CAR' | 'PICKUP' | 'VAN'>('MOTORCYCLE');
  const [vehZone, setVehZone] = useState('ACC-CENTRAL');

  // Driver form
  const [drvName, setDrvName] = useState('');
  const [drvPhone, setDrvPhone] = useState('');
  const [drvLicence, setDrvLicence] = useState('');

  // Assign delivery job form
  const [assignSubOrderId, setAssignSubOrderId] = useState('');
  const [assignVehicleId, setAssignVehicleId] = useState('');
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignNote, setAssignNote] = useState('');

  // Real GPS ping form
  const [pingVehicleId, setPingVehicleId] = useState('');
  const [pingDriverId, setPingDriverId] = useState('');
  const [pingLat, setPingLat] = useState('');
  const [pingLng, setPingLng] = useState('');
  const [pingSpeed, setPingSpeed] = useState('');
  const [pingConsent, setPingConsent] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [fleetRes, ordRes] = await Promise.all([
        apiFetch('/api/admin/fleet'),
        apiFetch('/api/admin/fleet/dispatchable-orders'),
      ]);
      if (fleetRes.ok) {
        const f = (await fleetRes.json()) as {
          vehicles?: VehicleRow[];
          drivers?: DriverRow[];
          jobs?: DeliveryJobRow[];
          gpsEvents?: GpsEventRow[];
        };
        setVehicles(f.vehicles ?? []);
        setDrivers(f.drivers ?? []);
        setJobs(f.jobs ?? []);
        setGpsEvents(f.gpsEvents ?? []);
      }
      if (ordRes.ok) {
        const o = (await ordRes.json()) as { orders?: DispatchableOrderRow[] };
        setOrders(o.orders ?? []);
      }
    } catch {
      setError('Could not load Ghana GPS fleet data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/fleet/vehicle', {
        method: 'POST',
        body: JSON.stringify({
          plateNumber: vehPlate.trim(),
          vehicleType: vehType,
          assignedZone: vehZone.trim() || 'ACC-CENTRAL',
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not register vehicle.');
        return;
      }
      setVehPlate('');
      setNotice('Vehicle registered in Ghana delivery fleet.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/fleet/driver', {
        method: 'POST',
        body: JSON.stringify({
          fullName: drvName.trim(),
          phone: drvPhone.trim(),
          licenceNumber: drvLicence.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not register rider/driver.');
        return;
      }
      setDrvName('');
      setDrvPhone('');
      setDrvLicence('');
      setNotice('Rider / driver added to Ghana delivery fleet.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleAssignJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/fleet/jobs', {
        method: 'POST',
        body: JSON.stringify({
          subOrderId: assignSubOrderId,
          vehicleId: assignVehicleId,
          driverId: assignDriverId,
          status: 'ASSIGNED',
          notes: assignNote.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; job?: DeliveryJobRow } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not assign delivery job.');
        return;
      }
      setAssignNote('');
      setNotice(`Delivery job ${json?.job?.jobCode || ''} assigned and customer notified.`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleJobStatus = async (jobId: string, status: string) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/admin/fleet/jobs/${jobId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not update delivery status.');
        return;
      }
      setNotice(`Delivery status updated to ${getDeliveryJobStatusLabel(status)}.`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleCaptureBrowserGps = () => {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is not supported on this device browser.');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPingLat(pos.coords.latitude.toFixed(6));
        setPingLng(pos.coords.longitude.toFixed(6));
        if (pos.coords.speed != null && pos.coords.speed >= 0) {
          setPingSpeed((pos.coords.speed * 3.6).toFixed(1));
        }
        setCapturingGps(false);
      },
      (err) => {
        setError(err.message || 'Location permission denied. Enter verified coordinates manually.');
        setCapturingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };

  const handleRecordPing = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!pingConsent) {
      setError('Confirm live location consent before recording a GPS ping.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/fleet/gps-ping', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: pingVehicleId,
          driverId: pingDriverId || null,
          lat: Number(pingLat),
          lng: Number(pingLng),
          speedKmh: pingSpeed ? Number(pingSpeed) : null,
          consentVerified: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not record GPS ping.');
        return;
      }
      setNotice('Verified Ghana GPS location ping recorded.');
      setPingConsent(false);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));
  const drvMap = new Map(drivers.map((d) => [d.id, d]));

  return (
    <div className="space-y-6 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Fleet &amp; Ghana GPS Delivery</h1>
          <p className="mt-1 text-xs text-slate-400">
            Register vehicles and riders, dispatch paid orders with GhanaPost GPS digital addresses, and record consent-verified live GPS telemetry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Vehicles & Drivers Registration */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleCreateVehicle} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Truck className="h-4 w-4 text-violet-400" />
            Register Company Vehicle ({vehicles.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
            <input
              required
              value={vehPlate}
              onChange={(e) => setVehPlate(e.target.value)}
              placeholder="Plate (e.g. GT-1234-26)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
            <select
              value={vehType}
              onChange={(e) => setVehType(e.target.value as typeof vehType)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            >
              <option value="MOTORCYCLE">Motorcycle</option>
              <option value="CAR">Car</option>
              <option value="PICKUP">Pickup Truck</option>
              <option value="VAN">Van</option>
            </select>
            <input
              value={vehZone}
              onChange={(e) => setVehZone(e.target.value)}
              placeholder="Zone (e.g. ACC-CENTRAL)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Add Vehicle
          </button>
          <div className="space-y-2 text-xs max-h-48 overflow-y-auto">
            {vehicles.map((v) => (
              <div key={v.id} className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
                <span>{v.plateNumber} · {v.vehicleType} ({v.assignedZone})</span>
                <span className="font-mono text-slate-400">{v.vehicleCode} · {v.status}</span>
              </div>
            ))}
          </div>
        </form>

        <form onSubmit={handleCreateDriver} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-emerald-400" />
            Register Rider / Driver ({drivers.length})
          </h2>
          <input
            required
            value={drvName}
            onChange={(e) => setDrvName(e.target.value)}
            placeholder="Full name"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2 text-xs">
            <input
              required
              value={drvPhone}
              onChange={(e) => setDrvPhone(e.target.value)}
              placeholder="Phone (e.g. 024...)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
            <input
              required
              value={drvLicence}
              onChange={(e) => setDrvLicence(e.target.value)}
              placeholder="Licence #"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Add Rider / Driver
          </button>
          <div className="space-y-2 text-xs max-h-48 overflow-y-auto">
            {drivers.map((d) => (
              <div key={d.id} className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
                <span>{d.fullName} · {d.phone}</span>
                <span className="font-mono text-slate-400">{d.staffCode} · {d.availability}</span>
              </div>
            ))}
          </div>
        </form>
      </div>

      {/* Assign Delivery Job + Live GPS Ping */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleAssignJob} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Send className="h-4 w-4 text-sky-400" />
            Dispatch Paid Order ({orders.length})
          </h2>
          <select
            required
            value={assignSubOrderId}
            onChange={(e) => setAssignSubOrderId(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          >
            <option value="">Select paid order to dispatch...</option>
            {orders.map((o) => {
              const gpsTag = o.snapshotGhanaPostGps ? ` · GPS ${o.snapshotGhanaPostGps}` : '';
              return (
                <option key={o.subOrderId} value={o.subOrderId}>
                  {o.orderRef} ({o.subOrderRef}) · {o.snapshotCityName}, {o.snapshotRegionName}{gpsTag}
                </option>
              );
            })}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              required
              value={assignVehicleId}
              onChange={(e) => setAssignVehicleId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            >
              <option value="">Select vehicle...</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.plateNumber} ({v.vehicleType})</option>
              ))}
            </select>
            <select
              required
              value={assignDriverId}
              onChange={(e) => setAssignDriverId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            >
              <option value="">Select rider...</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>{d.fullName} ({d.staffCode})</option>
              ))}
            </select>
          </div>
          <input
            value={assignNote}
            onChange={(e) => setAssignNote(e.target.value)}
            placeholder="Dispatch note (optional)"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
          <button
            type="submit"
            disabled={busy || !assignSubOrderId || !assignVehicleId || !assignDriverId}
            className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            Assign Rider &amp; Notify Customer
          </button>
        </form>

        <form onSubmit={handleRecordPing} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Navigation className="h-4 w-4 text-amber-400" />
              Record Verified Ghana GPS Ping
            </h2>
            <button
              type="button"
              onClick={handleCaptureBrowserGps}
              disabled={capturingGps}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-amber-500/20"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {capturingGps ? 'Locating...' : 'Capture Device GPS'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              required
              value={pingVehicleId}
              onChange={(e) => setPingVehicleId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            >
              <option value="">Select vehicle...</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.plateNumber} ({v.vehicleCode})</option>
              ))}
            </select>
            <select
              value={pingDriverId}
              onChange={(e) => setPingDriverId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            >
              <option value="">Rider (optional)...</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>{d.fullName}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              required
              type="number"
              step="any"
              placeholder="Lat (e.g. 5.6037)"
              value={pingLat}
              onChange={(e) => setPingLat(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
            />
            <input
              required
              type="number"
              step="any"
              placeholder="Lng (e.g. -0.1870)"
              value={pingLng}
              onChange={(e) => setPingLng(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
            />
            <input
              type="number"
              step="any"
              min={0}
              placeholder="Speed km/h"
              value={pingSpeed}
              onChange={(e) => setPingSpeed(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
            />
          </div>
          <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={pingConsent}
              onChange={(e) => setPingConsent(e.target.checked)}
              className="mt-0.5 rounded border-slate-600"
            />
            <span>I confirm this GPS location was captured with active rider/driver consent (no simulated coordinates).</span>
          </label>
          <button
            type="submit"
            disabled={busy || !pingVehicleId || !pingConsent}
            className="rounded-lg bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 disabled:opacity-50"
          >
            Save Live GPS Ping
          </button>
        </form>
      </div>

      {/* Active Delivery Jobs */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 overflow-x-auto">
        <h2 className="font-display text-base font-bold text-white">Active &amp; Recent Delivery Jobs ({jobs.length})</h2>
        {jobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">No delivery jobs assigned yet. Dispatch a paid order above.</p>
        ) : (
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="pb-2 font-semibold">Job Code</th>
                <th className="pb-2 font-semibold">Rider / Vehicle</th>
                <th className="pb-2 font-semibold">Method</th>
                <th className="pb-2 font-semibold">Status</th>
                <th className="pb-2 font-semibold text-right">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {jobs.map((j) => {
                const v = j.vehicleId ? vehMap.get(j.vehicleId) : undefined;
                const d = j.driverId ? drvMap.get(j.driverId) : undefined;
                return (
                  <tr key={j.id}>
                    <td className="py-3 font-mono font-bold text-violet-300">{j.jobCode}</td>
                    <td className="py-3">
                      {d ? d.fullName : '—'} · <span className="font-mono text-slate-400">{v ? v.plateNumber : '—'}</span>
                    </td>
                    <td className="py-3 text-slate-300">{j.deliveryMethod.replace(/_/g, ' ')} ({j.serviceLevel})</td>
                    <td className="py-3">
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                        {getDeliveryJobStatusLabel(j.status)}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <select
                        value={j.status}
                        disabled={busy}
                        onChange={(e) => void handleJobStatus(j.id, e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="ASSIGNED">Rider Assigned</option>
                        <option value="IN_TRANSIT">In Transit</option>
                        <option value="ARRIVED_AT_DELIVERY_POINT">Arrived at Delivery Point</option>
                        <option value="OUT_FOR_HOME_DELIVERY">Out for Home Delivery</option>
                        <option value="COMPLETED">Delivered</option>
                        <option value="FAILED">Delivery Issue</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Recent Verified GPS Pings */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 overflow-x-auto">
        <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
          <MapPin className="h-4 w-4 text-emerald-400" />
          Recent Verified Ghana GPS Pings ({gpsEvents.length})
        </h2>
        {gpsEvents.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">No verified GPS pings recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-800/70 text-xs">
            {gpsEvents.map((ev) => {
              const v = vehMap.get(ev.vehicleId);
              return (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div>
                    <span className="font-mono font-bold text-white">{v?.plateNumber || ev.vehicleId.slice(0, 8)}</span>
                    <span className="ml-2 font-mono text-emerald-300">
                      {ev.lat.toFixed(5)}, {ev.lng.toFixed(5)}
                    </span>
                    {ev.speedKmh != null && (
                      <span className="ml-2 text-slate-400">{ev.speedKmh.toFixed(1)} km/h</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-slate-500">{new Date(ev.recordedAt).toLocaleString()}</span>
                    <a
                      href={buildExternalMapUrl(ev.lat, ev.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] font-semibold text-sky-300 hover:bg-slate-800"
                    >
                      Open Map <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick GhanaPost Prefix Reference */}
      <div className="rounded-xl border border-slate-800 bg-[#0d1527] px-4 py-3 text-[11px] text-slate-400">
        GhanaPost GPS addresses captured on orders are validated automatically (e.g. <span className="font-mono text-slate-200">GA-183-8164</span> → {getGhanaGpsRegionHint('GA-183-8164')}, <span className="font-mono text-slate-200">AK-402-9821</span> → {getGhanaGpsRegionHint('AK-402-9821')}, <span className="font-mono text-slate-200">WS-012-3456</span> → {getGhanaGpsRegionHint('WS-012-3456')}).
      </div>
    </div>
  );
}
