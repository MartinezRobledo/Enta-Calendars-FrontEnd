export const MINUTES_PER_DAY = 1440;
export const DAY_WIDTH = 2.65;
export const RESOURCE_DEPTH = 1.95;
export const TIME_HEIGHT = 10.8;
const UNKNOWN_DURATION = 15;

export const BLOCK_TYPES = {
  scheduled: { label: 'Programado', color: '#ff986f' },
  fixed: { label: 'Inamovible', color: '#68d9ef' },
  proposed: { label: 'Propuesta', color: '#bd9cff' },
  gap: { label: 'Hueco estimado', color: '#69f6a7' },
};

const RESOURCE_COLORS = ['#6aabfa', '#ffc66d', '#62d4d9', '#f9939f', '#a995ec', '#fca06c', '#8ccdea', '#e7a4d6', '#b5cc83', '#90a3dc'];
export const matrixResourceColor = (index) => RESOURCE_COLORS[index % RESOURCE_COLORS.length];

export const formatMatrixTime = (minute) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.floor(minute % 60)).padStart(2, '0')}`;

export const formatMatrixDuration = (minutes) => {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ''}` : `${rest} min`;
};

const utcDay = (id) => Date.parse(`${id}T00:00:00Z`) / 86400000;

// Each entry is one run on one resource. Segments keep overnight runs inside their day columns.
export const layoutMatrixBlocks = (days, resources, entries) => {
  const dayIndices = new Map(days.map(({ id }, index) => [id, index]));
  const resourceIndices = new Map(resources.map(({ id }, index) => [id, index]));
  const cells = new Map();
  const firstDay = utcDay(days[0]?.id);

  for (const entry of entries) {
    const resourceIndex = resourceIndices.get(entry.resourceId);
    let dayIndex = dayIndices.get(entry.dayId);
    let start = entry.startMinute;
    if (resourceIndex == null || !Number.isFinite(start) || start < 0 || start >= MINUTES_PER_DAY) continue;
    let remaining = Number.isFinite(entry.durationMinutes) ? Math.max(1, entry.durationMinutes) : UNKNOWN_DURATION;
    if (dayIndex == null) {
      const daysBefore = firstDay - utcDay(entry.dayId);
      if (!(daysBefore > 0)) continue;
      remaining -= daysBefore * MINUTES_PER_DAY - start;
      dayIndex = 0;
      start = 0;
    }
    for (; remaining > 0 && dayIndex < days.length; dayIndex++, start = 0) {
      const duration = Math.min(MINUTES_PER_DAY - start, remaining);
      const dayId = days[dayIndex].id;
      const cellKey = `${dayIndex}:${resourceIndex}`;
      const cell = cells.get(cellKey) || [];
      cell.push({ ...entry, key: `${entry.id}:${dayId}`, dayId, dayIndex, resourceIndex, start, duration });
      cells.set(cellKey, cell);
      remaining -= duration;
    }
  }

  return [...cells.values()].flatMap((cell) => {
    cell.sort((a, b) => a.start - b.start);
    let laneEnds = [];
    let group = [];
    let groupEnd = -1;
    const finishGroup = () => {
      group.forEach((block) => { block.laneCount = laneEnds.length; });
      group = [];
      laneEnds = [];
      groupEnd = -1;
    };
    for (const block of cell) {
      if (block.start >= groupEnd) finishGroup();
      const freeLane = laneEnds.findIndex((end) => end <= block.start);
      block.lane = freeLane < 0 ? laneEnds.length : freeLane;
      laneEnds[block.lane] = block.start + block.duration;
      groupEnd = Math.max(groupEnd, laneEnds[block.lane]);
      group.push(block);
    }
    finishGroup();
    return cell;
  });
};
