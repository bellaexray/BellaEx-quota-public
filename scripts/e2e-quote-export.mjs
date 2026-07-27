import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright';

const execFileAsync = promisify(execFile);
const root = process.cwd();
const baseUrl = process.env.E2E_BASE_URL || 'http://127.0.0.1:4321';
const outputDir = process.env.E2E_OUTPUT_DIR || path.join(os.homedir(), '_Temp', 'bellaex-quota-e2e');
const bundledPython = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3');
const marker = `XXX-E2E-${Date.now()}`;
const dataFiles = ['quotes.json', 'library.json', 'catalog.json', 'company-profile.json'];
const testMasterId = 'test-master-ai-bilingual-flaker';
const logs = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function backupData() {
  const backup = new Map();
  for (const name of dataFiles) {
    const file = path.join(root, '.data', name);
    try {
      backup.set(name, await fs.readFile(file));
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      backup.set(name, null);
    }
  }
  return backup;
}

async function restoreData(backup) {
  for (const [name, content] of backup.entries()) {
    const file = path.join(root, '.data', name);
    if (content == null) await fs.rm(file, { force: true });
    else await fs.writeFile(file, content);
  }
}

async function ensureServer() {
  let response;
  try {
    response = await fetch(`${baseUrl}/admin`);
  } catch (error) {
    throw new Error(`本地服务未连接：${baseUrl}。请先运行 npx astro dev --background。原始错误：${error.message}`);
  }
  assert(response.ok, `本地服务返回异常：GET /admin -> ${response.status}`);
}

async function verifyBrandProfiles() {
  const bellaex = await fetch(`${baseUrl}/api/company-profile?brand=bellaex`).then(response => response.json());
  assert(bellaex.logo === '/bellaex-logo.png', 'BellaEx 默认 Logo 未返回');
  const saved = await fetch(`${baseUrl}/api/company-profile`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ brand: 'gaochang', supplierName: 'E2E 大连高昌', logo: '' })
  });
  const profile = await saved.json();
  assert(saved.ok && profile.supplierName === 'E2E 大连高昌' && profile.logo === '', '大连高昌品牌资料未独立保存');
  const after = await fetch(`${baseUrl}/api/company-profile?brand=gaochang`).then(response => response.json());
  assert(after.supplierName === 'E2E 大连高昌', '大连高昌品牌资料读取失败');
}

async function seedReviewedEquipment() {
  const file = path.join(root, '.data', 'library.json');
  const library = await readJson(file, { masters: [], projects: [] });
  // Keep the fixture deterministic when the operator has a real FC250 in the library.
  library.masters = (library.masters || []).filter(master => master.id !== testMasterId && master.model !== 'FC250*500F');
  library.projects ||= [];
  library.masters.push({
    id: testMasterId,
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    group: 'standard',
    stageCode: 'F',
    stageName: 'Flaking System',
    description: 'FC250*500F Flaking Mills',
    nameZh: 'FC250*500F 大麦压片机',
    model: 'FC250*500F',
    unitPower: 8.55,
    remarks: 'E2E bilingual reviewed master equipment',
    image: '',
    specs: [],
    sections: {
      features: [
        'Full-enclosed structure, round bearing housing, and the door panels can be opened for cleaning.',
        'Material contact parts use SS304 stainless steel.'
      ],
      consist: ['The main body of the flaking machine', 'Motor, belt and motor base'],
      technical: [
        { label: 'Equipment Output (KG/H)', value: '500' },
        { label: 'Roll Size (mm)', value: '250 * 500' },
        { label: 'Total Power (kW)', value: '8.55' }
      ],
      configuration: [
        { label: 'Main Motor Power', value: '4kW, 2 pieces' },
        { label: 'Voltage / Frequency', value: '380V 50HZ' }
      ]
    },
    sectionsZh: {
      features: ['全封闭结构，圆形轴承座，门板可打开清理。', '物料接触部分采用 SS304 不锈钢材质。'],
      consist: ['压片机主机', '电机、皮带和电机底座'],
      technical: [
        { label: '设备产量 (KG/H)', value: '500' },
        { label: '轧辊尺寸 (mm)', value: '250 * 500' },
        { label: '总电机功率 (kW)', value: '8.55' }
      ],
      configuration: [
        { label: '电机功率 (kW)', value: '4kW, 2 台' },
        { label: '电压 / 频率', value: '380V 50HZ' }
      ]
    },
    referenceUnitPrice: 12345,
    referencePriceCurrency: 'USD',
    source: 'E2E test',
    name: '',
    aliases: ['flaking mill', '压片机'],
    family: '轧胚机',
    reviewStatus: 'approved',
    reviewIssues: [],
    reviewedAt: new Date().toISOString(),
    reviewedBy: 'E2E',
    zhStatus: 'reviewed',
    enStatus: 'reviewed',
    zhReviewedAt: new Date().toISOString(),
    zhReviewedBy: 'E2E',
    enReviewedAt: new Date().toISOString(),
    enReviewedBy: 'E2E',
    aiDraftNotes: [],
    variableParameters: [],
    configurationProfiles: [],
    sourcePriority: 'manual',
    sources: ['E2E test']
  });
  await writeJson(file, library);
}

async function downloadFile(url, file) {
  const response = await fetch(url);
  assert(response.ok, `${url} 下载失败：${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(file, buffer);
  return { bytes: buffer.length, contentType: response.headers.get('content-type') || '' };
}

function sheetContains(sheet, needle) {
  const text = [];
  sheet.eachRow(row => row.eachCell(cell => {
    const value = cell.value;
    if (value && typeof value === 'object' && 'richText' in value) text.push(value.richText.map(part => part.text).join(''));
    else if (value && typeof value === 'object' && 'formula' in value) text.push(value.formula);
    else text.push(String(value ?? ''));
  }));
  return text.join('\n').includes(needle);
}

async function inspectExcel(file) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheetNames = workbook.worksheets.map(sheet => sheet.name);
  assert(sheetNames.includes('Summary'), 'Excel 缺少 Summary 工作表');
  assert(sheetNames.includes('Supply List'), 'Excel 缺少 Supply List 工作表');
  assert(sheetNames.some(name => name.includes('Flaking')), 'Excel 缺少设备详情工作表');
  assert(workbook.worksheets.some(sheet => sheetContains(sheet, 'FC250*500F Flaking Mills')), 'Excel 未找到测试设备名称');
  assert(workbook.worksheets.some(sheet => sheetContains(sheet, 'Technical Parameters') || sheetContains(sheet, 'TECHNICAL PARAMETERS')), 'Excel 未找到技术参数段落');
  return sheetNames;
}

async function optionalPdfText(file) {
  try {
    const { stdout } = await execFileAsync('pdftotext', [file, '-'], { timeout: 10000 });
    return stdout;
  } catch {
    const code = [
      'import sys',
      'from pypdf import PdfReader',
      'reader = PdfReader(sys.argv[1])',
      'print("\\n".join(page.extract_text() or "" for page in reader.pages))'
    ].join('\n');
    for (const python of [process.env.E2E_PYTHON, bundledPython, 'python3'].filter(Boolean)) {
      try {
        const { stdout } = await execFileAsync(python, ['-c', code, file], { timeout: 10000 });
        return stdout;
      } catch {}
    }
    return '';
  }
}

async function inspectPdf(file) {
  const buffer = await fs.readFile(file);
  assert(buffer.subarray(0, 4).toString() === '%PDF', 'PDF 文件头不正确');
  assert(buffer.length > 20_000, `PDF 文件过小：${buffer.length} bytes`);
  const text = await optionalPdfText(file);
  if (text) {
    assert(text.includes('EQUIPMENT SUPPLY PROPOSAL'), 'PDF 文本缺少报价标题');
    assert(text.includes('FC250*500F Flaking Mills'), 'PDF 文本缺少测试设备名称');
  }
  return { bytes: buffer.length, textChecked: Boolean(text) };
}

async function runBrowserFlow() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1200 } });
    const page = await context.newPage();
    page.on('console', message => logs.push(`${message.type()}: ${message.text()}`));
    page.on('pageerror', error => logs.push(`pageerror: ${error.message}`));

    await page.goto(`${baseUrl}/admin?e2e=${encodeURIComponent(marker)}`, { waitUntil: 'domcontentloaded' });
    await page.selectOption('#brand', 'bellaex');
    await page.selectOption('#language', 'en-US');
    await page.fill('input[name="crmCustomerId"]', marker);
    await page.fill('input[name="customer"]', 'xxx test customer');
    await page.fill('input[name="project"]', 'xxx test project');
    await page.fill('input[name="contact"]', 'xxx');
    await page.fill('input[name="email"]', 'xxx@example.com');
    await page.fill('input[name="lastEditedBy"]', 'Codex E2E');

    await page.click('#add-device');
    await page.selectOption('#family-filter', '轧胚机');
    await page.fill('#device-search', 'FC250');
    await page.waitForSelector('.choice-row', { state: 'visible', timeout: 10_000 });
    await page.click('.choice-row');
    await page.waitForSelector('#insert-choice', { state: 'visible', timeout: 10_000 });
    await page.click('#insert-choice');
    await page.waitForFunction(() => document.querySelectorAll('#outline-list .outline-item').length === 1);
    assert(await page.locator('#add-popover').evaluate(element => element.hidden), '插入设备后添加窗口未关闭');
    assert(await page.locator('#configuration-pricing').count() === 0, '新报价不应再显示传动加价面板');
    assert(await page.locator('[data-config-group]').count() === 0, '新报价不应再生成传动选配控件');
    assert(await page.locator('[data-f="unitPrice"]').inputValue() === '12345', '设备库参考价没有直接写入新报价单价');

    const [previewResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/quotes/preview') && response.request().method() === 'POST'),
      page.click('button[type="submit"]')
    ]);
    assert(previewResponse.ok(), `预览接口失败：${previewResponse.status()}`);
    await page.waitForSelector('#publish-preview:not([hidden])', { timeout: 10_000 });
    await page.frameLocator('#preview-frame').getByText('EQUIPMENT SUPPLY PROPOSAL').waitFor({ timeoutMs: 10_000 });

    const [publishResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/quotes') && response.request().method() === 'POST', { timeout: 15_000 }),
      page.click('#confirm-publish')
    ]);
    assert(publishResponse.ok(), `发布接口失败：${publishResponse.status()}`);
    await page.waitForURL(/\/q\/[^/?#]+$/, { timeout: 10_000 });
    const token = new URL(page.url()).pathname.split('/').filter(Boolean).pop();
    assert(token, `发布后未进入报价 token 页面：${page.url()}`);
    assert(await page.getByText('EQUIPMENT SUPPLY PROPOSAL').count(), '发布页未显示报价标题');
    assert(await page.getByText('FC250*500F Flaking Mills').count(), '发布页未显示测试设备');

    await page.emulateMedia({ media: 'print' });
    const printBackground = await page.locator('.quote-page').evaluate(element => getComputedStyle(element).backgroundColor);
    assert(printBackground === 'rgb(255, 255, 255)', `打印背景不是白色：${printBackground}`);
    await page.emulateMedia({ media: 'screen' });

    return { token, refNo: marker, context };
  } finally {
    await browser.close();
  }
}

async function main() {
  await ensureServer();
  await fs.mkdir(outputDir, { recursive: true });
  const backup = await backupData();
  try {
    await verifyBrandProfiles();
    await seedReviewedEquipment();
    const quote = await runBrowserFlow();
    const excelPath = path.join(outputDir, `${quote.refNo}-${marker}.xlsx`);
    const pdfPath = path.join(outputDir, `${quote.refNo}-${marker}.pdf`);
    const excelDownload = await downloadFile(`${baseUrl}/api/quote/${quote.token}/xlsx`, excelPath);
    const pdfDownload = await downloadFile(`${baseUrl}/api/quote/${quote.token}/pdf`, pdfPath);
    const sheets = await inspectExcel(excelPath);
    const pdf = await inspectPdf(pdfPath);
    console.log(JSON.stringify({
      ok: true,
      marker,
      quote: { token: quote.token, refNo: quote.refNo },
      excel: { path: excelPath, ...excelDownload, sheets },
      pdf: { path: pdfPath, ...pdfDownload, ...pdf },
      browserLogs: logs.filter(line => !/favicon|404/.test(line)).slice(-12)
    }, null, 2));
  } finally {
    await restoreData(backup);
  }
}

main().catch(error => {
  console.error(JSON.stringify({ ok: false, error: error.message, browserLogs: logs.slice(-20) }, null, 2));
  process.exitCode = 1;
});
