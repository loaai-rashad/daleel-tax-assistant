// Daleel front end. Every tax number shown comes from /api/rules (kb/rules.json), computed in the browser.
let lang = localStorage.getItem('lang') || 'ar';
let RULES = null;
let current = 'chat';
const history = [];
const profile = JSON.parse(localStorage.getItem('profile') || '{}');
let lastResult = null;
let lastSources = [];
let KB = new Map();
let journeyOpen = null;
const journeyDone = new Set(JSON.parse(localStorage.getItem('journeyDone') || '[]'));
const SCENARIO_INSIGHT = {
  'online-sme': { timelineIds: [], diffId: '' },
  creator: { timelineIds: [], diffId: '' },
  'consultant-90': { timelineIds: [], diffId: '' },
  company: { timelineIds: [], diffId: '' },
  'past-years-dispute': { timelineIds: ['amnesty-law5', 'settlement-10m', 'disputes-2026', 'penalty-cap'], diffId: 'amnesty-vs-alternatives' },
};
const regDone = new Set(JSON.parse(localStorage.getItem('regDone') || '[]'));
const VIEWS = ['chat', 'check', 'creators', 'register', 'more'];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const t = (k) => (I18N[lang][k] ?? I18N.en[k] ?? k);
const L = (o, base = '') => (o ? o[base + lang] ?? o[base + 'en'] ?? '' : '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = () => (lang === 'ar' ? 'ar-EG' : 'en-US');
const fmt = (n) => Math.round(n).toLocaleString(loc());
const pct = (r) => (r * 100).toLocaleString(loc(), { maximumFractionDigits: 2 }) + '%';
const actName = () => RULES?.activities.find((a) => a.id === profile.activity)?.en;
const event = (type, extra = {}) => fetch('/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, activity: actName(), gov: profile.gov, ...extra }) }).catch(() => {});
const saveProfile = () => localStorage.setItem('profile', JSON.stringify(profile));
const fill = (s, o) => s.replace(/\{(\w)\}/g, (m, k) => o[k]);

// ---------------- layout ----------------
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  $$('[data-t]').forEach((el) => (el.textContent = t(el.dataset.t)));
  $$('[data-html]').forEach((el) => (el.innerHTML = t(el.dataset.html)));
  $$('[data-action=lang]').forEach((el) => (el.innerHTML = ic('globe', 'sm') + ' ' + t('langBtn')));
  $$('[data-icon]').forEach((el) => (el.innerHTML = ic(el.dataset.icon)));
  renderAll();
  $$('[data-insight]').forEach(paintInsight);
  show(current, false);
}
function show(view, scroll = true) {
  current = view;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  $$('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#pageTitle').textContent = t('title_' + view);
  if (view === 'register' && !regDone.size) event('registration_started');
  if (location.hash.slice(1) !== view) window.history.replaceState(null, '', location.search + '#' + view);
  if (scroll) window.scrollTo(0, 0);
}
function renderAll() { renderChat(); renderCheck(); renderCreators(); renderRegister(); renderMore(); }

// ---------------- chat ----------------
function starterButtons(list, label, icon) {
  return list.map((q) => `<button data-ask="${esc(q)}"><small>${ic(icon, 'sm')} ${esc(label)}</small>${esc(q)}</button>`).join('');
}
function renderChat() {
  const v = $('#view-chat');
  const msgs = history.map((h) => h.el?.outerHTML || '').join('');
  const cq = RULES?.creators?.['questions_' + lang] || [];
  v.innerHTML = `
    <div class="chat-layout">
      <div class="chat-col">
        <div id="starter" ${history.length ? 'hidden' : ''}>
          <div class="hero">
            <h1>${t('heroTitle')} ${t('heroTitle2')}</h1>
            <p>${t('heroBody')}</p>
            <div class="badges"><span class="badge">${ic('scale', 'sm')}${t('b1')}</span><span class="badge">${ic('calendar', 'sm')}${t('b2')}</span><span class="badge">${ic('phone', 'sm')}${t('b3')}</span><span class="badge">${ic('lock', 'sm')}${t('b4')}</span></div>
          </div>
          <div class="starter-grid">
            ${starterButtons(t('q').slice(0, 2), t('catTax'), 'receipt')}
            ${starterButtons(t('m').slice(0, 2), t('catFear'), 'shield')}
            ${starterButtons(cq.slice(0, 2), t('catCreators'), 'video')}
          </div>
        </div>
        <div class="chat-wrap" id="chat">${msgs}</div>
        <div class="composer noprint">
          <div class="box">
            <button class="mic" id="micBtn" title="Voice" type="button">${ic('mic')}</button>
            <input id="q" autocomplete="off" placeholder="${esc(t('placeholder'))}">
            <button class="btn" id="sendBtn" type="button">${t('send')} ${ic('send', 'sm')}</button>
          </div>
        </div>
      </div>
      <aside class="panel sticky">
        <div class="card"><h4>${t('panelSources')}</h4><div id="srcPanel">${srcPanel()}</div></div>
        <div class="card"><h4>${t('panelHow')}</h4>
          <div class="feat"><div class="i-wrap">${ic('scale')}</div><div><b>${t('f1t')}</b>${t('f1')}</div></div>
          <div class="feat"><div class="i-wrap">${ic('calculator')}</div><div><b>${t('f2t')}</b>${t('f2')}</div></div>
          <div class="feat"><div class="i-wrap">${ic('phone')}</div><div><b>${t('f3t')}</b>${t('f3')}</div></div>
        </div>
      </aside>
    </div>`;
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#sendBtn').click(); });
}
function srcPanel() {
  if (!lastSources.length) return `<div class="muted">${t('panelEmpty')}</div>`;
  return lastSources.map((s) => `<div class="src-card"><span class="n">${s.n}</span><span class="t">${esc(s.title)}</span>
    <div class="meta">${statusTag(s)} ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.cite)}</a>` : esc(s.cite)}</div>
    <div class="meta">${t('effective')} ${esc(dateStr(s.effective))}</div></div>`).join('');
}

function md(text, sources) {
  // Tiny Markdown: **bold**, bullet lines, paragraphs, and [n] citation chips.
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  for (let line of lines) {
    line = line.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/, '<b>$1</b>');
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${li[1]}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (line.trim()) html += `<p>${line}</p>`;
  }
  if (inList) html += '</ul>';
  return html.replace(/\[(\d{1,2})\]/g, (m, n) => (sources?.[n - 1] ? `<span class="cite" data-n="${n}" title="${esc(sources[n - 1].cite)}">${n}</span>` : ''));
}

async function ask(question) {
  question = question.trim();
  if (!question) return;
  if (current !== 'chat') show('chat');
  $('#starter')?.setAttribute('hidden', '');
  const chat = $('#chat');
  const u = document.createElement('div'); u.className = 'msg user'; u.textContent = question; chat.appendChild(u);
  const b = document.createElement('div'); b.className = 'msg bot'; b.innerHTML = `<span class="typing">${t('thinking')}</span>`; chat.appendChild(b);
  history.push({ role: 'user', text: question, el: u });
  const turn = { role: 'assistant', text: '', el: b };
  b.scrollIntoView({ behavior: 'smooth', block: 'end' });
  $('#sendBtn').disabled = true;

  let sources = [], model = '', forceHandoff = false, insight = null;
  const paint = (final) => {
    const handoff = forceHandoff || /\[\[HANDOFF\]\]/.test(turn.text);
    const [body, fu = ''] = turn.text.split(/<<FOLLOWUPS>>|<<FOLLOW/);
    const clean = body.replace(/【(\d+)】/g, '[$1]').replace(/\[\[HANDOFF\]?\]?/g, '').replace(/<+$/, '').trim();
    const followups = fu.replace(/UPS>>/, '').split('\n').map((x) => x.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean).slice(0, 3);
    let html = clean ? md(clean, sources) : `<span class="typing">${t('thinking')}</span>`;
    if (final && sources.length) {
      const used = new Set([...clean.matchAll(/\[(\d{1,2})\]/g)].map((m) => +m[1]));
      const list = sources.filter((s) => used.has(s.n));
      if (list.length) html += `<div class="sources"><b>${t('sources')}</b>${list.map((s) => `<div data-src="${s.n}">[${s.n}] ${statusTag(s)} ${esc(s.title)}: ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.cite)}</a>` : esc(s.cite)} <span class="ref">· ${t('effective')} ${esc(dateStr(s.effective))}</span></div>`).join('')}</div>`;
      html += `<div class="ref" style="margin-top:8px">${ic('info', 'sm')} ${t('disclaimer')}</div>`;
      lastSources = list.length ? list : sources;
      const panel = $('#srcPanel'); if (panel) panel.innerHTML = srcPanel();
    }
    if (final && handoff && RULES?.hotline) {
      const asked = history.filter((h) => h.role === 'user').map((h) => h.text);
      html += `<div class="handoff">${ic('phone', 'sm')} ${t('handoff')}<br><b>${esc(L(RULES.hotline, 'label_'))}</b> · <a href="tel:${esc(RULES.hotline.phone)}">${esc(RULES.hotline.phone)}</a> · <a href="${esc(RULES.hotline.url)}" target="_blank" rel="noopener">${esc(RULES.hotline.url.replace(/^https?:\/\//, ''))}</a>
        <details><summary>${t('handoffSummary')}</summary><div class="ref" style="margin-top:4px">${t('handoffNote')}</div><ul>${asked.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>${actName() ? `<div class="ref">${t('activity')}: ${esc(actName())}</div>` : ''}</details></div>`;
      event('handoff_shown');
    }
    if (final && insight) html += insightShell(insight);
    if (final && followups.length) html += `<div class="chips" style="margin-top:12px">${followups.map((q) => `<button data-ask="${esc(q)}">${ic('reply', 'sm flip')} ${esc(q)}</button>`).join('')}</div>`;
    if (final && model) html += `<div class="model-tag">${esc(model)}</div>`;
    b.innerHTML = html;
    if (final && insight) { const slot = b.querySelector('[data-insight]'); if (slot) paintInsight(slot); }
  };

  try {
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, history: history.slice(0, -1).map(({ role, text }) => ({ role, text })), profile: { activity: actName(), activityId: profile.activity, legal: profile.legal, gov: profile.gov } }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = block.match(/^event: (.+)$/m)?.[1]; const data = JSON.parse(block.match(/^data: (.+)$/m)?.[1] || '{}');
        if (ev === 'sources') { sources = data.sources; forceHandoff = !!data.personal; }
        else if (ev === 'delta') { turn.text += data.text; paint(false); }
        else if (ev === 'model') model = data.model;
        else if (ev === 'insight') {
          insight = data;
          if (insight.journeyId) {
            const j = (RULES?.journeys || []).find((x) => x.id === insight.journeyId);
            if (j) {
              const preset = { ...(j.preset || {}) };
              delete preset.turnover;
              Object.assign(profile, preset, { scenario: j.id });
              saveProfile();
              renderCheck();
            }
          }
        }
        else if (ev === 'error') throw new Error(data.message);
      }
    }
    paint(true);
  } catch (e) {
    b.innerHTML = `<span style="color:var(--bad)">${t('errBusy')}${esc(e.message)}</span>`;
  }
  history.push(turn);
  $('#sendBtn').disabled = false;
  b.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function dateStr(d) { return d ? new Date(d).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
function statusTag(s) {
  if (s.status === 'expired') return `<span class="tag bad">${t('stExpired')} ${esc(dateStr(s.until))}</span>`;
  if (s.status === 'expiring') return `<span class="tag warn">${t('stExpiring')} ${esc(dateStr(s.until))}</span>`;
  if (s.status === 'announced') return `<span class="tag violet">${t('stAnnounced')}</span>`;
  return '';
}

// ---------------- insight cards: timeline + journey ----------------
function defaultInsight() {
  const sc = profile.scenario && SCENARIO_INSIGHT[profile.scenario];
  if (sc) return { journeyId: profile.scenario, timelineIds: sc.timelineIds, diffId: sc.diffId };
  if (profile.activity === 'consultant12') return { journeyId: 'consultant-90', timelineIds: [], diffId: '' };
  if (profile.activity === 'creator') return { journeyId: 'creator', timelineIds: [], diffId: '' };
  if (profile.legal === 'company') return { journeyId: 'company', timelineIds: [], diffId: '' };
  return { journeyId: 'online-sme', timelineIds: [], diffId: '' };
}
function kbItem(id) {
  const e = KB.get(id) || (RULES.timelineExtra || []).find((x) => x.id === id);
  if (!e) return null;
  return { id: e.id, title_en: e.title_en, title_ar: e.title_ar, status: e.status || 'in_force', effective: e.effective || '', expires: e.expires || '', expired: e.expired || '', source: e.source || null, topic: e.topic };
}
function insightShell(insight) {
  return `<div class="insight-slot" data-insight data-journey-id="${esc(insight.journeyId || '')}" data-timeline-ids="${esc((insight.timelineIds || []).join(','))}" data-diff="${esc(insight.diffId || '')}"></div>`;
}
function paintInsight(el) {
  if (!el || !RULES || !KB.size) return;
  const jid = el.dataset.journeyId || '';
  const timelineIds = String(el.dataset.timelineIds || '').split(',').filter(Boolean);
  const diffId = el.dataset.diff || '';
  const items = timelineIds.map(kbItem).filter(Boolean);
  const diff = (RULES.diffs || []).find((d) => d.id === diffId) || null;
  const altItems = (diff?.alt_kb || []).map(kbItem).filter(Boolean);
  const journey = jid ? (RULES.journeys || []).find((j) => j.id === jid) || null : null;
  if (!journey && !items.length) { el.innerHTML = ''; return; }
  const p = Object.assign({ legal: 'individual', activity: RULES.activities?.[0]?.id, registered: 'no', margin: 20 }, profile);
  const hasTurnover = p.turnover !== undefined && p.turnover !== null && p.turnover !== '';
  const result = hasTurnover ? evaluate(p) : null;
  const prevFlow = el.querySelector('.jr-flow');
  const prevScroll = prevFlow ? prevFlow.scrollLeft : null;
  const timelineHtml = items.length && window.DaleelTimeline ? DaleelTimeline.render({ items, diff, altItems, lang, now: Date.now() }) : '';
  const journeyHtml = journey && window.DaleelJourney ? DaleelJourney.render({ journey, journeys: RULES.journeys || [], profile: p, result, kbById: KB, rules: RULES, done: journeyDone, openId: journeyOpen, lang }) : '';
  el.innerHTML = `<div class="insight-head"><span class="eyebrow">${ic('layers', 'sm')} ${t('insightTitle')}</span><span class="ref">${ic('lock', 'sm')} ${t('insightNote')}</span></div>${timelineHtml}${journeyHtml}`;
  if (prevScroll !== null) {
    const flow = el.querySelector('.jr-flow');
    if (flow) flow.scrollLeft = prevScroll;
  }
}
function paintAllInsights() { $$('[data-insight]').forEach(paintInsight); }

// ---------------- eligibility + savings ----------------
function simplifiedFor(turnover) {
  const s = RULES.simplified;
  if (turnover > s.maxTurnover) return null;
  const br = s.brackets.find((x) => turnover <= x.upTo) || s.brackets.at(-1);
  return { rate: br.rate, tax: turnover * br.rate };
}
function personalTax(income) {
  let tax = 0, prev = 0;
  for (const br of RULES.personal.brackets) {
    const top = br.upTo ?? Infinity;
    if (income > prev) tax += (Math.min(income, top) - prev) * br.rate;
    prev = top;
  }
  return tax;
}
function evaluate(p) {
  const act = RULES.activities.find((a) => a.id === p.activity) || RULES.activities[0];
  const turnover = Number(p.turnover) || 0;
  const reasons = [];
  let eligible = true;
  if (!act.simplified) { eligible = false; reasons.push(L(act, 'note_')); }
  if (turnover > RULES.simplified.maxTurnover) { eligible = false; reasons.push(L(RULES.simplified, 'overLimit_')); }
  const simp = eligible ? simplifiedFor(turnover) : null;
  const profit = turnover * (Number(p.margin) || 20) / 100;
  const standard = p.legal === 'company' ? profit * RULES.cit.rate : personalTax(profit);
  const vat = turnover >= RULES.vat.threshold ? 'over' : turnover >= RULES.vat.threshold * RULES.vat.warnAt ? 'near' : null;
  return { act, turnover, eligible, reasons, simp, standard, profit, vat, saving: simp ? Math.max(0, standard - simp.tax) : 0 };
}

function seg(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(([v, label]) => `<button type="button" data-v="${esc(v)}" class="${String(value) === String(v) ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;
}
function renderCheck() {
  if (!RULES) return;
  const p = Object.assign({ legal: 'individual', activity: RULES.activities[0].id, registered: 'no', margin: 20 }, profile);
  Object.assign(profile, p);
  const d = defaultInsight();
  $('#view-check').innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h2>${t('checkTitle')}</h2><div class="muted">${t('checkSub')}</div>
        <label class="field">${t('legal')}${seg('legal', [['individual', t('individual')], ['company', t('company')]], p.legal)}</label>
        <label class="field">${t('activity')}${seg('activity', RULES.activities.map((a) => [a.id, L(a)]), p.activity)}</label>
        <label class="field">${t('registered')}${seg('registered', [['yes', t('yes')], ['no', t('no')]], p.registered)}</label>
        <label class="field">${t('turnover')}<input id="turnover" type="number" inputmode="numeric" min="0" step="1000" value="${esc(p.turnover ?? '')}" placeholder="1,200,000"></label>
        <div class="row"><button class="btn ghost small" id="estBtn" type="button">${ic('cart', 'sm')} ${t('estimate')}</button><button class="btn ghost small" data-go="creators" type="button">${ic('video', 'sm')} ${t('crEst')}</button></div>
        <div id="estimator" hidden></div>
        <label class="field">${t('margin')}: <span id="marginVal" style="color:var(--cyan)">${p.margin}%</span><input id="margin" type="range" min="5" max="60" step="5" value="${p.margin}"></label>
        <label class="field">${t('gov')}<select id="gov"><option value="">${t('govNone')}</option>${RULES.governorates.map((g) => `<option value="${esc(g.en)}" ${p.gov === g.en ? 'selected' : ''}>${esc(L(g))}</option>`).join('')}</select></label>
        <button class="btn" id="calcBtn" type="button" style="width:100%">${t('calc')}</button>
      </div>
      <div class="sticky" id="result">${lastResult ? '' : `<div class="card"><div class="empty"><div class="icon-box">${ic('calculator')}</div>${t('resultEmpty')}</div></div>`}</div>
    </div>
    <div id="checkInsight" class="insight-slot" data-insight data-journey-id="${esc(d.journeyId)}" data-timeline-ids="${esc(d.timelineIds.join(','))}" data-diff="${esc(d.diffId)}"></div>`;
  if (lastResult) showResult();
  paintInsight($('#checkInsight'));
}

function renderEstimator() {
  const e = profile.est || {};
  const box = $('#estimator');
  box.hidden = false;
  box.innerHTML = `<div class="card" style="background:rgba(0,0,0,.2);margin-top:14px">
    <h3 style="margin-top:0">${t('estTitle')}</h3><div class="muted">${t('estSub')}</div>
    <div class="grid-2" style="gap:12px"><label class="field">${t('orders')}<input data-est="orders" type="number" min="0" value="${esc(e.orders ?? '')}" placeholder="120"></label>
    <label class="field">${t('aov')}<input data-est="aov" type="number" min="0" value="${esc(e.aov ?? '')}" placeholder="450"></label>
    <label class="field">${t('cod')}<input data-est="cod" type="number" min="0" value="${esc(e.cod ?? '')}" placeholder="40000"></label>
    <label class="field">${t('wallet')}<input data-est="wallet" type="number" min="0" value="${esc(e.wallet ?? '')}" placeholder="15000"></label></div>
    <label class="field">${t('ads')}<input data-est="ads" type="number" min="0" value="${esc(e.ads ?? '')}" placeholder="3000"></label>
    <div id="estOut"></div></div>`;
  updateEstimate();
}
function updateEstimate() {
  const e = profile.est = profile.est || {};
  $$('[data-est]').forEach((i) => (e[i.dataset.est] = i.value === '' ? undefined : Number(i.value)));
  const fromOrders = (e.orders || 0) * (e.aov || 0) * 12;
  const fromPayments = ((e.cod || 0) + (e.wallet || 0)) * 12;
  const vals = [fromOrders, fromPayments].filter((x) => x > 0);
  const out = $('#estOut');
  if (!out) return;
  if (!vals.length) { out.innerHTML = ''; return; }
  const lo = Math.min(...vals), hi = Math.max(...vals), mid = Math.round((lo + hi) / 2 / 1000) * 1000;
  const adsP = e.ads ? Math.round((e.ads * 12) / mid * 100) : null;
  out.innerHTML = `<div class="kpi"><div class="l">${t('estRange')}</div><div class="v">${fmt(lo)} – ${fmt(hi)}</div></div>
    ${adsP !== null ? `<div class="alert ${adsP > 40 ? 'warn' : 'ok'}">${fill(t('adsCheck'), { p: adsP })}</div>` : ''}
    <button class="btn small" id="useEst" data-v="${mid}" style="margin-top:10px" type="button">${t('useIt')}: ${fmt(mid)}</button>`;
  saveProfile();
}

function compareBars(r) {
  const max = Math.max(r.simp.tax, r.standard, 1);
  const line = (label, v, cls) => `<div class="bar-line"><span>${label}</span><div class="trk"><div class="fl ${cls}" style="width:${Math.max(1.5, (v / max) * 100)}%"></div></div><span class="num">${fmt(v)}</span></div>`;
  return `<div class="compare">${line(lang === 'ar' ? 'النظام المبسط' : 'Simplified', r.simp.tax, '')}${line(lang === 'ar' ? 'النظام العادي' : 'Standard', r.standard, 'alt')}</div>`;
}
function showResult() {
  const r = lastResult = evaluate(profile);
  const S = RULES.simplified;
  let html = `<div class="card glow"><h2>${t('resultTitle')}</h2>
    <div class="alert ${r.eligible ? 'ok' : 'bad'}" style="font-weight:600;font-size:15px">${ic(r.eligible ? 'okc' : 'x')}<span>${r.eligible ? t('eligible') : t('notEligible')}</span></div>
    ${r.reasons.length ? `<div class="muted" style="margin-top:8px">${t('why')}: ${r.reasons.map(esc).join(' · ')}</div>` : ''}`;
  if (r.eligible) {
    html += `${r.saving > 0 ? `<div class="save"><div class="l">${t('youSave')}</div><div class="big">${fmt(r.saving)} <span style="font-size:16px;font-weight:500">${t('perYear')}</span></div></div>` : ''}
      <div class="kpis">
        <div class="kpi"><div class="l">${t('simplifiedTax')}</div><div class="v" style="color:var(--green)">${fmt(r.simp.tax)}</div><div class="ref">${t('rate')} ${pct(r.simp.rate)}</div></div>
        <div class="kpi"><div class="l">${t('standardTax')}</div><div class="v">${fmt(r.standard)}</div><div class="ref">${esc(L(RULES.personal, 'note_'))}</div></div></div>
      ${compareBars(r)}
      <div class="ref" style="margin-top:8px">${esc(L(S, 'basis_'))} · ${esc(S.source.label)}</div>`;
  }
  if (r.vat) html += `<div class="alert warn">${ic('alert')}<div>${r.vat === 'over' ? t('vatAlertOver') : t('vatAlertNear')} (${fmt(RULES.vat.threshold)})<div class="ref">${esc(RULES.vat.source.label)}</div></div></div>`;
  html += `<div class="row" style="margin-top:16px"><button class="btn" id="reportBtn" type="button">${ic('file', 'sm')} ${t('report')}</button><button class="btn ghost" data-go="register" type="button">${t('startReg')} ${ic('arrow', 'sm flip')}</button></div></div>`;
  $('#result').innerHTML = html;
}

function openReport() {
  const r = lastResult; if (!r) return;
  event('report_generated');
  const S = RULES.simplified;
  const steps = RULES.registration.steps.slice(0, 5);
  const refs = [S.source, RULES.vat.source, ...(r.eligible ? [] : [RULES.cit.source]), RULES.registration.source].filter((x, i, a) => x && a.findIndex((y) => y.label === x.label) === i);
  $('#result').innerHTML = `<div class="report" id="report">
    <div class="row" style="justify-content:space-between"><h1>${t('repTitle')}</h1><span class="tag">${t('appName')}</span></div>
    <div class="muted">${t('repDate')}: ${new Date().toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB')}</div>
    <h3>${t('repProfile')}</h3>
    <table>
      <tr><td>${t('legal')}</td><td>${profile.legal === 'company' ? t('company') : t('individual')}</td></tr>
      <tr><td>${t('activity')}</td><td>${esc(L(r.act))}</td></tr>
      <tr><td>${t('turnover')}</td><td>${fmt(r.turnover)}</td></tr>
    </table>
    <h3>${t('repRegime')}</h3>
    <div class="alert ${r.eligible ? 'ok' : 'bad'}">${r.eligible ? t('eligible') : t('notEligible')}</div>
    ${r.eligible ? `<table><tr><td>${t('simplifiedTax')} (${pct(r.simp.rate)})</td><td>${fmt(r.simp.tax)}</td></tr><tr><td>${t('standardTax')}</td><td>${fmt(r.standard)}</td></tr><tr><td>${t('youSave')}</td><td>${fmt(r.saving)}</td></tr></table>` : `<div class="muted">${r.reasons.map(esc).join(' · ')}</div>`}
    ${r.vat ? `<div class="alert warn">${r.vat === 'over' ? t('vatAlertOver') : t('vatAlertNear')}</div>` : ''}
    <h3>${t('repNext')}</h3>
    <ol>${steps.map((s) => `<li>${esc(L(s, 'title_'))}</li>`).join('')}</ol>
    <h3>${t('repRefs')}</h3>
    <ul class="ref">${refs.map((s) => `<li>${esc(s.label)}${s.url ? ` (${esc(s.url)})` : ''}</li>`).join('')}</ul>
    <p class="muted">${t('repNote')}</p>
    <div class="row noprint"><button class="btn" onclick="print()" type="button">${t('print')}</button><button class="btn ghost" id="backBtn" type="button">${t('back')}</button></div>
  </div>`;
  $('#report').scrollIntoView({ behavior: 'smooth' });
}

// ---------------- creators ----------------
function renderCreators() {
  if (!RULES?.creators) return;
  const C = RULES.creators;
  const c = profile.cr || {};
  $('#view-creators').innerHTML = `
    <div class="hero">
      <h1>${t('crTitle')} ${t('crTitle2')}</h1>
      <p>${t('crBody')}</p>
      <div class="platforms"><span>YouTube</span><span>TikTok</span><span>Instagram</span><span>Facebook</span><span>Podcasts</span><span>Blogs</span></div>
    </div>
    <div class="section-title"><h3>${t('crFacts')}</h3></div>
    <div class="grid-2" style="margin-bottom:6px">${C.facts.map((f, i) => `
      <div class="card fact">
        <div class="icon-box">${ic(f.icon)}</div>
        <div><div class="row"><b style="font-size:16px">${esc(L(f, 'title_'))}</b>${f.status === 'announced' ? `<span class="tag violet">${t('stAnnouncedShort')}</span>` : ''}</div>
        <p>${esc(L(f, 'body_'))}</p>
        <div class="ref">${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.ref)}</a>` : esc(f.ref)} · ${t('effective')} ${esc(dateStr(f.effective))}</div></div>
      </div>`).join('')}</div>
    <div class="grid-2" style="margin-top:20px">
      <div class="card">
        <h2>${t('crEst')}</h2>
        <div class="muted" style="margin-top:6px">${t('crEstSub')}</div>
        <div class="grid-2" style="gap:12px">
          <label class="field">${t('crPlatforms')}<input data-cr="usd" type="number" min="0" value="${esc(c.usd ?? '')}" placeholder="800" title="${esc(t('crPlatformsHint'))}"></label>
          <label class="field">${t('crFx')}<input data-cr="fx" type="number" min="0" step="0.1" value="${esc(c.fx ?? '')}" placeholder="—"></label>
          <label class="field">${t('crDeals')}<input data-cr="deals" type="number" min="0" value="${esc(c.deals ?? '')}" placeholder="3"></label>
          <label class="field">${t('crDealAvg')}<input data-cr="dealAvg" type="number" min="0" value="${esc(c.dealAvg ?? '')}" placeholder="15000"></label>
        </div>
        <label class="field">${t('crOther')}<input data-cr="other" type="number" min="0" value="${esc(c.other ?? '')}" placeholder="5000"></label>
      </div>
      <div class="sticky">
        <div class="card glow" id="crOut"></div>
        <div class="card"><h2 style="font-size:16px;margin-bottom:12px">${t('crAsk')}</h2>
          <div class="chips">${(C['questions_' + lang] || []).map((q) => `<button data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>
      </div>
    </div>`;
  updateCreator();
}
function updateCreator() {
  const c = profile.cr = profile.cr || {};
  $$('[data-cr]').forEach((i) => (c[i.dataset.cr] = i.value === '' ? undefined : Number(i.value)));
  saveProfile();
  const out = $('#crOut'); if (!out) return;
  const a = (c.usd || 0) * (c.fx || 0) * 12, b = (c.deals || 0) * (c.dealAvg || 0) * 12, o = (c.other || 0) * 12;
  const total = a + b + o;
  if (!total) { out.innerHTML = `<div class="empty"><div class="icon-box">${ic('video')}</div>${t('crEstSub')}</div>`; return; }
  const simp = total <= RULES.simplified.maxTurnover ? simplifiedFor(total) : null;
  const vat = total >= RULES.vat.threshold ? 'over' : total >= RULES.vat.threshold * RULES.vat.warnAt ? 'near' : null;
  out.innerHTML = `<div class="eyebrow">${t('crAnnual')}</div>
    <div class="big" style="margin:6px 0">${fmt(total)} <span style="font-size:16px;font-weight:500;color:var(--ink-2)">EGP</span></div>
    <div class="ref">${fill(t('crBreak'), { a: fmt(a), b: fmt(b), c: fmt(o) })}</div>
    ${simp ? `<div class="kpi" style="margin-top:14px"><div class="l">${t('crTax')}</div><div class="v" style="color:var(--green)">${fmt(simp.tax)} <span style="font-size:13px;font-weight:500;color:var(--ink-2)">${t('perYear')} · ${pct(simp.rate)}</span></div><div class="ref">${esc(RULES.simplified.source.label)}</div></div>`
      : `<div class="alert bad">${ic('x')}<span>${esc(L(RULES.simplified, 'overLimit_'))}</span></div>`}
    ${vat ? `<div class="alert warn">${ic('alert')}<span>${vat === 'over' ? t('vatAlertOver') : t('vatAlertNear')} (${fmt(RULES.vat.threshold)})</span></div>` : ''}
    <button class="btn" id="crUse" data-v="${Math.round(total)}" type="button" style="margin-top:14px;width:100%">${t('crUse')}</button>`;
}

// ---------------- registration ----------------
function renderRegister() {
  if (!RULES) return;
  const R = RULES.registration;
  const all = R.steps.length;
  $('#view-register').innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h2>${t('regTitle')}</h2>
        <div class="muted">${t('regSub')}</div>
        <div class="progress"><div style="width:${(regDone.size / all) * 100}%"></div></div>
        <div class="ref" style="margin:6px 0 18px">${fill(t('progress'), { a: fmt(regDone.size), b: fmt(all) })}</div>
        <ol class="steps">${R.steps.map((s, i) => `
          <li class="${regDone.has(i) ? 'done' : ''}"><b>${esc(L(s, 'title_'))}</b><div class="muted">${esc(L(s, 'body_'))}</div>
          ${s.ref ? `<div class="ref" style="margin-top:4px">${ic('scale', 'sm')} ${esc(s.ref)}</div>` : ''}
          ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener" class="ref">${esc(s.url.replace(/^https?:\/\//, ''))} ${ic('link', 'sm')}</a>` : ''}
          <div class="act">${regDone.has(i) ? '' : `<button class="btn small ghost" data-step="${i}" type="button">${t('markDone')}</button>`}</div></li>`).join('')}</ol>
        ${regDone.size === all ? `<div class="alert ok">${ic('okc')}<span>${t('regDone')}</span></div>` : ''}
      </div>
      <div class="sticky">
        <div class="card"><h2 style="font-size:16px">${t('docs')}</h2><ul style="padding-inline-start:20px;color:var(--ink-2)">${R.documents.map((d) => `<li style="margin:6px 0">${esc(L(d))}</li>`).join('')}</ul>
          <div class="ref">${esc(R.source.label)}</div></div>
        <div class="card"><div class="feat"><div class="i-wrap">${ic('phone')}</div><div><b>${esc(L(RULES.hotline, 'label_'))}</b><a href="${esc(RULES.hotline.url)}" target="_blank" rel="noopener">${esc(RULES.hotline.url.replace(/^https?:\/\//, ''))}</a></div></div></div>
      </div>
    </div>`;
}

// ---------------- benefits + roadmap ----------------
function renderMore() {
  if (!RULES) return;
  $('#view-more').innerHTML = `
    <a href="/dashboard" class="dash-cta"><div class="icon-box">${ic('chart')}</div><div style="flex:1"><b style="font-size:17px">${t('dashLink')}</b><div class="muted">${t('dashSub')}</div></div><span style="transform:scaleX(${lang === 'ar' ? -1 : 1});display:inline-flex">${ic('arrow')}</span></a>
    <div class="card"><h2>${t('benefitsTitle')}</h2><div class="muted" style="margin-bottom:6px">${t('benefitsSub')}</div>
      <div class="benefits">${RULES.benefits.map((b) => `<div>${ic('check')}<div>${esc(L(b))}<div class="ref" style="margin-top:2px">${esc(b.ref || '')}</div></div></div>`).join('')}</div></div>
    <div class="section-title"><h3>${t('moreTitle')}</h3><span class="muted">${t('ideasSub')}</span></div>
    <div class="grid-3">${RULES.ideas.map((i) => `<div class="card idea">
      <div class="top"><div class="icon-box">${ic(i.icon)}</div><span class="tag ${i.live ? '' : 'soon'}">${i.live ? t('live') : t('soon')}</span></div>
      <b style="font-size:15px">${esc(L(i, 'title_'))}</b>
      <div class="muted">${esc(L(i, 'body_'))}</div>
      ${i.mock === 'whatsapp' ? `<div class="phone">${(i['chat_' + lang] || []).map((m, k) => `<div class="b ${k % 2 ? '' : 'u'}">${esc(m)}</div>`).join('')}</div>` : ''}
    </div>`).join('')}</div>`;
}

// ---------------- events ----------------
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, [data-n], [data-ask]');
  if (!el) return;
  if (el.dataset.ask) return ask(el.dataset.ask);
  if (el.dataset.view) return show(el.dataset.view);
  if (el.dataset.go) return show(el.dataset.go);
  if (el.dataset.action === 'lang') { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('lang', lang); return applyLang(); }
  if (el.classList.contains('cite')) {
    const row = el.closest('.msg')?.querySelector(`[data-src="${el.dataset.n}"]`);
    if (row) { row.classList.add('hl'); setTimeout(() => row.classList.remove('hl'), 1500); }
    return;
  }
  if (el.dataset.jrScenario) {
    const j = (RULES?.journeys || []).find((x) => x.id === el.dataset.jrScenario);
    if (!j) return;
    Object.assign(profile, j.preset, { scenario: j.id });
    saveProfile();
    journeyOpen = null;
    const slot = el.closest('[data-insight]');
    if (slot && slot.id !== 'checkInsight') {
      const sc = SCENARIO_INSIGHT[j.id] || { timelineIds: [], diffId: '' };
      slot.dataset.journeyId = j.id;
      slot.dataset.timelineIds = sc.timelineIds.join(',');
      slot.dataset.diff = sc.diffId;
      paintInsight(slot);
    }
    renderCheck();
    if (current === 'check' && lastResult) showResult();
    return;
  }
  if (el.dataset.jrNode) { journeyOpen = journeyOpen === el.dataset.jrNode ? null : el.dataset.jrNode; paintAllInsights(); return; }
  if (el.dataset.jrDone) {
    const slot = el.closest('[data-insight]');
    const jid = slot?.dataset.journeyId || 'online-sme';
    const key = `${jid}:${el.dataset.jrDone}`;
    if (journeyDone.has(key)) journeyDone.delete(key); else journeyDone.add(key);
    localStorage.setItem('journeyDone', JSON.stringify([...journeyDone]));
    paintAllInsights();
    return;
  }
  const segEl = el.closest('[data-seg]');
  if (segEl) { profile[segEl.dataset.seg] = el.dataset.v; segEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); saveProfile(); return; }
  if (el.id === 'sendBtn') { const v = $('#q').value; $('#q').value = ''; return ask(v); }
  if (el.id === 'estBtn') return renderEstimator();
  if (el.id === 'useEst') { $('#turnover').value = el.dataset.v; profile.turnover = Number(el.dataset.v); $('#estimator').hidden = true; saveProfile(); return; }
  if (el.id === 'crUse') {
    Object.assign(profile, { activity: 'creator', turnover: Number(el.dataset.v) }); saveProfile();
    renderCheck(); show('check'); $('#calcBtn').click(); return;
  }
  if (el.id === 'calcBtn') {
    profile.turnover = Number($('#turnover').value) || 0; profile.gov = $('#gov').value; saveProfile();
    showResult(); event('eligibility_checked');
    paintInsight($('#checkInsight'));
    if (innerWidth < 860) $('#result').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  if (el.id === 'reportBtn') return openReport();
  if (el.id === 'backBtn') return showResult();
  if (el.dataset.step) {
    regDone.add(Number(el.dataset.step)); localStorage.setItem('regDone', JSON.stringify([...regDone]));
    event(regDone.size === RULES.registration.steps.length ? 'registration_completed' : 'registration_step');
    return renderRegister();
  }
  if (el.id === 'micBtn') return voice();
});
document.addEventListener('input', (e) => {
  if (e.target.dataset.est !== undefined) updateEstimate();
  if (e.target.dataset.cr !== undefined) updateCreator();
  if (e.target.id === 'margin') { profile.margin = Number(e.target.value); $('#marginVal').textContent = e.target.value + '%'; saveProfile(); }
});
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v) && v !== current) show(v); });

// Voice input: browser speech recognition where available (Chrome/Edge), Egyptian Arabic by default.
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return alert(lang === 'ar' ? 'المتصفح ده مش بيدعم الإدخال الصوتي. جرب Chrome.' : 'This browser does not support voice input. Try Chrome.');
  const r = new SR(); r.lang = lang === 'ar' ? 'ar-EG' : 'en-US'; r.interimResults = false;
  $('#micBtn').classList.add('rec');
  r.onresult = (ev) => { $('#q').value = ev.results[0][0].transcript; };
  r.onend = () => { $('#micBtn').classList.remove('rec'); if ($('#q').value.trim()) $('#sendBtn').click(); };
  r.start();
}

Promise.all([
  fetch('/api/rules').then((r) => r.json()),
  fetch('/api/kb').then((r) => r.json()).catch(() => ({ entries: [] })),
]).then(([rules, kb]) => {
  RULES = rules;
  KB = new Map((kb.entries || []).map((e) => [e.id, e]));
  const qs = new URLSearchParams(location.search);
  if (qs.get('lang')) lang = qs.get('lang') === 'en' ? 'en' : 'ar';
  // ?sample=1 pre-fills an example online seller (and an example creator), handy for live demos.
  if (qs.get('sample')) {
    Object.assign(profile, { legal: 'individual', activity: 'online', registered: 'no', turnover: 1200000, margin: 25, gov: 'Giza' });
    profile.cr = { usd: 800, fx: 50, deals: 3, dealAvg: 15000, other: 5000 };
  }
  // ?scenario=<id> jumps straight into a journey scenario (e.g. past-years-dispute).
  if (qs.get('scenario')) {
    const j = (RULES.journeys || []).find((x) => x.id === qs.get('scenario'));
    if (j) Object.assign(profile, j.preset, { scenario: j.id });
  }
  const view = location.hash.slice(1);
  current = VIEWS.includes(view) ? view : 'chat';
  applyLang();
  if ((qs.get('sample') || qs.get('scenario')) && current === 'check') showResult();
  if (qs.get('report') && current === 'check') openReport();
  if (qs.get('q')) ask(qs.get('q'));
});
