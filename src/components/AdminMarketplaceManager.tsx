import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Flag,
  FolderTree,
  MapPin,
  Package,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { CategoryRecord, LocationTree, ProductRecord, ProductReportRecord } from '../types.ts';

type SubTab = 'LOCATIONS' | 'CATEGORIES' | 'PRODUCTS' | 'REPORTS';

interface Props {
  initialSubTab?: SubTab;
  tree: LocationTree | null;
  onRefreshLocations: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminMarketplaceManager({
  initialSubTab = 'CATEGORIES',
  tree,
  onRefreshLocations,
  onNotice,
  onError,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab);

  // Categories state
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [editingCat, setEditingCat] = useState<CategoryRecord | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catIconKey, setCatIconKey] = useState('package');
  const [catSortOrder, setCatSortOrder] = useState('20');
  const [catSubsText, setCatSubsText] = useState('');

  // Locations state
  const [locFilterRegion, setLocFilterRegion] = useState('');
  const [newRegName, setNewRegName] = useState('');
  const [newRegCode, setNewRegCode] = useState('');
  const [newCityRegionId, setNewCityRegionId] = useState('');
  const [newCityName, setNewCityName] = useState('');
  const [newCityCode, setNewCityCode] = useState('');
  const [newAreaCityId, setNewAreaCityId] = useState('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaCode, setNewAreaCode] = useState('');
  const [newAreaZone, setNewAreaZone] = useState('ZONE-A');
  const [editingLoc, setEditingLoc] = useState<{ kind: 'region' | 'city' | 'area'; id: string; name: string; active: boolean } | null>(null);

  // Products & Reports state
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [prodQuery, setProdQuery] = useState('');
  const [prodStatusFilter, setProdStatusFilter] = useState('');
  const [reports, setReports] = useState<ProductReportRecord[]>([]);

  const loadCategories = async () => {
    const r = await apiFetch('/api/admin/categories');
    if (r.ok) {
      const json = (await r.json()) as { categories: CategoryRecord[] };
      setCategories(json.categories ?? []);
    }
  };

  const loadProducts = async () => {
    const params = new URLSearchParams();
    if (prodQuery.trim()) params.set('q', prodQuery.trim());
    if (prodStatusFilter) params.set('status', prodStatusFilter);
    const r = await apiFetch(`/api/admin/products?${params.toString()}`);
    if (r.ok) {
      const json = (await r.json()) as { products: ProductRecord[] };
      setProducts(json.products ?? []);
    }
  };

  const loadReports = async () => {
    const r = await apiFetch('/api/admin/product-reports');
    if (r.ok) {
      const json = (await r.json()) as { reports: ProductReportRecord[] };
      setReports(json.reports ?? []);
    }
  };

  useEffect(() => {
    if (subTab === 'CATEGORIES') void loadCategories();
    if (subTab === 'PRODUCTS') void loadProducts();
    if (subTab === 'REPORTS') void loadReports();
  }, [subTab]);

  const resetCatForm = () => {
    setEditingCat(null);
    setCatName('');
    setCatDesc('');
    setCatImageUrl('');
    setCatIconKey('package');
    setCatSortOrder(String((categories.length || 19) + 1));
    setCatSubsText('');
  };

  const startEditCat = (cat: CategoryRecord) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatDesc(cat.description ?? '');
    setCatImageUrl(cat.imageUrl ?? '');
    setCatIconKey(cat.iconKey || 'package');
    setCatSortOrder(String(cat.sortOrder ?? 0));
    setCatSubsText((cat.subcategories ?? []).join(', '));
  };

  const submitCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    const subs = catSubsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = {
      name: catName.trim(),
      description: catDesc.trim(),
      iconKey: catIconKey.trim() || 'package',
      imageUrl: catImageUrl.trim() || null,
      sortOrder: Number(catSortOrder) || 0,
      subcategories: subs,
    };
    const r = editingCat
      ? await apiFetch(`/api/admin/categories/${editingCat.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch('/api/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Could not save category.');
      return;
    }
    onNotice(editingCat ? `Updated category "${catName.trim()}".` : `Created category "${catName.trim()}".`);
    resetCatForm();
    await loadCategories();
  };

  const toggleCatActive = async (cat: CategoryRecord) => {
    const r = await apiFetch(`/api/admin/categories/${cat.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: cat.active === false }),
    });
    if (r.ok) {
      onNotice(`${cat.name} ${cat.active === false ? 'activated' : 'deactivated'}.`);
      await loadCategories();
    } else {
      onError('Could not toggle category status.');
    }
  };

  const deleteCat = async (cat: CategoryRecord) => {
    const r = await apiFetch(`/api/admin/categories/${cat.id}`, { method: 'DELETE' });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Could not delete category.');
      return;
    }
    onNotice(`Deleted category "${cat.name}".`);
    await loadCategories();
  };

  // Location handlers
  const addRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    const gh = tree?.countries[0];
    if (!gh) {
      onError('No country available.');
      return;
    }
    const r = await apiFetch('/api/admin/locations/region', {
      method: 'POST',
      body: JSON.stringify({ countryId: gh.id, name: newRegName.trim(), code: newRegCode.trim().toUpperCase() }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Failed to add region.');
      return;
    }
    setNewRegName('');
    setNewRegCode('');
    onNotice('Region added.');
    await onRefreshLocations();
  };

  const addCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCityRegionId) {
      onError('Select a region first.');
      return;
    }
    const r = await apiFetch('/api/admin/locations/city', {
      method: 'POST',
      body: JSON.stringify({ regionId: newCityRegionId, name: newCityName.trim(), code: newCityCode.trim().toUpperCase() }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Failed to add town/city.');
      return;
    }
    setNewCityName('');
    setNewCityCode('');
    onNotice('Town / city added.');
    await onRefreshLocations();
  };

  const addArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaCityId) {
      onError('Select a town/city first.');
      return;
    }
    const r = await apiFetch('/api/admin/locations/area', {
      method: 'POST',
      body: JSON.stringify({
        cityId: newAreaCityId,
        name: newAreaName.trim(),
        code: newAreaCode.trim().toUpperCase(),
        serviceZone: newAreaZone.trim() || 'ZONE-A',
      }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Failed to add community/area.');
      return;
    }
    setNewAreaName('');
    setNewAreaCode('');
    onNotice('Community / area added.');
    await onRefreshLocations();
  };

  const saveEditLoc = async () => {
    if (!editingLoc) return;
    const r = await apiFetch(`/api/admin/locations/${editingLoc.kind}/${editingLoc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editingLoc.name.trim(), active: editingLoc.active }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      onError(json.error || 'Could not update location.');
      return;
    }
    onNotice(`Updated ${editingLoc.kind} "${editingLoc.name.trim()}".`);
    setEditingLoc(null);
    await onRefreshLocations();
  };

  const moderateProduct = async (id: string, patch: { moderationStatus?: string; isFeatured?: boolean; available?: boolean }) => {
    const r = await apiFetch(`/api/admin/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (r.ok) {
      onNotice('Product updated.');
      await loadProducts();
    } else {
      onError('Could not update product.');
    }
  };

  const updateReport = async (id: string, status: 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED') => {
    const r = await apiFetch(`/api/admin/product-reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (r.ok) {
      onNotice(`Report marked ${status}.`);
      await loadReports();
    } else {
      onError('Could not update report.');
    }
  };

  const filteredCities = (tree?.cities ?? []).filter((c) => !locFilterRegion || c.regionId === locFilterRegion);
  const regionMap = new Map((tree?.regions ?? []).map((r) => [r.id, r.name]));

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'CATEGORIES' as const, label: 'Categories & Subcategories', icon: FolderTree },
          { id: 'LOCATIONS' as const, label: 'Regions, Towns & Areas', icon: MapPin },
          { id: 'PRODUCTS' as const, label: 'Products Moderation', icon: Package },
          { id: 'REPORTS' as const, label: 'Product Reports', icon: Flag },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              subTab === item.id
                ? 'bg-violet-600 text-white'
                : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <item.icon className="h-3.5 w-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      {/* CATEGORIES CRUD */}
      {subTab === 'CATEGORIES' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={submitCategory} className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                {editingCat ? `Edit: ${editingCat.name}` : 'Add Main Category'}
              </h3>
              {editingCat && (
                <button type="button" onClick={resetCatForm} className="text-xs text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input required value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Category name (e.g., Electronics)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
            <input value={catDesc} onChange={(e) => setCatDesc(e.target.value)} placeholder="Short description" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
            <input value={catImageUrl} onChange={(e) => setCatImageUrl(e.target.value)} placeholder="Photo URL (/images/cat_electronics.jpg or https://...)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
            <div className="grid grid-cols-2 gap-2">
              <input value={catIconKey} onChange={(e) => setCatIconKey(e.target.value)} placeholder="Icon key (e.g., tv)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
              <input type="number" min={0} value={catSortOrder} onChange={(e) => setCatSortOrder(e.target.value)} placeholder="Order" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
            </div>
            <textarea
              rows={3}
              value={catSubsText}
              onChange={(e) => setCatSubsText(e.target.value)}
              placeholder="Subcategories separated by commas (e.g., Televisions, Laptops, Audio)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            />
            <button type="submit" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-500">
              <Plus className="h-3.5 w-3.5" />
              {editingCat ? 'Save Category Changes' : 'Create Category'}
            </button>
          </form>

          <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-white">
              Marketplace Categories ({categories.length})
            </h3>
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {categories.map((cat) => (
                <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {cat.imageUrl ? (
                      <img src={cat.imageUrl} alt={cat.name} className="h-11 w-11 shrink-0 rounded-lg object-cover border border-slate-700" />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-400">
                        <Package className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {cat.sortOrder}. {cat.name}
                        {cat.active === false && <span className="ml-2 text-[11px] font-semibold text-amber-400">Inactive</span>}
                      </p>
                      <p className="truncate text-[11px] text-slate-400">
                        {cat.subcategories?.length ?? 0} subcategories · {cat.productCount ?? 0} items · {cat.traderCount ?? 0} traders
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => startEditCat(cat)} className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800">
                      <Edit3 className="inline h-3 w-3 mr-1" />Edit
                    </button>
                    <button type="button" onClick={() => void toggleCatActive(cat)} className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800">
                      {cat.active === false ? 'Activate' : 'Hide'}
                    </button>
                    <button type="button" onClick={() => void deleteCat(cat)} title="Delete if unused" className="rounded-md border border-rose-800/70 p-1.5 text-rose-400 hover:bg-rose-950/60">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LOCATIONS CRUD */}
      {subTab === 'LOCATIONS' && (
        <div className="space-y-5">
          {editingLoc && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-violet-500/40 bg-violet-950/30 p-3.5 text-xs">
              <span className="font-bold text-violet-200">Editing {editingLoc.kind}:</span>
              <input value={editingLoc.name} onChange={(e) => setEditingLoc({ ...editingLoc, name: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
              <label className="inline-flex items-center gap-1.5 text-slate-200">
                <input type="checkbox" checked={editingLoc.active} onChange={(e) => setEditingLoc({ ...editingLoc, active: e.target.checked })} />
                Active
              </label>
              <button type="button" onClick={() => void saveEditLoc()} className="rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white">Save</button>
              <button type="button" onClick={() => setEditingLoc(null)} className="text-slate-400 hover:text-white">Cancel</button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <form onSubmit={addRegion} className="rounded-2xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white">Add Region</h3>
              <input required value={newRegName} onChange={(e) => setNewRegName(e.target.value)} placeholder="Region name" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
              <input required maxLength={6} value={newRegCode} onChange={(e) => setNewRegCode(e.target.value)} placeholder="Code (e.g., WR2)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-mono text-white" />
              <button type="submit" className="w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white">Add Region</button>
            </form>

            <form onSubmit={addCity} className="rounded-2xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white">Add Town / City</h3>
              <select required value={newCityRegionId} onChange={(e) => setNewCityRegionId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                <option value="">Select Region</option>
                {(tree?.regions ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input required value={newCityName} onChange={(e) => setNewCityName(e.target.value)} placeholder="Town name" className="col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <input required maxLength={6} value={newCityCode} onChange={(e) => setNewCityCode(e.target.value)} placeholder="Code" className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-mono text-white" />
              </div>
              <button type="submit" className="w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white">Add Town / City</button>
            </form>

            <form onSubmit={addArea} className="rounded-2xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white">Add Community / Area</h3>
              <select required value={newAreaCityId} onChange={(e) => setNewAreaCityId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                <option value="">Select Town / City</option>
                {(tree?.cities ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({regionMap.get(c.regionId) ?? ''})</option>)}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input required value={newAreaName} onChange={(e) => setNewAreaName(e.target.value)} placeholder="Area name" className="col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <input required maxLength={8} value={newAreaCode} onChange={(e) => setNewAreaCode(e.target.value)} placeholder="Code" className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-mono text-white" />
              </div>
              <input value={newAreaZone} onChange={(e) => setNewAreaZone(e.target.value)} placeholder="Zone (e.g., ZONE-AH)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white" />
              <button type="submit" className="w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white">Add Community</button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                Regions: <strong className="text-white">{tree?.regions.length ?? 0}</strong> · Towns: <strong className="text-white">{tree?.cities.length ?? 0}</strong> · Areas: <strong className="text-white">{tree?.areas.length ?? 0}</strong>
              </p>
              <select value={locFilterRegion} onChange={(e) => setLocFilterRegion(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white">
                <option value="">All Regions</option>
                {(tree?.regions ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-[420px] overflow-y-auto">
              {filteredCities.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{c.name}</p>
                    <p className="truncate text-[11px] text-slate-400">{regionMap.get(c.regionId) ?? ''} · {c.code}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingLoc({ kind: 'city', id: c.id, name: c.name, active: c.active !== false })}
                    className="rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PRODUCTS MODERATION */}
      {subTab === 'PRODUCTS' && (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={prodQuery}
                onChange={(e) => setProdQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadProducts()}
                placeholder="Search product, brand, trader, town..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-3 py-2 text-xs text-white"
              />
            </div>
            <select value={prodStatusFilter} onChange={(e) => setProdStatusFilter(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
              <option value="">All Statuses</option>
              <option value="APPROVED">Approved</option>
              <option value="PENDING">Pending</option>
              <option value="REJECTED">Rejected</option>
              <option value="REMOVED">Removed</option>
            </select>
            <button type="button" onClick={() => void loadProducts()} className="rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white">Filter</button>
          </div>

          {products.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">No products match the current filter.</p>
          ) : (
            <div className="space-y-2">
              {products.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-white">
                      {p.name}
                      {p.isFeatured && <Star className="ml-1.5 inline h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {p.traderName} · {p.cityName || p.regionName || 'Ghana'} · {p.categoryName || 'Uncategorized'} · {p.moderationStatus || 'APPROVED'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => void moderateProduct(p.id, { isFeatured: !p.isFeatured })} className="rounded-md border border-slate-700 px-2 py-1 text-[11px] text-amber-300 hover:bg-slate-800">
                      {p.isFeatured ? 'Unfeature' : 'Feature'}
                    </button>
                    {p.moderationStatus !== 'APPROVED' && (
                      <button type="button" onClick={() => void moderateProduct(p.id, { moderationStatus: 'APPROVED' })} className="rounded-md border border-emerald-700 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-950/50">
                        Approve
                      </button>
                    )}
                    {p.moderationStatus !== 'REMOVED' && (
                      <button type="button" onClick={() => void moderateProduct(p.id, { moderationStatus: 'REMOVED' })} className="rounded-md border border-rose-800 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/50">
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PRODUCT REPORTS */}
      {subTab === 'REPORTS' && (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-white">Customer Product Reports ({reports.length})</h3>
          {reports.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-500" />
              No product reports submitted.
            </div>
          ) : (
            <div className="space-y-2">
              {reports.map((rep) => (
                <div key={rep.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div>
                    <p className="font-bold text-white">{rep.productName} · <span className="text-rose-400">{rep.reason}</span></p>
                    <p className="text-[11px] text-slate-400">
                      Shop: {rep.traderName} · Status: {rep.status} {rep.reporterEmail ? `· By: ${rep.reporterEmail}` : ''}
                    </p>
                    {rep.details && <p className="mt-1 text-slate-300">{rep.details}</p>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {rep.status !== 'RESOLVED' && (
                      <button type="button" onClick={() => void updateReport(rep.id, 'RESOLVED')} className="rounded-md border border-emerald-700 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-emerald-950/50">
                        Resolve
                      </button>
                    )}
                    {rep.status !== 'DISMISSED' && (
                      <button type="button" onClick={() => void updateReport(rep.id, 'DISMISSED')} className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800">
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
