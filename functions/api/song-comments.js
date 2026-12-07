const classicSongs = new Set(['perdida', 'qtvb', 'dice-que-me-quiere', 'quitame-el-estres']);
const fields = 'id, name, message';
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function publicSong(db, song) {
  if (classicSongs.has(song)) return true;
  const match = /^(track|release)-([1-9]\d{0,14})$/.exec(song);
  if (!match) return false;
  const query = match[1] === 'track'
    ? `SELECT 1 FROM studio_store WHERE published=1 AND upload_id=?
       UNION ALL SELECT 1 FROM studio_album_tracks t JOIN studio_albums a ON a.id=t.album_id
       WHERE a.published=1 AND t.upload_id=? LIMIT 1`
    : `SELECT 1 FROM music_releases WHERE id=? AND published=1 AND datetime(release_at)<=datetime('now')`;
  const id = Number(match[2]);
  return Boolean(await db.prepare(query).bind(...(match[1] === 'track' ? [id, id] : [id])).first());
}

async function ensureTable(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS song_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, song TEXT NOT NULL, name TEXT NOT NULL,
      message TEXT NOT NULL, sender TEXT NOT NULL, posted INTEGER NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS song_comments_thread ON song_comments(song,id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS song_comments_sender ON song_comments(sender,posted)')
  ]);
}

async function list(db, song, before) {
  const rows = await db.prepare(`SELECT ${fields} FROM song_comments
    WHERE song=? AND id<? ORDER BY id DESC LIMIT 21`).bind(song, before).all();
  return reply({ comments: rows.results.slice(0, 20), more: rows.results.length > 20 });
}

async function post(db, song, request) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ error: 'Origin unavailable' }, 403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply({}, 415);
  const reader = request.body?.getReader();
  if (!reader) return reply({}, 400);
  let size = 0;
  const parts = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8192) { await reader.cancel(); return reply({}, 413); }
    parts.push(value);
  }
  let data;
  try { data = JSON.parse(await new Blob(parts).text()); } catch { return reply({}, 400); }
  const name = typeof data?.name === 'string' ? data.name.trim() : '';
  const message = typeof data?.message === 'string' ? data.message.trim() : '';
  if (!name || name.length > 40 || !message || message.length > 500) return reply({}, 400);

  const day = new Date().toISOString().slice(0, 10);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day + '/' + ip));
  const sender = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const comment = await db.prepare(`INSERT INTO song_comments(song,name,message,sender,posted)
    SELECT ?,?,?,?,unixepoch() WHERE NOT EXISTS (
      SELECT 1 FROM song_comments WHERE sender=? AND posted>unixepoch()-30
    ) RETURNING ${fields}`).bind(song, name, message, sender, sender).first();
  return comment ? reply({ comment }, 201) : reply({}, 429);
}

export async function onRequest({ env, request }) {
  if (!['GET','POST'].includes(request.method)) return reply({}, 405);
  const params = new URL(request.url).searchParams;
  const song = params.get('song') || '';
  const before = Number(params.get('before') ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) return reply({}, 400);
  try {
    if (!env.DB) return reply({}, 503);
    if (!(await publicSong(env.DB, song))) return reply({}, 404);
    const serve = () => request.method === 'GET' ? list(env.DB, song, before) : post(env.DB, song, request);
    // Initialize older installations before consuming a POST body.
    try { await env.DB.prepare('SELECT id FROM song_comments LIMIT 0').all(); }
    catch (error) {
      if (!String(error).includes('no such table')) throw error;
      await ensureTable(env.DB);
    }
    return await serve();
  } catch (error) {
    console.error('Song comments unavailable', error.message);
    return reply({}, 503);
  }
}
