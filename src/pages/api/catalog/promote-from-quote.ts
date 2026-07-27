import type { APIRoute } from 'astro';
import { promoteQuoteItemsToDraft } from '../../../lib/catalog';
export const POST: APIRoute = async ({ request }) => {
  try { const body = await request.json(); const created = await promoteQuoteItemsToDraft(Array.isArray(body.items) ? body.items : [], { quoteRef: String(body.quoteRef || ''), language: body.language === 'zh-CN' ? 'zh-CN' : 'en-US', actor: String(body.actor || '') }); return new Response(JSON.stringify({ created: created.length, ids: created.map(item => item.id) }), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
