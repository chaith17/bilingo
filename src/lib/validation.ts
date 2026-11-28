export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_BILL_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);

export const ALLOWED_SCAM_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function validateUploadMeta(
  mimeType: string,
  byteLength: number,
  allowedSet: Set<string> = ALLOWED_BILL_MIME_TYPES,
): { ok: true } | { ok: false; error: string } {
  if (!allowedSet.has(mimeType)) {
    return {
      ok: false,
      error: 'Unsupported file format. Please upload a JPG, PNG, or PDF file.',
    };
  }
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return {
      ok: false,
      error: 'The selected file appears to be empty.',
    };
  }
  if (byteLength > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'File is larger than 10 MB. Please choose a smaller photo or PDF.',
    };
  }
  return { ok: true };
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildMailtoHref(subject: string, body: string, to = ''): string {
  const safeTo = to.replace(/[^a-zA-Z0-9.@_+-]/g, '');
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (body) params.set('body', body);
  // URLSearchParams encodes spaces as '+', while mailto clients prefer '%20'
  const query = params.toString().replace(/\+/g, '%20');
  return `mailto:${safeTo}?${query}`;
}

export function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}
