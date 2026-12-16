import { http } from './http';

const DUPLICATE_FIELD_LABELS: Record<string, string> = {
  name: 'name', email: 'email', phone: 'phone', homeAddress: 'address',
};

/**
 * Confirm text for a customer whose fields match another one, e.g.
 * "A customer with this name and phone already exists. Create anyway?".
 *
 * @param fields matching fields from {@link customersApi.duplicates}
 * @param verb "Create" for a new customer, "Save" for an edit
 */
export function duplicateCustomerMessage(fields: string[], verb: 'Create' | 'Save' = 'Create'): string {
  const labels = fields.map((f) => DUPLICATE_FIELD_LABELS[f] ?? f);
  const joined = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}` : labels[0];
  return `A customer with this ${joined} already exists. ${verb} anyway?`;
}

/** A customer's ID document (CRM-18); listed for the dealership owner only. */
export type CustomerAttachment = {
  id: number; customerId: number; fileName: string; contentType: string; sizeBytes: number;
  uploadedBy: string; createdAt: string;
};

/** Where a customer stands (CRM-19): after a test drive, or once they bought. Older customers have none. */
export type CustomerStatus = 'TEST_DRIVE' | 'PURCHASED';
export const CUSTOMER_STATUSES: CustomerStatus[] = ['TEST_DRIVE', 'PURCHASED'];

type CustomerBody = { name: string; email: string; phone: string; homeAddress: string; notes?: string; status?: CustomerStatus | null };

/** CRM customers for the signed-in dealership, including linking and unlinking a vehicle. */
export const customersApi = {
  /** The vehicles this customer has test driven, newest first (CRM-22). */
  testDrives: (id: number) => http.get(`/api/v1/customers/${id}/test-drives`),
  list(p: Record<string, unknown> = {}) {
    const params: Record<string, unknown> = { page: p.page ?? 0, size: p.size ?? 10 };
    if (p.q) params.q = p.q;
    if (p.linked === true || p.linked === false || p.linked === 'true' || p.linked === 'false') params.linked = p.linked;
    if (p.status) params.status = p.status;
    return http.get('/api/v1/customers', { params });
  },
  get: (id: number) => http.get(`/api/v1/customers/${id}`),
  /** Fields (name, email, phone, homeAddress) that match another customer; excludeId skips the one being edited. */
  duplicates: (b: { name: string; email: string; phone: string; homeAddress: string }, excludeId?: number) =>
    http.get<{ fields: string[] }>('/api/v1/customers/duplicates', {
      params: { name: b.name, email: b.email, phone: b.phone, homeAddress: b.homeAddress, excludeId },
    }),
  create: (b: CustomerBody) =>
    http.post('/api/v1/customers', b),
  update: (id: number, b: CustomerBody & { version: number }) =>
    http.patch(`/api/v1/customers/${id}`, b),
  delete: (id: number) => http.delete(`/api/v1/customers/${id}`),
  link: (id: number, vehicleId: number) => http.put(`/api/v1/customers/${id}/vehicles/${vehicleId}`),
  unlink: (id: number, vehicleId: number) => http.delete(`/api/v1/customers/${id}/vehicles/${vehicleId}`),
  /** Every active customer as CSV (CRM-17), owner only; a blob so the bearer token is sent. */
  exportCsv: () => http.get<Blob>('/api/v1/customers/export', { responseType: 'blob' }),
  /** ID documents of a customer (CRM-18), owner only. */
  attachments: (id: number) => http.get<CustomerAttachment[]>(`/api/v1/customers/${id}/attachments`),
  uploadAttachment: (id: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    // Drop the shared JSON content type so the runtime sets multipart/form-data with a boundary.
    return http.post<CustomerAttachment>(`/api/v1/customers/${id}/attachments`, form, {
      headers: { 'Content-Type': undefined },
    });
  },
  /** File bytes as a blob, so the bearer token is sent. */
  attachmentContent: (id: number, attachmentId: number) =>
    http.get<Blob>(`/api/v1/customers/${id}/attachments/${attachmentId}/content`, { responseType: 'blob' }),
  deleteAttachment: (id: number, attachmentId: number) =>
    http.delete(`/api/v1/customers/${id}/attachments/${attachmentId}`),
};
