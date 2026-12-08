// Daleel front end. Every tax number shown comes from /api/rules (kb/rules.json), computed in the browser.
let lang = localStorage.getItem('lang') || 'ar';
let RULES = null;
const history = [];
const profile = JSON.parse(localStorage.getItem('profile') || '{}');
let lastResult = null;
const regDone = new Set(JSON.parse(localStorage.getItem('regDone') || '[]'));

const $ = (s, el = document) => el.querySelector(s);
const t = (k) => (I18N[lang][k] ?? I18N.en[k] ?? k);
const L = (o, base = '') => (o ? o[base + lang] ?? o[base + 'en'] ?? '' : '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
const pct = (r) => (r * 100).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 }) + '%';
const actName = () => RULES?.activities.find((a) => a.id === profile.activity)?.en;
const event = (type, extra = {}) => fetch('/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, activity: actName(), gov: profile.gov, ...extra }) }).catch(() => {});
const saveProfile = () => localStorage.setItem('profile', JSON.stringify(profile));

// ---------------- layout ----------------
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = t(el.dataset.t)));
  $('#langBtn').textContent = t('langBtn');
  $('#q').placeholder = t('placeholder');
  $('#sendBtn').textContent = t('send');
  renderAll();
}
function show(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#composer').style.display = view === 'chat' ? 'flex' : 'none';
  if (view === 'register' && !regDone.size) event('registration_started');
  window.scrollTo(0, 0);
}
function renderAll() { renderChat(); renderCheck(); renderRegister(); renderMore(); }

// ---------------- chat ----------------
function renderChat() {
  const v = $('#view-chat');
  const msgs = history.map((h) => h.el?.outerHTML || '').join('');
  v.innerHTML = `
    <div class="card">
      <h2>${t('welcomeTitle')}</h2>
      <div>${t('welcomeBody')}</div>
      <div class="muted" style="margin-top:8px">${t('privacy')}</div>
    </div>
    <div class="card" id="starter" ${history.length ? 'hidden' : ''}>
      <h3 style="margin-top:0">${t('suggested')}</h3>
      <div class="chips">${t('q').map((q) => `<button data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <h3>${t('myths')}</h3>
      <div class="chips">${t('m').map((q) => `<button data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    </div>
    <div class="chat-wrap" id="chat">${msgs}</div>`;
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
  show('chat');
  $('#starter')?.setAttribute('hidden', '');
  const chat = $('#chat');
  const u = document.createElement('div'); u.className = 'msg user'; u.textContent = question; chat.appendChild(u);
  const b = document.createElement('div'); b.className = 'msg bot'; b.innerHTML = `<span class="typing">${t('thinking')}</span>`; chat.appendChild(b);
  history.push({ role: 'user', text: question, el: u });
  const turn = { role: 'assistant', text: '', el: b };
  b.scrollIntoView({ behavior: 'smooth', block: 'end' });
  $('#sendBtn').disabled = true;

  let sources = [], model = '', forceHandoff = false;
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
      html += `<div class="ref" style="margin-top:6px">ℹ️ ${t('disclaimer')}</div>`;
    }
    if (final && handoff && RULES?.hotline) {
      const asked = history.filter((h) => h.role === 'user').map((h) => h.text);
      html += `<div class="handoff">☎️ ${t('handoff')}<br><b>${esc(L(RULES.hotline, 'label_'))}</b> · <a href="tel:${esc(RULES.hotline.phone)}">${esc(RULES.hotline.phone)}</a> · <a href="${esc(RULES.hotline.url)}" target="_blank" rel="noopener">${esc(RULES.hotline.url.replace(/^https?:\/\//, ''))}</a>
        <details style="margin-top:6px"><summary>${t('handoffSummary')}</summary><div class="ref" style="margin-top:4px">${t('handoffNote')}</div><ul>${asked.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>${profile.activity ? `<div class="ref">${t('activity')}: ${esc(profile.activity)}</div>` : ''}</details></div>`;
      event('handoff_shown');
    }
    if (final && followups.length) html += `<div class="chips" style="margin-top:8px">${followups.map((q) => `<button data-ask="${esc(q)}">↩︎ ${esc(q)}</button>`).join('')}</div>`;
    if (final && model) html += `<div class="model-tag">${esc(model)}</div>`;
    b.innerHTML = html;
  };

  try {
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, history: history.slice(0, -1).map(({ role, text }) => ({ role, text })), profile: { activity: actName(), gov: profile.gov } }) });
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
  if (s.status === 'expired') return `<span class="tag" style="background:#fdecea;color:var(--bad)">${t('stExpired')} ${esc(dateStr(s.until))}</span>`;
  if (s.status === 'expiring') return `<span class="tag" style="background:var(--warn-bg);color:var(--warn)">${t('stExpiring')} ${esc(dateStr(s.until))}</span>`;
  if (s.status === 'announced') return `<span class="tag soon">${t('stAnnounced')}</span>`;
  return '';
}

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
  $('#view-check').innerHTML = `
    <div class="card">
      <h2>${t('checkTitle')}</h2><div class="muted">${t('checkSub')}</div>
      <label class="field">${t('legal')}${seg('legal', [['individual', t('individual')], ['company', t('company')]], p.legal)}</label>
      <label class="field">${t('activity')}${seg('activity', RULES.activities.map((a) => [a.id, L(a)]), p.activity)}</label>
      <label class="field">${t('registered')}${seg('registered', [['yes', t('yes')], ['no', t('no')]], p.registered)}</label>
      <label class="field">${t('turnover')}<input id="turnover" type="number" inputmode="numeric" min="0" step="1000" value="${esc(p.turnover ?? '')}" placeholder="1,200,000"></label>
      <button class="btn ghost small" id="estBtn" type="button">🛒 ${t('estimate')}</button>
      <div id="estimator" hidden></div>
      <label class="field">${t('margin')}: <span id="marginVal">${p.margin}%</span><input id="margin" type="range" min="5" max="60" step="5" value="${p.margin}"></label>
      <label class="field">${t('gov')}<select id="gov"><option value="">${t('govNone')}</option>${RULES.governorates.map((g) => `<option value="${esc(g.en)}" ${p.gov === g.en ? 'selected' : ''}>${esc(L(g))}</option>`).join('')}</select></label>
      <button class="btn" id="calcBtn" type="button">${t('calc')}</button>
    </div>
    <div id="result"></div>`;
  Object.assign(profile, p);
  if (lastResult) showResult();
}

function renderEstimator() {
  const e = profile.est || {};
  const box = $('#estimator');
  box.hidden = false;
  box.innerHTML = `<div class="card" style="background:var(--bg);margin-top:10px">
    <h3 style="margin-top:0">${t('estTitle')}</h3><div class="muted">${t('estSub')}</div>
    <div class="row"><label class="field" style="flex:1">${t('orders')}<input data-est="orders" type="number" min="0" value="${esc(e.orders ?? '')}" placeholder="120"></label>
    <label class="field" style="flex:1">${t('aov')}<input data-est="aov" type="number" min="0" value="${esc(e.aov ?? '')}" placeholder="450"></label></div>
    <label class="field">${t('cod')}<input data-est="cod" type="number" min="0" value="${esc(e.cod ?? '')}" placeholder="40000"></label>
    <label class="field">${t('wallet')}<input data-est="wallet" type="number" min="0" value="${esc(e.wallet ?? '')}" placeholder="15000"></label>
    <label class="field">${t('ads')}<input data-est="ads" type="number" min="0" value="${esc(e.ads ?? '')}" placeholder="3000"></label>
    <div id="estOut"></div></div>`;
  updateEstimate();
}
function updateEstimate() {
  const e = profile.est = profile.est || {};
  document.querySelectorAll('[data-est]').forEach((i) => (e[i.dataset.est] = i.value === '' ? undefined : Number(i.value)));
  const fromOrders = (e.orders || 0) * (e.aov || 0) * 12;
  const fromPayments = ((e.cod || 0) + (e.wallet || 0)) * 12;
  const vals = [fromOrders, fromPayments].filter((x) => x > 0);
  const out = $('#estOut');
  if (!vals.length) { out.innerHTML = ''; return; }
  const lo = Math.min(...vals), hi = Math.max(...vals), mid = Math.round((lo + hi) / 2 / 1000) * 1000;
  const adsP = e.ads ? Math.round((e.ads * 12) / mid * 100) : null;
  out.innerHTML = `<div class="kpi"><div class="l">${t('estRange')}</div><div class="v">${fmt(lo)} – ${fmt(hi)}</div></div>
    ${adsP !== null ? `<div class="alert ${adsP > 40 ? 'warn' : 'ok'}">${t('adsCheck').replace('{p}', adsP)}</div>` : ''}
    <button class="btn small" id="useEst" data-v="${mid}" style="margin-top:8px" type="button">${t('useIt')}: ${fmt(mid)}</button>`;
  saveProfile();
}

function showResult() {
  const r = lastResult = evaluate(profile);
  const S = RULES.simplified;
  let html = `<div class="card"><h2>${t('resultTitle')}</h2>
    <div class="alert ${r.eligible ? 'ok' : 'bad'}" style="font-weight:600">${r.eligible ? t('eligible') : t('notEligible')}</div>
    ${r.reasons.length ? `<div class="muted" style="margin-top:6px">${t('why')}: ${r.reasons.map(esc).join(' · ')}</div>` : ''}`;
  if (r.eligible) {
    html += `<div class="kpis">
      <div class="kpi"><div class="l">${t('simplifiedTax')} (${t('rate')} ${pct(r.simp.rate)})</div><div class="v">${fmt(r.simp.tax)}</div></div>
      <div class="kpi"><div class="l">${t('standardTax')}</div><div class="v">${fmt(r.standard)}</div></div></div>
      ${r.saving > 0 ? `<div class="save"><div style="font-size:13px">${t('youSave')}</div><div class="big">${fmt(r.saving)} ${t('perYear')}</div></div>` : ''}
      <div class="ref">${esc(L(S, 'basis_'))} · ${esc(S.source.label)}</div>`;
  }
  if (r.vat) html += `<div class="alert warn">⚠️ ${r.vat === 'over' ? t('vatAlertOver') : t('vatAlertNear')} (${fmt(RULES.vat.threshold)}) <span class="ref">${esc(RULES.vat.source.label)}</span></div>`;
  html += `<div class="row" style="margin-top:12px"><button class="btn" id="reportBtn" type="button">${t('report')}</button><button class="btn ghost" data-go="register" type="button">${t('startReg')}</button></div></div>`;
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

// ---------------- registration ----------------
function renderRegister() {
  if (!RULES) return;
  const R = RULES.registration;
  const all = R.steps.length;
  $('#view-register').innerHTML = `
    <div class="card"><h2>${t('regTitle')}</h2><div class="muted">${t('regSub')}</div></div>
    <div class="card"><h3 style="margin-top:0">${t('docs')}</h3><ul>${R.documents.map((d) => `<li>${esc(L(d))}</li>`).join('')}</ul></div>
    <div class="card"><ol class="steps">${R.steps.map((s, i) => `
      <li class="${regDone.has(i) ? 'done' : ''}"><b>${esc(L(s, 'title_'))}</b><div>${esc(L(s, 'body_'))}</div>
      ${s.ref ? `<div class="ref">${esc(s.ref)}</div>` : ''}
      ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener" class="ref">${esc(s.url.replace(/^https?:\/\//, ''))}</a>` : ''}
      <div class="act">${regDone.has(i) ? '' : `<button class="btn small ghost" data-step="${i}" type="button">${t('markDone')}</button>`}</div></li>`).join('')}</ol>
      ${regDone.size === all ? `<div class="alert ok">${t('regDone')}</div>` : ''}
      <div class="ref" style="margin-top:8px">${esc(R.source.label)}</div></div>`;
}

// ---------------- ideas ----------------
function renderMore() {
  if (!RULES) return;
  const ideas = RULES.ideas;
  $('#view-more').innerHTML = `
    <a href="/dashboard" class="card" style="display:block;text-decoration:none;background:var(--ink);color:#fff"><b>📊 ${t('dashLink')}</b><div style="opacity:.8;font-size:13px">${t('dashSub')}</div></a>
    <div class="card"><h2>${t('benefitsTitle')}</h2><ul>${RULES.benefits.map((b) => `<li>${esc(L(b))} <span class="ref">${esc(b.ref || '')}</span></li>`).join('')}</ul></div>
    <h3>${t('moreTitle')}</h3>
    ${ideas.map((i) => `<div class="card idea"><div class="ic">${i.icon}</div><div style="flex:1">
      <div class="row" style="justify-content:space-between"><b>${esc(L(i, 'title_'))}</b><span class="tag ${i.live ? '' : 'soon'}">${i.live ? t('live') : t('soon')}</span></div>
      <div class="muted">${esc(L(i, 'body_'))}</div>
      ${i.mock === 'whatsapp' ? `<div class="phone">${(i['chat_' + lang] || []).map((m, k) => `<div class="b ${k % 2 ? '' : 'u'}">${esc(m)}</div>`).join('')}</div>` : ''}
    </div></div>`).join('')}`;
}

// ---------------- events ----------------
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, [data-n], [data-ask]');
  if (!el) return;
  if (el.dataset.ask) return ask(el.dataset.ask);
  if (el.dataset.view) return show(el.dataset.view);
  if (el.dataset.go) return show(el.dataset.go);
  if (el.classList.contains('cite')) {
    const row = el.closest('.msg')?.querySelector(`[data-src="${el.dataset.n}"]`);
    if (row) { row.classList.add('hl'); setTimeout(() => row.classList.remove('hl'), 1500); }
    return;
  }
  const segEl = el.closest('[data-seg]');
  if (segEl) { profile[segEl.dataset.seg] = el.dataset.v; segEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); saveProfile(); return; }
  if (el.id === 'langBtn') { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('lang', lang); return applyLang(); }
  if (el.id === 'sendBtn') { const v = $('#q').value; $('#q').value = ''; return ask(v); }
  if (el.id === 'estBtn') return renderEstimator();
  if (el.id === 'useEst') { $('#turnover').value = el.dataset.v; profile.turnover = Number(el.dataset.v); $('#estimator').hidden = true; saveProfile(); return; }
  if (el.id === 'calcBtn') {
    profile.turnover = Number($('#turnover').value) || 0; profile.gov = $('#gov').value; saveProfile();
    showResult(); event('eligibility_checked');
    return $('#result').scrollIntoView({ behavior: 'smooth' });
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
  if (e.target.id === 'margin') { profile.margin = Number(e.target.value); $('#marginVal').textContent = e.target.value + '%'; saveProfile(); }
});
$('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { $('#sendBtn').click(); } });

// Voice input: browser speech recognition where available (Chrome/Edge), Egyptian Arabic by default.
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return alert(lang === 'ar' ? 'المتصفح ده مش بيدعم الإدخال الصوتي. جرب Chrome.' : 'This browser does not support voice input. Try Chrome.');
  const r = new SR(); r.lang = lang === 'ar' ? 'ar-EG' : 'en-US'; r.interimResults = false;
  $('#micBtn').textContent = '⏺';
  r.onresult = (ev) => { $('#q').value = ev.results[0][0].transcript; };
  r.onend = () => { $('#micBtn').textContent = '🎤'; if ($('#q').value.trim()) $('#sendBtn').click(); };
  r.start();
}

fetch('/api/rules').then((r) => r.json()).then((rules) => {
  RULES = rules;
  const qs = new URLSearchParams(location.search);
  if (qs.get('lang')) lang = qs.get('lang') === 'en' ? 'en' : 'ar';
  // ?sample=1 pre-fills an example online seller, handy for live demos.
  if (qs.get('sample')) Object.assign(profile, { legal: 'individual', activity: 'online', registered: 'no', turnover: 1200000, margin: 25, gov: 'Giza' });
  applyLang();
  const view = location.hash.slice(1) || 'chat';
  show(['chat', 'check', 'register', 'more'].includes(view) ? view : 'chat');
  if (qs.get('sample') && view === 'check') showResult();
  if (qs.get('report') && view === 'check') openReport();
  if (qs.get('q')) ask(qs.get('q'));
});
