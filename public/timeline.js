// Amendment & deadline tracker: compact vertical milestone list + live countdown + diff card.
// No proportional bars or absolute positioning, so it renders reliably in RTL/LTR and narrow chat bubbles.
window.DaleelTimeline = (() => {
  const DAY = 86400000;
  const dayStart = (v) => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const parseDate = (s) => {
    if (!s) return null;
    const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
    return Number.isNaN(ms) ? null : dayStart(ms);
  };
  const fmt = (ms) => new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  function effectiveStatus(item, today) {
    const deadline = parseDate(item.expires || item.expired);
    if (item.status === 'expired') return 'expired';
    if (deadline !== null && deadline < today) return 'expired';
    const start = parseDate(item.effective);
    if (item.status === 'announced' || (start !== null && start > today && item.status !== 'in_force')) return 'announced';
    if (item.status === 'expiring' || (item.expires && deadline !== null && deadline >= today)) return 'expiring';
    return 'in_force';
  }

  function chip(st, deadline) {
    if (st === 'expired') return `<span class="tag bad">${t('stExpired')}${deadline !== null ? ' ' + fmt(deadline) : ''}</span>`;
    if (st === 'expiring') return `<span class="tag warn">${t('stExpiring')}${deadline !== null ? ' ' + fmt(deadline) : ''}</span>`;
    if (st === 'announced') return `<span class="tag violet">${t('stAnnounced')}</span>`;
    return `<span class="tag ok">${t('inForce')}</span>`;
  }

  function dateLine(r) {
    if (r.status === 'announced') return `${t('tlAnnouncedOn')} ${fmt(r.start)}`;
    const bits = [`${t('effective')} ${fmt(r.start)}`];
    if (r.deadline !== null) {
      const label = r.status === 'expired' ? t('tlClosed') : r.status === 'expiring' ? t('tlCloses') : t('tlDeadline');
      bits.push(`${label} ${fmt(r.deadline)}`);
    }
    return bits.join(' · ');
  }

  function focusCard(focus, altItems) {
    if (!focus) return '';
    const { item, status, deadline, daysLeft } = focus;
    const title = esc(L(item, 'title_'));
    if (status === 'expired') {
      return `<div class="tl-focus bad">
        <div class="tl-focus-top">${ic('x', 'sm')} <b>${t('tlExpired')}</b></div>
        <div class="tl-focus-title">${title}</div>
        <div class="tl-focus-meta">${deadline !== null ? `${t('tlClosed')} ${fmt(deadline)}` : ''}</div>
        ${altItems?.length ? `<div class="tl-alt"><span class="eyebrow">${t('tlAlt')}</span>${altItems.map((a) => `<span class="tl-alt-chip">${esc(L(a, 'title_'))}</span>`).join('')}</div>` : ''}
      </div>`;
    }
    if (status === 'expiring') {
      const pulse = daysLeft !== null && daysLeft >= 0 && daysLeft <= 45 ? 'tl-pulse' : '';
      return `<div class="tl-focus warn ${pulse}">
        <div class="tl-focus-top">${ic('calendar', 'sm')} <b>${daysLeft !== null && daysLeft >= 0 ? t('tlDaysLeft').replace('{n}', String(daysLeft)) : t('tlExpired')}</b></div>
        <div class="tl-focus-title">${title}</div>
        <div class="tl-focus-meta">${t('tlCloses')} ${deadline !== null ? fmt(deadline) : ''}</div>
      </div>`;
    }
    if (status === 'announced') {
      return `<div class="tl-focus announced">
        <div class="tl-focus-top">${ic('megaphone', 'sm')} <b>${t('tlAnnounced')}</b></div>
        <div class="tl-focus-title">${title}</div>
        <div class="tl-focus-meta">${t('tlAnnouncedOn')} ${fmt(parseDate(item.effective) ?? Date.now())}</div>
      </div>`;
    }
    return `<div class="tl-focus ok">
      <div class="tl-focus-top">${ic('okc', 'sm')} <b>${t('inForce')}</b></div>
      <div class="tl-focus-title">${title}</div>
      <div class="tl-focus-meta">${t('tlSince')} ${fmt(parseDate(item.effective) ?? Date.now())}</div>
    </div>`;
  }

  function diffCard(diff) {
    if (!diff) return '';
    const prev = diff.previous || {}, cur = diff.current || {};
    const meta = (o) => {
      const bits = [];
      if (o.ref) bits.push(esc(o.ref));
      const eff = parseDate(o.effective);
      if (eff !== null) bits.push(`${t('effective')} ${fmt(eff)}`);
      const until = parseDate(o.until);
      if (until !== null) bits.push(`${o.status === 'expired' ? t('stExpired') : t('stExpiring')} ${fmt(until)}`);
      return bits.join(' · ');
    };
    return `<div class="tl-diff-wrap">
      <div class="eyebrow tl-diff-title">${ic('layers', 'sm')} ${t('tlWhatChanged')}</div>
      <div class="tl-diff">
        <div class="tl-diff-col bad">
          <div class="tl-diff-k">${ic('x', 'sm')} ${t('tlPrev')}</div>
          <b>${esc(L(prev, 'title_'))}</b>
          <div class="tl-row-meta">${meta(prev)}</div>
        </div>
        <div class="tl-diff-col ok">
          <div class="tl-diff-k">${ic('okc', 'sm')} ${t('tlCurr')}</div>
          <b>${esc(L(cur, 'title_'))}</b>
          <div class="tl-row-meta">${meta(cur)}</div>
        </div>
      </div>
    </div>`;
  }

  function render({ items = [], diff = null, altItems = [], now = Date.now() } = {}) {
    const list = items.filter(Boolean);
    if (!list.length) return '';
    const today = dayStart(now);
    const rows = list.map((item) => {
      const start = parseDate(item.effective) ?? today;
      const deadline = parseDate(item.expires || item.expired);
      const status = effectiveStatus({ ...item, status: item.status || 'in_force' }, today);
      const daysLeft = deadline !== null ? Math.ceil((deadline - today) / DAY) : null;
      return { item, start, deadline, status, daysLeft };
    });

    const rank = { expiring: 0, expired: 1, in_force: 2, announced: 3 };
    rows.sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      const ka = a.deadline ?? a.start, kb = b.deadline ?? b.start;
      if (a.status === 'expired') return kb - ka;
      if (a.status === 'expiring') return ka - kb;
      return kb - ka;
    });

    const focusRow = rows.find((r) => r.status === 'expiring' && r.daysLeft !== null && r.daysLeft >= 0)
      || rows.find((r) => r.status === 'expired')
      || rows.find((r) => r.status === 'announced')
      || rows[0];
    const focus = focusRow ? { item: focusRow.item, status: focusRow.status, deadline: focusRow.deadline, daysLeft: focusRow.daysLeft } : null;

    const rowsHtml = rows.map((r) => `<li class="tlv-item tlv-${r.status}${focus && focus.item.id === r.item.id ? ' focus' : ''}">
      <span class="tlv-dot"></span>
      <div class="tlv-main">
        <div class="tlv-top"><b class="tlv-name">${esc(L(r.item, 'title_'))}</b>${chip(r.status, r.deadline)}</div>
        <div class="tlv-dates">${dateLine(r)}</div>
        ${r.item.source?.label ? `<div class="tlv-src">${esc(r.item.source.label)}</div>` : ''}
      </div>
    </li>`).join('');

    return `<div class="tl tlv">
      <div class="tl-head">
        <div>
          <div class="eyebrow">${ic('calendar', 'sm')} ${t('tlTitle')}</div>
          <div class="tl-today">${t('tlToday')}: ${fmt(today)}</div>
        </div>
        ${focusCard(focus, altItems)}
      </div>
      <ol class="tlv-list">${rowsHtml}</ol>
      ${diffCard(diff)}
      <div class="tl-foot">${ic('info', 'sm')} ${t('disclaimer')}</div>
    </div>`;
  }

  return { render };
})();
