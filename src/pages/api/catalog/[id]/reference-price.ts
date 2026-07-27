import type { APIRoute } from 'astro';
import { getEquipmentPriceReference } from '../../../../lib/catalog';
export const GET: APIRoute = async ({ params }) => new Response(JSON.stringify(await getEquipmentPriceReference(String(params.id || ''))), { headers: { 'content-type': 'application/json' } });
