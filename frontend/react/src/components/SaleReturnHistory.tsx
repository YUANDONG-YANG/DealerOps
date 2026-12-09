import { useEffect, useState } from 'react';
import { vehiclesApi, type SaleReturn } from '../api/vehicles';
import { describeError } from '../api/errors';
import { cad, dateTimeLocal, enumLabel } from '../format';

interface Props {
  vehicleId: number;
  /** Changes after a return so the list reloads. */
  refreshKey?: unknown;
}

/**
 * The vehicle's undone sales (DMS-25), newest first: when and why each sale went back into
 * inventory, who returned it and the sale that was undone. Renders nothing when there is none.
 */
export default function SaleReturnHistory({ vehicleId, refreshKey }: Props) {
  const [rows, setRows] = useState<SaleReturn[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    vehiclesApi.returns(vehicleId)
      .then(r => { if (active) setRows(r.data); })
      .catch(e => { if (active) { setRows([]); setError(describeError(e, 'load sale returns')); } });
    return () => { active = false; };
  }, [vehicleId, refreshKey]);

  if (error) return <p className="danger-text">{error}</p>;
  if (!rows.length) return null;
  return (
    <section aria-label="Sale returns">
      <h3>Sale returns</h3>
      {rows.map(r => (
        <div key={r.id} className="form-item">
          <strong>{enumLabel(r.reason)}</strong>
          {r.note && <span>: {r.note}</span>}
          <div className="muted">
            Returned {dateTimeLocal(r.returnedAt)} by {r.returnedBy} · Sold {r.soldOn} to {r.soldToName || 'unknown buyer'} for{' '}
            {cad(r.soldPrice)}{r.soldHst != null ? ` + HST ${cad(r.soldHst)}` : ''}
          </div>
        </div>
      ))}
    </section>
  );
}
