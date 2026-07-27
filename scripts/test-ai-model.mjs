import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const settingsFile = process.env.OMLX_SETTINGS_FILE || path.join(os.homedir(), '.omlx', 'settings.json');
const baseUrl = (process.env.OMLX_BASE_URL || 'http://127.0.0.1:8008/v1').replace(/\/$/, '');
const model = 'Qwen3.5-122B-A10B-5bit';
const fail = message => { throw new Error(message); };
const settings = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
const apiKey = settings?.auth?.api_key;
if (!apiKey) fail('未读取到本机 oMLX API Key');
const headers = { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` };
const modelsResponse = await fetch(`${baseUrl}/models`, { headers });
if (!modelsResponse.ok) fail(`oMLX 模型列表失败：${modelsResponse.status}`);
const ids = (await modelsResponse.json()).data?.map(item => item.id) || [];
if (!ids.includes(model)) fail(`未发现 ${model}`);
const completion = await fetch(`${baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model, temperature: 0, max_tokens: 160, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: 'Return strict JSON only.' }, { role: 'user', content: 'Return exactly a JSON object with normalized text for: Total  Power : 4KW' }] }) });
if (!completion.ok) fail(`oMLX 校准调用失败：${completion.status}`);
const result = await completion.json();
const content = result.choices?.[0]?.message?.content || '';
try { JSON.parse(content); } catch { fail(`模型没有返回 JSON：${content.slice(0, 160)}`); }
console.log(JSON.stringify({ ok: true, model, jsonResponse: true }, null, 2));
