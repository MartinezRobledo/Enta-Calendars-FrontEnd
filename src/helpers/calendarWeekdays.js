export const CALENDAR_WEEKDAYS = Object.entries({
  Lunes: 0,
  Martes: 1,
  Miercoles: 2,
  Jueves: 3,
  Viernes: 4,
  Sabado: 5,
  Domingo: 6,
});

export const normalizeCalendarWeekdays = (byWeekday, allDays) => {
  const savedDays = new Set(Object.values(byWeekday || {}).map(Number));
  const selected = CALENDAR_WEEKDAYS.filter(([, day]) => savedDays.has(day));
  return Object.fromEntries(allDays && !selected.length ? CALENDAR_WEEKDAYS : selected);
};
