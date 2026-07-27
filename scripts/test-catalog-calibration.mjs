import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const baseUrl = process.env.CATALOG_TEST_BASE_URL || 'http://127.0.0.1:4321';
const libraryFile = path.join(root, '.data', 'library.json');
const calibrationFile = path.join(root, '.data', 'catalog-calibrations.json');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bellaex-calibration-test-'));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function snapshot(source, name) { try { await fs.cp(source, path.join(temporary, name)); return true; } catch (error) { if (error?.code === 'ENOENT') return false; throw error; } }
async function restore(name, target, existed) { await fs.rm(target, { force: true }); if (existed) await fs.cp(path.join(temporary, name), target); }
async function json(response) { return response.json().catch(() => ({})); }
async function createAndRun(masterIds) {
  const created = await fetch(`${baseUrl}/api/catalog/calibrations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ masterIds, profileId: 'local-parser' }) }); const job = await json(created); assert(created.ok, job.error || '无法创建校准任务');
  let current = job;
  while (current.items.some(item => item.status === 'queued' || item.status === 'running')) { const response = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}/run-next`, { method: 'POST', headers: { Origin: baseUrl } }); current = await json(response); assert(response.ok, current.error || '校准任务执行失败'); }
  return current;
}
async function acceptSuggestionsInBrowser(jobId) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${baseUrl}/admin/catalog?calibration=${jobId}`, { waitUntil: 'domcontentloaded' });
    await page.locator('#calibration-dialog[open]').waitFor({ timeout: 10_000 });
    assert(await page.locator('.calibration-suggestion').count() > 0, '浏览器没有显示校准差异');
    await Promise.all([
      page.waitForURL(/\/admin\/catalog\?updated=\d+#drafts$/, { timeout: 10_000 }),
      page.locator('#calibration-form button[type="submit"]').click(),
    ]);
  } finally { await browser.close(); }
}

async function main() {
  assert((await fetch(`${baseUrl}/admin/catalog`)).ok, `本地服务未启动：${baseUrl}`);
  const backup = { library: await snapshot(libraryFile, 'library.json'), calibration: await snapshot(calibrationFile, 'catalog-calibrations.json') };
  try {
    await fs.writeFile(libraryFile, JSON.stringify({ schemaVersion: 3, masters: [], projects: [], parameterDictionary: [], solutions: [], settings: { operatorName: '校准测试负责人' } }, null, 2));
    await fs.rm(calibrationFile, { force: true });
    const termResponse = await fetch(`${baseUrl}/api/catalog/calibrations/terms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ en: 'Flaking Mill', zh: '压片机', aliases: 'Flaking Mills,压片设备' }) }); const term = await json(termResponse); assert(termResponse.ok && term.id, term.error || '术语规则未保存');
    const seedResponse = await fetch(`${baseUrl}/api/catalog`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ description: 'Flaking Mills ,  4KW', nameZh: '压片设备 ， 全封闭结构', model: 'FC250*500F', family: '轧胚机', reviewStatus: 'pending', sections: { technical: [{ label: 'Total Power', value: '4KW' }] }, sectionsZh: { technical: [{ label: '总电机功率', value: '4KW' }] } }) });
    const seeded = await json(seedResponse); assert(seedResponse.ok && seeded[0]?.id, '无法建立校准测试资料'); const master = seeded[0];
    const job = await createAndRun([master.id]); const item = job.items[0]; assert(item.status === 'ready', `校准任务状态不正确：${item.status}`); assert(item.provider === 'local-parser' && item.promptVersion, '校准任务没有记录模型审计信息'); assert(item.suggestions.some(suggestion => suggestion.kind === 'unit'), '没有生成单位统一建议'); assert(item.suggestions.some(suggestion => suggestion.kind === 'terminology'), '没有生成术语统一建议'); assert(!item.suggestions.some(suggestion => /model|price|unitPower/i.test(suggestion.path)), '保护字段被作为可写建议');
    await acceptSuggestionsInBrowser(job.id);
    const accepted = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}`).then(json); assert(accepted.items[0].status === 'applied', '浏览器接受校准建议失败');
    const after = (await fetch(`${baseUrl}/api/catalog?all=1`).then(json)).find(entry => entry.id === master.id); assert(after.model === 'FC250*500F', '校准意外修改了型号'); assert(JSON.stringify(after.sections).includes('4 kW') && JSON.stringify(after.sectionsZh).includes('4 kW'), '单位校准没有写回资料'); assert(after.catalogVersion > master.catalogVersion, '接受建议没有生成资料新版本');
    const staleResponse = await fetch(`${baseUrl}/api/catalog/calibrations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ masterIds: [master.id], profileId: 'local-parser' }) }); const staleJob = await json(staleResponse); assert(staleResponse.ok, staleJob.error || '无法创建冲突测试任务');
    const changed = await fetch(`${baseUrl}/api/catalog`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: after.id, expectedCatalogVersion: after.catalogVersion, description: 'Manually updated flaking mill' }) }); assert(changed.ok, '无法制造版本冲突');
    const staleRun = await fetch(`${baseUrl}/api/catalog/calibrations/${staleJob.id}/run-next`, { method: 'POST', headers: { Origin: baseUrl } }).then(json); assert(staleRun.items[0].status === 'stale', '资料版本变化后校准建议没有作废');
    const terms = await fetch(`${baseUrl}/api/catalog/calibrations/terms`).then(json); assert(terms.some(entry => entry.id === term.id), '术语规则读取失败');
    console.log(JSON.stringify({ ok: true, suggestionCount: item.suggestions.length, unitNormalized: true, protectedFieldsPreserved: true, staleConflictBlocked: true }, null, 2));
  } finally { await restore('library.json', libraryFile, backup.library); await restore('catalog-calibrations.json', calibrationFile, backup.calibration); await fs.rm(temporary, { recursive: true, force: true }); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
