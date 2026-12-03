// Onboarding: intro → start city → direction → cycling → water crossings →
// scale → start date → connect (Strava or demo) → summary.
import { t } from '../core/i18n.js';
import { flag, formatDistance, formatDate } from '../core/format.js';
import { buildLegs } from '../game/route.js';
import { SCALES, DEFAULT_SCALE_ID, defaultFerryFactor, scaleById } from '../game/scales.js';
import { estimateWeeks, durationParts, weeklyFromHistory } from '../game/estimate.js';
import { createMap, fitWorld } from '../map/map.js';
import { h, radioCards } from './dom.js';
import { connectButton } from './strava-brand.js';

const L = globalThis.L;
const STEPS = ['intro1', 'intro2', 'intro3', 'start', 'direction', 'cycling', 'sea', 'scale', 'date', 'connect', 'summary'];
const INTRO_ART = { intro1: '🏃‍♀️➜🗺️', intro2: '🏙️ 🗽 🕌 ⛴️', intro3: '🌍' };
const todayISO = () => new Date().toISOString().slice(0, 10);

/**
 * @param {HTMLElement} root
 * @param {{route, land, history?: Array, stravaAvailable?: boolean}} ctx
 * @returns {Promise<object>} resolves with the chosen journey draft
 */
export function runOnboarding(root, ctx) {
  return new Promise((resolve) => {
    const draft = {
      startStopId: 'copenhagen',
      direction: 'east',
      countCycling: null,
      seaDefault: 'ask',
      scaleId: DEFAULT_SCALE_ID,
      startMode: 'today',
      startDate: todayISO(),
      source: null,
      manual: { run: 25, ride: 50, swim: 2 },
    };
    let step = 0;
    let miniMap = null;

    root.hidden = false;
    root.replaceChildren();
    const progress = h('div', { class: 'ob-progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': STEPS.length });
    const progressBar = h('span');
    progress.append(progressBar);
    const body = h('div', { class: 'ob-body' });
    const back = h('button', { class: 'btn ghost', type: 'button' }, t('onboarding.back'));
    const next = h('button', { class: 'btn', type: 'button' }, t('onboarding.next'));
    const skip = h('button', { class: 'link', type: 'button' }, t('onboarding.skip'));
    root.append(h('div', { class: 'ob-top' }, progress, skip), body, h('div', { class: 'ob-foot' }, back, next));

    back.addEventListener('click', () => go(step - 1));
    next.addEventListener('click', () => {
      if (STEPS[step] === 'summary') return finish();
      go(step + 1);
    });
    skip.addEventListener('click', () => go(STEPS.indexOf('start')));

    function finish() {
      const sc = scaleById(draft.scaleId);
      const settings = {
        routeId: ctx.route.id,
        startStopId: draft.startStopId,
        direction: draft.direction,
        countCycling: !!draft.countCycling,
        includeVirtualRun: true,
        includeVirtualRide: true,
        seaDefault: draft.seaDefault,
        scaleId: sc.id,
        scale: sc.multiplier,
        ferryFactor: defaultFerryFactor(sc.id),
        startDate: draft.startMode === 'today' ? todayISO() : draft.startDate,
      };
      root.hidden = true;
      root.replaceChildren();
      miniMap?.remove();
      resolve({ settings, source: draft.source });
    }

    function valid() {
      switch (STEPS[step]) {
        case 'cycling': return draft.countCycling !== null;
        case 'connect': return !!draft.source;
        case 'date': return draft.startMode === 'today' || (draft.startDate && draft.startDate <= todayISO());
        default: return true;
      }
    }
    const refreshNav = () => {
      next.disabled = !valid();
      back.hidden = step === 0;
      skip.hidden = step >= 3;
      next.textContent = STEPS[step] === 'summary' ? t('onboarding.summary.start') : t('onboarding.next');
    };

    function go(i) {
      step = Math.max(0, Math.min(STEPS.length - 1, i));
      miniMap?.stop();
      miniMap?.remove();
      miniMap = null;
      progressBar.style.width = `${((step + 1) / STEPS.length) * 100}%`;
      progress.setAttribute('aria-valuenow', step + 1);
      progress.setAttribute('aria-label', t('onboarding.stepOf', { n: step + 1, total: STEPS.length }));
      body.replaceChildren(render[STEPS[step]]());
      body.scrollTop = 0;
      refreshNav();
      const title = body.querySelector('h1');
      title?.setAttribute('tabindex', '-1');
      title?.focus({ preventScroll: true });
      if (STEPS[step] === 'start') initMiniMap();
    }

    // ---- steps ------------------------------------------------------------
    const intro = (key) => () =>
      h('section', { class: 'ob-step ob-intro' },
        h('div', { class: 'ob-art', 'aria-hidden': 'true' }, INTRO_ART[key]),
        h('h1', {}, t(`onboarding.${key}.title`)),
        h('p', {}, t(`onboarding.${key}.text`)));

    const startable = ctx.route.stops.filter((s) => s.startable).sort((a, b) => a.name.localeCompare(b.name));

    function initMiniMap() {
      const el = body.querySelector('.ob-map');
      miniMap = createMap(el, { land: ctx.land, interactive: true });
      fitWorld(miniMap, { animate: false });
      const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
      const markers = new Map();
      for (const s of startable) {
        const m = L.circleMarker([s.lat, s.lng], { radius: 6, weight: 2, color: css('--stop-edge'), fillColor: css('--stop'), fillOpacity: 1 });
        m.bindTooltip(`${flag(s.iso)} ${s.name}`);
        m.on('click', () => select(s.id, true));
        m.addTo(miniMap);
        markers.set(s.id, m);
      }
      const paint = () => {
        for (const [id, m] of markers) {
          const on = id === draft.startStopId;
          m.setStyle({ fillColor: on ? css('--track-land') : css('--stop'), color: on ? css('--track-land') : css('--stop-edge'), radius: on ? 9 : 6 });
          if (on) m.bringToFront();
        }
      };
      paint();
      body.addEventListener('ob-select', paint);
    }

    function select(id, fromMap) {
      draft.startStopId = id;
      const s = ctx.route.stops.find((x) => x.id === id);
      body.querySelector('.ob-selected').textContent = t('onboarding.start.selected', { city: `${flag(s.iso)} ${s.name}` });
      body.querySelectorAll('.city-list input').forEach((i) => (i.checked = i.value === id));
      if (fromMap) body.querySelector(`.city-list input[value="${id}"]`)?.closest('label')?.scrollIntoView({ block: 'nearest' });
      body.dispatchEvent(new Event('ob-select'));
    }

    const render = {
      intro1: intro('intro1'),
      intro2: intro('intro2'),
      intro3: intro('intro3'),

      start() {
        const list = h('div', { class: 'city-list', role: 'radiogroup', 'aria-label': t('onboarding.start.title') });
        const empty = h('p', { class: 'muted', hidden: true });
        for (const s of startable) {
          const input = h('input', { type: 'radio', name: 'start', value: s.id });
          input.checked = s.id === draft.startStopId;
          input.addEventListener('change', () => select(s.id, false));
          list.append(h('label', { class: 'city', 'data-q': `${s.name} ${s.country}`.toLowerCase() }, input,
            h('span', { class: 'flag', 'aria-hidden': 'true' }, flag(s.iso)),
            h('span', { class: 'city-name' }, s.name), h('span', { class: 'muted' }, s.country)));
        }
        const search = h('input', { type: 'search', class: 'search', placeholder: t('onboarding.start.search'), 'aria-label': t('onboarding.start.search'), autocomplete: 'off' });
        search.addEventListener('input', () => {
          const q = search.value.trim().toLowerCase();
          let shown = 0;
          list.querySelectorAll('.city').forEach((c) => {
            const on = !q || c.dataset.q.includes(q);
            c.hidden = !on;
            shown += on;
          });
          empty.hidden = shown > 0;
          empty.textContent = t('onboarding.start.noResults', { q: search.value });
        });
        const s = ctx.route.stops.find((x) => x.id === draft.startStopId);
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.start.title')),
          h('p', { class: 'muted' }, t('onboarding.start.text')),
          h('div', { class: 'ob-map', role: 'region', 'aria-label': 'Map of start cities' }),
          h('p', { class: 'ob-selected', 'aria-live': 'polite' }, t('onboarding.start.selected', { city: `${flag(s.iso)} ${s.name}` })),
          search, empty, list);
      },

      direction() {
        const firstStops = (dir) => {
          const { legs } = buildLegs(ctx.route, draft.startStopId, dir);
          return legs.slice(0, 6).map((l) => l.to).filter((s, i, arr) => s.type !== 'sea' || arr[i - 1]?.crossing !== s.crossing)
            .slice(0, 4).map((s) => (s.type === 'sea' ? `🌊 ${s.crossingName}` : `${flag(s.iso)} ${s.name}`)).join(' → ');
        };
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.direction.title')),
          radioCards('direction', [
            { value: 'east', icon: '➡️', title: t('onboarding.direction.east'), text: t('onboarding.direction.via', { stops: firstStops('east') }) },
            { value: 'west', icon: '⬅️', title: t('onboarding.direction.west'), text: t('onboarding.direction.via', { stops: firstStops('west') }) },
          ], draft.direction, (v) => (draft.direction = v)));
      },

      cycling() {
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.cycling.title')),
          radioCards('cycling', [
            { value: 'yes', icon: '🏃🚴', title: t('onboarding.cycling.yes') },
            { value: 'no', icon: '🏃', title: t('onboarding.cycling.no') },
          ], draft.countCycling === null ? null : draft.countCycling ? 'yes' : 'no', (v) => {
            draft.countCycling = v === 'yes';
            refreshNav();
          }),
          h('p', { class: 'note' }, '🔒 ', t('onboarding.cycling.locked')));
      },

      sea() {
        const legend = draft.scaleId === 'legend';
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.sea.title')),
          h('p', { class: 'muted' }, t('onboarding.sea.text')),
          radioCards('sea', [
            { value: 'ferry', icon: '⛴️', title: t('onboarding.sea.ferry'), text: legend ? t('onboarding.sea.ferryTextLegend') : t('onboarding.sea.ferryText', { factor: defaultFerryFactor(draft.scaleId) }) },
            { value: 'swim', icon: '🏊', title: t('onboarding.sea.swim'), text: t('onboarding.sea.swimText') },
            { value: 'ask', icon: '❓', title: t('onboarding.sea.ask'), text: t('onboarding.sea.askText') },
          ], draft.seaDefault, (v) => (draft.seaDefault = v)));
      },

      scale() {
        const { landKm, seaKm } = buildLegs(ctx.route, draft.startStopId, draft.direction);
        const hist = weeklyFromHistory(ctx.history ?? [], { includeVirtualRun: true, includeVirtualRide: true });
        const hasHistory = hist.count > 0;
        const weekly = () => (hasHistory ? hist : draft.manual);
        const weeklyKm = () => weekly().run + (draft.countCycling ? weekly().ride : 0);
        const basis = h('p', { class: 'muted' });
        const cards = SCALES.map((sc) => ({ value: sc.id, sc }));
        const estimateEls = new Map();
        const update = () => {
          basis.textContent = t('onboarding.scale.text', {
            basis: hasHistory ? t('onboarding.scale.basisHistory', { km: formatDistance(weeklyKm()) }) : t('onboarding.scale.basisManual'),
          }) + (draft.seaDefault === 'ask' ? ` ${t('onboarding.scale.assumesFerry')}` : '');
          for (const { sc } of cards) {
            const settings = { scale: sc.multiplier, ferryFactor: defaultFerryFactor(sc.id), countCycling: draft.countCycling, seaDefault: draft.seaDefault };
            const e = estimateWeeks({ landKm, seaKm }, weekly(), settings);
            const d = durationParts(e.weeks);
            const el = estimateEls.get(sc.id);
            el.textContent = d.key === 'duration.never'
              ? t('onboarding.scale.estimateNever')
              : t('onboarding.scale.estimate', { km: formatDistance(weeklyKm()), duration: t(d.key, { n: d.n }) });
          }
        };
        const group = radioCards('scale', cards.map(({ value, sc }) => {
          const est = h('span', { class: 'estimate' });
          estimateEls.set(value, est);
          const extra = [est];
          if (sc.id === 'legend') extra.push(h('strong', { class: 'honest' }, t('onboarding.scale.honest')));
          return { value, title: `${t(`scale.${sc.id}.name`)} · ${t(`scale.${sc.id}.ratio`)}`, text: t(`scale.${sc.id}.blurb`), extra };
        }), draft.scaleId, (v) => (draft.scaleId = v));

        const parts = [h('h1', {}, t('onboarding.scale.title')), basis];
        if (!hasHistory) {
          const field = (g, icon, show) => {
            if (!show) return null;
            const input = h('input', { type: 'number', min: 0, max: 2000, step: g === 'swim' ? 0.5 : 1, value: draft.manual[g], inputmode: 'decimal', 'aria-label': `${t(`sport.${g}`)} ${t('onboarding.scale.perWeek')}` });
            input.addEventListener('input', () => {
              draft.manual[g] = Math.max(0, Number(input.value) || 0);
              update();
            });
            return h('label', { class: 'manual-field' }, h('span', {}, `${icon} ${t(`sport.${g}`)}`), input, h('span', { class: 'muted' }, t('onboarding.scale.perWeek')));
          };
          parts.push(h('fieldset', { class: 'manual' }, h('legend', {}, t('onboarding.scale.manual')),
            field('run', '🏃', true), field('ride', '🚴', draft.countCycling), field('swim', '🏊', draft.seaDefault !== 'ferry')));
        }
        parts.push(group);
        const section = h('section', { class: 'ob-step' }, ...parts);
        update();
        return section;
      },

      date() {
        const dateInput = h('input', { type: 'date', max: todayISO(), value: draft.startMode === 'since' ? draft.startDate : '' , 'aria-label': t('onboarding.date.since') });
        dateInput.addEventListener('input', () => {
          draft.startDate = dateInput.value;
          draft.startMode = 'since';
          section.querySelector('input[value="since"]').checked = true;
          refreshNav();
        });
        // Tapping the date field (it fills most of the card) also picks "since"
        const pickSince = () => {
          if (draft.startMode === 'since') return;
          draft.startMode = 'since';
          section.querySelector('input[value="since"]').checked = true;
          if (!dateInput.value) {
            const d = new Date();
            d.setUTCDate(d.getUTCDate() - 30);
            dateInput.value = draft.startDate = d.toISOString().slice(0, 10);
          }
          refreshNav();
        };
        dateInput.addEventListener('focus', pickSince);
        dateInput.addEventListener('click', pickSince);
        const group = radioCards('startMode', [
          { value: 'today', icon: '📅', title: t('onboarding.date.today') },
          { value: 'since', icon: '🗓️', title: t('onboarding.date.since'), extra: [dateInput, h('span', { class: 'muted small' }, t('onboarding.date.sinceHint'))] },
        ], draft.startMode, (v) => {
          draft.startMode = v;
          if (v === 'since' && !dateInput.value) {
            const d = new Date();
            d.setUTCDate(d.getUTCDate() - 30);
            dateInput.value = draft.startDate = d.toISOString().slice(0, 10);
          }
          refreshNav();
        });
        const section = h('section', { class: 'ob-step' }, h('h1', {}, t('onboarding.date.title')), group);
        return section;
      },

      connect() {
        const strava = connectButton(t('onboarding.connect.strava'), { disabled: !ctx.stravaAvailable });
        strava.addEventListener('click', () => {
          draft.source = 'strava';
          go(step + 1);
        });
        const demo = h('button', { class: 'card-btn', type: 'button', 'aria-pressed': String(draft.source === 'demo') },
          h('span', { class: 'card-icon', 'aria-hidden': 'true' }, '🧪'),
          h('span', {}, h('strong', {}, t('onboarding.connect.demo')), h('span', { class: 'muted' }, t('onboarding.connect.demoText'))));
        demo.addEventListener('click', () => {
          draft.source = 'demo';
          go(step + 1);
        });
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.connect.title')),
          h('p', {}, t('onboarding.connect.text')),
          strava,
          ctx.stravaAvailable ? null : h('p', { class: 'muted small' }, t('onboarding.connect.stravaSoon')),
          demo);
      },

      summary() {
        const s = ctx.route.stops.find((x) => x.id === draft.startStopId);
        const parts = [
          `${flag(s.iso)} ${s.name}`,
          t(draft.direction === 'east' ? 'onboarding.summary.eastbound' : 'onboarding.summary.westbound'),
          t(draft.countCycling ? 'onboarding.summary.runRide' : 'onboarding.summary.runOnly'),
          t({ ferry: 'onboarding.summary.seaFerry', swim: 'onboarding.summary.seaSwim', ask: 'onboarding.summary.seaAsk' }[draft.seaDefault]),
          `${t(`scale.${draft.scaleId}.name`)} ${t(`scale.${draft.scaleId}.ratio`)}`,
        ];
        const line = h('p', { class: 'summary-line' });
        parts.forEach((p, i) => {
          if (i) line.append(h('span', { class: 'arrow', 'aria-hidden': 'true' }, ' → '));
          line.append(h('span', { class: 'summary-part' }, p));
        });
        const dateText = draft.source === 'demo'
          ? t('onboarding.connect.demoNote')
          : draft.startMode === 'today' ? t('onboarding.summary.fromToday') : t('onboarding.summary.since', { date: formatDate(draft.startDate) });
        return h('section', { class: 'ob-step' },
          h('h1', {}, t('onboarding.summary.title')),
          line,
          h('ul', { class: 'summary-list' },
            h('li', {}, dateText),
            h('li', {}, t(`onboarding.summary.source.${draft.source}`)),
            h('li', {}, t('more.cyclingLocked', { value: t(draft.countCycling ? 'more.yes' : 'more.no') }))));
      },
    };

    go(0);
  });
}
