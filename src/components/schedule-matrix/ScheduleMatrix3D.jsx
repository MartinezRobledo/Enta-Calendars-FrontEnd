import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Autocomplete, Box, Button, ButtonGroup, Checkbox, createFilterOptions, IconButton, MenuItem,
  Stack, TextField, Typography, useMediaQuery,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded';
import BalanceRoundedIcon from '@mui/icons-material/BalanceRounded';
import { BLOCK_TYPES, formatMatrixDuration, formatMatrixTime, layoutMatrixBlocks, matrixResourceColor } from './matrixLayout';
import { createMatrixScene } from './matrixScene';

const panelBorder = '#29394d';
const surface = { bgcolor: 'rgba(17, 26, 39, .96)', border: `1px solid ${panelBorder}`, borderRadius: 1.5 };
const fieldAppearance = {
  '& .MuiInputBase-root, & .MuiInputLabel-root, & .MuiSvgIcon-root': { color: '#deebfa' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#40546b' },
  '& .MuiInputBase-root:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#8098b3' },
};
const menuProps = { PaperProps: { sx: { maxHeight: 'min(440px, 60vh)', bgcolor: '#172436', color: '#eaf3ff' } } };
const selectProps = { displayEmpty: true, MenuProps: menuProps };
const views = [['week', 'Perspectiva'], ['top', 'Desde arriba'], ['front', 'Frontal']];
const resolutions = [15, 30, 60, 120, 180, 240, 360];
const spacings = [[0.8, 'Compacta'], [1, 'Amplia'], [1.4, 'Muy amplia']];
const filterOccurrences = createFilterOptions({ limit: 70 });

export default function ScheduleMatrix3D({
  days, resources, occurrences, periodLabel = 'Todo el período', onUnavailable, onSearchGap, onSearchSchedule, searchResult, onClearSearch,
  onBalance, balancePlan, balanceStep, balanceRunning, balanceCalculating, balanceError, emptyBalanceMessage, capacityWarning,
  balanceMoveMs, onFinishBalance, onResetBalance,
}) {
  const viewport = useRef(null);
  const toolbar = useRef(null);
  const inspector = useRef(null);
  const footer = useRef(null);
  const labels = useRef(null);
  const scene = useRef(null);
  const balanceFrame = useRef(null);
  const wide = useMediaQuery((theme) => theme.breakpoints.up('lg'));
  const compact = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [detailOpen, setDetailOpen] = useState(wide);
  const [dayFilter, setDayFilter] = useState('');
  const [resourceFilters, setResourceFilters] = useState([]);
  const [hourStep, setHourStep] = useState(120);
  const [spacing, setSpacing] = useState(1);
  const [selectedKey, setSelectedKey] = useState('');
  const [view, setView] = useState('week');
  const [colorMode, setColorMode] = useState('resource');
  const coloredResources = useMemo(() => resources.map((resource, index) => ({ ...resource, color: matrixResourceColor(index) })), [resources]);
  const selectedDay = days.find(({ id }) => id === dayFilter);
  const selectedResources = useMemo(() => resourceFilters.filter((id) =>
    coloredResources.some((resource) => resource.id === id)), [resourceFilters, coloredResources]);
  const displayedDays = useMemo(() => selectedDay ? [selectedDay] : days, [days, selectedDay]);
  const displayedResources = useMemo(() => selectedResources.length
    ? coloredResources.filter(({ id }) => selectedResources.includes(id))
    : coloredResources, [coloredResources, selectedResources]);
  const visible = useMemo(() => layoutMatrixBlocks(displayedDays, displayedResources, occurrences), [displayedDays, displayedResources, occurrences]);
  const selected = visible.find((block) => block.key === selectedKey) || null;
  const visibleGaps = useMemo(() => visible.filter(({ kind }) => kind === 'gap'), [visible]);
  const hasAxes = displayedDays.length > 0 && displayedResources.length > 0;

  const selectBlock = useCallback((key) => {
    setSelectedKey(key);
    if (key) setDetailOpen(true);
  }, []);

  useEffect(() => {
    if (!hasAxes) return undefined;
    try {
      scene.current = createMatrixScene({ viewport: viewport.current, labels: labels.current, onSelect: selectBlock, onUnavailable });
    } catch {
      onUnavailable();
      return undefined;
    }
    const current = scene.current;
    return () => {
      current.dispose();
      scene.current = null;
    };
  }, [hasAxes, selectBlock, onUnavailable]);

  useEffect(() => {
    if (!hasAxes) return undefined;
    const frame = viewport.current;
    const measure = () => {
      const side = inspector.current;
      frame.parentElement.style.setProperty('--matrix-toolbar-bottom', `${toolbar.current.offsetHeight + 24}px`);
      scene.current?.setInsets({
        top: toolbar.current.offsetHeight + 20,
        right: wide && side ? side.offsetWidth + 20 : 10,
        bottom: footer.current.offsetHeight + (side && !wide ? side.offsetHeight + 23 : 12),
        left: 10,
      });
    };
    const observer = new ResizeObserver(measure);
    [frame, toolbar.current, inspector.current, footer.current].filter(Boolean).forEach((element) => observer.observe(element));
    measure();
    return () => observer.disconnect();
  }, [hasAxes, detailOpen, wide]);

  useEffect(() => { scene.current?.setView(view); }, [hasAxes, view]);
  useEffect(() => { scene.current?.setAxes(displayedDays, displayedResources, hourStep, spacing); }, [displayedDays, displayedResources, hourStep, spacing]);
  useEffect(() => {
    const previous = balanceFrame.current;
    const animate = balanceStep > 0 && previous?.plan === balancePlan && previous.step !== balanceStep
      && previous.days === displayedDays && previous.resources === displayedResources && previous.spacing === spacing;
    scene.current?.setBlocks(visible, colorMode, animate ? balanceMoveMs : 0);
    balanceFrame.current = { plan: balancePlan, step: balanceStep, days: displayedDays, resources: displayedResources, spacing };
  }, [visible, colorMode, balancePlan, balanceStep, balanceMoveMs, displayedDays, displayedResources, spacing]);
  useEffect(() => { scene.current?.setSelection(selected?.key); }, [visible, selected, spacing]);
  useEffect(() => { scene.current?.setSearchHighlights(visibleGaps); }, [visibleGaps, hourStep, spacing]);

  const optionLabel = (block) => `${block.title} · ${displayedDays[block.dayIndex].detail} ${formatMatrixTime(block.start)} · ${displayedResources[block.resourceIndex].label}`;
  const gapAction = onSearchGap && (
    <Button size="small" variant="contained" startIcon={<SearchRoundedIcon />} disabled={balanceRunning || balanceCalculating}
      onClick={() => onSearchGap({ dayId: selectedDay?.id || '', resourceIds: selectedResources })}
      sx={{ '&&': { bgcolor: '#bee1f7', color: '#12293a', px: 1, textTransform: 'none', whiteSpace: 'nowrap' }, '&&:hover': { bgcolor: '#d6edfc' } }}>
      Buscar hueco
    </Button>
  );
  const appliedSteps = balancePlan ? balanceStep ?? balancePlan.steps.length : 0;
  const currentMove = balancePlan?.steps[appliedSteps - 1];

  return (
    <Box component="section" aria-label="Vista 3D del planificador" sx={{ position: 'relative', minHeight: 0, overflow: 'hidden', bgcolor: '#0a111c', color: '#eaf3ff' }}>
      <Box
        ref={viewport}
        sx={{
          position: 'absolute', inset: 0, overflow: 'hidden',
          '& canvas': { display: 'block', width: '100%', height: '100%', cursor: 'grab' }, '& canvas:active': { cursor: 'grabbing' },
          '& [data-axis]': { position: 'absolute', top: 0, left: 0, px: 0.4, borderRadius: 0.5, bgcolor: '#0a111ce8', fontSize: { xs: 9, sm: 11 }, lineHeight: 1.35, whiteSpace: 'nowrap', maxWidth: '13ch', overflow: 'hidden', textOverflow: 'ellipsis' },
          '& [data-axis="day"]': { color: '#eaf3ff', fontWeight: 700 },
          '& [data-axis="resource"]': { color: '#bfd4eb', borderLeft: '3px solid var(--resource-color, transparent)' },
          '& [data-axis="time"]': { color: '#a9c7e7', fontVariantNumeric: 'tabular-nums' },
          '& [data-search-highlight]': { color: '#9bffc1', bgcolor: '#123d31', borderLeft: '3px solid #69f6a7', fontWeight: 700 },
        }}
      >
        <Box ref={labels} aria-hidden="true" sx={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
        {!visible.length && <Typography role="status" sx={{ position: 'absolute', left: 0, right: 0, top: '50%', textAlign: 'center', color: '#b5c9df', pointerEvents: 'none' }}>No hay bloques para esta selección.</Typography>}
      </Box>

      <Stack ref={toolbar} direction={{ xs: 'column', lg: 'row' }} alignItems={{ lg: 'center' }} useFlexGap gap={1}
        sx={{ ...surface, position: 'absolute', top: { xs: 8, sm: 12 }, left: { xs: 8, sm: 12 }, width: { xs: 'calc(100% - 16px)', sm: 'auto' }, maxWidth: 'calc(100% - 16px)', p: { xs: 0.9, sm: 1.25 } }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: '165px 195px 115px 130px 127px' }, gap: 1 }}>
          <TextField select label="Día" size="small" value={selectedDay?.id || ''} onChange={(event) => setDayFilter(event.target.value)}
            SelectProps={selectProps} InputLabelProps={{ shrink: true }} sx={fieldAppearance}>
            <MenuItem value="">{periodLabel}</MenuItem>
            {days.map(({ id, detail }) => <MenuItem key={id} value={id}>{detail}</MenuItem>)}
          </TextField>
          <TextField select label="Recursos" size="small" value={selectedResources} InputLabelProps={{ shrink: true }} sx={fieldAppearance}
            onChange={(event) => {
              const value = event.target.value;
              const ids = typeof value === 'string' ? value.split(',') : value;
              setResourceFilters(ids.includes('') ? [] : ids);
            }}
            SelectProps={{ ...selectProps, multiple: true, renderValue: (ids) => ids.length ? `${ids.length} ${ids.length === 1 ? 'seleccionado' : 'seleccionados'}` : 'Todos los recursos' }}>
            <MenuItem value="" selected={!selectedResources.length}>Todos los recursos</MenuItem>
            {coloredResources.map(({ id, label, color }) => (
              <MenuItem key={id} value={id}>
                <Checkbox checked={selectedResources.includes(id)} tabIndex={-1} size="small" sx={{ color: '#869eb9', '&.Mui-checked': { color: '#ffac8e' } }} />
                {colorMode === 'resource' && <Box aria-hidden="true" sx={{ width: 9, height: 9, mr: 1, borderRadius: 0.35, bgcolor: color }} />}
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select label="Paso horario" size="small" value={hourStep} onChange={(event) => setHourStep(Number(event.target.value))}
            SelectProps={selectProps} sx={fieldAppearance}>
            {resolutions.map((minutes) => <MenuItem key={minutes} value={minutes}>{formatMatrixDuration(minutes)}</MenuItem>)}
          </TextField>
          <TextField select label="Separación" size="small" value={spacing} onChange={(event) => setSpacing(Number(event.target.value))}
            SelectProps={selectProps} sx={fieldAppearance}>
            {spacings.map(([value, name]) => <MenuItem key={value} value={value}>{name}</MenuItem>)}
          </TextField>
          <TextField select label="Color por" size="small" value={colorMode} onChange={(event) => setColorMode(event.target.value)} SelectProps={selectProps} sx={fieldAppearance}>
            <MenuItem value="resource">Recurso</MenuItem>
            <MenuItem value="status">Estado</MenuItem>
          </TextField>
          {compact && gapAction}
        </Box>
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.75} sx={{ '& .MuiButton-root': { color: '#eaf3ff', borderColor: '#40546b', textTransform: 'none', px: 0.85 }, '& [aria-pressed=true]': { bgcolor: '#283b53' } }}>
          <ButtonGroup size="small" aria-label="Ángulo de la matriz">
            {views.map(([id, name]) => <Button key={id} aria-pressed={view === id} onClick={() => {
              if (id === view) scene.current?.setView(id);
              else setView(id);
            }}>{name}</Button>)}
          </ButtonGroup>
          <ButtonGroup size="small" aria-label="Zoom de la matriz">
            <Button aria-label="Alejar" onClick={() => scene.current?.zoom(0.8)}>−</Button>
            <Button aria-label="Acercar" onClick={() => scene.current?.zoom(1.25)}>+</Button>
          </ButtonGroup>
          {!compact && gapAction}
          {onSearchSchedule && (
            <Button size="small" startIcon={<EventAvailableRoundedIcon />} variant="outlined"
              disabled={balanceRunning || balanceCalculating} onClick={() => onSearchSchedule({ resourceIds: selectedResources })} sx={{ whiteSpace: 'nowrap' }}>
              Buscar hueco para nuevo proceso
            </Button>
          )}
          {onBalance && (
            <Button size="small" startIcon={<BalanceRoundedIcon />} variant="outlined" disabled={balanceRunning || balanceCalculating}
              onClick={onBalance} sx={{ whiteSpace: 'nowrap' }}>Sugerir balance</Button>
          )}
        </Stack>
      </Stack>

      {detailOpen && (
        <Stack ref={inspector} component="aside" aria-label="Detalle de ejecución" spacing={1.25}
          sx={{ ...surface, position: 'absolute', top: { lg: 'var(--matrix-toolbar-bottom, 82px)' }, bottom: { xs: 49, lg: 'auto' }, right: { xs: 8, sm: 12 }, left: { xs: 8, lg: 'auto' },
            width: { sm: 285, lg: 268 }, maxHeight: { xs: '44%', lg: 'calc(100% - 145px)' }, overflowY: 'auto', p: 1.5 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Typography component="h2" sx={{ fontSize: 15, fontWeight: 700 }}>Detalle de ejecución</Typography>
            <IconButton size="small" aria-label="Cerrar detalle" onClick={() => setDetailOpen(false)} sx={{ color: '#b9cade' }}><CloseRoundedIcon fontSize="small" /></IconButton>
          </Stack>
          <Autocomplete
            size="small"
            options={visible}
            value={selected}
            onChange={(_event, block) => selectBlock(block?.key || '')}
            getOptionLabel={optionLabel}
            filterOptions={filterOccurrences}
            getOptionKey={(block) => block.key}
            isOptionEqualToValue={(block, current) => block.key === current.key}
            slotProps={{ paper: { sx: { bgcolor: '#172436', color: '#eaf3ff' } } }}
            noOptionsText="No se encontraron ejecuciones"
            renderInput={(params) => <TextField {...params} label="Buscar ejecución" sx={fieldAppearance} />}
          />
          <Box aria-live="polite" sx={{ border: `1px solid ${panelBorder}`, borderRadius: 1.5, p: 1.25, overflowWrap: 'anywhere' }}>
            {selected ? (
              <>
                <Typography sx={{ fontWeight: 700 }}>{selected.title}</Typography>
                <Typography variant="body2" sx={{ color: '#bcd0e5' }}>{displayedDays[selected.dayIndex].detail} · {displayedResources[selected.resourceIndex].label}</Typography>
                <Typography variant="body2" sx={{ color: '#bcd0e5', mt: 0.5 }}>
                  {formatMatrixTime(selected.start)}–{formatMatrixTime(selected.start + selected.duration)}
                  {Number.isFinite(selected.durationMinutes) ? ` · ${formatMatrixDuration(selected.durationMinutes)} en total` : ' · sin duración histórica'}
                </Typography>
                {selected.duration < selected.durationMinutes && (
                  <Typography variant="caption" sx={{ display: 'block', color: '#bcd0e5' }}>Tramo de una ejecución que cruza medianoche.</Typography>
                )}
                <Typography variant="caption" sx={{ color: BLOCK_TYPES[selected.kind]?.color }}>{BLOCK_TYPES[selected.kind]?.label}</Typography>
                {selected.note && <Typography variant="caption" sx={{ display: 'block', mt: 0.5, color: '#bcd0e5' }}>{selected.note}</Typography>}
              </>
            ) : (
              <Typography variant="body2" sx={{ color: '#bcd0e5' }}>Seleccioná un bloque o buscá una ejecución por nombre.</Typography>
            )}
          </Box>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.9}>
            {(colorMode === 'resource' ? [BLOCK_TYPES.gap] : Object.values(BLOCK_TYPES)).map(({ label, color }) => (
              <Stack key={label} direction="row" spacing={0.55} alignItems="center">
                <Box aria-hidden="true" sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: color }} />
                <Typography variant="caption" sx={{ color: '#bed0e4' }}>{label}</Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
      )}

      {searchResult && (
        <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" gap={0.75}
          sx={{ ...surface, position: 'absolute', bottom: 54, left: { xs: 8, sm: 12, lg: 'auto' }, right: { lg: 12 },
            maxWidth: { xs: 'calc(100% - 16px)', sm: 490 }, p: 0.9, borderColor: '#36825b' }}>
          <Box role="status" sx={{ px: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#9bffc1' }}>{searchResult.title}</Typography>
            <Typography variant="caption" sx={{ display: 'block', color: '#d7e8f4' }}>{searchResult.detail}</Typography>
            <Typography variant="caption" sx={{ display: 'block', color: '#b9d4c8' }}>
              {visibleGaps.length ? `${visibleGaps.length} ${visibleGaps.length === 1 ? 'bloque marcado' : 'bloques marcados'} en esta vista` : 'El resultado está fuera de la vista actual.'}
            </Typography>
            {searchResult.entries[0]?.note && <Typography variant="caption" sx={{ display: 'block', color: '#b9d4c8' }}>{searchResult.entries[0].note}</Typography>}
          </Box>
          <Button size="small" onClick={() => {
            if (selected?.kind === 'gap') setSelectedKey('');
            onClearSearch?.();
          }} sx={{ color: '#c9ffe1', textTransform: 'none', whiteSpace: 'nowrap' }}>Eliminar búsqueda</Button>
        </Stack>
      )}

      {(balanceCalculating || balanceError || balancePlan) && (
        <Stack spacing={0.55} sx={{ ...surface, position: 'absolute', bottom: { xs: searchResult ? 142 : 54, lg: 54 },
          left: { xs: 8, sm: 12 }, maxWidth: 'min(435px, calc(100% - 16px))', p: 1.2, borderColor: '#8e72d4' }}>
          <Box role="status">
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#ebdcff' }}>
              {balanceCalculating ? 'Calculando balance…' : balanceRunning ? 'Balance en curso' : 'Propuesta de balance'}
            </Typography>
            {balanceError && <Typography variant="caption" sx={{ color: '#ffc0a9' }}>{balanceError}</Typography>}
            {balancePlan?.steps.length > 0 && (
              <>
                <Typography variant="caption" sx={{ display: 'block', color: '#d9ccec' }}>
                  {balanceRunning ? `Paso ${appliedSteps} de ${balancePlan.steps.length}` : `${balancePlan.suggestions.length} series ajustadas`}
                  {' · '}Diferencia de carga {formatMatrixDuration(balancePlan.beforeSpread)} → {formatMatrixDuration(currentMove?.spread ?? balancePlan.beforeSpread)}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', color: '#d9ccec' }}>
                  Solapamiento estimado {formatMatrixDuration(balancePlan.beforeOverlap)} → {formatMatrixDuration(currentMove?.overlap ?? balancePlan.beforeOverlap)}
                </Typography>
                {balanceRunning && currentMove && <Typography variant="caption" sx={{ display: 'block' }}>{currentMove.name}</Typography>}
              </>
            )}
            {balancePlan && !balancePlan.steps.length && (
              <Typography variant="caption" sx={{ color: '#d9ccec' }}>{emptyBalanceMessage}</Typography>
            )}
            {capacityWarning && (
              <Typography variant="caption" sx={{ display: 'block', color: '#ffd398', fontWeight: 700 }}>{capacityWarning}</Typography>
            )}
            {balancePlan?.unavailableMinutes > 0 && !balanceRunning && (
              <Typography variant="caption" sx={{ display: 'block', color: '#d9ccec' }}>Carga asignada a recursos no disponibles · {formatMatrixDuration(balancePlan.unavailableMinutes)}</Typography>
            )}
          </Box>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.5}>
            {balanceRunning && <Button size="small" onClick={onFinishBalance} sx={{ color: '#e4cbff', textTransform: 'none' }}>Ver resultado</Button>}
            <Button size="small" onClick={onResetBalance} sx={{ color: '#e4cbff', textTransform: 'none' }}>
              {balanceCalculating ? 'Cancelar cálculo' : balancePlan?.steps.length ? 'Volver a carga original' : 'Cerrar balance'}
            </Button>
          </Stack>
        </Stack>
      )}

      <Stack ref={footer} direction="row" alignItems="center" justifyContent="space-between" useFlexGap gap={1}
        sx={{ ...surface, position: 'absolute', bottom: 8, left: { xs: 8, sm: 12 }, right: { xs: 8, sm: 12 }, px: { xs: 1, sm: 1.25 }, py: 0.25 }}>
        <Typography variant="caption" sx={{ color: '#bfd2e6' }}>
          {visible.length} bloques visibles · {displayedResources.length} {displayedResources.length === 1 ? 'recurso' : 'recursos'}
        </Typography>
        <Typography variant="caption" sx={{ color: '#a9bfd7', display: { xs: 'none', md: 'block' } }}>
          {view === 'front' ? 'Frente de recursos · Hora local en vertical' : 'Día en horizontal · Recurso en profundidad · Hora local en altura'}
        </Typography>
        <Stack direction="row" alignItems="center" sx={{ '& .MuiButton-root': { color: '#eaf3ff', textTransform: 'none', whiteSpace: 'nowrap' } }}>
          <Button size="small" onClick={() => setDetailOpen((open) => !open)} aria-expanded={detailOpen}>{detailOpen ? 'Ocultar detalle' : 'Ver detalle'}</Button>
        </Stack>
      </Stack>
    </Box>
  );
}
