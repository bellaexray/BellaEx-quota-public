export const quoteCurrencies = ['USD', 'CNY', 'EUR'] as const;
export type QuoteCurrency = typeof quoteCurrencies[number];

const symbols: Record<QuoteCurrency, string> = { USD: '$', CNY: '¥', EUR: '€' };

export function normalizeQuoteCurrency(value: unknown): QuoteCurrency {
  return value === 'CNY' || value === 'EUR' ? value : 'USD';
}

export function currencySymbol(currency: QuoteCurrency | string): string {
  return symbols[normalizeQuoteCurrency(currency)];
}

export function formatQuoteMoney(value: number, currency: QuoteCurrency | string): string {
  return `${currencySymbol(currency)}${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function excelMoneyFormat(currency: QuoteCurrency | string): string {
  switch (normalizeQuoteCurrency(currency)) {
    case 'CNY': return '¥#,##0.00;[Red]-¥#,##0.00';
    case 'EUR': return '€#,##0.00;[Red]-€#,##0.00';
    default: return '$#,##0.00;[Red]-$#,##0.00';
  }
}
