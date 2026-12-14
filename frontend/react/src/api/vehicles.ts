import { http } from './http';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function vehicleWriteBody(b: any) {
  const body: Record<string, unknown> = {
    make: b.make,
    model: b.model,
    modelYear: b.modelYear === '' || b.modelYear == null ? b.modelYear : Number(b.modelYear),
    vin: b.vin,
    source: b.source,
    // Only an OTHER source carries the user's own source name (DMS-19).
    sourceOther: b.source === 'OTHER' && b.sourceOther?.trim() ? b.sourceOther.trim() : null,
    // Where the vehicle was acquired, for any source (DMS-20); blank clears it.
    acquiredFromName: b.acquiredFromName?.trim() || null,
    acquiredFromAddress: b.acquiredFromAddress?.trim() || null,
    purchaseCost: b.purchaseCost === '' || b.purchaseCost == null ? b.purchaseCost : Number(b.purchaseCost),
    addedOn: b.addedOn,
    conditionCode: b.conditionCode,
    repairCost: b.repairCost === '' || b.repairCost == null ? null : Number(b.repairCost),
    carfaxUrl: b.carfaxUrl === '' ? null : b.carfaxUrl,
    mileageKm: b.mileageKm === '' || b.mileageKm == null ? null : Number(b.mileageKm),
    exteriorColor: b.exteriorColor === '' ? null : b.exteriorColor,
    fuelType: b.fuelType === '' ? null : b.fuelType,
    stockNumber: b.stockNumber === '' ? null : b.stockNumber,
    listPrice: b.listPrice === '' || b.listPrice == null ? null : Number(b.listPrice),
  };
  // Omitted body type lets the API default a new vehicle to OTHER (VIN-03).
  if (b.bodyType) body.bodyType = b.bodyType;
  return body;
}

/** Why a sold vehicle went back into inventory (DMS-25); OTHER needs a note. */
export type SaleReturnReason = 'CUSTOMER_RETURN' | 'FINANCING_NOT_APPROVED' | 'DEAL_CANCELLED' | 'DATA_ENTRY_ERROR' | 'OTHER';
export const SALE_RETURN_REASONS: SaleReturnReason[] = ['CUSTOMER_RETURN', 'FINANCING_NOT_APPROVED', 'DEAL_CANCELLED', 'DATA_ENTRY_ERROR', 'OTHER'];

/** One undone sale of a vehicle (DMS-25). */
export interface SaleReturn {
  id: number; reason: SaleReturnReason; note: string | null; soldOn: string; soldPrice: number;
  soldHst: number | null; soldBy: string | null; buyerCustomerId: number | null; soldToName: string | null;
  returnedBy: string; returnedAt: string;
}

/** HST on a pre-tax price, rounded to the cent like the server (DMS-24). */
export function hstOn(price: number, rate: number): number {
  return Math.round(price * rate * 100 + Number.EPSILON) / 100;
}

/** An optional money input: empty is none, anything else is sent as a number for the server to validate. */
function optionalAmount(value: unknown): number | null {
  return value === '' || value == null ? null : Number(value);
}

/** Inventory for the signed-in dealership. An omitted body type lets the server default a new vehicle to OTHER. */
export const vehiclesApi = {
  list(p: Record<string, unknown> = {}) {
    const params: Record<string, unknown> = { page: p.page ?? 0, size: p.size ?? 10 };
    if (p.q) params.q = p.q;
    if (p.status) params.status = p.status;
    if (p.condition) params.condition = p.condition;
    if (p.bodyType) params.bodyType = p.bodyType;
    if (p.source) params.source = p.source;
    if (p.sourceOther) params.sourceOther = p.sourceOther;
    if (p.make) params.make = p.make;
    if (p.model) params.model = p.model;
    if (p.modelYear) params.modelYear = p.modelYear;
    if (p.unlinkedOnly) params.unlinkedOnly = true;
    if (p.openWorkOrdersOnly) params.openWorkOrdersOnly = true;
    if (p.adKind) params.adKind = p.adKind;
    if (p.medium) params.medium = p.medium;
    if (p.checkStatus) params.checkStatus = p.checkStatus;
    if (p.buyerSite) params.buyerSite = p.buyerSite;
    // `field,asc|desc`, e.g. `listPrice,desc`; omitted is newest first.
    if (p.sort) params.sort = p.sort;
    return http.get('/api/v1/vehicles', { params });
  },
  /** The custom source names the dealership has entered for OTHER-source vehicles (DMS-19). */
  sourceOtherOptions: () => http.get<string[]>('/api/v1/vehicles/source-other-options'),
  get: (id: number) => http.get(`/api/v1/vehicles/${id}`),
  create: (b: object) => http.post('/api/v1/vehicles', vehicleWriteBody(b)),
  update: (id: number, b: object & { version?: number }) =>
    http.patch(`/api/v1/vehicles/${id}`, { ...vehicleWriteBody(b), version: b.version }),
  /** Records the sale, links the CRM buyer and closes the vehicle's open leads in one call; the response carries soldBy and soldToName. */
  sell: (
    id: number,
    b: {
      soldOn: string; soldPrice: unknown; version: number; buyerCustomerId?: number | null; buyerName?: string | null;
      /** Optional office fee and discount (DMS-30); empty means none. */
      officeFee?: unknown; discount?: unknown;
    },
  ) =>
    http.post(`/api/v1/vehicles/${id}/sell`, {
      soldOn: b.soldOn,
      soldPrice: b.soldPrice === '' || b.soldPrice == null ? b.soldPrice : Number(b.soldPrice),
      version: b.version,
      buyerCustomerId: b.buyerCustomerId ?? null,
      buyerName: b.buyerName ?? null,
      officeFee: optionalAmount(b.officeFee),
      discount: optionalAmount(b.discount),
    }),
  /** The HST a sale adds (DMS-24), for the sell dialog's preview; the server computes the stored amount. */
  salesTax: () => http.get<{ name: string; rate: number }>('/api/v1/vehicles/sales-tax'),
  /** Returns a sold vehicle to inventory with a reason (DMS-25); owner or manager only. */
  returnToInventory: (id: number, b: { reason: SaleReturnReason; note: string | null; version: number }) =>
    http.post(`/api/v1/vehicles/${id}/return-to-inventory`, b),
  /** The vehicle's undone sales, newest first (DMS-25). */
  returns: (id: number) => http.get<SaleReturn[]>(`/api/v1/vehicles/${id}/returns`),
  delete: (id: number) => http.delete(`/api/v1/vehicles/${id}`),
  /** Share content for a vehicle listed on the buyer site (SHOP-08, SHOP-09); 409 when it is not listed. */
  share: (id: number) => http.get<VehicleShare>(`/api/v1/vehicles/${id}/share`),
  /** Records which share channel a staff member used, for the audit log (SHOP-10). */
  recordShare: (id: number, channel: ShareChannel) => http.post(`/api/v1/vehicles/${id}/share`, { channel }),
};

/**
 * One vehicle of another dealership in the shared inventory (DMS-21, DMS-22): read only, with the
 * owning dealership's name and contact card, and none of the cost, source or sale fields.
 */
export type SharedVehicle = {
  id: number;
  dealerId: number;
  dealerName: string;
  dealerContactPhone: string;
  dealerContactEmail: string;
  dealerContactAddress: string;
  vin: string;
  make: string;
  model: string;
  modelYear: number;
  addedOn: string;
  conditionCode: string;
  bodyType: string;
  carfaxUrl: string | null;
  mileageKm: number | null;
  exteriorColor: string | null;
  fuelType: string | null;
  stockNumber: string | null;
  listPrice: number | null;
  soldOn: string | null;
  status: 'IN_STOCK' | 'SOLD';
  /** First photo in gallery order, for the row thumbnail (DMS-23). */
  coverPhotoId: number | null;
};

/** Other dealerships' inventory for an Owner or Manager (DMS-21); a Sales member gets 403. */
export const sharedVehiclesApi = {
  list(p: { q?: string; status?: string; dealerId?: number | null; sort?: string; page?: number; size?: number } = {}) {
    const params: Record<string, unknown> = { page: p.page ?? 0, size: p.size ?? 10 };
    if (p.q) params.q = p.q;
    if (p.status) params.status = p.status;
    if (p.dealerId) params.dealerId = p.dealerId;
    if (p.sort) params.sort = p.sort;
    return http.get<{ items: SharedVehicle[]; totalElements: number }>('/api/v1/vehicles/shared', { params });
  },
  get: (id: number) => http.get<SharedVehicle>(`/api/v1/vehicles/shared/${id}`),
};

/** Public share content for one listed vehicle; carries no price, VIN, cost or customer data. */
export interface VehicleShare {
  vehicleId: number;
  dealerId: number;
  title: string;
  caption: string;
  pageUrl: string;
  shareUrl: string;
  photoUrl: string | null;
}

export type ShareChannel = 'FACEBOOK' | 'INSTAGRAM' | 'COPY_LINK' | 'DOWNLOAD_PHOTO';
