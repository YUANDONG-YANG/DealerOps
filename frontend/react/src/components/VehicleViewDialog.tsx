import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Car } from 'lucide-react';
import { sharedVehiclesApi, taxLineLabel, vehiclesApi, type SaleTaxLine, type SharedVehicle } from '../api/vehicles';
import { photosApi, sharedPhotosApi } from '../api/photos';
import { describeError } from '../api/errors';
import { cad, enumLabel, km } from '../format';
import { useSessionStore } from '../store/session';
import StatusTag from './StatusTag';
import SaleReturnHistory from './SaleReturnHistory';

/** The caller's own vehicle as `GET /api/v1/vehicles/{id}` returns it; only the fields shown here. */
interface OwnVehicle {
  id: number; vin: string; make: string; model: string; modelYear: number;
  source: string; sourceOther: string | null; acquiredFromName: string | null; acquiredFromAddress: string | null;
  purchaseCost: number; addedOn: string; conditionCode: string; titleStatus: string | null;
  bodyType: string; repairCost: number | null;
  carfaxUrl: string | null; mileageKm: number | null; exteriorColor: string | null; fuelType: string | null;
  stockNumber: string | null; listPrice: number | null; soldOn: string | null; soldPrice: number | null;
  soldTaxLines: SaleTaxLine[]; soldTotal: number | null;
  soldFeeTotal: number | null; soldFees: { name: string; amount: number }[]; soldDiscount: number | null;
  soldTitleStatus: string | null;
  soldBy: string | null; soldToName: string | null; status: string;
  linkedCustomer: { id: number; name: string } | null; openWorkOrders: number; leadCount: number;
}

interface Props {
  /** The vehicle to show; null keeps the dialog closed. */
  vehicleId: number | null;
  /** True for another dealership's vehicle: the shared inventory routes and restricted fields (DMS-21). */
  shared: boolean;
  onClose: () => void;
}

const notSet = <span className="muted">Not set</span>;

function text(value: string | number | null | undefined): ReactNode {
  return value == null || value === '' ? notSet : value;
}

function carfax(url: string | null): ReactNode {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">Open Carfax report</a> : notSet;
}

/** Fields every viewer may see, own or shared. */
function commonFields(v: OwnVehicle | SharedVehicle): [string, ReactNode][] {
  return [
    ['VIN', v.vin],
    ['Stock number', text(v.stockNumber)],
    ['Status', <StatusTag status={v.status}>{enumLabel(v.status)}</StatusTag>],
    ['Body type', enumLabel(v.bodyType)],
    ['Condition', enumLabel(v.conditionCode)],
    ['Mileage', text(km(v.mileageKm))],
    ['Exterior colour', text(v.exteriorColor)],
    ['Fuel type', v.fuelType ? enumLabel(v.fuelType) : notSet],
    ['List price', v.listPrice != null ? cad(v.listPrice) : notSet],
    ['Date added', v.addedOn],
    ['Carfax', carfax(v.carfaxUrl)],
    ['Date sold', text(v.soldOn)],
  ];
}

// GST and the provincial tax are rows of their own (DMS-32).
function taxRows(lines: SaleTaxLine[] | undefined): [string, ReactNode][] {
  return lines?.length ? lines.map(line => [taxLineLabel(line), cad(line.amount)]) : [['HST', notSet]];
}

function ownFields(v: OwnVehicle): [string, ReactNode][] {
  return [
    ...commonFields(v),
    ['Source', v.sourceOther ? `${enumLabel(v.source)}: ${v.sourceOther}` : enumLabel(v.source)],
    ['Acquired from', text(v.acquiredFromName)],
    ['Acquired from address', text(v.acquiredFromAddress)],
    ['Title', v.titleStatus ? enumLabel(v.titleStatus) : notSet],
    ['Purchase cost', cad(v.purchaseCost)],
    ['Repair cost', v.repairCost != null ? cad(v.repairCost) : notSet],
    ['Sold price', v.soldPrice != null ? cad(v.soldPrice) : notSet],
    ['Sold with title', v.soldTitleStatus ? enumLabel(v.soldTitleStatus) : notSet],
    ['Fees', v.soldFees?.length
      ? v.soldFees.map(line => `${line.name} ${cad(line.amount)}`).join(' · ')
      : v.soldPrice != null ? cad(0) : notSet],
    ['Discount', v.soldPrice != null ? cad(v.soldDiscount ?? 0) : notSet],
    ...taxRows(v.soldTaxLines),
    ['Total paid by customer', v.soldTotal != null ? cad(v.soldTotal) : notSet],
    ['Sold by', text(v.soldBy)],
    // A customer linked to an in-stock vehicle is a test drive or a hold, not a buyer (CRM-07).
    ['Sold to', text(v.status === 'SOLD' ? (v.linkedCustomer?.name || v.soldToName) : null)],
    ['Open work orders', v.openWorkOrders ?? 0],
    ['Leads', v.leadCount ?? 0],
  ];
}

function sharedFields(v: SharedVehicle): [string, ReactNode][] {
  return [
    ['Dealership', v.dealerName],
    ['Dealership phone', text(v.dealerContactPhone)],
    ['Dealership email', text(v.dealerContactEmail)],
    ['Dealership address', text(v.dealerContactAddress)],
    ...commonFields(v),
  ];
}

/** Value on the printed sheet; a missing one prints "Not recorded", as on the bill of sale. */
function printed(value: string | number | null | undefined): string {
  return value == null || value === '' ? 'Not recorded' : String(value);
}

/**
 * The one-page vehicle sheet that Print sends to the printer (DMS-29): the dealership name and the
 * eight listing fields, nothing else. It is hidden on screen; the print stylesheet hides every other
 * child of <body> while it is mounted.
 */
function VehiclePrintSheet({ vehicle, dealerName }: { vehicle: OwnVehicle | SharedVehicle; dealerName: string | null }) {
  const rows: [string, string | number | null][] = [
    ['VIN', vehicle.vin],
    ['Year', vehicle.modelYear],
    ['Make', vehicle.make],
    ['Model', vehicle.model],
    ['List price', vehicle.listPrice != null ? cad(vehicle.listPrice) : null],
    ['Stock number', vehicle.stockNumber],
    ['Mileage', km(vehicle.mileageKm)],
    ['Fuel type', vehicle.fuelType ? enumLabel(vehicle.fuelType) : null],
  ];
  return createPortal(
    <div className="vehicle-print-sheet">
      <h1>{printed(dealerName)}</h1>
      <table>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}><th>{label}</th><td>{printed(value)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>,
    document.body,
  );
}

/**
 * Read-only View pop-up of one vehicle (DMS-22): its details and a photo gallery with a large photo
 * and thumbnails to switch. The caller's own vehicle shows every field; another dealership's shows
 * the shared fields with the dealership's name and contact. Closes with Close, the overlay or Escape.
 * Photos load as blobs (an <img> cannot send the bearer token) and their object URLs are revoked
 * when the dialog closes or shows another vehicle. Print (DMS-29) prints a vehicle sheet with the
 * owning dealership's name: the caller's own, or the shared vehicle's dealership.
 */
export default function VehicleViewDialog({ vehicleId, shared, onClose }: Props) {
  const [vehicle, setVehicle] = useState<OwnVehicle | SharedVehicle | null>(null);
  const [photoIds, setPhotoIds] = useState<number[]>([]);
  const [urls, setUrls] = useState<Record<number, string>>({});
  // Photos whose image could not be loaded; the large photo shows a failure note for them.
  const [failed, setFailed] = useState<number[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const urlsRef = useRef<string[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const ownDealerName = useSessionStore((s) => s.dealerLegalName);

  useEffect(() => {
    if (vehicleId == null) return;
    let active = true;
    setVehicle(null);
    setPhotoIds([]);
    setUrls({});
    setFailed([]);
    setSelectedId(null);
    setError('');
    const photos = shared ? sharedPhotosApi : photosApi;
    void (async () => {
      try {
        const [v, list] = await Promise.all([
          shared ? sharedVehiclesApi.get(vehicleId) : vehiclesApi.get(vehicleId),
          photos.list(vehicleId),
        ]);
        if (!active) return;
        const ids = (list.data || []).map(p => p.id);
        setVehicle(v.data);
        setPhotoIds(ids);
        setSelectedId(ids[0] ?? null);
        for (const id of ids) {
          try {
            const r = await photos.content(vehicleId, id);
            if (!active) return;
            const url = URL.createObjectURL(r.data);
            urlsRef.current.push(url);
            setUrls(prev => ({ ...prev, [id]: url }));
          } catch {
            if (!active) return;
            setFailed(prev => [...prev, id]);
          }
        }
      } catch (e) {
        if (active) setError(describeError(e, 'load vehicle'));
      }
    })();
    return () => {
      active = false;
      urlsRef.current.forEach(url => URL.revokeObjectURL(url));
      urlsRef.current = [];
    };
  }, [vehicleId, shared]);

  // Focus moves into the dialog when it opens, so Escape and Tab act inside it, and returns to the
  // element that opened it (the row's View button) when it closes.
  useEffect(() => {
    if (vehicleId == null) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, [vehicleId]);

  useEffect(() => {
    if (vehicleId == null) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [vehicleId, onClose]);

  if (vehicleId == null) return null;

  const title = vehicle ? `${vehicle.modelYear} ${vehicle.make} ${vehicle.model}` : 'Vehicle';
  const fields = vehicle ? (shared ? sharedFields(vehicle as SharedVehicle) : ownFields(vehicle as OwnVehicle)) : [];
  const selectedUrl = selectedId != null ? urls[selectedId] : undefined;

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog vehicle-view-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}
        tabIndex={-1} ref={dialogRef} onClick={e => e.stopPropagation()}>
        <h2 className="dialog-header" id={titleId}>{title}</h2>
        <div className="dialog-body">
          {error && <p className="danger-text">{error}</p>}
          {!vehicle && !error && <p className="muted">Loading…</p>}
          {vehicle && (
            <>
              <div className="vehicle-view-gallery">
                {photoIds.length === 0 ? (
                  <div className="vehicle-view-photo vehicle-thumb-placeholder" role="img" aria-label="No photos">
                    <Car size={40} aria-hidden="true" />
                    <span className="muted">No photos</span>
                  </div>
                ) : (
                  <>
                    {selectedUrl
                      ? <img className="vehicle-view-photo" src={selectedUrl} alt={`Photo of ${title}`} />
                      : (
                        <div className="vehicle-view-photo vehicle-thumb-placeholder">
                          <span className="muted">{selectedId != null && failed.includes(selectedId) ? 'Photo unavailable.' : 'Loading photo…'}</span>
                        </div>
                      )}
                    {photoIds.length > 1 && (
                      <div className="photo-grid">
                        {photoIds.map((id, i) => urls[id] && (
                          <button key={id} type="button" aria-label={`Show photo ${i + 1}`}
                            aria-pressed={id === selectedId} className="vehicle-view-thumb-btn"
                            onClick={() => setSelectedId(id)}>
                            <img className={`photo-thumb${id === selectedId ? ' selected' : ''}`} src={urls[id]} alt="" />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
              <dl className="vehicle-view-fields">
                {fields.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {!shared && <SaleReturnHistory vehicleId={vehicleId} />}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button className="btn" onClick={() => window.print()} disabled={!vehicle}>Print</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
      {vehicle && (
        <VehiclePrintSheet vehicle={vehicle} dealerName={shared ? (vehicle as SharedVehicle).dealerName : ownDealerName} />
      )}
    </div>
  );
}
