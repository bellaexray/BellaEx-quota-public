import type { APIRoute } from 'astro';
import { respond } from '../../lib/quotes';
export const POST: APIRoute = async ({request})=>{const b=await request.json(); const q=await respond(b.token,b.decision,b.name,b.note??''); return q?new Response(JSON.stringify(q),{headers:{'content-type':'application/json'}}):new Response('Not found',{status:404})};
