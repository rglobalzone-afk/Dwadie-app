import { useEffect, useState } from 'react';
import { Flag, MapPin, Radio, Store, Star, X, PackageCheck, Clock, ShieldCheck } from 'lucide-react';
import { navigate } from '../lib/router.ts';
import type { ProductRecord } from '../types';

interface Props {
  product: ProductRecord | null;
  currencySymbol?: string;
  onClose: () => void;
  isAuthenticated?: boolean;
}

export function ProductDetailModal({ product, currencySymbol = 'GH₵', onClose, isAuthenticated = false }: Props) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState<'FAKE_PRODUCT' | 'WRONG_PRICE' | 'PROHIBITED' | 'MISLEADING' | 'SPAM' | 'OTHER'>('MISLEADING');
  const [details, setDetails] = useState('');
  const [reportState, setReportState] = useState<{ status: 'idle' | 'saving' | 'sent' | 'error'; msg?: string }>({ status: 'idle' });

  useEffect(() => {
    setActiveIdx(0);
    setReportOpen(false);
    setDetails('');
    setReportState({ status: 'idle' });
  }, [product?.id]);

  if (!product) return null;

  const images = product.images?.length ? product.images : ['/images/product_tomatoes.jpg'];
  const currentImg = images[Math.min(activeIdx, images.length - 1)] || '/images/product_tomatoes.jpg';
  const isLive = Boolean(product.traderIsLive || product.traderLive);
  const locationText = [product.cityName, product.regionName].filter(Boolean).join(', ') || product.areaName || 'Ghana';
  const listingLabel =
    product.listingType === 'WHOLESALE'
      ? 'Wholesale'
      : product.listingType === 'BOTH'
        ? 'Retail & Wholesale'
        : 'Retail';

  const submitReport = async () => {
    setReportState({ status: 'saving' });
    try {
      const res = await fetch(`/api/products/${product.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ reason, details }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReportState({ status: 'error', msg: data.error || 'Sign in to submit a report.' });
        return;
      }
      setReportState({ status: 'sent', msg: 'Report received. Our team will review this listing.' });
      setDetails('');
    } catch {
      setReportState({ status: 'error', msg: 'Network error submitting report.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07193f]/70 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-[#07193f]/10 px-5 py-3.5">
          <div className="min-w-0 text-xs font-semibold text-[#07193f]/65">
            {product.categoryName || 'Marketplace'}
            {product.subcategory ? ` · ${product.subcategory}` : ''}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="rounded-lg p-1.5 text-[#07193f]/70 hover:bg-[#eef3fb] hover:text-[#07193f]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-5 md:grid-cols-12 md:p-6">
          {/* Gallery */}
          <div className="md:col-span-6">
            <div className="relative aspect-square overflow-hidden rounded-2xl bg-[#eef3fb]">
              <img
                src={currentImg}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/images/hero_live_market.jpg';
                }}
                className="h-full w-full object-cover"
              />
              {isLive && (
                <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-white shadow">
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  Live Now
                </div>
              )}
            </div>
            {images.length > 1 && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <button
                    key={`${img}-${i}`}
                    type="button"
                    onClick={() => setActiveIdx(i)}
                    className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                      i === activeIdx ? 'border-[#07193f]' : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={img}
                      alt={`${product.name} photo ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="flex flex-col md:col-span-6">
            <div className="text-xs font-bold uppercase tracking-wider text-[#066e5e]">
              {listingLabel}
              {product.brand ? ` · ${product.brand}` : ''}
              {product.condition ? ` · ${product.condition}` : ''}
            </div>
            <h2 className="mt-1 font-display text-2xl font-black leading-tight text-[#07193f]">
              {product.name}
            </h2>

            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-black tabular-nums text-[#07193f]">
                {currencySymbol} {Number(product.price).toFixed(2)}
              </span>
              <span className="text-sm font-semibold text-[#07193f]/55">/ {product.unit}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-[#07193f]/70">
              <span className="inline-flex items-center gap-1">
                <PackageCheck className="h-3.5 w-3.5 text-[#066e5e]" />
                {product.stockQty > 0 ? `${product.stockQty} in stock` : 'Out of stock'}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#07193f]/55" />
                {locationText}
              </span>
              {product.weightKg && (
                <span>{Number(product.weightKg).toFixed(1)} kg</span>
              )}
            </div>

            {product.description && (
              <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#07193f]/80">
                {product.description}
              </p>
            )}

            {/* Trader Card */}
            <div className="mt-5 rounded-xl border border-[#07193f]/12 bg-[#f6f9fd] p-4">
              <div className="flex items-start gap-3">
                {product.traderLogoUrl ? (
                  <img
                    src={product.traderLogoUrl}
                    alt={product.traderName || 'Trader'}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-white"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#07193f] text-sm font-black text-[#f5c418]">
                    {(product.traderName || 'TR').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-display text-sm font-black text-[#07193f]">
                      {product.traderName || 'Verified Dwadie Trader'}
                    </h3>
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#066e5e]" />
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#07193f]/65">
                    <span>{product.traderMarketLocation || locationText}</span>
                    {product.traderRatingAvg && Number(product.traderRatingAvg) > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-bold text-[#b45309]">
                        <Star className="h-3 w-3 fill-[#f5c418] text-[#f5c418]" />
                        {Number(product.traderRatingAvg).toFixed(1)}
                      </span>
                    )}
                    {product.traderOperatingHours && (
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3" />
                        {product.traderOperatingHours}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/trader/${product.traderId}`);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#07193f] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#0d2861]"
                >
                  <Store className="h-4 w-4 text-[#f5c418]" />
                  Visit Shop & Order
                </button>
                {isLive && product.liveSessionId && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/live/${product.liveSessionId}`);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#dc2626] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#b91c1c]"
                  >
                    <Radio className="h-4 w-4" />
                    Watch Live
                  </button>
                )}
              </div>
            </div>

            {/* Report listing */}
            <div className="mt-4 pt-3 border-t border-[#07193f]/10">
              {!reportOpen ? (
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#07193f]/55 hover:text-[#dc2626]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Report this listing
                </button>
              ) : (
                <div className="space-y-2 rounded-xl border border-[#dc2626]/20 bg-red-50/40 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#07193f]">Report Listing</span>
                    <button
                      type="button"
                      onClick={() => setReportOpen(false)}
                      className="text-xs text-[#07193f]/55 hover:text-[#07193f]"
                    >
                      Cancel
                    </button>
                  </div>
                  {!isAuthenticated ? (
                    <p className="text-xs text-[#07193f]/75">
                      Please{' '}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate('/login');
                        }}
                        className="font-bold underline"
                      >
                        sign in
                      </button>{' '}
                      to report this product.
                    </p>
                  ) : reportState.status === 'sent' ? (
                    <p className="text-xs font-semibold text-[#066e5e]">{reportState.msg}</p>
                  ) : (
                    <>
                      <select
                        value={reason}
                        onChange={(e) => setReason(e.target.value as typeof reason)}
                        className="w-full rounded-lg border border-[#07193f]/15 bg-white px-2.5 py-1.5 text-xs text-[#07193f]"
                      >
                        <option value="MISLEADING">Misleading description or photo</option>
                        <option value="WRONG_PRICE">Wrong or unfair price</option>
                        <option value="FAKE_PRODUCT">Counterfeit / fake item</option>
                        <option value="PROHIBITED">Prohibited item</option>
                        <option value="SPAM">Spam or duplicate</option>
                        <option value="OTHER">Other issue</option>
                      </select>
                      <textarea
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        rows={2}
                        placeholder="Optional details for our moderation team..."
                        className="w-full rounded-lg border border-[#07193f]/15 bg-white px-2.5 py-1.5 text-xs text-[#07193f]"
                      />
                      {reportState.status === 'error' && (
                        <p className="text-xs font-medium text-[#dc2626]">{reportState.msg}</p>
                      )}
                      <button
                        type="button"
                        onClick={submitReport}
                        disabled={reportState.status === 'saving'}
                        className="rounded-lg bg-[#dc2626] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#b91c1c] disabled:opacity-60"
                      >
                        {reportState.status === 'saving' ? 'Submitting…' : 'Submit Report'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
