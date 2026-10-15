export function parseAccessFragment(fragment) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''));
  if (!params.has('access_code')) return null;
  if (params.getAll('access_code').length !== 1) return '';
  const code = (params.get('access_code') || '').replace(/[\s-]/g, '').toUpperCase();
  return /^[A-F0-9]{24}$/.test(code) ? code.match(/.{4}/g).join('-') : '';
}

// Read a credential only. Scanning a QR must never navigate to its arbitrary URL.
// Old LAN addresses are accepted so a printed card still works after an IP change.
export function parseAccessQr(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search) return null;
    return parseAccessFragment(url.hash) || null;
  } catch (_) { return null; }
}
