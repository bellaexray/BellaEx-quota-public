import type { APIRoute } from 'astro';
import { getCalibrationJob } from '../../../../lib/catalog-calibration';

export const GET: APIRoute = async ({ params }) => {
  const job = await getCalibrationJob(String(params.id));
  return new Response(JSON.stringify(job || { error: '未找到校准任务' }), { status: job ? 200 : 404, headers: { 'content-type': 'application/json' } });
};
