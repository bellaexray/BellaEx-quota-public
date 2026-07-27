import crypto from 'node:crypto';
import { normalizeQuote, type Quote } from './quotes';

type PreviewEntry = { quote: Quote; expiresAt: number };
const globalStore = globalThis as typeof globalThis & { __bellaexQuotePreviews?: Map<string, PreviewEntry> };
const previews = globalStore.__bellaexQuotePreviews ||= new Map<string, PreviewEntry>();
const TTL = 30 * 60 * 1000;

function cleanup() { const now = Date.now(); for (const [id, entry] of previews) if (entry.expiresAt <= now) previews.delete(id); }
export function createPreview(input: Partial<Quote>) { cleanup(); const id = crypto.randomBytes(18).toString('base64url'), expiresAt = Date.now() + TTL; const quote = normalizeQuote({ ...input, refNo: `${input.refNo || 'Automatic number'} · Pending confirmation`, status: 'draft' }); previews.set(id, { quote, expiresAt }); return { id, expiresAt, quote }; }
export function getPreview(id: string) { cleanup(); return previews.get(id)?.quote; }
export function deletePreview(id: string) { previews.delete(id); }
