// Stats tab: overview (forecast, weekly goal, charts, records, split, sea),
// achievements and the activity log.
import { t } from '../core/i18n.js';
import { formatDistance, formatDate, formatPercent, formatDayMonth, MONTHS } from '../core/format.js';
import { weeklySeries, monthlySeries, records, distribution, forecast, weeklyGoal } from '../game/stats.js';
import { weekTotals } from './panel.js';
import { renderSeaStats } from './sea.js';
import { renderActivityLog } from './activity-log.js';
import { stackedColumns, shareBar, ring } from './charts.js';
import { h } from './dom.js';

const TABS = ['overview', 'achievements', 'log'];
const ui = { tab: 'overview', period: 'week', metric: 'real' };

export const setStatsTab = (id) => {
  if (TABS.includes(id)) ui.tab = id;
};

const SERIES = (s) => [
  { id: 'run', label: t('stats.sport.run'), color: '--c-run' },
  ...(s.countCycling ? [{ id: 'ride', label: t('stats.sport.ride'), color: '--c-ride' }] : []),
  { id: 'swim', label: t('stats.sport.swim'), color: '--c-swim' },
];

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const monthName = (key, style = 'short') => {
  const [y, m] = key.split('-').map(Number);
  return style === 'short' ? MONTHS[m - 1] : `${MONTHS[m - 1]} ${y}`;
};
const dayMonth = (iso) => formatDayMonth(`${iso}T00:00:00Z`);

function section(title, ...children) {
  return h('section', { class: 'card-section paper' }, h('h2', {}, title), ...children);
}

function forecastSection(ctx) {
  const { state, activities } = ctx;
  const home = state.legs[0].from.name;
  if (state.finished) {
    const days = state.startedAt ? Math.max(1, Math.round((Date.parse(state.finishedAt) - Date.parse(state.startedAt)) / 86400000)) : 0;
    return section(t('stats.forecast'), h('p', {}, '🏁 ', t('stats.finishedOn', { date: formatDate(state.finishedAt), days })));
  }
  const f = forecast(state, activities);
  const weeklyTotal = f.weekly.run + (state.settings.countCycling ? f.weekly.ride : 0) + f.weekly.swim;
  if (!f.weekly.count) return section(t('stats.forecast'), h('p', { class: 'muted' }, t('stats.forecastNoData')));
  const lines = f.scenarios.map((sc) => {
    if (!sc.eta) return h('p', {}, t('stats.forecastNever', { what: t(sc.mode === 'swim' ? 'stats.sport.swim' : 'stats.sport.run').toLowerCase() }));
    const date = formatDate(sc.eta);
    return h('p', { class: 'forecast-line' }, sc.mode ? `${sc.mode === 'swim' ? '🏊' : '⛴️'} ${t('stats.forecastSea', { mode: t(`mode.${sc.mode}`).toLowerCase(), city: home, date })}` : `🗓️ ${t('stats.forecastLine', { city: home, date })}`);
  });
  return section(t('stats.forecast'), ...lines, h('p', { class: 'muted small' }, t('stats.forecastBasis', { km: formatDistance(weeklyTotal) })));
}

function goalSection(ctx) {
  const { state, activities, journey, onGoal } = ctx;
  const goal = journey.weeklyGoal ?? weeklyGoal(state, activities);
  const w = weekTotals(state);
  const done = w.run + (state.settings.countCycling ? w.ride : 0) + w.swim;
  const label = t('stats.goalText', { done: formatDistance(done), goal: formatDistance(goal) });
  return section(t('stats.goal'),
    h('div', { class: 'goal' },
      ring(done / goal, { label, center: formatPercent(Math.min(done / goal, 9.99)) }),
      h('div', {},
        h('p', { class: 'goal-text' }, label),
        h('p', { class: 'muted small' }, t('stats.goalHint')),
        h('div', { class: 'goal-adjust' },
          h('button', { type: 'button', class: 'btn ghost small', 'aria-label': t('stats.goalLess'), onclick: () => onGoal(Math.max(5, goal - 5)) }, '−5'),
          h('button', { type: 'button', class: 'btn ghost small', 'aria-label': t('stats.goalMore'), onclick: () => onGoal(goal + 5) }, '+5')))));
}

function chartSection(ctx, rerender) {
  const { state } = ctx;
  const series = SERIES(state.settings);
  const rows = (ui.period === 'week' ? weeklySeries(state, { metric: ui.metric }) : monthlySeries(state, { metric: ui.metric })).map((r) => ({
    ...r,
    label: ui.period === 'week' ? t('stats.weekOf', { date: dayMonth(r.key) }) : monthName(r.key, 'long'),
    short: ui.period === 'week' ? dayMonth(r.key) : monthName(r.key),
  }));
  const metricLabel = t(ui.metric === 'real' ? 'stats.real' : 'stats.map');
  const periodLabel = t(ui.period === 'week' ? 'stats.perWeek' : 'stats.perMonth');
  const { chart, table } = stackedColumns(rows, series, {
    format: (n) => formatDistance(n, 'km', { digits: n < 10 ? 1 : 0 }),
    ariaLabel: t('stats.chartLabel', { metric: metricLabel, period: periodLabel.toLowerCase() }),
    totalLabel: t('stats.total'),
    periodLabel: t('stats.period'),
  });
  const toggle = (key, values) => h('div', { class: 'seg small', role: 'group' }, ...values.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(ui[key] === v), onclick: () => {
    ui[key] = v;
    rerender();
  } }, label)));
  return section(t('stats.chart'),
    h('div', { class: 'filters' }, toggle('period', [['week', t('stats.perWeek')], ['month', t('stats.perMonth')]]), toggle('metric', [['real', t('stats.real')], ['map', t('stats.map')]])),
    h('ul', { class: 'legend' }, ...series.map((s) => h('li', {}, h('span', { class: 'swatch', style: `background:var(${s.color})`, 'aria-hidden': 'true' }), s.label))),
    chart,
    h('details', { class: 'table-view' }, h('summary', {}, t('stats.table')), table));
}

function recordsSection(ctx) {
  const r = records(ctx.state, ctx.activities);
  const item = (label, value, sub) => h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label), sub ? h('span', { class: 'stat-sub' }, sub) : null);
  const longest = (g, label) => (r.longest[g] ? item(label, formatDistance(r.longest[g].realKm), formatDate(r.longest[g].date)) : null);
  const none = t('stats.none');
  return section(t('stats.records'), h('div', { class: 'stat-grid' },
    longest('run', t('stats.longestRun')),
    ctx.state.settings.countCycling ? longest('ride', t('stats.longestRide')) : null,
    longest('swim', t('stats.longestSwim')),
    item(t('stats.bestWeek'), r.bestWeek ? formatDistance(r.bestWeek.km) : none, r.bestWeek ? formatDate(r.bestWeek.week) : null),
    item(t('stats.paceRun'), r.pace.run ? `${mmss(r.pace.run.secPerKm)} /km` : none),
    ctx.state.settings.countCycling ? item(t('stats.speedRide'), r.pace.ride ? `${r.pace.ride.kmh.toFixed(1)} km/h` : none) : null,
    item(t('stats.paceSwim'), r.pace.swim ? `${mmss(r.pace.swim.secPerKm / 10)} /100 m` : none),
    item(t('stats.streak'), t('stats.days', { n: r.streak.current }), t('stats.bestStreak') + ': ' + t('stats.days', { n: r.streak.best }))));
}

function splitSection(ctx) {
  const d = distribution(ctx.state);
  const items = [
    { id: 'run', label: t('stats.sport.run'), color: '--c-run', value: d.km.run },
    ...(ctx.state.settings.countCycling ? [{ id: 'ride', label: t('stats.sport.ride'), color: '--c-ride', value: d.km.ride }] : []),
    { id: 'ferry', label: t('stats.sport.ferry'), color: '--c-ferry', value: d.km.ferry },
    { id: 'swim', label: t('stats.sport.swim'), color: '--c-swim', value: d.km.swim },
  ];
  return section(t('stats.split'), h('p', { class: 'muted small' }, t('stats.splitText')), shareBar(items, { ariaLabel: items.map((i) => `${i.label} ${formatPercent(d.total ? i.value / d.total : 0)}`).join(', '), format: formatPercent }));
}

function achievementsView(ctx) {
  const list = ctx.achievements.filter((a) => a.visible);
  const unlocked = list.filter((a) => a.unlocked).length;
  const cats = [...new Set(list.map((a) => a.def.category))];
  return [
    h('p', { class: 'muted' }, t('achievements.unlocked', { n: unlocked, total: list.length })),
    ...cats.map((cat) => h('section', { class: 'ach-section' },
      h('h2', {}, t(`achievements.category.${cat}`)),
      h('ul', { class: 'ach-grid' }, ...list.filter((a) => a.def.category === cat).map((a) => {
        const secret = a.def.hidden && !a.unlocked;
        const name = secret ? t('achievements.hiddenName') : t(`achievement.${a.id}.name`);
        const desc = secret ? t('achievements.hiddenDesc') : t(`achievement.${a.id}.desc`);
        const pct = a.target ? Math.min(1, a.value / a.target) : 0;
        return h('li', { class: `ach${a.unlocked ? ' on' : ''}` },
          h('span', { class: 'ach-icon', 'aria-hidden': 'true' }, secret ? '❔' : a.def.icon),
          h('span', { class: 'ach-body' },
            h('strong', {}, name),
            h('span', { class: 'ach-desc' }, desc),
            a.unlocked
              ? h('span', { class: 'ach-date' }, a.at ? t('achievements.earned', { date: formatDate(a.at) }) : '✓')
              : !secret && a.target > 1 ? h('span', { class: 'ach-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct * 100), 'aria-label': name }, h('span', { style: `width:${(pct * 100).toFixed(1)}%` })) : h('span', { class: 'ach-date muted' }, t('achievements.locked'))));
      })))),
  ];
}

export function renderStats(view, ctx) {
  const rerender = () => renderStats(view, ctx);
  const tabs = h('div', { class: 'seg', role: 'tablist', 'aria-label': t('nav.stats') },
    ...TABS.map((id) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === ui.tab), onclick: () => {
      ui.tab = id;
      rerender();
    } }, t(`stats.tab.${id}`))));
  let body;
  if (ui.tab === 'overview') {
    const sea = h('section', { class: 'card-section paper' });
    renderSeaStats(sea, ctx.state);
    body = [forecastSection(ctx), goalSection(ctx), chartSection(ctx, rerender), recordsSection(ctx), splitSection(ctx), sea];
  } else if (ui.tab === 'achievements') {
    body = achievementsView(ctx);
  } else {
    const log = h('div', { id: 'activity-log' });
    renderActivityLog(log, ctx.state);
    body = [log];
  }
  view.replaceChildren(h('h1', {}, t('nav.stats')), tabs, h('div', { class: 'stats-body', role: 'tabpanel' }, ...body));
}
