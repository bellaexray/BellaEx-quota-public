import type { APIRoute } from 'astro';
import { nextRefNo } from '../../../lib/quotes';
export const GET: APIRoute = async () => new Response(JSON.stringify({ refNo: await nextRefNo() }), { headers: { 'content-type': 'application/json' } });
