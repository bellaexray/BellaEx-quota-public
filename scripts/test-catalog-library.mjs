import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const baseUrl = process.env.CATALOG_TEST_BASE_URL || 'http://127.0.0.1:4321';
const preferredSourceFile = process.env.PRODUCT_IMPORT_FILE || path.join(os.homedir(), 'BellaEx', '00_Inbox', 'F250.xlsx');
const libraryFile = path.join(root, '.data', 'library.json');
const batchesFile = path.join(root, '.data', 'catalog-imports.json');
const importsDir = path.join(root, '.data', 'imports');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bellaex-catalog-test-'));

const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function snapshot(source, name) {
  try { await fs.cp(source, path.join(temporary, name), { recursive: true }); return true; }
  catch (error) { if (error?.code === 'ENOENT') return false; throw error; }
}
async function restore(sourceName, target, existed) {
  await fs.rm(target, { recursive: true, force: true });
  if (existed) await fs.cp(path.join(temporary, sourceName), target, { recursive: true });
}
async function json(response) { return response.json().catch(() => ({})); }
async function resolveSourceFile() {
  try { await fs.access(preferredSourceFile); return preferredSourceFile; } catch {}
  if (process.env.PRODUCT_IMPORT_FILE) return preferredSourceFile;
  const entries = await fs.readdir(importsDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries.filter(item => item.isDirectory())) {
    const candidate = path.join(importsDir, entry.name, 'F250.xlsx');
    try { await fs.access(candidate); return candidate; } catch {}
  }
  return preferredSourceFile;
}
async function verifySaveAndActivateNavigation() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${baseUrl}/admin/catalog`, { waitUntil: 'domcontentloaded' });
    await page.locator('.edit-master').first().click();
    await page.locator('#master-dialog').evaluate(dialog => dialog.open);
    await Promise.all([
      page.waitForURL(/\/admin\/catalog\?updated=\d+#ready$/, { timeout: 30_000, waitUntil: 'domcontentloaded' }),
      page.locator('button[data-save-mode="activate"]').click(),
    ]);
    assert(await page.locator('#master-dialog').evaluate(dialog => !dialog.open), '保存并入库后编辑弹窗没有关闭');
    assert(await page.locator('#ready-list article').count() > 0, '保存并入库后设备没有出现在可报价区');
  } finally { await browser.close(); }
}
async function verifySolutionInsertion(solutionId) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${baseUrl}/admin?v26_5_test=1`, { waitUntil: 'domcontentloaded' });
    await page.locator('#add-device').click();
    await page.selectOption('#solution-filter', solutionId);
    await page.locator('#insert-solution').click();
    await page.waitForFunction(() => document.querySelectorAll('#outline-list .outline-item').length > 0);
    assert(await page.locator('#outline-list .outline-item').count() === 1, '标杆方案没有将设备一键插入报价');
  } finally { await browser.close(); }
}

async function main() {
  const response = await fetch(`${baseUrl}/admin/catalog`);
  assert(response.ok, `本地服务未启动：${baseUrl}`);
  const sourceFile = await resolveSourceFile();
  const workbook = await fs.readFile(sourceFile).catch(() => { throw new Error(`找不到待测 Excel：${sourceFile}`); });
  const backups = {
    library: await snapshot(libraryFile, 'library.json'),
    batches: await snapshot(batchesFile, 'catalog-imports.json'),
    imports: await snapshot(importsDir, 'imports'),
  };
  try {
    // Isolate duplicate detection so this fixture always exercises the eligible path.
    await fs.writeFile(libraryFile, JSON.stringify({ schemaVersion: 2, masters: [], projects: [], parameterDictionary: [] }, null, 2));
    await fs.rm(batchesFile, { force: true });
    await fs.rm(importsDir, { recursive: true, force: true });
    const settingsResponse = await fetch(`${baseUrl}/api/catalog/settings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operatorName: 'v26.5 测试资料负责人' }) });
    assert(settingsResponse.ok, '无法保存本机操作人');
    const form = new FormData();
    form.append('file', new File([workbook], path.basename(sourceFile), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const previewResponse = await fetch(`${baseUrl}/api/catalog/imports/preview`, { method: 'POST', headers: { Origin: baseUrl }, body: form });
    const preview = await json(previewResponse);
    assert(previewResponse.ok, preview.error || '导入预览失败');
    assert(preview.id && preview.checksum && preview.parserVersion, '导入批次没有保存追溯信息');
    assert(preview.candidates?.length, '没有识别出设备候选');
    assert(preview.candidateMeta?.some(item => item.status === 'eligible'), '没有高置信度可导入候选');

    const commitResponse = await fetch(`${baseUrl}/api/catalog/imports/commit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batchId: preview.id, actor: 'catalog-test', createSolution: true, solutionName: '导入批次测试方案' }) });
    const commit = await json(commitResponse);
    assert(commitResponse.ok && commit.created > 0, commit.error || '导入批次没有写入资料草稿');
    assert(commit.masterIds?.length === commit.created && commit.solutionId, '导入批次没有保存设备关联或标杆方案');
    const repeatedCommit = await fetch(`${baseUrl}/api/catalog/imports/commit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batchId: preview.id, createSolution: true }) }).then(json);
    assert(repeatedCommit.alreadyCommitted && repeatedCommit.masterIds?.length === commit.masterIds.length && repeatedCommit.created === 0, '重复导入不应创建重复资料');
    await verifySaveAndActivateNavigation();

    const masters = await fetch(`${baseUrl}/api/catalog?all=1`).then(json);
    const approvedMaster = masters.find(item => item.reviewStatus === 'approved');
    assert(approvedMaster?.createdBy === 'v26.5 测试资料负责人' || approvedMaster?.updatedBy === 'v26.5 测试资料负责人', '设备没有记录本机操作人');
    const solutionResponse = await fetch(`${baseUrl}/api/catalog/solutions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'v26.5 测试压片方案', description: '自动化测试', items: [{ equipmentId: approvedMaster.id, qty: 1, stageCode: 'F', stageName: 'Flaking System' }] }) });
    const solution = await json(solutionResponse);
    assert(solutionResponse.ok && solution.id && solution.createdBy === 'v26.5 测试资料负责人', solution.error || '标杆方案没有保存添加人');
    await verifySolutionInsertion(solution.id);

    const duplicateForm = new FormData();
    duplicateForm.append('file', new File([workbook], path.basename(sourceFile), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const exceptionPreview = await fetch(`${baseUrl}/api/catalog/imports/preview`, { method: 'POST', headers: { Origin: baseUrl }, body: duplicateForm }).then(json);
    const duplicate = exceptionPreview.candidateMeta?.find(item => item.status === 'review-needed');
    assert(duplicate?.duplicateIds?.length, '重复型号没有进入待处理队列');
    const resolveResponse = await fetch(`${baseUrl}/api/catalog/imports/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batchId: exceptionPreview.id, candidateId: duplicate.id, actor: 'catalog-test' }) });
    assert(resolveResponse.ok, '异常导入候选无法转为草稿');

    const aiResponse = await fetch(`${baseUrl}/api/catalog/ai-complete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profileId: 'local-parser', equipment: { model: 'TEST-AI-01', nameZh: '测试设备' }, rawText: '特点：\n1. 测试结构\nTechnical Parameters:\nOutput: 100' }) });
    const ai = await json(aiResponse);
    assert(aiResponse.ok && ai.provider === 'local-parser' && ai.audit?.promptVersion, ai.error || 'AI 草稿接口未返回审计信息');
    assert(!('reviewed' in ai), 'AI 结果不应直接成为审核通过资料');

    const promoteResponse = await fetch(`${baseUrl}/api/catalog/promote-from-quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteRef: 'CATALOG-TEST', language: 'en-US', actor: 'catalog-test', items: [{ description: 'Manual test conveyor', model: 'MANUAL-TEST-01', qty: 1, unitPower: 1, unitPrice: 99, sections: { technical: [{ label: 'Capacity', value: '1 t/h' }] } }] }) });
    const promoted = await json(promoteResponse);
    assert(promoteResponse.ok && promoted.created === 1 && promoted.ids?.[0], promoted.error || '报价临时设备没有沉淀为草稿');
    const priceResponse = await fetch(`${baseUrl}/api/catalog/${promoted.ids[0]}/reference-price`);
    const price = await json(priceResponse);
    assert(priceResponse.ok && price.status === 'no-evidence' && Array.isArray(price.evidence), '参考价预留接口返回不正确');

    console.log(JSON.stringify({ ok: true, batchId: preview.id, importedDrafts: commit.created, importSolutionId: commit.solutionId, duplicateImportBlocked: true, activatedInBrowser: true, solutionInsertedInBrowser: true, promotedDrafts: promoted.created, candidateConfidence: preview.candidateMeta.map(item => item.confidence) }, null, 2));
  } finally {
    await restore('library.json', libraryFile, backups.library);
    await restore('catalog-imports.json', batchesFile, backups.batches);
    await restore('imports', importsDir, backups.imports);
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
