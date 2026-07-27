import type { APIRoute } from 'astro';
import fs from 'node:fs';
import { quotationFileName } from '../../../../lib/export-name';
import { getQuoteByToken } from '../../../../lib/quotes';

export const GET: APIRoute = async ({ params, request, url }) => {
  const quote = await getQuoteByToken(params.token!);
  if (!quote) return new Response('Not found', { status: 404 });
  if (quote.status === 'revoked') return new Response('此报价已撤销', { status: 410 });

  const playwright: any = await import('playwright');
  const localChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || (fs.existsSync(localChrome) ? localChrome : undefined);
  const browser = await playwright.chromium.launch({ headless: true, executablePath });
  try {
    const origin = new URL(request.url).origin;
    const cover = url.searchParams.get('cover') === '1' ? '?cover=1' : '';
    const page = await browser.newPage({ viewport: { width: 1240, height: 1754 } });
    await page.goto(`${origin}/q/${encodeURIComponent(quote.token)}${cover}`, { waitUntil: 'networkidle' });
    await page.emulateMedia({ media: 'print' });
    const brandName = quote.brand === 'gaochang' ? '大连高昌' : 'BellaEx';
    const footer = `<div style="width:100%;padding:0 10mm;font:7pt Arial;color:#536055;display:flex;justify-content:space-between"><span>${quote.date}</span><span>${quote.refNo} · ${brandName}</span><span>PAGE <span class="pageNumber"></span></span></div>`;
    const pdf = await page.pdf({ format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer, margin: { top: '8mm', right: '10mm', bottom: '14mm', left: '10mm' }, preferCSSPageSize: true });
    const fileName = quotationFileName(quote, 'pdf');
    return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}` } });
  } finally {
    await browser.close();
  }
};
