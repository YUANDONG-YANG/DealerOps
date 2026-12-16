import { cad } from '../format';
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
    // Blank is only ever a record saved before the title was tracked (DMS-31); the server keeps
    // the stored value on a patch and refuses a create without one.
    titleStatus: b.titleStatus === '' || b.titleStatus == null ? null : b.titleStatus,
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

/**
 * One undone sale of a vehicle (DMS-25), with what the buyer was charged kept as it stood: the
 * live fee lines go with the sale, so `soldFees` is the return's own copy (DMS-33).
 */
export interface SaleReturn {
  id: number; reason: SaleReturnReason; note: string | null; soldOn: string; soldPrice: number;
  soldHst: number | null; soldHstRate: number | null; soldTaxLines: SaleTaxLine[]; soldFeeTotal: number | null;
  soldFees: SaleFeeLine[]; soldDiscount: number | null; soldTotal: number | null;
  soldTitleStatus: VehicleTitleStatus | null;
  soldBy: string | null; buyerCustomerId: number | null; soldToName: string | null;
  returnedBy: string; returnedAt: string;
}

/**
 * One recorded test drive of a vehicle (CRM-22). A test drive claims nothing, so a vehicle in
 * stock carries as many of these, by as many customers, as the dealership gives.
 */
export interface TestDrive {
  id: number; vehicleId: number; customerId: number; customerName: string;
  drivenOn: string; note: string | null; recordedBy: string; createdAt: string;
}

/** The title a vehicle carries, on purchase and on sale (DMS-31). */
export type VehicleTitleStatus = 'CLEAN' | 'SALVAGE' | 'REBUILT' | 'AS_IS';
export const VEHICLE_TITLES: VehicleTitleStatus[] = ['CLEAN', 'SALVAGE', 'REBUILT', 'AS_IS'];

/** One tax a rate is made of, such as GST 5% or PST 7%; HST is a single part (DMS-32). */
export interface SalesTaxPart { name: string; rate: number }

/** One sales-tax rate the Sell pop-up offers: its parts and their sum, as a fraction (0.13 is 13%). */
export interface SalesTaxRate { label: string; rate: number; parts: SalesTaxPart[] }

/** One tax a sale charged; the rate is null only on a sale recorded before the rate was stored. */
export interface SaleTaxLine { name: string; rate: number | null; amount: number }

/** A tax line's name with its rate, e.g. "GST (5%)". */
export function taxLineLabel(line: { name: string; rate: number | null }): string {
  return line.rate != null ? `${line.name} (${+(line.rate * 100).toFixed(3)}%)` : line.name;
}

/** A sale's tax lines on one line of text, e.g. "GST (5%) $1,000.00 + PST (7%) $1,400.00". */
export function taxLinesText(lines: SaleTaxLine[]): string {
  return lines.map(line => `${taxLineLabel(line)} ${cad(line.amount)}`).join(' + ');
}

/** One fee the dealer charges on a sale: their own name for it and the amount (DMS-30). */
export interface SaleFeeLine { name: string; amount: number }

/** A tax rate is carried to five decimals, so it is held as whole hundred-thousandths. */
const RATE_SCALE = 100_000;

/**
 * A money amount the dealer typed, as whole cents. Every comparison and sum in the sell dialog
 * goes through this: adding the amounts as decimals drifts, so a discount of 10,000.10 reads as
 * more than a price of 10,000.05 plus a fee of 0.05, and a legitimate sale is refused. The form
 * allows at most two decimals, so one multiplication and a round is exact.
 */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/** Whole cents back to the amount the rest of the UI formats. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/**
 * Sales tax on an amount already in whole cents, to the cent, half away from zero, exactly as the
 * server computes it (DMS-24). Both sides must agree to the cent: the browser previews the tax,
 * the total and the balance due from this, and refuses a payment above the total before sending it.
 *
 * Binary floating point cannot do that directly. 10240.90 x 0.05 lands just below 512.045, so
 * rounding the product gives 512.04 where the server's decimal arithmetic gives 512.05. The
 * amount is therefore taken in whole cents and the rate in whole hundred-thousandths, and the
 * product of those two integers is divided exactly. Ten million dollars at 50% is 5e13, well
 * inside the safe integer range.
 */
export function hstCentsOn(cents: number, rate: number): number {
  const product = cents * Math.round(rate * RATE_SCALE);
  const size = Math.abs(product);
  const whole = Math.floor(size / RATE_SCALE);
  const remainder = size - whole * RATE_SCALE;
  return Math.sign(product) * (remainder * 2 >= RATE_SCALE ? whole + 1 : whole);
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
    if (p.soldTitle) params.soldTitle = p.soldTitle;
    if (p.soldCondition) params.soldCondition = p.soldCondition;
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
  /**
   * Records the sale, links or creates the CRM buyer and closes the vehicle's open leads in one
   * call; the response carries soldBy and soldToName. A buyer who is not in the CRM is created
   * there when newCustomer is given, so the sale links a real customer record.
   */
  sell: (
    id: number,
    b: {
      soldOn: string; soldPrice: unknown; version: number; titleStatus: string; conditionCode?: string | null;
      buyerCustomerId?: number | null; buyerName?: string | null;
      newCustomer?: { name: string; email: string; phone: string; homeAddress: string } | null;
      /** The dealer's own fee lines and the discount (DMS-30); no lines means no fee. */
      fees?: SaleFeeLine[]; discount?: unknown;
      /** The rate charged on this sale as a fraction, e.g. 0.13 (DMS-24). */
      hstRate?: unknown;
      /** Money taken at the till; the rest becomes the balance due. */
      amountReceived?: unknown; amountReceivedMethod?: string | null;
    },
  ) =>
    http.post(`/api/v1/vehicles/${id}/sell`, {
      soldOn: b.soldOn,
      soldPrice: b.soldPrice === '' || b.soldPrice == null ? b.soldPrice : Number(b.soldPrice),
      version: b.version,
      titleStatus: b.titleStatus,
      conditionCode: b.conditionCode ?? null,
      buyerCustomerId: b.buyerCustomerId ?? null,
      buyerName: b.buyerName ?? null,
      newCustomer: b.newCustomer ?? null,
      fees: (b.fees ?? []).map(f => ({ name: f.name, amount: Number(f.amount) })),
      discount: optionalAmount(b.discount),
      hstRate: optionalAmount(b.hstRate),
      amountReceived: optionalAmount(b.amountReceived),
      amountReceivedMethod: b.amountReceivedMethod ?? null,
    }),
  /** The sales tax the sell dialog offers (DMS-24): the dealership's default rate and the highest allowed. */
  salesTax: () => http.get<{ name: string; rate: number; rates: SalesTaxRate[] }>('/api/v1/vehicles/sales-tax'),
  /**
   * Changes the title and condition a sold vehicle was sold with (DMS-31, DMS-37); owner or
   * manager only. An omitted field keeps its stored value.
   */
  updateSoldTitle: (id: number, b: { titleStatus?: VehicleTitleStatus; conditionCode?: string; version: number }) =>
    http.patch(`/api/v1/vehicles/${id}/sold-title`, b),
  /** The vehicle's test drives, newest first (CRM-22). */
  testDrives: (id: number) => http.get<TestDrive[]>(`/api/v1/vehicles/${id}/test-drives`),
  /** Records a test drive of an in-stock vehicle; it does not link or reserve the vehicle (CRM-22). */
  recordTestDrive: (id: number, b: { customerId: number; drivenOn: string; note: string | null }) =>
    http.post<TestDrive>(`/api/v1/vehicles/${id}/test-drives`, b),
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
