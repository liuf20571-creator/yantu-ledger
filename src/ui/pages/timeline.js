import { formatDateCN, getTripStatus } from '../../core/dates.js';
import {
  getCityColor,
  getTripColor,
  getTripColorIdForDate,
  getTripItinerarySummary,
  TRIP_COLORS,
} from '../../core/model.js';
import {
  getAnniversaryById,
  getAnniversaryOverview,
  getCityTogetherStats,
  getNextMeeting,
  getTimelineYearGroups,
  getTogetherMilestone,
  getTripDayCount,
  MAX_ANNIVERSARY_TITLE_LENGTH,
} from '../../core/story.js';
import { emptyState, subpageBar } from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { buildHash } from '../router.js';

const STATUS_LABEL = {
  ongoing: '进行中',
  upcoming: '即将开始',
  ended: '已结束',
};

function rangeLabel(trip) {
  const start = formatDateCN(trip.startDate);
  if (trip.startDate === trip.endDate) return start;
  return `${start} – ${formatDateCN(trip.endDate)}`;
}

function cityNameOf(state, trip) {
  const ids = getTripItinerarySummary(trip).cityIds;
  const names = ids.map((id) => (state.cities || []).find((item) => item.id === id)?.name).filter(Boolean);
  return names.length ? names.join('、') : '未标记城市';
}

function colorOn(state, trip, date) {
  return getTripColor(getTripColorIdForDate(state, trip, date)) || getTripColor(trip.colorId) || TRIP_COLORS[0];
}

function sinceDetailsHtml(state, today) {
  const since = state.story?.togetherSince || '';
  const open = since ? '' : ' open';
  return `
    <details class="card timeline-since-card" data-timeline-since${open}>
      <summary class="timeline-since-summary">
        <span class="timeline-since-icon" aria-hidden="true">${icon('calendar', 'icon', 19)}</span>
        <span class="timeline-since-copy">
          <span class="timeline-since-kicker">我们的开始</span>
          <strong>${since ? `从 ${esc(formatDateCN(since, { year: true }))} 开始` : '写下在一起的第一天'}</strong>
        </span>
        <span class="timeline-since-chevron" aria-hidden="true">${icon('chevron-right', 'icon', 18)}</span>
      </summary>
      <form class="timeline-since-form" data-form="together-since" novalidate autocomplete="off" data-dirty-form>
        <label class="field" for="timeline-since-input">
          <span class="field-label">在一起开始日</span>
          <input class="input" id="timeline-since-input" type="date" name="togetherSince" max="${esc(today)}" value="${esc(since)}" required>
          <span class="field-error" data-error-for="togetherSince" hidden></span>
        </label>
        <div class="timeline-since-actions">
          <button class="btn btn-primary btn-small" type="submit">${icon('check', 'icon', 17)}${since ? '保存开始日' : '记下这一天'}</button>
          ${since ? `<button class="btn btn-ghost btn-small" type="button" data-action="clear-together-since">清除开始日</button>` : ''}
        </div>
        <p class="field-hint">开始日只保存在这台设备里，之后随时可以修改。在一起的天数按自然日计算，包含开始当天。</p>
      </form>
    </details>
  `;
}

function milestoneHeroHtml(state, today) {
  const since = state.story?.togetherSince;
  const milestone = getTogetherMilestone(since, today);
  if (!milestone || milestone.isFuture) return '';
  const isAnniversaryToday = milestone.todayYears !== null;
  const nextCopy = isAnniversaryToday
    ? `今天，是我们在一起的第 ${milestone.todayYears} 个周年`
    : `距离 ${milestone.years} 周年还有 ${milestone.daysUntil} 天`;
  return `
    <section class="timeline-hero" aria-label="在一起的天数" data-timeline-hero>
      <span class="timeline-hero-orbit timeline-hero-orbit-a" aria-hidden="true"></span>
      <span class="timeline-hero-orbit timeline-hero-orbit-b" aria-hidden="true"></span>
      <div class="timeline-hero-top">
        <span class="timeline-hero-eyebrow">我们的开始 · ${esc(formatDateCN(since, { year: true }))}</span>
        <span class="timeline-hero-seal" aria-hidden="true">${icon('heart', 'icon', 21)}</span>
      </div>
      <p class="timeline-hero-kicker">在一起的第</p>
      <p class="timeline-hero-count"><strong>${milestone.days}</strong><span>天</span></p>
      <p class="timeline-hero-foot">${esc(nextCopy)}${milestone.nextDate ? `<span class="timeline-hero-next">下一次纪念日 · ${esc(formatDateCN(milestone.nextDate, { year: true }))}</span>` : ''}</p>
    </section>
  `;
}

function nextMeetingHtml(state, today) {
  const next = getNextMeeting(state, { today });
  if (next.kind === 'ongoing') {
    const color = colorOn(state, next.trip, today);
    const leftCopy = next.daysLeft > 0 ? `这段相处还有 ${next.daysLeft} 天，慢慢过。` : '今天是这段相处的最后一天，好好告别。';
    return `
      <section class="card timeline-meeting timeline-meeting-ongoing trip-tone-${color.id}" data-next-meeting="ongoing">
        <div class="timeline-meeting-top">
          <span class="timeline-eyebrow">此刻 · 在一起</span>
          <span class="timeline-meeting-seal" aria-hidden="true">${icon('heart', 'icon', 21)}</span>
        </div>
        <h2 class="timeline-meeting-title">一起的第 <strong>${next.dayNumber}</strong> 天</h2>
        <p class="timeline-meeting-sub">${esc(next.trip.name)} · ${esc(rangeLabel(next.trip))}</p>
        <p class="timeline-meeting-note">${esc(leftCopy)}</p>
        <a class="timeline-inline-link" href="${esc(buildHash(`/trips/${encodeURIComponent(next.trip.id)}`))}">查看这次行程 ${icon('chevron-right', 'icon', 16)}</a>
      </section>
    `;
  }
  if (next.kind === 'upcoming') {
    const color = colorOn(state, next.trip, next.trip.startDate);
    const title = next.daysUntil > 0
      ? `还有 <strong>${next.daysUntil}</strong> 天`
      : '明天就见';
    const sub = `${next.trip.name} · ${rangeLabel(next.trip)} · ${cityNameOf(state, next.trip)}`;
    return `
      <section class="card timeline-meeting timeline-meeting-upcoming trip-tone-${color.id}" data-next-meeting="upcoming">
        <div class="timeline-meeting-top">
          <span class="timeline-eyebrow">下一次见面</span>
          <span class="timeline-meeting-seal" aria-hidden="true">${icon('calendar', 'icon', 20)}</span>
        </div>
        <h2 class="timeline-meeting-title">${title}</h2>
        <p class="timeline-meeting-sub">${esc(sub)}</p>
        <p class="timeline-meeting-note">日子已经被圈进日历，接下来的每一天都在靠近见面。</p>
        <a class="timeline-inline-link" href="${esc(buildHash(`/trips/${encodeURIComponent(next.trip.id)}`))}">看看这次行程 ${icon('chevron-right', 'icon', 16)}</a>
      </section>
    `;
  }
  return `
    <section class="card timeline-meeting timeline-meeting-none" data-next-meeting="none">
      <div class="timeline-meeting-top">
        <span class="timeline-eyebrow">下一次见面</span>
        <span class="timeline-meeting-seal" aria-hidden="true">${icon('calendar', 'icon', 20)}</span>
      </div>
      <h2 class="timeline-meeting-title timeline-meeting-title-small">下一次见面，还在计划里</h2>
      <p class="timeline-meeting-note">新建一段行程并填上日期，它会成为日历里的彩色圆圈，也会成为下一次倒计时。</p>
      <a class="btn btn-primary btn-small" href="#/trips/new">${icon('plus', 'icon', 17)}新建行程</a>
    </section>
  `;
}

function cityStatsHtml(state, today) {
  const stats = getCityTogetherStats(state, { today });
  const maxDays = Math.max(1, ...stats.groups.map((group) => group.days));
  const rows = stats.groups.map((group) => {
    const width = Math.max(4, Math.round((group.days / maxDays) * 100));
    const nameIcon = group.isUnassigned ? 'info' : 'pin';
    const cityColor = group.cityId ? getCityColor(state, group.cityId) : null;
    return `
      <div class="timeline-city-row${group.isUnassigned ? ' is-unassigned' : ''}${cityColor ? ` trip-tone-${cityColor.id}` : ''}">
        <div class="timeline-city-row-head">
          <span class="timeline-city-name"><span class="timeline-city-name-icon" aria-hidden="true"${cityColor ? ` style="color:${cityColor.value}"` : ''}>${icon(nameIcon, 'icon', 14)}</span>${esc(group.name)}</span>
          <span class="timeline-city-days"><strong>${group.days}</strong> 天</span>
        </div>
        <div class="timeline-city-track" aria-hidden="true"><span style="width: ${width}%${cityColor ? `; background:${cityColor.value}` : ''}"></span></div>
        <p class="timeline-city-meta">${group.tripCount} 段行程 · 占已发生一起日 ${group.percent.toFixed(1)}%</p>
      </div>
    `;
  }).join('');
  const hasCity = stats.cityCount > 0;
  const body = stats.totalDays > 0
    ? `
      <p class="timeline-city-lead">截至今天，已经一起度过 <strong>${stats.totalDays}</strong> 天${hasCity ? `，走过的城市有 <strong>${stats.cityCount}</strong> 座` : ''}。</p>
      <div class="timeline-city-list">${rows}</div>
      ${stats.unassignedTripCount > 0 ? `<p class="timeline-city-tip">${icon('info', 'icon', 16)}<span>有 ${stats.unassignedTripCount} 段行程还有日子没安排城市，已归入「未标记城市」。<a class="timeline-inline-link" href="#/trips">去行程账本补上 ${icon('chevron-right', 'icon', 14)}</a></span></p>` : ''}
      <p class="timeline-section-note">只统计到今天为止已经发生的日子。同一城市里重叠的行程只算一次；同一日期跨城市时，会分别计入所在城市。</p>
    `
    : emptyState({
      iconName: 'pin',
      title: '还没有一起走过的日子',
      text: '给已发生的行程安排每天所在的城市，这里就会记住你们把日子落在了哪座城市。',
      actionHtml: `<a class="btn btn-secondary btn-small" href="#/trips">去行程账本</a>`,
      compact: true,
    });
  return `
    <section class="card timeline-city-card" data-timeline-cities>
      <div class="timeline-section-head">
        <div>
          <p class="timeline-kicker">一起走过的城市</p>
          <h2 class="timeline-section-title">把日子落在了哪里</h2>
        </div>
        <span class="timeline-section-icon" aria-hidden="true">${icon('pin', 'icon', 21)}</span>
      </div>
      ${body}
    </section>
  `;
}

function anniversaryRowHtml(info, today, fromParam) {
  const anniversary = info.anniversary;
  const targetDate = info.nextDate || anniversary.date;
  const editHref = buildHash(`/anniversaries/${encodeURIComponent(anniversary.id)}/edit`, fromParam);
  let count;
  if (info.isPast) {
    count = '<span class="timeline-anniv-count is-past">已过</span>';
  } else if (info.isToday) {
    count = '<span class="timeline-anniv-count is-today">今天</span>';
  } else {
    count = `<span class="timeline-anniv-count"><strong>${info.daysUntil}</strong><small>天后</small></span>`;
  }
  let note;
  if (info.isPast) note = '一次性纪念日';
  else if (anniversary.yearly) {
    if (info.isToday) note = info.years > 0 ? `${info.years} 周年 · 就是今天` : '就是今天 · 每年重复';
    else note = info.years > 0 ? `${info.years} 周年 · 每年重复` : '每年重复';
  } else {
    note = info.isToday ? '就是今天 · 仅此一次' : '仅此一次';
  }
  return `
    <li>
      <a class="timeline-anniv-row${info.isToday ? ' is-today' : ''}${info.isPast ? ' is-past' : ''}" href="${esc(editHref)}" aria-label="编辑纪念日：${esc(anniversary.title)}">
        <span class="timeline-anniv-date"><strong>${esc(formatDateCN(targetDate))}</strong><small>${targetDate.slice(0, 4)} 年</small></span>
        <span class="timeline-anniv-copy"><strong>${esc(anniversary.title)}</strong><small>${esc(note)}</small></span>
        ${count}
        <span class="timeline-anniv-edit" aria-hidden="true">${icon('edit', 'icon', 15)}</span>
      </a>
    </li>
  `;
}

function anniversariesHtml(state, today, fromParam) {
  const overview = getAnniversaryOverview(state, { today });
  const upcoming = overview.upcoming.map((info) => anniversaryRowHtml(info, today, fromParam)).join('');
  const past = overview.past.map((info) => anniversaryRowHtml(info, today, fromParam)).join('');
  const list = upcoming
    ? `<ul class="timeline-anniv-list">${upcoming}</ul>`
    : `<p class="timeline-anniv-empty">还没有即将到来的纪念日。把重要的那天记下来，让我们替彼此记得。</p>`;
  return `
    <section class="card timeline-anniv-card" data-timeline-anniversaries>
      <div class="timeline-section-head">
        <div>
          <p class="timeline-kicker">把重要的日子留住</p>
          <h2 class="timeline-section-title">我们的纪念日</h2>
        </div>
        <a class="btn btn-secondary btn-small timeline-anniv-add" href="${esc(buildHash('/anniversaries/new', fromParam))}">${icon('plus', 'icon', 16)}添加</a>
      </div>
      ${list}
      ${past ? `<details class="timeline-anniv-past"><summary>已经走过的一次性纪念日 · ${overview.past.length}</summary><ul class="timeline-anniv-list">${past}</ul></details>` : ''}
    </section>
  `;
}

function journeyHtml(state, today, params, fromParam) {
  const groups = getTimelineYearGroups(state);
  if (groups.length === 0) {
    return `
      <section class="card timeline-journey-card" data-timeline-journey>
        <div class="timeline-section-head">
          <div>
            <p class="timeline-kicker">一路走来的日子</p>
            <h2 class="timeline-section-title">相处时间线</h2>
          </div>
          <span class="timeline-section-icon is-warm" aria-hidden="true">${icon('heart', 'icon', 20)}</span>
        </div>
        ${emptyState({
          iconName: 'calendar',
          title: '时间线还是一张白纸',
          text: '新建一段行程，它会被圈进日历，也会在这条时间线上留下一个彩色的坐标。',
          actionHtml: `<a class="btn btn-primary btn-small" href="#/trips/new">${icon('plus', 'icon', 16)}新建第一段行程</a>`,
          compact: true,
        })}
      </section>
    `;
  }
  const selectedYear = groups.some((group) => group.year === params.year) ? params.year : groups[0].year;
  const group = groups.find((item) => item.year === selectedYear) || groups[0];
  const chips = groups.map((item) => {
    const href = buildHash('/timeline', { ...fromParam, year: item.year });
    return `<a class="timeline-year-chip${item.year === group.year ? ' is-active' : ''}" href="${esc(href)}"${item.year === group.year ? ' aria-current="true"' : ''}>${esc(item.year)}</a>`;
  }).join('');
  const items = group.trips.map((trip) => {
    const color = colorOn(state, trip, trip.startDate);
    const status = getTripStatus(trip, today);
    const city = cityNameOf(state, trip);
    const href = buildHash(`/trips/${encodeURIComponent(trip.id)}`);
    return `
      <li class="timeline-journey-item trip-tone-${color.id}">
        <a class="timeline-journey-card-link" href="${esc(href)}">
          <span class="timeline-journey-rail" aria-hidden="true"><span class="timeline-journey-dot"></span></span>
          <span class="timeline-journey-body">
            <span class="timeline-journey-top">
              <span class="timeline-journey-date">${esc(rangeLabel(trip))}</span>
              <span class="timeline-journey-status is-${status}">${STATUS_LABEL[status]}</span>
            </span>
            <strong class="timeline-journey-title">${esc(trip.name)}</strong>
            <span class="timeline-journey-meta">
              <span>${icon('calendar', 'icon', 14)}${getTripDayCount(trip)} 天</span>
              <span>${icon('pin', 'icon', 14)}${esc(city)}</span>
              <span class="timeline-journey-color"><i aria-hidden="true"></i>${esc(color.name)}</span>
            </span>
          </span>
          <span class="timeline-journey-chevron" aria-hidden="true">${icon('chevron-right', 'icon', 18)}</span>
        </a>
      </li>
    `;
  }).join('');
  return `
    <section class="card timeline-journey-card" data-timeline-journey>
      <div class="timeline-section-head">
        <div>
          <p class="timeline-kicker">一路走来的日子</p>
          <h2 class="timeline-section-title">相处时间线</h2>
        </div>
        <span class="timeline-section-icon is-warm" aria-hidden="true">${icon('heart', 'icon', 20)}</span>
      </div>
      <div class="timeline-year-chips" aria-label="按年份查看时间线">${chips}</div>
      <ol class="timeline-journey-list" aria-label="${esc(group.year)} 年的行程">${items}</ol>
      <p class="timeline-section-note">按行程开始日期归入年份；没有行程的日子，就是异地的日子。</p>
    </section>
  `;
}

export function renderTimeline(ctx) {
  const { state, params = {}, today } = ctx;
  const fromTogether = params.from === 'together';
  const fromParam = fromTogether ? { from: 'together' } : {};
  const backHref = fromTogether ? '#/together' : '#/me';
  const hasSince = Boolean(getTogetherMilestone(state.story?.togetherSince, today));
  const hero = milestoneHeroHtml(state, today);
  return `
    <div class="page page-timeline">
      ${subpageBar('相处时间线', { backHref })}
      <p class="page-lead">${fromTogether ? '看过相聚的日历，再把一路走来的日子串成故事。' : '把在一起的日子，串成一条属于我们的时间线。'}</p>
      ${hero}
      ${!hasSince ? `<section class="card timeline-start-empty"><span class="timeline-start-icon" aria-hidden="true">${icon('heart', 'icon', 24)}</span><div><h2>先写下在一起的第一天</h2><p>有了开始日，才能算清在一起的第几天、下个周年还有多久。</p></div></section>` : ''}
      ${sinceDetailsHtml(state, today)}
      ${nextMeetingHtml(state, today)}
      ${cityStatsHtml(state, today)}
      ${journeyHtml(state, today, params, fromParam)}
      ${anniversariesHtml(state, today, fromParam)}
      <p class="page-footnote">在一起的日子按自然日计算，包含行程首尾两天；没有行程的日子就是异地的日子。每一段相处都会好好留在这里。</p>
    </div>
  `;
}

export function renderAnniversaryForm(ctx) {
  const { state, route, params = {}, today } = ctx;
  const isEdit = route.name === 'anniversaryEdit';
  const existing = isEdit ? getAnniversaryById(state, route.id) : null;
  const fromParam = params.from === 'together' ? { from: 'together' } : {};
  const backHref = buildHash('/timeline', fromParam);
  if (isEdit && !existing) {
    return `
      <div class="page page-anniversary-form">
        ${subpageBar('编辑纪念日', { backHref })}
        <section class="card timeline-missing">
          ${emptyState({
            iconName: 'heart',
            title: '这个纪念日已经不在了',
            text: '它可能已经被删除。回到时间线，看看其它重要的日子吧。',
            actionHtml: `<a class="btn btn-primary btn-small" href="${esc(backHref)}">回到时间线</a>`,
          })}
        </section>
      </div>
    `;
  }
  const title = isEdit ? existing.title : '';
  const date = isEdit ? existing.date : today;
  const yearly = isEdit ? existing.yearly : true;
  const titleText = isEdit ? '编辑纪念日' : '添加纪念日';
  const returnTo = fromParam.from ? ' data-return-from="together"' : '';
  return `
    <div class="page page-anniversary-form">
      ${subpageBar(titleText, { backHref })}
      <p class="page-lead">${isEdit ? '改一改这段重要的记忆，日期和名字都可以重新写。' : '把第一次见面、在一起的那天，或是任何一个只属于我们的日子留下来。'}</p>
      <form class="card anniversary-form" data-form="anniversary" data-mode="${isEdit ? 'edit' : 'new'}"${isEdit ? ` data-anniversary-id="${esc(existing.id)}"` : ''}${returnTo} novalidate autocomplete="off" data-dirty-form>
        <label class="field" for="anniversary-title">
          <span class="field-label">纪念日名称 <span class="required" aria-hidden="true">*</span></span>
          <input class="input" id="anniversary-title" name="title" type="text" maxlength="${MAX_ANNIVERSARY_TITLE_LENGTH}" value="${esc(title)}" placeholder="比如：我们第一次见面" required>
          <span class="field-error" data-error-for="title" hidden></span>
        </label>
        <label class="field" for="anniversary-date">
          <span class="field-label">纪念日日期 <span class="required" aria-hidden="true">*</span></span>
          <input class="input" id="anniversary-date" name="date" type="date" value="${esc(date)}" required>
          <span class="field-error" data-error-for="date" hidden></span>
        </label>
        <label class="anniversary-repeat">
          <input type="checkbox" name="yearly" value="yearly"${yearly ? ' checked' : ''}>
          <span class="anniversary-repeat-copy">
            <strong>每年都过</strong>
            <small>周年、生日就勾选；只此一天的特别纪念日可以取消勾选。每年重复的 2 月 29 日在平年按 2 月 28 日过。</small>
          </span>
        </label>
        <span class="field-error" data-error-for="yearly" hidden></span>
        <div class="anniversary-form-actions">
          <button class="btn btn-primary btn-block" type="submit">${icon('check', 'icon', 18)}${isEdit ? '保存修改' : '保存纪念日'}</button>
        </div>
      </form>
      ${isEdit ? `
        <div class="anniversary-danger">
          <button class="btn btn-danger-soft btn-block" type="button" data-action="delete-anniversary" data-id="${esc(existing.id)}">${icon('trash', 'icon', 18)}删除这个纪念日</button>
          <p>删除后无法恢复，不会影响任何流水和行程。</p>
        </div>
      ` : ''}
    </div>
  `;
}
