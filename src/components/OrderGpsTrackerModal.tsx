import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { buildExternalMapUrl, getDeliveryJobStatusLabel } from '../lib/ghanaGps.ts';

interface GpsTrackingPayload {
  order: {
    id: string;
    orderRef: string;
    status: string;
    deliveryMethod: string;
    serviceLevel: string;
    snapshotRegionName: string;
    snapshotCityName: string;
    snapshotAreaName: string;
    snapshotStreetAddress: string;
    snapshotGhanaPostGps: string;
    ghanaGpsRegionHint: string | null;
    snapshotGpsLat: number | null;
    snapshotGpsLng: number | null;
    snapshotDeliveryPointName: string | null;
    snapshotDeliveryCode: string | null;
    snapshotDeliveryPointAddress: string | null;
  };
  jobs: Array<{
    id: string;
    jobCode: string;
    status: string;
    deliveryMethod: string;
    serviceLevel: string;
    failureReason: string | null;
    updatedAt: string;
    vehicle: { id: string; vehicleCode: string; plateNumber: string; vehicleType: string } | null;
    driver: { id: string; staffCode: string; fullName: string; phone: string } | null;
  }>;
  latestGpsPing: {
    id: string;
    lat: number;
    lng: number;
    speedKmh: number | null;
    recordedAt: string;
    distanceRemainingKm: number | null;
  } | null;
  timeline: Array<{
    id: string;
    newStatus: string;
    notes: string;
    actingRole: string;
    facilityCode: string | null;
    createdAt: string;
  }>;
}

interface OrderGpsTrackerModalProps {
  orderId: string | null;
  onClose: () => void;
}

export function OrderGpsTrackerModal({ orderId, onClose }: OrderGpsTrackerModalProps) {
  const [data, setData] = useState<GpsTrackingPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/orders/${orderId}/gps-tracking`);
      const json = (await res.json().catch(() => null)) as (GpsTrackingPayload & { error?: string }) | null;
      if (!res.ok || !json?.order) {
        setError(json?.error || 'Could not load GPS delivery tracking.');
        return;
      }
      setData(json);
    } catch {
      setError('Network error while checking live GPS status.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (orderId) void load();
  }, [orderId, load]);

  if (!orderId) return null;

  const activeJob = data?.jobs?.[0] ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto text-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              <Navigation className="h-3.5 w-3.5" /> Ghana GPS Delivery Tracker
            </p>
            <h3 className="mt-0.5 font-display text-lg font-extrabold text-[#07193f]">
              {data?.order.orderRef || 'Order Tracking'}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh tracking"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close tracker"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>
        )}

        {loading && !data ? (
          <p className="py-10 text-center text-xs text-slate-500">Loading live delivery status...</p>
        ) : data ? (
          <div className="space-y-4 text-xs">
            {/* Destination Snapshot */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <p className="font-bold text-[#07193f] flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-violet-700" />
                Delivery Destination ({data.order.deliveryMethod.replace(/_/g, ' ')})
              </p>
              <p className="text-slate-700">
                {data.order.snapshotStreetAddress ? `${data.order.snapshotStreetAddress}, ` : ''}
                {data.order.snapshotAreaName}, {data.order.snapshotCityName}, {data.order.snapshotRegionName}
              </p>
              {data.order.snapshotGhanaPostGps && (
                <p className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono font-bold text-emerald-900">
                  GhanaPost GPS: {data.order.snapshotGhanaPostGps}
                  {data.order.ghanaGpsRegionHint ? (
                    <span className="font-sans text-[10px] font-medium text-emerald-700">
                      ({data.order.ghanaGpsRegionHint})
                    </span>
                  ) : null}
                </p>
              )}
              {data.order.snapshotDeliveryPointName && (
                <p className="text-slate-600">
                  Delivery Point: <strong>{data.order.snapshotDeliveryPointName}</strong> ({data.order.snapshotDeliveryCode})
                </p>
              )}
              {data.order.snapshotGpsLat != null && data.order.snapshotGpsLng != null && (
                <a
                  href={buildExternalMapUrl(data.order.snapshotGpsLat, data.order.snapshotGpsLng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-violet-700 underline"
                >
                  Open Destination on Map <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {/* Assigned Rider / Vehicle */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#07193f] flex items-center gap-1.5">
                  <Truck className="h-4 w-4 text-sky-700" />
                  Assigned Rider &amp; Vehicle
                </p>
                {activeJob && (
                  <span className="rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                    {getDeliveryJobStatusLabel(activeJob.status)}
                  </span>
                )}
              </div>
              {activeJob ? (
                <div className="space-y-1 text-slate-700">
                  <p>
                    Job <span className="font-mono font-bold">{activeJob.jobCode}</span> · Rider:{' '}
                    <strong>{activeJob.driver?.fullName || 'Assigning'}</strong>
                    {activeJob.driver?.phone ? ` (${activeJob.driver.phone})` : ''}
                  </p>
                  {activeJob.vehicle && (
                    <p>
                      Vehicle: <span className="font-mono font-bold">{activeJob.vehicle.plateNumber}</span> ({activeJob.vehicle.vehicleType})
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-slate-500">
                  No rider has been dispatched yet. Once your parcel clears the Collection Centre, a rider and live GPS updates will appear here.
                </p>
              )}
            </div>

            {/* Latest Verified GPS Ping */}
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-4 space-y-2">
              <p className="font-bold text-emerald-950 flex items-center gap-1.5">
                <Navigation className="h-4 w-4 text-emerald-700" />
                Latest Verified Live GPS Position
              </p>
              {data.latestGpsPing ? (
                <div className="space-y-1.5 text-emerald-900">
                  <p className="font-mono font-bold">
                    {data.latestGpsPing.lat.toFixed(5)}, {data.latestGpsPing.lng.toFixed(5)}
                    {data.latestGpsPing.speedKmh != null ? ` · ${data.latestGpsPing.speedKmh.toFixed(1)} km/h` : ''}
                  </p>
                  {data.latestGpsPing.distanceRemainingKm != null && (
                    <p className="font-semibold">
                      Approx. {data.latestGpsPing.distanceRemainingKm.toFixed(1)} km remaining to destination
                    </p>
                  )}
                  <p className="text-[11px] text-emerald-800">
                    Recorded {new Date(data.latestGpsPing.recordedAt).toLocaleString()}
                  </p>
                  <a
                    href={buildExternalMapUrl(data.latestGpsPing.lat, data.latestGpsPing.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                  >
                    View Rider on Map <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ) : (
                <p className="text-emerald-900/80">
                  No live GPS ping has been transmitted by the rider yet. Verified coordinates appear automatically once the rider is en route.
                </p>
              )}
            </div>

            {/* Timeline */}
            <div className="space-y-2">
              <p className="font-bold text-[#07193f]">Delivery Timeline</p>
              {data.timeline.length === 0 ? (
                <p className="text-slate-500">No tracking events logged yet.</p>
              ) : (
                <ul className="space-y-2">
                  {data.timeline.map((ev, idx) => (
                    <li key={ev.id} className="flex items-start gap-2.5 text-slate-700">
                      {idx === 0 ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-semibold text-slate-900">{ev.newStatus.replace(/_/g, ' ')}</p>
                        <p className="text-slate-500">{ev.notes} · {new Date(ev.createdAt).toLocaleString()}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#12337d]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
