// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `computers`.
//
// The use case: the hall tablet shows who is at which computer, and how long
// the computers were used today and over the week (the children's screen
// time, your own working day).
//
// Budget (8 components, 2 texts): the active time today and the time in the
// chosen category as tiles, a bar chart of the last 7 days, a status list of
// the computers (in use with the application, away, off); a message instead
// when the configuration has a problem. Each block but the active time has a
// setting to hide it, and the widget shows one computer or all of them.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { minutes } from './aw/model.js';
import { WIDGET_KEY } from './hub.js';
import { formatDuration, pick } from './texts.js';

const MAX_COMPUTERS = 10;

export const TEXT = {
  noComputer: {
    en: 'No computer yet: are the ActivityWatch watchers running?',
    fr: "Aucun ordinateur pour l'instant : les watchers ActivityWatch tournent-ils ?",
    de: 'Noch kein Computer: Laufen die ActivityWatch-Watcher?',
    es: 'Todavía ningún ordenador: ¿están en marcha los watchers de ActivityWatch?',
  },
  unknownComputer: {
    en: 'This computer is no longer reported by ActivityWatch.',
    fr: "Cet ordinateur n'est plus signalé par ActivityWatch.",
    de: 'Dieser Computer wird von ActivityWatch nicht mehr gemeldet.',
    es: 'ActivityWatch ya no informa de este ordenador.',
  },
  activeToday: {
    en: 'Active today',
    fr: "Actif aujourd'hui",
    de: 'Heute aktiv',
    es: 'Activo hoy',
  },
  chart: {
    en: 'Last 7 days',
    fr: '7 derniers jours',
    de: 'Letzte 7 Tage',
    es: 'Últimos 7 días',
  },
  series: {
    en: 'Active time',
    fr: "Temps d'activité",
    de: 'Aktive Zeit',
    es: 'Tiempo activo',
  },
  inUse: { en: 'In use', fr: 'Utilisé', de: 'In Benutzung', es: 'En uso' },
  away: { en: 'Away', fr: 'Inactif', de: 'Inaktiv', es: 'Inactivo' },
  off: { en: 'Off', fr: 'Éteint', de: 'Aus', es: 'Apagado' },
};

const t = (text, language) => pick(text, language);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
// A setting left untouched (or a widget added before it existed) shows the block.
const shown = (value) => value !== false && value !== 'false';

function message(text, language) {
  return {
    ttl_seconds: 60,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

function row(hub, computer, showApp, language) {
  const name = fit(hub.nameOf(computer.hostname), 40);
  if (computer.presence.active) {
    const app = showApp && computer.window.app ? ` · ${computer.window.app}` : '';
    return {
      label: name,
      icon: 'monitor',
      value: fit(`${t(TEXT.inUse, language)}${app}`, 40),
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  return {
    label: name,
    icon: 'monitor',
    value: t(computer.presence.stale ? TEXT.off : TEXT.away, language),
    color: computer.presence.stale ? WIDGET_COLORS.NEUTRAL : WIDGET_COLORS.WARNING,
  };
}

async function get(hub, { settings = {}, language = 'en' }) {
  const status = hub.connectionStatus();
  if (!status.connected) {
    return message(status.message, language);
  }
  let computers = hub.list();
  if (typeof settings.computer === 'string' && settings.computer) {
    const hostname = hub.hostnameOf(settings.computer);
    if (!hostname) {
      return message(TEXT.unknownComputer, language);
    }
    computers = [hub.computers.get(hostname)];
  }
  if (computers.length === 0) {
    return message(TEXT.noComputer, language);
  }
  const sum = (key) => computers.reduce((total, computer) => total + computer.totals[key], 0);
  const components = [
    {
      type: 'value',
      value: formatDuration(sum('activeSeconds')),
      label: t(TEXT.activeToday, language),
      icon: 'clock',
      color: WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (hub.config.category.length > 0 && shown(settings.show_category)) {
    components.push({
      type: 'value',
      value: formatDuration(sum('categorySeconds')),
      label: fit(hub.config.category.at(-1), 24),
      icon: 'tag',
      color: WIDGET_COLORS.PRIMARY,
    });
  }
  const weeks = computers.map((computer) => computer.week).filter(Boolean);
  if (shown(settings.show_chart) && weeks.length > 0) {
    // Added up by date: a computer off since yesterday has a week one day behind.
    const byDate = new Map();
    for (const week of weeks) {
      for (const day of week) {
        byDate.set(day.date, (byDate.get(day.date) ?? 0) + day.seconds);
      }
    }
    const days = [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, seconds]) => ({ date, seconds }));
    components.push({
      type: 'chart',
      chart_type: 'bar',
      title: t(TEXT.chart, language),
      unit: 'min',
      series: [
        {
          name: t(TEXT.series, language),
          // Noon UTC: the bar stays on its day whatever the browser's zone.
          points: days.map((day) => ({ t: `${day.date}T12:00:00.000Z`, v: minutes(day.seconds) })),
        },
      ],
    });
  }
  components.push({
    type: 'status',
    items: computers
      .slice(0, MAX_COMPUTERS)
      .map((computer) => row(hub, computer, shown(settings.show_app), language)),
  });
  return { ttl_seconds: 60, components };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get },
};
