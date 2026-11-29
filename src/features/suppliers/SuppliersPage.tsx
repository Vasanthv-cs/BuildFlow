import React, { useMemo, useState } from 'react';
import {
  History,
  Plus,
  TrendingDown,
  TrendingUp,
  Phone,
  Tag,
  Building2,
  MapPin,
  Pencil,
  Loader2,
  Mail,
  FileText,
  UserCheck,
} from 'lucide-react';
import { PageContainer, PageHeader } from '@/src/components/layout/PageContainer';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Button } from '@/src/components/ui/button';
import { Badge } from '@/src/components/ui/badge';
import { Input, Label } from '@/src/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/src/components/ui/table';
import { useBuildFlow } from '@/src/context/BuildFlowContext';
import { formatINR, formatIndianDate } from '@/src/lib/utils';
import type { SupplierMaterialRate } from '@/src/types';

export function SuppliersPage() {
  const {
    suppliers,
    projects,
    purchaseOrders,
    expenses,
    supplierRates,
    catalogueMaterials,
    suppliersLoading,
    suppliersError,
    refreshSuppliers,
    createSupplier,
    updateSupplier,
    recordSupplierRate,
  } = useBuildFlow();

  const [selectedSupplierId, setSelectedSupplierId] = useState(suppliers[0]?.id ?? '');
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [selectedMaterialHistory, setSelectedMaterialHistory] = useState<{
    materialName: string;
    unit: string;
    history: SupplierMaterialRate[];
  } | null>(null);

  // Supplier Add / Edit Form State
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supName, setSupName] = useState('');
  const [supCategory, setSupCategory] = useState('Building Materials');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('+91 ');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supGst, setSupGst] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [supSubmitting, setSupSubmitting] = useState(false);
  const [supError, setSupError] = useState('');

  // Rate Form State
  const [rateSupplierId, setRateSupplierId] = useState(suppliers[0]?.id ?? '');
  const [rateMaterialName, setRateMaterialName] = useState('');
  const [rateCategory, setRateCategory] = useState('Cement');
  const [rateValue, setRateValue] = useState('');
  const [rateUnit, setRateUnit] = useState('Bags');
  const [rateDate, setRateDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rateProjectId, setRateProjectId] = useState('');
  const [rateLocation, setRateLocation] = useState('');
  const [rateAttachment, setRateAttachment] = useState('');
  const [rateNotes, setRateNotes] = useState('');
  const [rateSubmitting, setRateSubmitting] = useState(false);
  const [rateError, setRateError] = useState('');

  const selectedSupplier =
    suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0];

  const supplierPos = useMemo(
    () => purchaseOrders.filter((po) => po.supplierId === selectedSupplier?.id),
    [purchaseOrders, selectedSupplier],
  );

  const supplierBills = useMemo(
    () => expenses.filter((e) => e.supplierId === selectedSupplier?.id),
    [expenses, selectedSupplier],
  );

  // Group all supplier rates by normalized material and unit for comprehensive comparison
  const rateComparisons = useMemo(() => {
    const groups = new Map<string, SupplierMaterialRate[]>();

    for (const r of supplierRates) {
      const matName = r.materialName || 'Unknown Material';
      const unit = r.unit || 'Units';
      const key = `${matName.toLowerCase().trim()}|${unit.toLowerCase().trim()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }

    return Array.from(groups.entries()).map(([key, rates]) => {
      const [normalizedName, normalizedUnit] = key.split('|');

      // Sort by date desc for historical timeline
      const sortedHistory = [...rates].sort((a, b) => {
        const da = a.rateDate || a.lastQuotedDate || '';
        const db = b.rateDate || b.lastQuotedDate || '';
        return db.localeCompare(da);
      });

      // Latest quote per supplier
      const latestPerSupplierMap = new Map<string, SupplierMaterialRate>();
      for (const r of sortedHistory) {
        if (!latestPerSupplierMap.has(r.supplierId)) {
          latestPerSupplierMap.set(r.supplierId, r);
        }
      }

      const activeQuotes = Array.from(latestPerSupplierMap.values()).map((q) => {
        const sup = suppliers.find((s) => s.id === q.supplierId);
        return {
          ...q,
          supplierName: sup?.name || q.supplierName || 'Unknown Supplier',
          supplierPhone: sup?.phone,
          unitPrice: Number(q.rate ?? q.unitPrice ?? 0),
        };
      });

      const numericRates = activeQuotes.map((q) => q.unitPrice).filter((v) => v > 0);
      const minRate = numericRates.length ? Math.min(...numericRates) : 0;
      const maxRate = numericRates.length ? Math.max(...numericRates) : 0;
      const avgRate = numericRates.length
        ? Math.round((numericRates.reduce((a, b) => a + b, 0) / numericRates.length) * 100) / 100
        : 0;

      const lowestSupplier = activeQuotes.find((q) => q.unitPrice === minRate);

      return {
        materialName: rates[0].materialName || normalizedName,
        category: rates[0].category || 'Materials',
        unit: rates[0].unit || normalizedUnit,
        suppliersCount: activeQuotes.length,
        minRate,
        maxRate,
        avgRate,
        lowestSupplier,
        quotes: activeQuotes.sort((a, b) => a.unitPrice - b.unitPrice),
        history: sortedHistory,
      };
    });
  }, [supplierRates, suppliers]);

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRateError('');
    const numRate = Number(rateValue);

    if (!rateSupplierId || !rateMaterialName.trim() || !rateUnit.trim() || !numRate || numRate <= 0) {
      setRateError('Please enter a valid supplier, material name, positive rate, and unit.');
      return;
    }

    try {
      setRateSubmitting(true);
      await recordSupplierRate({
        supplierId: rateSupplierId,
        materialName: rateMaterialName.trim(),
        category: rateCategory,
        rate: numRate,
        unit: rateUnit.trim(),
        rateDate: rateDate,
        projectId: rateProjectId || undefined,
        location: rateLocation.trim() || undefined,
        notes: rateNotes.trim() || undefined,
        attachmentUrl: rateAttachment.trim() || undefined,
      });

      setRateModalOpen(false);
      setRateMaterialName('');
      setRateValue('');
      setRateNotes('');
      setRateAttachment('');
    } catch (err: any) {
      console.error('Failed to record supplier rate:', err);
      setRateError(err.message || 'Failed to save rate record');
    } finally {
      setRateSubmitting(false);
    }
  };

  const openAddSupplier = () => {
    setEditingSupplierId(null);
    setSupName('');
    setSupCategory('Building Materials');
    setSupContact('');
    setSupPhone('+91 ');
    setSupEmail('');
    setSupAddress('');
    setSupGst('');
    setSupNotes('');
    setSupError('');
    setSupplierModalOpen(true);
  };

  const openEditSupplier = (sup: any) => {
    setEditingSupplierId(sup.id);
    setSupName(sup.name || '');
    setSupCategory(sup.category || 'Building Materials');
    setSupContact(sup.contactPerson || '');
    setSupPhone(sup.phone || '+91 ');
    setSupEmail(sup.email || '');
    setSupAddress(sup.address || '');
    setSupGst(sup.gstNumber || '');
    setSupNotes(sup.notes || '');
    setSupError('');
    setSupplierModalOpen(true);
  };

  const handleSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupError('');
    if (!supName.trim()) {
      setSupError('Please enter a valid supplier / vendor name.');
      return;
    }

    try {
      setSupSubmitting(true);
      if (editingSupplierId) {
        await updateSupplier(editingSupplierId, {
          name: supName.trim(),
          category: supCategory.trim() || undefined,
          contactPerson: supContact.trim() || undefined,
          phone: supPhone.trim() || undefined,
          email: supEmail.trim() || undefined,
          address: supAddress.trim() || undefined,
          gstNumber: supGst.trim() || undefined,
          notes: supNotes.trim() || undefined,
        });
      } else {
        const created = await createSupplier({
          name: supName.trim(),
          category: supCategory.trim() || undefined,
          contactPerson: supContact.trim() || undefined,
          phone: supPhone.trim() || undefined,
          email: supEmail.trim() || undefined,
          address: supAddress.trim() || undefined,
          gstNumber: supGst.trim() || undefined,
          notes: supNotes.trim() || undefined,
        });
        setSelectedSupplierId(created.id);
      }
      setSupplierModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save supplier:', err);
      setSupError(err.message || 'Failed to save supplier record');
    } finally {
      setSupSubmitting(false);
    }
  };

  const openAddRateForMaterial = (matName?: string, unit?: string, category?: string) => {
    if (matName) setRateMaterialName(matName);
    if (unit) setRateUnit(unit);
    if (category) setRateCategory(category);
    setRateModalOpen(true);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Suppliers & Construction Material Rates"
        description="Record vendor quotations, track historical rate changes without overwriting past prices, and compare materials across suppliers."
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={openAddSupplier}>
              <Plus className="h-4 w-4 mr-1.5" />
              Add Supplier / Vendor
            </Button>
            <Button size="sm" onClick={() => openAddRateForMaterial()}>
              <Plus className="h-4 w-4 mr-1.5" />
              Record Supplier Rate
            </Button>
          </div>
        }
      />

      {/* Summary Strip */}
      {suppliersError && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">
          <span>Failed to load suppliers from server: {suppliersError}</span>
          <Button variant="outline" size="sm" onClick={() => refreshSuppliers()}>
            Retry
          </Button>
        </div>
      )}
      {suppliersLoading && (
        <div className="mb-4 py-4 text-center text-sm text-muted-foreground">
          Loading suppliers and rate cards from server...
        </div>
      )}

      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Active Vendors</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
            {suppliers.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Tracked Material Quotes</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
            {rateComparisons.length} materials
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Total Rate Records Retained</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#2563EB] tabular-nums">
            {supplierRates.length} entries
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Total Purchase Orders</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
            {purchaseOrders.length} orders
          </p>
        </Card>
      </div>

      <Tabs defaultValue="comparison">
        <TabsList>
          <TabsTrigger value="comparison">Rate History &amp; Price Comparison</TabsTrigger>
          <TabsTrigger value="directory">Suppliers Directory &amp; Orders</TabsTrigger>
        </TabsList>

        {/* ── TAB 1: Rate History & Price Comparison ── */}
        <TabsContent value="comparison" className="space-y-4">
          <Card>
            <CardHeader className="border-b border-[#F1F5F9] flex flex-row items-center justify-between pb-4">
              <div>
                <CardTitle className="text-base font-semibold">Material Rate Comparison &amp; History</CardTitle>
                <CardDescription className="text-xs">
                  Compare current vendor quotes, spot the lowest rates, and trace historical rate movements.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => openAddRateForMaterial()}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Quoted Rate
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Material &amp; Category</TableHead>
                    <TableHead>Unit</TableHead>
                    <TableHead>Lowest Rate</TableHead>
                    <TableHead>Average Rate</TableHead>
                    <TableHead>Highest Rate</TableHead>
                    <TableHead>Quoted Suppliers</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rateComparisons.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-sm text-[#64748B]">
                        No supplier rates recorded yet. Click &ldquo;Record Supplier Rate&rdquo; above to record your first vendor quote.
                      </TableCell>
                    </TableRow>
                  ) : (
                    rateComparisons.map((row) => (
                      <TableRow key={`${row.materialName}-${row.unit}`}>
                        <TableCell>
                          <p className="font-medium text-[#0F172A]">{row.materialName}</p>
                          <span className="inline-flex items-center gap-1 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium text-[#475569]">
                            <Tag className="h-3 w-3" />
                            {row.category}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#475569]">{row.unit}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-[#15803D] tabular-nums">
                              {formatINR(row.minRate)}
                            </span>
                            <Badge variant="green" className="bg-[#DCFCE7] text-[#15803D] border-[#86EFAC] text-[10px] px-1 py-0">
                              <TrendingDown className="h-3 w-3 mr-0.5" /> Best
                            </Badge>
                          </div>
                          {row.lowestSupplier && (
                            <p className="text-[11px] text-[#64748B] mt-0.5 truncate max-w-[130px]">
                              {row.lowestSupplier.supplierName}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                            {formatINR(row.avgRate)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-medium text-[#B45309] tabular-nums">
                              {formatINR(row.maxRate)}
                            </span>
                            <TrendingUp className="h-3.5 w-3.5 text-[#B45309]" />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            {row.quotes.map((q) => (
                              <div key={q.id} className="flex items-center justify-between gap-3 text-xs">
                                <span className="text-[#334155] font-medium truncate max-w-[150px]">
                                  {q.supplierName}
                                </span>
                                <span className="font-mono tabular-nums text-[#0F172A] font-semibold">
                                  {formatINR(q.unitPrice)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-xs h-7 px-2"
                              onClick={() => {
                                setSelectedMaterialHistory({
                                  materialName: row.materialName,
                                  unit: row.unit,
                                  history: row.history,
                                });
                                setHistoryModalOpen(true);
                              }}
                            >
                              <History className="h-3.5 w-3.5 mr-1" />
                              History ({row.history.length})
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs h-7 px-2"
                              onClick={() => openAddRateForMaterial(row.materialName, row.unit, row.category)}
                            >
                              + New Quote
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── TAB 2: Suppliers Directory & Orders ── */}
        <TabsContent value="directory">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Supplier List */}
            <Card className="lg:col-span-5">
              <CardHeader className="border-b border-[#F1F5F9]">
                <CardTitle className="text-base font-semibold">Vendor Directory</CardTitle>
                <CardDescription className="text-xs">Select a supplier to inspect orders and rate cards</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-[#F1F5F9]">
                  {suppliers.map((sup) => {
                    const active = sup.id === selectedSupplier?.id;
                    const orderCount = purchaseOrders.filter((po) => po.supplierId === sup.id).length;
                    return (
                      <li
                        key={sup.id}
                        onClick={() => setSelectedSupplierId(sup.id)}
                        className={`cursor-pointer px-4 py-3.5 transition-colors ${
                          active ? 'bg-[#F8FAFC] border-l-4 border-l-[#2563EB]' : 'hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <p className="font-medium text-sm text-[#0F172A]">{sup.name}</p>
                            <span className="text-xs text-[#64748B] flex items-center gap-1 mt-0.5">
                              <Building2 className="h-3 w-3" />
                              {sup.category || 'General Supplier'} · {sup.city || 'Bangalore'}
                            </span>
                          </div>
                          <Badge variant="neutral" className="text-xs">
                            {orderCount} Orders
                          </Badge>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>

            {/* Supplier Details & Orders */}
            {selectedSupplier && (
              <div className="lg:col-span-7 space-y-4">
                <Card>
                  <CardHeader className="border-b border-[#F1F5F9] pb-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <CardTitle className="text-base font-semibold">{selectedSupplier.name}</CardTitle>
                        <CardDescription className="text-xs flex items-center gap-2 mt-0.5">
                          {selectedSupplier.contactPerson && (
                            <span>Contact: {selectedSupplier.contactPerson}</span>
                          )}
                          {selectedSupplier.phone && (
                            <span className="flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {selectedSupplier.phone}
                            </span>
                          )}
                          {selectedSupplier.address && (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3" /> {selectedSupplier.address}
                            </span>
                          )}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditSupplier(selectedSupplier)}
                        >
                          <Pencil className="h-3.5 w-3.5 mr-1" />
                          Edit Details
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRateSupplierId(selectedSupplier.id);
                            setRateModalOpen(true);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          Add Rate Quote
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4">
                    <h4 className="text-xs font-semibold text-[#0F172A] mb-2 uppercase tracking-wide">
                      Recorded Orders ({supplierPos.length})
                    </h4>
                    {supplierPos.length === 0 ? (
                      <p className="text-xs text-[#64748B] py-3">No orders placed with this supplier yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {supplierPos.map((po) => (
                          <div
                            key={po.id}
                            className="flex items-center justify-between rounded border border-[#E2E8F0] p-3 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-[#0F172A]">{po.poNumber}</p>
                              <p className="text-[#64748B] text-[11px] mt-0.5">
                                Order Date: {formatIndianDate(po.orderDate)} · Status: {po.status}
                              </p>
                              <p className="text-[#475569] text-[11px]">
                                {po.items.length} line items: {po.items.map((i) => `${i.materialName} (${i.orderedQuantity} ${i.unit})`).join(', ')}
                              </p>
                            </div>
                            <div className="text-right">
                              <span className="font-mono font-bold text-[#0F172A]">
                                {formatINR(po.totalAmount)}
                              </span>
                              <p className="text-[10px] text-[#64748B]">Recorded Value</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* ── Dialog: Record Supplier Rate ── */}
      <Dialog open={rateModalOpen} onOpenChange={setRateModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record Supplier Quoted Rate</DialogTitle>
            <DialogDescription>
              Record material rates quoted by suppliers for price comparison. Historical records are preserved.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRateSubmit} className="space-y-4">
            {rateError && (
              <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                {rateError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Supplier *</Label>
                <Select value={rateSupplierId} onValueChange={setRateSupplierId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select Supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>Category *</Label>
                <Select value={rateCategory} onValueChange={setRateCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['Cement', 'Steel', 'Sand', 'Aggregates', 'Bricks', 'Electrical', 'Plumbing', 'Paint', 'Tiles', 'Wood', 'Other'].map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label>Material Name *</Label>
              <Input
                value={rateMaterialName}
                onChange={(e) => setRateMaterialName(e.target.value)}
                placeholder="e.g. UltraTech PPC 53 Grade Cement, 12mm Fe500 TMT Steel"
                required
              />
              {catalogueMaterials.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  <span className="text-[10px] text-[#64748B] mr-1">Suggestions:</span>
                  {catalogueMaterials.slice(0, 4).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setRateMaterialName(m.name);
                        setRateUnit(m.unit);
                        setRateCategory(m.category);
                      }}
                      className="text-[10px] rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[#334155] hover:bg-[#E2E8F0]"
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Rate (₹) *</Label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  value={rateValue}
                  onChange={(e) => setRateValue(e.target.value)}
                  placeholder="380"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label>Unit *</Label>
                <Input
                  value={rateUnit}
                  onChange={(e) => setRateUnit(e.target.value)}
                  placeholder="Bags, Tonnes, Cft"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label>Rate Date</Label>
                <Input
                  type="date"
                  value={rateDate}
                  onChange={(e) => setRateDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Project / Location (Optional)</Label>
                <Input
                  value={rateLocation}
                  onChange={(e) => setRateLocation(e.target.value)}
                  placeholder="e.g. Whitefield Site, North Bengaluru"
                />
              </div>

              <div className="space-y-1">
                <Label>Quotation / Bill File Ref</Label>
                <Input
                  value={rateAttachment}
                  onChange={(e) => setRateAttachment(e.target.value)}
                  placeholder="e.g. Quote_Nov2026.pdf"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Notes &amp; Terms (Optional)</Label>
              <Input
                value={rateNotes}
                onChange={(e) => setRateNotes(e.target.value)}
                placeholder="Includes unloading, 5% bulk discount for >200 bags"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRateModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={rateSubmitting}>
                {rateSubmitting ? 'Saving...' : 'Record Rate'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Historical Rate Timeline ── */}
      <Dialog open={historyModalOpen} onOpenChange={setHistoryModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Rate History — {selectedMaterialHistory?.materialName} ({selectedMaterialHistory?.unit})
            </DialogTitle>
            <DialogDescription>
              Chronological log of all recorded supplier quotes for this material.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[380px] overflow-y-auto space-y-2.5 pr-1">
            {selectedMaterialHistory?.history.map((h) => {
              const sup = suppliers.find((s) => s.id === h.supplierId);
              return (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded border border-[#E2E8F0] p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#0F172A]">{sup?.name || h.supplierName || 'Supplier'}</p>
                    <p className="text-[#64748B] text-[11px] mt-0.5">
                      Quoted Date: {formatIndianDate(h.rateDate || h.lastQuotedDate || '')}
                      {h.location && ` · Location: ${h.location}`}
                    </p>
                    {h.notes && <p className="text-[#475569] text-[11px] italic mt-0.5">{h.notes}</p>}
                    {h.attachmentUrl && (
                      <span className="text-[10px] text-[#2563EB] mt-0.5 block">
                        Attachment: {h.attachmentUrl}
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-base font-bold text-[#15803D] tabular-nums">
                      {formatINR(Number(h.rate ?? h.unitPrice ?? 0))}
                    </span>
                    <p className="text-[10px] text-[#64748B]">per {h.unit || selectedMaterialHistory.unit}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ── Dialog: Add / Edit Supplier / Vendor ── */}
      <Dialog open={supplierModalOpen} onOpenChange={setSupplierModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingSupplierId ? 'Edit Supplier Details' : 'Add Construction Material Supplier'}
            </DialogTitle>
            <DialogDescription>
              Register vendor contact information, materials category, and billing profile.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSupplierSubmit} className="space-y-3.5">
            {supError && (
              <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                {supError}
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="sup-name" className="text-xs">
                Vendor / Business Name *
              </Label>
              <Input
                id="sup-name"
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                placeholder="e.g. Apex Ready-Mix & Aggregates"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sup-category" className="text-xs">
                  Category
                </Label>
                <Input
                  id="sup-category"
                  value={supCategory}
                  onChange={(e) => setSupCategory(e.target.value)}
                  placeholder="e.g. Cement, Steel, Sand"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="sup-contact" className="text-xs">
                  Contact Person
                </Label>
                <Input
                  id="sup-contact"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sup-phone" className="text-xs">
                  Phone Number
                </Label>
                <Input
                  id="sup-phone"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="+91 98450 12345"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="sup-email" className="text-xs">
                  Email
                </Label>
                <Input
                  id="sup-email"
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="sales@apexsupplies.com"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="sup-address" className="text-xs">
                Yard / Delivery Address
              </Label>
              <Input
                id="sup-address"
                value={supAddress}
                onChange={(e) => setSupAddress(e.target.value)}
                placeholder="Plot 14, Industrial Estate, Bengaluru"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="sup-gst" className="text-xs">
                GSTIN / Tax ID
              </Label>
              <Input
                id="sup-gst"
                value={supGst}
                onChange={(e) => setSupGst(e.target.value)}
                placeholder="29AAAAA0000A1Z5"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="sup-notes" className="text-xs">
                Internal Notes / Payment Terms
              </Label>
              <Input
                id="sup-notes"
                value={supNotes}
                onChange={(e) => setSupNotes(e.target.value)}
                placeholder="30 days credit terms, factory direct dispatch"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSupplierModalOpen(false)}
                disabled={supSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={supSubmitting}>
                {supSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>{editingSupplierId ? 'Update Vendor' : 'Save Vendor'}</span>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
