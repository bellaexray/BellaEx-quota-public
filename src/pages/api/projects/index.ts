import type { APIRoute } from 'astro';
import { listProjects, saveProject } from '../../../lib/catalog';
export const GET: APIRoute = async () => new Response(JSON.stringify(await listProjects()), { headers: { 'content-type': 'application/json' } });
export const POST: APIRoute = async ({ request }) => { const body = await request.json(); const project = await saveProject(body.project || body, body.selectedCodes); return new Response(JSON.stringify(project), { status: 201, headers: { 'content-type': 'application/json' } }); };
