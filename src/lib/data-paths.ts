import path from 'node:path';

/** Keep mutable business data outside the installed application directory. */
const windowsDataDir = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'BellaEx Quotation', 'data')
  : path.join(process.cwd(), '.data');
export const dataDir = path.resolve(process.env.BELLAEX_DATA_DIR || windowsDataDir);
export const dataPath = (...parts: string[]) => path.join(dataDir, ...parts);
