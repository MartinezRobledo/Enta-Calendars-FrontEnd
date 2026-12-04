import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  FormControlLabel,
  MenuItem,
} from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import BalanceRoundedIcon from '@mui/icons-material/BalanceRounded';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import ScienceRoundedIcon from '@mui/icons-material/ScienceRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { createAutomationAnywhereTestScenario } from './automationAnywhereTestScenario';
import { calendarApi } from '../api';
import { useAuthStore } from '../hooks/useAuthStore';
import { ALL_CALENDAR_CLIENTS, useCalendarClient } from '../helpers/calendarClient';

const DAY_KEYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const EMPTY_LIST = [];
const HOUR_HEIGHT_PX = 68;

function MatrixLoadFailure({ onUnavailable }) {
  useEffect(() => { onUnavailable('No se pudo cargar la vista 3D. Podés seguir trabajando en 2D.'); }, [onUnavailable]);
  return null;
}

const ScheduleMatrix3D = lazy(() => import('../components/schedule-matrix/ScheduleMatrix3D')
  .catch(() => ({ default: MatrixLoadFailure })));

function PeriodNavigation({ scale, label, onShift, onToday }) {
  const month = scale === 'month';
  return (
    <Stack direction="row" alignItems="center" useFlexGap gap={0.5} aria-label="Navegar períodos" role="group" sx={{ color: '#e8f1fc' }}>
      <IconButton size="small" color="inherit" aria-label={month ? 'Mes anterior' : 'Semana anterior'} onClick={() => onShift(-1)}>
        <ChevronLeftRoundedIcon />
      </IconButton>
      <Typography aria-live="polite" sx={{ textAlign: 'center', minWidth: { sm: month ? 145 : 190 }, fontWeight: 700, fontSize: 14 }}>
        {label}
      </Typography>
      <IconButton size="small" color="inherit" aria-label={month ? 'Mes siguiente' : 'Semana siguiente'} onClick={() => onShift(1)}>
        <ChevronRightRoundedIcon />
      </IconButton>
      <Button size="small" onClick={onToday} sx={{ color: '#ffc0a9' }}>Hoy</Button>
    </Stack>
  );
}

const parseDate = (value) => {
  if (!value) return null;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 12);
};

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const fetchAllCalendarSummaries = async (client) => {
  const pageSize = 100;
  const calendars = [];
  let skip = 0;
  let hasMore = true;

  while (hasMore) {
    const { data } = await calendarApi.get(`/calendars/${encodeURIComponent(client)}`, {
      params: { skip, limit: pageSize },
    });
    if (!Array.isArray(data.calendars)) throw new Error('La respuesta no contiene una lista de calendarios.');
    calendars.push(...data.calendars);
    hasMore = data.pagination?.hasMore ?? data.calendars.length === pageSize;
    if (!data.calendars.length) break;
    skip += data.calendars.length;
  }

  return calendars;
};

const startOfWeek = (date) => {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
};

const daysBetween = (from, to) => Math.round((startOfWeek(to) - startOfWeek(from)) / 86400000);

const dayToken = (date) => DAY_KEYS[(date.getDay() + 6) % 7];

const isOccurrenceOn = (schedule, date) => {
  if (schedule.status !== 'ACTIVE') return false;
  const start = parseDate(schedule.startDate);
  const end = parseDate(schedule.endDate);
  if (start && date < start) return false;
  if (end && date > end) return false;

  if (schedule.scheduleType === 'DAILY' && schedule.dailyRecurrence) {
    const interval = Math.max(1, Number(schedule.dailyRecurrence.interval || 1));
    return Math.round((date - start) / 86400000) % interval === 0;
  }

  if (schedule.scheduleType === 'WEEKLY' && schedule.weeklyRecurrence) {
    const interval = Math.max(1, Number(schedule.weeklyRecurrence.interval || 1));
    const selectedDays = schedule.weeklyRecurrence.daysOfWeek || [];
    const weekNumber = start ? Math.floor(daysBetween(start, date) / 7) : 0;
    return weekNumber % interval === 0 && selectedDays.includes(dayToken(date));
  }

  if (schedule.scheduleType === 'MONTHLY' && schedule.monthlyDateRecurrence) {
    const recurrence = schedule.monthlyDateRecurrence;
    const months = recurrence.monthsOfYear || MONTH_KEYS;
    return date.getDate() === Number(recurrence.dateOfMonth) && months.includes(MONTH_KEYS[date.getMonth()]);
  }

  // The API returns other recurrence shapes (for example monthly weekday rules).
  // Until those shapes are mapped, use the authoritative next-run instant when it falls in this week.
  if (schedule.nextRun) {
    const nextRun = new Date(schedule.nextRun);
    return !Number.isNaN(nextRun.getTime()) && dateKey(nextRun) === dateKey(date);
  }

  return false;
};

const getDurationBySchedule = (activities) => {
  const durationSamples = new Map();
  activities.forEach((activity) => {
    if (activity.status !== 'COMPLETED' || !activity.automationId) return;
    const start = Date.parse(activity.startDateTime);
    const end = Date.parse(activity.endDateTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
    const samples = durationSamples.get(activity.automationId) || [];
    samples.push((end - start) / 60000);
    durationSamples.set(activity.automationId, samples);
  });

  return new Map([...durationSamples.entries()].map(([id, samples]) => {
    const sorted = [...samples].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    return [id, { median, count: samples.length }];
  }));
};

const getResourceIds = (schedule, activities, devices) => {
  if (Array.isArray(schedule.previewResourceIds)) return schedule.previewResourceIds;
  const deviceByUserId = new Map();
  devices.forEach((device) => {
    (device.defaultUsers || []).forEach((user) => deviceByUserId.set(String(user.id), String(device.id)));
  });

  const runAsDeviceIds = (schedule.runAsUserIds || [])
    .map((userId) => deviceByUserId.get(String(userId)))
    .filter(Boolean);
  if (runAsDeviceIds.length) return [...new Set(runAsDeviceIds)];

  const executionDeviceCounts = new Map();
  activities.filter((activity) => activity.automationId === schedule.id && activity.deviceId && activity.deviceId !== '-1')
    .forEach((activity) => executionDeviceCounts.set(activity.deviceId, (executionDeviceCounts.get(activity.deviceId) || 0) + 1));
  if (!executionDeviceCounts.size) return ['unassigned'];
  const maxCount = Math.max(...executionDeviceCounts.values());
  return [...executionDeviceCounts.entries()].filter(([, count]) => count === maxCount).map(([id]) => id);
};

const offsetDays = (start, days) => {
  const date = new Date(start);
  date.setDate(date.getDate() + days);
  return date;
};
const getWeekDays = (weekStart) => Array.from({ length: 7 }, (_, index) => offsetDays(weekStart, index));
const getMonthDays = (date) => Array.from(
  { length: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() },
  (_, index) => new Date(date.getFullYear(), date.getMonth(), index + 1, 12),
);
const offsetMonths = (date, months) => {
  const next = new Date(date.getFullYear(), date.getMonth() + months, 1, 12);
  next.setDate(Math.min(date.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  return next;
};

const timeToMinutes = (value) => {
  const [hours, minutes] = String(value || '00:00').split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
};
const minuteToTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const overlapsExcludedTime = (startMinute, durationMinutes, excludedRanges) => excludedRanges.some((range) => (
  startMinute < timeToMinutes(range.end) && startMinute + durationMinutes > timeToMinutes(range.start)
));

const overlapsExcludedDateRange = (start, end, excludedRanges) => {
  if (!excludedRanges.length) return false;
  const day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  for (; day <= lastDay; day.setDate(day.getDate() + 1)) {
    if (excludedRanges.some((range) => {
      const [fromHour, fromMinute] = range.start.split(':').map(Number);
      const [toHour, toMinute] = range.end.split(':').map(Number);
      const blockedStart = new Date(day);
      blockedStart.setHours(fromHour, fromMinute, 0, 0);
      const blockedEnd = new Date(day);
      blockedEnd.setHours(toHour, toMinute, 0, 0);
      return start < blockedEnd && end > blockedStart;
    })) return true;
  }
  return false;
};

const ExcludedTimeRanges = ({ ranges, onChange }) => {
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('09:00');
  const [error, setError] = useState('');

  const addRange = () => {
    if (!start || !end || timeToMinutes(start) >= timeToMinutes(end)) {
      setError('El horario de fin debe ser posterior al inicio.');
      return;
    }
    if (ranges.some((range) => range.start === start && range.end === end)) {
      setError('Ese rango ya está agregado.');
      return;
    }
    onChange([...ranges, { start, end }].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start)));
    setError('');
  };

  return (
    <Box>
      <Typography sx={{ mb: 0.5, fontWeight: 600 }}>Horarios que no sirven</Typography>
      <Typography sx={{ mb: 1, color: 'text.secondary', fontSize: 12 }}>La búsqueda evita estos rangos todos los días.</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <TextField size="small" type="time" label="Desde" value={start} onChange={(event) => setStart(event.target.value)} InputLabelProps={{ shrink: true }} />
        <TextField size="small" type="time" label="Hasta" value={end} onChange={(event) => setEnd(event.target.value)} InputLabelProps={{ shrink: true }} />
        <Button size="small" variant="outlined" onClick={addRange}>Agregar rango</Button>
      </Stack>
      {error && <Typography role="alert" sx={{ mt: 0.5, color: 'error.main', fontSize: 12 }}>{error}</Typography>}
      {ranges.length > 0 && (
        <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
          {ranges.map((range) => (
            <Chip key={`${range.start}-${range.end}`} size="small" label={`${range.start}–${range.end}`} onDelete={() => onChange(ranges.filter((item) => item !== range))} />
          ))}
        </Stack>
      )}
    </Box>
  );
};

const findNextFreeSlot = ({ getOccurrences, lookbackDays, devices, durationMinutes, from, excludedRanges = [] }) => {
  const resources = devices.filter((device) => /^CONNECTED/.test(device.status) && device.defaultUsers?.length);
  if (!resources.length) return { slot: null, unknownDurationCount: 0, eligibleResourceCount: 0 };

  const intervalMs = 15 * 60000;
  const firstSlot = new Date(Math.ceil(from.getTime() / intervalMs) * intervalMs);
  const horizonEnd = offsetDays(firstSlot, 7);
  const firstDay = new Date(firstSlot.getFullYear(), firstSlot.getMonth(), firstSlot.getDate(), 12);
  const eventsByResource = new Map(resources.map((resource) => [String(resource.id), []]));
  const dates = Array.from({ length: 8 + lookbackDays }, (_, index) => offsetDays(firstDay, index - lookbackDays));
  let unknownDurationCount = 0;

  getOccurrences(dates).forEach((item) => {
    const resourceIds = item.resourceIds.map(String).filter((id) => eventsByResource.has(id));
    if (!resourceIds.length) return;
    const start = parseDate(item.dateKey);
    const time = timeToMinutes(item.startTime);
    start.setHours(Math.floor(time / 60), time % 60, 0, 0);
    if (start >= horizonEnd) return;
    const duration = item.duration?.median;
    if (!item.startTime || !(duration > 0)) {
      if (item.dateKey >= dateKey(firstDay)) unknownDurationCount++;
      return;
    }
    const end = new Date(start.getTime() + duration * 60000);
    if (end <= firstSlot) return;
    resourceIds.forEach((id) => eventsByResource.get(id).push({ start, end }));
  });

  for (let start = firstSlot; start < horizonEnd; start = new Date(start.getTime() + intervalMs)) {
    const end = new Date(start.getTime() + durationMinutes * 60000);
    if (end > horizonEnd) break;
    if (overlapsExcludedDateRange(start, end, excludedRanges)) continue;
    const resource = resources.find(({ id }) => eventsByResource.get(String(id)).every((event) => start >= event.end || end <= event.start));
    if (resource) return { slot: { resource, start, end }, unknownDurationCount, eligibleResourceCount: resources.length };
  }

  return { slot: null, unknownDurationCount, eligibleResourceCount: resources.length };
};

const findRecurringFreeSlot = ({ occurrences, selectedDates, durationMinutes, devices, excludedRanges = [] }) => {
  const resources = devices.filter((device) => /^CONNECTED/.test(device.status) && device.defaultUsers?.length);
  if (!resources.length || !selectedDates.length) return null;

  const windows = selectedDates.map((date) => {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    return { start, end: offsetDays(start, 1) };
  });
  const busy = new Map(resources.map(({ id }) => [String(id), windows.map(() => [])]));
  occurrences.forEach((item) => {
    if (!item.startTime) return;
    const start = parseDate(item.dateKey);
    const time = timeToMinutes(item.startTime);
    start.setHours(Math.floor(time / 60), time % 60, 0, 0);
    const end = new Date(start.getTime() + (item.duration?.median || 60) * 60000);
    for (const id of new Set(item.resourceIds.map(String))) {
      const resourceDays = busy.get(id);
      if (!resourceDays) continue;
      windows.forEach((day, index) => {
        if (start < day.end && end > day.start) resourceDays[index].push({ start, end });
      });
    }
  });

  for (let startMinute = 0; startMinute <= 1440 - durationMinutes; startMinute += 15) {
    if (overlapsExcludedTime(startMinute, durationMinutes, excludedRanges)) continue;
    const candidates = windows.map((day) => {
      const start = new Date(day.start);
      start.setHours(Math.floor(startMinute / 60), startMinute % 60, 0, 0);
      return { start, end: new Date(start.getTime() + durationMinutes * 60000) };
    });
    const resource = resources.find(({ id }) => busy.get(String(id)).every((entries, index) =>
      entries.every((entry) => candidates[index].end <= entry.start || entry.end <= candidates[index].start)
    ));
    if (resource) {
      return {
        resource,
        startTime: minuteToTime(startMinute),
        dateKeys: selectedDates.map(dateKey),
        dayKeys: [...new Set(selectedDates.map(dayToken))],
        durationMinutes,
      };
    }
  }
  return null;
};

const getScheduleCalendarDates = (calendar, dates) => {
  const dateId = (value) => String(value).slice(0, 10);
  const years = new Map((calendar?.añosStore || []).map((config) => {
    const removed = new Set((config.aditionalDaysToRemove || []).map(dateId));
    const active = new Set([...(config.diasActivosStore || []), ...(config.aditionalDaysToAdd || [])]
      .map(dateId).filter((id) => !removed.has(id)));
    return [Number(config.año), active];
  }));
  return dates.filter((date) => years.get(date.getFullYear())?.has(dateKey(date)));
};

const findSeriesRelocations = ({ schedule, occurrences, devices }) => {
  const items = occurrences.filter((item) => item.id === schedule.id);
  const duration = items[0]?.duration?.median;
  if (!items.length || !duration) return { suggestions: [], reason: 'No hay duración histórica suficiente para evaluar esta serie.' };

  const resources = devices.filter((device) => /^CONNECTED/.test(device.status) && device.defaultUsers?.length);
    const originalStart = timeToMinutes(items[0]?.startTime || schedule.startTime);
  const suggestions = [];

  resources.forEach((resource) => {
    const deviceId = String(resource.id);
    for (let startMinute = 0; startMinute < 1440; startMinute += 15) {
      if (items.every((item) => item.resourceIds.includes(deviceId) && startMinute === originalStart)) continue;
      const fitsEveryOccurrence = items.every((item) => {
        const date = parseDate(item.dateKey);
        date.setHours(Math.floor(startMinute / 60), startMinute % 60, 0, 0);
        const end = new Date(date.getTime() + duration * 60000);
        const occupied = occurrences.filter((other) => other.id !== schedule.id && other.dateKey === item.dateKey && other.resourceIds.includes(deviceId));
        return occupied.every((other) => {
          if (!other.duration) return false;
          const otherDate = parseDate(other.dateKey);
          const otherStartMinute = timeToMinutes(other.startTime);
          otherDate.setHours(Math.floor(otherStartMinute / 60), otherStartMinute % 60, 0, 0);
          const otherEnd = new Date(otherDate.getTime() + other.duration.median * 60000);
          return end <= otherDate || otherEnd <= date;
        });
      });

      if (fitsEveryOccurrence) {
        suggestions.push({
          resource,
          startTime: `${String(Math.floor(startMinute / 60)).padStart(2, '0')}:${String(startMinute % 60).padStart(2, '0')}`,
          deltaMinutes: Math.abs(startMinute - originalStart),
          duration,
          runAsUser: resource.defaultUsers[0]?.username || '',
        });
      }
    }
  });

  return {
    reason: suggestions.length ? '' : 'No se encontró un horario común libre en los recursos conectados para todas las ocurrencias de esta semana.',
    suggestions: suggestions.sort((a, b) => a.deltaMinutes - b.deltaMinutes || a.resource.name.localeCompare(b.resource.name)).slice(0, 5),
  };
};

export const AutomationAnywhereWeekPage = ({
  snapshot, fixedScheduleIds, onFixedChange, onBack, onRefresh, onLogout, controlRoomUrl, onApplyBalance,
}) => {
  const [matrixMode, setMatrixMode] = useState('2d');
  const [matrixScale, setMatrixScale] = useState('week');
  const [matrixError, setMatrixError] = useState('');
  const handleMatrixUnavailable = useCallback((message = 'El navegador no pudo iniciar WebGL 2. La vista 2D sigue disponible.') => {
    setMatrixError(message);
    setMatrixMode('2d');
  }, []);
  const [selectedResource, setSelectedResource] = useState(0);
  const [viewedDate, setViewedDate] = useState(() => new Date());
  const viewedWeekStart = useMemo(() => startOfWeek(viewedDate), [viewedDate]);
  const [highlightedSlot, setHighlightedSlot] = useState(null);
  const [testSnapshot, setTestSnapshot] = useState(null);
  const [testFixedScheduleIds, setTestFixedScheduleIds] = useState([]);
  const [savingFixed, setSavingFixed] = useState(false);
  const [fixedError, setFixedError] = useState('');
  const [balancePlan, setBalancePlan] = useState(null);
  const [balanceConfirmation, setBalanceConfirmation] = useState(null);
  const [balanceApiKey, setBalanceApiKey] = useState('');
  const [balanceRequiresApiKey, setBalanceRequiresApiKey] = useState(false);
  const [balanceApplying, setBalanceApplying] = useState(false);
  const [balanceApplyResult, setBalanceApplyResult] = useState(null);
  const [balanceNeedsRefresh, setBalanceNeedsRefresh] = useState(false);
  const [balanceCalculating, setBalanceCalculating] = useState(false);
  const [balanceError, setBalanceError] = useState('');
  const balanceWorker = useRef(null);
  const [balancePreview, setBalancePreview] = useState(false);
  const [balanceStep, setBalanceStep] = useState(null);
  const [calendarRefTarget, setCalendarRefTarget] = useState(null);
  const [reexecutionOpen, setReexecutionOpen] = useState(false);
  const [reexecutionDuration, setReexecutionDuration] = useState('');
  const [reexecutionResult, setReexecutionResult] = useState(null);
  const [gapResourceIds, setGapResourceIds] = useState([]);
  const [gapStartDate, setGapStartDate] = useState('');
  const [gapFeedback, setGapFeedback] = useState(null);
  const [matrixSearch, setMatrixSearch] = useState(null);
  const [relocationSchedule, setRelocationSchedule] = useState(null);
  const [relocationPlan, setRelocationPlan] = useState(null);
  const [newScheduleOpen, setNewScheduleOpen] = useState(false);
  const [newScheduleName, setNewScheduleName] = useState('Nuevo proceso');
  const [newScheduleDuration, setNewScheduleDuration] = useState('60');
  const [scheduleCalendar, setScheduleCalendar] = useState(null);
  const [newScheduleResourceIds, setNewScheduleResourceIds] = useState([]);
  const [newScheduleResult, setNewScheduleResult] = useState(null);
  const [newScheduleProposal, setNewScheduleProposal] = useState(null);
  const [excludedTimeRanges, setExcludedTimeRanges] = useState([]);
  const [manualScheduleTimes, setManualScheduleTimes] = useState({});
  const [manualScheduleResources, setManualScheduleResources] = useState({});
  const [manualEdit, setManualEdit] = useState(null);
  const [draggingScheduleId, setDraggingScheduleId] = useState('');
  const [fixedSearch, setFixedSearch] = useState('');
  const [storedCalendars, setStoredCalendars] = useState([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState('');
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState('');
  const slotHighlightRef = useRef(null);
  const calendarRef = useRef(null);
  const hourGridStartRef = useRef(null);
  const { user } = useAuthStore();
  const calendarClient = useCalendarClient(ALL_CALENDAR_CLIENTS);
  const currentSnapshot = testSnapshot || snapshot;
  const isTestScenario = Boolean(currentSnapshot.isTestScenario);
  const effectiveFixedScheduleIds = currentSnapshot.isTestScenario ? testFixedScheduleIds : fixedScheduleIds;
  const days = useMemo(() => getWeekDays(viewedWeekStart), [viewedWeekStart]);
  const devices = useMemo(() => currentSnapshot.devices?.items || EMPTY_LIST, [currentSnapshot.devices?.items]);
  const schedules = useMemo(() => currentSnapshot.schedules?.items || EMPTY_LIST, [currentSnapshot.schedules?.items]);
  const activities = useMemo(() => currentSnapshot.activity?.items || EMPTY_LIST, [currentSnapshot.activity?.items]);
  const pools = currentSnapshot.pools?.items || EMPTY_LIST;
  const calendarOptions = storedCalendars;

  useEffect(() => {
    if (!newScheduleOpen) return undefined;
    setCalendarError('');
    setNewScheduleResult(null);
    if (!user.name) {
      setCalendarError('No se pudo identificar al usuario autenticado para cargar sus calendarios.');
      return undefined;
    }

    let cancelled = false;
    setCalendarLoading(true);
    fetchAllCalendarSummaries(calendarClient)
      .then((calendars) => {
        if (!cancelled) {
          setStoredCalendars(calendars);
          setSelectedCalendarId('');
          setScheduleCalendar(null);
        }
      })
      .catch((error) => {
        if (!cancelled) setCalendarError(error.response?.data?.msg || 'No se pudieron cargar los calendarios de Enta Calendars.');
      })
      .finally(() => {
        if (!cancelled) setCalendarLoading(false);
      });

    return () => { cancelled = true; };
  }, [newScheduleOpen, user.name, calendarClient]);

  const durations = useMemo(() => getDurationBySchedule(activities), [activities]);
  const occurrenceLookbackDays = useMemo(() => {
    const longest = [...durations.values()].reduce((max, { median }) => Math.max(max, median), 15);
    return Math.ceil(longest / 1440);
  }, [durations]);
  const scheduleResources = useMemo(() => new Map(schedules.map((schedule) => [schedule.id, getResourceIds(schedule, activities, devices)])), [schedules, activities, devices]);
  const resources = useMemo(() => {
    const known = [...devices];
    const hasUnassigned = [...scheduleResources.values()].some((ids) => ids.includes('unassigned'));
    if (hasUnassigned) known.push({ id: 'unassigned', name: 'Sin dispositivo asignado', status: 'UNKNOWN', type: '' });
    return known;
  }, [devices, scheduleResources]);
  const unavailablePoolCount = pools.filter((pool) => {
    const poolDevices = pool.deviceIds.map((id) => devices.find((device) => String(device.id) === String(id)));
    return !poolDevices.some((device) => device && /^CONNECTED/.test(device.status));
  }).length;

  const occurrencesForDates = useCallback((dates) => dates.flatMap((date) => schedules
    .filter((schedule) => isOccurrenceOn(schedule, date))
    .map((schedule) => {
      const startTime = manualScheduleTimes[schedule.id] || schedule.startTime;
      return {
        ...schedule,
        startTime,
        hour: Number(String(startTime || '00:00').slice(0, 2)),
        manuallyMoved: Boolean(manualScheduleTimes[schedule.id] || manualScheduleResources[schedule.id]),
        dateKey: dateKey(date),
        duration: durations.get(schedule.id) || null,
        resourceIds: manualScheduleResources[schedule.id]
          ? [manualScheduleResources[schedule.id]]
          : scheduleResources.get(schedule.id) || ['unassigned'],
      };
    })), [schedules, durations, scheduleResources, manualScheduleTimes, manualScheduleResources]);
  const occurrences = useMemo(() => occurrencesForDates(days), [days, occurrencesForDates]);
  const balanceStepCount = balancePlan?.steps.length || 0;
  useEffect(() => () => balanceWorker.current?.terminate(), []);
  const balanceRunning = balancePreview && balanceStep != null;
  const balanceDelay = Math.max(95, Math.min(650, 4400 / (balanceStepCount || 1)));
  useEffect(() => {
    if (matrixMode !== '3d' || !balanceRunning) return undefined;
    const timer = window.setTimeout(() => setBalanceStep((previous) => previous >= balanceStepCount ? null : previous + 1), balanceDelay);
    return () => window.clearTimeout(timer);
  }, [matrixMode, balanceRunning, balanceStep, balanceDelay, balanceStepCount]);

  const assignmentsBySchedule = useMemo(() => {
    const assignments = balanceStep == null ? balancePlan?.assignments : balancePlan?.steps[balanceStep - 1]?.assignments;
    return new Map((assignments || []).map((assignment) => [assignment.scheduleId, assignment]));
  }, [balancePlan, balanceStep]);
  const displayOccurrences = useCallback((list) => balancePreview
    ? list.map((item) => {
      const assignment = assignmentsBySchedule.get(String(item.id));
      if (!assignment) return item;
      return {
        ...item, resourceIds: [assignment.resourceId], startTime: assignment.startTime,
        hour: Math.floor(timeToMinutes(assignment.startTime) / 60), balanceMoved: true,
        proposedResourceName: assignment.resourceName,
      };
    })
    : list, [balancePreview, assignmentsBySchedule]);
  const displayedOccurrences = useMemo(() => displayOccurrences(occurrences), [occurrences, displayOccurrences]);

  const matrixDates = useMemo(() => matrixScale === 'month' ? getMonthDays(viewedDate) : days, [matrixScale, viewedDate, days]);
  const matrixDays = useMemo(() => matrixDates.map((date) => ({
    id: dateKey(date),
    label: matrixScale === 'month' ? String(date.getDate()) : `${DAY_LABELS[(date.getDay() + 6) % 7]} ${date.getDate()}`,
    detail: date.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' }),
  })), [matrixDates, matrixScale]);
  const matrixResources = useMemo(() => resources.map((resource) => ({
    id: String(resource.id),
    label: resource.name,
  })), [resources]);
  const matrixOccurrences = useMemo(() => {
    if (matrixMode !== '3d') return EMPTY_LIST;
    const fixed = new Set(effectiveFixedScheduleIds.map(String));
    const priorDays = Array.from({ length: occurrenceLookbackDays }, (_, index) => offsetDays(matrixDates[0], index - occurrenceLookbackDays));
    const entries = displayOccurrences(occurrencesForDates([...priorDays, ...matrixDates])).flatMap((item) => {
      if (!item.startTime) return [];
      return [...new Set(item.resourceIds.map(String))].map((resourceId) => ({
        id: `${item.id}:${item.dateKey}:${resourceId}`,
        motionId: item.resourceIds.length === 1 ? `${item.id}:${item.dateKey}` : undefined,
        dayId: item.dateKey,
        resourceId,
        startMinute: timeToMinutes(item.startTime),
        durationMinutes: item.duration?.median ?? null,
        title: item.activityName,
        kind: item.balanceMoved || item.manuallyMoved ? 'proposed' : fixed.has(String(item.id)) ? 'fixed' : 'scheduled',
      }));
    });
    if (matrixSearch) entries.push(...matrixSearch.entries);
    if (newScheduleProposal) {
      for (const dayId of newScheduleProposal.dateKeys) entries.push({
        id: `proposal:${dayId}`,
        dayId,
        resourceId: String(newScheduleProposal.resource.id),
        startMinute: timeToMinutes(newScheduleProposal.startTime),
        durationMinutes: newScheduleProposal.durationMinutes,
        title: newScheduleProposal.name,
        kind: 'proposed',
      });
    }
    return entries;
  }, [matrixMode, matrixDates, occurrenceLookbackDays, displayOccurrences, occurrencesForDates, effectiveFixedScheduleIds, matrixSearch, newScheduleProposal]);

  const schedulePeriodDates = matrixMode === '3d' ? matrixDates : days;
  const newScheduleDates = useMemo(() => getScheduleCalendarDates(scheduleCalendar, schedulePeriodDates), [scheduleCalendar, schedulePeriodDates]);

  const laneLayouts = useMemo(() => {
    const layouts = new Map();
    if (matrixMode !== '2d') return layouts;
    days.forEach((date) => {
      const currentDateKey = dateKey(date);
      resources.forEach((resource) => {
        const resourceId = String(resource.id);
        const items = displayedOccurrences
          .filter((item) => item.dateKey === currentDateKey && item.resourceIds.includes(resourceId))
          .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
        let overlapGroup = [];
        let groupEnd = -1;
        const placeOverlapGroup = () => {
          if (!overlapGroup.length) return;
          const laneEnds = [];
          const groupLayouts = [];
          overlapGroup.forEach((item) => {
            const start = timeToMinutes(item.startTime);
            const duration = Math.max(1, item.duration?.median || 15);
            let lane = laneEnds.findIndex((end) => end <= start);
            if (lane < 0) lane = laneEnds.length;
            laneEnds[lane] = start + duration;
            groupLayouts.push({ item, lane });
          });
          const laneCount = Math.max(1, laneEnds.length);
          groupLayouts.forEach(({ item, lane }) => {
            layouts.set(`${resourceId}:${currentDateKey}:${item.id}`, { lane, laneCount });
          });
          overlapGroup = [];
          groupEnd = -1;
        };

        items.forEach((item) => {
          const start = timeToMinutes(item.startTime);
          const end = start + Math.max(1, item.duration?.median || 15);
          if (overlapGroup.length && start >= groupEnd) placeOverlapGroup();
          overlapGroup.push(item);
          groupEnd = Math.max(groupEnd, end);
        });
        placeOverlapGroup();
      });
    });
    return layouts;
  }, [days, resources, displayedOccurrences, matrixMode]);

  const activeResource = resources[selectedResource] || resources[0];
  const activeResourceId = String(activeResource?.id || 'unassigned');
  const formattedWeek = `${days[0].toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const formattedMonth = viewedDate.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

  const resetBalance = () => {
    balanceWorker.current?.terminate();
    balanceWorker.current = null;
    setBalanceCalculating(false);
    setBalanceError('');
    setBalancePlan(null);
    setBalancePreview(false);
    setBalanceStep(null);
  };

  const suggestBalance = () => {
    const in3D = matrixMode === '3d';
    const dates = in3D ? matrixDates : days;
    const start = new Date(dates[0]);
    start.setHours(0, 0, 0, 0);
    const end = offsetDays(start, dates.length);
    const checkedDates = Array.from({ length: dates.length + occurrenceLookbackDays * 2 }, (_, index) =>
      offsetDays(dates[0], index - occurrenceLookbackDays));
    const fixedForBalance = [
      ...effectiveFixedScheduleIds,
      ...Object.keys(manualScheduleTimes),
      ...Object.keys(manualScheduleResources),
      ...schedules.filter((schedule) => !isTestScenario && (
        schedule.taskType !== 'TASKBOT' || !schedule.updatedOn || schedule.repeatEnabled
        || schedule.runAsUserIds?.length !== 1 || scheduleResources.get(schedule.id)?.includes('unassigned')
      )).map(({ id }) => id),
    ];
    resetBalance();
    setBalanceCalculating(true);
    const worker = new Worker(new URL('../helpers/scheduleBalance.worker.js', import.meta.url), { type: 'module' });
    balanceWorker.current = worker;
    const finish = ({ plan, error }) => {
      if (balanceWorker.current !== worker) return;
      worker.terminate();
      balanceWorker.current = null;
      setBalanceCalculating(false);
      if (error) { setBalanceError(error); return; }
      setBalancePlan(plan);
      setBalancePreview(in3D && plan.steps.length > 0);
      setBalanceStep(in3D && plan.steps.length > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : null);
    };
    worker.onmessage = ({ data }) => finish(data);
    worker.onerror = () => finish({ error: 'No se pudo calcular el balance.' });
    worker.postMessage({
      occurrences: occurrencesForDates(checkedDates), fixedScheduleIds: fixedForBalance,
      resources: devices, periodStart: start, periodEnd: end, excludedRanges: excludedTimeRanges,
    });
  };

  const navigatePeriod = (step, scale = 'week') => {
    resetBalance();
    setHighlightedSlot(null);
    setCalendarRefTarget(null);
    setViewedDate((date) => {
      if (!step) return new Date();
      return scale === 'month' ? offsetMonths(date, step) : offsetDays(date, step * 7);
    });
  };

  useEffect(() => {
    if (highlightedSlot) (slotHighlightRef.current || calendarRef.current)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    else if (calendarRefTarget) calendarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [highlightedSlot, viewedWeekStart, calendarRefTarget]);

  const showSlotOnCalendar = (slot) => {
    resetBalance();
    setNewScheduleProposal(null);
    setCalendarRefTarget(null);
    setViewedDate(slot.start);
    const resourceIndex = resources.findIndex((resource) => String(resource.id) === String(slot.resource.id));
    if (resourceIndex >= 0) setSelectedResource(resourceIndex);
    setHighlightedSlot(slot);
  };

  const showBalanceOnCalendar = () => {
    setHighlightedSlot(null);
    setNewScheduleProposal(null);
    setBalancePreview(true);
    setBalanceStep(null);
    setCalendarRefTarget((current) => current + 1);
    const firstMove = balancePlan?.suggestions[0];
    const targetIndex = resources.findIndex((resource) => String(resource.id) === String(firstMove?.targetId));
    if (targetIndex >= 0) setSelectedResource(targetIndex);
  };

  const showNewScheduleOnCalendar = (proposal) => {
    setBalancePreview(false);
    setHighlightedSlot(null);
    setNewScheduleProposal({ ...proposal, name: newScheduleName.trim() || 'Nuevo proceso' });
    setCalendarRefTarget((current) => current + 1);
    const resourceIndex = resources.findIndex((resource) => String(resource.id) === String(proposal.resource.id));
    if (resourceIndex >= 0) setSelectedResource(resourceIndex);
    setNewScheduleOpen(false);
  };

  const handleCalendarChange = async (calendarId) => {
    setSelectedCalendarId(calendarId);
    setScheduleCalendar(null);
    setNewScheduleResult(null);
    setCalendarError('');
    if (!calendarId) return;

    setCalendarLoading(true);
    try {
      const client = storedCalendars.find((calendar) => calendar._id === calendarId)?.cliente || calendarClient;
      const { data } = await calendarApi.get(`/calendars/${encodeURIComponent(client)}/${encodeURIComponent(calendarId)}`);
      setScheduleCalendar(data.calendar);
    } catch (error) {
      setCalendarError(error.response?.data?.msg || 'No se pudo leer la configuración del calendario seleccionado.');
    } finally {
      setCalendarLoading(false);
    }
  };

  const refreshCalendars = async () => {
    if (!user.name) return;
    setCalendarLoading(true);
    setCalendarError('');
    try {
      const calendars = await fetchAllCalendarSummaries(calendarClient);
      setStoredCalendars(calendars);
    } catch (error) {
      setCalendarError(error.response?.data?.msg || 'No se pudo actualizar la lista de calendarios de Enta Calendars.');
    } finally {
      setCalendarLoading(false);
    }
  };

  const openCalendarCreator = () => {
    window.open('/crear', '_blank', 'noopener,noreferrer');
  };

  const handleScheduleDrop = (event) => {
    event.preventDefault();
    const scheduleId = event.dataTransfer.getData('text/plain');
    if (!scheduleId) return;
    const firstHourBounds = hourGridStartRef.current?.getBoundingClientRect();
    if (!firstHourBounds) return;
    const elapsedHours = Math.max(0, Math.min(23.99, (event.clientY - firstHourBounds.top) / HOUR_HEIGHT_PX));
    const targetStartTime = minuteToTime(Math.floor((elapsedHours * 60) / 15) * 15);
    const currentStartTime = manualScheduleTimes[scheduleId] || schedules.find((schedule) => schedule.id === scheduleId)?.startTime;
    setDraggingScheduleId('');
    if (!currentStartTime || currentStartTime.slice(0, 5) === targetStartTime) return;
    stageScheduleMove({ id: scheduleId, startTime: targetStartTime });
  };

  const openManualScheduleEditor = (item) => {
    const resourceId = manualScheduleResources[item.id]
      || (item.resourceIds.includes(activeResourceId) ? activeResourceId : item.resourceIds[0] || 'unassigned');
    setManualEdit({ id: item.id, name: item.activityName, startTime: item.startTime?.slice(0, 5), resourceId });
  };

  const stageScheduleMove = ({ id, startTime, resourceId }) => {
    const schedule = schedules.find((item) => item.id === id);
    if (!schedule) return;

    setManualScheduleTimes((current) => {
      const next = { ...current };
      if (startTime === schedule.startTime?.slice(0, 5)) delete next[id];
      else next[id] = startTime;
      return next;
    });
    if (resourceId !== undefined) setManualScheduleResources((current) => {
      const originalResourceIds = scheduleResources.get(id) || ['unassigned'];
      const next = { ...current };
      if (originalResourceIds.length === 1 && originalResourceIds[0] === resourceId) delete next[id];
      else next[id] = resourceId;
      return next;
    });
    resetBalance();
    setHighlightedSlot(null);
    setNewScheduleProposal(null);
  };

  const handleFixedChange = async (scheduleId, checked) => {
    const next = checked
      ? [...new Set([...effectiveFixedScheduleIds, scheduleId])]
      : effectiveFixedScheduleIds.filter((id) => id !== scheduleId);
    if (isTestScenario) {
      setTestFixedScheduleIds(next);
      return;
    }
    setSavingFixed(true);
    setFixedError('');
    try {
      await onFixedChange(next);
    } catch (error) {
      setFixedError(error.response?.data?.msg || 'No se pudo guardar la preferencia.');
    } finally {
      setSavingFixed(false);
    }
  };

  const filteredFixedSchedules = schedules.filter((schedule) => (
    String(schedule.activityName || '').toLowerCase().includes(fixedSearch.trim().toLowerCase())
  ));
  const manualMoveIds = new Set([...Object.keys(manualScheduleTimes), ...Object.keys(manualScheduleResources)]);
  const manualMoveCount = manualMoveIds.size;
  const pendingMoveCount = manualMoveCount + (balancePlan?.suggestions.length || 0);
  const canReviewChanges = (isTestScenario || onApplyBalance) && pendingMoveCount > 0
    && !balanceCalculating && !balanceApplying && (isTestScenario || !balanceNeedsRefresh);
  const emptyBalanceMessage = balancePlan && (
    balancePlan.limited ? 'El período supera el tamaño de búsqueda admitido.'
      : !balancePlan.eligibleResourceCount ? 'No hay dispositivos conectados con un usuario de ejecución asignado.'
        : !balancePlan.movableCount ? 'No hay series que se puedan mover en este período. Revisá las series inamovibles, la asignación de dispositivos y el historial de duración.'
          : 'La búsqueda no encontró una distribución mejor con estas restricciones.'
  );
  const additionalResources = balancePlan?.minimumAdditionalResources || 0;
  const capacityWarning = additionalResources
    ? `${additionalResources === 1 ? 'Se necesita al menos 1 recurso adicional' : `Se necesitan al menos ${additionalResources} recursos adicionales`}. Faltan ${Math.ceil(balancePlan.capacityShortfallMinutes)} min de capacidad para cubrir la carga estimada del período.`
    : '';

  const openChangeConfirmation = () => {
    if (!canReviewChanges) return;
    setBalanceApplyResult(null);
    const scheduleById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
    const resourceById = new Map(resources.map((resource) => [String(resource.id), resource.name]));
    const proposedMoves = (balancePlan?.suggestions || []).map(({ scheduleId, sourceId, targetId, startTime }) =>
      ({ scheduleId, sourceId, targetId, startTime }));
    for (const scheduleId of manualMoveIds) {
      const [sourceId, alternateSource] = scheduleResources.get(scheduleId) || [];
      proposedMoves.push({
        scheduleId,
        sourceId: alternateSource ? undefined : sourceId,
        targetId: manualScheduleResources[scheduleId] || sourceId,
        startTime: manualScheduleTimes[scheduleId] || scheduleById.get(scheduleId)?.startTime?.slice(0, 5),
      });
    }
    setBalanceConfirmation(proposedMoves.map((move) => {
      const schedule = scheduleById.get(move.scheduleId);
      let blocked;
      if (effectiveFixedScheduleIds.includes(move.scheduleId)) blocked = 'Está marcado como inamovible.';
      else if (schedule?.taskType !== 'TASKBOT' || schedule.status !== 'ACTIVE' || schedule.repeatEnabled
        || !Number.isFinite(Date.parse(schedule.updatedOn))) {
        blocked = 'Solo se pueden aplicar cambios a Task Bots activos con una revisión válida y sin repetición intradía.';
      } else if (!/^\d+$/.test(move.sourceId || '') || !/^\d+$/.test(move.targetId || '')) {
        blocked = 'Se necesita un dispositivo de origen y de destino identificado para esta serie.';
      }
      return {
        ...move, blocked: isTestScenario ? undefined : blocked,
        name: schedule?.activityName || move.scheduleId,
        source: resourceById.get(move.sourceId), target: resourceById.get(move.targetId),
        originalStartTime: schedule?.startTime?.slice(0, 5), updatedOn: schedule?.updatedOn, timeZone: schedule?.timeZone,
      };
    }));
  };

  const reviewTitle = 'Aplicar cambios en Control Room';
  const requiresApiKey = !isTestScenario && balanceRequiresApiKey;
  const needsRefresh = !isTestScenario && balanceNeedsRefresh;
  const applyChangesButton = needsRefresh
    ? <Button variant="contained" size="small" onClick={onRefresh}>Actualizar Control Room para aplicar</Button>
    : (
      <Button variant="contained" size="small" disabled={!canReviewChanges} onClick={openChangeConfirmation}>
        {reviewTitle}{pendingMoveCount > 0 ? ` (${pendingMoveCount})` : ''}
      </Button>
    );
  const blockedChanges = balanceConfirmation?.some(({ blocked }) => blocked);

  const closeBalanceConfirmation = () => {
    setBalanceApiKey('');
    setBalanceApplyResult(null);
    setBalanceConfirmation(null);
  };

  const applyTestBalance = (changes) => {
    const byId = new Map(changes.map((change) => [change.scheduleId, change]));
    const items = schedules.map((schedule) => {
      const change = byId.get(schedule.id);
      return change ? { ...schedule, startTime: change.startTime, previewResourceIds: [change.targetId] } : schedule;
    });
    setTestSnapshot({ ...currentSnapshot, schedules: { ...currentSnapshot.schedules, items } });
    return {
      ok: true,
      refreshed: true,
      results: changes.map(({ scheduleId }) => ({ scheduleId, status: 'applied' })),
      msg: 'Los cambios se aplicaron en el calendario de prueba.',
    };
  };

  const confirmBalance = async (event) => {
    event.preventDefault();
    if (!canReviewChanges || !balanceConfirmation || blockedChanges || (requiresApiKey && !balanceApiKey.trim())) return;
    setBalanceApplying(true);
    setBalanceApplyResult(null);
    const apiKey = requiresApiKey ? balanceApiKey.trim() : undefined;
    setBalanceApiKey('');
    try {
      const changes = balanceConfirmation.map(({ scheduleId, sourceId, targetId, originalStartTime, startTime, updatedOn }) =>
        ({ scheduleId, sourceId, targetId, originalStartTime, startTime, updatedOn }));
      const result = isTestScenario ? applyTestBalance(changes) : await onApplyBalance(changes, apiKey);
      resetBalance();
      const finished = new Set((result.results || [])
        .filter(({ status }) => status === 'applied' || status === 'unknown').map(({ scheduleId }) => scheduleId));
      setManualScheduleTimes((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !finished.has(id))));
      setManualScheduleResources((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !finished.has(id))));
      if (!isTestScenario) {
        setBalanceRequiresApiKey(false);
        setBalanceNeedsRefresh(!result.refreshed);
      }
      setBalanceApplyResult({ ...result, completed: true });
    } catch (error) {
      const data = error.response?.data?.ok === false ? error.response.data : null;
      if (error.response?.status === 401 && data) {
        setBalanceRequiresApiKey(true);
        setBalanceApplyResult(data);
        return;
      }
      if (!data) {
        resetBalance();
        setBalanceNeedsRefresh(true);
      }
      setBalanceApplyResult(data || {
        msg: 'Se perdió la respuesta. Actualizá los datos de Control Room para comprobar qué cambios se aplicaron.',
        completed: true,
      });
    } finally {
      setBalanceApplying(false);
    }
  };

  const balanceConfirmationDialog = (
    <Dialog open={Boolean(balanceConfirmation)} onClose={balanceApplying ? undefined : closeBalanceConfirmation} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={confirmBalance}>
        <DialogTitle>{reviewTitle}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            {isTestScenario ? (
              <Alert severity="info">Modo de prueba. Los cambios se aplican al calendario simulado.</Alert>
            ) : (
              <>
                <Typography variant="body2">{controlRoomUrl} · {balanceConfirmation?.length} schedules</Typography>
                <Typography variant="body2">Los cambios se aplican a toda la serie de cada schedule.</Typography>
              </>
            )}
            <Stack spacing={1} sx={{ maxHeight: '36vh', overflowY: 'auto' }}>
              {balanceConfirmation?.map((move) => {
                const result = balanceApplyResult?.results?.find(({ scheduleId }) => scheduleId === move.scheduleId);
                const statuses = { applied: 'Aplicado', rejected: 'Rechazado', unknown: 'Sin verificar', pending: 'Pendiente', blocked: 'Bloqueado' };
                return (
                  <Box key={move.scheduleId} sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 0.75 }}>
                    <Typography variant="body2" fontWeight={700}>{move.name}</Typography>
                    <Typography variant="body2">{move.source} {move.originalStartTime} → {move.target} {move.startTime}{move.timeZone ? ` · ${move.timeZone}` : ''}</Typography>
                    {move.blocked && <Typography variant="caption" color="error">{move.blocked}</Typography>}
                    {result && <Typography variant="caption">{statuses[result.status]}{result.error ? ` · ${result.error}` : ''}</Typography>}
                  </Box>
                );
              })}
            </Stack>
            {balanceApplyResult && <Alert severity={balanceApplyResult.ok ? 'success' : 'warning'}>{balanceApplyResult.msg}</Alert>}
            {needsRefresh && <Alert severity="info">Actualizá los datos de Control Room antes de aplicar otros cambios.</Alert>}
            {requiresApiKey && !blockedChanges && !balanceApplyResult?.completed && (
              <TextField label="API Key de Control Room" type="password" autoComplete="new-password" required
                value={balanceApiKey} onChange={(event) => setBalanceApiKey(event.target.value)} disabled={balanceApplying} />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeBalanceConfirmation} disabled={balanceApplying}>{balanceApplyResult?.completed ? 'Cerrar' : 'Cancelar'}</Button>
          {needsRefresh && <Button onClick={onRefresh}>Actualizar datos</Button>}
          {!blockedChanges && !needsRefresh && !balanceApplyResult?.completed && (
            <Button type="submit" variant="contained" disabled={balanceApplying || (requiresApiKey && !balanceApiKey.trim())}>
              {balanceApplying ? 'Aplicando…' : 'Aplicar en Control Room'}
            </Button>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
  const connectedManualResources = resources.filter((resource) => /^CONNECTED/.test(resource.status) && resource.defaultUsers?.length);
  const currentEditResource = manualEdit && resources.find((resource) => String(resource.id) === String(manualEdit.resourceId));
  const manualEditResources = currentEditResource && !connectedManualResources.some((resource) => String(resource.id) === String(currentEditResource.id))
    ? [currentEditResource, ...connectedManualResources]
    : connectedManualResources;

  const today = dateKey(new Date());
  const searchingIn3D = matrixMode === '3d';
  const filterSearchDevices = (ids) => ids.length ? devices.filter(({ id }) => ids.includes(String(id))) : devices;
  const getSearchOccurrences = (dates) => {
    const entries = occurrencesForDates(dates);
    if (!searchingIn3D) return entries;
    const displayed = displayOccurrences(entries);
    if (!newScheduleProposal) return displayed;
    const included = new Set(dates.map(dateKey));
    return [...displayed, ...newScheduleProposal.dateKeys.filter((day) => included.has(day)).map((day) => ({
      dateKey: day, startTime: newScheduleProposal.startTime, duration: { median: newScheduleProposal.durationMinutes },
      resourceIds: [String(newScheduleProposal.resource.id)],
    }))];
  };
  const openGapSearch = ({ dayId = '', resourceIds = [] } = {}) => {
    const visibleStart = dayId || matrixDays[0].id;
    setGapStartDate(searchingIn3D && visibleStart > today ? visibleStart : today);
    setGapResourceIds(resourceIds);
    setGapFeedback(null);
    if (!searchingIn3D) setReexecutionResult(null);
    setReexecutionOpen(true);
  };

  const searchGap = (event) => {
    event.preventDefault();
    const durationMinutes = Number(reexecutionDuration);
    const first = searchingIn3D ? parseDate(gapStartDate) : null;
    first?.setHours(0, 0, 0, 0);
    const from = new Date(Math.max(Date.now(), first?.getTime() || 0));
    const result = findNextFreeSlot({
      getOccurrences: getSearchOccurrences, lookbackDays: occurrenceLookbackDays, devices: filterSearchDevices(gapResourceIds),
      durationMinutes, from, excludedRanges: excludedTimeRanges,
    });
    if (searchingIn3D) {
      if (!result.slot) {
        setGapFeedback(result.eligibleResourceCount
          ? 'No se encontró un hueco que cumpla estas condiciones. Podés ajustar la fecha, la duración o los horarios excluidos.'
          : 'No hay recursos conectados con usuario asignado en esta selección.');
        return;
      }
      const { start, end, resource } = result.slot;
      const title = 'Hueco para reejecución';
      const time = (date) => date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const endLabel = dateKey(end) === dateKey(start) ? time(end) : `${end.toLocaleDateString('es-AR')} ${time(end)}`;
      setMatrixSearch({
        title, detail: `${start.toLocaleDateString('es-AR')} · ${time(start)}–${endLabel} · ${resource.name}`,
        entries: [{
          id: 'rerun', dayId: dateKey(start), resourceId: String(resource.id),
          startMinute: start.getHours() * 60 + start.getMinutes(),
          durationMinutes, title, kind: 'gap',
          note: result.unknownDurationCount > 0 ? 'Hay ejecuciones sin duración histórica. El resultado es aproximado.' : undefined,
        }],
      });
    } else {
      setReexecutionResult({ ...result, durationMinutes });
      setHighlightedSlot(null);
    }
    setReexecutionOpen(false);
  };

  const openNewScheduleSearch = ({ resourceIds = [] } = {}) => {
    setNewScheduleResourceIds(resourceIds);
    setSelectedCalendarId('');
    setScheduleCalendar(null);
    setNewScheduleResult(null);
    setNewScheduleOpen(true);
  };

  const searchNewSchedule = () => {
    const durationMinutes = Number(newScheduleDuration);
    const priorDays = Array.from({ length: occurrenceLookbackDays }, (_, index) =>
      offsetDays(schedulePeriodDates[0], index - occurrenceLookbackDays));
    const slot = findRecurringFreeSlot({
      occurrences: getSearchOccurrences([...priorDays, ...schedulePeriodDates]),
      selectedDates: newScheduleDates, durationMinutes, devices: filterSearchDevices(newScheduleResourceIds), excludedRanges: excludedTimeRanges,
    });
    setNewScheduleResult({ slot });
    if (searchingIn3D && slot) {
      const title = newScheduleName.trim() || 'Nuevo proceso';
      setMatrixSearch({
        title, detail: `${slot.dateKeys.length} fechas · ${slot.startTime} · ${durationMinutes} min · ${slot.resource.name}`,
        entries: slot.dateKeys.map((dayId) => ({
          id: `new-schedule:${dayId}`, dayId, resourceId: String(slot.resource.id),
          startMinute: timeToMinutes(slot.startTime), durationMinutes, title, kind: 'gap',
        })),
      });
      setNewScheduleOpen(false);
    }
  };

  const reexecutionDialog = (
    <Dialog open={reexecutionOpen} onClose={() => setReexecutionOpen(false)} fullWidth maxWidth="xs"
      PaperProps={{ component: 'form', onSubmit: searchGap }}>
      <DialogTitle>Buscar hueco para reejecución</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography color="text.secondary">
            {searchingIn3D
              ? 'Buscá el primer horario estimado disponible en los 7 días siguientes a la fecha elegida.'
              : 'Buscá el primer horario estimado disponible en los próximos 7 días.'}
          </Typography>
          <TextField autoFocus required fullWidth label="Duración estimada (minutos)" type="number" value={reexecutionDuration}
            onChange={(event) => setReexecutionDuration(event.target.value)} inputProps={{ min: 1, max: 1440 }} />
          {searchingIn3D && (
            <>
              <TextField required fullWidth label="Buscar desde" type="date" value={gapStartDate}
                onChange={(event) => setGapStartDate(event.target.value)} inputProps={{ min: today }} InputLabelProps={{ shrink: true }} />
              <Typography variant="body2" color="text.secondary">
                {gapResourceIds.length
                  ? `Recursos seleccionados · ${resources.filter(({ id }) => gapResourceIds.includes(String(id))).map(({ name }) => name).join(', ')}`
                  : 'Todos los recursos conectados con usuario asignado'}
              </Typography>
            </>
          )}
          <ExcludedTimeRanges ranges={excludedTimeRanges} onChange={setExcludedTimeRanges} />
          {searchingIn3D && gapFeedback && <Alert severity="warning">{gapFeedback}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setReexecutionOpen(false)}>Cancelar</Button>
        <Button type="submit" variant="contained"
          disabled={!Number.isInteger(Number(reexecutionDuration)) || Number(reexecutionDuration) < 1 || Number(reexecutionDuration) > 1440 || (searchingIn3D && !gapStartDate)}>
          Buscar
        </Button>
      </DialogActions>
    </Dialog>
  );

  const newScheduleDialog = (
    <Dialog open={newScheduleOpen} onClose={() => setNewScheduleOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>{searchingIn3D ? 'Buscar hueco para nuevo proceso' : 'Agregar nuevo schedule'}</DialogTitle>
      <DialogContent>
        <Typography sx={{ mb: 2, color: 'text.secondary' }}>
          Elegí un calendario de Enta Calendars. La búsqueda usa sus fechas activas del período y encuentra un horario común en un mismo recurso. El resultado es una propuesta.
        </Typography>
        <Stack spacing={2}>
          <TextField
            autoFocus
            fullWidth
            label="Nombre del proceso"
            value={newScheduleName}
            onChange={(event) => { setNewScheduleName(event.target.value); setNewScheduleResult(null); }}
          />
          <TextField
            fullWidth
            label="Duración estimada (minutos)"
            type="number"
            value={newScheduleDuration}
            onChange={(event) => { setNewScheduleDuration(event.target.value); setNewScheduleResult(null); }}
            inputProps={{ min: 1, max: 1440 }}
          />
          <ExcludedTimeRanges ranges={excludedTimeRanges} onChange={setExcludedTimeRanges} />
          <TextField
            select
            fullWidth
            label="Calendario de Enta Calendars"
            value={selectedCalendarId}
            disabled={calendarLoading}
            SelectProps={{ MenuProps: { PaperProps: { sx: { maxHeight: 360, bgcolor: '#fff', color: '#171717' } } } }}
            onChange={(event) => handleCalendarChange(event.target.value)}
            helperText={calendarLoading
              ? 'Cargando calendarios…'
              : !calendarOptions.length
                ? 'No se encontraron calendarios de Enta Calendars.'
                : newScheduleDates.length
                  ? `Fechas activas en este período: ${newScheduleDates.length}`
                  : selectedCalendarId ? 'El calendario no tiene fechas activas en este período.' : 'Seleccioná el calendario del proceso.'}
          >
            {!calendarOptions.length && <MenuItem disabled value="">No hay calendarios disponibles</MenuItem>}
            {calendarOptions.map((calendar) => (
              <MenuItem key={calendar._id} value={calendar._id}>
                {calendar.titleStore}{calendarClient === ALL_CALENDAR_CLIENTS && ` · ${calendar.cliente}`}
              </MenuItem>
            ))}
          </TextField>
          {calendarError && <Alert severity="warning">{calendarError}</Alert>}
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              startIcon={<OpenInNewRoundedIcon />}
              onClick={openCalendarCreator}
            >
              Crear en Enta Calendars
            </Button>
            <Button disabled={calendarLoading} startIcon={<RefreshRoundedIcon />} onClick={refreshCalendars}>
              Actualizar lista
            </Button>
          </Stack>
          <Typography sx={{ color: 'text.secondary', fontSize: 12 }}>
            Crear en Enta Calendars abre otra pestaña para conservar esta propuesta. Al volver, actualiza la lista de calendarios.
          </Typography>
          {newScheduleResult && (newScheduleResult.slot ? (
            <Alert severity="success" action={<Button color="inherit" size="small" onClick={() => showNewScheduleOnCalendar(newScheduleResult.slot)}>Ver en calendario</Button>}>
              Espacio común: {newScheduleResult.slot.resource.name} · {newScheduleResult.slot.startTime} · {newScheduleDuration} min.
            </Alert>
          ) : (
            <Alert severity="warning">No se encontró un horario común para las fechas del calendario en los recursos disponibles.</Alert>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setNewScheduleOpen(false)}>Cancelar</Button>
        <Button
          variant="contained"
          disabled={calendarLoading || !selectedCalendarId || !Number.isInteger(Number(newScheduleDuration)) || Number(newScheduleDuration) < 1 || Number(newScheduleDuration) > 1440 || !newScheduleDates.length}
          onClick={searchNewSchedule}
        >
          Buscar espacio
        </Button>
      </DialogActions>
    </Dialog>
  );

  if (matrixMode === '3d') {
    return (
      <Box component="main" sx={{ height: '100vh', '@supports (height: 100dvh)': { height: '100dvh' }, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden', bgcolor: '#0a111c', color: '#eaf3ff' }}>
        <Box component="header" sx={{
          display: 'grid', alignItems: 'center', gap: 0.75, px: { xs: 1.25, sm: 2 }, py: 0.75, bgcolor: '#111a27', borderBottom: '1px solid #29394d',
          gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 1fr) auto minmax(0, 1fr)' },
          gridTemplateAreas: { xs: '"title actions" "navigation navigation"', md: '"title navigation actions"' },
        }}>
          <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" gap={1.25} sx={{ gridArea: 'title' }}>
            <Typography component="h1" sx={{ fontSize: { xs: 15, md: 17 }, fontWeight: 700 }}>Planificador 3D</Typography>
            {isTestScenario && <Typography variant="caption" sx={{ color: '#b3c1d2' }}>Datos de prueba</Typography>}
          </Stack>
          <Stack direction="row" alignItems="center" justifyContent="center" useFlexGap flexWrap="wrap" gap={1} sx={{ gridArea: 'navigation' }}>
            <ToggleButtonGroup size="small" exclusive value={matrixScale} aria-label="Escala temporal" onChange={(_event, scale) => {
              if (scale && scale !== matrixScale) { resetBalance(); setMatrixScale(scale); }
            }}
              sx={{ '& .MuiToggleButton-root': { color: '#c7d5e4', borderColor: '#455367', textTransform: 'none', py: 0.45 }, '& .Mui-selected': { color: '#ffd0ba !important', bgcolor: '#3a2a29 !important' } }}>
              <ToggleButton value="week">Semana</ToggleButton>
              <ToggleButton value="month">Mes</ToggleButton>
            </ToggleButtonGroup>
            <PeriodNavigation scale={matrixScale} label={matrixScale === 'month' ? formattedMonth : formattedWeek}
              onShift={(step) => navigatePeriod(step, matrixScale)} onToday={() => navigatePeriod(0)} />
          </Stack>
          <Stack direction="row" alignItems="center" justifyContent="flex-end" useFlexGap flexWrap="wrap" gap={0.5} sx={{ gridArea: 'actions' }}>
            {applyChangesButton}
            <Button size="small" variant="outlined" onClick={() => { setBalanceStep(null); setMatrixMode('2d'); }} sx={{ color: '#ffc0a9', borderColor: '#875e52' }}>Vista 2D</Button>
            <IconButton aria-label="Cerrar sesión" size="small" onClick={onLogout} sx={{ color: '#eaf3ff' }}><LogoutRoundedIcon /></IconButton>
          </Stack>
        </Box>
        <Suspense fallback={<Typography role="status" sx={{ p: 3 }}>Cargando vista 3D…</Typography>}>
          <ScheduleMatrix3D days={matrixDays} resources={matrixResources} occurrences={matrixOccurrences}
            periodLabel={matrixScale === 'month' ? 'Todo el mes' : 'Toda la semana'}
            onUnavailable={handleMatrixUnavailable} onSearchGap={openGapSearch} onSearchSchedule={openNewScheduleSearch}
            searchResult={matrixSearch} onClearSearch={() => setMatrixSearch(null)}
            onBalance={suggestBalance} balancePlan={balancePlan} balanceStep={balanceStep} balanceRunning={balanceRunning}
            balanceCalculating={balanceCalculating} balanceError={balanceError} emptyBalanceMessage={emptyBalanceMessage}
            capacityWarning={capacityWarning}
            balanceMoveMs={balanceDelay * 0.88} onFinishBalance={() => setBalanceStep(null)} onResetBalance={resetBalance} />
        </Suspense>
        {reexecutionDialog}
        {newScheduleDialog}
        {balanceConfirmationDialog}
      </Box>
    );
  }

  return (
    <Box component="main" sx={{ minHeight: '100dvh', bgcolor: '#0b1018', color: '#f7f9fc', p: { xs: 2, md: 3 }, '@supports not (min-height: 100dvh)': { minHeight: '100vh' } }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }} justifyContent="space-between" sx={{ mb: 2 }}>
        <Box>
          <Typography sx={{ color: '#ff8051', fontSize: 12, letterSpacing: '.14em', fontWeight: 700 }}>AUTOMATION ANYWHERE · PLANIFICADOR</Typography>
          <Typography component="h1" sx={{ fontSize: { xs: 24, md: 30 }, fontWeight: 700 }}>Schedules de la semana</Typography>
          <Typography sx={{ color: 'rgba(255,255,255,.62)' }}>{formattedWeek} · {schedules.length} schedules</Typography>
        </Box>
        <Stack direction="row" flexWrap="wrap" sx={{ gap: 1 }}>
          {applyChangesButton}
          <ToggleButtonGroup
            size="small" exclusive value={matrixMode} aria-label="Vista del planificador"
            onChange={(_event, mode) => {
              if (!mode) return;
              setMatrixError('');
              setMatrixMode(mode);
            }}
            sx={{ '& .MuiToggleButton-root': { color: '#c7d5e4', borderColor: '#455367', textTransform: 'none', px: 1.25 }, '& .Mui-selected': { color: '#ffd0ba !important', bgcolor: '#3a2a29 !important' } }}
          >
            <ToggleButton value="2d">Vista 2D</ToggleButton>
            <ToggleButton value="3d">Vista 3D</ToggleButton>
          </ToggleButtonGroup>
          {!snapshot.isTestScenario && <Button startIcon={<ScienceRoundedIcon />} onClick={() => {
            if (testSnapshot) {
              setTestSnapshot(null);
              setTestFixedScheduleIds([]);
              setHighlightedSlot(null);
            } else {
              setTestFixedScheduleIds([]);
              setTestSnapshot(createAutomationAnywhereTestScenario());
            }
            resetBalance();
            setManualScheduleTimes({});
            setManualScheduleResources({});
            setManualEdit(null);
            setNewScheduleProposal(null);
            setReexecutionResult(null);
            setMatrixSearch(null);
          }} sx={{ color: testSnapshot ? '#85e5b2' : '#fff' }}>
            {testSnapshot ? 'Salir de datos de prueba' : 'Cargar datos de prueba'}
          </Button>}
          <Button startIcon={<ScheduleRoundedIcon />} onClick={() => openNewScheduleSearch()} sx={{ color: '#b9d7ff' }}>Agregar nuevo schedule</Button>
          <Button startIcon={<BalanceRoundedIcon />} disabled={balanceCalculating} onClick={suggestBalance} sx={{ color: '#ffb79d' }}>Sugerir balance</Button>
          <Button startIcon={<ScheduleRoundedIcon />} onClick={() => openGapSearch()} sx={{ color: '#fff' }}>Buscar hueco de reejecución</Button>
          <Button startIcon={<RefreshRoundedIcon />} onClick={onRefresh} sx={{ color: '#fff' }}>Actualizar datos</Button>
          <Button startIcon={<ArrowBackRoundedIcon />} onClick={onBack} sx={{ color: '#fff' }}>Volver</Button>
          <Button startIcon={<LogoutRoundedIcon />} onClick={onLogout} sx={{ color: '#fff' }}>Cerrar sesión</Button>
        </Stack>
      </Stack>

      {isTestScenario && <Alert severity="info" sx={{ mb: 2 }}>Escenario local: 10 dispositivos, 30 usuarios y 98 schedules con carga densa. Las preferencias solo viven en esta pantalla; no se modifica Automation Anywhere ni la base de datos.</Alert>}

      {reexecutionResult && (
        <Alert
          severity={reexecutionResult.slot ? 'success' : 'warning'}
          onClick={reexecutionResult.slot ? () => showSlotOnCalendar(reexecutionResult.slot) : undefined}
          action={reexecutionResult.slot && <Button color="inherit" size="small" onClick={() => showSlotOnCalendar(reexecutionResult.slot)}>Ver en calendario</Button>}
          sx={{ mb: 2, cursor: reexecutionResult.slot ? 'pointer' : 'default', '&:hover': reexecutionResult.slot ? { filter: 'brightness(1.08)' } : undefined }}
        >
          {reexecutionResult.slot
            ? `Próximo hueco estimado: ${reexecutionResult.slot.start.toLocaleString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} en ${reexecutionResult.slot.resource.name} (${reexecutionResult.durationMinutes} min).`
            : `No se encontró un hueco libre durante los próximos 7 días para una ejecución de ${reexecutionResult.durationMinutes} min en los dispositivos conectados.`}
          {reexecutionResult.unknownDurationCount > 0 && (
            <Typography sx={{ mt: 0.5, fontSize: 12 }}>La búsqueda no pudo descontar {reexecutionResult.unknownDurationCount} ocurrencias sin duración histórica; el resultado es aproximado.</Typography>
          )}
        </Alert>
      )}

      {balanceCalculating && <Alert severity="info" sx={{ mb: 2 }}>Calculando balance…</Alert>}
      {balanceError && <Alert severity="error" sx={{ mb: 2 }}>{balanceError}</Alert>}
      {capacityWarning && <Alert severity="warning" sx={{ mb: 2 }}>{capacityWarning}</Alert>}
      {balancePlan && (
        <Alert
          severity={balancePlan.suggestions.length ? 'success' : 'info'}
          onClick={balancePlan.suggestions.length ? showBalanceOnCalendar : undefined}
          action={balancePlan.suggestions.length > 0 && (
            <Stack direction="row" flexWrap="wrap" onClick={(event) => event.stopPropagation()}>
              <Button color="inherit" size="small" onClick={showBalanceOnCalendar}>Ver en calendario</Button>
            </Stack>
          )}
          sx={{ mb: 2, cursor: balancePlan.suggestions.length ? 'pointer' : 'default' }}
        >
          <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Propuesta de balance</Typography>
          {balancePlan.suggestions.length ? (
            <Stack spacing={0.35}>
              {balancePlan.suggestions.slice(0, 8).map((item) => (
                <Typography key={item.scheduleId} sx={{ fontSize: 13 }}>
                    {item.name} · {item.source} {item.originalStartTime} → {item.target} {item.startTime} · ~{item.duration.toFixed(1)} min por ejecución
                </Typography>
              ))}
              {balancePlan.suggestions.length > 8 && <Typography sx={{ fontSize: 12 }}>y {balancePlan.suggestions.length - 8} movimientos más en la diagramación.</Typography>}
            </Stack>
          ) : (
            <Typography sx={{ fontSize: 13 }}>
              {emptyBalanceMessage} Recursos aptos {balancePlan.eligibleResourceCount} · series evaluables {balancePlan.movableCount}.
            </Typography>
          )}
          <Typography sx={{ mt: 0.75, fontSize: 12, color: 'text.secondary' }}>Solapamiento estimado {Math.round(balancePlan.beforeOverlap)} → {Math.round(balancePlan.afterOverlap)} min. La propuesta conserva las fechas de recurrencia y puede ajustar el horario y el recurso.</Typography>
        </Alert>
      )}

      {balancePreview && <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => setBalancePreview(false)}>Volver a distribución actual</Button>} sx={{ mb: 2 }}>Vista completa del balance propuesto. Revisa todos los recursos en sus solapas; no se aplicó ningún cambio en Control Room.</Alert>}

      {newScheduleProposal && (
        <Alert severity="success" onClick={() => { setCalendarRefTarget((current) => current + 1); }} action={<Button color="inherit" size="small" onClick={() => setCalendarRefTarget((current) => current + 1)}>Ver en calendario</Button>} sx={{ mb: 2, cursor: 'pointer' }}>
          Propuesta para {newScheduleProposal.name}: {newScheduleProposal.dayKeys.map((key) => DAY_LABELS[DAY_KEYS.indexOf(key)]).join(', ')} a las {newScheduleProposal.startTime} en {newScheduleProposal.resource.name} · {newScheduleProposal.durationMinutes} min. Solo simulación; no se crea en Control Room.
        </Alert>
      )}

      {manualMoveCount > 0 && (
        <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => { setManualScheduleTimes({}); setManualScheduleResources({}); resetBalance(); }}>Descartar movimientos</Button>} sx={{ mb: 2 }}>
          Movimientos pendientes en {manualMoveCount} {manualMoveCount === 1 ? 'serie' : 'series'}. Cada cambio afecta todas las ocurrencias de la serie.
        </Alert>
      )}

      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 2 }}>
        <Chip size="small" label={currentSnapshot.isTestScenario ? `${schedules.length} schedules de ejemplo` : `${currentSnapshot.schedules?.page?.total ?? schedules.length} schedules en Control Room`} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,.1)' }} />
        <Chip size="small" label={`${currentSnapshot.activity?.page?.total ?? 0} ejecuciones en historial`} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,.1)' }} />
        <Chip size="small" label={`${devices.length} dispositivos`} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,.1)' }} />
        <Chip size="small" label={`${pools.length} pools`} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,.1)' }} />
      </Stack>

      <Accordion disableGutters sx={{ mb: 2, bgcolor: 'rgba(255,255,255,.045)', color: '#fff', border: '1px solid rgba(255,255,255,.12)', '&:before': { display: 'none' } }}>
        <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: 'rgba(255,255,255,.7)' }} />}>
          <Typography sx={{ fontWeight: 600 }}>Schedules inamovibles ({effectiveFixedScheduleIds.length})</Typography>
        </AccordionSummary>
        <AccordionDetails sx={{ pt: 0 }}>
          <Typography sx={{ mb: 1.5, color: 'rgba(255,255,255,.58)', fontSize: 13 }}>
            Se mantienen en el recurso y horario actuales al generar una sugerencia de balance. Esta preferencia queda guardada en tu usuario.
          </Typography>
          {fixedError && <Alert severity="error" sx={{ mb: 1.5 }}>{fixedError}</Alert>}
          <TextField
            size="small"
            fullWidth
            label="Buscar schedule por nombre"
            value={fixedSearch}
            onChange={(event) => setFixedSearch(event.target.value)}
            sx={{ mb: 1.5, maxWidth: 520 }}
          />
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {filteredFixedSchedules.map((schedule) => (
              <Stack key={schedule.id} direction="row" spacing={0.5} alignItems="center" sx={{ border: '1px solid rgba(255,255,255,.1)', borderRadius: 1, pr: 0.5 }}>
                <FormControlLabel
                  sx={{ ml: 0.5, mr: 0 }}
                  disabled={savingFixed}
                  control={<Checkbox checked={effectiveFixedScheduleIds.includes(schedule.id)} onChange={(event) => handleFixedChange(schedule.id, event.target.checked)} sx={{ color: 'rgba(255,255,255,.5)', '&.Mui-checked': { color: '#ff8051' } }} />}
                  label={<Typography sx={{ fontSize: 13 }}>{schedule.activityName}</Typography>}
                />
                <Button
                  size="small"
                  disabled={effectiveFixedScheduleIds.includes(schedule.id) || schedule.status !== 'ACTIVE'}
                  onClick={() => {
                    setRelocationSchedule(schedule);
                    setRelocationPlan(findSeriesRelocations({ schedule, occurrences, devices }));
                  }}
                  sx={{ whiteSpace: 'nowrap', fontSize: 11, color: '#ffb79d' }}
                >
                  Reubicar serie
                </Button>
              </Stack>
            ))}
            {filteredFixedSchedules.length === 0 && (
              <Typography sx={{ color: 'rgba(255,255,255,.55)', fontSize: 13 }}>
                {fixedSearch ? 'No hay schedules que coincidan con la búsqueda.' : 'No hay schedules disponibles.'}
              </Typography>
            )}
          </Stack>
        </AccordionDetails>
      </Accordion>

      {!currentSnapshot.activity?.available && <Alert severity="warning" sx={{ mb: 2 }}>No se pudo consultar el historial. Se muestran los schedules sin duración histórica.</Alert>}
      {!currentSnapshot.devices?.available && <Alert severity="warning" sx={{ mb: 2 }}>No se pudo consultar la lista de dispositivos. La asignación de recursos puede estar incompleta.</Alert>}
      {unavailablePoolCount > 0 && <Alert severity="info" sx={{ mb: 2 }}>{unavailablePoolCount} pools no tienen dispositivos conectados; la carga se muestra por dispositivo según el historial y el usuario de ejecución.</Alert>}
      {[currentSnapshot.schedules, currentSnapshot.devices, currentSnapshot.pools, currentSnapshot.activity].some((section) => section?.truncated) && (
        <Alert severity="warning" sx={{ mb: 2 }}>La API devolvió más resultados que el límite de lectura de esta vista; la matriz puede estar incompleta.</Alert>
      )}
      {occurrences.length === 0 && <Alert severity="info" sx={{ mb: 2 }}>No se encontraron ocurrencias activas para la semana actual con las recurrencias recibidas por la API.</Alert>}

      <Box ref={calendarRef} sx={{ scrollMarginTop: 24 }}>
      {matrixError && <Alert severity="info" sx={{ mb: 1 }}>{matrixError}</Alert>}
      <PeriodNavigation scale="week" label={formattedWeek} onShift={navigatePeriod} onToday={() => navigatePeriod(0)} />
      <Typography sx={{ mb: 1, color: 'rgba(255,255,255,.55)', fontSize: 12 }}>
        Arrastra una caja para cambiar la hora de toda la serie. Haz doble clic para editar hora y recurso con el teclado. Los cambios son propuestas; usa el botón de descartar para volver a la distribución original.
      </Typography>
      <Box sx={{ border: '1px solid rgba(255,255,255,.14)', borderRadius: 2, bgcolor: 'rgba(255,255,255,.035)', overflow: 'hidden' }}>
        <Box sx={{ borderBottom: '1px solid rgba(255,255,255,.12)', px: 1.5 }}>
          <Tabs
            value={Math.min(selectedResource, Math.max(0, resources.length - 1))}
            onChange={(_, value) => setSelectedResource(value)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Recursos"
            sx={{ '& .MuiTab-root': { color: 'rgba(255,255,255,.58)', minHeight: 52 }, '& .Mui-selected': { color: '#ff8051 !important' }, '& .MuiTabs-indicator': { bgcolor: '#ff8051' } }}
          >
            {resources.map((resource) => (
              <Tab
                key={resource.id}
                label={resource.name}
                icon={<Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: /^CONNECTED/.test(resource.status) ? '#56d69a' : '#8993a4', display: 'inline-block' }} />}
                iconPosition="start"
              />
            ))}
          </Tabs>
        </Box>

        <Box sx={{ px: { xs: 1, md: 2 }, py: 1, overflowX: 'auto' }}>
          <Box sx={{ minWidth: 940, display: 'grid', gridTemplateColumns: '64px repeat(7, minmax(110px, 1fr))' }}>
            <Box sx={{ p: 1, borderBottom: '1px solid rgba(255,255,255,.13)' }} />
            {days.map((date, index) => (
              <Box key={dateKey(date)} sx={{ p: 1, textAlign: 'center', borderBottom: '1px solid rgba(255,255,255,.13)', borderLeft: '1px solid rgba(255,255,255,.08)' }}>
                <Typography sx={{ fontSize: 12, color: 'rgba(255,255,255,.58)' }}>{DAY_LABELS[index]}</Typography>
                <Typography sx={{ fontWeight: 700 }}>{date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}</Typography>
              </Box>
            ))}

            {Array.from({ length: 24 }, (_, hour) => (
              <Box key={hour} sx={{ display: 'contents' }}>
                <Box sx={{ height: HOUR_HEIGHT_PX, display: 'flex', justifyContent: 'flex-end', pr: 1, pt: 0.5, borderBottom: '1px solid rgba(255,255,255,.08)' }}>
                  <Typography sx={{ fontSize: 11, color: 'rgba(255,255,255,.48)' }}>{String(hour).padStart(2, '0')}:00</Typography>
                </Box>
                {days.map((date, dayIndex) => {
                  const currentDateKey = dateKey(date);
                  const cellItems = displayedOccurrences.filter((item) => item.dateKey === currentDateKey && item.hour === hour && item.resourceIds.includes(activeResourceId));
                  const slotMatchesCell = highlightedSlot
                    && String(highlightedSlot.resource.id) === activeResourceId
                    && dateKey(highlightedSlot.start) === currentDateKey
                    && highlightedSlot.start.getHours() === hour;
                  const newScheduleMatchesCell = newScheduleProposal
                    && String(newScheduleProposal.resource.id) === activeResourceId
                    && newScheduleProposal.dateKeys.includes(currentDateKey)
                    && Number(newScheduleProposal.startTime.slice(0, 2)) === hour;
                  return (
                    <Box
                      key={`${currentDateKey}-${hour}`}
                      ref={dayIndex === 0 && hour === 0 ? hourGridStartRef : undefined}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={handleScheduleDrop}
                      sx={{ position: 'relative', minWidth: 0, height: HOUR_HEIGHT_PX, p: 0, overflow: 'visible', borderLeft: '1px solid rgba(255,255,255,.08)', borderBottom: '1px solid rgba(255,255,255,.08)', bgcolor: hour % 2 ? 'rgba(255,255,255,.012)' : 'transparent', '&:has([draggable="true"]:active)': { bgcolor: 'rgba(80,188,255,.12)' } }}
                    >
                        {slotMatchesCell && (
                          <Box ref={slotHighlightRef} sx={{ position: 'absolute', top: `${(highlightedSlot.start.getMinutes() / 60) * HOUR_HEIGHT_PX}px`, left: '2%', width: '96%', height: `${((highlightedSlot.end - highlightedSlot.start) / 60000 / 60) * HOUR_HEIGHT_PX}px`, boxSizing: 'border-box', zIndex: 5, borderLeft: '3px solid #45e38c', borderRadius: 0.7, bgcolor: 'rgba(31,190,104,.35)', outline: '1px solid rgba(69,227,140,.7)', px: 0.6, py: 0.3, overflow: 'hidden', animation: 'slot-pulse 1.6s ease-in-out 3', '@keyframes slot-pulse': { '50%': { backgroundColor: 'rgba(31,190,104,.62)' } } }}>
                            <Typography noWrap sx={{ fontSize: 10, fontWeight: 700, color: '#a8ffcc' }}>Reejecución · {highlightedSlot.start.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</Typography>
                            <Typography noWrap sx={{ fontSize: 9, color: '#d7ffe7' }}>{reexecutionResult?.durationMinutes || Math.round((highlightedSlot.end - highlightedSlot.start) / 60000)} min estimados</Typography>
                          </Box>
                        )}
                        {newScheduleMatchesCell && (
                          <Box ref={slotHighlightRef} sx={{ position: 'absolute', top: `${(Number(newScheduleProposal.startTime.slice(3, 5)) / 60) * HOUR_HEIGHT_PX}px`, left: '2%', width: '96%', height: `${(newScheduleProposal.durationMinutes / 60) * HOUR_HEIGHT_PX}px`, boxSizing: 'border-box', zIndex: 5, borderLeft: '3px solid #45e38c', borderRadius: 0.7, bgcolor: 'rgba(31,190,104,.35)', outline: '1px solid rgba(69,227,140,.7)', px: 0.6, py: 0.3, overflow: 'hidden', animation: 'slot-pulse 1.6s ease-in-out 3', '@keyframes slot-pulse': { '50%': { backgroundColor: 'rgba(31,190,104,.62)' } } }}>
                            <Typography noWrap sx={{ fontSize: 10, fontWeight: 700, color: '#a8ffcc' }}>{newScheduleProposal.startTime} · {newScheduleProposal.name}</Typography>
                            <Typography noWrap sx={{ fontSize: 9, color: '#d7ffe7' }}>{newScheduleProposal.durationMinutes} min · nuevo schedule</Typography>
                          </Box>
                        )}
                        {cellItems.map((item) => (
                          <Tooltip
                            key={`${item.id}-${item.dateKey}`}
                            title={`${item.activityName} · ${item.startTime || 'hora sin dato'} · ${item.duration ? `duración mediana ${item.duration.median.toFixed(1)} min (${item.duration.count} ejecuciones)` : 'sin duración histórica; se representa con una marca mínima'} · ${item.scheduleType}${item.balanceMoved ? ` · propuesto en ${item.proposedResourceName}` : ''} · doble clic para editar hora y recurso`}
                            placement="top"
                          >
                            <Box
                              draggable={!balancePreview}
                              onDragStart={(event) => {
                                event.dataTransfer.setData('text/plain', item.id);
                                event.dataTransfer.effectAllowed = 'move';
                                setDraggingScheduleId(item.id);
                              }}
                              onDragEnd={() => setDraggingScheduleId('')}
                              onDoubleClick={(event) => {
                                event.stopPropagation();
                                openManualScheduleEditor(item);
                              }}
                              sx={{ position: 'absolute', top: `${((timeToMinutes(item.startTime) % 60) / 60) * HOUR_HEIGHT_PX}px`, left: `calc(${(laneLayouts.get(`${activeResourceId}:${currentDateKey}:${item.id}`)?.lane || 0) * 100 / (laneLayouts.get(`${activeResourceId}:${currentDateKey}:${item.id}`)?.laneCount || 1)}% + 2px)`, width: `calc(${100 / (laneLayouts.get(`${activeResourceId}:${currentDateKey}:${item.id}`)?.laneCount || 1)}% - 4px)`, height: `${((item.duration?.median || 15) / 60) * HOUR_HEIGHT_PX}px`, boxSizing: 'border-box', zIndex: item.balanceMoved ? 4 : 3, borderLeft: `3px solid ${item.balanceMoved ? '#50bcff' : item.manuallyMoved ? '#50bcff' : '#ff8051'}`, borderRadius: 0.7, bgcolor: item.balanceMoved || item.manuallyMoved ? 'rgba(45,152,220,.34)' : 'rgba(255,128,81,.22)', px: 0.6, py: 0.3, overflow: 'hidden', cursor: balancePreview ? 'default' : 'grab', opacity: draggingScheduleId === item.id ? 0.45 : 1, '&:active': { cursor: 'grabbing' } }}
                            >
                              <Typography noWrap sx={{ fontSize: 10, fontWeight: 700, color: '#fff' }}>{item.startTime} · {item.activityName}</Typography>
                              <Typography noWrap sx={{ fontSize: 9, color: 'rgba(255,255,255,.72)' }}>{item.duration ? `~${item.duration.median.toFixed(0)} min` : 'duración s/d'}</Typography>
                            </Box>
                          </Tooltip>
                        ))}
                    </Box>
                  );
                })}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      <Typography sx={{ mt: 1.5, color: 'rgba(255,255,255,.5)', fontSize: 12 }}>
        Arrastrá una caja para cambiar el horario de toda la serie o hacé doble clic para editar también el recurso. Las duraciones son medianas históricas.
      </Typography>
      </Box>

      <Dialog open={Boolean(manualEdit)} onClose={() => setManualEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>Editar propuesta del schedule</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2, color: 'text.secondary' }}>
            {manualEdit?.name} · el cambio de hora o recurso afecta a toda la serie.
          </Typography>
          <Stack spacing={2}>
            <TextField
              autoFocus
              fullWidth
              type="time"
              label="Hora de inicio"
              value={manualEdit?.startTime || ''}
              onChange={(event) => setManualEdit((current) => current ? { ...current, startTime: event.target.value } : current)}
              InputLabelProps={{ shrink: true }}
            />
            <TextField
              select
              fullWidth
              label="Recurso"
              value={manualEdit?.resourceId || ''}
              onChange={(event) => setManualEdit((current) => current ? { ...current, resourceId: event.target.value } : current)}
              SelectProps={{ MenuProps: { PaperProps: { sx: { maxHeight: 320, bgcolor: '#fff', color: '#171717' } } } }}
            >
              {manualEditResources.map((resource) => (
                <MenuItem key={resource.id} value={String(resource.id)}>
                  {resource.name}{/^CONNECTED/.test(resource.status) ? '' : ' · recurso actual no conectado'}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManualEdit(null)}>Cancelar</Button>
          <Button variant="contained" disabled={!manualEdit?.startTime || !manualEdit?.resourceId} onClick={() => {
            stageScheduleMove(manualEdit);
            setManualEdit(null);
          }}>
            Guardar propuesta
          </Button>
        </DialogActions>
      </Dialog>

      {newScheduleDialog}

      {reexecutionDialog}
      {balanceConfirmationDialog}

      <Dialog open={Boolean(relocationSchedule)} onClose={() => setRelocationSchedule(null)} fullWidth maxWidth="sm">
        <DialogTitle>Reubicar serie completa</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 1.5, color: 'text.secondary' }}>
            {relocationSchedule?.activityName} · elegí un horario común para las ocurrencias de esta semana. Se conserva la recurrencia de la serie.
          </Typography>
          {relocationPlan?.suggestions.length ? (
            <Stack spacing={1}>
              {relocationPlan.suggestions.map((item) => (
                <Box key={`${item.resource.id}-${item.startTime}`} sx={{ p: 1.25, borderRadius: 1, bgcolor: 'action.hover' }}>
                  <Typography sx={{ fontWeight: 700 }}>{item.resource.name} · {item.startTime}</Typography>
                  <Typography sx={{ color: 'text.secondary', fontSize: 13 }}>
                    Cambio de horario: {item.deltaMinutes} min · duración mediana: {item.duration.toFixed(1)} min
                    {item.runAsUser ? ` · usuario de ejecución: ${item.runAsUser}` : ''}
                  </Typography>
                  <Button size="small" onClick={() => {
                    stageScheduleMove({ id: relocationSchedule.id, startTime: item.startTime, resourceId: String(item.resource.id) });
                    setRelocationSchedule(null);
                  }}>
                    Elegir horario
                  </Button>
                </Box>
              ))}
            </Stack>
          ) : (
            <Alert severity="info">{relocationPlan?.reason || 'No hay propuestas disponibles.'}</Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRelocationSchedule(null)}>Cerrar</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
