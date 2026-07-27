import type { APIRoute } from 'astro';
import { listAiProfiles } from '../../../lib/catalog-ai';
export const GET: APIRoute = async () => new Response(JSON.stringify(await listAiProfiles()), { headers: { 'content-type': 'application/json' } });
