import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiDraftRecord, DetailSections, MasterEquipment } from './catalog';

type Pair = { label: string; value: string };
export type AiProfileId = 'local-parser' | 'omlx-122b' | 'deepseek-r1';
export type AiProfile = { id: AiProfileId; label: string; provider: string; model?: string; available: boolean; note?: string };
export type EquipmentAiDraft = Pick<MasterEquipment, 'description' | 'nameZh' | 'model' | 'family' | 'sections' | 'sectionsZh' | 'variableParameters' | 'configurationProfiles'> & {
  notes: string[];
  provider: string;
  audit: Omit<AiDraftRecord, 'id' | 'at'>;
};

const promptVersion = 'catalog-calibration-v26.8';
const omlxModel = 'Qwen3.5-122B-A10B-5bit';
const deepseekModel = 'deepseek-r1:70b';
const text = (value: unknown) => String(value ?? '').trim();
const lines = (value: unknown) => text(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const stripNumber = (value: string) => value.replace(/^\d+\s*[.、)]\s*/, '').trim();
const profileEnv = () => ({
  ollamaBase: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
  omlxBase: process.env.OMLX_BASE_URL || 'http://127.0.0.1:8008/v1',
  omlxSettings: process.env.OMLX_SETTINGS_FILE || path.join(process.env.HOME || '', '.omlx', 'settings.json'),
});

async function readOmlxKey() {
  try {
    const raw = JSON.parse(await fs.readFile(profileEnv().omlxSettings, 'utf8'));
    return text(raw?.auth?.api_key);
  } catch {
    return '';
  }
}
async function fetchJson(url: string, init: RequestInit = {}) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${new URL(url).pathname} 返回 ${response.status}`);
  return response.json();
}
async function omlxModels() {
  const env = profileEnv(); const key = await readOmlxKey();
  if (!key) throw new Error('未读取到本机 oMLX API Key');
  const data = await fetchJson(`${env.omlxBase.replace(/\/$/, '')}/models`, { headers: { authorization: `Bearer ${key}` } });
  return { key, ids: Array.isArray(data.data) ? data.data.map((item: any) => text(item.id)) : [] };
}
async function ollamaModels() {
  const data = await fetchJson(`${profileEnv().ollamaBase.replace(/\/$/, '')}/api/tags`);
  return Array.isArray(data.models) ? data.models.map((item: any) => text(item.name || item.model)) : [];
}

export async function listAiProfiles(): Promise<AiProfile[]> {
  const profiles: AiProfile[] = [{ id: 'local-parser', label: '本地规则解析（不调用模型）', provider: 'local-parser', available: true }];
  try {
    const { ids } = await omlxModels(); const available = ids.includes(omlxModel);
    profiles.push({ id: 'omlx-122b', label: `本机 oMLX · ${omlxModel}`, provider: 'openai-compatible', model: omlxModel, available, note: available ? '已连接；用于术语、语病和章节校准' : `oMLX 未提供 ${omlxModel}` });
  } catch (error) {
    profiles.push({ id: 'omlx-122b', label: `本机 oMLX · ${omlxModel}`, provider: 'openai-compatible', model: omlxModel, available: false, note: error instanceof Error ? error.message : 'oMLX 不可用' });
  }
  try {
    const available = (await ollamaModels()).includes(deepseekModel);
    profiles.push({ id: 'deepseek-r1', label: `深度复核 · ${deepseekModel}`, provider: 'ollama', model: deepseekModel, available, note: available ? '仅用于明确发起的深度复核' : '本机 Ollama 尚未安装该模型' });
  } catch (error) {
    profiles.push({ id: 'deepseek-r1', label: `深度复核 · ${deepseekModel}`, provider: 'ollama', model: deepseekModel, available: false, note: error instanceof Error ? error.message : 'Ollama 不可用' });
  }
  return profiles;
}

function pairFrom(value: string): Pair {
  const parts = value.split(/[:：]/);
  return parts.length > 1 ? { label: parts.shift()!.trim(), value: parts.join(':').trim() } : { label: '', value: value.trim() };
}
function pushSection(sections: DetailSections, kind: keyof DetailSections, value: string) {
  const clean = stripNumber(value); if (!clean) return;
  if (kind === 'features' || kind === 'consist') ((sections[kind] ||= []) as string[]).push(clean);
  else ((sections[kind] ||= []) as Pair[]).push(pairFrom(clean));
}
function detectSection(value: string): keyof DetailSections | '' {
  if (/^(features?|特点)\s*[:：]?$/i.test(value)) return 'features';
  if (/^(consist\s*of|组成|组成部分如下)\s*[:：]?$/i.test(value)) return 'consist';
  if (/^(technical\s*parameters?|技术参数)\s*[:：]?$/i.test(value)) return 'technical';
  if (/^(production\s+configuration|生产配置)\s*[:：]?$/i.test(value)) return 'configuration';
  return '';
}
export function parseStructuredEquipmentText(rawText: string) {
  const sections: DetailSections = {}; const sectionsZh: DetailSections = {}; const notes: string[] = [];
  let currentEn: keyof DetailSections | '' = ''; let currentZh: keyof DetailSections | '' = '';
  for (const line of lines(rawText)) {
    const marker = detectSection(line);
    if (marker) { if (/[\u4e00-\u9fff]/.test(line)) currentZh = marker; else currentEn = marker; continue; }
    const isChinese = /[\u4e00-\u9fff]/.test(line);
    if (isChinese && currentZh) pushSection(sectionsZh, currentZh, line);
    else if (!isChinese && currentEn) pushSection(sections, currentEn, line);
    else if (isChinese && currentEn) pushSection(sectionsZh, currentEn, line);
    else if (!isChinese && currentZh) pushSection(sections, currentZh, line);
  }
  if (!Object.keys(sections).length && !Object.keys(sectionsZh).length && text(rawText)) notes.push('未识别到标准段落标题；请核对并补充结构化章节。');
  return { sections, sectionsZh, notes };
}
function normalizeSections(value: unknown): DetailSections {
  if (!value || typeof value !== 'object') return {};
  const source = value as Record<string, unknown>; const result: DetailSections = {};
  for (const key of ['features', 'consist'] as const) if (Array.isArray(source[key])) result[key] = source[key].map(text).filter(Boolean);
  for (const key of ['technical', 'configuration'] as const) if (Array.isArray(source[key])) result[key] = source[key].map(item => ({ label: text((item as Pair)?.label), value: text((item as Pair)?.value) })).filter(item => item.label || item.value);
  return result;
}
function normalizeDraft(value: any, fallback: Partial<MasterEquipment>, provider: string, model?: string): EquipmentAiDraft {
  const parsed = parseStructuredEquipmentText(value?.rawText || fallback.remarks || '');
  const sections = Object.keys(normalizeSections(value?.sections)).length ? normalizeSections(value.sections) : (fallback.sections || parsed.sections);
  const sectionsZh = Object.keys(normalizeSections(value?.sectionsZh)).length ? normalizeSections(value.sectionsZh) : (fallback.sectionsZh || parsed.sectionsZh);
  const notes = [...(Array.isArray(value?.notes) ? value.notes.map(text).filter(Boolean) : []), ...parsed.notes];
  const validationErrors = validateDraft({ description: text(value?.description || fallback.description), nameZh: text(value?.nameZh || fallback.nameZh), model: text(value?.model || fallback.model), sections, sectionsZh });
  return { description: text(value?.description || fallback.description), nameZh: text(value?.nameZh || fallback.nameZh), model: text(value?.model || fallback.model), family: text(value?.family || fallback.family), sections, sectionsZh, variableParameters: Array.isArray(value?.variableParameters) ? value.variableParameters : fallback.variableParameters || [], configurationProfiles: Array.isArray(value?.configurationProfiles) ? value.configurationProfiles : fallback.configurationProfiles || [{ id: 'standard', nameEn: 'Standard', nameZh: '标准配置' }], notes, provider, audit: { provider, model, task: 'catalog-calibration', promptVersion, inputSource: text(value?.rawText) ? 'pasted-text' : 'catalog-fields', validationErrors, notes } };
}
function validateDraft(value: Pick<EquipmentAiDraft, 'description' | 'nameZh' | 'model' | 'sections' | 'sectionsZh'>) {
  const errors: string[] = [];
  if (!value.description && !value.nameZh) errors.push('缺少设备名称');
  if (!value.model) errors.push('缺少型号');
  for (const [language, sections] of [['英文', value.sections], ['中文', value.sectionsZh]] as const) for (const key of ['technical', 'configuration'] as const) if (sections?.[key]?.some(item => !item.label && !item.value)) errors.push(`${language}${key} 存在空行`);
  return errors;
}
function extractJson(content: string) {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]; const source = fenced || content;
  const start = source.indexOf('{'); const end = source.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON');
  return JSON.parse(source.slice(start, end + 1));
}
function promptFor(equipment: Partial<MasterEquipment>, rawText = '') {
  return `Return strict JSON only. You review bilingual industrial equipment catalogue records. Preserve model, every numeric value, brand, certification, currency and price exactly. Improve only terminology, grammar, punctuation, whitespace, section placement, or a genuinely missing translation. Never remove existing content. Keys: description, nameZh, model, family, sections, sectionsZh, variableParameters, configurationProfiles, notes. sections and sectionsZh contain features:string[], consist:string[], technical:{label,value}[], configuration:{label,value}[].\n\nEquipment JSON:\n${JSON.stringify(equipment, null, 2)}\n\nPasted text:\n${rawText}`;
}
async function callOllama(prompt: string, model: string) {
  const response = await fetch(`${profileEnv().ollamaBase.replace(/\/$/, '')}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: false, format: 'json', messages: [{ role: 'user', content: prompt }] }) });
  if (!response.ok) throw new Error(`Ollama 调用失败：${response.status}`);
  const data = await response.json(); return data.message?.content || data.response || '';
}
async function callOmlx(prompt: string) {
  const env = profileEnv(); const { key, ids } = await omlxModels();
  if (!ids.includes(omlxModel)) throw new Error(`oMLX 未提供 ${omlxModel}`);
  const response = await fetch(`${env.omlxBase.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model: omlxModel, temperature: 0, max_tokens: 4096, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: 'Return strict JSON only.' }, { role: 'user', content: prompt }] }) });
  if (!response.ok) throw new Error(`oMLX 调用失败：${response.status}`);
  const data = await response.json(); return data.choices?.[0]?.message?.content || '';
}
export async function completeEquipmentDraft(equipment: Partial<MasterEquipment>, rawText = '', profileId: AiProfileId = 'omlx-122b'): Promise<EquipmentAiDraft> {
  if (profileId === 'local-parser') {
    const draft = normalizeDraft({ rawText }, equipment, 'local-parser'); draft.notes.push('已使用本地规则解析，未调用模型。'); return draft;
  }
  const profile = (await listAiProfiles()).find(item => item.id === profileId);
  if (!profile?.available) throw new Error(profile?.note || '所选模型当前不可用');
  const prompt = promptFor(equipment, rawText);
  const content = profileId === 'omlx-122b' ? await callOmlx(prompt) : await callOllama(prompt, deepseekModel);
  const draft = normalizeDraft({ ...extractJson(content), rawText }, equipment, profile.provider, profile.model);
  if (draft.audit.validationErrors.length) draft.notes.push(`模型结果需要核对：${draft.audit.validationErrors.join('；')}`);
  return draft;
}
