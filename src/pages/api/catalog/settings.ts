import type { APIRoute } from 'astro';
import { getCatalogSettings, saveCatalogSettings } from '../../../lib/catalog';
export const GET: APIRoute = async () => new Response(JSON.stringify(await getCatalogSettings()), { headers: { 'content-type': 'application/json' } });
export const POST: APIRoute = async ({ request }) => { try { return new Response(JSON.stringify(await saveCatalogSettings(await request.json())), { headers: { 'content-type': 'application/json' } }); } catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); } };
