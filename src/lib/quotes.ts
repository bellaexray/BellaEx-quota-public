import crypto from 'node:crypto';
import { defaultCompanyProfileForBrand, getCompanyProfile } from './company';
import { getLibrary, recordCatalogUsage } from './catalog';
import { normalizeQuoteCurrency, type QuoteCurrency } from './currency';
import { readJsonFile, writeJsonFile } from './data-store';
import { dataPath } from './data-paths';

export type Incoterm = 'EXW' | 'FOB' | 'CFR' | 'CIF';
export type QuoteBrand = 'bellaex' | 'gaochang';
export type QuoteLanguage = 'en-US' | 'zh-CN';
export type QuoteItem = {
  group: 'standard' | 'optional'; stageCode?: string; stageName?: string; item: string;
  description: string; model: string; qty: number; unitPower?: number; totalPower?: number;
  unitPrice: number; included: boolean; remarks: string; image?: string;
  sourceCatalogId?: string; sourceProjectId?: string; sourceItemCode?: string;
  specs: { label: string; value: string }[];
  sections?: { features?: string[]; consist?: string[]; technical?: { label: string; value: string }[]; configuration?: { label: string; value: string }[] };
  baseUnitPrice?: number; basePriceCurrency?: 'USD' | 'CNY'; internalFxRate?: number; configurationSelections?: { groupId: string; key: string; nameEn: string; nameZh: string; adjustment: { type: 'amount'; value: number; currency: 'USD' | 'CNY' } }[]; priceOverrideReason?: string;
};
export type Quote = {
  id: string; token: string; refNo: string; revision: number; crmCustomerId: string;
  brand: QuoteBrand; language: QuoteLanguage;
  incoterm: Incoterm; loadingPort: string; destinationPort: string;
  status: 'draft' | 'published' | 'accepted' | 'declined' | 'revoked'; showWebCover: boolean;
  customer: string; contact: string; email: string; project: string; currency: QuoteCurrency; date: string; validUntil: string;
  paymentTerms: string; deliveryTime: string; priceBasis: string; note: string;
  supplierName: string; supplierContact: string; supplierTel: string; supplierEmail: string;
  beneficiaryBank: string; bankAddress: string; swiftCode: string; beneficiaryName: string; beneficiaryAccountNo: string;
  brandLogo: string;
  packing: number; freight: number | null; insurance: number | null;
  includePacking: boolean; includeFreight: boolean; includeInsurance: boolean;
  serviceRate: number; servicePeople: number; serviceDays: number; serviceAmount: number | null; includeService: boolean;
  items: QuoteItem[]; internalFxRate: number; createdAt: string; updatedAt: string; lastEditedBy: string;
  response?: { decision: 'accepted' | 'declined'; name: string; note: string; at: string };
};

export class ConcurrentEditError extends Error {
  constructor() { super('此报价已被其他人修改，请刷新后重试'); this.name = 'ConcurrentEditError'; }
}

const file = dataPath('quotes.json');
const number = (value: unknown, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const enabled = (value: unknown) => value === true || value === 'true' || value === 'on' || value === 1;
const quoteBrand = (value: unknown): QuoteBrand => value === 'gaochang' ? 'gaochang' : 'bellaex';
const quoteLanguage = (value: unknown, brand: QuoteBrand): QuoteLanguage => value === 'zh-CN' || brand === 'gaochang' ? 'zh-CN' : 'en-US';
const companyValue = (value: unknown, fallback: string) => value === undefined || value === null ? fallback : String(value);

export function normalizeQuote(raw: any, profile?: ReturnType<typeof defaultCompanyProfileForBrand>): Quote {
  const now = new Date().toISOString(); const q = raw || {};
  const incoterm: Incoterm = ['EXW', 'FOB', 'CFR', 'CIF'].includes(q.incoterm) ? q.incoterm : 'EXW';
  const brand = quoteBrand(q.brand);
  const language = quoteLanguage(q.language, brand);
  const company = profile || defaultCompanyProfileForBrand(brand, language);
  const currency = normalizeQuoteCurrency(q.currency);
  const internalFxRate = number(q.internalFxRate, 7) || 7;
  const items = Array.isArray(q.items) ? q.items.map((item: any) => ({ ...item, group: item.group || 'standard', qty: number(item.qty), unitPower: number(item.unitPower), totalPower: number(item.totalPower, number(item.qty) * number(item.unitPower)), unitPrice: number(item.unitPrice), baseUnitPrice: number(item.baseUnitPrice, number(item.unitPrice)), basePriceCurrency: item.basePriceCurrency === 'CNY' ? 'CNY' : 'USD', internalFxRate: number(item.internalFxRate, internalFxRate) || internalFxRate, configurationSelections: Array.isArray(item.configurationSelections) ? item.configurationSelections.map((selection: any) => ({ ...selection, adjustment: { type: 'amount', value: number(selection.adjustment?.value), currency: selection.adjustment?.currency === 'CNY' ? 'CNY' : 'USD' } })) : [], priceOverrideReason: String(item.priceOverrideReason || ''), included: item.included !== false, specs: item.specs || [], sections: item.sections || {} })) : [];
  return {
    ...q, id: q.id || crypto.randomUUID(), token: q.token || crypto.randomBytes(18).toString('base64url'),
    refNo: q.refNo || 'Legacy quotation', revision: number(q.revision, 1),
    crmCustomerId: q.crmCustomerId || '', brand, language, incoterm, loadingPort: q.loadingPort || 'Dalian Port', destinationPort: q.destinationPort || '',
    status: q.status || 'published', showWebCover: Boolean(q.showWebCover), customer: q.customer || '', contact: q.contact || '', email: q.email || '', project: q.project || '', currency, date: q.date || now.slice(0, 10), validUntil: q.validUntil || '',
    paymentTerms: companyValue(q.paymentTerms, company.paymentTerms), deliveryTime: companyValue(q.deliveryTime, company.deliveryTime), priceBasis: companyValue(q.priceBasis, company.priceBasis), note: companyValue(q.note, company.note),
    supplierName: companyValue(q.supplierName, company.supplierName), supplierContact: companyValue(q.supplierContact, company.supplierContact), supplierTel: companyValue(q.supplierTel, company.supplierTel), supplierEmail: companyValue(q.supplierEmail, company.supplierEmail),
    beneficiaryBank: companyValue(q.beneficiaryBank, company.beneficiaryBank), bankAddress: companyValue(q.bankAddress, company.bankAddress), swiftCode: companyValue(q.swiftCode, company.swiftCode), beneficiaryName: companyValue(q.beneficiaryName, company.beneficiaryName), beneficiaryAccountNo: companyValue(q.beneficiaryAccountNo, company.beneficiaryAccountNo), brandLogo: companyValue(q.brandLogo, company.logo),
    packing: number(q.packing), freight: q.freight == null || q.freight === '' ? null : number(q.freight), insurance: q.insurance == null || q.insurance === '' ? null : number(q.insurance),
    includePacking: enabled(q.includePacking), includeFreight: enabled(q.includeFreight), includeInsurance: enabled(q.includeInsurance),
    serviceRate: number(q.serviceRate), servicePeople: number(q.servicePeople), serviceDays: number(q.serviceDays), serviceAmount: q.serviceAmount == null || q.serviceAmount === '' ? null : number(q.serviceAmount), includeService: enabled(q.includeService),
    items, internalFxRate, createdAt: q.createdAt || now, updatedAt: q.updatedAt || q.createdAt || now, lastEditedBy: q.lastEditedBy || '', response: q.response
  };
}
async function readAll(): Promise<Quote[]> { return (await readJsonFile<unknown[]>(file, [])).map(raw => normalizeQuote(raw)); }
async function writeAll(data: Quote[]) { await writeJsonFile(file, data); }
export async function listQuotes() { return (await readAll()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
export async function getQuoteByToken(token: string) { return (await readAll()).find(q => q.token === token); }
export async function getQuote(id: string) { return (await readAll()).find(q => q.id === id); }
export async function deleteQuote(id: string) { const all = await readAll(); await writeAll(all.filter(q => q.id !== id)); }
export async function cleanupStaleDrafts(days = 30) {
  const all = await readAll(); const cutoff = Date.now() - days * 86400000;
  const stale = all.filter(q => q.status === 'draft' && new Date(q.updatedAt).getTime() < cutoff);
  await writeAll(all.filter(q => !stale.includes(q)));
  return stale.length;
}
export async function nextRefNo(date = new Date()) { const all = await readAll(); const month = `${date.getFullYear().toString().slice(-2)}-${String(date.getMonth() + 1).padStart(2, '0')}`; const sequence = Math.max(0, ...all.map(q => Number(q.refNo?.match(new RegExp(`^QT-${month}-(\\d{4})$`))?.[1] || 0))) + 1; return `QT-${month}-${String(sequence).padStart(4, '0')}`; }

async function assertPublishable(quote: Quote) {
  if (quote.status !== 'published') return;
  const requiredLanguage = quote.brand === 'gaochang' ? 'zh-CN' : quote.language;
  const library = await getLibrary();
  const masters = new Map(library.masters.map(master => [master.id, master]));
  const blocked = quote.items.filter(item => item.included && item.sourceCatalogId).flatMap(item => {
    const master = masters.get(item.sourceCatalogId!);
    if (!master) return [];
    const ready = requiredLanguage === 'zh-CN' ? master.zhStatus === 'reviewed' : master.enStatus === 'reviewed';
    return ready ? [] : [`${item.item || '--'} · ${item.description || master.description || master.nameZh || master.model || '未命名设备'}`];
  });
  if (blocked.length) throw new Error(`目标品牌/语言还有设备资料未审核，不能发布正式报价：\n${blocked.join('\n')}`);
}

export async function saveQuote(input: Partial<Quote> & { expectedUpdatedAt?: string }) {
  const all = await readAll(); const now = new Date().toISOString(); const existing = input.id ? all.find(q => q.id === input.id) : undefined;
  if (existing && input.expectedUpdatedAt && input.expectedUpdatedAt !== existing.updatedAt) throw new ConcurrentEditError();
  const revision = number(input.revision, 1); let requestedRef = input.refNo || existing?.refNo || await nextRefNo();
  const duplicate = !existing && all.some(q => q.refNo === requestedRef && q.revision === revision);
  const isIntentionalRevision = revision > 1 && all.some(q => q.refNo === requestedRef && q.revision === revision - 1);
  if (duplicate && !isIntentionalRevision) requestedRef = await nextRefNo();
  const brand = quoteBrand(input.brand ?? existing?.brand);
  const language = quoteLanguage(input.language ?? existing?.language, brand);
  const profile = await getCompanyProfile(brand, language);
  const quote = normalizeQuote({ ...existing, ...input, brand, brandLogo: input.brandLogo || existing?.brandLogo || profile.logo, id: existing?.id || crypto.randomUUID(), token: existing?.token || crypto.randomBytes(18).toString('base64url'), refNo: requestedRef, revision, status: input.status || existing?.status || 'draft', createdAt: existing?.createdAt || now, updatedAt: now, items: (input.items || existing?.items || []).map(item => ({ ...item, qty: number(item.qty), unitPower: number(item.unitPower), totalPower: number(item.qty) * number(item.unitPower), unitPrice: number(item.unitPrice) })) }, profile);
  await assertPublishable(quote);
  const index = all.findIndex(q => q.id === quote.id); if (index >= 0) all[index] = quote; else all.push(quote); await writeAll(all); if (quote.status === 'published' && existing?.status !== 'published') await recordCatalogUsage(quote.items); return quote;
}

export async function createRevisionDraft(id: string) {
  const source = await getQuote(id); if (!source) throw new Error('Quotation not found');
  if (source.status === 'draft') return source;
  const revisions = (await readAll()).filter(q => q.refNo === source.refNo).map(q => q.revision);
  const revision = Math.max(source.revision, ...revisions) + 1;
  return saveQuote({ ...source, id: undefined, token: undefined, status: 'draft', revision, createdAt: undefined });
}
export async function respond(token: string, decision: 'accepted' | 'declined', name: string, note: string) { const all = await readAll(); const q = all.find(x => x.token === token); if (!q) return; q.response = { decision, name, note, at: new Date().toISOString() }; q.status = decision; await writeAll(all); return q; }
export async function revokeQuote(id: string) { const all = await readAll(); const q = all.find(x => x.id === id); if (!q) throw new Error('Quotation not found'); q.status = 'revoked'; q.updatedAt = new Date().toISOString(); await writeAll(all); return q; }
export async function findNewerRevision(quote: Quote) { const all = await readAll(); return all.filter(q => q.refNo === quote.refNo && q.revision > quote.revision).sort((a, b) => b.revision - a.revision)[0]; }
export async function duplicateQuote(id: string) { const source = await getQuote(id); if (!source) throw new Error('Quotation not found'); return saveQuote({ ...source, id: undefined, token: undefined, refNo: undefined, revision: 1, status: 'draft', createdAt: undefined, updatedAt: undefined, response: undefined }); }
export async function findPreviousRevision(quote: Quote) { const all = await readAll(); return all.filter(q => q.refNo === quote.refNo && q.revision < quote.revision).sort((a, b) => b.revision - a.revision)[0]; }
export function diffQuotes(previous: Quote, next: Quote) {
  const prevItems = new Map(previous.items.map(i => [i.item, i]));
  const nextItems = new Map(next.items.map(i => [i.item, i]));
  const added = [...nextItems.values()].filter(i => !prevItems.has(i.item));
  const removed = [...prevItems.values()].filter(i => !nextItems.has(i.item));
  const changed = [...nextItems.values()].flatMap(i => {
    const before = prevItems.get(i.item);
    if (!before) return [];
    const fields: Array<[string, unknown, unknown]> = [['数量', before.qty, i.qty], ['单价', before.unitPrice, i.unitPrice], ['名称', before.description, i.description], ['型号', before.model, i.model]];
    const diffFields = fields.filter(([, a, b]) => a !== b);
    return diffFields.length ? [{ item: i.item, description: i.description, fields: diffFields }] : [];
  });
  return { added, removed, changed, totalBefore: totals(previous).total, totalAfter: totals(next).total };
}
export function totals(q: Quote) {
  const standard = q.items.filter(i => i.group === 'standard' && i.included).reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const optional = q.items.filter(i => i.group === 'optional' && i.included).reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const exw = standard + optional, packing = q.includePacking ? number(q.packing) : 0, freight = q.includeFreight ? number(q.freight) : 0, insurance = q.includeInsurance ? number(q.insurance) : 0;
  const fob = exw + packing, cfr = fob + freight, cif = cfr + insurance, service = q.serviceAmount ?? number(q.serviceRate) * number(q.servicePeople) * number(q.serviceDays);
  const base = q.incoterm === 'FOB' ? fob : q.incoterm === 'CFR' ? cfr : q.incoterm === 'CIF' ? cif : exw;
  return { standard, optional, exw, packing, freight, insurance, fob, foB: fob, cfr, cif, service, total: base + (q.includeService ? service : 0) };
}
export function stageTotals(q: Quote) { const map = new Map<string, { code: string; name: string; power: number; amount: number }>(); for (const i of q.items.filter(item => item.included)) { const code = i.stageCode?.trim() || (i.group === 'optional' ? 'O' : 'S'); const name = i.stageName?.trim() || (i.group === 'optional' ? 'Optional Equipment' : 'Standard Equipment'); const key = `${code}|${name}`; const row = map.get(key) || { code, name, power: 0, amount: 0 }; row.amount += i.qty * i.unitPrice; row.power += number(i.qty) * number(i.unitPower); map.set(key, row); } return [...map.values()]; }
