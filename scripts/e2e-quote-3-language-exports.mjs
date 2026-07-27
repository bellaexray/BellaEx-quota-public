import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = process.cwd();
const outputRoot = process.env.LANGUAGE_EXPORT_DIR || path.join(os.homedir(), '_Temp', 'bellaex-quota-language-exports');
const baseUrl = process.env.E2E_BASE_URL || 'http://127.0.0.1:4321';
const variants = [
  { key: 'bellaex-en', brand: 'bellaex', language: 'en-US', currency: 'USD', label: 'BellaEx English' },
  { key: 'bellaex-zh', brand: 'bellaex', language: 'zh-CN', currency: 'CNY', label: 'BellaEx 中文' },
  { key: 'gaochang-zh', brand: 'gaochang', language: 'zh-CN', currency: 'CNY', label: '大连高昌中文' },
];

function runVariant(variant) {
  const releaseDir = path.join(outputRoot, variant.key);
  const env = { ...process.env, E2E_BASE_URL: baseUrl, E2E_DEVICE_COUNT: '3', E2E_WITH_IMAGES: '1', E2E_BRAND: variant.brand, E2E_LANGUAGE: variant.language, E2E_CURRENCY: variant.currency, RELEASE_CHECK_DIR: releaseDir };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/e2e-quote-10-products.mjs'], { cwd: root, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve(releaseDir) : reject(new Error(`${variant.label} 测试失败，退出码 ${code}`)));
  });
}

async function assertArtifacts(variant, releaseDir) {
  const base = 'release-3-products-images';
  const excel = path.join(releaseDir, `${base}.xlsx`);
  const pdf = path.join(releaseDir, `${base}.pdf`);
  const screenshot = path.join(releaseDir, 'quote-3-products-page-1.png');
  for (const file of [excel, pdf, screenshot]) {
    const stat = await fs.stat(file);
    if (stat.size < 1000) throw new Error(`${variant.label} 产物异常偏小：${file}`);
  }
  return { label: variant.label, excel, pdf, screenshot };
}

async function main() {
  const health = await fetch(`${baseUrl}/admin`);
  if (!health.ok) throw new Error(`本地服务未启动或不健康：${baseUrl} -> ${health.status}`);
  await fs.mkdir(outputRoot, { recursive: true });
  const results = [];
  for (const variant of variants) {
    const releaseDir = await runVariant(variant);
    results.push(await assertArtifacts(variant, releaseDir));
  }
  await fs.writeFile(path.join(outputRoot, 'README.txt'), [
    'BellaEx Quotation Language Export Test',
    '每组均为 3 台测试设备、3 张测试图片；脚本完成后会恢复本机 .data 业务数据。',
    ...results.flatMap(result => [result.label, `Excel: ${result.excel}`, `PDF: ${result.pdf}`, `PDF preview: ${result.screenshot}`, '']),
  ].join('\n'));
  console.log(JSON.stringify({ ok: true, outputRoot, results }, null, 2));
}

main().catch(error => { console.error(JSON.stringify({ ok: false, error: error.message, stack: error.stack }, null, 2)); process.exitCode = 1; });
