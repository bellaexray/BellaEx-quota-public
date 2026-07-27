import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const baseUrl = process.env.IMPORT_TEST_BASE_URL || 'http://127.0.0.1:4321';
const preferredInputFile = process.env.PRODUCT_IMPORT_FILE || path.join(os.homedir(), 'BellaEx', '00_Inbox', 'F250.xlsx');
const root = process.cwd();
const batchesFile = path.join(root, '.data', 'catalog-imports.json');
const importsDir = path.join(root, '.data', 'imports');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function resolveInputFile() {
  try { await fs.access(preferredInputFile); return preferredInputFile; } catch {}
  if (process.env.PRODUCT_IMPORT_FILE) return preferredInputFile;
  const entries = await fs.readdir(importsDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries.filter(item => item.isDirectory())) {
    const candidate = path.join(importsDir, entry.name, 'F250.xlsx');
    try { await fs.access(candidate); return candidate; } catch {}
  }
  return preferredInputFile;
}

async function main() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bellaex-import-test-'));
  const snapshot = async (file, name) => { try { await fs.cp(file, path.join(temporary, name), { recursive: true }); return true; } catch (error) { if (error?.code === 'ENOENT') return false; throw error; } };
  const batches = await snapshot(batchesFile, 'catalog-imports.json'); const imports = await snapshot(importsDir, 'imports');
  const restore = async (name, target, existed) => { await fs.rm(target, { recursive: true, force: true }); if (existed) await fs.cp(path.join(temporary, name), target, { recursive: true }); };
  try {
  const inputFile = await resolveInputFile();
  const buffer = await fs.readFile(inputFile).catch(() => {
    throw new Error(`找不到待测 Excel：${inputFile}\n可用 PRODUCT_IMPORT_FILE=/绝对路径/文件.xlsx 指定文件。`);
  });
  const form = new FormData();
  form.append('file', new File([buffer], path.basename(inputFile), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const response = await fetch(`${baseUrl}/api/catalog/product-import`, { method: 'POST', headers: { Origin: baseUrl }, body: form });
  const result = await response.json().catch(() => ({}));
  assert(response.ok, result.error || `产品资料解析接口失败：${response.status}`);
  assert(Array.isArray(result.candidates) && result.candidates.length > 0, '未识别到任何设备候选');
  const first = result.candidates[0];
  assert(first.description || first.nameZh, '候选缺少中英文名称');
  assert(first.model, '候选缺少型号');
  assert((first.sections?.features?.length || 0) + (first.sections?.technical?.length || 0) > 0, '候选缺少英文结构化资料');
  assert((first.sectionsZh?.features?.length || 0) + (first.sectionsZh?.technical?.length || 0) > 0, '候选缺少中文结构化资料');
  const blankPairs = ['technical', 'configuration'].flatMap(section => [
    ...(first.sections?.[section] || []),
    ...(first.sectionsZh?.[section] || [])
  ]).filter(row => row && typeof row === 'object' && !String(row.value || '').trim());
  assert(blankPairs.length === 0, `候选存在只有标签没有数值的参数：${blankPairs.map(row => row.label).join('、')}`);
  console.log(JSON.stringify({
    file: inputFile,
    candidates: result.candidates.length,
    report: result.report,
    first: {
      description: first.description,
      nameZh: first.nameZh,
      model: first.model,
      family: first.family,
      englishFields: (first.sections?.features?.length || 0) + (first.sections?.technical?.length || 0),
      chineseFields: (first.sectionsZh?.features?.length || 0) + (first.sectionsZh?.technical?.length || 0),
      configurationPairs: (first.sections?.configuration?.length || 0) + (first.sectionsZh?.configuration?.length || 0),
    },
  }, null, 2));
  } finally {
    await restore('catalog-imports.json', batchesFile, batches);
    await restore('imports', importsDir, imports);
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
