import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import type { Quote, QuoteItem } from './quotes';
import { readJsonFile, writeJsonFile } from './data-store';
import { dataDir, dataPath } from './data-paths';

export type DetailSections = NonNullable<QuoteItem['sections']>;
export type ReviewStatus = 'pending' | 'approved' | 'project-only' | 'ignored';
export type LanguageReviewStatus = 'missing' | 'ai-draft' | 'reviewed';
export type VariableParameter = { key: string; labelEn: string; labelZh: string; unit?: string; required?: boolean };
export type ConfigurationProfile = { id: string; nameEn: string; nameZh: string; descriptionEn?: string; descriptionZh?: string; priceDelta?: number };
export type InternalCurrency = 'USD' | 'CNY';
export type CatalogAuditEntry = { id: string; at: string; action: string; actor?: string; detail?: string; fields?: string[]; source?: string };
export type AiDraftRecord = { id: string; at: string; provider: string; model?: string; task: string; promptVersion: string; inputSource: string; validationErrors: string[]; notes: string[] };
export type ParameterDictionaryEntry = { key: string; family: string; labelEn: string; labelZh: string; unit?: string; valueType: 'text' | 'number' | 'enum'; required?: boolean; aliases?: string[]; options?: string[] };
export type PriceEvidence = { id: string; equipmentId: string; customer?: string; region?: string; currency: string; incoterm?: string; amount: number; date: string; sourceRef: string; confidence: number; note?: string };
export type EquipmentPriceReference = { equipmentId: string; evidence: PriceEvidence[]; status: 'no-evidence' | 'available' };
export type CatalogSettings = { operatorName: string };
export type SolutionTemplateItem = { equipmentId: string; qty: number; stageCode?: string; stageName?: string; remarks?: string; included?: boolean };
export type SolutionStatus = 'draft' | 'ready' | 'archived';
export type SolutionTemplate = { id: string; name: string; description: string; brand?: 'bellaex' | 'gaochang'; language?: 'zh-CN' | 'en-US'; items: SolutionTemplateItem[]; active: boolean; status: SolutionStatus; sourceBatchId?: string; version: number; createdAt: string; updatedAt: string; createdBy: string; updatedBy: string; source?: string };
export type ResolvedSolutionTemplate = SolutionTemplate & { resolvedItems: Array<SolutionTemplateItem & { equipment?: MasterEquipment }>; quoteReady: boolean };
export type MasterEquipment = Omit<QuoteItem, 'item' | 'qty' | 'unitPrice' | 'included' | 'totalPower'> & {
  id: string; active: boolean; createdAt: string; updatedAt: string; referenceUnitPrice: number; referencePriceCurrency: InternalCurrency; catalogVersion: number;
  source?: string; sourceProjectId?: string;
  nameZh: string; aliases: string[]; family: string; sectionsZh: DetailSections;
  reviewStatus: ReviewStatus; reviewIssues: string[]; reviewedAt?: string; reviewedBy?: string;
  zhStatus: LanguageReviewStatus; enStatus: LanguageReviewStatus; zhReviewedAt?: string; zhReviewedBy?: string; enReviewedAt?: string; enReviewedBy?: string;
  aiDraftAt?: string; aiDraftProvider?: string; aiDraftNotes?: string[];
  aiDrafts: AiDraftRecord[]; auditLog: CatalogAuditEntry[];
  variableParameters: VariableParameter[]; configurationProfiles: ConfigurationProfile[];
  sourceBatchId?: string;
  sourcePriority?: 'etsun' | 'product-library' | 'manual'; sources: string[];
  createdBy: string; updatedBy: string; usageCount: number; lastUsedAt?: string; origin: 'product-import' | 'benchmark' | 'quotation' | 'manual';
};
export type ProjectEquipment = Omit<QuoteItem, 'item' | 'qty' | 'unitPrice' | 'included' | 'totalPower'> & {
  id: string; itemCode: string; defaultQty: number; masterId?: string; projectReferenceUnitPrice: number; mappingStatus: 'matched' | 'new' | 'ambiguous' | 'unmatched';
};
export type ReferenceProject = { id: string; name: string; sourceFile: string; notes: string; createdAt: string; updatedAt: string; items: ProjectEquipment[]; warnings: string[] };
type Library = { schemaVersion: number; masters: MasterEquipment[]; projects: ReferenceProject[]; parameterDictionary: ParameterDictionaryEntry[]; solutions: SolutionTemplate[]; settings: CatalogSettings };
export const defaultEquipmentFamilies = ['轧胚机', '破碎机', '燕麦压片机', '输送设备', '清理设备'];
const libraryFile = dataPath('library.json');
const legacyFile = dataPath('catalog.json');
const now = () => new Date().toISOString();
export const norm = (x: unknown) => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const isItem = (x: unknown) => /^[a-z]{1,3}\d+(?:-\d+)?$/i.test(String(x ?? '').trim());

async function readLibrary(): Promise<Library> {
  try {
    const raw = await readJsonFile<Partial<Library>>(libraryFile, {});
    return { schemaVersion: 3, masters: (raw.masters ?? []).map(master => normalizeMaster(master)), projects: raw.projects ?? [], parameterDictionary: raw.parameterDictionary ?? [], solutions: raw.solutions ?? [], settings: { operatorName: raw.settings?.operatorName || '本机资料负责人' } };
  } catch {}
  try {
    const legacy: any[] = JSON.parse(await fs.readFile(legacyFile, 'utf8'));
    const stamp = now();
    return { schemaVersion: 3, masters: legacy.map(x => normalizeMaster({ ...x, id: x.id || crypto.randomUUID(), active: x.active !== false, createdAt: x.createdAt || stamp, updatedAt: stamp, referenceUnitPrice: Number(x.referenceUnitPrice || 0) })), projects: [], parameterDictionary: [], solutions: [], settings: { operatorName: '本机资料负责人' } };
  } catch { return { schemaVersion: 3, masters: [], projects: [], parameterDictionary: [], solutions: [], settings: { operatorName: '本机资料负责人' } }; }
}
async function writeLibrary(value: Library) { await writeJsonFile(libraryFile, value); }
export async function getLibrary() { return readLibrary(); }
export async function getCatalogSettings() { return (await readLibrary()).settings; }
export async function saveCatalogSettings(input: Partial<CatalogSettings>) { const library = await readLibrary(); library.settings = { operatorName: String(input.operatorName || '').trim() || '本机资料负责人' }; await writeLibrary(library); return library.settings; }
const operatorName = (library: Library) => library.settings.operatorName || '本机资料负责人';
export async function listParameterDictionary(family?: string) {
  const entries = (await readLibrary()).parameterDictionary;
  return family ? entries.filter(entry => entry.family === family) : entries;
}
export async function saveParameterDictionary(entries: ParameterDictionaryEntry[]) {
  const library = await readLibrary();
  library.parameterDictionary = entries.map(entry => ({ ...entry, key: norm(entry.key), aliases: entry.aliases || [] }));
  await writeLibrary(library);
  return library.parameterDictionary;
}
export async function getEquipmentPriceReference(equipmentId: string): Promise<EquipmentPriceReference> {
  // The contract-mining pipeline is intentionally not enabled yet. This stable response
  // lets the quote UI integrate later without treating a catalogue price as a sale price.
  return { equipmentId, evidence: [], status: 'no-evidence' };
}
export async function listCatalog(options: { includePending?: boolean; language?: 'zh-CN' | 'en-US' } = {}) {
  const masters = (await readLibrary()).masters;
  return masters.filter(x => {
    if (options.includePending) return x.reviewStatus !== 'ignored';
    const languageReady = options.language === 'zh-CN' ? x.zhStatus === 'reviewed' : options.language === 'en-US' ? x.enStatus === 'reviewed' : true;
    return x.active !== false && x.reviewStatus === 'approved' && languageReady;
  }).sort((a, b) => a.description.localeCompare(b.description));
}
const isSolutionQuoteReady = (solution: SolutionTemplate, items: Array<SolutionTemplateItem & { equipment?: MasterEquipment }>, language?: 'zh-CN' | 'en-US') => {
  const targetLanguage = language || solution.language;
  return solution.status !== 'archived' && items.length === solution.items.length && items.every(item => item.equipment && item.equipment.reviewStatus === 'approved' && (!targetLanguage || (targetLanguage === 'zh-CN' ? item.equipment.zhStatus === 'reviewed' : item.equipment.enStatus === 'reviewed')));
};
export async function listSolutionTemplates(options: { language?: 'zh-CN' | 'en-US'; brand?: 'bellaex' | 'gaochang'; includeInactive?: boolean } = {}): Promise<ResolvedSolutionTemplate[]> {
  const library = await readLibrary(); const byId = new Map(library.masters.map(master => [master.id, master]));
  const normalizedSolutions: SolutionTemplate[] = library.solutions.map(raw => ({ ...raw, status: raw.status || (raw.active === false ? 'archived' : 'ready') } as SolutionTemplate));
  return normalizedSolutions.filter(solution => (options.includeInactive || solution.active) && (!options.language || !solution.language || solution.language === options.language) && (!options.brand || !solution.brand || solution.brand === options.brand)).map(solution => {
    const resolvedItems = solution.items.map(item => ({ ...item, equipment: byId.get(item.equipmentId) })).filter(item => item.equipment);
    const quoteReady = isSolutionQuoteReady(solution, resolvedItems, options.language);
    const status: SolutionStatus = quoteReady && solution.status !== 'archived' ? 'ready' : solution.status === 'archived' ? 'archived' : 'draft';
    return { ...solution, status, resolvedItems, quoteReady };
  }).filter(solution => options.includeInactive || solution.quoteReady).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}
export async function saveSolutionTemplate(input: Partial<SolutionTemplate>) {
  const library = await readLibrary(); const index = input.id ? library.solutions.findIndex(solution => solution.id === input.id) : -1; const existing = index >= 0 ? library.solutions[index] : undefined; const stamp = now(); const actor = operatorName(library);
  const items = (input.items || existing?.items || []).map(item => ({ equipmentId: String(item.equipmentId || ''), qty: Math.max(1, Number(item.qty || 1)), stageCode: String(item.stageCode || ''), stageName: String(item.stageName || ''), remarks: String(item.remarks || ''), included: item.included !== false })).filter(item => item.equipmentId);
  if (!String(input.name ?? existing?.name ?? '').trim()) throw new Error('请填写方案名称');
  if (!items.length) throw new Error('方案至少需要一台设备');
  const status: SolutionStatus = input.status ?? existing?.status ?? ((input.active ?? existing?.active ?? true) ? 'draft' : 'archived');
  const solution: SolutionTemplate = { id: existing?.id || crypto.randomUUID(), name: String(input.name ?? existing?.name).trim(), description: String(input.description ?? existing?.description ?? '').trim(), brand: input.brand ?? existing?.brand, language: input.language ?? existing?.language, items, active: status !== 'archived', status, sourceBatchId: input.sourceBatchId ?? existing?.sourceBatchId, version: existing ? existing.version + 1 : 1, createdAt: existing?.createdAt || stamp, updatedAt: stamp, createdBy: existing?.createdBy || actor, updatedBy: actor, source: input.source ?? existing?.source };
  if (index >= 0) library.solutions[index] = solution; else library.solutions.push(solution); await writeLibrary(library); return solution;
}
export async function deleteSolutionTemplate(id: string) { const library = await readLibrary(); library.solutions = library.solutions.filter(solution => solution.id !== id); await writeLibrary(library); }
export async function listProjects() { return (await readLibrary()).projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
export async function getProject(id: string) { return (await readLibrary()).projects.find(x => x.id === id); }

function issueList(master: Partial<MasterEquipment>) {
  const issues: string[] = [];
  if (!String(master.description || '').trim()) issues.push('缺英文名称');
  if (!String(master.nameZh || '').trim()) issues.push('缺中文名称');
  if (!String(master.model || '').trim()) issues.push('缺型号');
  if (!master.sections?.features?.length && !master.sections?.technical?.length) issues.push('缺英文技术资料');
  if (!master.sectionsZh?.features?.length && !master.sectionsZh?.technical?.length) issues.push('缺中文技术资料');
  const hasBlankPair = (sections: DetailSections | undefined) => Object.values(sections || {}).some(rows => Array.isArray(rows) && rows.some(row => typeof row === 'object' && row && !String((row as { value?: unknown }).value || '').trim()));
  if (hasBlankPair(master.sections)) issues.push('英文参数存在空值');
  if (hasBlankPair(master.sectionsZh)) issues.push('中文参数存在空值');
  if (/[�]/.test(`${master.description || ''} ${master.model || ''} ${master.nameZh || ''}`)) issues.push('存在乱码');
  return issues;
}
const hasEnglishContent = (master: Partial<MasterEquipment>) => Boolean(String(master.description || '').trim() || master.sections?.features?.length || master.sections?.technical?.length);
const hasChineseContent = (master: Partial<MasterEquipment>) => Boolean(String(master.nameZh || '').trim() || master.sectionsZh?.features?.length || master.sectionsZh?.technical?.length);
const languageStatus = (input: Partial<MasterEquipment>, language: 'zh' | 'en'): LanguageReviewStatus => {
  const explicit = language === 'zh' ? input.zhStatus : input.enStatus;
  if (explicit === 'missing' || explicit === 'ai-draft' || explicit === 'reviewed') return explicit;
  const hasContent = language === 'zh' ? hasChineseContent(input) : hasEnglishContent(input);
  if (!hasContent) return 'missing';
  return input.reviewStatus === 'approved' ? 'reviewed' : 'ai-draft';
};
function normalizeMaster(input: Partial<MasterEquipment>): MasterEquipment {
  const stamp = now();
  const status: ReviewStatus = input.reviewStatus || (input.active === false ? 'project-only' : 'approved');
  const zhStatus = languageStatus({ ...input, reviewStatus: status }, 'zh');
  const enStatus = languageStatus({ ...input, reviewStatus: status }, 'en');
  return {
    id: input.id || crypto.randomUUID(), active: input.active !== false && status === 'approved', createdAt: input.createdAt || stamp, updatedAt: input.updatedAt || stamp, catalogVersion: Number(input.catalogVersion || 1),
    group: input.group || 'standard', stageCode: input.stageCode || '', stageName: input.stageName || '', description: String(input.description || '').trim(), model: String(input.model || '').trim(), unitPower: Number(input.unitPower || 0), remarks: input.remarks || '', image: input.image || '', specs: input.specs || [], sections: input.sections || {}, referenceUnitPrice: Number(input.referenceUnitPrice || 0), referencePriceCurrency: input.referencePriceCurrency === 'CNY' ? 'CNY' : 'USD', source: input.source, sourceProjectId: input.sourceProjectId,
    nameZh: input.nameZh || '', aliases: input.aliases || [], family: input.family || '', sectionsZh: input.sectionsZh || {}, reviewStatus: status, reviewIssues: input.reviewIssues || issueList(input), reviewedAt: input.reviewedAt, reviewedBy: input.reviewedBy, variableParameters: input.variableParameters || [], configurationProfiles: input.configurationProfiles || [], sourceBatchId: input.sourceBatchId, sourcePriority: input.sourcePriority, sources: input.sources || (input.source ? [input.source] : []), createdBy: input.createdBy || '本机资料负责人', updatedBy: input.updatedBy || input.createdBy || '本机资料负责人', usageCount: Number(input.usageCount || 0), lastUsedAt: input.lastUsedAt, origin: input.origin || (input.sourcePriority === 'product-library' ? 'product-import' : input.source?.startsWith('Quotation') ? 'quotation' : 'manual'),
    zhStatus, enStatus, zhReviewedAt: input.zhReviewedAt, zhReviewedBy: input.zhReviewedBy, enReviewedAt: input.enReviewedAt, enReviewedBy: input.enReviewedBy, aiDraftAt: input.aiDraftAt, aiDraftProvider: input.aiDraftProvider, aiDraftNotes: input.aiDraftNotes || [], aiDrafts: input.aiDrafts || [], auditLog: input.auditLog || [],
  };
}
function masterRow(input: Partial<MasterEquipment>, existing?: MasterEquipment): MasterEquipment {
  const stamp = now();
  const merged = normalizeMaster({ ...existing, ...input, id: existing?.id || input.id || crypto.randomUUID(), createdAt: existing?.createdAt || input.createdAt || stamp, updatedAt: stamp,
    group: input.group || existing?.group || 'standard', stageCode: input.stageCode ?? existing?.stageCode ?? '', stageName: input.stageName ?? existing?.stageName ?? '', description: input.description ?? existing?.description ?? '', model: input.model ?? existing?.model ?? '', unitPower: Number(input.unitPower ?? existing?.unitPower ?? 0), remarks: input.remarks ?? existing?.remarks ?? '', image: input.image ?? existing?.image ?? '', specs: input.specs ?? existing?.specs ?? [], sections: input.sections ?? existing?.sections ?? {}, referenceUnitPrice: Number(input.referenceUnitPrice ?? existing?.referenceUnitPrice ?? 0), referencePriceCurrency: input.referencePriceCurrency ?? existing?.referencePriceCurrency ?? 'USD', source: input.source ?? existing?.source, sourceProjectId: input.sourceProjectId ?? existing?.sourceProjectId,
    nameZh: input.nameZh ?? existing?.nameZh ?? '', aliases: input.aliases ?? existing?.aliases ?? [], family: input.family ?? existing?.family ?? '', sectionsZh: input.sectionsZh ?? existing?.sectionsZh ?? {}, reviewStatus: input.reviewStatus ?? existing?.reviewStatus ?? 'approved', reviewedAt: input.reviewedAt ?? existing?.reviewedAt, reviewedBy: input.reviewedBy ?? existing?.reviewedBy, variableParameters: input.variableParameters ?? existing?.variableParameters ?? [], configurationProfiles: input.configurationProfiles ?? existing?.configurationProfiles ?? [], sourceBatchId: input.sourceBatchId ?? existing?.sourceBatchId, sourcePriority: input.sourcePriority ?? existing?.sourcePriority, sources: [...new Set([...(existing?.sources || []), ...(input.sources || []), ...(input.source ? [input.source] : [])])],
    zhStatus: input.zhStatus ?? existing?.zhStatus, enStatus: input.enStatus ?? existing?.enStatus, zhReviewedAt: input.zhReviewedAt ?? existing?.zhReviewedAt, zhReviewedBy: input.zhReviewedBy ?? existing?.zhReviewedBy, enReviewedAt: input.enReviewedAt ?? existing?.enReviewedAt, enReviewedBy: input.enReviewedBy ?? existing?.enReviewedBy, aiDraftAt: input.aiDraftAt ?? existing?.aiDraftAt, aiDraftProvider: input.aiDraftProvider ?? existing?.aiDraftProvider, aiDraftNotes: input.aiDraftNotes ?? existing?.aiDraftNotes, createdBy: input.createdBy ?? existing?.createdBy, updatedBy: input.updatedBy ?? existing?.updatedBy, usageCount: input.usageCount ?? existing?.usageCount, lastUsedAt: input.lastUsedAt ?? existing?.lastUsedAt, origin: input.origin ?? existing?.origin,
  });
  merged.active = merged.reviewStatus === 'approved' && input.active !== false && (merged.zhStatus === 'reviewed' || merged.enStatus === 'reviewed');
  merged.catalogVersion = existing ? existing.catalogVersion + 1 : 1;
  merged.reviewIssues = issueList(merged);
  return merged;
}
export type CatalogSaveInput = Partial<MasterEquipment> & { expectedCatalogVersion?: number; audit?: Omit<CatalogAuditEntry, 'id' | 'at'>; aiDraft?: Omit<AiDraftRecord, 'id' | 'at'> };
export async function saveCatalog(items: CatalogSaveInput[]) {
  const library = await readLibrary();
  for (const input of items) {
    const index = input.id ? library.masters.findIndex(x => x.id === input.id) : -1;
    const existing = index >= 0 ? library.masters[index] : undefined;
    if (existing && input.expectedCatalogVersion != null && Number(input.expectedCatalogVersion) !== existing.catalogVersion) throw new Error('设备资料已被其他人修改，请刷新后再保存');
    const row = masterRow({ ...input, createdBy: existing?.createdBy || operatorName(library), updatedBy: operatorName(library) }, existing);
    if (input.aiDraft) row.aiDrafts = [...row.aiDrafts, { id: crypto.randomUUID(), at: now(), ...input.aiDraft }];
    row.auditLog = [...row.auditLog, { id: crypto.randomUUID(), at: now(), action: input.audit?.action || (existing ? 'updated' : 'created'), actor: operatorName(library), detail: input.audit?.detail, fields: input.audit?.fields, source: input.audit?.source }].slice(-200);
    if (index >= 0) library.masters[index] = row; else library.masters.push(row);
  }
  await writeLibrary(library); return library.masters;
}
export async function deleteMaster(id: string) { const library = await readLibrary(); library.masters = library.masters.filter(x => x.id !== id); await writeLibrary(library); }
export async function deleteProject(id: string) { const library = await readLibrary(); library.projects = library.projects.filter(x => x.id !== id); await writeLibrary(library); }
export async function recordCatalogUsage(items: Array<Pick<QuoteItem, 'sourceCatalogId'>>) {
  const ids = new Set(items.map(item => item.sourceCatalogId).filter(Boolean)); if (!ids.size) return;
  const library = await readLibrary(); const stamp = now(); let changed = false;
  for (const master of library.masters) if (ids.has(master.id)) { master.usageCount += 1; master.lastUsedAt = stamp; master.updatedBy = operatorName(library); master.auditLog = [...master.auditLog, { id: crypto.randomUUID(), at: stamp, action: 'used-in-quotation', actor: operatorName(library) }].slice(-200); changed = true; }
  if (changed) await writeLibrary(library);
}

export async function reviewMaster(id: string, action: 'approve' | 'project-only' | 'ignore', reviewedBy = '') {
  const library = await readLibrary(); const master = library.masters.find(x => x.id === id);
  if (!master) throw new Error('Equipment template not found');
  const actor = reviewedBy || operatorName(library);
  master.reviewStatus = action === 'approve' ? 'approved' : action === 'project-only' ? 'project-only' : 'ignored';
  if (action === 'approve') {
    if (hasChineseContent(master) && master.zhStatus !== 'reviewed') master.zhStatus = 'reviewed';
    if (hasEnglishContent(master) && master.enStatus !== 'reviewed') master.enStatus = 'reviewed';
  }
  master.active = master.reviewStatus === 'approved' && (master.zhStatus === 'reviewed' || master.enStatus === 'reviewed'); master.reviewedAt = now(); master.reviewedBy = actor; master.updatedBy = actor; master.updatedAt = master.reviewedAt; master.catalogVersion += 1;
  master.auditLog = [...master.auditLog, { id: crypto.randomUUID(), at: master.updatedAt, action: `review:${action}`, actor, fields: action === 'approve' ? ['zh', 'en'] : [] }].slice(-200);
  await writeLibrary(library); return master;
}
export async function reviewMasterLanguage(id: string, language: 'zh' | 'en', reviewedBy = '') {
  const library = await readLibrary(); const master = library.masters.find(x => x.id === id);
  if (!master) throw new Error('Equipment template not found');
  const actor = reviewedBy || operatorName(library);
  if (language === 'zh' && !hasChineseContent(master)) throw new Error('中文资料为空，不能审核通过');
  if (language === 'en' && !hasEnglishContent(master)) throw new Error('英文资料为空，不能审核通过');
  const stamp = now();
  if (language === 'zh') { master.zhStatus = 'reviewed'; master.zhReviewedAt = stamp; master.zhReviewedBy = actor; }
  else { master.enStatus = 'reviewed'; master.enReviewedAt = stamp; master.enReviewedBy = actor; }
  master.reviewStatus = 'approved'; master.active = master.zhStatus === 'reviewed' || master.enStatus === 'reviewed'; master.reviewedAt = stamp; master.reviewedBy = actor; master.updatedBy = actor; master.updatedAt = stamp; master.catalogVersion += 1; master.reviewIssues = issueList(master);
  master.auditLog = [...master.auditLog, { id: crypto.randomUUID(), at: stamp, action: 'review:language', actor, fields: [language] }].slice(-200);
  await writeLibrary(library); return master;
}

export async function acceptAiDraftFields(id: string, languages: Array<'zh' | 'en'>, fields: string[] = [], reviewedBy = '') {
  const library = await readLibrary(); const master = library.masters.find(x => x.id === id);
  if (!master) throw new Error('Equipment template not found');
  const actor = reviewedBy || operatorName(library);
  const stamp = now();
  for (const language of languages) {
    if (language === 'zh') {
      if (!hasChineseContent(master)) throw new Error('中文资料为空，不能审核通过');
      master.zhStatus = 'reviewed'; master.zhReviewedAt = stamp; master.zhReviewedBy = actor;
    } else {
      if (!hasEnglishContent(master)) throw new Error('英文资料为空，不能审核通过');
      master.enStatus = 'reviewed'; master.enReviewedAt = stamp; master.enReviewedBy = actor;
    }
  }
  master.reviewStatus = 'approved'; master.active = master.zhStatus === 'reviewed' || master.enStatus === 'reviewed'; master.reviewedAt = stamp; master.reviewedBy = actor; master.updatedBy = actor; master.updatedAt = stamp; master.catalogVersion += 1; master.reviewIssues = issueList(master);
  master.auditLog = [...master.auditLog, { id: crypto.randomUUID(), at: stamp, action: 'review:ai-draft-fields', actor, fields }].slice(-200);
  await writeLibrary(library); return master;
}

function choosePreferred(existing: MasterEquipment, candidate: MasterEquipment) {
  const candidateWins = candidate.sourcePriority === 'etsun' && existing.sourcePriority !== 'etsun';
  const fill = <T>(current: T, incoming: T) => candidateWins ? incoming || current : current || incoming;
  return masterRow({
    description: fill(existing.description, candidate.description), model: fill(existing.model, candidate.model), nameZh: fill(existing.nameZh, candidate.nameZh),
    stageCode: fill(existing.stageCode, candidate.stageCode), stageName: fill(existing.stageName, candidate.stageName), unitPower: candidateWins ? (candidate.unitPower || existing.unitPower) : (existing.unitPower || candidate.unitPower),
    remarks: fill(existing.remarks, candidate.remarks), image: fill(existing.image, candidate.image), specs: candidateWins ? (candidate.specs.length ? candidate.specs : existing.specs) : (existing.specs.length ? existing.specs : candidate.specs),
    sections: candidateWins ? (Object.keys(candidate.sections || {}).length ? candidate.sections : existing.sections) : (Object.keys(existing.sections || {}).length ? existing.sections : candidate.sections),
    sectionsZh: Object.keys(existing.sectionsZh).length ? existing.sectionsZh : candidate.sectionsZh, family: fill(existing.family, candidate.family), aliases: [...new Set([...existing.aliases, ...candidate.aliases, candidate.description, candidate.nameZh].filter(Boolean))],
    variableParameters: existing.variableParameters.length ? existing.variableParameters : candidate.variableParameters, configurationProfiles: existing.configurationProfiles.length ? existing.configurationProfiles : candidate.configurationProfiles,
    reviewStatus: 'pending', sourcePriority: candidateWins ? candidate.sourcePriority : existing.sourcePriority, sources: [...new Set([...existing.sources, ...candidate.sources])],
  }, existing);
}

export async function mergeMasterCandidate(candidateId: string, targetId: string, reviewedBy = '') {
  const library = await readLibrary(); const candidateIndex = library.masters.findIndex(x => x.id === candidateId); const targetIndex = library.masters.findIndex(x => x.id === targetId);
  if (candidateIndex < 0 || targetIndex < 0 || candidateIndex === targetIndex) throw new Error('Invalid equipment merge target');
  const merged = choosePreferred(library.masters[targetIndex], library.masters[candidateIndex]); merged.reviewedAt = now(); merged.reviewedBy = reviewedBy;
  library.masters[targetIndex] = merged; library.masters.splice(candidateIndex, 1);
  for (const project of library.projects) for (const item of project.items) if (item.masterId === candidateId) item.masterId = targetId;
  await writeLibrary(library); return merged;
}
export function createProjectFromQuote(quote: Quote): Partial<ReferenceProject> {
  return {
    name: `${quote.refNo} · ${quote.customer || 'Untitled'}`,
    sourceFile: `Quote ${quote.refNo} Rev.${quote.revision}`,
    items: quote.items.map((item): ProjectEquipment => ({
      id: crypto.randomUUID(), itemCode: item.item, defaultQty: item.qty, masterId: undefined,
      projectReferenceUnitPrice: item.unitPrice, mappingStatus: 'unmatched',
      group: item.group, stageCode: item.stageCode, stageName: item.stageName, description: item.description,
      model: item.model, unitPower: item.unitPower, remarks: item.remarks, image: item.image,
      specs: item.specs, sections: item.sections,
    })),
  };
}
export async function saveProject(input: Partial<ReferenceProject>, selectedCodes?: string[]) {
  const library = await readLibrary(); const index = input.id ? library.projects.findIndex(x => x.id === input.id) : -1; const stamp = now();
  const project: ReferenceProject = { id: index >= 0 ? library.projects[index].id : input.id || crypto.randomUUID(), name: input.name || (input.sourceFile || 'Imported project').replace(/\.[^.]+$/, ''), sourceFile: input.sourceFile || '', notes: input.notes || '', createdAt: index >= 0 ? library.projects[index].createdAt : stamp, updatedAt: stamp, warnings: input.warnings || [], items: (input.items || []).filter(x => !selectedCodes || selectedCodes.includes(x.itemCode)).map(x => ({ ...x, id: x.id || crypto.randomUUID() })) };
  for (const item of project.items) {
    const same = library.masters.filter(m => norm(m.description) === norm(item.description) && (item.model ? norm(m.model) === norm(item.model) : true));
    if (same.length === 1) { item.masterId = same[0].id; item.mappingStatus = 'matched'; }
    else if (same.length > 1) item.mappingStatus = 'ambiguous';
    else {
      const isEtsun = /etsun/i.test(`${project.name} ${project.sourceFile}`);
      const master = masterRow({ ...item, source: project.name, sourceProjectId: project.id, referenceUnitPrice: 0, reviewStatus: 'pending', sourcePriority: isEtsun ? 'etsun' : 'manual', sources: [project.name], aliases: [item.description].filter(Boolean) });
      library.masters.push(master); item.masterId = master.id; item.mappingStatus = 'new';
    }
  }
  if (index >= 0) library.projects[index] = project; else library.projects.push(project); await writeLibrary(library); return project;
}
export async function updateProjectEquipment(projectId: string, itemCode: string, patch: Partial<ProjectEquipment>, sync: 'none' | 'project' | 'master' | 'both' = 'none') {
  const library = await readLibrary(); const project = library.projects.find(x => x.id === projectId); if (!project) throw new Error('Reference project not found'); const item = project.items.find(x => x.itemCode === itemCode); if (!item) throw new Error('Project equipment not found'); Object.assign(item, patch); project.updatedAt = now();
  if ((sync === 'master' || sync === 'both') && item.masterId) { const i = library.masters.findIndex(x => x.id === item.masterId); if (i >= 0) library.masters[i] = masterRow({ ...item, referenceUnitPrice: item.projectReferenceUnitPrice }, library.masters[i]); }
  await writeLibrary(library); return item;
}
export async function syncQuoteItem(item: Partial<QuoteItem>, sync: 'project' | 'master' | 'both') {
  const library = await readLibrary(); const patch: Partial<ProjectEquipment> = { description: item.description, model: item.model, stageCode: item.stageCode, stageName: item.stageName, unitPower: Number(item.unitPower || 0), remarks: item.remarks, image: item.image, specs: item.specs, sections: item.sections, projectReferenceUnitPrice: Number(item.unitPrice || 0) };
  if ((sync === 'project' || sync === 'both') && item.sourceProjectId && item.sourceItemCode) { const project = library.projects.find(x => x.id === item.sourceProjectId); const target = project?.items.find(x => x.itemCode === item.sourceItemCode); if (target) Object.assign(target, patch); if (project) project.updatedAt = now(); }
  if (sync === 'master' || sync === 'both') {
    const i = item.sourceCatalogId ? library.masters.findIndex(x => x.id === item.sourceCatalogId) : -1;
    if (i >= 0) library.masters[i] = masterRow({ ...patch, referenceUnitPrice: Number(item.unitPrice || 0) }, library.masters[i]);
    else {
      const same = library.masters.findIndex(x => norm(x.description) === norm(item.description) && norm(x.model) === norm(item.model));
      if (same >= 0) library.masters[same] = masterRow({ ...patch, referenceUnitPrice: Number(item.unitPrice || 0) }, library.masters[same]);
      else if (String(item.description || '').trim()) library.masters.push(masterRow({ ...patch, referenceUnitPrice: Number(item.unitPrice || 0), source: 'Quotation template' }));
    }
  }
  await writeLibrary(library);
}

function rowsOf(wb: XLSX.WorkBook, sheet: string) { return XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sheet], { header: 1, defval: '', raw: false }); }
function findHeader(rows: any[][]) { for (let r = 0; r < Math.min(18, rows.length); r++) { const vals = rows[r].map(norm); const itemColumn = vals.findIndex(x => x === 'item' || /^item\s*(no\.?|number)?$/.test(x)); if (itemColumn >= 0 && vals.some(x => x.includes('description'))) { const cols: Record<string, number> = { item: itemColumn }; vals.forEach((v, c) => { if (v.includes('description') && cols.description == null) cols.description = c; else if (v === 'model' && cols.model == null) cols.model = c; else if ((v.includes("q'ty") || v === 'qty') && cols.qty == null) cols.qty = c; else if (v.includes('power') && cols.power == null) cols.power = c; else if ((v.includes('amount') || v.includes('price')) && cols.price == null) cols.price = c; }); return { row: r, cols }; } } return undefined; }
function numbered(x: unknown) { return /^\d+\s*[.、)]?$/.test(String(x ?? '').trim()); }
function detailValue(rows: any[][], start: number, keyword: RegExp) { for (let r = start + 1; r < Math.min(rows.length, start + 12); r++) { if (isItem(rows[r][0])) break; if (keyword.test(String(rows[r][1] ?? ''))) return String(rows[r][2] ?? rows[r][1] ?? '').trim(); } return ''; }
// Known limitation: only one list sheet is imported. Workbooks with independent pricing
// modules that use their own item-code scheme (e.g. a steel-structure or engineering-service
// sheet with codes like SS01/ENG01 that never appear in the main equipment list) will surface
// as "detail 设备不在清单中" warnings instead of being imported — multi-module import isn't supported yet.
export function parseProjectWorkbook(buffer: ArrayBuffer, source = 'Excel') {
  const wb = XLSX.read(buffer, { type: 'array' }); const candidates = wb.SheetNames.map(name => ({ name, rows: rowsOf(wb, name), header: undefined as ReturnType<typeof findHeader> })); candidates.forEach(x => x.header = findHeader(x.rows));
  const list = candidates.filter(x => x.header).sort((a, b) => ((/^(lis|list|supply)/i.test(b.name) ? 10000 : 0) + b.rows.length) - ((/^(lis|list|supply)/i.test(a.name) ? 10000 : 0) + a.rows.length))[0];
  const warnings: string[] = []; if (!list?.header) return { project: { name: source.replace(/\.[^.]+$/, ''), sourceFile: source, items: [], warnings: ['未找到同时包含 ITEM 和 DESCRIPTION 的设备清单页。'] }, sheets: wb.SheetNames };
  const { cols, row: headerRow } = list.header; const byCode = new Map<string, ProjectEquipment>(); let currentStage = '';
  for (let r = headerRow + 1; r < list.rows.length; r++) { const row = list.rows[r]; const code = String(row[cols.item] ?? '').trim(); const description = String(row[cols.description] ?? '').trim(); if (!code && !description) continue; if (!isItem(code)) { const stageLabel = description || code; if (stageLabel && !/total|subtotal|summary|price/i.test(stageLabel)) currentStage = stageLabel; continue; }
    byCode.set(code, { id: crypto.randomUUID(), itemCode: code, defaultQty: Number(row[cols.qty] || 1), group: 'standard', stageCode: code.match(/^[a-z]+/i)?.[0] || '', stageName: currentStage, description, model: String(row[cols.model] ?? '').trim(), unitPower: Number(row[cols.power] || 0), remarks: '', image: '', specs: [], sections: {}, projectReferenceUnitPrice: Number(String(row[cols.price] || 0).replace(/,/g,'')), mappingStatus: 'unmatched' }); }
  for (const sheet of candidates.filter(x => x.name !== list.name)) { let current: ProjectEquipment | undefined; let section: keyof DetailSections | '' = ''; for (let r = 0; r < sheet.rows.length; r++) { const row = sheet.rows[r]; const code = String(row[0] ?? '').trim(); const text = String(row[1] ?? '').trim(); if (isItem(code)) { current = byCode.get(code); if (!current) { warnings.push(`${sheet.name}: 详情设备 ${code} 不在 ${list.name} 清单中`); section = ''; continue; } if (text) current.description = text; current.model = detailValue(sheet.rows, r, /^model\s*:/i) || current.model; section = ''; continue; } if (!current) continue; if (/^features\s*:/i.test(text)) { section = 'features'; continue; } if (/^consist\s*of\s*:/i.test(text)) { section = 'consist'; continue; } if (/^technical/i.test(text)) { section = 'technical'; continue; } if (/^production configuration/i.test(text)) { section = 'configuration'; continue; } if (numbered(row[0]) && text && section) { const sections = current.sections ||= {}; if (section === 'features' || section === 'consist') ((sections[section] ||= []) as string[]).push(text); else { const parts = text.split(/[:：]/); const pair = parts.length > 1 ? { label: parts.shift()!.trim(), value: parts.join(':').trim() } : { label: '', value: text }; ((sections[section] ||= []) as { label: string; value: string }[]).push(pair); } } } }
  const items = [...byCode.values()]; if (!items.length) warnings.push('设备清单页中未识别到设备编号。'); return { project: { name: source.replace(/\.[^.]+$/, ''), sourceFile: source, items, warnings }, sheets: wb.SheetNames, listSheet: list.name };
}

const cleanListText = (value: unknown) => String(value ?? '').replace(/^(?:(?:\d+\s*[.、)]\s*){1,3})/, '').trim();
const usefulSheetName = (value: string) => !/^(sheet\d*|工作表\d*)$/i.test(value.trim());

type ProductLayout = {
  codeColumn?: number;
  englishColumn: number;
  chineseColumn: number;
  englishValueColumn?: number;
  chineseValueColumn?: number;
  headerRow?: number;
  format: string;
};
type ProductSheetReport = {
  sheet: string;
  status: 'used' | 'skipped';
  format?: string;
  candidates: number;
  confidence?: number;
  reason?: string;
};

const hasChinese = (value: unknown) => /[\u3400-\u9fff]/.test(String(value ?? ''));
const compact = (value: unknown) => norm(value).replace(/[\s_\-()/：:]/g, '');
const isEnglishMarker = (value: unknown) => /^(english|英文|en)$/i.test(String(value ?? '').trim());
const isChineseMarker = (value: unknown) => /^(chinese|中文|zh|cn)$/i.test(String(value ?? '').trim());
const isNameHeading = (value: unknown) => /(description|equipment\s*name|product\s*name|machine\s*name|设备名称|产品名称|名称|描述)/i.test(String(value ?? ''));
const isValueHeading = (value: unknown) => /(^|\s)(qty|quantity|value|参数值|数值|数量)(\s|$)/i.test(String(value ?? ''));

function inferValueColumn(rows: any[][], labelColumn: number, headerValueColumn?: number) {
  if (headerValueColumn != null) return headerValueColumn;
  const scores = new Map<number, number>();
  for (const row of rows.slice(0, Math.min(rows.length, 700))) {
    const label = String(row[labelColumn] ?? '').trim();
    if (!label || (!/[：:]/.test(label) && label.length > 72)) continue;
    for (let column = labelColumn + 1; column <= Math.min(labelColumn + 5, row.length - 1); column++) {
      const value = String(row[column] ?? '').trim();
      if (!value || value === label) continue;
      scores.set(column, (scores.get(column) || 0) + 1);
    }
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? labelColumn + 1;
}

/**
 * Product-library exports vary wildly.  Rather than assuming a fixed column map,
 * locate the English/Chinese blocks first, then use nearby headers when available.
 */
function detectProductLayout(rows: any[][]): ProductLayout | undefined {
  const header = findHeader(rows);
  const scanRows = rows.slice(0, Math.min(20, rows.length));
  let englishMarker = -1; let chineseMarker = -1; let markerRow = -1;
  for (let r = 0; r < scanRows.length; r++) {
    for (let c = 0; c < scanRows[r].length; c++) {
      if (englishMarker < 0 && isEnglishMarker(scanRows[r][c])) englishMarker = c;
      if (chineseMarker < 0 && isChineseMarker(scanRows[r][c])) { chineseMarker = c; markerRow = r; }
    }
  }

  const headingRow = header?.row ?? scanRows.findIndex(row => row.some(isNameHeading));
  const headings = headingRow >= 0 ? rows[headingRow].map(value => String(value ?? '')) : [];
  const descriptionColumn = header?.cols.description ?? headings.findIndex(isNameHeading);
  const englishColumn = descriptionColumn >= 0 ? descriptionColumn : englishMarker >= 0 ? englishMarker + 1 : -1;

  let chineseColumn = -1;
  if (chineseMarker >= 0) {
    chineseColumn = headings.findIndex((value, column) => column > chineseMarker && isNameHeading(value) && hasChinese(value));
    if (chineseColumn < 0) chineseColumn = chineseMarker + 1;
  } else if (headingRow >= 0) {
    chineseColumn = headings.findIndex((value, column) => column > englishColumn && isNameHeading(value) && hasChinese(value));
  }
  if (englishColumn < 0 || chineseColumn < 0 || englishColumn === chineseColumn) return undefined;

  const englishHeadingValueColumn = header?.cols.qty ?? headings.findIndex((value, column) => column > englishColumn && column < chineseColumn && isValueHeading(value));
  const chineseHeadingValueColumn = headings.findIndex((value, column) => column > chineseColumn && isValueHeading(value));
  const englishValueColumn = inferValueColumn(rows, englishColumn, englishHeadingValueColumn >= 0 ? englishHeadingValueColumn : undefined);
  const chineseValueColumn = inferValueColumn(rows, chineseColumn, chineseHeadingValueColumn >= 0 ? chineseHeadingValueColumn : undefined);
  const hasMarkers = englishMarker >= 0 && chineseMarker >= 0;
  return {
    codeColumn: header?.cols.item,
    englishColumn,
    chineseColumn,
    englishValueColumn,
    chineseValueColumn,
    headerRow: headingRow >= 0 ? headingRow : markerRow >= 0 ? markerRow : undefined,
    format: hasMarkers ? '中英文并排模板' : '双语表头推断',
  };
}
function inferEquipmentFamily(description: string, nameZh: string, fallback = '') {
  const text = `${description} ${nameZh}`.toLowerCase();
  if (/oat|oatmeal|燕麦/.test(text)) return '燕麦压片机';
  if (/flak|flake|flaking|轧胚|压胚|压片/.test(text)) return '轧胚机';
  if (/crusher|crushing|破碎/.test(text)) return '破碎机';
  if (/conveyor|elevator|输送|提升|绞龙|刮板/.test(text)) return '输送设备';
  if (/clean|separator|screen|清理|筛/.test(text)) return '清理设备';
  return usefulSheetName(fallback) ? fallback : '';
}
const sectionFromLabel = (value: string): keyof DetailSections | '' => {
  const label = compact(value);
  if (/^(features?|feature|特点|产品特点|设备特点)/i.test(label)) return 'features';
  if (/^(consistof|components?|组成部分|组成|主要组成)/i.test(label)) return 'consist';
  if (/^(technical|technicalparameters|技术参数|主要技术参数|参数)/i.test(label)) return 'technical';
  if (/^(productionconfiguration|configuration|生产配置|配置清单|标准配置)/i.test(label)) return 'configuration';
  return '';
};
const productItem = (code: unknown, description: unknown, chineseDescription = '') => {
  const value = String(code ?? '').trim(); const name = String(description ?? '').trim(); const zhName = String(chineseDescription ?? '').trim();
  return Boolean(name || zhName) && (/^[a-z]{1,4}\d+(?:-\d+)?$/i.test(value) || /^\d+$/.test(value)) && !/^(features?|consist|technical|model)/i.test(name);
};
function hasSectionAhead(rows: any[][], start: number, end: number, layout: ProductLayout) {
  for (let row = start + 1; row < Math.min(end, start + 12); row++) {
    if (sectionFromLabel(String(rows[row][layout.englishColumn] ?? '')) || sectionFromLabel(String(rows[row][layout.chineseColumn] ?? ''))) return true;
  }
  return false;
}
function inferredProductItem(rows: any[][], row: number, layout: ProductLayout) {
  const english = String(rows[row][layout.englishColumn] ?? '').trim();
  const chinese = String(rows[row][layout.chineseColumn] ?? '').trim();
  const code = layout.codeColumn == null ? '' : rows[row][layout.codeColumn];
  if (productItem(code, english, chinese)) return true;
  // Some exported product libraries have no Item No. column. A short bilingual line
  // beginning with a model and followed by a section title is a reliable block boundary.
  return Boolean(english && chinese && english.length < 96 && chinese.length < 72
    && /^[a-z]{1,8}[a-z0-9*./-]*\d/i.test(english) && hasSectionAhead(rows, row, rows.length, layout));
}
function splitParameter(label: string, value: string) {
  if (value.trim()) return { label: label.replace(/[:：]\s*$/, '').trim(), value: value.trim() };
  const parts = label.split(/[:：]/); return parts.length > 1 ? { label: parts.shift()!.trim(), value: parts.join(':').trim() } : { label: label.trim(), value: '' };
}
function productVariables(description: string, technical: { label: string; value: string }[]): VariableParameter[] {
  const variables: VariableParameter[] = [];
  if (/elevator|conveyor|提升|输送/i.test(description)) variables.push({ key: 'length', labelEn: 'Length', labelZh: '长度', unit: 'm' });
  for (const item of technical) {
    const key = norm(item.label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (/length|height|capacity|output|长度|高度|产能/.test(`${item.label}`.toLowerCase()) && key && !variables.some(x => x.key === key)) variables.push({ key, labelEn: item.label, labelZh: '', unit: '' });
  }
  return variables;
}

export function parseProductLibraryWorkbook(buffer: ArrayBuffer, source = 'Product library') {
  const wb = XLSX.read(buffer, { type: 'array' }); const candidates: Partial<MasterEquipment>[] = []; const warnings: string[] = []; const report: ProductSheetReport[] = [];
  for (const sheetName of wb.SheetNames) {
    if (/^(.*王仁斌.*|.*副本.*)$/i.test(sheetName)) { report.push({ sheet: sheetName, status: 'skipped', candidates: 0, reason: '副本或个人工作页' }); continue; }
    const rows = rowsOf(wb, sheetName); const layout = detectProductLayout(rows);
    if (!layout) { report.push({ sheet: sheetName, status: 'skipped', candidates: 0, reason: '未识别到相邻的中英文资料列' }); continue; }
    const entries: Array<{ start: number; end: number }> = [];
    for (let row = (layout.headerRow ?? -1) + 1; row < rows.length; row++) if (inferredProductItem(rows, row, layout)) entries.push({ start: row, end: rows.length });
    entries.forEach((entry, index) => entry.end = entries[index + 1]?.start ?? rows.length);
    if (!entries.length) { report.push({ sheet: sheetName, status: 'skipped', format: layout.format, candidates: 0, reason: '找到了双语列，但未找到设备型号/名称起始行' }); continue; }
    let sheetComplete = 0;
    for (const entry of entries) {
      const row = rows[entry.start]; const englishName = String(row[layout.englishColumn] ?? '').trim(); const chineseName = String(row[layout.chineseColumn] ?? '').trim();
      let model = ''; const inferredModel = englishName.match(/^([A-Z]{1,8}[A-Z0-9*./-]*\d[A-Z0-9*./-]*)\b/i)?.[1] || ''; const sections: DetailSections = {}; const sectionsZh: DetailSections = {}; let section: keyof DetailSections | '' = '';
      for (let cursor = entry.start + 1; cursor < entry.end; cursor++) {
        const english = String(rows[cursor][layout.englishColumn] ?? '').trim(); const chinese = String(rows[cursor][layout.chineseColumn] ?? '').trim();
        const marker = sectionFromLabel(english) || sectionFromLabel(chinese); if (marker) { section = marker; continue; }
        const modelLabel = /^(model|型号)\s*[:：]/i.test(english) || /^(model|型号)\s*[:：]/i.test(chinese);
        if (modelLabel) { model = english.replace(/^(model|型号)\s*[:：]?/i, '').trim() || chinese.replace(/^(model|型号)\s*[:：]?/i, '').trim() || String(rows[cursor][layout.englishValueColumn ?? layout.englishColumn] ?? '').trim(); continue; }
        if (!section || (!english && !chinese)) continue;
        if (section === 'features' || section === 'consist') {
          if (english) ((sections[section] ||= []) as string[]).push(cleanListText(english));
          if (chinese) ((sectionsZh[section] ||= []) as string[]).push(cleanListText(chinese));
        } else {
          const englishPair = splitParameter(english, String(rows[cursor][layout.englishValueColumn ?? layout.englishColumn + 1] ?? '').trim());
          const chinesePair = splitParameter(chinese, String(rows[cursor][layout.chineseValueColumn ?? layout.chineseColumn + 1] ?? '').trim());
          if (englishPair.label || englishPair.value) ((sections[section] ||= []) as { label: string; value: string }[]).push(englishPair);
          if (chinesePair.label || chinesePair.value) ((sectionsZh[section] ||= []) as { label: string; value: string }[]).push(chinesePair);
        }
      }
      if (!model) model = inferredModel; const technical = (sections.technical || []) as { label: string; value: string }[];
      const family = inferEquipmentFamily(englishName, chineseName, sheetName);
      const candidate = normalizeMaster({ description: englishName, nameZh: chineseName, model, family, group: 'standard', stageCode: '', stageName: '', unitPower: 0, remarks: '', image: '', specs: [], sections, sectionsZh, referenceUnitPrice: 0, source: source, sourcePriority: 'product-library', sources: [source, ...(usefulSheetName(sheetName) ? [sheetName] : [])], aliases: [englishName, chineseName].filter(Boolean), reviewStatus: 'pending', variableParameters: productVariables(`${englishName} ${chineseName}`, technical), configurationProfiles: [{ id: 'standard', nameEn: 'Standard', nameZh: '标准配置' }] });
      const pairCount = (rows: unknown[] | undefined) => (rows || []).filter(row => typeof row === 'object' && row && String((row as { value?: unknown }).value || '').trim()).length;
      const contentCount = (sections.features?.length || 0) + (sections.consist?.length || 0) + pairCount(sections.technical) + pairCount(sections.configuration) + (sectionsZh.features?.length || 0) + (sectionsZh.consist?.length || 0) + pairCount(sectionsZh.technical) + pairCount(sectionsZh.configuration);
      if (model && contentCount >= 4) sheetComplete++;
      candidates.push(candidate);
    }
    report.push({ sheet: sheetName, status: 'used', format: layout.format, candidates: entries.length, confidence: Math.round((sheetComplete / entries.length) * 100) });
  }
  if (!candidates.length) warnings.push('未在工作簿中找到可识别的双语设备资料。可先导出一台完整产品页，或把表格内容粘贴到“单台录入”中让 AI 整理。');
  return { candidates, warnings, sheets: wb.SheetNames, report };
}

export async function importProductLibraryWorkbook(buffer: ArrayBuffer, source = 'Product library') {
  const parsed = parseProductLibraryWorkbook(buffer, source); const library = await readLibrary(); let created = 0; let merged = 0;
  for (const candidateRaw of parsed.candidates) {
    const candidate = normalizeMaster(candidateRaw); const same = library.masters.filter(master => candidate.model ? norm(master.model) === norm(candidate.model) : norm(master.description) === norm(candidate.description));
    if (same.length === 1) {
      const target = same[0]; const descriptionConflict = norm(target.description) !== norm(candidate.description); const next = choosePreferred(target, candidate);
      if (descriptionConflict) next.reviewIssues = [...new Set([...next.reviewIssues, '同型号不同英文描述，待确认'])];
      library.masters[library.masters.findIndex(master => master.id === target.id)] = next; merged++;
    } else {
      if (same.length > 1) candidate.reviewIssues = [...new Set([...candidate.reviewIssues, '同型号多个候选，待人工合并'])];
      library.masters.push(candidate); created++;
    }
  }
  await writeLibrary(library); return { ...parsed, created, merged, pending: library.masters.filter(master => master.reviewStatus === 'pending').length };
}

export type CatalogImportCandidate = { id: string; equipment: Partial<MasterEquipment>; confidence: number; issues: string[]; duplicateIds: string[]; status: 'eligible' | 'review-needed' | 'imported' };
export type CatalogImportBatch = {
  id: string; createdAt: string; committedAt?: string; sourceFile: string; checksum: string; parserVersion: string;
  report: ProductSheetReport[]; warnings: string[]; candidates: CatalogImportCandidate[]; status: 'previewed' | 'committed';
  committedMasterIds?: string[]; solutionId?: string; committedBy?: string;
};
const importBatchFile = path.join(dataDir, 'catalog-imports.json');
const importSourceDir = path.join(dataDir, 'imports');
async function readImportBatches() { return readJsonFile<CatalogImportBatch[]>(importBatchFile, []); }
async function writeImportBatches(batches: CatalogImportBatch[]) { await writeJsonFile(importBatchFile, batches.slice(-100)); }
function candidateConfidence(candidate: Partial<MasterEquipment>) {
  let score = 0; const issues: string[] = [];
  if (candidate.model?.trim()) score += 30; else issues.push('缺型号');
  if (candidate.description?.trim()) score += 15; else issues.push('缺英文名称');
  if (candidate.nameZh?.trim()) score += 15; else issues.push('缺中文名称');
  const enCount = (candidate.sections?.features?.length || 0) + (candidate.sections?.consist?.length || 0) + (candidate.sections?.technical?.length || 0) + (candidate.sections?.configuration?.length || 0);
  const zhCount = (candidate.sectionsZh?.features?.length || 0) + (candidate.sectionsZh?.consist?.length || 0) + (candidate.sectionsZh?.technical?.length || 0) + (candidate.sectionsZh?.configuration?.length || 0);
  score += Math.min(15, enCount * 3); score += Math.min(15, zhCount * 3);
  if (candidate.family?.trim()) score += 5;
  if (/[�]/.test(`${candidate.description || ''}${candidate.nameZh || ''}${candidate.model || ''}`)) { score -= 30; issues.push('存在乱码'); }
  return { confidence: Math.max(0, Math.min(100, score)), issues };
}
export async function previewProductImport(buffer: ArrayBuffer, sourceFile: string) {
  const parsed = parseProductLibraryWorkbook(buffer, sourceFile); const library = await readLibrary(); const checksum = crypto.createHash('sha256').update(Buffer.from(buffer)).digest('hex'); const id = crypto.randomUUID();
  const candidates = parsed.candidates.map(raw => {
    const equipment = normalizeMaster(raw); const check = candidateConfidence(equipment);
    const duplicateIds = library.masters.filter(master => equipment.model ? norm(master.model) === norm(equipment.model) : norm(master.description) === norm(equipment.description)).map(master => master.id);
    if (duplicateIds.length) check.issues.push(duplicateIds.length === 1 ? '疑似同型号资料' : '同型号存在多个资料');
    const status: CatalogImportCandidate['status'] = check.confidence >= 70 && !duplicateIds.length ? 'eligible' : 'review-needed';
    return { id: crypto.randomUUID(), equipment, confidence: check.confidence, issues: [...new Set(check.issues)], duplicateIds, status };
  });
  const batch: CatalogImportBatch = { id, createdAt: now(), sourceFile, checksum, parserVersion: 'catalog-parser/2', report: parsed.report, warnings: parsed.warnings, candidates, status: 'previewed' };
  await fs.mkdir(path.join(importSourceDir, id), { recursive: true });
  await fs.writeFile(path.join(importSourceDir, id, path.basename(sourceFile).replace(/[^a-zA-Z0-9._-]/g, '_')), Buffer.from(buffer));
  const batches = await readImportBatches(); batches.push(batch); await writeImportBatches(batches);
  return batch;
}
export async function getImportBatch(id: string) { return (await readImportBatches()).find(batch => batch.id === id); }
export async function listImportBatches() { return (await readImportBatches()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
export async function commitProductImportBatch(id: string, actor = '', options: { createSolution?: boolean; solutionName?: string } = {}) {
  const batches = await readImportBatches(); const batch = batches.find(item => item.id === id);
  if (!batch) throw new Error('未找到导入批次');
  const library = await readLibrary();
  const createSolution = async (masterIds: string[]) => {
    if (!options.createSolution || batch.solutionId || !masterIds.length) return undefined;
    const stamp = now(); const name = String(options.solutionName || batch.sourceFile.replace(/\.[^.]+$/, '')).trim() || '未命名标杆方案';
    const solution: SolutionTemplate = { id: crypto.randomUUID(), name, description: `由导入批次 ${batch.sourceFile} 建立`, items: masterIds.map(equipmentId => ({ equipmentId, qty: 1, included: true })), active: true, status: 'draft', sourceBatchId: batch.id, version: 1, createdAt: stamp, updatedAt: stamp, createdBy: actor || operatorName(library), updatedBy: actor || operatorName(library), source: batch.sourceFile };
    library.solutions.push(solution); batch.solutionId = solution.id; return solution;
  };
  if (batch.status === 'committed') {
    const masterIds = batch.committedMasterIds?.length ? batch.committedMasterIds : library.masters.filter(master => master.sourceBatchId === batch.id || master.auditLog.some(entry => entry.source === batch.id)).map(master => master.id);
    batch.committedMasterIds = masterIds;
    const solution = await createSolution(masterIds);
    if (solution) { await writeLibrary(library); await writeImportBatches(batches); }
    return { batch, created: 0, masterIds, solutionId: batch.solutionId, alreadyCommitted: true, reviewNeeded: batch.candidates.filter(item => item.status === 'review-needed').length };
  }
  let created = 0; const masterIds: string[] = [];
  for (const candidate of batch.candidates) {
    if (candidate.status !== 'eligible') continue;
    const currentDuplicates = library.masters.filter(master => candidate.equipment.model ? norm(master.model) === norm(candidate.equipment.model) : norm(master.description) === norm(candidate.equipment.description));
    if (currentDuplicates.length) { candidate.status = 'review-needed'; candidate.duplicateIds = currentDuplicates.map(master => master.id); candidate.issues = [...new Set([...candidate.issues, '确认导入前发现重复资料'])]; continue; }
    const master = masterRow({ ...candidate.equipment, reviewStatus: 'pending', sourceBatchId: batch.id, source: batch.sourceFile, sources: [...new Set([...(candidate.equipment.sources || []), batch.sourceFile])], reviewIssues: candidate.issues, auditLog: [{ id: crypto.randomUUID(), at: now(), action: 'imported-as-draft', actor, source: batch.id, detail: `confidence:${candidate.confidence}` }] });
    library.masters.push(master); masterIds.push(master.id); candidate.status = 'imported'; created++;
  }
  batch.status = 'committed'; batch.committedAt = now(); batch.committedBy = actor || operatorName(library); batch.committedMasterIds = masterIds;
  const solution = await createSolution(masterIds);
  await writeLibrary(library); await writeImportBatches(batches);
  return { batch, created, masterIds, solutionId: solution?.id, alreadyCommitted: false, reviewNeeded: batch.candidates.filter(item => item.status === 'review-needed').length };
}
export async function resolveImportCandidate(batchId: string, candidateId: string, actor = '') {
  const batches = await readImportBatches(); const batch = batches.find(item => item.id === batchId); const candidate = batch?.candidates.find(item => item.id === candidateId);
  if (!batch || !candidate) throw new Error('未找到导入候选');
  if (candidate.status === 'imported') throw new Error('该候选已转为资料草稿');
  const library = await readLibrary();
  const master = masterRow({ ...candidate.equipment, reviewStatus: 'pending', sourceBatchId: batch.id, source: batch.sourceFile, sources: [...new Set([...(candidate.equipment.sources || []), batch.sourceFile])], reviewIssues: [...new Set(candidate.issues)], auditLog: [{ id: crypto.randomUUID(), at: now(), action: 'exception-promoted-to-draft', actor, source: batch.id, detail: `confidence:${candidate.confidence}` }] });
  library.masters.push(master); batch.committedMasterIds = [...new Set([...(batch.committedMasterIds || []), master.id])]; candidate.status = 'imported'; await writeLibrary(library); await writeImportBatches(batches);
  return master;
}

export async function promoteQuoteItemsToDraft(items: Partial<QuoteItem>[], context: { quoteRef?: string; language?: 'zh-CN' | 'en-US'; actor?: string } = {}) {
  const library = await readLibrary(); const created: MasterEquipment[] = [];
  for (const item of items) {
    if (item.sourceCatalogId || !String(item.description || '').trim()) continue;
    const duplicate = library.masters.find(master => norm(master.model) === norm(item.model) && norm(master.description) === norm(item.description));
    if (duplicate) continue;
    const isZh = context.language === 'zh-CN';
    const master = masterRow({ group: item.group || 'standard', stageCode: item.stageCode || '', stageName: item.stageName || '', description: isZh ? '' : String(item.description || ''), nameZh: isZh ? String(item.description || '') : '', model: String(item.model || ''), unitPower: Number(item.unitPower || 0), remarks: item.remarks || '', image: item.image || '', specs: item.specs || [], sections: isZh ? {} : item.sections || {}, sectionsZh: isZh ? item.sections || {} : {}, aliases: [String(item.description || '')].filter(Boolean), family: '', referenceUnitPrice: 0, reviewStatus: 'pending', zhStatus: isZh ? 'ai-draft' : 'missing', enStatus: isZh ? 'missing' : 'ai-draft', source: `Quotation ${context.quoteRef || 'manual'}`, sources: [`Quotation ${context.quoteRef || 'manual'}`], sourcePriority: 'manual', auditLog: [{ id: crypto.randomUUID(), at: now(), action: 'promoted-from-quote', actor: context.actor, source: context.quoteRef }] });
    library.masters.push(master); created.push(master);
  }
  if (created.length) await writeLibrary(library);
  return created;
}
import path from 'node:path';
