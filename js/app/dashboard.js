// Dashboard and the singers directory: statistics from the session history.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatDate, escHtml } from '../store.js?v=20261230.2';
import { localDate } from '../session-base.js?v=20261230.2';
import { ICONS } from './shared.js?v=20261230.2';

export class DashboardPart {
  _bindSingers() {
    // Singers directory back
    document.getElementById('btn-singers-back')?.addEventListener('click', () => { location.hash = '#dashboard'; });
    // Singer profile back
    document.getElementById('btn-singer-back')?.addEventListener('click', () => history.back());
  }

  // ─── Dashboard ────────────────────────────────────────────────────────────

  _renderDashboard() {
    // Date / greeting
    const now = new Date();
    const singerName = this._userProfile?.singerName;
    const greeting = singerName ? `Sairam, ${singerName}` : 'Sairam';
    document.getElementById('dash-greeting').textContent = greeting;
    document.getElementById('dash-date').textContent = now.toLocaleDateString('en-IN', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });

    // Stats
    const s = this.sessions.stats();
    document.getElementById('stat-sessions').textContent    = s.total;
    document.getElementById('stat-bhajans-sung').textContent = s.totalBhajans;
    document.getElementById('stat-singers').textContent      = s.singers;
    document.getElementById('stat-this-month').textContent   = s.thisMonth;

    // Stat cards → navigate to respective views
    document.getElementById('stat-sessions-card')?.addEventListener('click', () => { location.hash = '#history'; }, { once: true });
    document.getElementById('stat-bhajans-card')?.addEventListener('click', () => { location.hash = '#sung'; }, { once: true });
    document.getElementById('stat-singers-card')?.addEventListener('click', () => { location.hash = '#singers'; }, { once: true });

    this._updateLiveRibbon();

    // Period tabs — must bind before chart so fromDate is ready
    document.querySelectorAll('#dash-period-tabs .period-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.period === this._dashPeriod);
      btn.setAttribute('aria-pressed', btn.dataset.period === this._dashPeriod);
      btn.onclick = () => { this._dashPeriod = btn.dataset.period; this._renderDashboard(); };
    });

    const fromDate = this._periodFromDate(this._dashPeriod);

    // Activity chart: weekly for 3M/6M, monthly for 1Y, monthly or yearly for All Time
    const isMonthly = this._dashPeriod === 'all' || this._dashPeriod === '1y';
    const activity = this._dashPeriod === 'all' ? this.sessions.activityAll()
      : isMonthly ? this.sessions.activityByMonth(12)
      : this.sessions.activityByWeek(this._dashPeriod === '6m' ? 26 : 13);
    const maxCount = Math.max(...activity.map(w => w.count), 1);
    const barsEl = document.getElementById('dash-activity-bars');
    barsEl.innerHTML = `<div class="activity-chart-wrap">
      <div class="activity-bars">
        ${activity.map(w => `<div class="activity-bar-col">
          <div class="activity-bar ${w.count > 0 ? 'has-data' : ''}"
            style="height:${Math.max(4, (w.count / maxCount) * 56)}px"
            title="${isMonthly ? w.label : 'Week of ' + w.label}: ${w.count} bhajan${w.count !== 1 ? 's' : ''}"></div>
        </div>`).join('')}
      </div>
      <div class="activity-bar-labels">
        ${activity.map((w, i) => {
          const label = w.mark ?? (isMonthly || i === 0 || activity[i - 1].month !== w.month ? w.month : '');
          return `<div class="activity-bar-label-col">${label}</div>`;
        }).join('')}
      </div>
    </div>`;

    // Top bhajans (time-filtered)
    const top = this.sessions.topBhajansFrom(5, fromDate);
    const maxBhajan = top[0]?.count || 1;
    document.getElementById('dash-top-bhajans').innerHTML = top.length
      ? `<ul class="rank-list">${top.map((b, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            ${this.bhajans.getById(b.id)
              ? `<a href="#bhajan/${escHtml(encodeURIComponent(b.id))}" class="rank-name" title="${escHtml(b.title)}">${escHtml(b.title)}</a>`
              : `<span class="rank-name" title="${escHtml(b.title)}">${escHtml(b.title)}</span>`}
            <div class="rank-bar-wrap"><div class="rank-bar" style="width:${(b.count / maxBhajan) * 100}%"></div></div>
            <span class="rank-count">${b.count}×</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No data for this period</p>';

    // Top singers (time-filtered)
    const singers = this.sessions.topSingersFrom(5, fromDate);
    const maxSinger = singers[0]?.count || 1;
    document.getElementById('dash-top-singers').innerHTML = singers.length
      ? `<ul class="rank-list">${singers.map((s, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            <a href="#singer/${encodeURIComponent(s.name)}" class="rank-name">${escHtml(s.name)}</a>
            <div class="rank-bar-wrap"><div class="rank-bar" style="width:${(s.count / maxSinger) * 100}%"></div></div>
            <span class="rank-count">${s.count}</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No data for this period</p>';

    // Deity distribution (time-filtered)
    const deities = this.sessions.deityDistribution(fromDate);
    const maxDeity = deities[0]?.count || 1;
    document.getElementById('dash-deities').innerHTML = deities.length
      ? `<ul class="rank-list">${deities.map((d) => `
          <li class="rank-item">
            <span class="rank-name deity-label deity-${this._deitySlug(d.name)}">${escHtml(d.name)}</span>
            <div class="rank-bar-wrap"><div class="rank-bar deity-bar-accent deity-fill-${this._deitySlug(d.name)}" style="width:${(d.count / maxDeity) * 100}%"></div></div>
            <span class="rank-count">${d.count}</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No data for this period</p>';

    // Recent sessions
    const recent = this.sessions.all().slice(0, 4);
    document.getElementById('dash-recent-sessions').innerHTML = recent.length
      ? recent.map(s => this._sessionCardHTML(s)).join('')
      : `<div class="empty-state"><div class="empty-icon">${ICONS.calendarLg}</div><p>No sessions recorded yet. Start one!</p></div>`;

    // Click on session cards (singer links inside handle their own navigation)
    document.querySelectorAll('#dash-recent-sessions .session-card').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${el.dataset.id}`;
      });
    });
  }

  _sessionCardHTML(s) {
    const singers = s.singers || [];
    const bCount = (s.bhajans || []).length;
    const badge = s.status === 'live'
      ? `<span class="session-card-badge badge-live">LIVE</span>`
      : s.isBackdated
      ? `<span class="session-card-badge badge-backdated">Backdated</span>`
      : '';

    const singerLinks = singers.slice(0, 3)
      .map(n => `<a href="#singer/${encodeURIComponent(n)}" class="singer-link">${escHtml(n)}</a>`)
      .join(', ');
    const singerExtra = singers.length > 3 ? ` +${singers.length - 3}` : '';

    // Calendar tile: weekday / day / month, with the year only when it isn't this year
    const d = s.date ? new Date(s.date + 'T00:00:00') : null;
    const valid = d && !isNaN(d);
    const dateTile = valid
      ? `<div class="session-card-cal" aria-hidden="true">
          <span class="scc-dow">${d.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
          <span class="scc-day">${d.getDate()}</span>
          <span class="scc-mon">${d.toLocaleDateString('en-IN', { month: 'short' })}${d.getFullYear() !== new Date().getFullYear() ? ` ’${String(d.getFullYear()).slice(2)}` : ''}</span>
        </div>`
      : '';

    return `<div class="session-card" data-id="${escHtml(s.id)}">
      ${dateTile}
      <div class="session-card-body">
        <div class="session-card-header">
          <div class="session-card-label" role="link" tabindex="0">${escHtml(s.label || 'Bhajan Session')}</div>
          ${badge}
        </div>
        <span class="sr-only">${formatDate(s.date)}</span>
        <div class="session-card-meta">
          <span class="session-meta-item">${ICONS.music} ${bCount} bhajan${bCount !== 1 ? 's' : ''}</span>
          ${s.duration ? `<span class="session-meta-item">${ICONS.clock} ${this._formatDuration(s.duration)}</span>` : ''}
        </div>
        ${singerLinks ? `<div class="session-card-singers session-meta-singers">${ICONS.persons}<span>${singerLinks}${singerExtra}</span></div>` : ''}
      </div>
    </div>`;
  }

  _formatDuration(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  _periodFromDate(period) {
    if (!period || period === 'all') return null;
    const d = new Date();
    if (period === '1y') d.setFullYear(d.getFullYear() - 1);
    else if (period === '6m') d.setMonth(d.getMonth() - 6);
    else if (period === '3m') d.setMonth(d.getMonth() - 3);
    return localDate(d);
  }

  _singerHue(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 37 + name.charCodeAt(i)) % 360;
    return h;
  }

  // ─── Singers Directory ───────────────────────────────────────────────────

  _renderSingers() {
    const titleEl = document.querySelector('#view-singers .page-title');
    if (titleEl) titleEl.textContent = 'Singers';

    const allSingers = this.sessions.allSingersWithStats();

    document.getElementById('singers-count-badge').textContent = allSingers.length;

    if (!allSingers.length) {
      document.getElementById('singers-grid').innerHTML =
        `<div class="empty-state"><div class="empty-icon">${ICONS.microphoneLg}</div><p>No singers recorded yet.</p></div>`;
      return;
    }

    document.getElementById('singers-grid').innerHTML = allSingers.map(s => {
      const hue = this._singerHue(s.name);
      const initials = s.name.split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '?';
      const deitySlug = this._deitySlug(s.topDeity);
      const pitchShort = s.usualPitch ? (s.usualPitch.split(' / ')[1] || s.usualPitch.split(' ')[0]) : null;
      return `<div class="singer-card" data-name="${escHtml(s.name)}" role="link" tabindex="0">
        <div class="singer-card-avatar" style="background:hsl(${hue},55%,88%);color:hsl(${hue},55%,32%)">${initials}</div>
        <div class="singer-card-name">${escHtml(s.name)}</div>
        <div class="singer-card-stats">${s.sessionCount} session${s.sessionCount !== 1 ? 's' : ''} · ${s.bhajanCount} bhajans</div>
        ${s.topDeity ? `<div class="singer-card-deity"><span class="deity-pill deity-${deitySlug}">${escHtml(s.topDeity)}</span></div>` : ''}
        ${pitchShort ? `<div class="singer-card-pitch">${escHtml(pitchShort)}</div>` : ''}
      </div>`;
    }).join('');

    document.querySelectorAll('#singers-grid .singer-card').forEach(el => {
      el.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(el.dataset.name)}`;
      });
    });
  }

  _renderSinger(name) {
    const { sessions, bhajans, usualPitch, uniqueBhajans } = this.sessions.singerHistory(name);
    const deityStats = this.sessions.singerDeityStats(name);
    const coSingers  = this.sessions.coSingers(name);

    const hue = this._singerHue(name);
    const initials = name.split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '?';
    const pitchShort = usualPitch ? (usualPitch.split(' / ')[1] || usualPitch.split(' ')[0]) : null;

    // Variety: when each bhajan first entered the singer's repertoire. "New" =
    // first sung in the last 90 days — surfaced to nudge fresh picks over repeats.
    const NEW_WINDOW_DAYS = 90;
    const firstSung = {};
    for (const e of bhajans) {
      const d = e.sessionDate || '';
      if (d && (!firstSung[e.bhajan_id] || d < firstSung[e.bhajan_id])) firstSung[e.bhajan_id] = d;
    }
    const cutoff = new Date(Date.now() - NEW_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
    const isNew = id => (firstSung[id] || '') >= cutoff;
    const newCount = uniqueBhajans.filter(b => isNew(b.id)).length;
    const repeatCount = bhajans.length - uniqueBhajans.length;

    document.getElementById('singer-content').innerHTML = `
      <div class="singer-header">
        <div class="singer-big-avatar" style="background:hsl(${hue},55%,88%);color:hsl(${hue},55%,30%)">${initials}</div>
        <div class="singer-header-info">
          <div class="singer-info-name">${escHtml(name)}</div>
          <div class="singer-stats-row">
            <span class="singer-stat-pill">${sessions.length} session${sessions.length !== 1 ? 's' : ''}</span>
            <span class="singer-stat-pill">${bhajans.length} sung</span>
            <span class="singer-stat-pill">${uniqueBhajans.length} unique</span>
            ${newCount ? `<span class="singer-stat-pill new-pill" title="First sung in the last 3 months">${newCount} new</span>` : ''}
            ${pitchShort ? `<span class="singer-stat-pill pitch-pill">Key: ${escHtml(pitchShort)}</span>` : ''}
          </div>
        </div>
      </div>

      ${deityStats.length ? `
        <div class="section-header">
          <h3 class="section-title">Deity Affinity</h3>
        </div>
        <div class="deity-breakdown">
          ${deityStats.map(d => `
            <div class="deity-bar-row">
              <span class="deity-bar-label deity-${this._deitySlug(d.deity)}">${escHtml(d.deity)}</span>
              <div class="deity-bar-track">
                <div class="deity-bar-fill deity-fill-${this._deitySlug(d.deity)}" style="width:${d.pct}%"></div>
              </div>
              <span class="deity-bar-pct">${d.pct}%</span>
              <span class="deity-bar-count">${d.count}</span>
            </div>`).join('')}
        </div>` : ''}

      ${coSingers.length ? `
        <div class="section-header section-header-spaced">
          <h3 class="section-title">Often Sings With</h3>
        </div>
        <div class="co-singers-row">
          ${coSingers.map(c => {
            const ch = this._singerHue(c.name);
            return `<a href="#singer/${encodeURIComponent(c.name)}" class="co-singer-chip"
              style="background:hsl(${ch},50%,92%);color:hsl(${ch},50%,30%);border-color:hsl(${ch},40%,78%)">
              ${escHtml(c.name)}<span class="co-singer-count">${c.count}</span>
            </a>`;
          }).join('')}
        </div>` : ''}

      <div class="section-header section-header-spaced">
        <h3 class="section-title">Bhajans Sung</h3>
        <span class="section-count">${uniqueBhajans.length} unique · ${newCount} new</span>
      </div>
      ${uniqueBhajans.length ? `<p class="singer-variety-note">${newCount
        ? `${newCount} new bhajan${newCount !== 1 ? 's' : ''} added in the last 3 months`
        : 'No new bhajans in the last 3 months'}${repeatCount > 0
        ? ` · ${repeatCount} repeat${repeatCount !== 1 ? 's' : ''} overall`
        : ''}. Try something new next time!</p>` : ''}

      ${uniqueBhajans.length
        ? `<div class="bhajan-list">
            ${uniqueBhajans.map(b => `
              <div class="singer-bhajan-item" data-bhajan-id="${escHtml(b.id)}" role="button" tabindex="0">
                <div class="bhajan-item-main">
                  <div class="bhajan-item-title">${escHtml(b.title || b.id)}${isNew(b.id) ? ' <span class="singer-new-tag">New</span>' : ''}</div>
                  ${b.lastPitch ? `<div class="bhajan-item-meta">Last key: ${escHtml(b.lastPitch.split(' / ')[1] || b.lastPitch)}</div>` : ''}
                </div>
                <span class="singer-bhajan-count">${b.count}×</span>
              </div>`).join('')}
          </div>`
        : `<div class="empty-state"><p class="text-muted">No bhajans recorded for ${escHtml(name)} yet</p></div>`}

      ${sessions.length ? `
        <div class="section-header section-header-spaced">
          <h3 class="section-title">Sessions</h3>
        </div>
        ${sessions.slice(0, 10).map(s => this._sessionCardHTML(s)).join('')}` : ''}
    `;

    // Bhajan click → detail modal
    document.querySelectorAll('#singer-content .singer-bhajan-item').forEach(el => {
      el.addEventListener('click', () => this._openBhajanModal(el.dataset.bhajanId));
    });
    document.querySelectorAll('#singer-content .session-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${card.dataset.id}`;
      });
    });
  }
}
