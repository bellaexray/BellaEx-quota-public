import crypto from 'node:crypto';
import { completeEquipmentDraft, type AiProfileId } from './catalog-ai';
import { getLibrary, saveCatalog, type DetailSections, type MasterEquipment } from './catalog';
import { readJsonFile, writeJsonFile } from './data-store';
import { dataPath } from './data-paths';

export type CalibrationChangeKind = 'format' | 'punctuation' | 'unit' | 'terminology' | 'translation' | 'structure';
export type CalibrationPath = 'description' | 'nameZh' | 'sections.features' | 'sections.consist' | 'sections.technical' | 'sections.configuration' | 'sectionsZh.features' | 'sectionsZh.consist' | 'sectionsZh.technical' | 'sectionsZh.configuration';
export type CatalogStylePolicy = { version: string; protectModels: true; protectNumbers: true; protectBrands: true; protectPrices: true };
export type TermRule = { id: string; en: string; zh: string; aliases: string[]; active: boolean; createdAt: string; updatedAt: string; createdBy: string };
export type CalibrationSuggestion = { id: string; path: CalibrationPath; label: string; oldValue: string; proposedValue: string; kind: CalibrationChangeKind; confidence: number; reason: string; status: 'pending' | 'accepted' | 'rejected' | 'blocked' };
export type CalibrationJobItem = { id: string; masterId: string; snapshotVersion: number; round: number; status: 'queued' | 'running' | 'ready' | 'clean' | 'stale' | 'failed' | 'applied'; suggestions: CalibrationSuggestion[]; notes: string[]; provider?: string; model?: string; promptVersion?: string; durationMs?: number; startedAt?: string; completedAt?: string; error?: string };
export type CalibrationJob = { id: string; createdAt: string; updatedAt: string; createdBy: string; profileId: AiProfileId; status: 'queued' | 'running' | 'waiting-review' | 'ready' | 'completed' | 'failed'; currentRound: number; totalRounds: number; roundSize: number; policy: CatalogStylePolicy; items: CalibrationJobItem[] };
type CalibrationStore = { schemaVersion: number; jobs: CalibrationJob[]; termRules: TermRule[] };

const file = dataPath('catalog-calibrations.json');
const now = () => new Date().toISOString();
const policy: CatalogStylePolicy = { version: 'catalog-style-v1', protectModels: true, protectNumbers: true, protectBrands: true, protectPrices: true };
const paths: Array<{ path: CalibrationPath; label: string }> = [
  { path: 'description', label: '英文名称' }, { path: 'nameZh', label: '中文名称' },
  { path: 'sections.features', label: '英文 Features' }, { path: 'sections.consist', label: '英文 Consist of' }, { path: 'sections.technical', label: '英文 Technical parameters' }, { path: 'sections.configuration', label: '英文 Production Configuration' },
  { path: 'sectionsZh.features', label: '中文特点' }, { path: 'sectionsZh.consist', label: '中文组成部分' }, { path: 'sectionsZh.technical', label: '中文技术参数' }, { path: 'sectionsZh.configuration', label: '中文生产配置' },
];

async function readStore(): Promise<CalibrationStore> {
  const raw = await readJsonFile<Partial<CalibrationStore>>(file, {});
  return { schemaVersion: 1, jobs: raw.jobs || [], termRules: raw.termRules || [] };
}
async function writeStore(store: CalibrationStore) { await writeJsonFile(file, store); }
const clean = (value: unknown) => String(value ?? '').trim();
const pair = (value: unknown) => typeof value === 'object' && value ? { label: clean((value as any).label), value: clean((value as any).value) } : { label: '', value: clean(value) };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function valueAt(master: MasterEquipment, path: CalibrationPath): string {
  if (path === 'description' || path === 'nameZh') return master[path] || '';
  const [root, key] = path.split('.') as ['sections' | 'sectionsZh', keyof DetailSections];
  return JSON.stringify(master[root]?.[key] || []);
}
function draftValue(draft: Awaited<ReturnType<typeof completeEquipmentDraft>>, path: CalibrationPath): string {
  if (path === 'description' || path === 'nameZh') return draft[path] || '';
  const [root, key] = path.split('.') as ['sections' | 'sectionsZh', keyof DetailSections];
  return JSON.stringify(draft[root]?.[key] || []);
}
function hasContent(value: string) { return Boolean(clean(value) && clean(value) !== '[]'); }
function numericSignature(value: string) { return (value.match(/\d+(?:[.,]\d+)?/g) || []).map(item => item.replace(',', '.')).join('|'); }
function normalizeText(input: string, chinese: boolean, terms: TermRule[]) {
  let value = clean(input).replace(/\u3000/g, ' ').replace(/\s+/g, ' ');
  const kinds = new Set<CalibrationChangeKind>();
  const beforeUnits = value;
  value = value.replace(/(\d(?:[\d.,]*\d)?)\s*(?:kw|ＫＷ|KW)\b/g, '$1 kW').replace(/(\d(?:[\d.,]*\d)?)\s*(?:mm|MM)\b/g, '$1 mm').replace(/(\d(?:[\d.,]*\d)?)\s*(?:rpm|RPM)\b/g, '$1 rpm').replace(/(\d(?:[\d.,]*\d)?)\s*(?:hz|HZ)\b/g, '$1 Hz').replace(/(\d(?:[\d.,]*\d)?)\s*(?:kg\s*\/\s*h|KG\s*\/\s*H)\b/g, '$1 kg/h');
  if (value !== beforeUnits) kinds.add('unit');
  const beforePunctuation = value;
  if (chinese) value = value.replace(/\s*([，。；：、])\s*/g, '$1').replace(/\s*([()（）])\s*/g, '$1');
  else value = value.replace(/\s*:\s*/g, ': ').replace(/\s*,\s*/g, ', ').replace(/\s+([.;,:])/g, '$1');
  if (value !== beforePunctuation) kinds.add('punctuation');
  const beforeTerms = value;
  for (const term of terms.filter(item => item.active)) {
    const canonical = chinese ? term.zh : term.en;
    if (!canonical) continue;
    for (const alias of [...term.aliases, canonical]) {
      if (!alias || alias === canonical) continue;
      value = value.replace(new RegExp(alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), chinese ? 'g' : 'gi'), canonical);
    }
  }
  if (value !== beforeTerms) kinds.add('terminology');
  return { value, kinds: [...kinds] };
}
function normalizeSection(value: string, chinese: boolean, terms: TermRule[]) {
  const source = JSON.parse(value || '[]'); if (!Array.isArray(source)) return { value, kinds: [] as CalibrationChangeKind[] };
  const kinds = new Set<CalibrationChangeKind>();
  const next = source.map(item => {
    if (typeof item === 'string') { const changed = normalizeText(item, chinese, terms); changed.kinds.forEach(kind => kinds.add(kind)); return changed.value; }
    const itemPair = pair(item); const label = normalizeText(itemPair.label, chinese, terms); const itemValue = normalizeText(itemPair.value, chinese, terms); label.kinds.forEach(kind => kinds.add(kind)); itemValue.kinds.forEach(kind => kinds.add(kind)); return { label: label.value, value: itemValue.value };
  });
  return { value: JSON.stringify(next), kinds: [...kinds] };
}
function countKinds(kinds: CalibrationChangeKind[]) { return (['terminology', 'unit', 'punctuation', 'format'] as CalibrationChangeKind[]).find(kind => kinds.includes(kind)) || 'format'; }
function reasonFor(kind: CalibrationChangeKind, fromAi: boolean) {
  if (fromAi) return kind === 'translation' ? '建议补充缺失的双语资料' : 'AI 建议补充并按资料规范整理';
  return ({ format: '统一空格与文本格式', punctuation: '统一标点格式', unit: '统一工程单位写法', terminology: '按术语规则统一表述', structure: '整理为标准资料章节', translation: '建议补充缺失翻译' } as Record<CalibrationChangeKind, string>)[kind];
}
function buildSuggestions(master: MasterEquipment, draft: Awaited<ReturnType<typeof completeEquipmentDraft>>, terms: TermRule[]): CalibrationSuggestion[] {
  const suggestions: CalibrationSuggestion[] = [];
  for (const item of paths) {
    const oldValue = valueAt(master, item.path); const aiValue = draftValue(draft, item.path); const chinese = item.path === 'nameZh' || item.path.startsWith('sectionsZh');
    const fromAi = !hasContent(oldValue) && hasContent(aiValue);
    // Model revisions are allowed only when every existing numeric fact survives.
    const aiCanRevise = hasContent(oldValue) && hasContent(aiValue) && numericSignature(oldValue) === numericSignature(aiValue);
    const source = fromAi || aiCanRevise ? aiValue : oldValue;
    const normalized = item.path.includes('.') ? normalizeSection(source, chinese, terms) : normalizeText(source, chinese, terms);
    if (normalized.value === oldValue) continue;
    const kind = fromAi ? 'translation' : aiCanRevise && normalized.kinds.length === 0 ? 'format' : countKinds(normalized.kinds);
    suggestions.push({ id: crypto.randomUUID(), path: item.path, label: item.label, oldValue, proposedValue: normalized.value, kind, confidence: fromAi ? 72 : aiCanRevise ? 82 : 98, reason: reasonFor(kind, fromAi || aiCanRevise), status: 'pending' });
  }
  return suggestions;
}
function masterPatch(master: MasterEquipment, suggestions: CalibrationSuggestion[], overrides: Record<string, string>) {
  const patch: Partial<MasterEquipment> = { id: master.id, expectedCatalogVersion: master.catalogVersion } as any;
  const sections = clone(master.sections || {}); const sectionsZh = clone(master.sectionsZh || {});
  for (const suggestion of suggestions) {
    const value = overrides[suggestion.id] ?? suggestion.proposedValue;
    if (suggestion.path === 'description' || suggestion.path === 'nameZh') (patch as any)[suggestion.path] = clean(value);
    else {
      const [root, key] = suggestion.path.split('.') as ['sections' | 'sectionsZh', keyof DetailSections];
      const parsed = JSON.parse(value || '[]');
      if (!Array.isArray(parsed)) throw new Error(`${suggestion.label} 不是有效的结构化内容`);
      if (root === 'sections') sections[key] = parsed as any; else sectionsZh[key] = parsed as any;
    }
  }
  patch.sections = sections; patch.sectionsZh = sectionsZh;
  return patch;
}

export async function listCalibrationJobs() { return (await readStore()).jobs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
export async function getCalibrationJob(id: string) { return (await readStore()).jobs.find(job => job.id === id); }
export async function listTermRules() { return (await readStore()).termRules.sort((a, b) => a.en.localeCompare(b.en)); }
export async function saveTermRule(input: Partial<TermRule>) {
  const store = await readStore(); const index = input.id ? store.termRules.findIndex(term => term.id === input.id) : -1; const existing = index >= 0 ? store.termRules[index] : undefined; const stamp = now();
  const library = await getLibrary();
  if (!clean(input.en) && !clean(input.zh)) throw new Error('请至少填写中文或英文术语');
  const term: TermRule = { id: existing?.id || crypto.randomUUID(), en: clean(input.en ?? existing?.en), zh: clean(input.zh ?? existing?.zh), aliases: (input.aliases ?? existing?.aliases ?? []).map(clean).filter(Boolean), active: input.active ?? existing?.active ?? true, createdAt: existing?.createdAt || stamp, updatedAt: stamp, createdBy: existing?.createdBy || library.settings.operatorName };
  if (index >= 0) store.termRules[index] = term; else store.termRules.push(term); await writeStore(store); return term;
}
export async function deleteTermRule(id: string) { const store = await readStore(); store.termRules = store.termRules.filter(term => term.id !== id); await writeStore(store); }
export async function createCalibrationJob(masterIds: string[], profileId: AiProfileId = 'omlx-122b') {
  const ids = [...new Set(masterIds)]; if (!ids.length) throw new Error('请选择至少一台设备');
  if (!['omlx-122b', 'deepseek-r1', 'local-parser'].includes(profileId)) throw new Error('资料校准仅支持批准的本机模型或本地规则');
  const library = await getLibrary(); const masters = ids.map(id => library.masters.find(master => master.id === id)).filter(Boolean) as MasterEquipment[];
  if (!masters.length) throw new Error('未找到所选设备');
  const roundSize = 20; const stamp = now(); const job: CalibrationJob = { id: crypto.randomUUID(), createdAt: stamp, updatedAt: stamp, createdBy: library.settings.operatorName, profileId, status: 'queued', currentRound: 1, totalRounds: Math.ceil(masters.length / roundSize), roundSize, policy, items: masters.map((master, index) => ({ id: crypto.randomUUID(), masterId: master.id, snapshotVersion: master.catalogVersion, round: Math.floor(index / roundSize) + 1, status: 'queued', suggestions: [], notes: [] })) };
  const store = await readStore(); store.jobs.unshift(job); await writeStore(store); return job;
}
export async function runNextCalibrationItem(id: string) {
  const store = await readStore(); const job = store.jobs.find(item => item.id === id); if (!job) throw new Error('未找到校准任务');
  const currentRound = job.currentRound || 1; const next = job.items.find(item => item.round === currentRound && item.status === 'queued');
  if (!next) { const currentItems = job.items.filter(item => item.round === currentRound); job.status = currentRound < job.totalRounds ? 'waiting-review' : (currentItems.some(item => item.status === 'failed') ? 'failed' : 'ready'); job.updatedAt = now(); await writeStore(store); return job; }
  job.status = 'running'; next.status = 'running'; next.startedAt = now(); job.updatedAt = next.startedAt; await writeStore(store);
  try {
    const library = await getLibrary(); const master = library.masters.find(item => item.id === next.masterId);
    if (!master) { next.status = 'failed'; next.error = '设备已被删除'; }
    else if (master.catalogVersion !== next.snapshotVersion) { next.status = 'stale'; next.error = '设备资料已变化，请重新生成建议'; }
    else {
      const started = Date.now(); const draft = await completeEquipmentDraft(master, '', job.profileId); const latestStore = await readStore(); const terms = latestStore.termRules;
      next.suggestions = buildSuggestions(master, draft, terms); next.notes = draft.notes; next.provider = draft.audit.provider; next.model = draft.audit.model; next.promptVersion = draft.audit.promptVersion; next.durationMs = Date.now() - started; next.status = next.suggestions.length ? 'ready' : 'clean';
    }
  } catch (error) { next.status = 'failed'; next.error = error instanceof Error ? error.message : String(error); }
  next.completedAt = now(); job.updatedAt = next.completedAt;
  if (!job.items.some(item => item.round === currentRound && (item.status === 'queued' || item.status === 'running'))) job.status = currentRound < job.totalRounds ? 'waiting-review' : (job.items.filter(item => item.round === currentRound).some(item => item.status === 'failed') ? 'failed' : 'ready');
  await writeStore(store); return job;
}
export async function applyCalibrationSuggestions(jobId: string, itemId: string, suggestionIds: string[], overrides: Record<string, string> = {}) {
  const store = await readStore(); const job = store.jobs.find(item => item.id === jobId); const item = job?.items.find(entry => entry.id === itemId); if (!job || !item) throw new Error('未找到校准建议');
  if (item.status !== 'ready') throw new Error('该校准建议当前不能确认');
  const selected = item.suggestions.filter(suggestion => suggestion.status === 'pending' && suggestionIds.includes(suggestion.id));
  const library = await getLibrary(); const master = library.masters.find(entry => entry.id === item.masterId);
  if (!master || master.catalogVersion !== item.snapshotVersion) { item.status = 'stale'; item.error = '设备资料已变化，请重新生成建议'; job.updatedAt = now(); await writeStore(store); throw new Error(item.error); }
  if (selected.length) await saveCatalog([{ ...masterPatch(master, selected, overrides), audit: { action: 'calibration-applied', source: job.id, detail: `accepted:${selected.length}`, fields: selected.map(suggestion => suggestion.path) } }]);
  item.suggestions = item.suggestions.map(suggestion => suggestion.status === 'pending' ? { ...suggestion, status: selected.some(entry => entry.id === suggestion.id) ? 'accepted' : 'rejected' } : suggestion);
  item.status = 'applied'; item.completedAt = now(); job.updatedAt = item.completedAt;
  const activeRoundDone = job.items.filter(entry => entry.round === job.currentRound).every(entry => ['applied', 'clean', 'stale', 'failed'].includes(entry.status));
  if (activeRoundDone) job.status = job.currentRound < job.totalRounds ? 'waiting-review' : 'completed';
  await writeStore(store); return item;
}
export async function rejectCalibrationSuggestions(jobId: string, itemId: string) {
  const store = await readStore(); const job = store.jobs.find(item => item.id === jobId); const item = job?.items.find(entry => entry.id === itemId); if (!job || !item) throw new Error('未找到校准建议');
  item.suggestions = item.suggestions.map(suggestion => suggestion.status === 'pending' ? { ...suggestion, status: 'rejected' } : suggestion); item.status = 'applied'; item.completedAt = now(); job.updatedAt = item.completedAt;
  const activeRoundDone = job.items.filter(entry => entry.round === job.currentRound).every(entry => ['applied', 'clean', 'stale', 'failed'].includes(entry.status));
  if (activeRoundDone) job.status = job.currentRound < job.totalRounds ? 'waiting-review' : 'completed'; await writeStore(store); return item;
}

export async function retryFailedCalibrationItems(id: string) {
  const store = await readStore(); const job = store.jobs.find(item => item.id === id); if (!job) throw new Error('未找到校准任务');
  const failed = job.items.filter(item => item.round === job.currentRound && item.status === 'failed');
  if (!failed.length) throw new Error('当前轮没有可重试的失败项');
  for (const item of failed) {
    item.status = 'queued'; item.error = undefined; item.notes = []; item.suggestions = []; item.startedAt = undefined; item.completedAt = undefined;
  }
  job.status = 'queued'; job.updatedAt = now(); await writeStore(store); return job;
}

export async function continueCalibrationJob(id: string) {
  const store = await readStore(); const job = store.jobs.find(item => item.id === id); if (!job) throw new Error('未找到校准任务');
  const currentItems = job.items.filter(item => item.round === job.currentRound);
  if (!currentItems.every(item => ['applied', 'clean', 'stale', 'failed'].includes(item.status))) throw new Error('请先确认或保留本轮所有校准建议');
  if (job.currentRound >= job.totalRounds) { job.status = 'completed'; job.updatedAt = now(); await writeStore(store); return job; }
  job.currentRound += 1; job.status = 'queued'; job.updatedAt = now(); await writeStore(store); return job;
}
