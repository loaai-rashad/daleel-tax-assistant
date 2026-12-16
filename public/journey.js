// Interactive eligibility & action flowchart: scenario pills, branching step nodes with
// citation/effective metadata, and a drawer with documents + check-off state.
window.DaleelJourney = (() => {
  const fmtDate = (s) => {
    if (!s) return '';
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const tagChip = (status, until) => {
    if (status === 'expired') return `<span class="tag bad">${t('stExpired')}${until ? ' ' + fmtDate(until) : ''}</span>`;
    if (status === 'expiring') return `<span class="tag warn">${t('stExpiring')}${until ? ' ' + fmtDate(until) : ''}</span>`;
    if (status === 'announced') return `<span class="tag violet">${t('stAnnounced')}</span>`;
    return '';
  };

  function resultBlock(result, rules) {
    if (!result) return '';
    if (!result.eligible) {
      return `<div class="alert bad jr-result">${ic('x', 'sm')}<span>${t('notEligible')}${result.reasons?.length ? `: ${result.reasons.map(esc).join(' · ')}` : ''}</span></div>`;
    }
    return `<div class="jr-result">
      <div class="jr-res-grid">
        <div class="kpi"><div class="l">${t('simplifiedTax')}</div><div class="v" style="color:var(--green)">${fmt(result.simp.tax)}</div><div class="ref">${t('rate')} ${pct(result.simp.rate)}</div></div>
        <div class="kpi"><div class="l">${t('standardTax')}</div><div class="v">${fmt(result.standard)}</div></div>
        ${result.saving > 0 ? `<div class="kpi"><div class="l">${t('youSave')}</div><div class="v">${fmt(result.saving)} <span class="small">${t('perYear')}</span></div></div>` : ''}
      </div>
      ${result.vat ? `<div class="alert warn" style="margin-top:8px">${ic('alert', 'sm')}<span>${result.vat === 'over' ? t('vatAlertOver') : t('vatAlertNear')} (${fmt(rules.vat.threshold)})</span></div>` : ''}
    </div>`;
  }

  function render({ journey, journeys = [], profile = {}, result = null, kbById = new Map(), rules = {}, done = new Set(), openId = null, lang: _lang } = {}) {
    if (!journey) return '';
    const kbOf = (id) => (id ? kbById.get(id) : null);
    const meta = (node) => {
      const kb = kbOf(node.kb);
      return {
        kb,
        ref: node.ref || kb?.source?.label || '',
        url: node.url || kb?.source?.url || '',
        effective: node.effective || kb?.effective || '',
        status: node.status || kb?.status || 'in_force',
        until: node.until || kb?.expires || kb?.expired || '',
      };
    };
    const profileField = (v) => (v === 'company' ? t('company') : v === 'individual' ? t('individual') : v === 'yes' ? t('yes') : v === 'no' ? t('no') : v);
    const act = (rules.activities || []).find((a) => a.id === profile.activity) || (rules.activities || [])[0] || {};
    const hasTurnover = profile.turnover !== undefined && profile.turnover !== null && profile.turnover !== '';

    const currentChip = `${ic(journey.icon || 'layers', 'sm')}<span>${esc(L(journey, 'title_'))}</span>`;
    const scenarioOthers = journeys.filter((j) => j.id !== journey.id);
    const scenarioSwitch = scenarioOthers.length
      ? `<details class="jr-sc-switch">
          <summary class="jr-sc on" title="${esc(t('jrScenario'))}">${currentChip}${ic('chevron', 'sm')}</summary>
          <div class="jr-sc-menu">${scenarioOthers.map((j) => `<button type="button" class="jr-sc" data-jr-scenario="${esc(j.id)}" title="${esc(L(j, 'hint_'))}">${ic(j.icon || 'layers', 'sm')}<span>${esc(L(j, 'title_'))}</span></button>`).join('')}</div>
        </details>`
      : `<span class="jr-sc on">${currentChip}</span>`;

    const nodesHtml = journey.nodes.map((node, i) => {
      const m = meta(node);
      const title = esc(L(node, 'title_'));
      const isDone = done.has(`${journey.id}:${node.id}`);
      const isOpen = openId === node.id;
      const card = `<button type="button" class="jr-node jr-kind-${esc(node.kind || 'step')} ${isOpen ? 'open' : ''} ${isDone ? 'done' : ''}" data-jr-node="${esc(node.id)}">
        <span class="jr-node-top"><span class="icon-box sm">${ic(node.icon || 'file')}</span>${tagChip(m.status, m.until)}${isDone ? `<span class="jr-done-tag">${ic('check', 'sm')}</span>` : ''}</span>
        <b class="jr-node-title">${title}</b>
        ${m.effective ? `<span class="jr-node-date">${t('effective')} ${esc(fmtDate(m.effective))}</span>` : ''}
        ${m.ref ? `<span class="jr-node-ref">${esc(m.ref)}</span>` : ''}
      </button>`;
      return i ? `<div class="jr-conn" aria-hidden="true"><span class="jr-line"></span>${ic('arrow', 'sm')}</div>${card}` : card;
    }).join('');

    const openNode = journey.nodes.find((n) => n.id === openId);
    let drawer = '';
    if (openNode) {
      const m = meta(openNode);
      const isDone = done.has(`${journey.id}:${openNode.id}`);
      const docs = openNode.docs || (openNode.docRefs || []).map((i) => rules.registration?.documents?.[i]).filter(Boolean);
      const isProfile = openNode.kind === 'profile';
      drawer = `<div class="jr-drawer">
        <div class="jr-drawer-head">
          <span class="icon-box">${ic(openNode.icon || 'file')}</span>
          <div style="flex:1">
            <b>${esc(L(openNode, 'title_'))}</b>
            <div class="ref">${m.ref ? `${ic('scale', 'sm')} ${esc(m.ref)}` : ''}${m.effective ? ` · ${t('effective')} ${esc(fmtDate(m.effective))}` : ''}</div>
          </div>
          <button type="button" class="btn ${isDone ? 'ghost' : ''} small" data-jr-done="${esc(openNode.id)}">${isDone ? t('jrUndo') : `${ic('check', 'sm')} ${t('jrDoneBtn')}`}</button>
        </div>
        <p class="jr-drawer-body">${esc(L(openNode, 'body_'))}</p>
        ${isProfile ? `<div class="jr-profile-grid">
          <div><span class="eyebrow">${t('legal')}</span><b>${esc(profileField(profile.legal))}</b></div>
          <div><span class="eyebrow">${t('activity')}</span><b>${esc(L(act))}</b></div>
          <div><span class="eyebrow">${t('turnover')}</span><b>${hasTurnover ? fmt(Number(profile.turnover)) : '—'}</b></div>
          <div><span class="eyebrow">${t('registered')}</span><b>${esc(profileField(profile.registered))}</b></div>
        </div>` : ''}
        ${openNode.kind === 'regime' || openNode.kind === 'profile' ? resultBlock(result, rules) : ''}
        ${docs.length ? `<div class="jr-docs"><div class="eyebrow">${ic('clipboard', 'sm')} ${t('jrDocs')}</div><ul>${docs.map((d) => `<li>${ic('check', 'sm')} <span>${esc(L(d))}</span></li>`).join('')}</ul></div>` : ''}
        ${m.url ? `<a class="jr-link" href="${esc(m.url)}" target="_blank" rel="noopener">${ic('link', 'sm')} ${esc(m.url.replace(/^https?:\/\//, '').split('/')[0])}</a>` : ''}
        ${m.kb ? `<div class="jr-kb"><span class="tag ${m.kb.status === 'expired' ? 'bad' : m.kb.status === 'expiring' ? 'warn' : m.kb.status === 'announced' ? 'violet' : 'ok'}">${esc(m.kb.source?.label || '')}</span> <span class="ref">${esc(m.kb.source?.url || '')}</span></div>` : ''}
        <div class="ref" style="margin-top:8px">${ic('info', 'sm')} ${t('disclaimer')}</div>
      </div>`;
    }

    const legend = `<div class="jr-legend">
      <span>${ic('users', 'sm')} ${t('jrKindProfile')}</span>
      <span>${ic('scale', 'sm')} ${t('jrKindRegime')}</span>
      <span>${ic('clipboard', 'sm')} ${t('jrKindStep')}</span>
      <span>${ic('alert', 'sm')} ${t('jrKindWarning')}</span>
    </div>`;

    return `<div class="jr">
      <div class="jr-head">
        <div><div class="eyebrow">${ic('layers', 'sm')} ${t('jrTitle')}</div><div class="ref">${t('jrTapHint')}</div></div>
        ${scenarioSwitch}
      </div>
      ${resultBlock(result, rules)}
      <div class="jr-flow">${nodesHtml}</div>
      ${drawer}
      ${legend}
    </div>`;
  }

  return { render };
})();
