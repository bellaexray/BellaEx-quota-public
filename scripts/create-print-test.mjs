import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const file = path.join(process.cwd(), '.data', 'quotes.json');
const data = JSON.parse(await fs.readFile(file, 'utf8'));
const source = data.find(quote => (quote.items || []).filter(item => item.included !== false).length >= 5);
if (!source) throw new Error('No quotation with at least five included items was found.');

const test = {
  ...source,
  id: crypto.randomUUID(),
  token: crypto.randomBytes(18).toString('base64url'),
  refNo: 'TEST-PRINT-LOCAL',
  revision: 1,
  status: 'draft',
  customer: 'TEST PRINT - DO NOT SEND',
  project: 'Five Equipment Print Layout',
  createdAt: new Date().toISOString(),
  items: source.items.filter(item => item.included !== false).slice(0, 5)
};
data.push(test);
await fs.writeFile(file, JSON.stringify(data, null, 2));
console.log(JSON.stringify({ id: test.id, token: test.token, items: test.items.length }, null, 2));
