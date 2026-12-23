import {
  createCalendarAutomation,
  createCalendarbp,
} from './calendarsFunctions';
import { eachDayOfInterval } from 'date-fns';

export const CALENDAR_EXPORT_FORMATS = [
  { extension: '.bprelease', label: 'Blue Prism' },
  { extension: '.csv', label: 'UiPath' },
  { extension: '.txt', label: 'Automation Anywhere' },
];

export const getCalendarExportYears = (calendar) =>
  [...new Set((calendar.añosStore || []).map(({ año }) => Number(año))
    .filter((year) => Number.isInteger(year) && year >= 1000 && year <= 9999))].sort((a, b) => a - b);

const formatDateKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const createBpreleaseBlob = (calendarTemplate) => {
  const content =
    `${calendarTemplate.header}\n` +
    `${calendarTemplate.name}\n` +
    `${calendarTemplate.notes}\n` +
    `${calendarTemplate.created}\n` +
    `${calendarTemplate.id}\n` +
    `${calendarTemplate.package_name}\n` +
    `${calendarTemplate.created_by}\n` +
    `${calendarTemplate.contents}\n` +
    `${calendarTemplate.calendar}\n` +
    `${calendarTemplate.schedule_calendar}\n` +
    `${calendarTemplate.other_holidays}\n` +
    `${calendarTemplate.close_tickets}\n`;

  return new Blob([content], { type: '' });
};

const getActiveDates = (years) => {
  const removedDateKeys = new Set(
    years.flatMap(year => year.aditionalDaysToRemove || [])
      .map(formatDateKey)
      .filter(Boolean)
  );
  const activeDates = new Map();

  years.flatMap(year => [
    ...(year.diasActivosStore || []),
    ...(year.aditionalDaysToAdd || []),
  ]).forEach(date => {
    const dateKey = formatDateKey(date);
    if (dateKey && !removedDateKeys.has(dateKey)) activeDates.set(dateKey, new Date(date));
  });

  return [...activeDates.values()].sort((left, right) => left - right);
};

const getCalendarBounds = (years, title) => {
  const ranges = years.flatMap(year =>
    (year.capasStore || []).map(layer => layer.data || {})
  );
  const starts = ranges.map(range => Date.parse(range.initCalendar)).filter(Number.isFinite);
  const finishes = ranges.map(range => Date.parse(range.finishCalendar)).filter(Number.isFinite);

  if (starts.length === 0 || finishes.length === 0) {
    throw new Error(`El calendario "${title}" no tiene un rango de fechas válido`);
  }

  return {
    start: new Date(Math.min(...starts)),
    finish: new Date(Math.max(...finishes)),
  };
};

/** Creates the same export payload used for individual calendar downloads. */
export const createCalendarExport = (calendar, extension, userName, selectedYears) => {
  const selection = selectedYears && new Set(selectedYears.map(Number));
  const years = selection
    ? (calendar.añosStore || []).filter(({ año }) => selection.has(Number(año)))
    : calendar.añosStore;
  if (selection && !years.length) throw new Error('El calendario no tiene datos para los años seleccionados.');

  const dates = getActiveDates(years).filter(date => !selection || selection.has(date.getFullYear()));
  const filename = calendar.titleStore.trim().replace(/[/\\:*?"<>|]/g, '_') + extension;

  if (selection && (extension === '.bprelease' || extension === '.csv')) {
    const activeDateKeys = new Set(dates.map(formatDateKey));
    const excludedDates = [...new Set(years.flatMap((year) => {
      const bounds = getCalendarBounds([year], calendar.titleStore);
      const start = new Date(Math.max(+bounds.start, +new Date(Number(year.año), 0, 1)));
      const end = new Date(Math.min(+bounds.finish, +new Date(Number(year.año), 11, 31, 23, 59, 59)));
      if (end < start) throw new Error(`El calendario "${calendar.titleStore}" no tiene un rango válido para ${year.año}.`);
      return eachDayOfInterval({ start, end }).map(formatDateKey).filter(date => !activeDateKeys.has(date));
    }))].sort();

    if (extension === '.csv') {
      return { blob: new Blob([['ExcludedDate', ...excludedDates].join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8;' }), filename };
    }

    return { blob: createBpreleaseBlob(createCalendarbp(dates, calendar.titleStore, userName, undefined, undefined, excludedDates)), filename };
  }

  if (extension === '.bprelease') {
    const { start, finish } = getCalendarBounds(years, calendar.titleStore);
    const template = createCalendarbp(
      dates,
      calendar.titleStore,
      userName,
      start,
      finish
    );

    return {
      blob: createBpreleaseBlob(template),
      filename,
    };
  }

  if (extension === '.csv') {
    const { start, finish } = getCalendarBounds(years, calendar.titleStore);
    const activeDateKeys = new Set(dates.map(formatDateKey));
    const excludedDates = eachDayOfInterval({ start, end: finish })
      .map(formatDateKey)
      .filter(date => !activeDateKeys.has(date));
    const csvContent = ['ExcludedDate', ...excludedDates].join('\r\n') + '\r\n';

    return {
      blob: new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      filename,
    };
  }

  if (extension === '.txt') {
    const txtContent = createCalendarAutomation(dates).join('\r\n');

    return {
      blob: new Blob([txtContent], { type: 'text/plain;charset=utf-8;' }),
      filename,
    };
  }

  throw new Error(`Formato de exportación no soportado: ${extension}`);
};
