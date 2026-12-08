import { test, expect } from '../../support/fixtures';
import { expectStatus, uniqueSuffix, type Api } from '../../support/api';

// DMS-23 / INV-05: every inventory row carries `coverPhotoId`, the vehicle's first photo in gallery
// order (oldest first), or null without photos (design/14 vehicles and shared inventory;
// requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md).
// Dealer A's owner (staffApi) owns the own-list vehicles and reads dealer B's (rivalApi) shared ones.

// The API omits null fields, so an absent coverPhotoId reads as null.
type CoverRow = { id: number; coverPhotoId?: number | null };

// A make unique to one test, so searching for it returns only this test's vehicles.
function uniqueMake() {
  return `Cover${uniqueSuffix()}`.slice(0, 30);
}

async function listRows(api: Api, path: string, make: string) {
  const res = await api.get(path, { q: make, size: 50 });
  await expectStatus(res, 200);
  return ((await res.json()) as { items: CoverRow[] }).items;
}

async function coverInList(api: Api, path: string, make: string, vehicleId: number) {
  const row = (await listRows(api, path, make)).find((r) => r.id === vehicleId);
  expect(row, `vehicle ${vehicleId} in ${path}`).toBeDefined();
  return row!.coverPhotoId ?? null;
}

async function coverInDetail(api: Api, path: string) {
  const res = await api.get(path);
  await expectStatus(res, 200);
  return ((await res.json()) as CoverRow).coverPhotoId ?? null;
}

test.describe('DMS-23 vehicle cover photo', () => {
  test('DMS-23 / INV-05: a vehicle without photos has a null coverPhotoId on the list and the detail', async ({ staffApi }) => {
    const make = uniqueMake();
    const vehicle = await staffApi.createVehicle({ make });

    expect((vehicle as { coverPhotoId?: number | null }).coverPhotoId ?? null).toBeNull();
    expect(await coverInList(staffApi, '/api/v1/vehicles', make, vehicle.id)).toBeNull();
    expect(await coverInDetail(staffApi, `/api/v1/vehicles/${vehicle.id}`)).toBeNull();
  });

  test('DMS-23 / INV-05: coverPhotoId is the first photo in gallery order and follows deletes', async ({ staffApi }) => {
    const make = uniqueMake();
    const vehicle = await staffApi.createVehicle({ make });
    const first = await staffApi.uploadPhoto(vehicle.id);
    const second = await staffApi.uploadPhoto(vehicle.id);

    // The gallery's own order decides the cover.
    const gallery = await staffApi.get(`/api/v1/vehicles/${vehicle.id}/photos`);
    await expectStatus(gallery, 200);
    expect(((await gallery.json()) as { id: number }[]).map((p) => p.id)).toEqual([first.id, second.id]);

    expect(await coverInList(staffApi, '/api/v1/vehicles', make, vehicle.id)).toBe(first.id);
    expect(await coverInDetail(staffApi, `/api/v1/vehicles/${vehicle.id}`)).toBe(first.id);

    // Deleting the cover makes the next photo the cover; deleting the last one clears it.
    await expectStatus(await staffApi.delete(`/api/v1/vehicles/${vehicle.id}/photos/${first.id}`), 204);
    expect(await coverInList(staffApi, '/api/v1/vehicles', make, vehicle.id)).toBe(second.id);
    expect(await coverInDetail(staffApi, `/api/v1/vehicles/${vehicle.id}`)).toBe(second.id);

    await expectStatus(await staffApi.delete(`/api/v1/vehicles/${vehicle.id}/photos/${second.id}`), 204);
    expect(await coverInList(staffApi, '/api/v1/vehicles', make, vehicle.id)).toBeNull();
  });

  test('DMS-23 / INV-05: each row of a page carries its own cover', async ({ staffApi }) => {
    const make = uniqueMake();
    const withPhoto = await staffApi.createVehicle({ make });
    const withoutPhoto = await staffApi.createVehicle({ make });
    const photo = await staffApi.uploadPhoto(withPhoto.id);

    const rows = await listRows(staffApi, '/api/v1/vehicles', make);
    expect(rows.map((r) => [r.id, r.coverPhotoId ?? null]).sort()).toEqual(
      [[withPhoto.id, photo.id], [withoutPhoto.id, null]].sort());
  });

  test('DMS-23 / INV-05: the shared list and shared detail carry another dealership\'s cover', async ({ staffApi, rivalApi }) => {
    const make = uniqueMake();
    const withPhoto = await rivalApi.createVehicle({ make });
    const withoutPhoto = await rivalApi.createVehicle({ make });
    const first = await rivalApi.uploadPhoto(withPhoto.id);
    await rivalApi.uploadPhoto(withPhoto.id);

    expect(await coverInList(staffApi, '/api/v1/vehicles/shared', make, withPhoto.id)).toBe(first.id);
    expect(await coverInList(staffApi, '/api/v1/vehicles/shared', make, withoutPhoto.id)).toBeNull();
    expect(await coverInDetail(staffApi, `/api/v1/vehicles/shared/${withPhoto.id}`)).toBe(first.id);

    // The thumbnail reads the cover through the shared content route.
    const content = await staffApi.get(`/api/v1/vehicles/shared/${withPhoto.id}/photos/${first.id}/content`);
    await expectStatus(content, 200);
    expect(content.headers()['content-type']).toMatch(/^image\/png/);
  });
});
