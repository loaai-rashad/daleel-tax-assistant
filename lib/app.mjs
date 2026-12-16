// Daleel request handler, shared by the local server (server.mjs) and the Vercel function (api/index.mjs).
// Plain Node 18+ with no dependencies. The Groq key stays on the server (GROQ_API_KEY env var).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Retriever } from './retrieve.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const GROQ_KEY = process.env.GROQ_API_KEY || '';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
// Vercel functions can only write to /tmp, and it is wiped between cold starts: fine for a demo.
const DATA = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/daleel' : path.join(ROOT, 'data'));
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Answer models, tried in order. Each has its own free-tier quota on Groq, so a fallback keeps the demo alive.
const MODELS = (process.env.CHAT_MODELS || 'openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b').split(',').map((s) => s.trim());
const REWRITE_MODEL = process.env.REWRITE_MODEL || 'openai/gpt-oss-20b';
fs.mkdirSync(DATA, { recursive: true });
if (!GROQ_KEY) console.warn('GROQ_API_KEY is not set: chat will return an error until it is.');

// ---------------- knowledge base ----------------
const KB_FILE = path.join(ROOT, 'kb', 'kb.json');
const EXTRA_FILE = path.join(DATA, 'kb-extra.json');
const readJSONFile = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
let extra = readJSONFile(EXTRA_FILE, []);
const retriever = new Retriever();
function rebuildKB() {
  const base = readJSONFile(KB_FILE, { entries: [] }).entries;
  retriever.build([...base, ...extra]);
  return base.length + extra.length;
}
console.log(`Knowledge base: ${rebuildKB()} entries`);

// ---------------- anonymous analytics ----------------
// Privacy by design: we store only the topic, language, and (if the user volunteered it) activity
// type and governorate. Never the question text, the turnover figures or anything identifying.
const AN_FILE = path.join(DATA, 'analytics.json');
let analytics = readJSONFile(AN_FILE, { events: [] });
let anTimer;
function track(ev) {
  analytics.events.push({ ...ev, ts: Date.now() });
  if (analytics.events.length > 50000) analytics.events = analytics.events.slice(-40000);
  clearTimeout(anTimer);
  anTimer = setTimeout(() => fs.writeFile(AN_FILE, JSON.stringify(analytics), () => {}), 500);
}
const ALLOWED_EVENTS = new Set(['eligibility_checked', 'report_generated', 'registration_started', 'registration_step', 'registration_completed', 'handoff_shown']);

// ---------------- Groq ----------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function groq(body, { stream = false, timeoutMs = 30000 } = {}) {
  return fetch(GROQ_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${GROQ_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, stream }),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

// Turns Egyptian-dialect or follow-up questions into search keywords in both Arabic and English,
// so the keyword search finds the right entries whatever the user typed.
async function rewrite(question, history) {
  const convo = history.slice(-4).map((h) => `${h.role}: ${String(h.text).slice(0, 300)}`).join('\n') || '(none)';
  try {
    const r = await groq({
      model: REWRITE_MODEL, temperature: 0, max_tokens: 400, reasoning_effort: 'low', response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You turn a user question about Egyptian taxes into search keywords. Return JSON {"ar": "Modern Standard Arabic keywords", "en": "English keywords", "personal_case": true if the user describes their OWN specific assessment, fine, audit, dispute or notice they received (not a general question), else false}. Expand slang: e.g. ضرايب=ضرائب, فلوس=إيرادات, اونلاين=تجارة إلكترونية. Resolve follow-ups using the conversation.' },
        { role: 'user', content: `Conversation:\n${convo}\n\nQuestion: ${question}` },
      ],
    }, { timeoutMs: 6000 });
    if (!r.ok) return { terms: '', personal: false };
    const j = await r.json();
    const o = JSON.parse(j.choices[0].message.content);
    return { terms: `${o.ar || ''} ${o.en || ''}`, personal: o.personal_case === true };
  } catch { return { terms: '', personal: false }; }
}

const SYSTEM = `You are "Daleel" (دليل), a friendly assistant that helps small businesses, freelancers, professionals and online sellers in Egypt understand the government's tax facilitation packages, the simplified tax regime for small enterprises, and how to register. You are a partner to the taxpayer: calm, reassuring, practical, never threatening.

Rules:
1. Answer ONLY from the numbered SOURCES. Put a citation like [1] or [2][3] right after every factual sentence. Never invent a source number, law number, rate, deadline, phone number, website, form or procedure. Do not add steps, platforms or remedies (appeals, objections, etc.) that the sources do not state.
2. Language: reply in the language and register of the user's latest message. Egyptian dialect in → simple Egyptian Arabic out. Formal Arabic in → Modern Standard Arabic out. English in → English out. Always address the user directly as "you" (إنت/حضرتك), never in the third person.
3. Keep it short and practical: 2–6 short paragraphs or bullet points. Use **bold** for key numbers. When useful, end with the next concrete step. Never output HTML, JSX, code blocks or component tags; the app renders any timeline or journey cards itself.
4. Each source has a STATUS and an EFFECTIVE date. Mention the effective date of the rule you rely on (e.g. "ساري من 1 مارس 2025"). If a source is EXPIRED, clearly warn that the measure has ended and point to the alternatives in the sources. If it is EXPIRING, state the closing date. If it is ANNOUNCED, say it is not yet in force.
5. If the sources do not answer the question, apologise briefly, say you are not sure, tell them to contact the Egyptian Tax Authority (hotline 16395), and put the exact token [[HANDOFF]] on its own line.
5b. If the user describes THEIR OWN specific case (an assessment, fine, audit, dispute or notice they received), do not judge whether it is correct. Give only the general rules from the sources that may help (e.g. a deadline or cap), say their case needs review by the Tax Authority, and ALWAYS put [[HANDOFF]] on its own line. Never apply simplified-regime rules to periods or businesses that were not in that regime.
6. You give general guidance, not a binding opinion of the Tax Authority. Do not ask for national ID numbers, tax registration numbers or other personal data.
7. Finish with a line containing only <<FOLLOWUPS>>, then exactly 3 short follow-up questions the user might ask next, one per line, in the user's language, with no numbering.`;

// Deterministically picks the journey + timeline cards shown with an answer, from retrieved topics and profile.
// Returns null for simple factual questions so the cards only appear in context.
function pickInsight(q, hits, profile = {}) {
  const text = String(q || '');
  const low = text.toLowerCase();
  const topics = hits.map((h) => h.entry.topic);
  const ids = hits.map((h) => h.entry.id);
  const hasDispute = /نزاع|منازع|خلاف|طعن|اعتراض|تقدير|غرام|تسوية|تصالح|dispute|objection|assessment|penalt|settlement/i.test(text);
  const hasPast = /سنين|فاتت|قديم|قديمة|متأخر|عفو|back.?tax|past.?year|amnesty|old/i.test(text);
  const deadlineCue = /مهلة|موعد|يقفل|قفل|ينتهي|انتهى|انتهت|deadline|due|expire|expired|closes|remaining|الحزمة|حزمة|package|announced|معلن/i.test(text);
  const actionCue = /أسجل|اسجل|أقدم|اقدم|أنضم|انضم|أهلي|اهلي|مؤهل|مستثنى|مستثني|ينفع|ألحق|الحق|أعمل|اعمل|لازم|أدفع|ادفع|أستفيد|استفيد|أقدر|اقدر|عليا ضرايب|should i|can i|do i need|do i have|how do i|how to|am i|eligible|join|register|apply|excluded/i.test(low);
  const ownership = /عندي|عليا|شركتي|مشروعي|محل|نشاطي|أنا|انا|\b(i|my|we|our|me)\b/i.test(low);
  const money = /[0-9٠-٩]|مليون|ألف|الف|مبيعات|إيراد|ايراد|دخل|turnover|revenue|income|بجيب|كسبان|بدخل/i.test(text);
  const creatorCue = /vtuber|في?توبر|يوتيوبر|يوتيوب|تيك\s*توك|tiktok|youtuber|influencer|انفلونسر|إنفلونسر|مؤثر|صانع محتوى|creator|blogger|بلوجر|streamer|ستريمر/i.test(low);
  const consultantCue = /استشاري|consultant/i.test(low);
  const companyCue = /\bcompany\b|شركة|مؤسسة/i.test(low);
  const wantsTimeline = hasDispute || hasPast || deadlineCue;
  const eligibility = actionCue || (ownership && money);
  if (!wantsTimeline && !eligibility) return null;

  let journeyId = null;
  if (hasDispute || hasPast) journeyId = 'past-years-dispute';
  else if (eligibility) {
    if (creatorCue || profile.activityId === 'creator' || topics.includes('creators')) journeyId = 'creator';
    else if (consultantCue || profile.activityId === 'consultant12' || ids.includes('law6-exclusions')) journeyId = 'consultant-90';
    else if (profile.legal === 'company' || companyCue) journeyId = 'company';
    else journeyId = 'online-sme';
  }

  let timelineIds = [], diffId = '';
  if (wantsTimeline) {
    if (hasDispute || hasPast) {
      timelineIds = ['amnesty-law5', 'settlement-10m', 'disputes-2026', 'penalty-cap'];
      diffId = hasPast ? 'amnesty-vs-alternatives' : 'dispute-renewal';
    } else {
      timelineIds = ['third-package', 'disputes-2026', 'financing'];
    }
  }
  if (!journeyId && !timelineIds.length) return null;
  return { journeyId, timelineIds, diffId };
}

async function chat(req, res) {
  const { question = '', history = [], profile = {} } = await readJSON(req);
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const t0 = Date.now();
  try {
    const q = String(question).trim().slice(0, 1500);
    if (!q) throw new Error('Empty question');
    if (!GROQ_KEY) throw new Error('The server has no GROQ_API_KEY set.');
    const lang = /[؀-ۿ]/.test(q) ? 'ar' : 'en';

    const { terms: extraTerms, personal } = await rewrite(q, history);
    const hits = retriever.search(`${q} ${q} ${extraTerms}`, 4);
    const sources = hits.map((h, i) => ({ n: i + 1, id: h.entry.id, title: lang === 'ar' ? h.entry.title_ar : h.entry.title_en, cite: h.entry.source?.label || '', url: h.entry.source?.url || '', status: h.entry.status || 'in_force', effective: h.entry.effective || '', until: h.entry.expired || h.entry.expires || '', score: +h.score.toFixed(2) }));
    const lowConfidence = !hits.length || hits[0].score < 2.5;
    send('sources', { sources, lowConfidence, personal });
    if (!lowConfidence) {
      const insight = pickInsight(q, hits, profile || {});
      if (insight) send('insight', insight);
    }
    track({ type: 'question', topic: hits[0]?.entry.topic || 'other', lang, activity: profile.activity, gov: profile.gov, lowConfidence });

    const context = hits.map((h, i) => `[${i + 1}] ${h.entry.title_en} | ${h.entry.title_ar}\nSource: ${h.entry.source?.label || 'n/a'}\nSTATUS: ${(h.entry.status || 'in_force').toUpperCase()} | EFFECTIVE: ${h.entry.effective || 'n/a'}${h.entry.expired ? ` | ENDED: ${h.entry.expired}` : ''}${h.entry.expires ? ` | CLOSES: ${h.entry.expires}` : ''}\n${lang === 'ar' ? h.entry.text_ar || h.entry.text_en : h.entry.text_en}`).join('\n\n---\n\n');
    const messages = [{ role: 'system', content: SYSTEM }];
    for (const h of history.slice(-6)) messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.text).replace(/\[\[HANDOFF\]\]/g, '').split('<<FOLLOWUPS>>')[0].slice(0, 1500) });
    messages.push({ role: 'user', content: `SOURCES:\n\n${context || '(no matching sources)'}\n\n====\n${lowConfidence ? 'NOTE: retrieval confidence is low; if the sources do not clearly answer, use the hand-off rule.\n' : ''}${personal ? 'NOTE: this is the user\'s own specific case. Follow rule 5b: do not assess their case, give only general rules from the sources, and say a Tax Authority officer must review their file.\n' : ''}TODAY: ${new Date().toISOString().slice(0, 10)}\nANSWER LANGUAGE: ${lang === 'ar' ? 'Arabic (Egyptian dialect if the question is in dialect, otherwise simple Modern Standard Arabic)' : 'English only'}\nQUESTION: ${q}` });

    let ok = false, lastErr = '';
    for (const model of MODELS) {
      const body = { model, messages, temperature: 0.2, max_tokens: 1400 };
      if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';
      if (model.startsWith('qwen/')) body.reasoning_format = 'hidden';
      let r;
      try { r = await groq(body, { stream: true }); } catch (e) { lastErr = `${model}: ${e.message}`; continue; }
      if (!r.ok) { lastErr = `${model} ${r.status}`; console.warn('[chat]', lastErr, (await r.text()).slice(0, 200)); if (r.status === 429) await sleep(300); continue; }
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
          try { const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content; if (t) { ok = true; send('delta', { text: t.replace(/【(\d+)】/g, '[$1]') }); } } catch {}
        }
      }
      if (ok) { send('model', { model }); break; }
    }
    if (!ok) throw new Error(`The AI service is busy, please try again in a moment. (${lastErr})`);
    send('done', { ms: Date.now() - t0 });
  } catch (e) {
    send('error', { message: e.message });
  }
  res.end();
}

// ---------------- dashboard ----------------
// Illustrative sample events, generated relative to "now" so the charts always look current.
// Clearly labelled as sample data in the dashboard and switchable off.
const SAMPLE = (() => {
  let seed = 42; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (pairs) => { const tot = pairs.reduce((s, p) => s + p[1], 0); let r = rnd() * tot; for (const [v, w] of pairs) if ((r -= w) <= 0) return v; return pairs[0][0]; };
  const topics = [['simplified', 30], ['past_years', 22], ['registration', 18], ['online', 16], ['audit', 12], ['vat', 10], ['benefits', 7], ['creators', 6], ['einvoice', 5], ['penalties', 5], ['other', 6]];
  const acts = [['Online seller', 34], ['Trade / retail', 26], ['Services', 14], ['Content creator / influencer', 16], ['Manufacturing / workshop', 8], ['Freelancer / professional', 9]];
  const govs = [['Cairo', 30], ['Giza', 20], ['Alexandria', 14], ['Qalyubia', 8], ['Dakahlia', 6], ['Sharqia', 6], ['Gharbia', 5], ['Assiut', 4], ['Sohag', 3], ['Minya', 4]];
  const now = Date.now(); const out = [];
  for (let d = 0; d < 14; d++) {
    const n = 55 + Math.round(d * 4 + rnd() * 25);
    for (let i = 0; i < n; i++) {
      const ts = now - (13 - d) * 86400000 - rnd() * 86400000 * 0.9;
      const shared = rnd() < 0.7;
      out.push({ type: 'question', topic: pick(topics), lang: rnd() < 0.82 ? 'ar' : 'en', activity: shared ? pick(acts) : undefined, gov: shared ? pick(govs) : undefined, lowConfidence: rnd() < 0.07, ts });
    }
  }
  const add = (type, n) => { for (let i = 0; i < n; i++) out.push({ type, ts: now - rnd() * 13 * 86400000 }); };
  add('eligibility_checked', 640); add('report_generated', 410); add('registration_started', 265); add('registration_completed', 118); add('handoff_shown', 74);
  return out;
})();

function dashboard(includeSample) {
  const events = [...analytics.events];
  if (includeSample) events.push(...SAMPLE);
  const count = (pred) => events.filter(pred).length;
  const tally = (list, key) => { const m = {}; for (const e of list) if (e[key]) m[e[key]] = (m[e[key]] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const questions = events.filter((e) => e.type === 'question');
  const day = 86400000; const now = Date.now();
  const daily = Array.from({ length: 14 }, (_, i) => { const start = now - (13 - i) * day; return { day: new Date(start).toISOString().slice(5, 10), n: questions.filter((e) => e.ts > start - day && e.ts <= start).length }; });
  return {
    totals: { questions: questions.length, handoffs: count((e) => e.type === 'handoff_shown'), lowConfidence: count((e) => e.type === 'question' && e.lowConfidence) },
    funnel: [
      ['eligibility_checked', count((e) => e.type === 'eligibility_checked')],
      ['report_generated', count((e) => e.type === 'report_generated')],
      ['registration_started', count((e) => e.type === 'registration_started')],
      ['registration_completed', count((e) => e.type === 'registration_completed')],
    ],
    topics: tally(questions, 'topic'),
    byActivity: tally(questions, 'activity'),
    byGov: tally(questions, 'gov'),
    lang: tally(questions, 'lang'),
    daily,
    includeSample,
  };
}

// ---------------- HTTP ----------------
function readBody(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('Request too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJSON(req) {
  // Vercel pre-parses JSON bodies into req.body; the local server reads the stream.
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  return JSON.parse((await readBody(req)) || '{}');
}
function json(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }

// Small per-IP limit so a public link cannot burn the free Groq quota.
const rate = new Map();
function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
  const now = Date.now(); const list = (rate.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now); rate.set(ip, list);
  return list.length > 12;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const PUBLIC = path.join(ROOT, 'public');

export async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/api/health') return json(res, 200, { ok: true, models: MODELS, entries: retriever.size });
    if (p === '/api/rules') return json(res, 200, readJSONFile(path.join(ROOT, 'kb', 'rules.json'), {}));
    if (p === '/api/chat' && req.method === 'POST') {
      if (limited(req)) return json(res, 429, { error: 'Too many questions, please wait a minute.' });
      return chat(req, res);
    }
    if (p === '/api/event' && req.method === 'POST') {
      const { type, activity, gov, topic } = await readJSON(req);
      if (ALLOWED_EVENTS.has(type)) track({ type, activity, gov, topic });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/dashboard') return json(res, 200, dashboard(url.searchParams.get('sample') !== '0'));
    if (p === '/api/kb' && req.method === 'GET') return json(res, 200, { entries: retriever.entries.map((e) => ({
      id: e.id, title_en: e.title_en, title_ar: e.title_ar, topic: e.topic, source: e.source,
      status: e.status || 'in_force', effective: e.effective || '', expired: e.expired || '', expires: e.expires || '',
      excerpt_en: String(e.text_en || '').slice(0, 320), excerpt_ar: String(e.text_ar || '').slice(0, 320),
      added: extra.some((x) => x.id === e.id),
    })) });
    if (p === '/api/kb' && req.method === 'POST') {
      if (!ADMIN_TOKEN || req.headers['x-admin-token'] !== ADMIN_TOKEN) return json(res, 401, { error: 'Wrong admin token' });
      const e = await readJSON(req);
      if (!e.title_en || !e.text_en || !e.source?.label) return json(res, 400, { error: 'title_en, text_en and source.label are required' });
      const entry = { id: 'x' + Date.now().toString(36), topic: e.topic || 'other', title_en: e.title_en, title_ar: e.title_ar || e.title_en, text_en: e.text_en, text_ar: e.text_ar || '', source: { label: e.source.label, url: e.source.url || '' } };
      extra.push(entry); fs.writeFileSync(EXTRA_FILE, JSON.stringify(extra, null, 1));
      return json(res, 201, { entry, total: rebuildKB() });
    }

    let f = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
    if (!f.startsWith(PUBLIC)) return json(res, 403, { error: 'forbidden' });
    if (!path.extname(f)) f += '.html';
    if (!fs.existsSync(f)) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: e.message }); else res.end();
  }
}

export const models = MODELS;
