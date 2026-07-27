import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { randomFillSync } from 'node:crypto';

const execFile = promisify(execFileCallback);
const root = process.cwd();
const baseUrl = process.env.E2E_BASE_URL || 'http://127.0.0.1:4321';
const releaseDir = process.env.RELEASE_CHECK_DIR || path.join(os.homedir(), '_Temp', 'bellaex-quota-release-check');
const screenshotDir = path.join(releaseDir, 'screenshots');
const deviceCount = Number(process.env.E2E_DEVICE_COUNT || 10);
const withImages = process.env.E2E_WITH_IMAGES === '1';
const testLogoCompression = process.env.E2E_TEST_LOGO_COMPRESSION === '1';
const quoteCurrency = ['USD', 'CNY', 'EUR'].includes(process.env.E2E_CURRENCY) ? process.env.E2E_CURRENCY : 'USD';
const quoteBrand = process.env.E2E_BRAND === 'gaochang' ? 'gaochang' : 'bellaex';
const quoteLanguage = process.env.E2E_LANGUAGE === 'zh-CN' || quoteBrand === 'gaochang' ? 'zh-CN' : 'en-US';
const isZh = quoteLanguage === 'zh-CN';
const marker = `RELEASE-${quoteBrand.toUpperCase()}-${quoteLanguage}-${deviceCount}-DEVICE-${quoteCurrency}-${withImages ? 'IMAGE-' : ''}20260721`;
const models = Array.from({ length: deviceCount }, (_, index) => `REL-F${String(index + 1).padStart(3, '0')}`);
const files = ['library.json', 'catalog-imports.json', 'catalog-calibrations.json', 'catalog.json', 'company-profile.json', 'quotes.json'];
const assert = (value, message) => { if (!value) throw new Error(message); };
const json = response => response.json().catch(() => ({}));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function testEquipment(index) {
  const number = index + 1;
  return {
    model: models[index],
    en: `${models[index]} Flaking Mill`,
    zh: `${models[index]} 轧胚机`,
    price: 1000 + number * 125,
    output: 500 + number * 50,
  };
}

function createWorkbook() {
  const rows = [['Item No.', 'DESCRIPTION', 'Value', '中文', '描述', '数量']];
  for (let index = 0; index < deviceCount; index++) {
    const item = testEquipment(index);
    rows.push(
      [`F${String(index + 1).padStart(3, '0')}`, item.en, '', '', item.zh, ''],
      ['', 'Features', '', '', '特点', ''],
      ['', `Full-enclosed structure for ${item.model}.`, '', '', `${item.model} 采用全封闭结构。`, ''],
      ['', 'Consist Of', '', '', '组成部分', ''],
      ['', 'Main machine body', '', '', '主机', ''],
      ['', 'Technical Parameters', '', '', '技术参数', ''],
      ['', 'Equipment Output (kg/h)', String(item.output), '', '设备产量（kg/h）', String(item.output)],
      ['', 'Total Power', `${numberFor(index)}KW`, '', '总电机功率', `${numberFor(index)}KW`],
      ['', 'Production Configuration', '', '', '生产配置', ''],
      ['', 'Voltage / Frequency', '380V 50HZ', '', '电压 / 频率', '380V 50HZ'],
    );
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Bilingual Product Library');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

function numberFor(index) { return 4 + index; }

async function snapshotData(temp) {
  const state = new Map();
  for (const file of files) {
    const source = path.join(root, '.data', file);
    const target = path.join(temp, file);
    try { await fs.cp(source, target, { recursive: true }); state.set(file, true); }
    catch (error) { if (error?.code === 'ENOENT') state.set(file, false); else throw error; }
  }
  const imports = path.join(root, '.data', 'imports');
  try { await fs.cp(imports, path.join(temp, 'imports'), { recursive: true }); state.set('imports', true); }
  catch (error) { if (error?.code === 'ENOENT') state.set('imports', false); else throw error; }
  const uploads = path.join(root, '.data', 'uploads');
  try { await fs.cp(uploads, path.join(temp, 'uploads'), { recursive: true }); state.set('uploads', true); }
  catch (error) { if (error?.code === 'ENOENT') state.set('uploads', false); else throw error; }
  return state;
}

async function restoreData(temp, state) {
  for (const file of files) {
    const target = path.join(root, '.data', file);
    await fs.rm(target, { force: true });
    if (state.get(file)) await fs.cp(path.join(temp, file), target, { recursive: true });
  }
  const imports = path.join(root, '.data', 'imports');
  await fs.rm(imports, { recursive: true, force: true });
  if (state.get('imports')) await fs.cp(path.join(temp, 'imports'), imports, { recursive: true });
  const uploads = path.join(root, '.data', 'uploads');
  await fs.rm(uploads, { recursive: true, force: true });
  if (state.get('uploads')) await fs.cp(path.join(temp, 'uploads'), uploads, { recursive: true });
}

async function checkServer() {
  const response = await fetch(`${baseUrl}/admin`);
  assert(response.ok, `本地服务未启动或不健康：${baseUrl} -> ${response.status}`);
}

async function auditButtons(page, label) {
  const issues = await page.locator('button:visible').evaluateAll(buttons => {
    const viewport = { width: innerWidth, height: innerHeight };
    const boxes = buttons.filter(button => !button.closest('astro-dev-toolbar, vite-error-overlay') && !['Menu', 'Inspect', 'Audit', 'Settings'].includes((button.innerText || '').trim())).map((button, index) => {
      const rect = button.getBoundingClientRect();
      return { index, text: (button.innerText || button.getAttribute('aria-label') || '').trim(), left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }).filter(box => box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 && box.left + box.width <= viewport.width && box.top + box.height <= viewport.height);
    const issues = boxes.flatMap(box => {
      const bad = box.width < 30 || box.height < 30 || box.left < -1 || box.top < -1 || box.left + box.width > viewport.width + 1 || box.top + box.height > viewport.height + 1 || (box.text && box.height > 76);
      return bad ? [`${box.text || `button-${box.index}`} (${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)})`] : [];
    });
    for (let left = 0; left < boxes.length; left++) for (let right = left + 1; right < boxes.length; right++) {
      const a = boxes[left], b = boxes[right];
      const width = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
      const height = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
      if (width * height > 120) issues.push(`按钮重叠：${a.text || a.index} / ${b.text || b.index}`);
    }
    return [...new Set(issues)];
  });
  assert(!issues.length, `${label} 按钮布局异常：${issues.join('；')}`);
}

async function takeScreenshot(page, name, fullPage = false) {
  await page.screenshot({ path: path.join(screenshotDir, name), fullPage });
}

async function importThroughCatalogUi(workbookPath) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${baseUrl}/admin/catalog?release=${marker}`, { waitUntil: 'domcontentloaded' });
    await auditButtons(page, '设备库桌面首页');
    await page.setInputFiles('#product-import-form input[name="file"]', workbookPath);
    await page.locator('#product-import-form button').click();
    await page.locator('#commit-product-import').waitFor({ state: 'visible', timeout: 20_000 });
    assert((await page.locator('.preview-row').count()) === deviceCount, `导入预览没有显示 ${deviceCount} 台设备`);
    await takeScreenshot(page, 'catalog-import-preview-desktop.png', true);
    await Promise.all([
      page.waitForURL(/\/admin\/catalog\?imported=\d+.*#drafts$/, { waitUntil: 'domcontentloaded', timeout: 20_000 }),
      page.locator('#commit-product-import').click(),
    ]);
    assert((await page.locator('#draft-list article').count()) === deviceCount, `导入后草稿区没有显示 ${deviceCount} 台设备`);
    await auditButtons(page, '设备库草稿桌面页');
    await takeScreenshot(page, 'catalog-drafts-desktop.png', true);

    await page.locator('#new-master').click();
    await page.locator('#master-dialog[open]').waitFor();
    const footer = await page.locator('#master-dialog menu').boundingBox();
    assert(footer && footer.y + footer.height <= 1000, '设备编辑弹窗底部操作区超出桌面视口');
    await takeScreenshot(page, 'catalog-editor-dialog-desktop.png');
  } finally { await browser.close(); }
}

async function approveImportedMasters() {
  const masters = await fetch(`${baseUrl}/api/catalog?all=1`).then(json);
  const pending = masters.filter(item => models.includes(item.model) && item.reviewStatus === 'pending');
  assert(pending.length === deviceCount, `预期 ${deviceCount} 台导入草稿，实际 ${pending.length} 台`);
  for (const master of pending) {
    const response = await fetch(`${baseUrl}/api/catalog/${master.id}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'approve', reviewedBy: 'release-test' }) });
    assert(response.ok, `审核 ${master.model} 失败：${(await json(response)).error || response.status}`);
  }
}

async function attachTestImages() {
  if (!withImages) return;
  const uploadDir = path.join(root, '.data', 'uploads');
  await fs.mkdir(uploadDir, { recursive: true });
  const libraryPath = path.join(root, '.data', 'library.json');
  const library = JSON.parse(await fs.readFile(libraryPath, 'utf8'));
  for (let index = 0; index < deviceCount; index++) {
    const fileName = `release-visual-${index + 1}.png`;
    const hue = (index * 55 + 90) % 360;
    await sharp({ create: { width: 900, height: 560, channels: 3, background: `hsl(${hue}, 45%, 52%)` } })
      .composite([{ input: Buffer.from(`<svg width="900" height="560" xmlns="http://www.w3.org/2000/svg"><rect width="900" height="560" fill="rgba(255,255,255,.10)"/><text x="450" y="280" text-anchor="middle" font-family="Arial" font-size="58" fill="white">${models[index]}</text></svg>`) }])
      .png().toFile(path.join(uploadDir, fileName));
    const master = library.masters.find(item => item.model === models[index]);
    assert(master, `无法为 ${models[index]} 绑定测试图片`);
    master.image = `/uploads/${fileName}`;
  }
  await fs.writeFile(libraryPath, JSON.stringify(library, null, 2));
}

async function addDevice(page, item) {
  await page.locator('#add-device').click();
  await page.locator('#device-search').fill(item.model);
  await page.locator('.choice-row').first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator('.choice-row').first().click();
  await page.locator('#insert-choice').click();
  await page.locator('#add-popover').evaluate(element => element.hidden === true);
  await page.locator('[data-f="unitPrice"]').fill(String(item.price));
  await page.locator('[data-f="unitPrice"]').press('Tab');
}

async function quoteAndExport(compressionFixture) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/admin?release=${marker}`, { waitUntil: 'domcontentloaded' });
    if (quoteBrand !== 'bellaex') {
      page.once('dialog', dialog => dialog.accept());
      await page.selectOption('#brand', quoteBrand);
    }
    await page.selectOption('#language', quoteLanguage);
    await page.selectOption('#currency', quoteCurrency);
    if (compressionFixture) {
      await page.setInputFiles('#brand-logo-file', compressionFixture);
      await page.waitForFunction(() => document.querySelector('#company-profile-status')?.textContent?.includes('Logo 已上传'), undefined, { timeout: 20_000 });
    }
    await page.fill('input[name="crmCustomerId"]', marker);
    await page.fill('input[name="customer"]', isZh ? '报价导出测试客户' : 'Release Test Customer');
    await page.fill('input[name="project"]', isZh ? `${deviceCount} 台设备报价导出验证` : `${deviceCount} Device Release Validation`);
    await page.fill('input[name="contact"]', isZh ? '报价测试员' : 'Release Tester');
    await page.fill('input[name="email"]', 'release-test@example.com');
    await page.fill('input[name="validUntil"]', '2026-12-31');
    await page.fill('input[name="lastEditedBy"]', 'Codex release test');
    for (let index = 0; index < deviceCount; index++) await addDevice(page, testEquipment(index));
    assert((await page.locator('#outline-list .outline-item').count()) === deviceCount, `报价工作台没有插入 ${deviceCount} 台设备`);
    await auditButtons(page, '报价工作台桌面页');
    await takeScreenshot(page, 'quote-workbench-10-devices-desktop.png', true);

    await page.route('**/api/quotes', async route => { const response = await route.fetch(); await delay(500); await route.fulfill({ response }); }, { times: 1 });
    const draftBusy = page.waitForFunction(() => document.querySelector('#save-draft')?.disabled === true, undefined, { timeout: 5_000 });
    await page.locator('#save-draft').click();
    await draftBusy;
    await page.waitForURL(/\/admin\?edit=/, { timeout: 20_000, waitUntil: 'domcontentloaded' });
    assert((await page.locator('#outline-list .outline-item').count()) === deviceCount, '保存草稿后设备数量改变');
    const draftId = new URL(page.url()).searchParams.get('edit');
    const draft = await fetch(`${baseUrl}/api/quotes/${draftId}`).then(json);
    assert(draft.currency === quoteCurrency, `草稿币种未保存：期望 ${quoteCurrency}，实际 ${draft.currency}`);
    const incomplete = (draft.items || []).filter(item => !item.description || !item.qty || item.unitPrice === null || item.unitPrice === undefined);
    assert(!incomplete.length, `保存草稿后存在不完整设备：${JSON.stringify(incomplete)}`);

    const invalid = await page.locator('#quote-form :invalid').evaluateAll(fields => fields.map(field => field.getAttribute('name') || field.id));
    assert(!invalid.length, `预览前表单仍有未通过浏览器校验的字段：${invalid.join('、')}`);
    await page.route('**/api/quotes/preview', async route => { const response = await route.fetch(); await delay(500); await route.fulfill({ response }); }, { times: 1 });
    await page.locator('#quote-form button[type="submit"]').click();
    try { await page.locator('#publish-preview:not([hidden])').waitFor({ timeout: 20_000 }); }
    catch (error) {
      const validation = await page.locator('#publish-check').innerText().catch(() => '');
      throw new Error(`报价预览没有打开：${validation || error.message}`);
    }
    assert(!(await page.locator('#quote-form button[type="submit"]').isDisabled()), '预览完成后按钮没有恢复可点击状态');
    const actionFooter = await page.locator('.preview-actions').boundingBox();
    assert(actionFooter && actionFooter.y + actionFooter.height <= 1000, '报价预览弹窗操作区超出桌面视口');
    await takeScreenshot(page, 'quote-preview-desktop.png');
    await Promise.all([
      page.waitForURL(/\/q\/[^/?#]+$/, { timeout: 20_000 }),
      page.locator('#confirm-publish').click(),
    ]);
    const token = new URL(page.url()).pathname.split('/').at(-1);
    assert(token, '发布后没有生成客户报价 token');
    await takeScreenshot(page, 'quote-public-desktop.png', true);
    return { token };
  } finally { await browser.close(); }
}

function sheetText(sheet) {
  const values = [];
  sheet.eachRow(row => row.eachCell(cell => values.push(String(cell.text ?? cell.value ?? ''))));
  return values.join('\n');
}

async function inspectExcel(file) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const names = workbook.worksheets.map(sheet => sheet.name);
  const summaryName = isZh ? '报价汇总' : 'Summary';
  const supplyName = isZh ? '供货清单' : 'Supply List';
  assert(names.includes(summaryName) && names.includes(supplyName), `Excel 缺少 ${summaryName} 或 ${supplyName}`);
  const allText = workbook.worksheets.map(sheetText).join('\n');
  for (let index = 0; index < deviceCount; index++) {
    const item = testEquipment(index);
    assert(allText.includes(isZh ? item.zh : item.en), `Excel 缺少 ${isZh ? item.zh : item.en}`);
    assert(allText.includes(String(item.price)), `Excel 缺少 ${item.model} 的价格`);
  }
  assert(names.length >= 3, `Excel 缺少设备明细工作表：${names.join('、')}`);
  assert(isZh ? allText.includes('技术参数') && allText.includes('生产配置') : /technical\s+parameters/i.test(allText) && /production\s+configuration/i.test(allText), 'Excel 设备明细缺少技术参数或生产配置');
  const details = workbook.worksheets.find(sheet => sheet.name.startsWith(isZh ? '设备详情 -' : 'Details -'));
  assert(details, 'Excel 缺少设备详情工作表');
  assert(details.getCell('A6').text === (isZh ? '型号' : 'MODEL') && details.getCell('D6').text === (isZh ? '数量' : 'QUANTITY'), '设备摘要标题行未按 PDF 样式生成');
  assert(details.getCell('A6').alignment?.horizontal === 'left' && details.getCell('A7').alignment?.horizontal === 'left', 'MODEL 标题或型号数据未左对齐');
  assert(details.getCell('A7').text === models[0] && details.getCell('D7').text === '1', '设备摘要数据行没有与标题对齐');
  assert(isZh ? /功率 单台 \/ 合计/.test(details.getCell('E6').text) && /金额 单台 \/ 合计/.test(details.getCell('G6').text) : /POWER UNIT \/ TOTAL/.test(details.getCell('E6').text) && /AMOUNT UNIT \/ TOTAL/.test(details.getCell('G6').text), '设备摘要缺少功率或金额标题');
  assert(details.getCell('A14').text === (isZh ? '设备产量（kg/h）' : 'Equipment Output (kg/h)') && Number(details.getRow(14).height) <= 18, '设备参数名称被异常折行');
  const summary = workbook.getWorksheet(summaryName);
  assert(summary && summary.getColumn(3).width && summary.getCell('C11').alignment?.horizontal === 'center', 'Summary Power 列未居中');
  const mergedRanges = Array.from(summary?.model.merges || []);
  assert(mergedRanges.some(range => range.includes('A') && range.includes('B')) && mergedRanges.some(range => range.includes('C') && range.includes('D')), 'Supplier / Buyer 区域没有横向合并');
  const priceBasisRow = summary.getRows(1, summary.rowCount).find(row => row.getCell(1).text === (isZh ? '价格基础' : 'Price Basis'));
  assert(priceBasisRow && Number(priceBasisRow.height) >= (isZh ? 22 : 40), 'Price Basis 长文本行高不足，可能被裁切');
  assert(summary.getCell('B2').alignment?.horizontal === 'left' && summary.getCell('D8').alignment?.horizontal === 'left', 'Summary 基本资料没有全部左对齐');
  assert(summary.getCell('D10').text.includes(quoteCurrency), `Excel 金额标题未使用 ${quoteCurrency}`);
  const symbol = { USD: '$', CNY: '¥', EUR: '€' }[quoteCurrency];
  assert(String(summary.getCell('D11').numFmt || '').includes(symbol), `Excel 金额格式未使用 ${quoteCurrency} 符号`);
  if (withImages) assert(workbook.worksheets.reduce((count, sheet) => count + sheet.getImages().length, 0) >= deviceCount, 'Excel 未嵌入全部测试产品图片');
  return names;
}

async function pdfText(file) {
  try { return (await execFile('pdftotext', [file, '-'], { timeout: 20_000 })).stdout; }
  catch { return ''; }
}

async function inspectPdf(file) {
  const buffer = await fs.readFile(file);
  assert(buffer.subarray(0, 4).toString() === '%PDF', 'PDF 文件头不正确');
  assert(buffer.length > 30_000, `PDF 文件异常偏小：${buffer.length} bytes`);
  const text = await pdfText(file);
  if (text) {
    assert(text.includes(isZh ? '设备供应报价方案' : 'EQUIPMENT SUPPLY PROPOSAL'), 'PDF 缺少报价标题');
    for (let index = 0; index < deviceCount; index++) assert(text.includes(isZh ? testEquipment(index).zh : testEquipment(index).en), `PDF 缺少 ${isZh ? testEquipment(index).zh : testEquipment(index).en}`);
  }
  const info = await execFile('pdfinfo', [file], { timeout: 10_000 });
  const pages = Number(info.stdout.match(/^Pages:\s+(\d+)/m)?.[1] || 0);
  assert(pages > 0, 'PDF 未识别到页面');
  const rendered = path.join(releaseDir, `quote-${deviceCount}-products-page-1.png`);
  const quickLookDir = path.join(releaseDir, 'quicklook');
  await fs.rm(quickLookDir, { recursive: true, force: true });
  await fs.mkdir(quickLookDir, { recursive: true });
  await execFile('qlmanage', ['-t', '-s', '1600', '-o', quickLookDir, file], { timeout: 30_000 });
  const thumbnail = path.join(quickLookDir, `${path.basename(file)}.png`);
  await fs.cp(thumbnail, rendered);
  const stats = await sharp(rendered).stats();
  assert(stats.channels.some(channel => channel.mean > 5), 'PDF 首页渲染为空白');
  const detailsPrefix = path.join(releaseDir, `quote-${deviceCount}-products-render`);
  await execFile('pdftoppm', ['-png', '-r', '140', file, detailsPrefix], { timeout: 30_000 });
  const detailRendered = `${detailsPrefix}-${pages}.png`;
  const detailStats = await sharp(detailRendered).stats();
  assert(detailStats.channels.some(channel => channel.mean > 5), 'PDF 设备详情页渲染为空白');
  return { bytes: buffer.length, pages, textChecked: Boolean(text), rendered, detailRendered };
}

async function inspectMobile() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/admin/catalog?release=${marker}`, { waitUntil: 'domcontentloaded' });
    await auditButtons(page, '设备库移动端');
    await takeScreenshot(page, 'catalog-mobile.png', true);
    await page.locator('#new-master').click();
    const footer = await page.locator('#master-dialog menu').boundingBox();
    assert(footer && footer.y + footer.height <= 844, '设备编辑弹窗底部操作区超出移动端视口');
    await takeScreenshot(page, 'catalog-editor-dialog-mobile.png');
    await page.locator('#cancel-master').click();
    await page.goto(`${baseUrl}/admin?release=${marker}`, { waitUntil: 'domcontentloaded' });
    await auditButtons(page, '报价工作台移动端');
    await takeScreenshot(page, 'quote-workbench-mobile.png', true);
  } finally { await browser.close(); }
}

async function main() {
  await checkServer();
  await fs.mkdir(screenshotDir, { recursive: true });
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bellaex-release-10-'));
    const workbookPath = path.join(temporary, 'release-10-products.xlsx');
    const compressionFixture = path.join(temporary, 'oversized-upload.jpg');
    await fs.writeFile(workbookPath, createWorkbook());
    if (withImages) {
      const pixels = Buffer.alloc(1200 * 900 * 3);
      randomFillSync(pixels);
      await sharp(pixels, { raw: { width: 1200, height: 900, channels: 3 } }).jpeg({ quality: 100 }).toFile(compressionFixture);
      assert((await fs.stat(compressionFixture)).size > 204800, '图片压缩回归夹具必须大于 200KB');
    }
  const backup = await snapshotData(temporary);
  try {
    await fs.writeFile(path.join(root, '.data', 'library.json'), JSON.stringify({ schemaVersion: 3, masters: [], projects: [], parameterDictionary: [], solutions: [], settings: { operatorName: 'Release Test Operator' } }, null, 2));
    await fs.rm(path.join(root, '.data', 'catalog-imports.json'), { force: true });
    await fs.rm(path.join(root, '.data', 'imports'), { recursive: true, force: true });
    await fs.rm(path.join(root, '.data', 'quotes.json'), { force: true });
    await importThroughCatalogUi(workbookPath);
    await approveImportedMasters();
    await attachTestImages();
    const { token } = await quoteAndExport(testLogoCompression ? compressionFixture : undefined);
    const excelPath = path.join(releaseDir, `release-${deviceCount}-products${withImages ? '-images' : ''}.xlsx`);
    const pdfPath = path.join(releaseDir, `release-${deviceCount}-products${withImages ? '-images' : ''}.pdf`);
    const excelResponse = await fetch(`${baseUrl}/api/quote/${token}/xlsx`);
    const pdfResponse = await fetch(`${baseUrl}/api/quote/${token}/pdf`);
    assert(excelResponse.ok && pdfResponse.ok, `报价文件下载失败：Excel ${excelResponse.status} / PDF ${pdfResponse.status}`);
    await fs.writeFile(excelPath, Buffer.from(await excelResponse.arrayBuffer()));
    await fs.writeFile(pdfPath, Buffer.from(await pdfResponse.arrayBuffer()));
    const sheets = await inspectExcel(excelPath);
    const pdf = await inspectPdf(pdfPath);
    await inspectMobile();
    console.log(JSON.stringify({ ok: true, brand: quoteBrand, language: quoteLanguage, currency: quoteCurrency, imported: deviceCount, reviewed: deviceCount, quoted: deviceCount, images: withImages ? deviceCount : 0, token, excel: { path: excelPath, sheets }, pdf: { path: pdfPath, ...pdf }, screenshots: screenshotDir }, null, 2));
  } finally {
    await restoreData(temporary, backup);
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(JSON.stringify({ ok: false, error: error.message, stack: error.stack }, null, 2)); process.exitCode = 1; });
