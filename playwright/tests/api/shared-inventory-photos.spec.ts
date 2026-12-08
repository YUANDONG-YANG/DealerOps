import { test, expect } from '../../support/fixtures';
import { ONE_PIXEL_PNG, expectError, expectStatus } from '../../support/api';

// DMS-22 / INV-04: the photos of another dealership's vehicle behind the View pop-up
// (design/14 shared inventory; requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md).
// Dealer A's owner (staffApi) reads dealer B's (rivalApi) vehicle; A's sales member (staff2Api) may not.

const sharedPhotos = (vehicleId: number) => `/api/v1/vehicles/shared/${vehicleId}/photos`;

type SharedPhoto = { id: number; vehicleId: number; contentType: string; enhancement: string | null; createdAt: string };

test.describe('DMS-22 shared vehicle photos', () => {
  test('DMS-22 / INV-04: an owner lists and streams another dealership\'s photos in gallery order, without the uploader', async ({
    staffApi, rivalApi,
  }) => {
    const vehicle = await rivalApi.createVehicle();
    const first = await rivalApi.uploadPhoto(vehicle.id);
    const second = await rivalApi.uploadPhoto(vehicle.id);

    const list = await staffApi.get(sharedPhotos(vehicle.id));
    await expectStatus(list, 200);
    const photos = (await list.json()) as SharedPhoto[];
    expect(photos.map((p) => p.id)).toEqual([first.id, second.id]);
    expect(photos[0]).toMatchObject({ vehicleId: vehicle.id, contentType: 'image/png' });
    expect(photos[0]).not.toHaveProperty('uploadedBy');

    const content = await staffApi.get(`${sharedPhotos(vehicle.id)}/${first.id}/content`);
    await expectStatus(content, 200);
    expect(content.headers()['content-type']).toMatch(/^image\/png/);
    expect(content.headers()['cache-control']).toContain('no-store');
    expect((await content.body()).equals(ONE_PIXEL_PNG), 'original bytes unchanged').toBe(true);
  });

  test('DMS-22 / INV-04: a vehicle without photos lists an empty gallery', async ({ staffApi, rivalApi }) => {
    const vehicle = await rivalApi.createVehicle();
    const list = await staffApi.get(sharedPhotos(vehicle.id));
    await expectStatus(list, 200);
    expect(await list.json()).toEqual([]);
  });

  test('DMS-22 / INV-04: a sales member gets 403 on the shared photo routes', async ({ staff2Api, rivalApi }) => {
    const vehicle = await rivalApi.createVehicle();
    const photo = await rivalApi.uploadPhoto(vehicle.id);
    await expectError(await staff2Api.get(sharedPhotos(vehicle.id)), 403, 'FORBIDDEN');
    await expectError(await staff2Api.get(`${sharedPhotos(vehicle.id)}/${photo.id}/content`), 403, 'FORBIDDEN');
  });

  test('DMS-22 / INV-04: the caller\'s own vehicle is 404 through the shared photo routes', async ({ staffApi }) => {
    const own = await staffApi.createVehicle();
    const photo = await staffApi.uploadPhoto(own.id);
    await expectError(await staffApi.get(sharedPhotos(own.id)), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(`${sharedPhotos(own.id)}/${photo.id}/content`), 404, 'NOT_FOUND');
  });

  test('DMS-22 / INV-04: a deleted vehicle, a photo of another vehicle and an unknown photo are 404', async ({
    staffApi, rivalApi,
  }) => {
    const deleted = await rivalApi.createVehicle();
    const deletedPhoto = await rivalApi.uploadPhoto(deleted.id);
    await expectStatus(await rivalApi.delete(`/api/v1/vehicles/${deleted.id}`), 204);
    await expectError(await staffApi.get(sharedPhotos(deleted.id)), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(`${sharedPhotos(deleted.id)}/${deletedPhoto.id}/content`), 404, 'NOT_FOUND');

    const vehicle = await rivalApi.createVehicle();
    const other = await rivalApi.createVehicle();
    const otherPhoto = await rivalApi.uploadPhoto(other.id);
    await expectError(await staffApi.get(`${sharedPhotos(vehicle.id)}/${otherPhoto.id}/content`), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(`${sharedPhotos(vehicle.id)}/999999999/content`), 404, 'NOT_FOUND');
  });
});
