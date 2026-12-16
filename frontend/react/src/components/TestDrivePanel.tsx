import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { vehiclesApi, type TestDrive } from '../api/vehicles';
import { customersApi } from '../api/customers';
import { collectAllPages, codeOf, messageOf, statusOf } from '../api/http';
import { describeError } from '../api/errors';

interface Props {
  vehicleId: number;
  /** True once the vehicle is sold: its test drives are history, and no more can be recorded. */
  sold: boolean;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function todayIso() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function mapWrite(e: unknown) {
  const code = codeOf(e);
  if (code === 'SOLD_LOCKED') return 'This vehicle is sold, so no more test drives can be recorded.';
  if (code === 'VALIDATION') return messageOf(e, 'Check the customer and the date.');
  if (statusOf(e) === 404 || code === 'NOT_FOUND') return 'Vehicle not found; refresh the list.';
  return describeError(e, 'record the test drive');
}

/**
 * The vehicle's test drives (CRM-22), newest first, with a form to record another.
 *
 * A test drive says a customer drove this vehicle. It is not a claim on it: several customers may
 * drive the same in-stock vehicle, one after another, and none of them holds it. Ownership is the
 * separate linked customer, which the sale creates.
 */
export default function TestDrivePanel({ vehicleId, sold }: Props) {
  const [rows, setRows] = useState<TestDrive[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [form, setForm] = useState({ customerId: '', drivenOn: todayIso(), note: '' });
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError('');
    return vehiclesApi.testDrives(vehicleId)
      .then(r => setRows(r.data))
      .catch(e => { setRows([]); setError(describeError(e, 'load test drives')); });
  }, [vehicleId]);

  useEffect(() => { void load(); }, [load]);

  // The customer list is only needed by the form, so a sold vehicle does not fetch it.
  useEffect(() => {
    if (sold) return;
    let active = true;
    collectAllPages<any>(p => customersApi.list({ page: p, size: 100 }))
      .then(list => { if (active) setCustomers(list); })
      .catch(() => { if (active) setCustomers([]); });
    return () => { active = false; };
  }, [sold]);

  async function record() {
    setFormError('');
    if (!form.customerId) { setFormError('Choose the customer who drove it'); return; }
    const drivenOn = form.drivenOn.trim();
    if (!DATE_PATTERN.test(drivenOn) || Number.isNaN(Date.parse(drivenOn))) {
      setFormError('Use the format YYYY-MM-DD'); return;
    }
    if (drivenOn > todayIso()) { setFormError('Date cannot be in the future'); return; }
    setSaving(true);
    try {
      await vehiclesApi.recordTestDrive(vehicleId, {
        customerId: Number(form.customerId),
        drivenOn,
        note: form.note.trim() || null,
      });
      setForm({ customerId: '', drivenOn: todayIso(), note: '' });
      await load();
    } catch (e) {
      setFormError(mapWrite(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Test drives">
      <h3>Test drives</h3>
      {error && <p className="danger-text">{error}</p>}
      {!rows.length && !error && (
        <p className="muted">No test drives recorded. A test drive does not reserve the vehicle.</p>
      )}
      {rows.map(t => (
        <div key={t.id} className="form-item">
          <Link to={`/crm?customerId=${t.customerId}`}>{t.customerName}</Link>
          <span className="muted"> · drove it {t.drivenOn} · recorded by {t.recordedBy}</span>
          {t.note && <div className="muted">{t.note}</div>}
        </div>
      ))}

      {!sold && (
        <>
          <div className="form-item">
            <label className="form-label form-required" htmlFor="test-drive-customer">Customer</label>
            <select id="test-drive-customer" className="select" value={form.customerId}
              onChange={e => setForm(f => ({ ...f, customerId: e.target.value }))}>
              <option value="">Choose a customer</option>
              {customers.map(c => <option key={c.id} value={String(c.id)}>{c.name} · {c.phone}</option>)}
            </select>
          </div>
          <div className="form-item">
            <label className="form-label form-required" htmlFor="test-drive-date">Date</label>
            <input id="test-drive-date" className="input" type="date" lang="en" value={form.drivenOn}
              onChange={e => setForm(f => ({ ...f, drivenOn: e.target.value }))} />
          </div>
          <div className="form-item">
            <label className="form-label" htmlFor="test-drive-note">Note</label>
            <textarea id="test-drive-note" className="input" rows={2} maxLength={500} value={form.note}
              onChange={e => setForm(f => ({ ...f, note: e.target.value }))} />
          </div>
          {formError && <p className="danger-text">{formError}</p>}
          <button type="button" className="btn" disabled={saving} onClick={() => void record()}>
            {saving ? 'Recording…' : 'Record test drive'}
          </button>
        </>
      )}
    </section>
  );
}
