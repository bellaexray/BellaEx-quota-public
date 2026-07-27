import type { APIRoute } from 'astro';
import { getCompanyProfile, saveCompanyProfile } from '../../lib/company';

const brandOf = (value: string | null | undefined) => value === 'gaochang' ? 'gaochang' as const : 'bellaex' as const;
const languageOf = (value: string | null | undefined) => value === 'zh-CN' ? 'zh-CN' as const : 'en-US' as const;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const GET: APIRoute = async ({ url }) => json(await getCompanyProfile(brandOf(url.searchParams.get('brand')), languageOf(url.searchParams.get('language'))));
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const { brand, ...profile } = body || {};
    if (profile.logo && !/^\/(?:uploads\/[\w-]+\.(?:jpg|png|webp)|bellaex-logo\.png|gaochang-logo\.png)$/.test(String(profile.logo))) return json({ error: 'Logo 必须通过本系统上传' }, 400);
    return json(await saveCompanyProfile(profile, brandOf(brand)));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : '保存品牌资料失败' }, 400);
  }
};
