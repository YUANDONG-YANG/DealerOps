import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageState from '../components/PageState';
import { vehiclesApi, type SaleTaxLine } from '../api/vehicles';
import { customersApi } from '../api/customers';
import { paymentsApi, type PaymentLedger } from '../api/payments';
import { describeError } from '../api/errors';
import { isTeamAdmin, useSessionStore } from '../store/session';
import { cad, enumLabel, km } from '../format';

/**
 * Printable invoice for a sold vehicle (DMS-30), laid out like the client's invoice template:
 * company block, bill to, invoice number and dates, the vehicle line (its description is the body
 * and fuel type) and the office fee line, totals
 * and a tax summary. Amounts come from the DMS sale; HST is on price + office fee − discount.
 * A sales member cannot read the payment ledger (PAY-05), so their copy has no payment or balance due.
 */
export default function InvoicePage() {
  const { vehicleId } = useParams();
  const dealer = useSessionStore();
  const canManage = isTeamAdmin(dealer.dealerRole);
  const [vehicle, setVehicle] = useState<any>(null);
  const [buyer, setBuyer] = useState<any>(null);
  const [ledger, setLedger] = useState<PaymentLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const id = Number(vehicleId);
    let active = true;
    (async () => {
      try {
        const v = (await vehiclesApi.get(id)).data;
        if (v.status !== 'SOLD') throw new Error('Only a sold vehicle has an invoice.');
        const [c, p] = await Promise.all([
          v.linkedCustomer ? customersApi.get(v.linkedCustomer.id).then(r => r.data) : Promise.resolve(null),
          canManage ? paymentsApi.ledger(id).then(r => r.data) : Promise.resolve(null),
        ]);
        if (!active) return;
        setVehicle(v);
        setBuyer(c);
        setLedger(p);
      } catch (e) {
        if (active) setError(e instanceof Error && !('response' in e) ? e.message : describeError(e, 'load the invoice'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [vehicleId, canManage]);

  // The dealer's own fee lines are invoice lines of their own (DMS-30); their total is the amount
  // the sale was taxed on with the vehicle.
  const fees: { name: string; amount: number }[] = vehicle?.soldFees ?? [];
  const feeTotal = Number(vehicle?.soldFeeTotal ?? 0);
  const discount = Number(vehicle?.soldDiscount ?? 0);
  const subtotal = Number(vehicle?.soldPrice ?? 0) + feeTotal;
  // Each tax the sale charged is its own line: HST, or GST and the provincial tax apart (DMS-32).
  const taxLines: SaleTaxLine[] = vehicle?.soldTaxLines ?? [];
  const taxCode = taxLines.length ? taxLines.map(line => line.name).join(' + ') : 'HST';
  const rateLabel = (line: SaleTaxLine) => line.rate != null ? `${line.name} ${+(line.rate * 100).toFixed(3)}%` : line.name;

  return (
    <div className="page" style={{ maxWidth: 880, margin: '0 auto' }}>
      <div className="no-print" style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        <Link to={`/dms?vehicleId=${vehicleId}`} className="btn">Back to vehicle</Link>
        <button className="btn btn-primary" onClick={() => window.print()} disabled={!vehicle}>Print</button>
      </div>
      <PageState loading={loading} error={error} loadingText="Loading invoice…">
        {vehicle && (
          <article className="invoice" aria-label="Invoice">
            <header className="invoice-company">
              <div>
                <div className="invoice-company-name">{dealer.dealerLegalName}</div>
                {dealer.dealerContactAddress && <div>{dealer.dealerContactAddress}</div>}
                <div>{[dealer.dealerContactPhone, dealer.dealerContactEmail].filter(Boolean).join(' | ')}</div>
                {dealer.dealerHstNumber && <div>GST/HST Registration No. {dealer.dealerHstNumber}</div>}
              </div>
              {dealer.dealerLogoDataUrl && <img className="invoice-logo" src={dealer.dealerLogoDataUrl} alt="Company logo" />}
            </header>

            <h1 className="invoice-title">INVOICE</h1>

            <section className="invoice-parties">
              <div role="group" aria-label="Bill to">
                <div className="invoice-label">BILL TO</div>
                {buyer ? (
                  <>
                    <div>{buyer.name}</div>
                    {buyer.homeAddress && <div>{buyer.homeAddress}</div>}
                    {buyer.phone && <div>{buyer.phone}</div>}
                  </>
                ) : (
                  <div>{vehicle.soldToName ?? 'Not recorded'}</div>
                )}
              </div>
              <table className="invoice-meta" aria-label="Invoice details"><tbody>
                <tr><th>INVOICE #</th><td>INV-{String(vehicle.soldOn).replace(/-/g, '')}-{vehicle.id}</td></tr>
                <tr><th>DATE</th><td>{vehicle.soldOn}</td></tr>
                <tr><th>DUE DATE</th><td>{vehicle.soldOn}</td></tr>
                <tr><th>TERMS</th><td>Due on receipt</td></tr>
              </tbody></table>
            </section>

            <table className="invoice-lines" aria-label="Invoice lines">
              <thead>
                <tr>
                  <th>DATE</th><th aria-label="Item" /><th>DESCRIPTION</th>
                  <th className="num">TAX</th><th className="num">QTY</th><th className="num">RATE</th><th className="num">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{vehicle.soldOn}</td>
                  <td>
                    <div>{vehicle.modelYear} {vehicle.make} {vehicle.model}</div>
                    {vehicle.exteriorColor && <div>{vehicle.exteriorColor}</div>}
                  </td>
                  <td>
                    <div>{[vehicle.bodyType, vehicle.fuelType].filter(Boolean).map(enumLabel).join(' · ')}</div>
                    <div>VIN {vehicle.vin}</div>
                    {vehicle.mileageKm != null && <div>Odometer {km(vehicle.mileageKm)}</div>}
                    {vehicle.stockNumber && <div>Stock No. {vehicle.stockNumber}</div>}
                  </td>
                  <td className="num">{taxCode}</td><td className="num">1</td>
                  <td className="num">{cad(vehicle.soldPrice)}</td><td className="num">{cad(vehicle.soldPrice)}</td>
                </tr>
                {fees.map((line, i) => (
                  <tr key={`fee-${i}`}>
                    <td /><td><strong>{line.name}</strong></td><td />
                    <td className="num">{taxCode}</td><td className="num">1</td>
                    <td className="num">{cad(line.amount)}</td><td className="num">{cad(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table className="invoice-totals" aria-label="Invoice totals"><tbody>
              <tr><th>SUBTOTAL</th><td>{cad(subtotal)}</td></tr>
              <tr><th>DISCOUNT</th><td>{cad(discount)}</td></tr>
              {taxLines.length
                ? taxLines.map(line => <tr key={line.name}><th>{line.name.toUpperCase()}</th><td>{cad(line.amount)}</td></tr>)
                : <tr><th>HST</th><td>Not recorded</td></tr>}
              <tr><th>TOTAL</th><td>{cad(vehicle.soldTotal)}</td></tr>
              {ledger && (
                <>
                  <tr><th>PAYMENT</th><td>{cad(ledger.paidTotal)}</td></tr>
                  <tr className="invoice-balance"><th>BALANCE DUE</th><td>{cad(ledger.balanceDue)}</td></tr>
                </>
              )}
            </tbody></table>

            <div className="invoice-label invoice-tax-title">TAX SUMMARY</div>
            <table className="invoice-tax" aria-label="Tax summary">
              <thead><tr><th>RATE</th><th>TAX</th><th>NET</th></tr></thead>
              <tbody>
                {taxLines.length
                  ? taxLines.map(line => (
                    <tr key={line.name}><td>{rateLabel(line)}</td><td>{cad(line.amount)}</td><td>{cad(subtotal - discount)}</td></tr>
                  ))
                  : <tr><td>HST</td><td>Not recorded</td><td>{cad(subtotal - discount)}</td></tr>}
              </tbody>
            </table>
          </article>
        )}
      </PageState>
    </div>
  );
}
