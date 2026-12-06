// Tiny JSON store.
//  - On Vercel (or when Blob credentials are present): private Vercel Blob.
//  - Otherwise: plain files in ./.data  (so `npm run dev` works with zero setup).
import { promises as fs } from 'node:fs';
import path from 'node:path';

const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const LOCAL_DIR = path.resolve(process.cwd(), '.data');

export const storageMode = useBlob ? 'vercel-blob' : 'local-disk';

/** Read a JSON document, or null if it does not exist. */
export async function readJson(key) {
  if (useBlob) {
    const { get } = await import('@vercel/blob');
    const res = await get(key, { access: 'private', useCache: false });
    if (!res || res.statusCode !== 200) return null;
    return JSON.parse(await new Response(res.stream).text());
  }
  try {
    return JSON.parse(await fs.readFile(path.join(LOCAL_DIR, key), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Write a JSON document only if it does not exist yet. Returns false if it already did. */
export async function writeJsonOnce(key, data) {
  const body = JSON.stringify(data);
  if (useBlob) {
    const { put } = await import('@vercel/blob');
    try {
      await put(key, body, {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
      return true;
    } catch (err) {
      if (/already exists/i.test(String(err?.message))) return false;
      throw err;
    }
  }
  const file = path.join(LOCAL_DIR, key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(file, body, { flag: 'wx' });
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
}
