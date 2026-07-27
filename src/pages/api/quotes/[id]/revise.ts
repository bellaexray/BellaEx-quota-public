import type { APIRoute } from 'astro';
import { createRevisionDraft } from '../../../../lib/quotes';

export const POST: APIRoute = async ({ params }) => {
  try { return Response.json(await createRevisionDraft(params.id!)); }
  catch (error: any) { return new Response(error?.message || 'Unable to create revision', { status: 404 }); }
};
