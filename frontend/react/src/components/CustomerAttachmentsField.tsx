import { useEffect, useRef, useState } from 'react';
import { customersApi, type CustomerAttachment } from '../api/customers';
import { describeError } from '../api/errors';
import { fieldErrorsOf } from '../api/http';
import { dateTimeLocal } from '../format';
import { ATTACHMENT_ACCEPT, attachmentProblem, fileSize, saveBlob } from './attachments';

/** CRM-18: each file at most 5 MB; the server also allows at most 3 per customer. */
export const CUSTOMER_FILE_MAX_MB = 5;

/** "1 file uploaded." / "2 files uploaded." */
export const uploadedNotice = (count: number) => `${count} file${count === 1 ? '' : 's'} uploaded.`;

/** The upload's own message (size, type or count) when the server names the file field. */
export const uploadError = (e: unknown) => fieldErrorsOf(e).file ?? describeError(e, 'upload the file');

interface Props {
  /** The saved customer; null while a new one is being created. */
  customerId: number | null;
  /** Only the owner lists, downloads and deletes the files; every member may upload. */
  isOwner: boolean;
  /** Files picked on the create form, uploaded by the page once the customer exists. */
  pending: File[];
  onPending: (files: File[]) => void;
}

/** A customer's ID documents (CRM-18): any member uploads; the owner lists, downloads and deletes. */
export default function CustomerAttachmentsField({ customerId, isOwner, pending, onPending }: Props) {
  const [items, setItems] = useState<CustomerAttachment[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // The customer on screen, so a late upload for a previous customer is not shown under this one.
  const shownId = useRef(customerId);

  useEffect(() => {
    shownId.current = customerId;
    setItems([]); setError(''); setNotice('');
    if (customerId == null || !isOwner) return;
    let cancelled = false;
    // Files uploaded while the list loaded are newer than it, so they stay on top.
    customersApi.attachments(customerId)
      .then((r) => {
        if (cancelled) return;
        setItems((current) => [...current.filter((i) => !r.data.some((d) => d.id === i.id)), ...r.data]);
      })
      .catch((e) => { if (!cancelled) setError(describeError(e, 'load ID documents')); });
    return () => { cancelled = true; };
  }, [customerId, isOwner]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    const problems = files.map((f) => attachmentProblem(f, CUSTOMER_FILE_MAX_MB)).filter(Boolean);
    const ok = files.filter((f) => !attachmentProblem(f, CUSTOMER_FILE_MAX_MB));
    setError(problems.join(' ')); setNotice('');
    if (customerId == null) { onPending([...pending, ...ok]); return; }
    setBusy(true);
    let uploaded = 0;
    try {
      for (const file of ok) {
        const r = await customersApi.uploadAttachment(customerId, file);
        uploaded++;
        if (isOwner && shownId.current === customerId) setItems((current) => [r.data, ...current]);
      }
    } catch (reason) {
      if (shownId.current === customerId) setError([...problems, uploadError(reason)].join(' '));
    } finally {
      setBusy(false);
      if (uploaded && shownId.current === customerId) setNotice(uploadedNotice(uploaded));
    }
  };

  const download = async (item: CustomerAttachment) => {
    try {
      const r = await customersApi.attachmentContent(item.customerId, item.id);
      saveBlob(r.data, item.fileName);
    } catch (reason) { setError(describeError(reason, 'download the file')); }
  };

  const remove = async (item: CustomerAttachment) => {
    setError(''); setNotice('');
    try {
      await customersApi.deleteAttachment(item.customerId, item.id);
      setItems((current) => current.filter((i) => i.id !== item.id));
    } catch (reason) { setError(describeError(reason, 'delete the file')); }
  };

  return (
    <div className="form-item" role="group" aria-label="ID documents">
      <label className="form-label">ID documents</label>
      {error && <p className="danger-text">{error}</p>}
      {notice && <p className="success-text" role="status">{notice}</p>}
      <ul className="attachment-list" aria-label="ID document files">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="btn-link" onClick={() => void download(item)}>{item.fileName}</button>
            <span className="muted"> {fileSize(item.sizeBytes)} · {item.uploadedBy} · {dateTimeLocal(item.createdAt)}</span>
            <button type="button" className="btn-link danger" onClick={() => void remove(item)}>Delete</button>
          </li>
        ))}
        {pending.map((file, index) => (
          <li key={`${file.name}-${index}`}>
            <span>{file.name}</span>
            <span className="muted"> {fileSize(file.size)} · uploaded when the customer is saved</span>
            <button type="button" className="btn-link danger" onClick={() => onPending(pending.filter((_, i) => i !== index))}>Remove</button>
          </li>
        ))}
      </ul>
      <label className="btn btn-sm upload-btn">
        {busy ? 'Uploading…' : 'Add files'}
        <input type="file" multiple accept={ATTACHMENT_ACCEPT} disabled={busy} onChange={(e) => void pick(e)} />
      </label>
      <p className="muted">JPEG, PNG or PDF, up to {CUSTOMER_FILE_MAX_MB} MB each, at most 3 per customer.</p>
      {!isOwner && <p className="muted">Only the owner can view uploaded ID documents.</p>}
    </div>
  );
}
