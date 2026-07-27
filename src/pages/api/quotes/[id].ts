import type { APIRoute } from 'astro';
import { getQuote, deleteQuote } from '../../../lib/quotes';

export const GET: APIRoute = async ({ params }) => {
  const quote = await getQuote(params.id!);
  return quote ? Response.json(quote) : new Response('Not found', { status: 404 });
};

export const DELETE: APIRoute = async ({ params }) => {
  await deleteQuote(params.id!);
  return new Response(null, { status: 204 });
};
