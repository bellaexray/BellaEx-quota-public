import type { Quote } from './quotes';

function cleanPart(value: string | undefined, fallback: string) {
  const clean = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || fallback;
}

function ordinal(day: number) {
  const remainder = day % 100;
  if (remainder >= 11 && remainder <= 13) return `${day}th`;
  return `${day}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] || 'th'}`;
}

export function quotationDateForFile(value: string | undefined) {
  const date = new Date(`${value || ''}T12:00:00`);
  if (Number.isNaN(date.getTime())) return 'Undated';
  return `${ordinal(date.getDate())} ${date.toLocaleString('en-GB', { month: 'short' })} ${date.getFullYear()}`;
}

export function quotationFileName(quote: Pick<Quote, 'customer' | 'project' | 'date' | 'revision'>, extension: 'xlsx' | 'pdf') {
  return `BellaEx+${cleanPart(quote.customer, 'Customer')}+${cleanPart(quote.project, 'Project')}+${quotationDateForFile(quote.date)}+Rev${String(quote.revision || 1).padStart(3, '0')}.${extension}`;
}
