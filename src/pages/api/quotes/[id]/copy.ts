import type { APIRoute } from 'astro';
import { duplicateQuote } from '../../../../lib/quotes';
export const POST: APIRoute = async ({ params }) => { try { const quote=await duplicateQuote(params.id!); return new Response(JSON.stringify(quote), { status: 201, headers: { 'content-type': 'application/json' } }); } catch (error) { return new Response(JSON.stringify({ error: String(error) }), { status: 400 }); } };
