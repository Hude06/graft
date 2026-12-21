// Cleaning what arrives over the network. Other players' browsers send these messages, so treat
// every field as untrusted: numbers must be finite and in range, ids must be real, text is escaped.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (v, lo, hi, d = 0) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
export const int = (v, lo, hi, d = 0) => Math.round(num(v, lo, hi, d));
export const own = (table, k) => typeof k === 'string' && Object.hasOwn(table, k);
export const id = (table, k) => (own(table, k) ? k : null);
export const vec3 = (a, lim = 5000) => (Array.isArray(a) && a.length === 3 ? a.map(v => num(v, -lim, lim)) : null);
// same rule as the server: letters, digits, spaces and . _ - ' only, 14 chars
export const cleanName = (s) => String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} '._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Chef';
export const stars = (n) => { n = int(n, 0, 5); return '★'.repeat(n) + '☆'.repeat(5 - n); };
