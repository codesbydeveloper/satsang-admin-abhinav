// Helpers for the Sanatan PDFs page (Milestone 3, Learn tab part 1; backend /admin/learn/sanatan-pdfs, docs/postman-learn.md).
// The backend is the authority on every rule; the checks here only help the admin before sending.
import { fmtSize } from './music';

// Used until the first list answers (the server's limits win after that).
export const DEFAULT_PDF_LIMITS = { maxBytes: 25 * 1024 * 1024, maxMb: 25, coverMaxMb: 5, titleMax: 150, descriptionMax: 500 };
export const COVER_ACCEPT = '.png,.jpg,.jpeg,image/png,image/jpeg';

export const TEXTS = [
  { key: 'titleEn', label: 'Title (English)', max: 'titleMax' },
  { key: 'titleGu', label: 'Title (Gujarati)', max: 'titleMax', gu: true },
  { key: 'descriptionEn', label: 'Description (English)', max: 'descriptionMax', long: true },
  { key: 'descriptionGu', label: 'Description (Gujarati)', max: 'descriptionMax', long: true, gu: true },
];

export const cleanText = (s) => (s || '').normalize('NFC').trim();
export const pdfForm = (p) => ({
  titleEn: p?.title.en || '', titleGu: p?.title.gu || '', descriptionEn: p?.description.en || '', descriptionGu: p?.description.gu || '',
});

/** { field: message } for the texts. */
export function textErrors(form, limits = DEFAULT_PDF_LIMITS) {
  const out = {};
  for (const t of TEXTS) if (cleanText(form[t.key]).length > limits[t.max]) out[t.key] = `Too long: at most ${limits[t.max]} characters.`;
  if (!cleanText(form.titleEn)) out.titleEn = 'English title is required.';
  return out;
}

/** The PATCH body: only the texts that changed; an emptied optional text is null. */
export function textPatch(before, after) {
  return Object.fromEntries(TEXTS.map((t) => t.key).filter((k) => cleanText(before[k]) !== cleanText(after[k])).map((k) => [k, cleanText(after[k]) || null]));
}

const extOf = (name = '') => (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();
const check = (file, { exts, types, wrong, maxBytes, maxMb }) => {
  if (!exts.includes(extOf(file.name)) || (file.type && !types.includes(file.type))) return wrong;
  if (!file.size) return 'This file is empty.';
  if (file.size > maxBytes) return `This file is ${fmtSize(file.size)}: the limit is ${maxMb} MB.`;
  return null;
};
export const pdfFileError = (file, limits = DEFAULT_PDF_LIMITS) => (file
  ? check(file, { exts: ['pdf'], types: ['application/pdf'], wrong: 'Only PDF files can be uploaded.', maxBytes: limits.maxBytes, maxMb: limits.maxMb })
  : 'Choose a PDF file.');
export const coverFileError = (file, limits = DEFAULT_PDF_LIMITS) => (file
  ? check(file, { exts: ['png', 'jpg', 'jpeg'], types: ['image/png', 'image/jpeg'], wrong: 'Only PNG or JPEG pictures can be uploaded.',
    maxBytes: limits.coverMaxMb * 1024 * 1024, maxMb: limits.coverMaxMb })
  : null);

/** The server's message. Its wording is already clear for files; a refused text or order needs the detail added. */
export function serverMessage(e) {
  if (e?.code === 'VALIDATION_ERROR' && Array.isArray(e.details) && e.details.length) {
    return e.details.map((d) => `${TEXTS.find((t) => t.key === d.field)?.label || d.field}: ${d.message}`).join('. ');
  }
  if (e?.code === 'ORDER_INVALID') return 'The list has changed in the meantime. Refresh it and try again.';
  return e?.message || String(e);
}
