// A "booth" is one photo strip shared by two people.
//   POST /api/booth                 -> person 1 uploads their 4 frames (+ colour theme), gets { id }
//   GET  /api/booth?id=ID           -> { status, a, b, createdAt, theme }
//   GET  /api/booth?id=ID&status=1  -> { status }   (cheap, used for polling)
//   POST /api/booth?id=ID           -> person 2 uploads their 4 frames (once only)
import { randomBytes } from 'node:crypto';
import { readJson, writeJsonOnce } from '../lib/store.js';

const FRAMES = 4;
const THEMES = ['cyanotype', 'noir', 'rose', 'tea', 'moss', 'lilac'];
const DEFAULT_THEME = 'cyanotype';
const ID_RE = /^[a-z0-9]{12}$/;
const DATA_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_BODY = 3_000_000; // Vercel's own limit is 4.5 MB
const MAX_FRAME = 600_000;

const send = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const aKey = (id) => `booths/${id}/a.json`;
const bKey = (id) => `booths/${id}/b.json`;

function newId() {
  let id = '';
  for (const byte of randomBytes(12)) id += (byte % 36).toString(36);
  return id; // 36^12 combinations: not guessable
}

function validFrames(frames) {
  return (
    Array.isArray(frames) &&
    frames.length === FRAMES &&
    frames.every((f) => typeof f === 'string' && f.length <= MAX_FRAME && DATA_URL.test(f))
  );
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id') ?? '';
    if (!ID_RE.test(id)) return send({ error: 'invalid_id' }, 400);

    if (url.searchParams.get('status')) {
      const b = await readJson(bKey(id));
      return send({ id, status: b ? 'complete' : 'waiting' });
    }

    const a = await readJson(aKey(id));
    if (!a) return send({ error: 'not_found' }, 404);
    const b = await readJson(bKey(id));
    return send({
      id,
      status: b ? 'complete' : 'waiting',
      createdAt: a.createdAt,
      theme: a.theme ?? DEFAULT_THEME,
      a: a.frames,
      b: b ? b.frames : null,
    });
  } catch (err) {
    console.error(err);
    return send({ error: 'storage_error' }, 500);
  }
}

export async function POST(request) {
  try {
    const url = new URL(request.url);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return send({ error: 'too_large' }, 413);

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send({ error: 'bad_json' }, 400);
    }
    if (!validFrames(body?.frames)) return send({ error: 'bad_frames' }, 400);

    const id = url.searchParams.get('id');

    // Person 1: create a new booth.
    if (id === null) {
      const theme = body.theme ?? DEFAULT_THEME;
      if (!THEMES.includes(theme)) return send({ error: 'bad_theme' }, 400);
      for (let attempt = 0; attempt < 3; attempt++) {
        const fresh = newId();
        const ok = await writeJsonOnce(aKey(fresh), {
          frames: body.frames,
          theme,
          createdAt: new Date().toISOString(),
        });
        if (ok) return send({ id: fresh }, 201);
      }
      return send({ error: 'id_collision' }, 500);
    }

    // Person 2: finish an existing booth.
    if (!ID_RE.test(id)) return send({ error: 'invalid_id' }, 400);
    if (!(await readJson(aKey(id)))) return send({ error: 'not_found' }, 404);
    const ok = await writeJsonOnce(bKey(id), {
      frames: body.frames,
      createdAt: new Date().toISOString(),
    });
    if (!ok) return send({ error: 'already_complete' }, 409);
    return send({ id, status: 'complete' });
  } catch (err) {
    console.error(err);
    return send({ error: 'storage_error' }, 500);
  }
}
