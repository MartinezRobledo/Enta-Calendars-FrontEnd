const MINUTE_MS = 60000;
const DAY_MINUTES = 1440;
const GRID_MINUTES = 5;
const MAX_REPAIR_STEPS = 35;
const MAX_HORIZON_MINUTES = 100000;
const EPSILON = 0.000001;
const timeMinutes = (value) => {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value || '');
  if (!match || +match[1] > 23 || +match[2] > 59) return null;
  return +match[1] * 60 + +match[2];
};
const timeLabel = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

function prepareJobs(occurrences, origin, periodStart, periodEnd, fixed) {
  const days = new Map();
  const jobs = new Map();
  for (const item of occurrences) {
    let day = days.get(item.dateKey);
    if (!day) {
      const [year, month, date] = item.dateKey.split('-').map(Number);
      const midnight = +new Date(year, month - 1, date);
      day = {
        start: (midnight - origin) / MINUTE_MS,
        end: (+new Date(year, month - 1, date + 1) - origin) / MINUTE_MS,
        at: (minute) => (+new Date(year, month - 1, date, Math.floor(minute / 60), minute % 60) - origin) / MINUTE_MS,
      };
      days.set(item.dateKey, day);
    }
    const id = String(item.id);
    const minute = timeMinutes(item.startTime);
    const duration = item.duration?.median;
    const known = minute !== null && Number.isFinite(duration) && duration > 0;
    const ids = [...new Set(item.resourceIds.map(String))];
    const job = jobs.get(id) || { id, name: item.activityName, minute, duration, runs: [], known: true, ids: new Set() };
    job.known &&= known && job.minute === minute && job.duration === duration;
    ids.forEach((resource) => job.ids.add(resource));
    const start = known ? day.at(minute) : day.start;
    job.runs.push({ day, ids, known, start, end: known ? start + duration : day.end });
    jobs.set(id, job);
  }
  for (const job of jobs.values()) {
    job.runs.sort((a, b) => a.start - b.start);
    [job.source] = job.ids;
    job.originalMinutes = job.runs.reduce((sum, run) => sum + (run.known
      ? Math.max(0, Math.min(run.end, periodEnd) - Math.max(run.start, periodStart)) : 0), 0);
    job.movable = !fixed.has(job.id) && job.known && job.ids.size === 1 && job.originalMinutes > 0;
    // Cache offsets once per day and share them across series and search passes.
    for (const { day } of job.runs) {
      if (!day.offsets) day.offsets = Float64Array.from({ length: DAY_MINUTES }, (_, minute) => day.at(minute));
    }
  }
  return [...jobs.values()];
}

function createRoom(size) {
  const occupancy = new Uint16Array(size);
  const prefix = new Int32Array(size + 1);
  let stale = false;
  return {
    change(start, end, delta) {
      const first = Math.max(0, Math.floor(start));
      const last = Math.min(size, Math.ceil(end));
      for (let slot = first; slot < last; slot++) occupancy[slot] += delta;
      stale = true;
    },
    busy(start, end) {
      if (stale) {
        for (let slot = 0; slot < size; slot++) prefix[slot + 1] = prefix[slot] + Number(occupancy[slot] > 0);
        stale = false;
      }
      return prefix[Math.min(size, Math.ceil(end))] > prefix[Math.max(0, Math.floor(start))];
    },
  };
}

function score(jobs, assignments, eligible, periodStart, periodEnd) {
  const loads = new Map(eligible.map((id) => [id, 0]));
  const events = new Map();
  let unavailable = 0;
  let unknownCount = 0;
  for (const job of jobs) {
    const assignment = assignments.get(job.id);
    for (const run of job.runs) {
      if (!run.known) {
        if (run.start < periodEnd && run.end > periodStart) unknownCount++;
        continue;
      }
      const start = assignment ? run.day.offsets[assignment.minute] : run.start;
      const from = Math.max(start, periodStart);
      const to = Math.min(start + (run.end - run.start), periodEnd);
      if (from >= to) continue;
      for (const id of assignment ? [assignment.resourceId] : run.ids) {
        if (loads.has(id)) loads.set(id, loads.get(id) + to - from);
        else unavailable += to - from;
        if (id === 'unassigned') continue;
        if (!events.has(id)) events.set(id, []);
        events.get(id).push({ time: from, delta: 1 }, { time: to, delta: -1 });
      }
    }
  }
  let overlap = 0;
  for (const resourceEvents of events.values()) {
    let concurrent = 0;
    let previous = resourceEvents[0].time;
    resourceEvents.sort((a, b) => a.time - b.time);
    for (const { time, delta } of resourceEvents) {
      if (concurrent > 1) overlap += (time - previous) * (concurrent - 1);
      concurrent += delta;
      previous = time;
    }
  }
  const values = [...loads.values()];
  const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  return {
    overlap, unavailable, unknownCount,
    spread: values.length ? Math.max(...values) - Math.min(...values) : 0,
    squares: values.reduce((sum, value) => sum + (value - mean) ** 2, 0),
  };
}

function improves(a, b) {
  for (const metric of ['overlap', 'spread', 'squares', 'unavailable']) {
    if (Math.abs(a[metric] - b[metric]) > EPSILON) return a[metric] < b[metric];
  }
  return false;
}

function excluded(minute, duration, ranges) {
  if (!ranges.length) return false;
  if (duration >= DAY_MINUTES) return true;
  return ranges.some(([from, to]) => [0, DAY_MINUTES].some((offset) => minute < to + offset && minute + duration > from + offset));
}

function makePlan({ eligible, size, periodStart, periodEnd, ranges }) {
  const rooms = new Map(eligible.map((id) => [id, createRoom(size)]));
  const loads = new Map(eligible.map((id) => [id, 0]));
  const assignments = new Map();

  const change = (job, assignment, delta) => {
    for (const run of job.runs) {
      const start = assignment ? run.day.offsets[assignment.minute] : run.start;
      const end = start + (run.end - run.start);
      for (const id of assignment ? [assignment.resourceId] : run.ids) {
        const room = rooms.get(id);
        if (!room) continue;
        room.change(start, end, delta);
        if (run.known) loads.set(id, loads.get(id) + delta * Math.max(0, Math.min(end, periodEnd) - Math.max(start, periodStart)));
      }
    }
  };

  const fits = (job, room, minute) => {
    let previousEnd = -1;
    for (const { day } of job.runs) {
      const start = day.offsets[minute];
      const end = start + job.duration;
      if (start < previousEnd || room.busy(start, end)) return false;
      previousEnd = end;
    }
    return true;
  };

  const findTime = (job, room, minutes) => minutes.find((minute) =>
    (minute === job.minute || !excluded(minute, job.duration, ranges)) && fits(job, room, minute));

  const choose = (job, preferOriginal, balanceOnly = null, packing = null) => {
    const ids = [...eligible].sort((a, b) => {
      if (!packing || (packing.sparseSpread && job.duration >= 250)) return loads.get(a) - loads.get(b);
      const aFits = loads.get(a) + job.originalMinutes <= packing.limit;
      const bFits = loads.get(b) + job.originalMinutes <= packing.limit;
      if (aFits !== bFits) return Number(bFits) - Number(aFits);
      return aFits ? loads.get(b) - loads.get(a) : loads.get(a) - loads.get(b);
    });
    const stride = packing ? 1 : GRID_MINUTES;
    const minutes = Array.from({ length: DAY_MINUTES / stride }, (_, index) => index * stride);
    if (preferOriginal) minutes.sort((a, b) => Math.abs(a - job.minute) - Math.abs(b - job.minute));
    else if (packing?.reverse && job.duration < DAY_MINUTES) {
      minutes.reverse();
      const withinDay = minutes.filter((minute) => minute + job.duration <= DAY_MINUTES);
      minutes.splice(0, minutes.length, ...withinDay, ...minutes.filter((minute) => minute + job.duration > DAY_MINUTES));
    }
    for (const resourceId of ids) {
      if (balanceOnly && loads.get(resourceId) >= balanceOnly.tooHeavy) break;
      const room = rooms.get(resourceId);
      const minute = findTime(job, room, preferOriginal ? [job.minute, ...minutes] : minutes);
      if (minute !== undefined) return { resourceId, minute };
    }
    return null;
  };

  const add = (job, assignment = null) => {
    if (assignment) assignments.set(job.id, assignment);
    else assignments.delete(job.id);
    change(job, assignment, 1);
  };

  return { rooms, loads, assignments, change, fits, choose, findTime, add };
}

function fillConstrainedDailySlots(plan, dailyJobs, eligible, ranges) {
  if (!dailyJobs.length) return;
  const days = dailyJobs[0].runs.map(({ day }) => day);
  const commonJobs = dailyJobs.filter((job) => job.runs.length === days.length &&
    job.runs.every(({ day }, index) => day === days[index]));
  for (const resourceId of eligible) {
    const room = plan.rooms.get(resourceId);
    let runStart = 0;
    let bestStart = 0;
    let capacity = 0;
    for (let minute = 0; minute <= DAY_MINUTES; minute++) {
      const blocked = minute === DAY_MINUTES || excluded(minute, 1, ranges) ||
        days.some(({ offsets }) => room.busy(offsets[minute], offsets[minute] + 1));
      if (!blocked) continue;
      if (minute - runStart > capacity) { capacity = minute - runStart; bestStart = runStart; }
      runStart = minute + 1;
    }
    if (!capacity || capacity > 900) continue;
    // Bounded subset sum fills the common daily window without stranding small gaps.
    const subsets = Array(capacity + 1).fill(null);
    subsets[0] = [];
    for (const job of commonJobs) {
      if (plan.assignments.has(job.id)) continue;
      const cost = Math.ceil(job.duration);
      for (let total = capacity; total >= cost; total--) {
        if (!subsets[total] && subsets[total - cost]) subsets[total] = [...subsets[total - cost], job];
      }
    }
    const chosen = subsets.findLast(Boolean);
    let minute = bestStart;
    for (const job of chosen) {
      if (plan.fits(job, room, minute)) plan.add(job, { resourceId, minute });
      minute += Math.ceil(job.duration);
    }
  }
}

function publicAssignments(jobs, assignments, resourcesById) {
  return jobs.flatMap((job) => {
    const next = assignments.get(job.id);
    if (!next || (next.resourceId === job.source && next.minute === job.minute)) return [];
    const resource = resourcesById.get(next.resourceId);
    return [{
      scheduleId: job.id, name: job.name, resourceId: next.resourceId, resourceName: resource.name,
      sourceId: job.source, source: resourcesById.get(job.source)?.name || 'Sin dispositivo asignado',
      originalStartTime: timeLabel(job.minute), startTime: timeLabel(next.minute),
      targetId: next.resourceId, target: resource.name, duration: job.duration,
    }];
  });
}

export function buildBalanceSuggestions({ occurrences, fixedScheduleIds, resources, periodStart, periodEnd, excludedRanges = [] }) {
  const resourcesById = new Map(resources.map((resource) => [String(resource.id), resource]));
  const eligible = resources.filter((resource) => /^CONNECTED/.test(resource.status) && resource.defaultUsers?.length)
    .map(({ id }) => String(id));
  const firstDay = occurrences.reduce((earliest, item) => item.dateKey < earliest ? item.dateKey : earliest, '9999-12-31');
  const [year, month, date] = firstDay.split('-').map(Number);
  const origin = Math.min(+periodStart, +new Date(year, month - 1, date));
  const from = (+periodStart - origin) / MINUTE_MS;
  const to = (+periodEnd - origin) / MINUTE_MS;
  const jobs = prepareJobs(occurrences, origin, from, to, new Set(fixedScheduleIds.map(String)));
  const ranges = excludedRanges.map(({ start, end }) => [timeMinutes(start), timeMinutes(end)]);
  const size = Math.ceil(jobs.reduce((max, job) => Math.max(max, ...job.runs.map((run) =>
    Math.max(run.end, run.day.end + (job.known ? job.duration : 0)))), to)) + 1;
  const options = { jobs, eligible, size, periodStart: from, periodEnd: to, ranges };
  const movable = jobs.filter((job) => job.movable);
  const initial = score(jobs, new Map(), eligible, from, to);
  let best = initial;
  let assignments = new Map();
  const steps = [];

  const commit = (candidate, quality, name) => {
    if (!improves(quality, best)) return false;
    assignments = new Map(candidate);
    best = quality;
    steps.push({
      name, assignments: publicAssignments(jobs, assignments, resourcesById),
      spread: quality.spread, overlap: quality.overlap,
    });
    return true;
  };

  if (eligible.length && movable.length && size <= MAX_HORIZON_MINUTES) {
    const order = [...movable].sort((a, b) => b.originalMinutes - a.originalMinutes);
    const repairPlan = () => {
      const repair = makePlan(options);
      jobs.forEach((job) => repair.add(job, assignments.get(job.id)));
      const ceiling = steps.length + MAX_REPAIR_STEPS;
      // A repair always places the series in a free slot before accepting the new score.
      for (let pass = 0; pass < 3 && steps.length < ceiling; pass++) {
        const beforePass = steps.length;
        for (const job of order) {
          if (steps.length >= ceiling) break;
          const current = repair.assignments.get(job.id);
          const resourceId = current?.resourceId || job.source;
          const minute = current?.minute ?? job.minute;
          repair.change(job, current, -1);
          const originRoom = repair.rooms.get(resourceId);
          const conflict = !originRoom || !repair.fits(job, originRoom, minute);
          const target = repair.choose(job, true, conflict ? null : { tooHeavy: repair.loads.get(resourceId) - EPSILON });
          if (target && (target.resourceId !== resourceId || target.minute !== minute)) {
            repair.assignments.set(job.id, target);
            const quality = score(jobs, repair.assignments, eligible, from, to);
            if (commit(repair.assignments, quality, job.name)) {
              repair.add(job, target);
              continue;
            }
          }
          repair.add(job, current);
        }
        if (beforePass === steps.length) break;
      }
    };
    repairPlan();

    // Repack movable series together, keeping fixed reservations and only accepting complete layouts.
    const byDuration = [...movable].sort((a, b) => b.duration - a.duration);
    const byRecurrence = [...movable].sort((a, b) => b.runs.length - a.runs.length || b.duration - a.duration);
    const eligibleSet = new Set(eligible);
    const pinned = jobs.filter((job) => !job.movable);
    for (const includeUnavailable of [true, false]) {
      const held = includeUnavailable ? [] : movable.filter((job) => !eligibleSet.has(job.source) && job.duration >= DAY_MINUTES);
      if (!includeUnavailable && !held.length) continue;
      const heldIds = new Set(held.map(({ id }) => id));
      const mean = jobs.filter(({ id }) => !heldIds.has(id)).reduce((sum, job) => sum + job.originalMinutes, 0) / eligible.length;
      const shuffleScore = (job, seed) => {
        let number = seed;
        for (const char of job.id) number = (Math.imul(number ^ char.charCodeAt(0), 1000003)) >>> 0;
        return (number % 1000) * 0.075;
      };
      const varied = Array.from({ length: 14 }, (_, index) => {
        const sequence = [...movable].sort((a, b) =>
          (b.duration + shuffleScore(b, index + 1)) - (a.duration + shuffleScore(a, index + 1)));
        return [sequence, false, { limit: index % 4 === 3 ? Infinity : mean * (1.04 + (index % 4) * 0.06), reverse: index % 2 === 0, sparseSpread: index % 3 === 0 }];
      });
      const strategies = [
        [byDuration, false, { limit: Infinity }],
        ...[1.00, 1.02, 1.06, 1.10, 1.14, 1.19].map((ratio) => [byDuration, false, { limit: mean * ratio }]),
        [byRecurrence, false, null],
        [order, true, null],
        ...[1.0, 1.08, 1.15, 1.25, Infinity].map((ratio) => [byDuration, false, { limit: mean * ratio, sparseSpread: true }]),
        ...[1.0, 1.10, 1.20, Infinity].map((ratio) => [byDuration, false, { limit: mean * ratio, fillDaily: true }]),
        ...varied,
      ];
      for (const [sequence, preferOriginal, packing] of strategies) {
        const plan = makePlan(options);
        [...pinned, ...held].forEach((job) => plan.add(job));
        let complete = true;
        const maxRuns = Math.max(...sequence.map((job) => job.runs.length));
        const ordered = packing?.fillDaily
          ? [...sequence.filter((job) => job.runs.length < maxRuns), ...sequence.filter((job) => job.runs.length === maxRuns)]
          : sequence;
        let filled = false;
        for (const job of ordered) {
          if (heldIds.has(job.id)) continue;
          if (packing?.fillDaily && !filled && job.runs.length === maxRuns) {
            fillConstrainedDailySlots(plan, ordered.filter((entry) => entry.runs.length === maxRuns), eligible, ranges);
            filled = true;
          }
          if (plan.assignments.has(job.id)) continue;
          const target = plan.choose(job, preferOriginal, null, packing);
          if (!target) { complete = false; break; }
          plan.add(job, target);
        }
        if (complete) commit(plan.assignments, score(jobs, plan.assignments, eligible, from, to), 'Redistribución conjunta');
      }
    }
    repairPlan();

    // Repack the affected robots when fragmented slots block a direct exchange.
    const location = (job) => assignments.get(job.id)?.resourceId || job.source;
    const repack = (resourceId, series) => {
      const plan = makePlan({ ...options, eligible: [resourceId] });
      pinned.filter((job) => job.ids.has(resourceId)).forEach((job) => plan.add(job));
      for (const job of [...series].sort((a, b) => b.duration - a.duration)) {
        const target = plan.choose(job, false, null, { limit: Infinity });
        if (!target) return null;
        plan.add(job, target);
      }
      return plan.assignments;
    };
    let attempts = 0;
    for (let pass = 0; pass < 16 && attempts < 192; pass++) {
      const byResource = new Map(eligible.map((id) => [id, order.filter((job) => location(job) === id)]));
      const loads = new Map(eligible.map((id) => [id, 0]));
      jobs.forEach((job) => {
        const target = assignments.get(job.id);
        for (const run of job.runs) {
          const start = target ? run.day.offsets[target.minute] : run.start;
          const minutes = run.known ? Math.max(0, Math.min(start + (run.end - run.start), to) - Math.max(start, from)) : 0;
          for (const id of target ? [target.resourceId] : run.ids) {
            if (loads.has(id)) loads.set(id, loads.get(id) + minutes);
          }
        }
      });
      const moves = [];
      for (const [source, first] of byResource) {
        for (const [target, second] of byResource) {
          const loadGap = loads.get(source) - loads.get(target);
          if (loadGap <= EPSILON) continue;
          for (const left of first) {
            for (const right of [null, ...second]) {
              const difference = left.originalMinutes - (right?.originalMinutes || 0);
              if (difference <= 0 || difference >= loadGap) continue;
              const projected = [...loads].map(([id, load]) => load + (id === source ? -difference : id === target ? difference : 0));
              const spread = Math.max(...projected) - Math.min(...projected);
              const gain = difference * (loadGap - difference);
              moves.push({ source, target, first, second, left, right, spread, gain });
            }
          }
        }
      }
      moves.sort((a, b) => a.spread - b.spread || b.gain - a.gain);
      let accepted = false;
      const triedByPair = new Map();
      for (const { source, target, first, second, left, right } of moves) {
        const pair = `${source}:${target}`;
        const tried = triedByPair.get(pair) || 0;
        if (tried >= 4) continue;
        triedByPair.set(pair, tried + 1);
        if (++attempts > 192) break;
        const sourceSeries = first.filter((job) => job !== left);
        if (right) sourceSeries.push(right);
        const sourcePlan = repack(source, sourceSeries);
        if (!sourcePlan) continue;
        const targetPlan = repack(target, [...second.filter((job) => job !== right), left]);
        if (!targetPlan) continue;
        const next = new Map([...assignments, ...sourcePlan, ...targetPlan]);
        if (commit(next, score(jobs, next, eligible, from, to), right ? 'Intercambio y ajuste de horarios' : 'Reubicación y ajuste de horarios')) {
          accepted = true;
          break;
        }
      }
      if (!accepted) break;
    }

  }

  const suggestions = publicAssignments(jobs, assignments, resourcesById);
  const periodMinutes = to - from;
  const knownWorkloadMinutes = jobs.reduce((total, job) => total + job.originalMinutes, 0);
  // Give each eligible resource the entire period to establish a lower bound, independent of search results.
  const capacityShortfallMinutes = knownWorkloadMinutes - eligible.length * periodMinutes;
  const minimumAdditionalResources = periodMinutes > 0 && capacityShortfallMinutes > EPSILON
    ? Math.ceil((capacityShortfallMinutes - EPSILON) / periodMinutes) : 0;
  return {
    suggestions, assignments: suggestions, steps, beforeSpread: initial.spread, afterSpread: best.spread,
    beforeOverlap: initial.overlap, afterOverlap: best.overlap, unavailableMinutes: best.unavailable, unknownCount: initial.unknownCount,
    capacityShortfallMinutes: minimumAdditionalResources ? capacityShortfallMinutes : 0, minimumAdditionalResources,
    eligibleResourceCount: eligible.length, movableCount: movable.length, limited: size > MAX_HORIZON_MINUTES,
  };
}
