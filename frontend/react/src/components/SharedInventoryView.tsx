import { useCallback, useEffect, useRef, useState } from 'react';
import DataTable from './DataTable';
import PageState from './PageState';
import StatusTag from './StatusTag';
import VehicleThumb from './VehicleThumb';
import SearchSuggest, { SUGGEST_LIMIT } from './SearchSuggest';
import { sortParam, type SortState } from './TableSort';
import { sharedVehiclesApi, type SharedVehicle } from '../api/vehicles';
import { listPublicDealers, type PublicDealer } from '../api/publicDealers';
import { codeOf, statusOf } from '../api/http';
import { describeError } from '../api/errors';
import { useSessionStore } from '../store/session';
import { cad, enumLabel, km } from '../format';

interface Props {
  /** Opens the View pop-up for one of the listed vehicles (DMS-22). */
  onView: (id: number) => void;
}

// Typed search fires a request only after the user pauses typing (UI-20), as on My inventory.
const SEARCH_DEBOUNCE_MS = 350;

/** Rows a page of the table holds; the dealer picks one (DMS-21). */
const PAGE_SIZES = [10, 50, 100] as const;

/**
 * The Other dealerships view of the DMS page (DMS-21): the in-stock and sold vehicles of every other
 * active dealership, read only, with a dealership filter, the search box, the status filter and a
 * page-size choice. The owning dealership is not a column: the filter above the table names it, and
 * the View pop-up carries its contact card. The only row action is View.
 */
export default function SharedInventoryView({ onView }: Props) {
  const ownDealerId = useSessionStore().dealerId;
  const [rows, setRows] = useState<SharedVehicle[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<SortState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [draftQ, setDraftQ] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [dealerId, setDealerId] = useState('');
  const [dealers, setDealers] = useState<PublicDealer[]>([]);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const seqRef = useRef(0);

  const load = useCallback(async (p: number) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const r = await sharedVehiclesApi.list({
        q, status, dealerId: dealerId ? Number(dealerId) : null, sort: sortParam(sort), page: p, size: pageSize,
      });
      if (seq !== seqRef.current) return;
      setRows(r.data.items || []);
      setTotal(r.data.totalElements || 0);
    } catch (e) {
      if (seq !== seqRef.current) return;
      if (statusOf(e) === 403 || codeOf(e) === 'FORBIDDEN') setForbidden(true);
      else setError(describeError(e, 'load other dealerships\' vehicles'));
      setRows([]);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [q, status, dealerId, sort, pageSize]);

  // Any filter or sort change restarts at the first page (UI-20).
  useEffect(() => { setPage(0); void load(0); }, [load]);

  // The public dealer directory lists active dealerships; the caller's own is not offered.
  useEffect(() => {
    listPublicDealers()
      .then(list => setDealers(list.filter(d => d.id !== ownDealerId)))
      .catch(() => setDealers([]));
  }, [ownDealerId]);

  useEffect(() => {
    if (draftQ === q) return;
    const timer = setTimeout(() => setQ(draftQ), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draftQ, q]);

  function reset() {
    setDraftQ('');
    setQ('');
    setStatus('');
    setDealerId('');
  }

  const columns = [
    {
      key: 'ymm', label: 'Year Make Model', render: (row: SharedVehicle) => {
        const ymm = `${row.modelYear} ${row.make} ${row.model}`;
        return (
          <span className="vehicle-cell">
            <VehicleThumb vehicleId={row.id} photoId={row.coverPhotoId} shared label={ymm} />
            {ymm}
          </span>
        );
      },
    },
    { key: 'vin', label: 'VIN' },
    { key: 'stockNumber', label: 'Stock #', sortable: true, render: (row: SharedVehicle) => row.stockNumber || <span className="muted">Not set</span> },
    { key: 'bodyType', label: 'Body', sortable: true, render: (row: SharedVehicle) => enumLabel(row.bodyType) },
    { key: 'conditionCode', label: 'Condition', sortable: true, render: (row: SharedVehicle) => enumLabel(row.conditionCode) },
    { key: 'mileageKm', label: 'Mileage', render: (row: SharedVehicle) => km(row.mileageKm) ?? <span className="muted">Not set</span> },
    { key: 'listPrice', label: 'List price', sortable: true, render: (row: SharedVehicle) => row.listPrice != null ? cad(row.listPrice) : <span className="muted">Not set</span> },
    { key: 'addedOn', label: 'Date added', sortable: true },
    { key: 'soldOn', label: 'Date sold', sortable: true, render: (row: SharedVehicle) => row.soldOn || <span className="muted">—</span> },
    { key: 'status', label: 'Status', sortable: true, render: (row: SharedVehicle) => <StatusTag status={row.status}>{enumLabel(row.status)}</StatusTag> },
  ];

  return (
    <>
      <div className="filters">
        <SearchSuggest placeholder="Search VIN, stock #, make or model" ariaLabel="Search VIN, stock #, make or model"
          value={draftQ} onChange={setDraftQ}
          suggest={async text => {
            const r = await sharedVehiclesApi.list({
              q: text, status, dealerId: dealerId ? Number(dealerId) : null, size: SUGGEST_LIMIT,
            });
            return (r.data.items || []).map(v => ({
              value: v.vin, label: `${v.modelYear} ${v.make} ${v.model}`,
              hint: [v.dealerName, v.vin, v.stockNumber].filter(Boolean).join(' · '),
            }));
          }}
          onPick={s => { setDraftQ(s.value); setQ(s.value); }}
          onEnter={() => setQ(draftQ)} />
        <select className="select" aria-label="Dealership" value={dealerId} onChange={e => setDealerId(e.target.value)}>
          <option value="">All dealerships</option>
          {dealers.map(d => <option key={d.id} value={String(d.id)}>{d.legalName}</option>)}
        </select>
        <select className="select" aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Status</option>
          <option value="IN_STOCK">In stock</option>
          <option value="SOLD">Sold</option>
        </select>
        <select className="select" aria-label="Rows per page" value={String(pageSize)}
          onChange={e => setPageSize(Number(e.target.value))}>
          {PAGE_SIZES.map(n => <option key={n} value={String(n)}>{n} per page</option>)}
        </select>
        <button className="btn" onClick={() => setQ(draftQ)}>Search</button>
        <button className="btn" onClick={reset}>Reset</button>
      </div>
      <PageState loading={loading} error={error} forbidden={forbidden} empty={!loading && !error && !forbidden && !rows.length}
        emptyText="No vehicles at other dealerships match." loadingText="Loading other dealerships' vehicles…"
        forbiddenText="Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.">
        <DataTable rows={rows} total={total} page={page}
          columns={columns} pageSize={pageSize} onPage={p => { setPage(p); void load(p); }}
          actions={row => <button className="btn-link" onClick={() => onView(row.id)}>View</button>}
          rowClassName={row => row.status === 'SOLD' ? 'sold-row' : ''}
          sort={sort} onSort={(key, dir) => setSort({ key, dir })} />
      </PageState>
    </>
  );
}
