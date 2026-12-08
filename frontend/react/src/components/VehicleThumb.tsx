import { useEffect, useState } from 'react';
import { Car } from 'lucide-react';
import { photosApi, sharedPhotosApi } from '../api/photos';

interface Props {
  vehicleId: number;
  /** The vehicle's cover photo (`coverPhotoId`); null shows the placeholder. */
  photoId: number | null;
  /** True for another dealership's vehicle, read through the shared inventory routes. */
  shared?: boolean;
  /** Year, make and model, for the image's alternative text. */
  label: string;
}

/**
 * The row photo of an inventory row (DMS-23): the vehicle's cover photo as a small thumbnail, or a
 * neutral placeholder when it has none or the image cannot be loaded. The image is fetched as a blob
 * because an <img> cannot send the bearer token; its object URL is revoked when the row changes.
 */
export default function VehicleThumb({ vehicleId, photoId, shared = false, label }: Props) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    setUrl(null);
    if (photoId == null) return;
    let active = true;
    let objectUrl: string | null = null;
    (shared ? sharedPhotosApi : photosApi).content(vehicleId, photoId)
      .then(r => {
        if (!active) return;
        objectUrl = URL.createObjectURL(r.data);
        setUrl(objectUrl);
      })
      .catch(() => { /* the placeholder stays */ });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [vehicleId, photoId, shared]);

  return url
    ? <img className="vehicle-thumb" src={url} alt={label} />
    : (
      <span className="vehicle-thumb vehicle-thumb-placeholder" role="img" aria-label="No photo">
        <Car size={16} aria-hidden="true" />
      </span>
    );
}
