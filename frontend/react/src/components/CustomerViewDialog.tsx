import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { customersApi, type CustomerAttachment } from '../api/customers';
import { isClosedStage, leadsApi, stageLabel } from '../api/leads';
import { describeError } from '../api/errors';
import { enumLabel } from '../format';
import { useSessionStore } from '../store/session';
import StatusTag from './StatusTag';

interface Props {
  /** The customer to show; null keeps the dialog closed. */
  customerId: number | null;
  onClose: () => void;
  /** Opens the customer in the edit drawer. */
  onEdit: (id: number) => void;
}

const notSet = <span className="muted">Not set</span>;

function text(value: string | null | undefined): ReactNode {
  return value ? value : notSet;
}

/**
 * Read-only View pop-up of one customer (CRM-20): contact details, status, notes, linked vehicles,
 * leads and, for the dealership owner, the ID documents on file (CRM-18). Closes with Close, the
 * overlay or Escape; Edit opens the customer in the drawer.
 */
export default function CustomerViewDialog({ customerId, onClose, onEdit }: Props) {
  const isOwner = useSessionStore(s => s.dealerRole === 'OWNER');
  const [customer, setCustomer] = useState<any>(null);
  const [leads, setLeads] = useState<any[]>([]);
  const [leadTotal, setLeadTotal] = useState(0);
  const [files, setFiles] = useState<CustomerAttachment[]>([]);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (customerId == null) return;
    let active = true;
    setCustomer(null);
    setLeads([]);
    setLeadTotal(0);
    setFiles([]);
    setError('');
    void (async () => {
      try {
        const [c, l, f] = await Promise.all([
          customersApi.get(customerId),
          leadsApi.list({ customerId, page: 0, size: 10 }),
          isOwner ? customersApi.attachments(customerId) : Promise.resolve(null),
        ]);
        if (!active) return;
        setCustomer(c.data);
        setLeads(l.data.items || []);
        setLeadTotal(l.data.totalElements ?? 0);
        setFiles(f?.data ?? []);
      } catch (e) {
        if (active) setError(describeError(e, 'load customer'));
      }
    })();
    return () => { active = false; };
  }, [customerId, isOwner]);

  // Focus moves into the dialog when it opens and returns to the row's View button when it closes.
  useEffect(() => {
    if (customerId == null) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, [customerId]);

  useEffect(() => {
    if (customerId == null) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [customerId, onClose]);

  if (customerId == null) return null;

  const fields: [string, ReactNode][] = customer ? [
    ['Name', customer.name],
    ['Status', customer.status ? <StatusTag status={customer.status}>{enumLabel(customer.status)}</StatusTag> : notSet],
    ['Email', text(customer.email)],
    ['Phone', text(customer.phone)],
    ['Home address', text(customer.homeAddress)],
    ['Notes', text(customer.notes)],
  ] : [];

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog vehicle-view-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}
        tabIndex={-1} ref={dialogRef} onClick={e => e.stopPropagation()}>
        <h2 className="dialog-header" id={titleId}>{customer ? customer.name : 'Customer'}</h2>
        <div className="dialog-body">
          {error && <p className="danger-text">{error}</p>}
          {!customer && !error && <p className="muted">Loading…</p>}
          {customer && (
            <>
              <dl className="vehicle-view-fields">
                {fields.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd style={label === 'Notes' ? { whiteSpace: 'pre-wrap' } : undefined}>{value}</dd>
                  </div>
                ))}
              </dl>

              <h3>Vehicles</h3>
              {!(customer.linkedVehicles || []).length && <p className="muted">No linked vehicles.</p>}
              {(customer.linkedVehicles || []).map((v: any) => (
                <div key={v.id}>
                  <Link to={`/dms?vehicleId=${v.id}`}>{v.modelYear} {v.make} {v.model}</Link>
                  <span className="muted"> · {v.vin} · {enumLabel(v.status)}</span>
                </div>
              ))}

              <h3>Leads</h3>
              {!leads.length && <p className="muted">No leads for this customer.</p>}
              {leads.map(l => (
                <div key={l.id}>
                  <Link to={`/leads?leadId=${l.id}`}>
                    {stageLabel(l.stage)} · {l.vehicle ? `${l.vehicle.modelYear} ${l.vehicle.make} ${l.vehicle.model}` : 'No vehicle'}
                  </Link>
                  <span className="muted"> · Follow-up {isClosedStage(l.stage) ? 'not needed' : l.nextFollowUpOn || 'not scheduled'}</span>
                </div>
              ))}
              {leadTotal > leads.length && <p className="muted">Showing {leads.length} of {leadTotal} leads.</p>}

              <h3>ID documents</h3>
              {!isOwner ? (
                <p className="muted">Only the owner can view uploaded ID documents.</p>
              ) : files.length ? (
                <ul>{files.map(f => <li key={f.id}>{f.fileName}</li>)}</ul>
              ) : (
                <p className="muted">No ID documents.</p>
              )}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button className="btn" onClick={onClose}>Close</button>
          {customer && <button className="btn btn-primary" onClick={() => onEdit(customer.id)}>Edit</button>}
        </div>
      </div>
    </div>
  );
}
