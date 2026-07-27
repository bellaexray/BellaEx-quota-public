import type { APIRoute } from 'astro';
import { revokeQuote } from '../../../../lib/quotes';

export const POST: APIRoute = async ({ params }) => {
  try { return Response.json(await revokeQuote(params.id!)); }
  catch (error: any) { return new Response(error?.message || 'Unable to revoke quotation', { status: 404 }); }
};
