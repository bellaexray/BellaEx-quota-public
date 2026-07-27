import type { APIRoute } from 'astro';
import { deleteMaster, listCatalog, saveCatalog } from '../../../lib/catalog';
export const GET: APIRoute = async ({ url }) => new Response(JSON.stringify(await listCatalog({ includePending: url.searchParams.get('all') === '1' })), { headers: { 'content-type': 'application/json' } });
export const POST: APIRoute = async ({ request }) => { const body = await request.json(); return new Response(JSON.stringify(await saveCatalog(Array.isArray(body) ? body : [body])), { status: 201, headers: { 'content-type': 'application/json' } }); };
export const DELETE: APIRoute = async ({ request }) => { const id = new URL(request.url).searchParams.get('id'); if (!id) return new Response(JSON.stringify({ error: 'Missing id' }), { status: 400 }); await deleteMaster(id); return new Response(null, { status: 204 }); };
