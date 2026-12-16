import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout';
import DataTable from '../components/DataTable';
import { sortParam, type SortState } from '../components/TableSort';
import FormDrawer from '../components/FormDrawer';
import { useFormBaseline } from '../components/unsavedChanges';
import PageState from '../components/PageState';
import ConfirmDialog from '../components/ConfirmDialog';
import AuditTrail from '../components/AuditTrail';
import WorkOrderPanel from '../components/WorkOrderPanel';
import VehicleLeadsPanel from '../components/VehicleLeadsPanel';
import PhotoStudioPanel from '../components/PhotoStudioPanel';
import PaymentPanel from '../components/PaymentPanel';
import StatusTag from '../components/StatusTag';
import VehicleShareDialog from '../components/VehicleShareDialog';
import VehicleThumb from '../components/VehicleThumb';
import VehicleViewDialog from '../components/VehicleViewDialog';
import SharedInventoryView from '../components/SharedInventoryView';
import SaleReturnHistory from '../components/SaleReturnHistory';
import TestDrivePanel from '../components/TestDrivePanel';
import {
  fromCents, hstCentsOn, SALE_RETURN_REASONS, toCents, VEHICLE_TITLES, vehiclesApi,
  taxLineLabel, type SaleFeeLine, type SaleReturnReason, type SaleTaxLine, type SalesTaxRate,
} from '../api/vehicles';
import { customersApi } from '../api/customers';
import { PAYMENT_METHODS } from '../api/payments';
import { cad, dateTimeLocal, enumLabel, MONEY_PATTERN } from '../format';
import { catalogApi, vinDecodeError } from '../api/catalog';
import { listingsApi, checkStatusLabel } from '../api/listings';
import { auditApi } from '../api/audit';
import { codeOf, collectAllPages, fieldErrorsOf, messageOf, statusOf } from '../api/http';
import { describeError } from '../api/errors';
import { isTeamAdmin, useSessionStore } from '../store/session';
import SearchSuggest, { SUGGEST_LIMIT } from '../components/SearchSuggest';
import { groupMakes, isCarfaxUrl, modelYearsFor, vinYearError } from '../vehicleRules';

const SOURCES = ['TRADE_IN', 'AUCTION', 'PRIVATE_PURCHASE', 'OTHER'] as const;
// Unfit is no longer offered when a vehicle is added or edited; a record saved with it keeps
// reading back, and the Condition filter still lists it so those rows stay findable (DMS-31).
const CONDITIONS = ['CERTIFIED', 'AS_IS', 'IRREPARABLE'] as const;
const CONDITION_FILTERS = ['CERTIFIED', 'AS_IS', 'UNFIT', 'IRREPARABLE'] as const;
const BODY_TYPES = ['SEDAN', 'SUV', 'TRUCK', 'MOTORCYCLE', 'COUPE', 'HATCHBACK', 'VAN', 'OTHER'] as const;
const FUEL_TYPES = ['GASOLINE', 'DIESEL', 'HYBRID', 'PLUGIN_HYBRID', 'ELECTRIC', 'OTHER'] as const;

// Gross profit on the pre-tax sale amount: sold price + fees − discount (DMS-30).
function profit(v: { soldPrice?: unknown; soldFeeTotal?: unknown; soldDiscount?: unknown; purchaseCost?: unknown; repairCost?: unknown }) {
  if (v.soldPrice == null || v.soldPrice === '' || v.purchaseCost == null || v.purchaseCost === '') return null;
  return Number(v.soldPrice) + Number(v.soldFeeTotal || 0) - Number(v.soldDiscount || 0)
    - Number(v.purchaseCost) - Number(v.repairCost || 0);
}

// Today's date in the viewer's local zone, as YYYY-MM-DD.
function todayIso() {
  return dateTimeLocal(new Date().toISOString()).slice(0, 10);
}

// Each part of a sale's tax rate in whole cents, rounded on its own as the server does (DMS-32).
function taxCentsOn(netCents: number, rate: SalesTaxRate) {
  return rate.parts.map(part => ({ name: part.name, rate: part.rate, cents: hstCentsOn(netCents, part.rate) }));
}

const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MILEAGE_PATTERN = /^\d{1,7}$/;

type Validation = Record<string, string>;

// `stored` is the vehicle as loaded for edit: its VIN/year and Carfax link are re-checked only when
// changed, as on the server, so a record saved before those rules can still be edited.
function validateForm(
  form: VehicleForm, isSold: boolean,
  stored?: { vin?: string; modelYear?: number; carfaxUrl?: string | null; source?: string; sourceOther?: string | null;
    titleStatus?: string | null; id?: number },
): Validation {
  const e: Validation = {};
  if (isSold) {
    if (!form.conditionCode) e.conditionCode = 'Required';
    return e;
  }
  // DMS-31: the title is required on every vehicle added. A record saved before the title existed
  // keeps editing without one, as an Other vehicle saved before its custom source does.
  if (!form.titleStatus && !(stored?.id != null && !stored.titleStatus)) e.titleStatus = 'Required';
  if (form.mileageKm && (!MILEAGE_PATTERN.test(form.mileageKm) || Number(form.mileageKm) > 2_000_000)) {
    e.mileageKm = 'Mileage must be a whole number from 0 to 2,000,000 km';
  }
  if (form.exteriorColor.length > 40) e.exteriorColor = 'At most 40 characters';
  if (form.stockNumber.length > 20) e.stockNumber = 'At most 20 characters';
  if (form.listPrice && !MONEY_PATTERN.test(form.listPrice)) e.listPrice = 'Must be an amount of 0 or more with at most 2 decimals';
  if (!form.make?.trim() || form.make.length > 50) e.make = form.make ? 'At most 50 characters' : 'Required';
  if (!form.model?.trim() || form.model.length > 50) e.model = form.model ? 'At most 50 characters' : 'Required';
  const year = Number(form.modelYear);
  const maxYear = new Date().getFullYear() + 1;
  if (!Number.isInteger(year) || year < 1900 || year > maxYear) e.modelYear = `Year must be 1900 to ${maxYear}`;
  if (!VIN_PATTERN.test((form.vin || '').toUpperCase())) e.vin = 'VIN must be 17 letters or digits, without I, O or Q';
  else if (!e.modelYear && (form.vin.toUpperCase() !== stored?.vin || year !== stored?.modelYear)) {
    const mismatch = vinYearError(form.vin, year);
    if (mismatch) e.vin = mismatch;
  }
  if (!form.purchaseCost || !MONEY_PATTERN.test(form.purchaseCost)) e.purchaseCost = 'Must be an amount of 0 or more with at most 2 decimals';
  if (!form.addedOn || !DATE_PATTERN.test(form.addedOn) || Number.isNaN(Date.parse(form.addedOn))) {
    e.addedOn = 'Use the format YYYY-MM-DD';
  } else if (form.addedOn > todayIso()) {
    e.addedOn = 'Date cannot be in the future';
  }
  if (form.repairCost && !MONEY_PATTERN.test(form.repairCost)) e.repairCost = 'Must be an amount of 0 or more with at most 2 decimals';
  if (form.carfaxUrl && (form.carfaxUrl.length > 500 || (form.carfaxUrl !== stored?.carfaxUrl && !isCarfaxUrl(form.carfaxUrl)))) {
    e.carfaxUrl = 'Must be an https link on carfax.com or carfax.ca, at most 500 characters';
  }
  if (!form.source) e.source = 'Required';
  // DMS-19: Other needs the user's own source, except on an Other vehicle saved before the field existed.
  if (form.source === 'OTHER') {
    const legacyBlank = stored?.source === 'OTHER' && !stored.sourceOther;
    if (!form.sourceOther.trim() && !legacyBlank) e.sourceOther = 'Enter the source when Other is selected';
    else if (form.sourceOther.trim().length > 100) e.sourceOther = 'At most 100 characters';
  }
  if (form.acquiredFromName.trim().length > 120) e.acquiredFromName = 'At most 120 characters';
  if (form.acquiredFromAddress.trim().length > 255) e.acquiredFromAddress = 'At most 255 characters';
  if (!form.conditionCode) e.conditionCode = 'Required';
  return e;
}

interface VehicleForm {
  make: string; model: string; modelYear: string; vin: string;
  source: string; sourceOther: string; acquiredFromName: string; acquiredFromAddress: string;
  purchaseCost: string; addedOn: string;
  conditionCode: string; titleStatus: string; bodyType: string; repairCost: string; carfaxUrl: string;
  stockNumber: string; mileageKm: string; exteriorColor: string; fuelType: string; listPrice: string;
}

// The search box covers make and model, so there are no separate make and model filters (D-1).
interface Filters {
  q: string; modelYear: string; status: string; condition: string; bodyType: string;
  // sourceOther narrows source OTHER to one custom source name (DMS-19).
  source: string; sourceOther: string;
  openWorkOrdersOnly: boolean;
}

function blankFilters(): Filters {
  return { q: '', modelYear: '', status: '', condition: '', bodyType: '', source: '', sourceOther: '', openWorkOrdersOnly: false };
}

// Filters the user types rather than picks; they are held as a draft until typing pauses.
type TextFilters = Pick<Filters, 'q' | 'modelYear'>;

function blankDrafts(): TextFilters {
  return { q: '', modelYear: '' };
}

function draftsPending(drafts: TextFilters, filters: Filters) {
  return (Object.keys(drafts) as (keyof TextFilters)[]).some(key => drafts[key] !== filters[key]);
}

const ALL_TOUCHED: Record<string, boolean> = {
  make: true, model: true, modelYear: true, vin: true, source: true, sourceOther: true,
  acquiredFromName: true, acquiredFromAddress: true,
  purchaseCost: true, addedOn: true, conditionCode: true, titleStatus: true, bodyType: true, repairCost: true, carfaxUrl: true,
  stockNumber: true, mileageKm: true, exteriorColor: true, fuelType: true, listPrice: true,
};

// Typed filters fire a request only after the user pauses typing (UI-20).
const FILTER_DEBOUNCE_MS = 350;

function blankForm(): VehicleForm {
  return {
    make: '', model: '', modelYear: '', vin: '', source: '', sourceOther: '', acquiredFromName: '', acquiredFromAddress: '',
    purchaseCost: '', addedOn: '', conditionCode: '', titleStatus: '', bodyType: '', repairCost: '', carfaxUrl: '',
    stockNumber: '', mileageKm: '', exteriorColor: '', fuelType: '', listPrice: '',
  };
}

function vehicleToForm(data: any): VehicleForm {
  return {
    make: data.make ?? '', model: data.model ?? '', modelYear: data.modelYear != null ? String(data.modelYear) : '',
    vin: data.vin ?? '', source: data.source ?? '', sourceOther: data.sourceOther ?? '',
    acquiredFromName: data.acquiredFromName ?? '', acquiredFromAddress: data.acquiredFromAddress ?? '',
    purchaseCost: data.purchaseCost != null ? String(data.purchaseCost) : '',
    addedOn: data.addedOn ?? '', conditionCode: data.conditionCode ?? '', titleStatus: data.titleStatus ?? '',
    bodyType: data.bodyType ?? 'OTHER',
    repairCost: data.repairCost != null ? String(data.repairCost) : '', carfaxUrl: data.carfaxUrl ?? '',
    stockNumber: data.stockNumber ?? '', mileageKm: data.mileageKm != null ? String(data.mileageKm) : '',
    exteriorColor: data.exteriorColor ?? '', fuelType: data.fuelType ?? '',
    listPrice: data.listPrice != null ? String(data.listPrice) : '',
  };
}

function mapWrite(e: unknown) {
  const code = codeOf(e);
  const status = statusOf(e);
  if (code === 'VIN_DUP') return 'VIN already in this dealership. Search the inventory for this VIN and edit that vehicle instead.';
  if (code === 'VALIDATION') return messageOf(e, 'Check required fields: some fields are missing or invalid.');
  if (code === 'SOLD_LOCKED') return 'This vehicle is sold. Make, model, year, VIN, source, purchase cost, date added, repair cost, the Carfax link, and the listing details are locked, and it cannot be sold again.';
  if (code === 'VERSION_CONFLICT') return 'Refresh and retry: someone else changed this record after you opened it. Reopen it to load the latest version, then make your change again.';
  if (code === 'SOLD_PAIR_REQUIRED') return 'Sold date and price are required together. Enter both, with a price above $0.';
  if (code === 'WORK_ORDERS_OPEN') return 'Finish or cancel open work orders before selling. Open the vehicle\'s Work orders section to close them.';
  if (code === 'VEHICLE_ALREADY_LINKED') return messageOf(e, 'This vehicle is linked to another customer. Choose that customer or unlink first.');
  if (status === 404 || code === 'NOT_FOUND') return 'Vehicle not found. It may have been deleted by a colleague; refresh the list.';
  return describeError(e, 'save vehicle');
}

function mapReturn(e: unknown) {
  if (codeOf(e) === 'PAYMENTS_RECORDED') return 'This sale has recorded payments. Refund them and remove them from the Payments section, then return the vehicle.';
  return mapWrite(e);
}

/** Sell-dialog buyer choice for a buyer who is not a CRM customer. */
const OTHER_BUYER = 'OTHER';
/** Sell-dialog buyer choice that adds the buyer to the CRM with the sale (CRM-13). */
const NEW_BUYER = 'NEW';

/** A fee line while the dealer is typing it: the amount is still text. */
interface FeeDraft { name: string; amount: string }

/** The sell dialog's form; fees are the dealer's own named lines (DMS-30). */
interface SellForm {
  soldOn: string; soldPrice: string; discount: string; hstRate: string;
  titleStatus: string; conditionCode: string; buyerId: string; buyerName: string;
  amountReceived: string; amountReceivedMethod: string;
  fees: FeeDraft[];
  newCustomer: { name: string; email: string; phone: string; homeAddress: string };
}

function blankSellForm(linkedId?: number | null): SellForm {
  return {
    soldOn: '', soldPrice: '', discount: '', hstRate: '',
    titleStatus: '', conditionCode: '', buyerId: linkedId != null ? String(linkedId) : '', buyerName: '',
    amountReceived: '', amountReceivedMethod: 'CASH',
    fees: [],
    newCustomer: { name: '', email: '', phone: '', homeAddress: '' },
  };
}

const yearOptions = Array.from({ length: new Date().getFullYear() + 2 - 1900 }, (_, i) => new Date().getFullYear() + 1 - i);

/**
 * Dealership inventory: search, add, edit, sell and return vehicles, with workshop, photos, and
 * payments. The owner, a manager, or a sales member they allow can switch to the read-only
 * inventory of other dealerships (DMS-21, DMS-26).
 */
export default function DmsPage() {
  const session = useSessionStore();
  // Record history and sale returns are for the owner and managers (AUD-17, DMS-25); a sales member
  // never calls the audit API.
  const canManage = isTeamAdmin(session.dealerRole);
  const canSeeShared = session.sharedInventoryAccess;
  const [inventoryView, setInventoryView] = useState<'mine' | 'shared'>('mine');
  // The vehicle in the read-only View pop-up (DMS-22); shared marks another dealership's vehicle.
  const [viewing, setViewing] = useState<{ id: number; shared: boolean } | null>(null);
  const closeView = useCallback(() => setViewing(null), []);
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<SortState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const [filters, setFilters] = useState<Filters>(blankFilters());
  const [drafts, setDrafts] = useState<TextFilters>(blankDrafts());
  const [makeOptions, setMakeOptions] = useState<string[]>([]);
  const [catalogError, setCatalogError] = useState('');
  // Custom source names already entered for Other (DMS-19): the second-level filter and form suggestions.
  const [sourceOtherOptions, setSourceOtherOptions] = useState<string[]>([]);

  const [drawer, setDrawer] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [form, setForm] = useState<VehicleForm>(blankForm());
  const vehicleBaseline = useFormBaseline(form);
  const [formError, setFormError] = useState('');
  // Success line after a save: in the drawer after an edit, on the page after an add closes it.
  const [saveNotice, setSaveNotice] = useState('');
  const [validationErrors, setValidationErrors] = useState<Validation>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [vinFacts, setVinFacts] = useState('');
  const [decoding, setDecoding] = useState(false);
  const [adStatus, setAdStatus] = useState('');
  const [audit, setAudit] = useState<any[]>([]);
  const [auditPage, setAuditPage] = useState(0);
  const [auditTotal, setAuditTotal] = useState(0);
  // Server-side sort of the whole record history (CR-020); null is newest first.
  const [auditSort, setAuditSort] = useState<SortState | null>(null);

  const [formModelOptions, setFormModelOptions] = useState<string[]>([]);

  const [sellOpen, setSellOpen] = useState(false);
  const [shareId, setShareId] = useState<number | null>(null);
  const closeShare = useCallback(() => setShareId(null), []);
  // buyerId is a CRM customer id, NEW_BUYER to add one with the sale, or OTHER_BUYER with a
  // typed buyerName (D-10).
  const [sellForm, setSellForm] = useState<SellForm>(blankSellForm());
  const [buyers, setBuyers] = useState<any[]>([]);
  const [sellError, setSellError] = useState('');
  // The dealership's default tax rate and the rates a sale may carry (DMS-32); null until loaded.
  const [salesTax, setSalesTax] = useState<{ rate: number; rates: SalesTaxRate[] } | null>(null);
  // Return-to-inventory dialog (DMS-25).
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnForm, setReturnForm] = useState<{ reason: SaleReturnReason | ''; note: string }>({ reason: '', note: '' });
  const [returnError, setReturnError] = useState('');
  const [returnCount, setReturnCount] = useState(0);

  const listSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  const load = useCallback(async (p?: number) => {
    const seq = ++listSeqRef.current;
    const usePage = p ?? page;
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const r = await vehiclesApi.list({ ...filters, sort: sortParam(sort), page: usePage, size: 10 });
      if (seq !== listSeqRef.current) return;
      setRows(r.data.items || []);
      setTotal(r.data.totalElements || 0);
    } catch (e) {
      if (seq !== listSeqRef.current) return;
      if (statusOf(e) === 403 || codeOf(e) === 'FORBIDDEN') setForbidden(true);
      else setError(describeError(e, 'load vehicles'));
      setRows([]);
    } finally {
      if (seq === listSeqRef.current) setLoading(false);
    }
  }, [filters, page, sort]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    catalogApi.makes().then(r => setMakeOptions(r.data)).catch(() => setCatalogError('Vehicle catalog unavailable; type a make and model instead.'));
    loadSourceOtherOptions();
  }, []);

  // A failure only leaves the second-level filter with "All other" and the form without suggestions.
  function loadSourceOtherOptions() {
    vehiclesApi.sourceOtherOptions().then(r => {
      setSourceOtherOptions(r.data);
      // Deleting or renaming the last vehicle of the selected custom source drops that name from
      // the list. The select then falls back to "All other" while the query would still send the
      // old name, so the table would look empty although other Other-source vehicles remain.
      // Clear it like any other filter change (UI-20).
      if (filters.sourceOther && !r.data.includes(filters.sourceOther)) changeFilter({ sourceOther: '' });
    }).catch(() => setSourceOtherOptions([]));
  }

  useEffect(() => {
    if (!draftsPending(drafts, filters)) return;
    const timer = setTimeout(() => {
      setFilters(f => ({ ...f, ...drafts }));
      setPage(0);
    }, FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [drafts, filters]);

  useEffect(() => {
    const vehicleId = searchParams.get('vehicleId');
    if (vehicleId) {
      const id = Number(vehicleId);
      if (Number.isFinite(id)) void openEdit(id);
    }
  }, [searchParams.get('vehicleId')]);

  // Any filter change restarts at the first page, otherwise the new result set is queried at an
  // offset that no longer exists and the table looks empty (UI-20).
  function changeFilter(patch: Partial<Filters>) {
    setFilters(f => ({ ...f, ...patch }));
    setPage(0);
  }

  function applySearch() {
    setPage(0);
    if (draftsPending(drafts, filters)) setFilters(f => ({ ...f, ...drafts }));
    else void load(0);
  }

  function resetFilters() {
    setFilters(blankFilters());
    setDrafts(blankDrafts());
    setPage(0);
  }

  async function onFormMakeChange(make: string) {
    applyForm({ ...form, make, model: '' }, { ...touched, make: true });
    setFormModelOptions([]);
    if (!make) return;
    try {
      const models = (await catalogApi.models(make)).data;
      setFormModelOptions(models);
    } catch (e) {
      setCatalogError(describeError(e, 'load models'));
    }
  }

  function openCreate() {
    detailSeqRef.current++;
    setEdit(null);
    const blank = blankForm();
    setForm(blank);
    vehicleBaseline.reset(blank);
    setFormModelOptions([]);
    setVinFacts('');
    setFormError('');
    setSaveNotice('');
    setValidationErrors({});
    setTouched({});
    setServerErrors({});
    setAudit([]);
    setAdStatus('');
    setDrawer(true);
  }

  async function openEdit(id: number) {
    const seq = ++detailSeqRef.current;
    setFormError('');
    setSaveNotice('');
    setValidationErrors({});
    setTouched({});
    setServerErrors({});
    setAudit([]);
    setAdStatus('');
    try {
      const r = await vehiclesApi.get(id);
      if (seq !== detailSeqRef.current) return;
      setEdit(r.data);
      const loaded = vehicleToForm(r.data);
      setForm(loaded);
      vehicleBaseline.reset(loaded);
      setFormModelOptions([]);
      if (r.data.make) {
        catalogApi.models(r.data.make)
          .then(mr => setFormModelOptions(mr.data))
          .catch((e) => setCatalogError(describeError(e, 'load models')));
      }
      setDrawer(true);
      loadAdStatus(id, seq);
      loadAudit(id, seq);
    } catch (e) {
      if (seq !== detailSeqRef.current) return;
      setEdit(null);
      setForm(blankForm());
      setDrawer(false);
      const missing = statusOf(e) === 404 || codeOf(e) === 'NOT_FOUND';
      setError(missing ? 'Vehicle not found. It may have been deleted; refresh the list.' : describeError(e, 'load vehicle'));
    }
  }

  async function loadAdStatus(id: number, seq: number) {
    try {
      const r = await listingsApi.get(id);
      if (seq !== detailSeqRef.current) return;
      setAdStatus(r.data.checkStatus || 'NOT_CHECKED');
    } catch {
      if (seq !== detailSeqRef.current) return;
      setAdStatus('');
    }
  }

  async function loadAudit(id: number, seq: number, page = 0, sort = auditSort) {
    if (!canManage) return;
    try {
      const r = await auditApi.list({ entityType: 'VEHICLE', entityId: id, page, size: 10, sort: sortParam(sort) });
      if (seq !== detailSeqRef.current) return;
      setAudit(r.data.items || []);
      setAuditPage(r.data.page ?? page);
      setAuditTotal(r.data.totalElements ?? 0);
    } catch {
      if (seq !== detailSeqRef.current) return;
      setAudit([]);
      setAuditTotal(0);
    }
  }

  async function save() {
    setFormError('');
    setSaveNotice('');
    setServerErrors({});
    const isSold = edit?.status === 'SOLD';
    const errors = validateForm(form, isSold, edit);
    setTouched(ALL_TOUCHED);
    setValidationErrors(errors);
    if (Object.keys(errors).length) return;

    if (saving) return;
    setSaving(true);
    const seq = detailSeqRef.current;
    const payload = isSold ? { ...form } : { ...form, vin: form.vin.trim().toUpperCase() };
    try {
      if (edit) {
        const saved = await vehiclesApi.update(edit.id, { ...payload, version: edit.version });
        if (seq !== detailSeqRef.current) { await load(); return; }
        setEdit(saved.data);
        const savedForm = vehicleToForm(saved.data);
        setForm(savedForm);
        vehicleBaseline.reset(savedForm);
        setSaveNotice('Vehicle saved.');
        loadAdStatus(saved.data.id, seq);
        loadAudit(saved.data.id, seq);
      } else {
        await vehiclesApi.create(payload);
        if (seq !== detailSeqRef.current) { await load(); return; }
        setDrawer(false);
        setSaveNotice('Vehicle added.');
      }
      // Saving to or away from Other can add or drop a custom source name.
      if (form.source === 'OTHER' || edit?.source === 'OTHER') loadSourceOtherOptions();
      await load();
    } catch (e) {
      if (seq !== detailSeqRef.current) return;
      if (codeOf(e) === 'VALIDATION') setServerErrors(fieldErrorsOf(e));
      // VIN_DUP carries no fieldErrors, but it is about one field and belongs under it (UI-21).
      if (codeOf(e) === 'VIN_DUP') setServerErrors({ vin: mapWrite(e) });
      setFormError(mapWrite(e));
    } finally {
      setSaving(false);
    }
  }

  async function removeVehicle() {
    if (!edit || !window.confirm('Delete this vehicle from active inventory? Its listing, closed work orders, and audit history are kept.')) return;
    try {
      await vehiclesApi.delete(edit.id);
      setDrawer(false);
      setEdit(null);
      loadSourceOtherOptions();
      await load();
    } catch (e) {
      setFormError(describeError(e, 'delete vehicle'));
    }
  }

  async function refreshAfterWorkOrder() {
    const seq = detailSeqRef.current;
    const id = edit?.id;
    if (!id) return;
    try {
      const r = await vehiclesApi.get(id);
      if (seq !== detailSeqRef.current) return;
      setEdit(r.data);
      const repairCost = r.data.repairCost != null ? String(r.data.repairCost) : '';
      setForm(prev => ({ ...prev, repairCost }));
      vehicleBaseline.reset(prev => prev && { ...prev, repairCost });
      loadAudit(id, seq);
    } catch { /* panel shows its own error */ }
    await load();
  }

  function beginSell(vehicle: any = edit) {
    setSellError('');
    // A vehicle already linked in CRM is the buyer the dialog starts on; the dealer may pick
    // another, and the server says so if that customer's link has to be removed first.
    setSellForm(blankSellForm(vehicle?.linkedCustomer?.id));
    setSellOpen(true);
    collectAllPages<any>((p) => customersApi.list({ page: p, size: 100 }))
      .then(setBuyers).catch(() => setBuyers([]));
    if (salesTax == null) {
      vehiclesApi.salesTax()
        .then(r => {
          setSalesTax({ rate: r.data.rate, rates: r.data.rates });
          // The dealership's own rate is what the dialog starts on; the dealer may pick another.
          setSellForm(f => ({ ...f, hstRate: String(r.data.rate) }));
        })
        .catch(() => setSalesTax(null));
    } else {
      setSellForm(f => ({ ...f, hstRate: String(salesTax.rate) }));
    }
  }

  async function openSell(id: number) {
    const seq = ++detailSeqRef.current;
    try {
      const r = await vehiclesApi.get(id);
      if (seq !== detailSeqRef.current) return;
      setEdit(r.data);
      setForm(vehicleToForm(r.data));
      setValidationErrors({});
      setTouched({});
      beginSell(r.data);
    } catch (e) {
      if (seq !== detailSeqRef.current) return;
      const missing = statusOf(e) === 404 || codeOf(e) === 'NOT_FOUND';
      setError(missing ? 'Vehicle not found. It may have been deleted; refresh the list.' : describeError(e, 'open sale'));
    }
  }

  // Fee-line editing: the dealer names each line and the sale carries as many as they need (DMS-30).
  const addFee = () => setSellForm(f => ({ ...f, fees: [...f.fees, { name: '', amount: '' }] }));
  const removeFee = (index: number) =>
    setSellForm(f => ({ ...f, fees: f.fees.filter((_, i) => i !== index) }));
  const updateFee = (index: number, patch: Partial<FeeDraft>) =>
    setSellForm(f => ({ ...f, fees: f.fees.map((line, i) => i === index ? { ...line, ...patch } : line) }));

  async function sell() {
    setSellError('');
    const soldOn = sellForm.soldOn.trim();
    const priceText = sellForm.soldPrice.trim();
    const price = Number(priceText);
    if (!soldOn || !priceText) { setSellError('Sold date and price are required together'); return; }
    if (!MONEY_PATTERN.test(priceText) || price <= 0) { setSellError('Sold price must be more than 0 with at most 2 decimals'); return; }
    if (!sellForm.titleStatus) { setSellError('Choose the title the vehicle is sold with'); return; }

    // Every fee line needs a name and an amount of 0 or more. The amounts are summed and
    // compared as whole cents: adding them as decimals drifts, and a discount of 10,000.10 then
    // reads as more than a price of 10,000.05 plus a fee of 0.05.
    const fees: SaleFeeLine[] = [];
    let feeCents = 0;
    for (const line of sellForm.fees) {
      const name = line.name.trim();
      const amountText = line.amount.trim();
      if (!name) { setSellError('Name each fee, or remove the empty line'); return; }
      if (!MONEY_PATTERN.test(amountText)) { setSellError(`Fee "${name}" must be 0 or more with at most 2 decimals`); return; }
      feeCents += toCents(Number(amountText));
      fees.push({ name, amount: Number(amountText) });
    }

    const discountText = sellForm.discount.trim();
    if (discountText && !MONEY_PATTERN.test(discountText)) {
      setSellError('Discount must be 0 or more with at most 2 decimals'); return;
    }
    const priceCents = toCents(price);
    const discountCents = discountText ? toCents(Number(discountText)) : 0;
    if (discountCents > priceCents + feeCents) {
      setSellError('Discount cannot be more than the sold price plus the fees'); return;
    }

    if (!DATE_PATTERN.test(soldOn) || Number.isNaN(Date.parse(soldOn))) { setSellError('Use the format YYYY-MM-DD'); return; }
    if (soldOn > todayIso()) { setSellError('Date cannot be in the future'); return; }
    if (edit?.addedOn && soldOn < String(edit.addedOn)) { setSellError('Sold date cannot be before the date added'); return; }

    const otherBuyer = sellForm.buyerId === OTHER_BUYER;
    const newBuyer = sellForm.buyerId === NEW_BUYER;
    const buyerName = sellForm.buyerName.trim();
    const created = {
      name: sellForm.newCustomer.name.trim(),
      email: sellForm.newCustomer.email.trim(),
      phone: sellForm.newCustomer.phone.trim(),
      homeAddress: sellForm.newCustomer.homeAddress.trim(),
    };
    if (!sellForm.buyerId) { setSellError('Choose the buyer: a CRM customer, a new customer, or Other'); return; }
    if (otherBuyer && !buyerName) { setSellError('Enter the buyer name'); return; }
    if (newBuyer && (!created.name || !created.email || !created.phone || !created.homeAddress)) {
      setSellError('A new customer needs a name, email, phone and home address'); return;
    }

    // Buyer errors are independent of the asynchronously loaded tax catalog, so report them
    // before checking the selected rate. This keeps the dialog deterministic while the catalog
    // request is still in flight.
    const taxRate = salesTax?.rates.find(r => String(r.rate) === sellForm.hstRate);
    if (!taxRate) { setSellError('Choose the tax rate'); return; }

    // Money taken at the till cannot be more than the buyer owes in all.
    const receivedText = sellForm.amountReceived.trim();
    if (receivedText && !MONEY_PATTERN.test(receivedText)) {
      setSellError('Amount received must be 0 or more with at most 2 decimals'); return;
    }
    const netCents = priceCents + feeCents - discountCents;
    const totalCents = taxCentsOn(netCents, taxRate).reduce((sum, part) => sum + part.cents, netCents);
    if ((receivedText ? toCents(Number(receivedText)) : 0) > totalCents) {
      setSellError('Amount received cannot be more than the total'); return;
    }

    const seq = detailSeqRef.current;
    try {
      // The backend links or creates the CRM buyer, records any money taken, and closes the
      // vehicle's open leads in the same sale.
      await vehiclesApi.sell(edit.id, {
        soldOn,
        soldPrice: price,
        fees,
        discount: discountText,
        hstRate: taxRate.rate,
        titleStatus: sellForm.titleStatus,
        conditionCode: sellForm.conditionCode || null,
        version: edit.version,
        buyerCustomerId: otherBuyer || newBuyer ? null : Number(sellForm.buyerId),
        buyerName: otherBuyer ? buyerName : null,
        newCustomer: newBuyer ? created : null,
        amountReceived: receivedText,
        amountReceivedMethod: receivedText && Number(receivedText) > 0 ? sellForm.amountReceivedMethod : null,
      });
      if (seq === detailSeqRef.current) { setSellOpen(false); setDrawer(false); }
      await load();
    } catch (e) {
      if (seq !== detailSeqRef.current) return;
      setSellError(mapWrite(e));
    }
  }

  function beginReturn() {
    setReturnError('');
    setReturnForm({ reason: '', note: '' });
    setReturnOpen(true);
  }

  async function returnToInventory() {
    setReturnError('');
    const note = returnForm.note.trim();
    if (!returnForm.reason) { setReturnError('Choose why the vehicle is coming back'); return; }
    if (returnForm.reason === 'OTHER' && !note) { setReturnError('Describe the reason'); return; }
    try {
      await vehiclesApi.returnToInventory(edit.id, { reason: returnForm.reason, note: note || null, version: edit.version });
      setReturnOpen(false);
      setReturnCount(c => c + 1);
      await openEdit(edit.id);
      setSaveNotice('Vehicle returned to inventory.');
      await load();
    } catch (e) {
      setReturnError(mapReturn(e));
    }
  }

  async function decodeVin() {
    if (decoding) return;
    setDecoding(true);
    setVinFacts('');
    try {
      const d = (await catalogApi.decodeVin(form.vin.trim())).data;
      applyForm({
        ...form,
        make: d.make,
        model: d.model || form.model,
        modelYear: d.modelYear ? String(d.modelYear) : form.modelYear,
        bodyType: d.bodyType || form.bodyType,
      }, { ...touched, make: true, model: true, modelYear: true, bodyType: true });
      if (d.make) {
        catalogApi.models(d.make)
          .then(r => setFormModelOptions(r.data))
          .catch((e) => setCatalogError(describeError(e, 'load models')));
      }
      setVinFacts([d.bodyClass, d.engine, d.country, d.manufacturer].filter(Boolean).join(' · '));
    } catch (err) {
      setFormError(vinDecodeError(err));
    } finally {
      setDecoding(false);
    }
  }

  // Shows only the errors of fields the user has already left (or of a rejected save), so a field
  // being typed into stays quiet while a field that is done is checked straight away (UI-21).
  function showErrors(next: VehicleForm, visible: Record<string, boolean>) {
    const all = validateForm(next, edit?.status === 'SOLD', edit);
    const shown: Validation = {};
    for (const key of Object.keys(all)) if (visible[key]) shown[key] = all[key];
    setValidationErrors(shown);
  }

  function applyForm(next: VehicleForm, visible: Record<string, boolean>) {
    setForm(next);
    setTouched(visible);
    showErrors(next, visible);
  }

  // `settled` marks controls whose value is complete as soon as it changes (dropdowns, date
  // pickers); free-text fields wait for blur so the error does not flicker while typing.
  const updateForm = (key: keyof VehicleForm, value: string, settled = false) => {
    applyForm({ ...form, [key]: value }, settled ? { ...touched, [key]: true } : touched);
    setServerErrors(prev => { const n = { ...prev }; delete n[key]; return n; });
  };

  const blurForm = (key: keyof VehicleForm) => applyForm(form, { ...touched, [key]: true });

  const isSold = edit?.status === 'SOLD';
  // With no catalog makes the dropdowns would be empty and no vehicle could be entered at all,
  // so make and model fall back to free text.
  const catalogUnavailable = !makeOptions.length;
  const makeGroups = groupMakes(makeOptions);
  // D-6: years the selected make and model were built, for common pairs; otherwise every year.
  const formYearOptions = modelYearsFor(form.make, form.model, yearOptions);
  const sellTitle = edit
    ? `Sell ${edit.modelYear} ${edit.make} ${edit.model} · VIN ${edit.vin}`
    : 'Sell vehicle';
  // Live tax preview (DMS-24) on price + fees − discount (DMS-30) once the amounts are valid; an
  // empty fee or discount counts as 0. Every figure is carried as whole cents, the same way the
  // submit checks them and the server stores them, so the preview and the sale always agree.
  const previewCents = (text: string) =>
    (text.trim() === '' ? 0 : MONEY_PATTERN.test(text.trim()) ? toCents(Number(text.trim())) : null);
  const priceCents = MONEY_PATTERN.test(sellForm.soldPrice.trim()) ? toCents(Number(sellForm.soldPrice.trim())) : null;
  // A line still being typed makes the whole preview wait, rather than showing a wrong total.
  const feeCents = sellForm.fees.reduce<number | null>((sum, line) => {
    const amount = previewCents(line.amount);
    return sum == null || amount == null ? null : sum + amount;
  }, 0);
  const discountCents = previewCents(sellForm.discount);
  const netCents = priceCents != null && priceCents > 0 && feeCents != null && discountCents != null
    && discountCents <= priceCents + feeCents ? priceCents + feeCents - discountCents : null;
  const previewRate = salesTax?.rates.find(r => String(r.rate) === sellForm.hstRate);
  const taxParts = netCents != null && previewRate ? taxCentsOn(netCents, previewRate) : null;
  const totalCents = taxParts != null && netCents != null
    ? taxParts.reduce((sum, part) => sum + part.cents, netCents) : null;
  const receivedCents = previewCents(sellForm.amountReceived);
  const dueCents = totalCents != null && receivedCents != null ? totalCents - receivedCents : null;
  const previewTotal = totalCents == null ? null : fromCents(totalCents);
  const previewReceived = receivedCents == null ? null : fromCents(receivedCents);
  const previewDue = dueCents == null ? null : fromCents(dueCents);

  const columns = [
    {
      key: 'ymm', label: 'Year Make Model', render: (row: any) => {
        const ymm = `${row.modelYear} ${row.make} ${row.model}`;
        return (
          <span className="vehicle-cell">
            <VehicleThumb vehicleId={row.id} photoId={row.coverPhotoId ?? null} label={ymm} />
            {ymm}
          </span>
        );
      },
    },
    { key: 'vin', label: 'VIN' },
    { key: 'stockNumber', label: 'Stock #', sortable: true, render: (row: any) => row.stockNumber || <span className="muted">Not set</span> },
    { key: 'bodyType', label: 'Body', sortable: true, render: (row: any) => enumLabel(row.bodyType) },
    { key: 'source', label: 'Source', sortable: true, render: (row: any) => row.sourceOther ? `${enumLabel(row.source)}: ${row.sourceOther}` : enumLabel(row.source) },
    { key: 'conditionCode', label: 'Condition', sortable: true, render: (row: any) => enumLabel(row.conditionCode) },
    { key: 'purchaseCost', label: 'Cost', sortable: true, render: (row: any) => cad(row.purchaseCost) },
    { key: 'listPrice', label: 'List price', sortable: true, render: (row: any) => row.listPrice != null ? cad(row.listPrice) : <span className="muted">Not set</span> },
    { key: 'addedOn', label: 'Date added', sortable: true },
    { key: 'openWorkOrders', label: 'Open WOs', sortable: true, render: (row: any) => row.openWorkOrders ?? 0 },
    { key: 'leadCount', label: 'Leads', sortable: true, render: (row: any) => row.leadCount ?? 0 },
    { key: 'soldBy', label: 'Sold by', sortable: true, render: (row: any) => row.soldBy || <span className="muted">—</span> },
    // A customer linked to an in-stock vehicle is a test drive or a hold, not a buyer, so the
    // buyer is shown only once the sale is recorded (CRM-07).
    { key: 'soldToName', label: 'Sold to', sortable: true, render: (row: any) => (row.status === 'SOLD' ? row.linkedCustomer?.name || row.soldToName : null) || <span className="muted">—</span> },
    { key: 'soldOn', label: 'Date sold', sortable: true, render: (row: any) => row.soldOn || <span className="muted">—</span> },
    { key: 'status', label: 'Status', sortable: true, render: (row: any) => <StatusTag status={row.status}>{enumLabel(row.status)}</StatusTag> },
  ];

  const actions = (row: any) => (
    <>
      <button className="btn-link" onClick={() => setViewing({ id: row.id, shared: false })}>View</button>
      <button className="btn-link" onClick={() => openEdit(row.id)}>Edit</button>
      {row.status !== 'SOLD' && <button className="btn-link" onClick={() => openSell(row.id)}>Sell</button>}
      {/* Only a vehicle the buyer site lists can be shared (SHOP-08); a sold vehicle is never listed. */}
      {row.listedOnBuyerSite && <button className="btn-link" onClick={() => setShareId(row.id)}>Share</button>}
    </>
  );

  // VIN first (D-7): decoding it fills make, model and year below.
  const purchaseFields = [
    { key: 'vin' as const, label: 'VIN', required: true },
    { key: 'make' as const, label: 'Make', required: true },
    { key: 'model' as const, label: 'Model', required: true },
    { key: 'modelYear' as const, label: 'Model year', required: true },
    { key: 'purchaseCost' as const, label: 'Purchase cost', required: true },
    { key: 'addedOn' as const, label: 'Added on', required: true },
    { key: 'repairCost' as const, label: 'Repair cost', required: false },
    { key: 'carfaxUrl' as const, label: 'Carfax URL', required: false },
  ];

  // Optional listing details; the buyer site shows mileage, colour and fuel type.
  const detailFields = [
    { key: 'stockNumber' as const, label: 'Stock number' },
    { key: 'mileageKm' as const, label: 'Mileage (km)' },
    { key: 'exteriorColor' as const, label: 'Exterior colour' },
    { key: 'listPrice' as const, label: 'List price' },
  ];

  return (
    <AppLayout>
      <div className="page">
        <div className="page-header">
          <div>
            <h1>DMS</h1>
            <span className="muted">Vehicle inventory</span>
          </div>
          {inventoryView === 'mine' && <button className="btn btn-primary" onClick={openCreate}>Add vehicle</button>}
        </div>
        {canSeeShared && (
          <div className="tab-bar">
            <button className={`tab-btn ${inventoryView === 'mine' ? 'active' : ''}`} onClick={() => setInventoryView('mine')}>My inventory</button>
            <button className={`tab-btn ${inventoryView === 'shared' ? 'active' : ''}`} onClick={() => setInventoryView('shared')}>Other dealerships</button>
          </div>
        )}
        {inventoryView === 'shared' ? (
          <SharedInventoryView onView={id => setViewing({ id, shared: true })} />
        ) : (
        <>
        <div className="filters">
          <SearchSuggest placeholder="Search VIN, stock #, make or model" ariaLabel="Search VIN, stock #, make or model" value={drafts.q}
            onChange={v => setDrafts(d => ({ ...d, q: v }))}
            suggest={async q => {
              const r = await vehiclesApi.list({ ...filters, q, size: SUGGEST_LIMIT });
              return (r.data.items || []).map((v: any) => ({
                value: v.vin, label: `${v.modelYear} ${v.make} ${v.model}`, hint: [v.vin, v.stockNumber].filter(Boolean).join(' · '),
              }));
            }}
            onPick={s => { setDrafts(d => ({ ...d, q: s.value })); changeFilter({ q: s.value }); }}
            onEnter={applySearch} />
          <input className="input" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear() + 1}
            placeholder="Year" aria-label="Year" value={drafts.modelYear} style={{ width: 100 }}
            onChange={e => setDrafts(d => ({ ...d, modelYear: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') applySearch(); }} />
          <select className="select" aria-label="Status" value={filters.status} onChange={e => changeFilter({ status: e.target.value })}>
            <option value="">Status</option>
            <option value="IN_STOCK">In stock</option>
            <option value="SOLD">Sold</option>
          </select>
          <select className="select" aria-label="Condition" value={filters.condition} onChange={e => changeFilter({ condition: e.target.value })}>
            <option value="">Condition</option>
            {CONDITION_FILTERS.map(c => <option key={c} value={c}>{enumLabel(c)}</option>)}
          </select>
          <select className="select" aria-label="Body type" value={filters.bodyType} onChange={e => changeFilter({ bodyType: e.target.value })}>
            <option value="">Body type</option>
            {BODY_TYPES.map(b => <option key={b} value={b}>{enumLabel(b)}</option>)}
          </select>
          <select className="select" aria-label="Source" value={filters.source} onChange={e => changeFilter({ source: e.target.value, sourceOther: '' })}>
            <option value="">Source</option>
            {SOURCES.map(s => <option key={s} value={s}>{enumLabel(s)}</option>)}
          </select>
          {filters.source === 'OTHER' && (
            <select className="select" aria-label="Other source" value={filters.sourceOther} onChange={e => changeFilter({ sourceOther: e.target.value })}>
              <option value="">All other</option>
              {sourceOtherOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
          <label className="checkbox-label">
            <input type="checkbox" checked={filters.openWorkOrdersOnly}
              onChange={e => changeFilter({ openWorkOrdersOnly: e.target.checked })} />
            Open work orders only
          </label>
          <button className="btn" onClick={applySearch}>Search</button>
          <button className="btn" onClick={resetFilters}>Reset</button>
        </div>
        {catalogError && <p className="warning-text">{catalogError}</p>}
        {saveNotice && !drawer && <p className="success-text" role="status">{saveNotice}</p>}
        <PageState loading={loading} error={error} forbidden={forbidden} empty={!loading && !error && !forbidden && !rows.length}
          emptyText="No vehicles match." loadingText="Loading vehicles…" forbiddenText="You do not have access to DMS.">
          <DataTable rows={rows} total={total} page={page} columns={columns} actions={actions}
            rowClassName={row => row.status === 'SOLD' ? 'sold-row' : ''} onPage={p => { setPage(p); void load(p); }}
            sort={sort} onSort={(key, dir) => { setSort({ key, dir }); setPage(0); }} />
        </PageState>
        </>
        )}
      </div>

      <FormDrawer title={edit ? 'Edit vehicle' : 'Add vehicle'} open={drawer} dirty={vehicleBaseline.dirty} onClose={() => { if (!sellOpen && !returnOpen) setDrawer(false); }}>
        <form onSubmit={e => { e.preventDefault(); void save(); }}>
          {purchaseFields.map(field => (
            <div className="form-item" key={field.key}>
              <label className={field.required ? 'form-label form-required' : 'form-label'}>{field.label}</label>
              <div>
                {field.key === 'make' ? (
                  catalogUnavailable ? (
                    <input className="input" value={form.make} onChange={e => updateForm('make', e.target.value)}
                      onBlur={() => blurForm('make')} disabled={isSold} />
                  ) : (
                    <select className="select" value={form.make} onChange={e => onFormMakeChange(e.target.value)} disabled={isSold}>
                      <option value="">Select make</option>
                      {/* The catalog returns ALL CAPS but stored makes may be title case
                          (and models may still be loading). Pin the current value as a
                          virtual option so a controlled <select> can always display it. */}
                      {form.make && !makeOptions.includes(form.make) && (
                        <option value={form.make}>{form.make}</option>
                      )}
                      {makeGroups.popular.length > 0 && (
                        <optgroup label="Popular makes">
                          {makeGroups.popular.map(m => <option key={`popular-${m}`} value={m}>{m}</option>)}
                        </optgroup>
                      )}
                      <optgroup label="All makes">
                        {makeGroups.all.map(m => <option key={m} value={m}>{m}</option>)}
                      </optgroup>
                    </select>
                  )
                ) : field.key === 'model' ? (
                  catalogUnavailable ? (
                    <input className="input" value={form.model} onChange={e => updateForm('model', e.target.value)}
                      onBlur={() => blurForm('model')} disabled={isSold} />
                  ) : (
                    <select className="select" value={form.model} onChange={e => updateForm('model', e.target.value, true)} disabled={isSold || !form.make}>
                      <option value="">Select model</option>
                      {/* Same guard as make: the options list may lag the loaded value by one
                          async hop, or carry a different casing than the stored row. */}
                      {form.model && !formModelOptions.includes(form.model) && (
                        <option value={form.model}>{form.model}</option>
                      )}
                      {formModelOptions.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  )
                ) : field.key === 'modelYear' ? (
                  <select className="select" value={form.modelYear} onChange={e => updateForm('modelYear', e.target.value, true)} disabled={isSold}>
                    <option value="">Select year</option>
                    {/* Pin the stored year if it is outside the current year window
                        (e.g. a very old vehicle or a VIN-decoded future model year). */}
                    {form.modelYear && !formYearOptions.some(y => String(y) === form.modelYear) && (
                      <option value={form.modelYear}>{form.modelYear}</option>
                    )}
                    {formYearOptions.map(y => <option key={y} value={String(y)}>{y}</option>)}
                  </select>
                ) : field.key === 'vin' && !edit ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="input" value={form[field.key]} onChange={e => updateForm(field.key, e.target.value)}
                      onBlur={() => blurForm(field.key)} disabled={isSold} style={{ flex: 1 }} />
                    <button type="button" className="btn" onClick={decodeVin} disabled={decoding}>{decoding ? 'Decoding…' : 'Decode'}</button>
                  </div>
                ) : field.key === 'addedOn' ? (
                  <input className="input" type="date" value={form[field.key]} onChange={e => updateForm(field.key, e.target.value, true)} disabled={isSold} lang="en" />
                ) : (
                  <input className="input" value={form[field.key]} onChange={e => updateForm(field.key, e.target.value)}
                    onBlur={() => blurForm(field.key)} disabled={isSold} />
                )}
                {field.key === 'vin' && !edit && vinFacts && <div className="muted" style={{ marginTop: 4 }}>{vinFacts}</div>}
                {field.key === 'carfaxUrl' && isCarfaxUrl(form.carfaxUrl) && (
                  <a href={form.carfaxUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 4 }}>Open Carfax report</a>
                )}
              </div>
              {(validationErrors[field.key] || serverErrors[field.key]) && (
                <div className="form-error">{validationErrors[field.key] || serverErrors[field.key]}</div>
              )}
            </div>
          ))}

          <div className="form-item">
            <label className="form-label form-required">Source</label>
            <select className="select" value={form.source} onChange={e => updateForm('source', e.target.value, true)} disabled={isSold}>
              {!form.source && <option value="">Select source</option>}
              {/* Virtual option for a value the backend already knows but the frontend enum
                  does not list yet — stops the stored row from silently flipping on save. */}
              {form.source && !SOURCES.includes(form.source as (typeof SOURCES)[number]) && (
                <option value={form.source}>{enumLabel(form.source)}</option>
              )}
              {SOURCES.map(v => <option key={v} value={v}>{enumLabel(v)}</option>)}
            </select>
            {(validationErrors.source || serverErrors.source) && <div className="form-error">{validationErrors.source || serverErrors.source}</div>}
          </div>

          {form.source === 'OTHER' && (
            <div className="form-item">
              <label className="form-label form-required" htmlFor="vehicle-source-other">Other source</label>
              {/* Suggests names already used so the second-level list filter stays short (DMS-19). */}
              <input id="vehicle-source-other" className="input" list="vehicle-source-other-options" maxLength={100}
                placeholder="e.g. Lease return" value={form.sourceOther}
                onChange={e => updateForm('sourceOther', e.target.value)} onBlur={() => blurForm('sourceOther')} disabled={isSold} />
              <datalist id="vehicle-source-other-options">
                {sourceOtherOptions.map(s => <option key={s} value={s} />)}
              </datalist>
              {(validationErrors.sourceOther || serverErrors.sourceOther) && <div className="form-error">{validationErrors.sourceOther || serverErrors.sourceOther}</div>}
            </div>
          )}

          {/* Optional name and address of where the vehicle was acquired, for any source (DMS-20). */}
          {form.source !== '' && (
            <>
              <div className="form-item">
                <label className="form-label" htmlFor="vehicle-acquired-from-name">Acquired from</label>
                <input id="vehicle-acquired-from-name" className="input" maxLength={120}
                  placeholder="Person or business name" value={form.acquiredFromName}
                  onChange={e => updateForm('acquiredFromName', e.target.value)} onBlur={() => blurForm('acquiredFromName')} disabled={isSold} />
                {(validationErrors.acquiredFromName || serverErrors.acquiredFromName) && <div className="form-error">{validationErrors.acquiredFromName || serverErrors.acquiredFromName}</div>}
              </div>
              <div className="form-item">
                <label className="form-label" htmlFor="vehicle-acquired-from-address">Acquired from address</label>
                <input id="vehicle-acquired-from-address" className="input" maxLength={255}
                  placeholder="Street, city, province" value={form.acquiredFromAddress}
                  onChange={e => updateForm('acquiredFromAddress', e.target.value)} onBlur={() => blurForm('acquiredFromAddress')} disabled={isSold} />
                {(validationErrors.acquiredFromAddress || serverErrors.acquiredFromAddress) && <div className="form-error">{validationErrors.acquiredFromAddress || serverErrors.acquiredFromAddress}</div>}
              </div>
            </>
          )}

          <div className="form-item">
            <label className="form-label form-required">Condition</label>
            <select className="select" value={form.conditionCode} onChange={e => updateForm('conditionCode', e.target.value, true)}>
              {!form.conditionCode && <option value="">Select condition</option>}
              {form.conditionCode && !CONDITIONS.includes(form.conditionCode as (typeof CONDITIONS)[number]) && (
                <option value={form.conditionCode}>{enumLabel(form.conditionCode)}</option>
              )}
              {CONDITIONS.map(v => <option key={v} value={v}>{enumLabel(v)}</option>)}
            </select>
            {(validationErrors.conditionCode || serverErrors.conditionCode) && <div className="form-error">{validationErrors.conditionCode || serverErrors.conditionCode}</div>}
          </div>

          {/* The title the vehicle was purchased with (DMS-31). A vehicle can be bought AS_IS and
              sold CLEAN, so the sell title lives on the deal, not here. */}
          <div className="form-item">
            <label className="form-label form-required">Title</label>
            <select className="select" aria-label="Title" value={form.titleStatus}
              onChange={e => updateForm('titleStatus', e.target.value, true)} disabled={isSold}>
              {!form.titleStatus && <option value="">{edit?.id ? 'Not recorded' : 'Select title'}</option>}
              {VEHICLE_TITLES.map(v => <option key={v} value={v}>{enumLabel(v)}</option>)}
            </select>
            {(validationErrors.titleStatus || serverErrors.titleStatus) && <div className="form-error">{validationErrors.titleStatus || serverErrors.titleStatus}</div>}
          </div>

          <div className="form-item">
            <label className="form-label">Body type</label>
            <select className="select" value={form.bodyType} onChange={e => updateForm('bodyType', e.target.value, true)} disabled={isSold}>
              {!edit?.id && <option value="">Not set</option>}
              {form.bodyType && !BODY_TYPES.includes(form.bodyType as (typeof BODY_TYPES)[number]) && (
                <option value={form.bodyType}>{enumLabel(form.bodyType)}</option>
              )}
              {BODY_TYPES.map(v => <option key={v} value={v}>{enumLabel(v)}</option>)}
            </select>
            {(validationErrors.bodyType || serverErrors.bodyType) && <div className="form-error">{validationErrors.bodyType || serverErrors.bodyType}</div>}
          </div>

          {detailFields.map(field => (
            <div className="form-item" key={field.key}>
              <label className="form-label">{field.label}</label>
              <input className="input" value={form[field.key]} onChange={e => updateForm(field.key, e.target.value)}
                onBlur={() => blurForm(field.key)} disabled={isSold} inputMode={field.key === 'mileageKm' ? 'numeric' : undefined} />
              {(validationErrors[field.key] || serverErrors[field.key]) && (
                <div className="form-error">{validationErrors[field.key] || serverErrors[field.key]}</div>
              )}
            </div>
          ))}

          <div className="form-item">
            <label className="form-label">Fuel type</label>
            <select className="select" value={form.fuelType} onChange={e => updateForm('fuelType', e.target.value, true)} disabled={isSold}>
              <option value="">Not set</option>
              {FUEL_TYPES.map(v => <option key={v} value={v}>{enumLabel(v)}</option>)}
            </select>
          </div>

          {edit?.id && !isSold && (
            <>
              {/* Optional fields set by the sell action; an in-stock vehicle shows them empty. */}
              <div className="form-item"><label className="form-label">Sold date</label><span className="muted">Not sold</span></div>
              <div className="form-item"><label className="form-label">Sold price</label><span className="muted">Not sold</span></div>
            </>
          )}

          {isSold && (
            <>
              <div className="form-item"><label className="form-label">Sold date</label><span>{edit.soldOn}</span></div>
              <div className="form-item"><label className="form-label">Sold price</label><span>{cad(edit.soldPrice)}</span></div>
              <div className="form-item">
                <label className="form-label">Sold with title</label>
                {edit.soldTitleStatus ? <span>{enumLabel(edit.soldTitleStatus)}</span> : <span className="muted">Not recorded</span>}
              </div>
              <div className="form-item">
                <label className="form-label">Sold in condition</label>
                {edit.soldConditionCode ? <span>{enumLabel(edit.soldConditionCode)}</span> : <span className="muted">Not recorded</span>}
              </div>
              <div className="form-item">
                <label className="form-label">Fees</label>
                {edit.soldFees?.length
                  ? (
                    <span>
                      {edit.soldFees.map((line: SaleFeeLine) => `${line.name} ${cad(line.amount)}`).join(' · ')}
                      {' · '}<strong>{cad(edit.soldFeeTotal ?? 0)}</strong>
                    </span>
                  )
                  : <span className="muted">None</span>}
              </div>
              <div className="form-item"><label className="form-label">Discount</label><span>{cad(edit.soldDiscount ?? 0)}</span></div>
              {edit.soldTaxLines?.length
                ? edit.soldTaxLines.map((line: SaleTaxLine) => (
                  <div key={line.name} className="form-item">
                    <label className="form-label">{taxLineLabel(line)}</label><span>{cad(line.amount)}</span>
                  </div>
                ))
                : (
                  <div className="form-item">
                    <label className="form-label">HST</label>
                    <span className="muted">Not recorded (sold before HST was tracked)</span>
                  </div>
                )}
              <div className="form-item"><label className="form-label">Total paid by customer</label><span>{cad(edit.soldTotal)}</span></div>
              <div className="form-item">
                <label className="form-label">Profit (sale before HST − purchase cost − repair cost)</label>
                <span className={((profit(edit) ?? 0) < 0) ? 'danger-text' : ''}>{cad(profit(edit))}</span>
              </div>
              <div className="form-item">
                <label className="form-label">Bill of sale</label>
                <Link to={`/dms/${edit.id}/bill-of-sale`}>Open printable bill of sale</Link>
              </div>
              <div className="form-item">
                <label className="form-label">Invoice</label>
                <Link to={`/dms/${edit.id}/invoice`}>Open printable invoice</Link>
              </div>
            </>
          )}

          {edit?.id && (
            <div className="form-item">
              <label className="form-label">Status</label>
              <StatusTag status={edit.status}>{enumLabel(edit.status)}</StatusTag>
            </div>
          )}

          {edit?.id && (
            <div className="form-item">
              <label className="form-label">{isSold ? 'Buyer' : 'Linked customer (test drive or hold)'}</label>
              {edit.linkedCustomer ? (
                <Link to={`/crm?customerId=${edit.linkedCustomer.id}`}>{edit.linkedCustomer.name}</Link>
              ) : <span className="muted">None</span>}
            </div>
          )}

          {edit?.id && (
            <div className="form-item">
              <label className="form-label">Ad check status</label>
              {adStatus
                ? <StatusTag status={adStatus}>{checkStatusLabel(adStatus) || 'Not checked'}</StatusTag>
                : <span className="muted">Unavailable</span>}
            </div>
          )}

          {formError && <p className="danger-text">{formError}</p>}
          {saveNotice && !vehicleBaseline.dirty && <p className="success-text" role="status">{saveNotice}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            {edit && edit.status !== 'SOLD' && <button type="button" className="btn danger" style={{ marginLeft: 8 }} onClick={() => void removeVehicle()}>Delete vehicle</button>}
            {edit?.id && !isSold && (
              <button type="button" className="btn" onClick={() => beginSell()}>Mark as sold</button>
            )}
            {isSold && canManage && (
              <button type="button" className="btn" onClick={beginReturn}>Return to inventory</button>
            )}
          </div>
        </form>

        {edit?.id && <SaleReturnHistory vehicleId={edit.id} refreshKey={returnCount} />}

        {isSold && <PaymentPanel vehicleId={edit.id} onChanged={() => loadAudit(edit.id, detailSeqRef.current)} />}
        {edit?.id && <TestDrivePanel vehicleId={edit.id} sold={isSold} />}
        {edit?.id && <WorkOrderPanel vehicleId={edit.id} sold={isSold} onChanged={refreshAfterWorkOrder} />}
        {edit?.id && <VehicleLeadsPanel key={edit.id} vehicleId={edit.id} />}
        {edit?.id && <PhotoStudioPanel vehicleId={edit.id} onChanged={() => loadAudit(edit.id, detailSeqRef.current)} />}
        {edit?.id && canManage && (
          <AuditTrail
            rows={audit}
            page={auditPage}
            total={auditTotal}
            onPage={(p) => void loadAudit(edit.id, detailSeqRef.current, p)}
            sort={auditSort}
            onSort={(s) => { setAuditSort(s); void loadAudit(edit.id, detailSeqRef.current, 0, s); }}
          />
        )}
      </FormDrawer>

      <ConfirmDialog open={sellOpen} title={sellTitle} confirmLabel="Confirm sale" onCancel={() => setSellOpen(false)} onConfirm={sell}>
        <div className="form-item"><label className="form-label">Cost</label><span>{cad(edit?.purchaseCost)}</span></div>
        <div className="form-item"><label className="form-label">Work-order spend</label><span>{cad(edit?.repairCost ?? 0)}</span></div>
        <div className="form-item">
          <label className="form-label">List price</label>
          {edit?.listPrice != null ? <span>{cad(edit.listPrice)}</span> : <span className="muted">Not set</span>}
        </div>
        <div className="form-item">
          <label className="form-label form-required">Sold date</label>
          <input className="input" type="date" value={sellForm.soldOn} onChange={e => setSellForm(f => ({ ...f, soldOn: e.target.value }))} lang="en" />
        </div>
        <div className="form-item">
          <label className="form-label form-required">Sold price</label>
          <input className="input" aria-label="Sold price" value={sellForm.soldPrice} onChange={e => setSellForm(f => ({ ...f, soldPrice: e.target.value }))} />
        </div>
        <div className="form-item">
          <label className="form-label form-required">Sold with title</label>
          <select className="select" aria-label="Sold with title" value={sellForm.titleStatus}
            onChange={e => setSellForm(f => ({ ...f, titleStatus: e.target.value }))}>
            <option value="">Choose a title</option>
            {VEHICLE_TITLES.map(t => <option key={t} value={t}>{enumLabel(t)}</option>)}
          </select>
        </div>
        {/* A vehicle bought AS_IS can be sold CERTIFIED after reconditioning, so the condition it
            sells in is recorded apart from the one it was bought in (DMS-37). */}
        <div className="form-item">
          <label className="form-label">Sold in condition</label>
          <select className="select" aria-label="Sold in condition" value={sellForm.conditionCode}
            onChange={e => setSellForm(f => ({ ...f, conditionCode: e.target.value }))}>
            <option value="">Same as purchased{edit?.conditionCode ? ` (${enumLabel(edit.conditionCode)})` : ''}</option>
            {CONDITIONS.map(c => <option key={c} value={c}>{enumLabel(c)}</option>)}
          </select>
        </div>
        {/* The dealer names each fee themselves, so extended warranty, winter tires and anything
            else they sell go on the invoice without the form guessing the list (DMS-30). */}
        <div className="form-item">
          <label className="form-label">Fees</label>
          <div className="fee-lines">
            {sellForm.fees.map((line, i) => (
              <div className="fee-line" key={i}>
                <input className="input" aria-label={`Fee ${i + 1} name`} placeholder="Fee name, e.g. Extended warranty"
                  maxLength={60} value={line.name} onChange={e => updateFee(i, { name: e.target.value })} />
                <input className="input" aria-label={`Fee ${i + 1} amount`} placeholder="0.00"
                  value={line.amount} onChange={e => updateFee(i, { amount: e.target.value })} />
                <button type="button" className="btn-link" onClick={() => removeFee(i)}
                  aria-label={`Remove fee ${i + 1}`}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn" onClick={addFee}>Add fee</button>
          </div>
        </div>
        <div className="form-item">
          <label className="form-label">Discount</label>
          <input className="input" aria-label="Discount" placeholder="0.00" value={sellForm.discount} onChange={e => setSellForm(f => ({ ...f, discount: e.target.value }))} />
        </div>
        <div className="form-item">
          <label className="form-label form-required">Tax rate</label>
          <select className="select" aria-label="Tax rate" value={sellForm.hstRate}
            onChange={e => setSellForm(f => ({ ...f, hstRate: e.target.value }))}>
            {salesTax == null && <option value="">Loading…</option>}
            {salesTax?.rates.map(r => (
              <option key={r.rate} value={String(r.rate)}>{`${r.label} ${+(r.rate * 100).toFixed(3)}%`}</option>
            ))}
          </select>
        </div>
        {taxParts != null
          ? taxParts.map(part => (
            <div key={part.name} className="form-item">
              <label className="form-label">{taxLineLabel(part)}</label>
              <span aria-label={`${part.name} amount`}>{cad(fromCents(part.cents))}</span>
            </div>
          ))
          : (
            <div className="form-item">
              <label className="form-label">Tax</label>
              <span className="muted">Enter the sold price and rate</span>
            </div>
          )}
        <div className="form-item">
          <label className="form-label">Total cost for customer</label>
          {previewTotal != null
            ? <strong aria-label="Total cost for customer">{cad(previewTotal)}</strong>
            : <span className="muted">Enter the sold price and rate</span>}
        </div>
        <div className="form-item">
          <label className="form-label">Amount received</label>
          <input className="input" aria-label="Amount received" placeholder="0.00"
            value={sellForm.amountReceived} onChange={e => setSellForm(f => ({ ...f, amountReceived: e.target.value }))} />
        </div>
        {previewReceived != null && previewReceived > 0 && (
          <div className="form-item">
            <label className="form-label form-required">Received by</label>
            <select className="select" aria-label="Received by" value={sellForm.amountReceivedMethod}
              onChange={e => setSellForm(f => ({ ...f, amountReceivedMethod: e.target.value }))}>
              {PAYMENT_METHODS.map(m => <option key={m} value={m}>{enumLabel(m)}</option>)}
            </select>
          </div>
        )}
        <div className="form-item">
          <label className="form-label">Due balance</label>
          {previewDue != null
            ? <strong aria-label="Due balance" className={previewDue === 0 ? '' : 'warning-text'}>{cad(previewDue)}</strong>
            : <span className="muted">Enter the sold price and rate</span>}
        </div>
        <div className="form-item">
          <label className="form-label form-required">Buyer</label>
          <select className="select" aria-label="Buyer" value={sellForm.buyerId} onChange={e => setSellForm(f => ({ ...f, buyerId: e.target.value }))}>
            <option value="">Choose a buyer</option>
            {buyers.map(c => <option key={c.id} value={String(c.id)}>{c.name} · {c.phone}</option>)}
            <option value={NEW_BUYER}>Add a new customer</option>
            <option value={OTHER_BUYER}>Other (not in CRM)</option>
          </select>
        </div>
        {sellForm.buyerId === NEW_BUYER && (
          <>
            {/* The buyer is created in the CRM with the sale, so the deal links a real record. */}
            <div className="form-item">
              <label className="form-label form-required">New customer name</label>
              <input className="input" aria-label="New customer name" maxLength={100} value={sellForm.newCustomer.name}
                onChange={e => setSellForm(f => ({ ...f, newCustomer: { ...f.newCustomer, name: e.target.value } }))} />
            </div>
            <div className="form-item">
              <label className="form-label form-required">New customer email</label>
              <input className="input" type="email" aria-label="New customer email" maxLength={254} value={sellForm.newCustomer.email}
                onChange={e => setSellForm(f => ({ ...f, newCustomer: { ...f.newCustomer, email: e.target.value } }))} />
            </div>
            <div className="form-item">
              <label className="form-label form-required">New customer phone</label>
              <input className="input" aria-label="New customer phone" maxLength={40} value={sellForm.newCustomer.phone}
                onChange={e => setSellForm(f => ({ ...f, newCustomer: { ...f.newCustomer, phone: e.target.value } }))} />
            </div>
            <div className="form-item">
              <label className="form-label form-required">New customer home address</label>
              <input className="input" aria-label="New customer home address" maxLength={300} value={sellForm.newCustomer.homeAddress}
                onChange={e => setSellForm(f => ({ ...f, newCustomer: { ...f.newCustomer, homeAddress: e.target.value } }))} />
            </div>
          </>
        )}
        {sellForm.buyerId === OTHER_BUYER && (
          <div className="form-item">
            <label className="form-label form-required">Buyer name</label>
            <input className="input" aria-label="Buyer name" maxLength={120} value={sellForm.buyerName} onChange={e => setSellForm(f => ({ ...f, buyerName: e.target.value }))} />
          </div>
        )}
        {sellError && <p className="danger-text">{sellError}</p>}
      </ConfirmDialog>
      <ConfirmDialog open={returnOpen} title={edit ? `Return ${edit.modelYear} ${edit.make} ${edit.model} to inventory` : 'Return to inventory'}
        confirmLabel="Return to inventory" onCancel={() => setReturnOpen(false)} onConfirm={() => void returnToInventory()}>
        <p className="muted">The sale is undone: the vehicle goes back in stock, the buyer is unlinked, and the sale is kept in the vehicle&apos;s sale returns.</p>
        <div className="form-item">
          <label className="form-label form-required" htmlFor="return-reason">Return reason</label>
          <select id="return-reason" className="select" value={returnForm.reason}
            onChange={e => setReturnForm(f => ({ ...f, reason: e.target.value as SaleReturnReason }))}>
            <option value="">Choose a reason</option>
            {SALE_RETURN_REASONS.map(r => <option key={r} value={r}>{enumLabel(r)}</option>)}
          </select>
        </div>
        <div className="form-item">
          <label className={`form-label${returnForm.reason === 'OTHER' ? ' form-required' : ''}`} htmlFor="return-note">Note</label>
          <textarea id="return-note" className="input" rows={3} maxLength={500} value={returnForm.note}
            onChange={e => setReturnForm(f => ({ ...f, note: e.target.value }))} />
        </div>
        {returnError && <p className="danger-text">{returnError}</p>}
      </ConfirmDialog>
      <VehicleShareDialog vehicleId={shareId} onClose={closeShare} />
      <VehicleViewDialog vehicleId={viewing?.id ?? null} shared={viewing?.shared ?? false} onClose={closeView} />
    </AppLayout>
  );
}
