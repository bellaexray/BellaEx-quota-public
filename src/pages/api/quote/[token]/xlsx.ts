import type { APIRoute } from 'astro';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import { dataPath } from '../../../../lib/data-paths';
import { getQuoteByToken, stageTotals, totals, type Quote, type QuoteItem } from '../../../../lib/quotes';
import { excelMoneyFormat, formatQuoteMoney } from '../../../../lib/currency';
import { quotationFileName } from '../../../../lib/export-name';

const green = '2F7D2C';
const deep = '123D25';
const yellow = 'FFDB00';
const pale = 'F1F6EF';
const line = 'DCE5DC';
const fontName = 'Arial';
const power = '0.00';
const thinBorder = { style: 'thin' as const, color: { argb: `FF${line}` } };

type ItemSection = { title: string; kind: 'list' | 'pairs'; entries: string[] | Array<{ label: string; value: string }> };

function normalText(value: unknown) {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
}

function amount(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function excelDate(value: unknown) {
  const text = normalText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date;
}

function stageFor(item: QuoteItem) {
  return {
    code: normalText(item.stageCode) || (item.group === 'optional' ? 'O' : 'S'),
    name: normalText(item.stageName) || (item.group === 'optional' ? 'Optional Equipment' : 'Standard Equipment'),
  };
}

function styleCell(cell: ExcelJS.Cell, options: Partial<ExcelJS.Style> = {}) {
  cell.font = { name: fontName, size: 10, ...(options.font || {}) };
  cell.alignment = { vertical: 'middle', ...(options.alignment || {}) };
  if (options.fill) cell.fill = options.fill;
  if (options.border) cell.border = options.border;
  if (options.numFmt) cell.numFmt = options.numFmt;
}

function sectionRow(sheet: ExcelJS.Worksheet, row: number, from: string, to: string, text: string, color = deep) {
  sheet.mergeCells(`${from}${row}:${to}${row}`);
  const cell = sheet.getCell(`${from}${row}`);
  cell.value = text;
  styleCell(cell, {
    font: { name: fontName, bold: true, size: 12, color: { argb: 'FFFFFFFF' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${color}` } },
    alignment: { horizontal: 'left', vertical: 'middle' },
  });
  sheet.getRow(row).height = 23;
}

function tableHeader(row: ExcelJS.Row, color = green) {
  row.eachCell(cell => styleCell(cell, {
    font: { name: fontName, bold: true, color: { argb: 'FFFFFFFF' }, size: 10 },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${color}` } },
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: { bottom: thinBorder },
  }));
}

function estimateLines(value: string, characterWidth = 78) {
  return Math.max(1, normalText(value).split('\n').reduce((sum, lineText) => sum + Math.max(1, Math.ceil(lineText.length / characterWidth)), 0));
}

function applyWorkbookFont(sheet: ExcelJS.Worksheet) {
  sheet.eachRow(row => row.eachCell({ includeEmpty: true }, cell => {
    const current = cell.font || {};
    cell.font = { name: fontName, size: current.size || 10, ...current };
    if (!cell.alignment) cell.alignment = { vertical: 'middle' };
  }));
}

function safeSheetName(value: string, used: Set<string>) {
  const source = normalText(value).replace(/[\\/:*?\[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Equipment Details';
  const base = source.slice(0, 31);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffixText = ` (${suffix++})`;
    candidate = `${base.slice(0, 31 - suffixText.length)}${suffixText}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

// G:H is a permanently reserved media column. It begins with the body content,
// never with the summary rows, so an image cannot force the header out of alignment.
async function addQuoteImage(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, imagePath: string | undefined, row: number, targetHeightPts: number) {
  if (!imagePath?.startsWith('/uploads/')) return 0;
  try {
    const fileName = path.basename(imagePath);
  const raw = await fs.readFile(dataPath('uploads', fileName));
    const source = sharp(raw).rotate();
    const metadata = await source.metadata();
    const png = await source.png().toBuffer();
    const imageId = workbook.addImage({ base64: png.toString('base64'), extension: 'png' });

    const maxWidthPx = 230;
    const minHeightPx = 110;
    const targetHeightPx = Math.min(290, Math.max(minHeightPx, targetHeightPts * 1.333));
    const ratio = (metadata.height || 3) / (metadata.width || 4);
    let width = maxWidthPx;
    let height = width * ratio;
    if (height > targetHeightPx) { height = targetHeightPx; width = height / ratio; }
    height = Math.max(minHeightPx, height);

    sheet.addImage(imageId, { tl: { col: 6, row: row - 1 }, ext: { width, height } });
    return height * 0.75;
  } catch {
    return 0;
  }
}

function itemSections(item: QuoteItem, isZh: boolean): ItemSection[] {
  const sections = item.sections || {};
  const list: ItemSection[] = [
    { title: isZh ? '特点' : 'FEATURES', kind: 'list', entries: (sections.features || []).map(normalText).filter(Boolean) },
    { title: isZh ? '组成部分' : 'CONSIST OF', kind: 'list', entries: (sections.consist || []).map(normalText).filter(Boolean) },
    {
      title: isZh ? '技术参数' : 'TECHNICAL PARAMETERS', kind: 'pairs',
      entries: (sections.technical || [])
        .map(row => ({ label: normalText(row.label), value: normalText(row.value) }))
        .filter(row => row.label || row.value),
    },
    {
      title: isZh ? '生产配置' : 'PRODUCTION CONFIGURATION', kind: 'pairs',
      entries: (sections.configuration || [])
        .map(row => ({ label: normalText(row.label), value: normalText(row.value) }))
        .filter(row => row.label || row.value),
    },
  ];
  return list.filter(section => section.entries.length);
}

async function buildStageSheet(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, stage: { code: string; name: string }, items: QuoteItem[], quote: Quote) {
  const isZh = quote.language === 'zh-CN';
  sheet.pageSetup = { paperSize: 9, orientation: 'portrait', fitToWidth: 1, fitToHeight: 0, margins: { left: 0.28, right: 0.28, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.15 } };
  sheet.views = [{ showGridLines: false }];
  sheet.columns = [{ width: 17 }, { width: 16 }, { width: 16 }, { width: 14 }, { width: 15 }, { width: 16 }, { width: 17 }, { width: 17 }];
  sectionRow(sheet, 1, 'A', 'H', `${stage.code} · ${stage.name}`.toUpperCase());
  sheet.mergeCells('A2:H2');
  sheet.getCell('A2').value = isZh ? `设备详情 · ${quote.refNo} · 版本 ${String(quote.revision).padStart(3, '0')}` : `EQUIPMENT DETAILS · ${quote.refNo} · REV. ${String(quote.revision).padStart(3, '0')}`;
  styleCell(sheet.getCell('A2'), { font: { name: fontName, size: 9, italic: true, color: { argb: `FF${green}` } }, alignment: { horizontal: 'center' } });
  sheet.getRow(2).height = 18;
  sheet.pageSetup.printTitlesRow = '1:2';

  let row = 4;
  for (const item of items) {
    const titleRow = row;
    sectionRow(sheet, row, 'A', 'H', `${item.item || 'ITEM'} · ${(item.description || 'EQUIPMENT').toUpperCase()}`, green);
    row += 1;

    const stageText = isZh ? `${stage.code} · ${stage.name}` : `${stage.code} · ${stage.name}`.toUpperCase();
    sheet.mergeCells(`A${row}:H${row}`);
    sheet.getCell(`A${row}`).value = stageText;
    styleCell(sheet.getCell(`A${row}`), { font: { name: fontName, bold: true, size: 9, color: { argb: `FF${green}` } }, alignment: { horizontal: 'center' } });
    sheet.getRow(row).height = 17;
    row += 1;

    // Keep the PDF-style information card together: labels on one row, values directly beneath.
    [['A', 'C', isZh ? '型号' : 'MODEL'], ['D', 'D', isZh ? '数量' : 'QUANTITY'], ['E', 'F', isZh ? '功率 单台 / 合计' : 'POWER UNIT / TOTAL'], ['G', 'H', isZh ? `金额 单台 / 合计 (${quote.currency})` : `AMOUNT UNIT / TOTAL (${quote.currency})`]].forEach(([from, to, text]) => {
      sheet.mergeCells(`${from}${row}:${to}${row}`);
      sheet.getCell(`${from}${row}`).value = text;
      styleCell(sheet.getCell(`${from}${row}`), { font: { name: fontName, bold: true, size: 8.5, color: { argb: 'FF536055' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${pale}` } }, alignment: { horizontal: from === 'A' ? 'left' : 'center' } });
    });
    sheet.getRow(row).height = 17;
    row += 1;

    const summaryValues = [
      ['A', 'C', item.model || '/', 'left'],
      ['D', 'D', String(amount(item.qty)), 'center'],
      ['E', 'F', `${amount(item.unitPower)} / ${amount(item.qty) * amount(item.unitPower)} kW`, 'center'],
      ['G', 'H', `${formatQuoteMoney(amount(item.unitPrice), quote.currency)} / ${formatQuoteMoney(amount(item.qty * item.unitPrice), quote.currency)}`, 'center'],
    ] as const;
    summaryValues.forEach(([from, to, value, horizontal]) => {
      sheet.mergeCells(`${from}${row}:${to}${row}`);
      sheet.getCell(`${from}${row}`).value = value;
      styleCell(sheet.getCell(`${from}${row}`), { font: { name: fontName, bold: true, size: 10 }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${pale}` } }, alignment: { horizontal, wrapText: true } });
    });
    sheet.getRow(row).height = 22;
    row += 2;

    const bodyStart = row;
    const sections = itemSections(item, isZh);
    const hasImage = Boolean(item.image?.startsWith('/uploads/'));
    const to = hasImage ? 'F' : 'H';
    let contentHeight = 0;
    for (const section of sections) {
      sheet.mergeCells(`A${row}:${to}${row}`);
      sheet.getCell(`A${row}`).value = section.title;
      styleCell(sheet.getCell(`A${row}`), {
        font: { name: fontName, bold: true, italic: true, size: 9, color: { argb: `FF${green}` } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${pale}` } },
        alignment: { vertical: 'middle' },
        border: { bottom: thinBorder },
      });
      sheet.getRow(row).height = 18;
      contentHeight += 18;
      row += 1;

      if (section.kind === 'list') {
        (section.entries as string[]).forEach((text, index) => {
          sheet.mergeCells(`A${row}:${to}${row}`);
          sheet.getCell(`A${row}`).value = `${index + 1}. ${text}`;
          const lines = estimateLines(text, hasImage ? 78 : 112);
          const height = Math.max(16, lines * 13.2 + 4);
          styleCell(sheet.getCell(`A${row}`), { font: { name: fontName, size: 9.5 }, alignment: { vertical: 'top', wrapText: true }, border: { bottom: thinBorder } });
          sheet.getRow(row).height = height;
          contentHeight += height;
          row += 1;
        });
      } else {
        (section.entries as Array<{ label: string; value: string }>).forEach(pair => {
          sheet.mergeCells(`A${row}:C${row}`);
          sheet.mergeCells(`D${row}:${to}${row}`);
          sheet.getCell(`A${row}`).value = pair.label;
          sheet.getCell(`D${row}`).value = pair.value;
          const lines = Math.max(estimateLines(pair.label, 44), estimateLines(pair.value, hasImage ? 48 : 82));
          const height = Math.max(16, lines * 13.2 + 4);
          styleCell(sheet.getCell(`A${row}`), { font: { name: fontName, size: 9, color: { argb: 'FF17201A' } }, alignment: { vertical: 'top', wrapText: true }, border: { bottom: thinBorder } });
          styleCell(sheet.getCell(`D${row}`), { font: { name: fontName, size: 9.5 }, alignment: { vertical: 'top', wrapText: true }, border: { bottom: thinBorder } });
          sheet.getRow(row).height = height;
          contentHeight += height;
          row += 1;
        });
      }
    }
    if (!sections.length) {
      sheet.mergeCells(`A${row}:${to}${row}`);
      sheet.getCell(`A${row}`).value = isZh ? '未提供技术资料' : 'NO TECHNICAL DETAILS PROVIDED';
      styleCell(sheet.getCell(`A${row}`), { font: { name: fontName, italic: true, size: 9, color: { argb: 'FF7A857C' } }, alignment: { horizontal: 'center' } });
      sheet.getRow(row).height = 22;
      contentHeight += 22;
      row += 1;
    }

    const imageHeightPts = hasImage ? await addQuoteImage(workbook, sheet, item.image, bodyStart, contentHeight || 40) : 0;
    if (imageHeightPts > contentHeight) {
      const reserve = imageHeightPts - contentHeight + 6;
      sheet.mergeCells(`A${row}:${to}${row}`);
      sheet.getRow(row).height = reserve;
      row += 1;
    }
    // A spacer is part of the item block. It ensures a media anchor never touches the next title.
    sheet.getRow(row).height = 10;
    row += 1;
    sheet.getRow(titleRow).addPageBreak();
  }
  sheet.pageSetup.printArea = `A1:H${Math.max(row, 4)}`;
  applyWorkbookFont(sheet);
}

function buildSummary(workbook: ExcelJS.Workbook, q: Quote) {
  const isZh = q.language === 'zh-CN';
  const text = (zh: string, en: string) => isZh ? zh : en;
  const t = totals(q);
  const stages = stageTotals(q);
  const summary = workbook.addWorksheet(text('报价汇总', 'Summary'), { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.32, right: 0.32, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.15 } } });
  summary.views = [{ showGridLines: false }];
  summary.columns = [{ width: 17 }, { width: 34 }, { width: 18 }, { width: 36 }];
  sectionRow(summary, 1, 'A', 'D', isZh ? '设备供应报价方案' : 'BELLAEX EQUIPMENT SUPPLY PROPOSAL');
  summary.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  summary.getCell('A1').font = { name: fontName, bold: true, color: { argb: 'FFFFFFFF' }, size: 16 };
  const infoRows: Array<[string, string | number, string, string | number]> = [
    [text('报价编号', 'Quotation No.'), q.refNo, text('版本号', 'Revision'), String(q.revision).padStart(3, '0')],
    [text('CRM 客户编号', 'CRM Customer ID'), q.crmCustomerId || text('未提供', 'Not provided'), text('日期', 'Date'), q.date],
    [text('客户', 'Customer'), q.customer || text('未提供', 'Not provided'), text('项目', 'Project'), q.project || text('未提供', 'Not provided')],
    [text('客户联系人', 'Customer Contact'), q.contact || '', text('客户邮箱', 'Customer Email'), q.email || ''],
    [text('报价有效期至', 'Valid Until'), q.validUntil || '', text('币种', 'Currency'), q.currency],
    [text('贸易术语', 'Incoterm'), q.incoterm, text('起运港', 'Loading Port'), q.loadingPort || ''],
    [text('目的港', 'Destination Port'), q.destinationPort || text('不适用', 'NOT APPLICABLE'), text('供应商', 'Supplier'), q.supplierName],
    [text('供应商联系人', 'Supplier Contact'), `${q.supplierContact || ''} · ${q.supplierTel || ''}`.replace(/^ · | · $/g, ''), text('供应商邮箱', 'Supplier Email'), q.supplierEmail || ''],
  ];
  for (const values of infoRows) {
    const row = summary.addRow(values);
    row.eachCell((cell, column) => styleCell(cell, { font: { name: fontName, bold: column === 1 || column === 3, size: 10 }, alignment: { horizontal: 'left', wrapText: true }, border: { bottom: thinBorder } }));
    for (const [labelColumn, valueColumn] of [[1, 2], [3, 4]]) {
      const label = normalText(row.getCell(labelColumn).value);
      if (!['Date', 'Valid Until', '日期', '报价有效期至'].includes(label)) continue;
      const parsed = excelDate(row.getCell(valueColumn).value);
      if (parsed) { row.getCell(valueColumn).value = parsed; row.getCell(valueColumn).numFmt = 'yyyy-mm-dd'; }
    }
    row.height = 19;
  }
  const headerRow = summary.addRow([text('项目', 'ITEM'), text('描述', 'DESCRIPTION'), text('功率 (kW)', 'POWER (kW)'), text(`金额 (${q.currency})`, `AMOUNT (${q.currency})`)]);
  tableHeader(headerRow);
  headerRow.height = 21;
  for (const stage of stages) {
    const row = summary.addRow([stage.code, stage.name, stage.power, stage.amount]);
    row.getCell(3).numFmt = power; row.getCell(4).numFmt = excelMoneyFormat(q.currency);
    row.eachCell(cell => { styleCell(cell, { alignment: { vertical: 'middle', wrapText: true }, border: { bottom: thinBorder } }); });
    row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
    row.height = 19;
  }
  const addAmountRow = (label: string, value: number | string, fill?: string) => {
    const row = summary.addRow(['', label, '', value]);
    row.eachCell(cell => styleCell(cell, { font: { name: fontName, bold: Boolean(fill), size: 10, color: fill === deep ? { argb: 'FFFFFFFF' } : { argb: 'FF17201A' } }, fill: fill ? { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${fill}` } } : undefined, border: { bottom: thinBorder }, alignment: { wrapText: true } }));
    row.getCell(4).numFmt = typeof value === 'number' ? excelMoneyFormat(q.currency) : '@';
    row.height = 21;
  };
  addAmountRow(text('出厂价', 'EX-Work Price'), t.exw, yellow);
  addAmountRow(`${text('包装及内陆运费', 'Packing Cost And Inland Freight')} (${q.loadingPort || text('起运港', 'Loading Port')})`, q.includePacking ? t.packing : text('不包含', 'NOT INCLUDED'));
  addAmountRow(`${text('海运费', 'Sea Freight Cost')}${q.destinationPort ? ` (${q.destinationPort})` : ''}`, q.includeFreight ? t.freight : text('不包含', 'NOT INCLUDED'));
  addAmountRow(text('保险费', 'Insurance Cost'), q.includeInsurance ? t.insurance : text('不包含', 'NOT INCLUDED'));
  addAmountRow(text('工程服务', 'Engineering And Service'), q.includeService ? t.service : text('不包含', 'NOT INCLUDED'));
  addAmountRow(`${text('最终价格', 'Final Price')}: ${q.incoterm}${['CFR', 'CIF'].includes(q.incoterm) && q.destinationPort ? ` ${q.destinationPort}` : ''}`, t.total, deep);
  summary.addRow([]);
  const termsTitle = summary.addRow([]);
  sectionRow(summary, termsTitle.number, 'A', 'D', text('商务条款', 'COMMERCIAL TERMS'), green);
  const terms: Array<[string, string]> = [
    [text('付款条件', 'Payment Terms'), q.paymentTerms], [text('交货时间', 'Delivery Time'), q.deliveryTime], [text('价格基础', 'Price Basis'), q.priceBasis],
    [text('有效期', 'Validity'), q.validUntil ? `${text('有效期至', 'Valid until')}: ${q.validUntil}` : ''], [text('收款银行', 'Beneficiary Bank'), q.beneficiaryBank],
    [text('银行地址', 'Bank Address'), q.bankAddress], ['SWIFT Code', q.swiftCode], [text('收款人名称', 'Beneficiary Name'), q.beneficiaryName],
    [text('收款账号', 'Beneficiary A/C No.'), q.beneficiaryAccountNo], [text('备注', 'Note'), q.note],
  ];
  for (const [label, value] of terms.filter(([, content]) => normalText(content))) {
    const row = summary.addRow([label, value]);
    summary.mergeCells(`B${row.number}:D${row.number}`);
    styleCell(row.getCell(1), { font: { name: fontName, bold: true, size: 9.5 }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${pale}` } }, alignment: { vertical: 'top', wrapText: true }, border: { bottom: thinBorder } });
    styleCell(row.getCell(2), { font: { name: fontName, size: 9.5 }, alignment: { vertical: 'top', wrapText: true }, border: { bottom: thinBorder } });
    row.height = Math.max(22, estimateLines(value, 76) * 16 + 8);
  }
  summary.addRow([]);
  const party = summary.addRow([text('供应商', 'SUPPLIER'), '', text('采购方', 'BUYER'), '']);
  summary.mergeCells(`A${party.number}:B${party.number}`);
  summary.mergeCells(`C${party.number}:D${party.number}`);
  ['A', 'C'].forEach(column => styleCell(summary.getCell(`${column}${party.number}`), { font: { name: fontName, bold: true, size: 10, color: { argb: `FF${green}` } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${pale}` } } }));
  const supplier = summary.addRow([q.supplierName, '', q.customer, '']);
  summary.mergeCells(`A${supplier.number}:B${supplier.number}`);
  summary.mergeCells(`C${supplier.number}:D${supplier.number}`);
  ['A', 'C'].forEach(column => styleCell(summary.getCell(`${column}${supplier.number}`), { font: { name: fontName, size: 9.5 }, alignment: { wrapText: false, vertical: 'top' }, border: { bottom: thinBorder } }));
  supplier.height = 22;
  summary.pageSetup.printArea = `A1:D${supplier.number}`;
  summary.pageSetup.printTitlesRow = '1:1';
  applyWorkbookFont(summary);
}

function buildSupplyList(workbook: ExcelJS.Workbook, q: Quote) {
  const isZh = q.language === 'zh-CN';
  const text = (zh: string, en: string) => isZh ? zh : en;
  const items = q.items.filter(item => item.included);
  const supply = workbook.addWorksheet(text('供货清单', 'Supply List'), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.28, right: 0.28, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.15 } } });
  supply.views = [{ showGridLines: false }];
  supply.columns = [{ width: 12 }, { width: 34 }, { width: 20 }, { width: 9 }, { width: 13 }, { width: 13 }, { width: 16 }, { width: 17 }];
  sectionRow(supply, 1, 'A', 'H', isZh ? `供货清单 · ${q.refNo} · 版本 ${String(q.revision).padStart(3, '0')}` : `SUPPLY LIST · ${q.refNo} · REV. ${String(q.revision).padStart(3, '0')}`);
  supply.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ['A', 'B', 'C', 'D'].forEach(column => supply.mergeCells(`${column}3:${column}4`));
  supply.mergeCells('E3:F3'); supply.mergeCells('G3:H3');
  supply.getRow(3).values = [text('项目', 'ITEM'), text('描述', 'DESCRIPTION'), text('型号', 'MODEL'), text('数量', 'QTY'), text('功率 (kW)', 'POWER (kW)'), '', text(`金额 (${q.currency})`, `AMOUNT (${q.currency})`), ''];
  supply.getRow(4).values = ['', '', '', '', text('单台', 'UNIT'), text('合计', 'TOTAL'), text('单价', 'UNIT'), text('合计', 'TOTAL')];
  tableHeader(supply.getRow(3)); tableHeader(supply.getRow(4));
  supply.getRow(3).height = 22; supply.getRow(4).height = 20;
  supply.views = [{ state: 'frozen', ySplit: 4, showGridLines: false }];
  let rowNumber = 5;
  let currentStage = '';
  for (const item of items) {
    const stage = stageFor(item);
    const stageKey = `${stage.code}|${stage.name}`;
    if (stageKey !== currentStage) {
      currentStage = stageKey;
      sectionRow(supply, rowNumber, 'A', 'H', `${stage.code} · ${stage.name}`.toUpperCase());
      rowNumber += 1;
    }
    const row = supply.getRow(rowNumber);
    row.values = [item.item, item.description, item.model || '/', amount(item.qty), amount(item.unitPower), { formula: `D${rowNumber}*E${rowNumber}` }, amount(item.unitPrice), { formula: `D${rowNumber}*G${rowNumber}` }];
    row.eachCell(cell => styleCell(cell, { alignment: { vertical: 'middle', wrapText: true }, border: { bottom: thinBorder } }));
    row.getCell(4).numFmt = '0'; row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' }; [5, 6].forEach(column => row.getCell(column).numFmt = power); [7, 8].forEach(column => row.getCell(column).numFmt = excelMoneyFormat(q.currency));
    row.height = Math.max(20, estimateLines(normalText(item.description), 32) * 14 + 4);
    rowNumber += 1;
  }
  supply.autoFilter = `A4:H${Math.max(4, rowNumber - 1)}`;
  supply.pageSetup.printTitlesRow = '1:4';
  supply.pageSetup.printArea = `A1:H${Math.max(rowNumber - 1, 4)}`;
  applyWorkbookFont(supply);
}

export const GET: APIRoute = async ({ params }) => {
  const q = await getQuoteByToken(params.token!);
  if (!q) return new Response('Not found', { status: 404 });
  if (q.status === 'revoked') return new Response('此报价已撤销', { status: 410 });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'BellaEx Quotation Studio';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  buildSummary(workbook, q);
  buildSupplyList(workbook, q);

  const grouped = new Map<string, { stage: { code: string; name: string }; items: QuoteItem[] }>();
  for (const item of q.items.filter(entry => entry.included)) {
    const stage = stageFor(item);
    const key = `${stage.code}|${stage.name}`;
    const group = grouped.get(key) || { stage, items: [] };
    group.items.push(item);
    grouped.set(key, group);
  }
  const usedNames = new Set(['summary', 'supply list', '报价汇总', '供货清单']);
  for (const { stage, items } of grouped.values()) {
    const base = `${q.language === 'zh-CN' ? '设备详情' : 'Details'} - ${stage.code}`.trim();
    const withName = stage.name ? `${base} ${stage.name}` : base;
    const name = safeSheetName(withName.length <= 31 ? withName : base, usedNames);
    await buildStageSheet(workbook, workbook.addWorksheet(name), stage, items, q);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const fileName = quotationFileName(q, 'xlsx');
  return new Response(buffer as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
};
