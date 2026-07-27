import type { APIRoute } from 'astro';
import { getQuote } from '../../../../lib/quotes';
import { createProjectFromQuote, saveProject } from '../../../../lib/catalog';

export const POST: APIRoute = async ({ params }) => {
  const quote = await getQuote(params.id!);
  if (!quote) return new Response('Not found', { status: 404 });
  const project = await saveProject(createProjectFromQuote(quote));
  return Response.json(project, { status: 201 });
};
