import { useEffect, useState } from 'react';
import { Download, Link as LinkIcon } from 'lucide-react';
import { vehiclesApi, type ShareChannel, type VehicleShare } from '../api/vehicles';
import { messageOf } from '../api/http';

/** Official brand marks, kept inline so the share actions do not depend on generic icon glyphs. */
function FacebookBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 2.04c-5.5 0-9.96 4.46-9.96 9.96 0 4.99 3.66 9.12 8.44 9.86v-6.98H7.62V12h2.86V9.8c0-2.82 1.68-4.37 4.25-4.37 1.23 0 2.52.22 2.52.22v2.77h-1.42c-1.4 0-1.84.87-1.84 1.76V12.3h3.13l-.5 2.88h-2.63v6.68c4.78-.74 8.44-4.87 8.44-9.86C21.96 6.5 17.5 2.04 12 2.04Z" />
    </svg>
  );
}

function InstagramBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M7.5 2h9A5.5 5.5 0 0 1 22 7.5v9a5.5 5.5 0 0 1-5.5 5.5h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2Zm0 2A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5v-9A3.5 3.5 0 0 0 16.5 4h-9Zm9.75 1.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
    </svg>
  );
}

interface Props {
  /** The vehicle to share; null keeps the dialog closed. */
  vehicleId: number | null;
  onClose: () => void;
}

/**
 * Fetches the public vehicle photo and returns it as a file named after the vehicle. It skips the
 * HTTP cache: an earlier <img> load of the same URL is cached without CORS headers, and reusing it
 * here would be blocked as a cross-origin read.
 */
async function photoFile(share: VehicleShare): Promise<File> {
  const res = await fetch(share.photoUrl!, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) throw new Error('Could not load the vehicle photo.');
  const blob = await res.blob();
  return new File([blob], `vehicle-${share.vehicleId}.jpg`, { type: blob.type || 'image/jpeg' });
}

/** Saves a file through a temporary download link. */
function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

/** Share dialog for one vehicle listed on the buyer site: Facebook, Instagram, copy link and photo download (SHOP-08–SHOP-10). */
export default function VehicleShareDialog({ vehicleId, onClose }: Props) {
  const [share, setShare] = useState<VehicleShare | null>(null);
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (vehicleId == null) return;
    let current = true;
    setShare(null);
    setLoadError('');
    setStatus('');
    setError('');
    vehiclesApi.share(vehicleId)
      .then(r => { if (current) setShare(r.data); })
      .catch(e => { if (current) setLoadError(messageOf(e, 'Could not load the share details.')); });
    return () => { current = false; };
  }, [vehicleId]);

  useEffect(() => {
    if (vehicleId == null) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [vehicleId, onClose]);

  if (vehicleId == null) return null;

  /**
   * Records the channel first, then runs the browser action; an API failure stops before the action.
   * Returns whether the channel was recorded.
   */
  async function run(channel: ShareChannel, action: (s: VehicleShare) => Promise<string>): Promise<boolean> {
    if (!share) return false;
    setStatus('');
    setError('');
    setBusy(true);
    try {
      await vehiclesApi.recordShare(share.vehicleId, channel);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
      return false;
    }
    try {
      setStatus(await action(share));
    } catch (e) {
      // The person closing the system share sheet is not an error.
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        setError(e instanceof Error && e.message ? e.message : 'The share action failed.');
      }
    } finally {
      setBusy(false);
    }
    return true;
  }

  // The window opens during the click, before the audit call, so the browser does not block it as
  // a popup; it gets the sharer URL once the share is recorded and is closed when recording fails.
  async function shareToFacebook() {
    const popup = window.open('', '_blank');
    if (popup) popup.opener = null;
    const recorded = await run('FACEBOOK', async s => {
      const sharer = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(s.shareUrl);
      if (popup) popup.location.href = sharer;
      else window.open(sharer, '_blank', 'noopener');
      return '';
    });
    if (!recorded) popup?.close();
  }

  const shareToInstagram = () => run('INSTAGRAM', async s => {
    if (!s.photoUrl) {
      await navigator.clipboard.writeText(s.caption);
      return 'Caption copied. Open Instagram and create a post with it.';
    }
    const file = await photoFile(s);
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: s.caption });
      return '';
    }
    await navigator.clipboard.writeText(s.caption);
    download(file);
    return 'Caption copied and photo downloaded. Open Instagram and create a post with them.';
  });

  const copyLink = () => run('COPY_LINK', async s => {
    await navigator.clipboard.writeText(s.pageUrl);
    return 'Link copied.';
  });

  const downloadPhoto = () => run('DOWNLOAD_PHOTO', async s => {
    download(await photoFile(s));
    return 'Photo downloaded.';
  });

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog share-dialog" role="dialog" aria-label="Share vehicle" onClick={e => e.stopPropagation()}>
        <h2 className="dialog-header">{share ? `Share ${share.title}` : 'Share vehicle'}</h2>
        <div className="dialog-body">
          {loadError && <p className="danger-text">{loadError}</p>}
          {!share && !loadError && <p className="muted">Loading…</p>}
          {share && (
            <>
              {share.photoUrl && (
                <img src={share.photoUrl} alt="Vehicle photo" style={{ width: '100%', borderRadius: 8, marginBottom: 12 }} />
              )}
              <div className="form-item">
                <label className="form-label">Caption</label>
                <textarea className="input" aria-label="Share caption" readOnly rows={4} value={share.caption} />
              </div>
              <div className="form-item">
                <label className="form-label">Vehicle page</label>
                <a href={share.pageUrl} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>{share.pageUrl}</a>
              </div>
              <div className="share-actions">
                <button className="btn share-action share-action-facebook" disabled={busy} onClick={shareToFacebook}>
                  <FacebookBrandIcon />
                  <span>Share to Facebook</span>
                </button>
                <button className="btn share-action share-action-instagram" disabled={busy} onClick={shareToInstagram}>
                  <InstagramBrandIcon />
                  <span>Share to Instagram</span>
                </button>
                <button className="btn share-action share-action-secondary" disabled={busy} onClick={copyLink}>
                  <LinkIcon size={16} aria-hidden="true" />
                  <span>Copy link</span>
                </button>
                <button className="btn share-action share-action-secondary" disabled={busy || !share.photoUrl} onClick={downloadPhoto}>
                  <Download size={16} aria-hidden="true" />
                  <span>Download photo</span>
                </button>
              </div>
              {status && <p className="success-text" role="status">{status}</p>}
              {error && <p className="danger-text">{error}</p>}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
