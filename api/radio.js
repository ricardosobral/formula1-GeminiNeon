/**
 * F1 Race Engineer Team Radio TTS endpoint powered by Gemini 3.8 Flash TTS (Interactions REST API).
 *
 * Runs as a Vercel serverless function (and via Vite dev middleware in vite.config.js) so GEMINI_API_KEY
 * never leaves the server. Returns a base64-encoded 24 kHz WAV file that the browser routes through a real
 * WebAudio pit-wall radio DSP chain (bandpass, overdrive, compression, carrier static, squelch beeps).
 *
 * Zero external SDK dependency — calls https://generativelanguage.googleapis.com/v1beta/interactions directly.
 */

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const WRITER_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const WRITER_MODEL = process.env.RADIO_WRITER_MODEL || 'gemini-3.5-flash-lite';
const MODELS = [
  ...(process.env.RADIO_TTS_MODEL ? [process.env.RADIO_TTS_MODEL] : []),
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
];
const DEFAULT_VOICE = process.env.RADIO_TTS_VOICE || 'Alnilam';
const MAX_TEXT = 220;
const REQUIRE_AUTH = process.env.RADIO_REQUIRE_AUTH === 'true';
const LIMIT_SIGNED_IN = Number(process.env.RADIO_DAILY_LIMIT) || 180;
const LIMIT_GUEST = Number(process.env.RADIO_GUEST_DAILY_LIMIT) || 50;

// Acting directions tailored to authentic Formula 1 pit-wall radio delivery (no robotic narration).
const MOOD_STYLES = {
  calm: 'British Formula 1 race engineer on the pit wall, speaking into a close headset mic. Calm, steady, crisp British accent, focused and reassuring, brisk natural conversational cadence, slight realistic pauses, matter-of-fact.',
  pressure: 'British Formula 1 race engineer on the pit wall, speaking into a close headset mic during a tight wheel-to-wheel battle. Composed yet intense, steady and encouraging, keeping the driver calm under pressure, crisp British accent, crisp pacing.',
  excited: 'British Formula 1 race engineer on the pit wall, speaking into a close headset mic. Energized, upbeat, genuinely pleased, slightly faster and punchier, crisp British accent, authentic motorsport adrenaline.',
  urgent: 'British Formula 1 race engineer on the pit wall, speaking into a close headset mic. Sharp, urgent, direct, clipped quick pacing, serious and alert, crisp British accent, zero filler.',
  win: 'British Formula 1 race engineer on the pit wall, speaking into a close headset mic right after crossing the finish line. Ecstatic, triumphant, emotional, cheering with genuine joy and relief, crisp British accent.',
};

// Best-effort per-instance daily cap (API key spending cap in Google Cloud is the hard ceiling).
const used = new Map();
function takeLine(who, limit) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}|${who}`;
  if (used.size > 2000) {
    for (const k of used.keys()) if (!k.startsWith(day)) used.delete(k);
  }
  const n = used.get(key) || 0;
  if (n >= limit) return false;
  used.set(key, n + 1);
  return true;
}

// Small in-memory LRU cache so repeated lines (Test Radio, "Box this lap", "Clean stop") are instant & free.
const CACHE_MAX = 64;
const clipCache = new Map();
function cacheGet(key) {
  const hit = clipCache.get(key);
  if (!hit) return null;
  clipCache.delete(key);
  clipCache.set(key, hit);
  return hit;
}
function cacheSet(key, val) {
  if (clipCache.has(key)) clipCache.delete(key);
  clipCache.set(key, val);
  if (clipCache.size > CACHE_MAX) {
    const oldest = clipCache.keys().next().value;
    clipCache.delete(oldest);
  }
}

async function playerOf(idToken) {
  const key = process.env.VITE_FIREBASE_API_KEY;
  if (!key || typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 4096) return null;
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const uid = (await r.json())?.users?.[0]?.localId;
    return typeof uid === 'string' && uid ? uid : null;
  } catch {
    return null;
  }
}

function extractAudio(data) {
  if (data?.output_audio?.data) {
    return { data: data.output_audio.data, mimeType: data.output_audio.mime_type || 'audio/wav' };
  }
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  let found = null;
  for (const st of steps) {
    if (st?.type !== 'model_output' || !Array.isArray(st.content)) continue;
    for (const part of st.content) {
      if (part?.type === 'audio' && typeof part.data === 'string' && part.data.length > 0) {
        found = { data: part.data, mimeType: part.mime_type || 'audio/wav' };
      }
    }
  }
  return found;
}

/**
 * Quickly rewrite a routine/conversational callout into a fresh, natural pit-wall sentence grounded in live telemetry,
 * avoiding openings/phrases from the driver's last few messages. Tight 2.4 s timeout; falls back to `draft` on any issue.
 */
async function craftFreshLine(apiKey, draft, mood, context, recent) {
  if (!context || typeof context !== 'string' || !context.trim()) return draft;
  const recentList = Array.isArray(recent)
    ? recent.filter((s) => typeof s === 'string' && s.trim()).slice(-6).map((s) => `- ${s.trim().slice(0, 120)}`).join('\n')
    : '';
  const prompt = [
    'You are a real British Formula 1 race engineer speaking over team radio from the pit wall.',
    `Mood: ${mood}.`,
    `Live telemetry: ${context.trim().slice(0, 360)}`,
    `Suggested intent (do NOT copy verbatim): ${draft}`,
    recentList ? `Recent lines you already said (do NOT repeat their opening, wording, or structure):\n${recentList}` : '',
    'Write ONE short, natural, human F1 radio line (7 to 18 words).',
    'Rules: stay strictly faithful to the exact numbers and facts in telemetry (never invent gaps, laps, tyres, or rivals). Never say "mega" or "quick update". Vary your phrasing and angle (e.g. gap trend, pace, battery, tyre management, reassurance). Output ONLY the plain spoken sentence, no quotes, no speaker label, no stage directions.',
  ].filter(Boolean).join('\n');
  try {
    const r = await fetch(`${WRITER_URL}/${encodeURIComponent(WRITER_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.92,
          maxOutputTokens: 56,
        },
      }),
      signal: AbortSignal.timeout(2400),
    });
    if (!r.ok) return draft;
    const data = await r.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const out = parts.filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join(' ')
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .replace(/^(race engineer|engineer|radio)\s*:\s*/i, '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TEXT);
    return out.length >= 12 ? out : draft;
  } catch {
    return draft;
  }
}

export async function radioReply(body, { uid = null, ip = 'guest', devOpen = false } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { status: 503, json: { error: 'no_key', message: 'Gemini radio voice is not configured (missing GEMINI_API_KEY).' } };
  }
  if (REQUIRE_AUTH && !uid && !devOpen) {
    return { status: 401, json: { error: 'sign_in', message: 'Sign in to use the Gemini race engineer voice.' } };
  }

  const rawText = typeof body?.text === 'string' ? body.text : '';
  const draft = rawText.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  if (!draft || draft.length < 2) {
    return { status: 400, json: { error: 'empty', message: 'Missing radio message text.' } };
  }
  const mood = MOOD_STYLES[body?.mood] ? body.mood : 'calm';
  const style = MOOD_STYLES[mood];
  const voice = DEFAULT_VOICE;

  const wantRewrite = Boolean(body?.rewrite && body?.context);
  if (!wantRewrite) {
    const cacheKey = `${voice}|${mood}|${draft.toLowerCase()}`;
    const cached = cacheGet(cacheKey);
    if (cached) {
      return { status: 200, json: { ...cached, cached: true } };
    }
  }

  const who = uid ? `u:${uid}` : `ip:${String(ip || 'guest').slice(0, 64)}`;
  const limit = uid || devOpen ? LIMIT_SIGNED_IN : LIMIT_GUEST;
  if (!takeLine(who, limit)) {
    return { status: 429, json: { error: 'limit', message: 'Daily radio voice limit reached; showing subtitles.' } };
  }

  const text = wantRewrite
    ? await craftFreshLine(apiKey, draft, mood, body.context, body.recent)
    : draft;
  const cacheKey = `${voice}|${mood}|${text.toLowerCase()}`;
  const cachedAfter = cacheGet(cacheKey);
  if (cachedAfter) {
    return { status: 200, json: { ...cachedAfter, text, cached: true } };
  }

  const deadline = Date.now() + 20_000;
  let lastErr = 'TTS request failed';

  for (const model of MODELS) {
    const remMs = deadline - Date.now();
    if (remMs < 2500) break;
    try {
      const r = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model,
          input: [{
            type: 'user_input',
            content: [{
              type: 'text',
              text,
              annotations: [{ type: 'speech_metadata', style }],
            }],
          }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: {
            speech_config: [{ voice }],
          },
        }),
        signal: AbortSignal.timeout(Math.min(12_000, remMs)),
      });
      if (r.status === 401 || r.status === 403) {
        return { status: 503, json: { error: 'no_key', message: 'Gemini API key was refused.' } };
      }
      if (r.status === 404) {
        lastErr = `${model} unavailable (404)`;
        continue;
      }
      if (r.status === 429) {
        return { status: 429, json: { error: 'busy', message: 'Gemini voice is busy right now.' } };
      }
      if (!r.ok) {
        const snippet = (await r.text()).slice(0, 220);
        console.error('radio-tts:', model, r.status, snippet);
        lastErr = `${model} HTTP ${r.status}`;
        continue;
      }
      const data = await r.json();
      const audio = extractAudio(data);
      if (audio) {
        const payload = { audio: audio.data, mimeType: audio.mimeType, model, voice, text };
        cacheSet(cacheKey, payload);
        return { status: 200, json: { ...payload, cached: false } };
      }
      console.error('radio-tts:', model, 'no audio in response');
      lastErr = `${model} returned no audio`;
    } catch (err) {
      lastErr = `${model} ${err?.name || 'error'}`;
      console.error('radio-tts:', model, err?.name, err?.message);
    }
  }

  return { status: 502, json: { error: 'tts_failed', message: lastErr } };
}

export const config = { maxDuration: 25 };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method' });
    return;
  }
  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body); } catch { return null; } })()
    : req.body;
  if (!body || JSON.stringify(body).length > 4096) {
    res.status(413).json({ error: 'size', message: 'Radio payload too large.' });
    return;
  }
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const uid = token ? await playerOf(token) : null;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || req.socket?.remoteAddress || 'guest';
  const out = await radioReply(body, { uid, ip });
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.status).json(out.json);
}
