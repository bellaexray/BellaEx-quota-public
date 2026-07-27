import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const baseUrl = process.env.CATALOG_TEST_BASE_URL || 'http://127.0.0.1:4321';
const libraryFile = path.join(root, '.data', 'library.json');
const calibrationFile = path.join(root, '.data', 'catalog-calibrations.json');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bellaex-batch-calibration-test-'));
const assert = (value, message) => { if (!value) throw new Error(message); };
async function snapshot(file, name) { try { await fs.cp(file, path.join(temporary, name)); return true; } catch (error) { if (error?.code === 'ENOENT') return false; throw error; } }
async function restore(file, name, existed) { await fs.rm(file, { force: true }); if (existed) await fs.cp(path.join(temporary, name), file); }
const json = response => response.json().catch(() => ({}));

async function runRound(job) {
  let current = job;
  while (current.items.some(item => item.round === current.currentRound && ['queued', 'running'].includes(item.status))) {
    const response = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}/run-next`, { method: 'POST', headers: { Origin: baseUrl } });
    current = await json(response); assert(response.ok, current.error || '校准轮次执行失败');
  }
  return current;
}
async function settleRound(job) {
  for (const item of job.items.filter(entry => entry.round === job.currentRound && entry.status === 'ready')) {
    const response = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}/reject`, { method: 'POST', headers: { 'content-type': 'application/json', Origin: baseUrl }, body: JSON.stringify({ itemId: item.id }) });
    const result = await json(response); assert(response.ok, result.error || '无法确认本轮建议');
  }
  return fetch(`${baseUrl}/api/catalog/calibrations/${job.id}`).then(json);
}

async function main() {
  assert((await fetch(`${baseUrl}/admin/catalog`)).ok, '本地服务未启动');
  const existed = { library: await snapshot(libraryFile, 'library.json'), calibration: await snapshot(calibrationFile, 'catalog-calibrations.json') };
  try {
    await fs.writeFile(libraryFile, JSON.stringify({ schemaVersion: 3, masters: [], projects: [], parameterDictionary: [], solutions: [], settings: { operatorName: '批量校准测试' } }));
    await fs.rm(calibrationFile, { force: true });
    const masters = [];
    for (let index = 1; index <= 50; index++) {
      const response = await fetch(`${baseUrl}/api/catalog`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ description: `Batch test mill ${index}`, nameZh: `批量测试设备 ${index}`, model: `BATCH-${String(index).padStart(3, '0')}`, reviewStatus: 'pending', sections: { technical: [{ label: 'Total Power', value: '4KW' }] }, sectionsZh: { technical: [{ label: '总电机功率', value: '4KW' }] } }) });
      const saved = await json(response); const latest = saved.at?.(-1); assert(response.ok && latest?.id, '无法创建批量测试设备'); masters.push(latest.id);
    }
    const created = await fetch(`${baseUrl}/api/catalog/calibrations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ masterIds: masters, profileId: 'local-parser' }) });
    let job = await json(created); assert(created.ok, job.error || '无法创建批量校准任务'); assert(job.items.length === 50 && job.totalRounds === 3 && job.roundSize === 20, '50 台没有建立 3 个校准轮次');
    job = await runRound(job); assert(job.status === 'waiting-review' && job.currentRound === 1, '第一轮没有停在待确认状态'); assert(job.items.filter(item => item.round === 1 && item.status === 'ready').length === 20, '第一轮没有处理 20 台');
    job = await settleRound(job); const continued1 = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}/continue`, { method: 'POST', headers: { Origin: baseUrl } }); job = await json(continued1); assert(continued1.ok && job.currentRound === 2, '无法继续第二轮');
    job = await runRound(job); assert(job.status === 'waiting-review' && job.items.filter(item => item.round === 2 && item.status === 'ready').length === 20, '第二轮没有处理 20 台');
    job = await settleRound(job); const continued2 = await fetch(`${baseUrl}/api/catalog/calibrations/${job.id}/continue`, { method: 'POST', headers: { Origin: baseUrl } }); job = await json(continued2); assert(continued2.ok && job.currentRound === 3, '无法继续第三轮');
    job = await runRound(job); assert(job.items.filter(item => item.round === 3 && item.status === 'ready').length === 10, '第三轮没有处理剩余 10 台');
    console.log(JSON.stringify({ ok: true, devices: 50, rounds: job.totalRounds, sequence: [20, 20, 10], finalRoundReady: 10 }, null, 2));
  } finally {
    await restore(libraryFile, 'library.json', existed.library); await restore(calibrationFile, 'catalog-calibrations.json', existed.calibration); await fs.rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
