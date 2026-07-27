import fs from 'node:fs/promises';
import path from 'node:path';

/** JSON reads only fall back when the file is genuinely absent; corruption must be visible. */
export async function readJsonFile<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) as T; }
  catch (error: any) {
    if (error?.code === 'ENOENT') return fallback;
    throw new Error(`Cannot read ${path.basename(file)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** A same-directory rename prevents an interrupted write from truncating business JSON. */
export async function writeJsonFile(file: string, value: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    const previous = await fs.readFile(file);
    const backups = path.join(path.dirname(file), 'backups');
    await fs.mkdir(backups, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.writeFile(path.join(backups, `${path.basename(file)}.${stamp}.bak`), previous);
    // Keep recent recovery points without letting frequent autosaves grow forever.
    const prefix = `${path.basename(file)}.`;
    const entries = (await fs.readdir(backups)).filter(name => name.startsWith(prefix) && name.endsWith('.bak')).sort();
    const surplus = entries.slice(0, Math.max(0, entries.length - 40));
    await Promise.all(surplus.map(name => fs.rm(path.join(backups, name), { force: true })));
  } catch (error: any) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(temporary, file);
}
