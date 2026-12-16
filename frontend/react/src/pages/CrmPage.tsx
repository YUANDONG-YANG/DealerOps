import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout';
import DataTable from '../components/DataTable';
import FormDrawer from '../components/FormDrawer';
import { useFormBaseline } from '../components/unsavedChanges';
import PageState from '../components/PageState';
import ConfirmDialog from '../components/ConfirmDialog';
import AuditTrail from '../components/AuditTrail';
import { sortParam, type SortState } from '../components/TableSort';
import { CUSTOMER_STATUSES, customersApi, duplicateCustomerMessage, type CustomerStatus } from '../api/customers';
import { vehiclesApi } from '../api/vehicles';
import { auditApi } from '../api/audit';
import { isClosedStage, leadsApi, stageLabel } from '../api/leads';
import { codeOf, collectAllPages, fieldErrorsOf, messageOf, statusOf } from '../api/http';
import { describeError } from '../api/errors';
import { enumLabel } from '../format';
import { isTeamAdmin, useSessionStore } from '../store/session';
import SearchSuggest, { SUGGEST_LIMIT } from '../components/SearchSuggest';
import CustomerAttachmentsField, { uploadError, uploadedNotice } from '../components/CustomerAttachmentsField';
import { saveBlob } from '../components/attachments';
import StatusTag from '../components/StatusTag';
import CustomerViewDialog from '../components/CustomerViewDialog';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
const PHONE_PATTERN = /^(?=(?:\D*\d){7,20}\D*$)[0-9+\-() ]+$/;
const SEARCH_DEBOUNCE_MS = 300;
// 100 is the largest page size the API accepts.
const LINK_OPTION_PAGE_SIZE = 100;

interface CustomerForm {
  name: string; email: string; phone: string; homeAddress: string; notes: string;
  /** TEST_DRIVE or PURCHASED (CRM-19); '' until chosen, or for a customer that predates it. */
  status: CustomerStatus | '';
}

function blankForm(): CustomerForm {
  return { name: '', email: '', phone: '', homeAddress: '', notes: '', status: '' };
}

function linkedLabel(v: any) {
  return `${v.modelYear} ${v.make} ${v.model}`;
}

function vehicleOptionLabel(v: any) {
  return `${linkedLabel(v)} · ${v.vin} · ${enumLabel(v.status)}`;
}

// UI-33: the picker filters the loaded options on VIN or model (make and year also match).
function matchesVehicleQuery(v: any, query: string) {
  if (!query) return true;
  return `${v.modelYear ?? ''} ${v.make ?? ''} ${v.model ?? ''} ${v.vin ?? ''}`
    .toLowerCase()
    .includes(query.toLowerCase());
}

type Validation = Record<string, string>;

// Surrounding whitespace is never part of a stored value, so it is removed before
// the length rules run and before the payload is sent.
function trimForm(form: CustomerForm): CustomerForm {
  return {
    name: form.name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim(),
    homeAddress: form.homeAddress.trim(),
    notes: form.notes.trim(),
    status: form.status,
  };
}

// Expects an already trimmed form (see trimForm). A new customer needs a status, and a new
// Purchased customer the car they bought (CRM-19); an older customer without a status can still
// be saved without choosing.
function validateCustomer(form: CustomerForm, isNew: boolean, vehicleId: number | undefined): Validation {
  const e: Validation = {};
  if (isNew && !form.status) e.status = 'Choose Test drive or Purchased';
  if (isNew && form.status === 'PURCHASED' && vehicleId === undefined) e.vehicle = 'Choose the car they purchased';
  if (!form.name) e.name = 'Check required fields';
  else if (form.name.length > 100) e.name = 'At most 100 characters';
  if (!form.email) e.email = 'Check required fields';
  else if (!EMAIL_PATTERN.test(form.email)) e.email = 'Enter a valid email';
  else if (form.email.length > 254) e.email = 'At most 254 characters';
  if (!form.phone) e.phone = 'Check required fields';
  else if (!PHONE_PATTERN.test(form.phone)) e.phone = 'Use 7 to 20 digits; only + - ( ) and spaces are allowed';
  else if (form.phone.length > 40) e.phone = 'At most 40 characters';
  if (!form.homeAddress) e.homeAddress = 'Check required fields';
  else if (form.homeAddress.length > 300) e.homeAddress = 'At most 300 characters';
  if (form.notes.length > 2000) e.notes = 'At most 2000 characters';
  return e;
}

function mapCustomerWrite(e: unknown) {
  const code = codeOf(e);
  const status = statusOf(e);
  if (code === 'VALIDATION') return messageOf(e, 'Check required fields: some fields are missing or invalid.');
  if (code === 'VERSION_CONFLICT') return 'Refresh and retry: someone else changed this record after you opened it. Reopen it to load the latest version, then make your change again.';
  if (status === 404 || code === 'NOT_FOUND') return 'Customer not found. It may have been deleted by a colleague; refresh the list.';
  return describeError(e, 'save customer');
}

function mapCustomerDelete(e: unknown) {
  const code = codeOf(e);
  const status = statusOf(e);
  if (code === 'SOLD_LOCKED') return 'This customer bought a sold vehicle and cannot be deleted: the sale record keeps its buyer.';
  if (status === 404 || code === 'NOT_FOUND') return 'Customer not found. It may already have been deleted; refresh the list.';
  return describeError(e, 'delete customer');
}

function mapLink(e: unknown) {
  const code = codeOf(e);
  const status = statusOf(e);
  if (code === 'VEHICLE_ALREADY_LINKED') return 'Vehicle already linked to another customer. Unlink it from that customer first.';
  if (status === 404 || code === 'NOT_FOUND') return 'Vehicle not found in your inventory. Check the VIN or refresh the list.';
  return describeError(e, 'link vehicle');
}

function mapUnlink(e: unknown) {
  const code = codeOf(e);
  const status = statusOf(e);
  if (code === 'SOLD_LOCKED') return 'Sold vehicles cannot be unlinked: the sale record keeps its buyer.';
  if (status === 404 || code === 'NOT_FOUND') return 'Link not found. It may already have been removed; refresh the customer.';
  return describeError(e, 'unlink vehicle');
}

const CUSTOMER_FIELDS: { key: keyof CustomerForm; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'homeAddress', label: 'Home address' },
];

/** Today's date in the viewer's local zone, as YYYY-MM-DD. */
function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Customer records: search, edit, link vehicles, and review that customer's leads. */
export default function CrmPage() {
  const [searchParams] = useSearchParams();
  const session = useSessionStore();
  // Record history is for the owner and managers (AUD-17); a sales member never calls the audit API.
  const canManage = isTeamAdmin(session.dealerRole);
  // The customer export and the uploaded ID documents are the owner's alone (CRM-17, CRM-18).
  const isOwner = session.dealerRole === 'OWNER';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [filters, setFilters] = useState({ q: '', linked: '', status: '' });
  // Filters actually sent to the API; updated from `filters` after the debounce.
  const [applied, setApplied] = useState({ q: '', linked: '', status: '' });
  // The customer in the read-only View pop-up (CRM-20).
  const [viewingId, setViewingId] = useState<number | null>(null);
  const closeView = useCallback(() => setViewingId(null), []);

  const [drawer, setDrawer] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [form, setForm] = useState<CustomerForm>(blankForm());
  // ID documents picked on the create form; they are uploaded once the customer exists (CRM-18).
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const customerBaseline = useFormBaseline({ ...form, pendingFiles: pendingFiles.length });
  const [formError, setFormError] = useState('');
  // Success line after a save: in the drawer while it stays open, on the page once it closes.
  const [saveNotice, setSaveNotice] = useState('');
  const [validationErrors, setValidationErrors] = useState<Validation>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [vehicles, setVehicles] = useState<any[]>([]);
  // In-stock vehicles a test drive may choose; a purchase uses `vehicles`, the unclaimed ones.
  const [testDriveVehicles, setTestDriveVehicles] = useState<any[]>([]);
  const [linkId, setLinkId] = useState<number | undefined>();
  const [vehicleQuery, setVehicleQuery] = useState('');
  const [linkError, setLinkError] = useState('');
  const [customerLeads, setCustomerLeads] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [auditPage, setAuditPage] = useState(0);
  const [auditTotal, setAuditTotal] = useState(0);
  // Server-side sort of the whole record history (CR-020); null is newest first.
  const [auditSort, setAuditSort] = useState<SortState | null>(null);
  const [emailWarning, setEmailWarning] = useState('');
  const [leadPage, setLeadPage] = useState(0);
  const [leadTotal, setLeadTotal] = useState(0);

  const [duplicateMessage, setDuplicateMessage] = useState('');
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [unlinkVehicleId, setUnlinkVehicleId] = useState<number | null>(null);
  // Recording a test drive for a customer already on file (CRM-22): the vehicle picked, and the
  // drives they have made. A test drive claims nothing, so this never touches the owner link.
  const [testDriveVehicleId, setTestDriveVehicleId] = useState('');
  const [testDrives, setTestDrives] = useState<any[]>([]);
  const [testDriveError, setTestDriveError] = useState('');

  const listSeqRef = useRef(0);
  const editSeqRef = useRef(0);

  const load = useCallback(async (p: number, f: { q: string; linked: string; status: string }) => {
    const seq = ++listSeqRef.current;
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const r = await customersApi.list({ ...f, page: p, size: 10 });
      if (seq !== listSeqRef.current) return;
      setRows(r.data.items || []);
      setTotal(r.data.totalElements || 0);
    } catch (e) {
      if (seq !== listSeqRef.current) return;
      if (statusOf(e) === 403 || codeOf(e) === 'FORBIDDEN') setForbidden(true);
      else setError(describeError(e, 'load customers'));
      setRows([]);
    } finally {
      if (seq === listSeqRef.current) setLoading(false);
    }
  }, []);

  const reload = useCallback(() => load(page, applied), [load, page, applied]);

  // Typing only moves `filters`; the request waits until typing pauses.
  useEffect(() => {
    const q = filters.q.trim();
    const { linked, status } = filters;
    const timer = setTimeout(() => {
      setApplied(prev => (prev.q === q && prev.linked === linked && prev.status === status ? prev : { q, linked, status }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filters.q, filters.linked, filters.status]);

  useEffect(() => { void load(page, applied); }, [load, page, applied]);

  useEffect(() => {
    const customerId = searchParams.get('customerId');
    if (customerId) {
      const id = Number(customerId);
      if (Number.isFinite(id)) void openEdit(id);
    }
  }, [searchParams.get('customerId')]);

  async function loadLinkOptions(seq: number) {
    try {
      // Owning a vehicle is exclusive, so a purchase may only choose one nobody holds; a test
      // drive claims nothing, so it may choose any vehicle still in stock (CRM-22).
      const [unlinked, inStock] = await Promise.all([
        collectAllPages<any>((p) => vehiclesApi.list({ page: p, size: LINK_OPTION_PAGE_SIZE, unlinkedOnly: true })),
        collectAllPages<any>((p) => vehiclesApi.list({ page: p, size: LINK_OPTION_PAGE_SIZE, status: 'IN_STOCK' })),
      ]);
      if (seq !== editSeqRef.current) return;
      setVehicles(unlinked);
      setTestDriveVehicles(inStock);
    } catch {
      if (seq !== editSeqRef.current) return;
      setVehicles([]);
      setTestDriveVehicles([]);
    }
  }

  async function loadCustomerLeads(id: number, seq: number, page = 0) {
    try {
      const r = await leadsApi.list({ customerId: id, page, size: 10 });
      if (seq !== editSeqRef.current) return;
      setCustomerLeads(r.data.items || []);
      setLeadPage(r.data.page ?? page);
      setLeadTotal(r.data.totalElements ?? 0);
    } catch {
      if (seq !== editSeqRef.current) return;
      setCustomerLeads([]);
      setLeadTotal(0);
    }
  }

  async function loadAudit(id: number, seq: number, page = 0, sort = auditSort) {
    try {
      const r = await auditApi.list({ entityType: 'CUSTOMER', entityId: id, page, size: 10, sort: sortParam(sort) });
      if (seq !== editSeqRef.current) return;
      setAudit(r.data.items || []);
      setAuditPage(r.data.page ?? page);
      setAuditTotal(r.data.totalElements ?? 0);
    } catch {
      if (seq !== editSeqRef.current) return;
      setAudit([]);
      setAuditTotal(0);
    }
  }

  function openCreate() {
    const seq = ++editSeqRef.current;
    setSelected(null);
    const blank = blankForm();
    setForm(blank);
    setPendingFiles([]);
    customerBaseline.reset({ ...blank, pendingFiles: 0 });
    setFormError('');
    setSaveNotice('');
    setValidationErrors({});
    setServerErrors({});
    setLinkError('');
    setEmailWarning('');
    setAudit([]);
    setVehicles([]);
    setLinkId(undefined);
    setVehicleQuery('');
    setTestDriveVehicleId('');
    setTestDrives([]);
    setTestDriveError('');
    setCustomerLeads([]);
    setDrawer(true);
    void loadLinkOptions(seq);
  }

  async function openEdit(id: number) {
    const seq = ++editSeqRef.current;
    setFormError('');
    setSaveNotice('');
    setValidationErrors({});
    setServerErrors({});
    setLinkError('');
    setEmailWarning('');
    setAudit([]);
    setCustomerLeads([]);
    // Drop the previous drawer's options: they may still offer a car linked since.
    setVehicles([]);
    setLinkId(undefined);
    setVehicleQuery('');
    setTestDriveVehicleId('');
    setTestDrives([]);
    setTestDriveError('');
    try {
      const r = await customersApi.get(id);
      if (seq !== editSeqRef.current) return;
      setSelected(r.data);
      const loaded: CustomerForm = { name: r.data.name ?? '', email: r.data.email ?? '', phone: r.data.phone ?? '', homeAddress: r.data.homeAddress ?? '', notes: r.data.notes ?? '', status: r.data.status ?? '' };
      setForm(loaded);
      setPendingFiles([]);
      customerBaseline.reset({ ...loaded, pendingFiles: 0 });
      setDrawer(true);
      loadLinkOptions(seq);
      loadCustomerLeads(id, seq);
      void loadTestDrives(id, seq);
      if (canManage) loadAudit(id, seq);
    } catch (e) {
      if (seq !== editSeqRef.current) return;
      setSelected(null);
      setForm(blankForm());
      setDrawer(false);
      const missing = statusOf(e) === 404 || codeOf(e) === 'NOT_FOUND';
      setError(missing ? 'Customer not found. It may have been deleted; refresh the list.' : describeError(e, 'load customer'));
    }
  }

  // Nothing about a customer is unique (CR R4): a match on name, email, phone or address asks
  // the user to confirm before the save goes ahead.
  async function save() {
    setFormError('');
    setSaveNotice('');
    setServerErrors({});
    const payload = trimForm(form);
    const errors = validateCustomer(payload, !selected, linkId);
    setValidationErrors(errors);
    if (Object.keys(errors).length || saving) return;

    setSaving(true);
    try {
      const { data } = await customersApi.duplicates(payload, selected?.id);
      if (data.fields.length) {
        setDuplicateMessage(duplicateCustomerMessage(data.fields, selected ? 'Save' : 'Create'));
        setSaving(false);
        return;
      }
    } catch (e) {
      setFormError(describeError(e, 'check for duplicate customers'));
      setSaving(false);
      return;
    }
    await persist();
  }

  async function confirmDuplicate() {
    setDuplicateMessage('');
    if (saving) return;
    setSaving(true);
    await persist();
  }

  // Expects `saving` to be set already; clears it when done.
  async function persist() {
    const { status, ...fields } = trimForm(form);
    // An unchosen status is sent as null, which keeps an older customer's empty status.
    const payload = { ...fields, status: status || null };
    try {
      if (selected) {
        const saved = await customersApi.update(selected.id, { ...payload, version: selected.version });
        setSelected({ ...selected, ...saved.data });
        await reload();
        await openEdit(selected.id);
        // openEdit clears the form state, so the CRM-13 warning is set after it.
        setEmailWarning(saved.data.emailWarning || '');
        setSaveNotice('Customer saved.');
      } else {
        const created = await customersApi.create(payload);
        const files = await uploadPending(created.data.id);
        if (linkId !== undefined) {
          try {
            // A purchase makes the customer the vehicle's owner; a test drive only records that
            // they drove it, so the vehicle stays free for the next customer (CRM-22).
            if (form.status === 'PURCHASED') {
              await customersApi.link(created.data.id, linkId);
            } else {
              await vehiclesApi.recordTestDrive(linkId, {
                customerId: created.data.id, drivenOn: todayIso(), note: null,
              });
            }
          } catch (e) {
            await reload();
            await openEdit(created.data.id);
            setEmailWarning(created.data.emailWarning || '');
            setLinkError(form.status === 'PURCHASED'
              ? `Customer was created, but vehicle linking failed: ${mapLink(e)}`
              : `Customer was created, but the test drive was not recorded: ${describeError(e, 'record the test drive')}`);
            setFormError(files.failed);
            if (files.notice) setSaveNotice(files.notice);
            return;
          }
        }
        await reload();
        if (created.data.emailWarning || files.failed) {
          // Keep the drawer open on the new customer so the shared-email warning (CRM-13) or the
          // failed ID upload (CRM-18) is seen; the customer itself is saved either way.
          await openEdit(created.data.id);
          setEmailWarning(created.data.emailWarning || '');
          setFormError(files.failed);
        } else {
          setDrawer(false);
          setPendingFiles([]);
        }
        setSaveNotice(`Customer added.${files.notice ? ` ${files.notice}` : ''}`);
      }
    } catch (e) {
      // VALIDATION carries fieldErrors; show them inline on the field.
      if (codeOf(e) === 'VALIDATION') {
        setServerErrors(fieldErrorsOf(e));
      }
      setFormError(mapCustomerWrite(e));
    } finally {
      setSaving(false);
    }
  }

  // Uploads the files picked on the create form (CRM-18): the success line and the failure line, each '' when none.
  async function uploadPending(customerId: number) {
    let uploaded = 0;
    const failed: string[] = [];
    for (const file of pendingFiles) {
      try { await customersApi.uploadAttachment(customerId, file); uploaded++; }
      catch (e) { failed.push(`${file.name} (${uploadError(e)})`); }
    }
    return {
      notice: uploaded ? uploadedNotice(uploaded) : '',
      failed: failed.length ? `Customer was created, but these files were not uploaded: ${failed.join(', ')}. Add them again below.` : '',
    };
  }

  async function exportCustomers() {
    setExporting(true);
    setExportError('');
    try {
      const r = await customersApi.exportCsv();
      // The server names the file by date too; the browser cannot read that header across origins.
      saveBlob(r.data, `customers-${new Date().toLocaleDateString('en-CA')}.csv`);
    } catch (e) {
      setExportError(describeError(e, 'export customers'));
    } finally {
      setExporting(false);
    }
  }

  async function loadTestDrives(id: number, seq: number) {
    try {
      const r = await customersApi.testDrives(id);
      if (seq !== editSeqRef.current) return;
      setTestDrives(r.data as any[]);
    } catch {
      if (seq !== editSeqRef.current) return;
      setTestDrives([]);
    }
  }

  /** Records a test drive for a customer already on file, reusing the vehicle's own endpoint. */
  async function recordTestDrive() {
    if (!selected || !testDriveVehicleId) return;
    setTestDriveError('');
    const seq = editSeqRef.current;
    try {
      await vehiclesApi.recordTestDrive(Number(testDriveVehicleId), {
        customerId: selected.id, drivenOn: todayIso(), note: null,
      });
      if (seq !== editSeqRef.current) return;
      setTestDriveVehicleId('');
      await loadTestDrives(selected.id, seq);
    } catch (e) {
      if (seq !== editSeqRef.current) return;
      setTestDriveError(describeError(e, 'record the test drive'));
    }
  }

  async function link() {
    if (linkId === undefined || !selected) return;
    setLinkError('');
    try {
      await customersApi.link(selected.id, linkId);
      await reload();
      // openEdit clears the picker selection and reloads the linkable vehicles.
      await openEdit(selected.id);
    } catch (e) {
      setLinkError(mapLink(e));
    }
  }

  function requestUnlink(vehicleId: number) {
    setUnlinkVehicleId(vehicleId);
    setConfirmVisible(true);
  }

  async function unlink() {
    const vehicleId = unlinkVehicleId;
    const customerId = selected?.id;
    setConfirmVisible(false);
    setUnlinkVehicleId(null);
    if (vehicleId == null || !customerId) return;
    setLinkError('');
    try {
      await customersApi.unlink(customerId, vehicleId);
      await reload();
      await openEdit(customerId);
    } catch (e) {
      setLinkError(mapUnlink(e));
    }
  }

  async function removeCustomer() {
    if (!selected || !window.confirm('Delete this customer from active CRM lists? Their sales and audit history will be retained.')) return;
    try {
      await customersApi.delete(selected.id);
      setDrawer(false);
      setSelected(null);
      await reload();
    } catch (e) {
      setFormError(mapCustomerDelete(e));
    }
  }

  const updateForm = <K extends keyof CustomerForm>(key: K, value: CustomerForm[K]) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setValidationErrors(prev => { const n = { ...prev }; delete n[key]; return n; });
  };

  const vehicleOptions = vehicles.filter(v => matchesVehicleQuery(v, vehicleQuery.trim()));
  // The create form offers only cars still in stock (CRM-19): the sale itself is recorded in DMS.
  const purchasableVehicles = vehicles.filter(v => v.status === 'IN_STOCK');

  const columns = [
    { key: 'name', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'homeAddress', label: 'Home address' },
    {
      key: 'linkedVehicle',
      label: 'Linked vehicles',
      render: (row: any) => {
        const extra = Number(row.linkedVehicleCount ?? 0) - 1;
        return (
          <>
            {row.linkedVehicle ? linkedLabel(row.linkedVehicle) : <span className="muted">None</span>}
            {extra > 0 && <span className="muted"> +{extra} more</span>}
          </>
        );
      },
    },
    { key: 'leadCount', label: 'Leads' },
    {
      key: 'status', label: 'Status',
      render: (row: any) => row.status
        ? <StatusTag status={row.status}>{enumLabel(row.status)}</StatusTag>
        : <span className="muted">Not set</span>,
    },
  ];

  const actions = (row: any) => (
    <>
      <button className="btn-link" onClick={() => setViewingId(row.id)}>View</button>
      <button className="btn-link" onClick={() => openEdit(row.id)}>Edit</button>
    </>
  );

  return (
    <AppLayout>
      <div className="page">
        <div className="page-header">
          <div>
            <h1>CRM</h1>
            <span className="muted">Customers and linked vehicles</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {isOwner && (
              <button className="btn" onClick={() => void exportCustomers()} disabled={exporting}>
                {exporting ? 'Exporting…' : 'Export CSV'}
              </button>
            )}
            <button className="btn btn-primary" onClick={openCreate}>Add customer</button>
          </div>
        </div>
        {exportError && <p className="danger-text">{exportError}</p>}
        <div className="filters">
          <SearchSuggest placeholder="Name / Email / Phone" ariaLabel="Name / Email / Phone" value={filters.q}
            onChange={v => { setFilters(f => ({ ...f, q: v })); setPage(0); }}
            suggest={async q => {
              const r = await customersApi.list({ q, linked: filters.linked, size: SUGGEST_LIMIT });
              return (r.data.items || []).map((c: any) => ({ value: c.name, label: c.name, hint: [c.email, c.phone].filter(Boolean).join(' · ') }));
            }}
            onPick={s => { setFilters(f => ({ ...f, q: s.value })); setPage(0); setApplied({ q: s.value, linked: filters.linked, status: filters.status }); }}
            onEnter={() => { setPage(0); setApplied({ q: filters.q.trim(), linked: filters.linked, status: filters.status }); }} />
          <select className="select" aria-label="Link status" value={filters.linked}
            onChange={e => { setFilters(f => ({ ...f, linked: e.target.value })); setPage(0); }}>
            <option value="">Any</option>
            <option value="true">Linked</option>
            <option value="false">Not linked</option>
          </select>
          <select className="select" aria-label="Customer status" value={filters.status}
            onChange={e => { setFilters(f => ({ ...f, status: e.target.value })); setPage(0); }}>
            <option value="">Any status</option>
            {CUSTOMER_STATUSES.map(s => <option key={s} value={s}>{enumLabel(s)}</option>)}
          </select>
          <button className="btn" onClick={() => { setPage(0); setApplied({ q: filters.q.trim(), linked: filters.linked, status: filters.status }); }}>Search</button>
          <button className="btn" onClick={() => { setFilters({ q: '', linked: '', status: '' }); setPage(0); }}>Reset</button>
        </div>
        {saveNotice && !drawer && <p className="success-text" role="status">{saveNotice}</p>}
        <PageState loading={loading} error={error} forbidden={forbidden} empty={!loading && !error && !forbidden && !rows.length}
          emptyText="No customers match." loadingText="Loading customers…" forbiddenText="You do not have access to CRM.">
          <DataTable rows={rows} total={total} page={page} columns={columns} actions={actions}
            onPage={p => setPage(p)} />
        </PageState>
      </div>

      <FormDrawer title="Customer" open={drawer} dirty={customerBaseline.dirty} onClose={() => { editSeqRef.current++; setDrawer(false); }}>
        <form onSubmit={e => { e.preventDefault(); void save(); }}>
          {CUSTOMER_FIELDS.map(field => (
            <div className="form-item" key={field.key}>
              <label className="form-label form-required" htmlFor={`customer-${field.key}`}>{field.label}</label>
              <input
                id={`customer-${field.key}`}
                className="input"
                aria-required="true"
                value={form[field.key]}
                onChange={e => updateForm(field.key, e.target.value)}
              />
              {(validationErrors[field.key] || serverErrors[field.key]) && (
                <div className="form-error">{validationErrors[field.key] || serverErrors[field.key]}</div>
              )}
            </div>
          ))}
          <div className="form-item">
            <label className={`form-label${selected ? '' : ' form-required'}`} htmlFor="customer-status">Status</label>
            <select id="customer-status" className="select" value={form.status}
              onChange={e => updateForm('status', e.target.value as CustomerForm['status'])}>
              {/* A new customer must choose; an older customer without a status may keep none. */}
              {(!selected || !selected.status) && <option value="">{selected ? 'Not set' : 'Choose a status'}</option>}
              {CUSTOMER_STATUSES.map(s => <option key={s} value={s}>{enumLabel(s)}</option>)}
            </select>
            {(validationErrors.status || serverErrors.status) && (
              <div className="form-error">{validationErrors.status || serverErrors.status}</div>
            )}
          </div>
          {!selected && form.status && <div className="form-item">
            <label className={`form-label${form.status === 'PURCHASED' ? ' form-required' : ''}`} htmlFor="customer-vehicle">
              {form.status === 'PURCHASED' ? 'Car purchased' : 'Car test-driven'}
            </label>
            <select id="customer-vehicle" className="select" value={linkId ?? ''}
              onChange={e => {
                setLinkId(e.target.value ? Number(e.target.value) : undefined);
                setValidationErrors(prev => { const n = { ...prev }; delete n.vehicle; return n; });
              }}>
              <option value="">{form.status === 'PURCHASED' ? 'Choose a car' : 'Choose later'}</option>
              {(form.status === 'PURCHASED' ? purchasableVehicles : testDriveVehicles)
                .map(v => <option key={v.id} value={v.id}>{vehicleOptionLabel(v)}</option>)}
            </select>
            <span className="muted">
              {form.status === 'PURCHASED'
                ? 'In-stock cars nobody else holds. Record the sale price and HST with Sell in DMS.'
                : 'Any in-stock car. A test drive is recorded against the car and does not reserve it, so others can drive it too.'}
            </span>
            {validationErrors.vehicle && <div className="form-error">{validationErrors.vehicle}</div>}
          </div>}
          <div className="form-item">
            <label className="form-label" htmlFor="customer-notes">Notes</label>
            <textarea id="customer-notes" className="input" rows={4} maxLength={2000}
              value={form.notes} onChange={e => updateForm('notes', e.target.value)} />
            {(validationErrors.notes || serverErrors.notes) && (
              <div className="form-error">{validationErrors.notes || serverErrors.notes}</div>
            )}
          </div>
          <CustomerAttachmentsField customerId={selected?.id ?? null} isOwner={isOwner}
            pending={pendingFiles} onPending={setPendingFiles} />
          {emailWarning && <div className="alert">{emailWarning}</div>}
          {formError && <p className="danger-text">{formError}</p>}
          {saveNotice && !customerBaseline.dirty && <p className="success-text" role="status">{saveNotice}</p>}
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          {selected && <button type="button" className="btn danger" style={{ marginLeft: 8 }} onClick={() => void removeCustomer()}>Delete customer</button>}
        </form>

        {selected && (
          <>
            <hr className="divider" />
            <div className="form-item">
              <label className="form-label" htmlFor="vehicle-search">Link vehicle</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  id="vehicle-search"
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Search by VIN or model"
                  value={vehicleQuery}
                  onChange={e => setVehicleQuery(e.target.value)}
                />
                <button className="btn" type="button" onClick={link} disabled={linkId === undefined}>Link vehicle</button>
              </div>
              <div role="listbox" aria-label="Unlinked vehicles"
                style={{ marginTop: 8, maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)' }}>
                {!vehicleOptions.length && (
                  <p className="muted" style={{ margin: 0, padding: '8px 10px' }}>No unlinked vehicles match.</p>
                )}
                {vehicleOptions.map(v => (
                  <button
                    key={v.id}
                    type="button"
                    role="option"
                    aria-selected={linkId === v.id}
                    className="btn-link"
                    onClick={() => setLinkId(v.id)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px',
                      background: linkId === v.id ? 'var(--grad-soft)' : 'transparent',
                    }}
                  >
                    {vehicleOptionLabel(v)}
                  </button>
                ))}
              </div>
            </div>
            {linkError && <p className="danger-text">{linkError}</p>}

            {/* Linking is ownership and stays one customer per vehicle; a test drive claims
                nothing, so it has its own control and leaves the car free (CRM-22). */}
            <div className="form-item">
              <label className="form-label" htmlFor="customer-test-drive">Record a test drive</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select id="customer-test-drive" className="select" style={{ flex: 1 }}
                  value={testDriveVehicleId} onChange={e => setTestDriveVehicleId(e.target.value)}>
                  <option value="">Choose an in-stock car</option>
                  {testDriveVehicles.map(v => <option key={v.id} value={String(v.id)}>{vehicleOptionLabel(v)}</option>)}
                </select>
                <button className="btn" type="button" disabled={!testDriveVehicleId}
                  onClick={() => void recordTestDrive()}>Record test drive</button>
              </div>
              <span className="muted">Any in-stock car, today&apos;s date. It does not reserve the car, so others can drive it too.</span>
              {testDriveError && <p className="danger-text">{testDriveError}</p>}
              {testDrives.map(t => (
                <div key={t.id} className="muted" style={{ marginTop: 6 }}>
                  <Link to={`/dms?vehicleId=${t.vehicleId}`}>{t.vehicleId}</Link>
                  {` · drove it ${t.drivenOn} · recorded by ${t.recordedBy}`}
                </div>
              ))}
            </div>

            {(selected.linkedVehicles || []).map((v: any) => (
              <div key={v.id} style={{ marginTop: 12 }}>
                <Link to={`/dms?vehicleId=${v.id}`}>{linkedLabel(v)}</Link>
                <span className="muted"> · {v.vin} · {enumLabel(v.status)}</span>
                {v.status !== 'SOLD' ? (
                  <button className="btn-link danger" onClick={() => requestUnlink(v.id)}>Unlink</button>
                ) : (
                  <span className="muted"> Sold vehicles cannot be unlinked</span>
                )}
              </div>
            ))}

            <hr className="divider" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted">Leads</span>
              <Link className="btn" to={`/leads?newLeadFor=${selected.id}`}>New lead</Link>
            </div>
            {!customerLeads.length && <p className="muted">No leads for this customer.</p>}
            {customerLeads.map(l => (
              <div key={l.id} style={{ marginTop: 8 }}>
                <Link to={`/leads?leadId=${l.id}`}>
                  {stageLabel(l.stage)} · {l.vehicle ? linkedLabel(l.vehicle) : 'No vehicle'}
                </Link>
                <span className="muted"> · Follow-up {isClosedStage(l.stage) ? 'not needed' : l.nextFollowUpOn || 'not scheduled'}</span>
              </div>
            ))}
            {leadTotal > 10 && selected && (
              <div className="toolbar">
                <button type="button" className="btn" disabled={leadPage <= 0}
                  onClick={() => void loadCustomerLeads(selected.id, editSeqRef.current, leadPage - 1)}>Previous</button>
                <span className="muted">{leadPage + 1} / {Math.ceil(leadTotal / 10)}</span>
                <button type="button" className="btn" disabled={(leadPage + 1) * 10 >= leadTotal}
                  onClick={() => void loadCustomerLeads(selected.id, editSeqRef.current, leadPage + 1)}>Next</button>
              </div>
            )}

            {canManage && (
              <AuditTrail
                rows={audit}
                page={auditPage}
                total={auditTotal}
                onPage={(p) => selected && void loadAudit(selected.id, editSeqRef.current, p)}
                sort={auditSort}
                onSort={(s) => { setAuditSort(s); if (selected) void loadAudit(selected.id, editSeqRef.current, 0, s); }}
              />
            )}
          </>
        )}
      </FormDrawer>

      <CustomerViewDialog customerId={viewingId} onClose={closeView}
        onEdit={id => { setViewingId(null); void openEdit(id); }} />
      <ConfirmDialog open={confirmVisible} title="Unlink vehicle" message="Remove this vehicle link?"
        onCancel={() => { setConfirmVisible(false); setUnlinkVehicleId(null); }} onConfirm={unlink} />
      <ConfirmDialog open={!!duplicateMessage} title="Possible duplicate customer" message={duplicateMessage}
        confirmLabel={selected ? 'Save anyway' : 'Create anyway'}
        onCancel={() => setDuplicateMessage('')} onConfirm={() => void confirmDuplicate()} />
    </AppLayout>
  );
}
