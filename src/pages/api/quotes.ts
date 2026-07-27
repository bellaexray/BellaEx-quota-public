import type { APIRoute } from 'astro';
import { saveQuote, ConcurrentEditError } from '../../lib/quotes';
export const POST: APIRoute = async ({ request }) => { try { const quote=await saveQuote(await request.json()); return new Response(JSON.stringify(quote),{status:201,headers:{'content-type':'application/json'}}); } catch(e) { const status=e instanceof ConcurrentEditError?409:400; return new Response(JSON.stringify({error:e instanceof Error?e.message:String(e)}),{status}); } };
