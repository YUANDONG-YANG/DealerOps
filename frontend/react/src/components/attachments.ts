// Shared by the file attachment fields (DLR-06 dealership files, CRM-18 customer ID documents).

/** The file types the pickers offer; the server decides by the file's content. */
export const ATTACHMENT_ACCEPT = 'application/pdf,image/jpeg,image/png';

/** A quick check before upload, or null when the file may be sent. */
export function attachmentProblem(file: File, maxMb: number): string | null {
  if (!ATTACHMENT_ACCEPT.split(',').includes(file.type)) return `${file.name}: attach a PDF, JPEG or PNG file.`;
  if (file.size > maxMb * 1024 * 1024) return `${file.name}: a file must be ${maxMb} MB or smaller.`;
  return null;
}

/** "1.2 MB" or "35 KB". */
export const fileSize = (bytes: number) =>
  (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Saves a downloaded blob under the given file name. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.click();
  URL.revokeObjectURL(url);
}
