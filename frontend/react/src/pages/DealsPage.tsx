import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout';
import DataTable from '../components/DataTable';
import { sortParam, type SortState } from '../components/TableSort';
import PageState from '../components/PageState';
import StatusTag from '../components/StatusTag';
import VehicleThumb from '../components/VehicleThumb';
import VehicleViewDialog from '../components/VehicleViewDialog';
import SearchSuggest, { SUGGEST_LIMIT } from '../components/SearchSuggest';
import { VEHICLE_TITLES, vehiclesApi, type SaleFeeLine, type VehicleTitleStatus } from '../api/vehicles';

// The conditions a vehicle may be sold in (DMS-37). Unfit is not offered, as on the DMS form.
const SELL_CONDITIONS = ['CERTIFIED', 'AS_IS', 'IRREPARABLE'] as const;
import { cad, enumLabel } from '../format';
import { codeOf, messageOf, statusOf } from '../api/http';
import { describeError } from '../api/errors';
import { isTeamAdmin, useSessionStore } from '../store/session';

// Typed search fires a request only after the user pauses typing (UI-20), as on the DMS page.
const SEARCH_DEBOUNCE_MS = 350;

/** Rows a page of the table holds; the dealer picks one, as on other dealerships' inventory. */
const PAGE_SIZES = [10, 50, 100] as const;

function mapWrite(e: unknown) {
  const code = codeOf(e);
  if (code === 'VERSION_CONFLICT') return 'Refresh and retry: someone else changed this deal after the page loaded.';
  if (code === 'VALIDATION') return messageOf(e, 'Check the title: it is missing or invalid.');
  if (statusOf(e) === 403 || code === 'FORBIDDEN') return 'Only the dealership owner or a manager can change a deal.';
  if (statusOf(e) === 404 || code === 'NOT_FOUND') return 'Deal not found. It may have been returned to inventory; refresh the list.';
  return describeError(e, 'save the deal');
}

/**
 * Deals: the dealership's sold vehicles, laid out like the DMS inventory but for the sell side of
 * each record. It draws the vehicle and the sale from the DMS and the buyer from the CRM, and it
 * carries the sell title (DMS-31), which is recorded separately from the purchase title because a
 * vehicle bought AS_IS can be sold CLEAN after reconditioning. The purchase title stays on the DMS
 * record; this page edits the sell title and nothing else of the sale.
 */
export default function DealsPage() {
  const session = useSessionStore();
  // Changing a recorded sale is an owner-and-manager action, as the sale return is (DMS-25).
  const canManage = isTeamAdmin(session.dealerRole);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [sort, setSort] = useState<SortState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [draftQ, setDraftQ] = useState('');
  const [q, setQ] = useState('');
  const [title, setTitle] = useState('');
  const [condition, setCondition] = useState('');
  // The row whose sell title is being saved, so only that dropdown is disabled.
  const [savingId, setSavingId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState('');
  const [viewingId, setViewingId] = useState<number | null>(null);
  const closeView = useCallback(() => setViewingId(null), []);
  const seqRef = useRef(0);

  const load = useCallback(async (p: number) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const r = await vehiclesApi.list({
        q, status: 'SOLD', soldTitle: title, soldCondition: condition,
        sort: sortParam(sort), page: p, size: pageSize,
      });
      if (seq !== seqRef.current) return;
      setRows(r.data.items || []);
      setTotal(r.data.totalElements || 0);
    } catch (e) {
      if (seq !== seqRef.current) return;
      if (statusOf(e) === 403 || codeOf(e) === 'FORBIDDEN') setForbidden(true);
      else setError(describeError(e, 'load deals'));
      setRows([]);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [q, title, condition, sort, pageSize]);

  // Any filter or sort change restarts at the first page (UI-20).
  useEffect(() => { setPage(0); void load(0); }, [load]);

  // The search box waits for a pause in typing before it filters.
  useEffect(() => {
    if (draftQ === q) return;
    const timer = setTimeout(() => setQ(draftQ), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draftQ, q]);

  function reset() {
    setDraftQ('');
    setQ('');
    setTitle('');
    setCondition('');
  }

  // The sell title is the one sale field a deal may be corrected on, so it is edited in the row
  // rather than behind a dialog; every change is written to the vehicle's history.
  async function changeSoldField(row: any, patch: { titleStatus?: VehicleTitleStatus; conditionCode?: string }) {
    setSaveError('');
    setSavingId(row.id);
    const seq = seqRef.current;
    try {
      const r = await vehiclesApi.updateSoldTitle(row.id, { ...patch, version: row.version });
      if (seq !== seqRef.current) return;
      const saved = r.data as any;
      setRows(current => current.map(v => (v.id === saved.id ? saved : v)));
      // The new value may put the deal outside a filter or move it under the current sort, so
      // the page is read again rather than left showing a row that no longer belongs.
      if (title || condition || sort) await load(page);
    } catch (e) {
      if (seq === seqRef.current) setSaveError(mapWrite(e));
    } finally {
      // Cleared even after a reload has moved the sequence on, so the select never sticks; but
      // only when this row is still the one saving, so a later change to another row keeps its
      // own select disabled until that request settles.
      setSavingId(current => (current === row.id ? null : current));
    }
  }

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
    // The purchase side, for comparison with the sell title beside it.
    {
      key: 'titleStatus', label: 'Purchased as', sortable: true,
      render: (row: any) => (
        <span>
          {row.titleStatus ? enumLabel(row.titleStatus) : <span className="muted">No title</span>}
          {' · '}{enumLabel(row.conditionCode)}
        </span>
      ),
    },
    {
      key: 'soldTitleStatus', label: 'Sold with title', sortable: true, render: (row: any) => (
        canManage ? (
          <select className="select" aria-label={`Sold with title for ${row.vin}`}
            value={row.soldTitleStatus ?? ''} disabled={savingId === row.id}
            onChange={e => void changeSoldField(row, { titleStatus: e.target.value as VehicleTitleStatus })}>
            {!row.soldTitleStatus && <option value="">Not recorded</option>}
            {VEHICLE_TITLES.map(t => <option key={t} value={t}>{enumLabel(t)}</option>)}
          </select>
        ) : row.soldTitleStatus ? enumLabel(row.soldTitleStatus) : <span className="muted">Not recorded</span>
      ),
    },
    {
      key: 'soldConditionCode', label: 'Sold in condition', sortable: true, render: (row: any) => (
        canManage ? (
          <select className="select" aria-label={`Sold in condition for ${row.vin}`}
            value={row.soldConditionCode ?? ''} disabled={savingId === row.id}
            onChange={e => void changeSoldField(row, { conditionCode: e.target.value })}>
            {!row.soldConditionCode && <option value="">Not recorded</option>}
            {SELL_CONDITIONS.map(c => <option key={c} value={c}>{enumLabel(c)}</option>)}
          </select>
        ) : row.soldConditionCode ? enumLabel(row.soldConditionCode) : <span className="muted">Not recorded</span>
      ),
    },
    {
      key: 'soldToName', label: 'Buyer', sortable: true,
      render: (row: any) => row.linkedCustomer
        ? <Link to={`/crm?customerId=${row.linkedCustomer.id}`}>{row.linkedCustomer.name}</Link>
        : row.soldToName || <span className="muted">—</span>,
    },
    { key: 'soldPrice', label: 'Sold price', sortable: true, render: (row: any) => cad(row.soldPrice) },
    {
      key: 'soldFeeTotal', label: 'Fees', render: (row: any) => row.soldFees?.length
        ? <span title={row.soldFees.map((line: SaleFeeLine) => `${line.name} ${cad(line.amount)}`).join(', ')}>{cad(row.soldFeeTotal ?? 0)}</span>
        : <span className="muted">None</span>,
    },
    { key: 'soldDiscount', label: 'Discount', render: (row: any) => row.soldDiscount != null ? cad(row.soldDiscount) : <span className="muted">None</span> },
    {
      key: 'soldHst', label: 'HST', render: (row: any) => row.soldHst != null
        ? <span>{cad(row.soldHst)}{row.soldHstRate != null ? ` (${+(row.soldHstRate * 100).toFixed(3)}%)` : ''}</span>
        : <span className="muted">Not recorded</span>,
    },
    // No sort: soldTotal is computed from the stored amounts, so the server cannot order by it.
    { key: 'soldTotal', label: 'Total', render: (row: any) => cad(row.soldTotal) },
    { key: 'soldBy', label: 'Sold by', sortable: true, render: (row: any) => row.soldBy || <span className="muted">—</span> },
    { key: 'soldOn', label: 'Date sold', sortable: true },
    { key: 'status', label: 'Status', sortable: true, render: (row: any) => <StatusTag status={row.status}>{enumLabel(row.status)}</StatusTag> },
  ];

  return (
    <AppLayout>
      <div className="page">
        <div className="page-header">
          <div>
            <h1>Deals</h1>
            <span className="muted">Sold vehicles with their buyer and sale figures</span>
          </div>
          <Link to="/dms" className="btn">Open inventory</Link>
        </div>

        <div className="filters">
          <SearchSuggest placeholder="Search VIN, stock #, make or model" ariaLabel="Search VIN, stock #, make or model"
            value={draftQ} onChange={setDraftQ}
            suggest={async text => {
              const r = await vehiclesApi.list({ q: text, status: 'SOLD', size: SUGGEST_LIMIT });
              return (r.data.items || []).map((v: any) => ({
                value: v.vin, label: `${v.modelYear} ${v.make} ${v.model}`,
                hint: [v.vin, v.stockNumber, v.soldOn].filter(Boolean).join(' · '),
              }));
            }}
            onPick={s => { setDraftQ(s.value); setQ(s.value); }}
            onEnter={() => setQ(draftQ)} />
          <select className="select" aria-label="Sold with title" value={title} onChange={e => setTitle(e.target.value)}>
            <option value="">Any sell title</option>
            {VEHICLE_TITLES.map(t => <option key={t} value={t}>{enumLabel(t)}</option>)}
          </select>
          <select className="select" aria-label="Sold in condition" value={condition} onChange={e => setCondition(e.target.value)}>
            <option value="">Any sell condition</option>
            {SELL_CONDITIONS.map(c => <option key={c} value={c}>{enumLabel(c)}</option>)}
          </select>
          <select className="select" aria-label="Rows per page" value={String(pageSize)}
            onChange={e => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map(n => <option key={n} value={String(n)}>{n} per page</option>)}
          </select>
          <button className="btn" onClick={reset}>Reset</button>
        </div>

        {saveError && <p className="danger-text">{saveError}</p>}

        <PageState loading={loading} error={error} forbidden={forbidden}
          empty={!loading && !error && !forbidden && !rows.length}
          emptyText="No deals match. A vehicle appears here once its sale is recorded in the DMS."
          loadingText="Loading deals…">
          <DataTable rows={rows} total={total} page={page} pageSize={pageSize}
            columns={columns} onPage={p => { setPage(p); void load(p); }}
            actions={row => (
              <>
                <button className="btn-link" onClick={() => setViewingId(row.id)}>View</button>
                <Link className="btn-link" to={`/dms/${row.id}/invoice`}>Invoice</Link>
                <Link className="btn-link" to={`/dms/${row.id}/bill-of-sale`}>Bill of sale</Link>
              </>
            )}
            sort={sort} onSort={(key, dir) => setSort({ key, dir })} />
        </PageState>
      </div>
      <VehicleViewDialog vehicleId={viewingId} shared={false} onClose={closeView} />
    </AppLayout>
  );
}
