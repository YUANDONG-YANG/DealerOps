import { useEffect, useState } from 'react';
import { adminApi, type DealerAttachment } from '../api/admin';
import { describeError } from '../api/errors';
import { dateTimeLocal } from '../format';

const ATTACHMENT_ACCEPT = 'application/pdf,image/jpeg,image/png';
const MAX_MB = 10;

/** A quick check before upload; the server decides by the file's content. */
function attachmentProblem(file: File): string | null {
  if (!ATTACHMENT_ACCEPT.split(',').includes(file.type)) return `${file.name}: attach a PDF, JPEG or PNG file.`;
  if (file.size > MAX_MB * 1024 * 1024) return `${file.name}: a file must be ${MAX_MB} MB or smaller.`;
  return null;
}

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

interface Props {
  /** The saved dealership; null while a new one is being created. */
  dealerId: number | null;
  /** Files picked on the create form, uploaded by the page once the dealership exists. */
  pending: File[];
  onPending: (files: File[]) => void;
}

/** Admin-only files on a dealership (DLR-06): upload, download and delete. */
export default function DealerAttachmentsField({ dealerId, pending, onPending }: Props) {
  const [items, setItems] = useState<DealerAttachment[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setItems([]); setError('');
    if (dealerId == null) return;
    adminApi.attachments(dealerId).then((r) => setItems(r.data))
      .catch((e) => setError(describeError(e, 'load attachments')));
  }, [dealerId]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    const problems = files.map(attachmentProblem).filter(Boolean);
    const ok = files.filter((f) => !attachmentProblem(f));
    setError(problems.join(' '));
    if (dealerId == null) { onPending([...pending, ...ok]); return; }
    setBusy(true);
    try {
      for (const file of ok) {
        const r = await adminApi.uploadAttachment(dealerId, file);
        setItems((current) => [r.data, ...current]);
      }
    } catch (reason) { setError(describeError(reason, 'attach the file')); }
    finally { setBusy(false); }
  };

  const download = async (item: DealerAttachment) => {
    try {
      const r = await adminApi.attachmentContent(item.dealerId, item.id);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url; a.download = item.fileName; a.click();
      URL.revokeObjectURL(url);
    } catch (reason) { setError(describeError(reason, 'download the file')); }
  };

  const remove = async (item: DealerAttachment) => {
    setError('');
    try {
      await adminApi.deleteAttachment(item.dealerId, item.id);
      setItems((current) => current.filter((i) => i.id !== item.id));
    } catch (reason) { setError(describeError(reason, 'delete the file')); }
  };

  return (
    <div className="form-item">
      <label className="form-label">Attachments</label>
      {error && <p className="danger-text">{error}</p>}
      <ul className="attachment-list" aria-label="Attachments">
        {items.map((item) => (
          <li key={item.id}>
            <button className="btn-link" onClick={() => void download(item)}>{item.fileName}</button>
            <span className="muted"> {size(item.sizeBytes)} · {item.uploadedBy} · {dateTimeLocal(item.createdAt)}</span>
            <button className="btn-link danger" onClick={() => void remove(item)}>Delete</button>
          </li>
        ))}
        {pending.map((file, index) => (
          <li key={`${file.name}-${index}`}>
            <span>{file.name}</span>
            <span className="muted"> {size(file.size)} · uploaded when the dealership is created</span>
            <button className="btn-link danger" onClick={() => onPending(pending.filter((_, i) => i !== index))}>Remove</button>
          </li>
        ))}
      </ul>
      <label className="btn btn-sm upload-btn">
        {busy ? 'Uploading…' : 'Add files'}
        <input type="file" multiple accept={ATTACHMENT_ACCEPT} disabled={busy} onChange={(e) => void pick(e)} />
      </label>
      <p className="muted">PDF, JPEG or PNG, up to {MAX_MB} MB each. Only platform admins see these files.</p>
    </div>
  );
}
