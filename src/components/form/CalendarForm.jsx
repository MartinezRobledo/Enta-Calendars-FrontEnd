import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Typography, IconButton, Grid, Input, ButtonGroup, Button } from '@mui/material';
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import { useAuthStore, useBD } from '../../hooks';
import Swal from 'sweetalert2/dist/sweetalert2.js';
import SaveAsIcon from '@mui/icons-material/SaveAs';
import CancelIcon from '@mui/icons-material/Cancel';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import EditCalendarIcon from '@mui/icons-material/EditCalendar';
import 'sweetalert2/dist/sweetalert2.min.css';
import Calendar from '../calendar/Calendar';
import { CapasForm } from './CapasForm';
import { ActionButtons } from './components/ActionButtons';
import { CALENDAR_EXPORT_FORMATS, createCalendarExport, getCalendarExportYears } from './functions/calendarExports';
import { CalendarExportYearsDialog } from './CalendarExportYearsDialog';
import { useCalendarClient } from '../../helpers/calendarClient';
import { calendarApi } from '../../api';

export const CalendarForm = ({
  titleStore, 
  añosStore,
  indexAñoStore,
  changeTitle,
  changeAñosStore,
  changeIndexAño,
  accionesActivas,
  disabled,
  _id,
  cliente: clienteOriginal = '',
  configurationRevision,
  usageCount,
}) => {

const downloadCalendarFile = ({ blob, filename }) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const manualDayKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${date.getMonth()}-${date.getDate()}`;
};

const manualDayInYear = (value, year) => {
  const date = value instanceof Date ? value : new Date(value);
  const mappedDate = new Date(year, date.getMonth(), date.getDate());
  return mappedDate.getMonth() === date.getMonth() && mappedDate.getDate() === date.getDate()
    ? mappedDate
    : null;
};

const { holidays, getCalendars } = useBD();
const { user } = useAuthStore();
const selectedClient = useCalendarClient(user.name);
const calendarClient = clienteOriginal || selectedClient || user.name;

const currentCalendarYear = new Date().getFullYear();
const currentYearIndex = Array.isArray(añosStore)
  ? añosStore.findIndex((year) => Number(year.año) === currentCalendarYear)
  : -1;
const previousYearIndex = Array.isArray(añosStore)
  ? añosStore.findIndex((year) => Number(year.año) === currentCalendarYear - 1)
  : -1;
const initialYearIndex = currentYearIndex >= 0
  ? currentYearIndex
  : previousYearIndex >= 0
    ? previousYearIndex
    : Math.min(indexAñoStore || 0, Math.max((añosStore?.length || 1) - 1, 0));

const [indexaño, setIndexAño] = useState(initialYearIndex);
const [title, setTitle] = useState(titleStore);
const [capaActual, setCapaActual] = useState(añosStore?.[indexaño]?.capaActualStore ?? 0);
const [capas, setCapas] = useState(añosStore?.[indexaño]?.capasStore ?? []);
const [isDisabled, setIsDisabled] = useState(disabled); // Nuevo estado para deshabilitar formulario
const [diasActivos, setDiasActivos] = useState(añosStore?.[indexaño]?.diasActivosStore ?? []);
const [añosActivos, setAñosActivos] = useState(Array.isArray(añosStore) ? añosStore : []);

const titleRef = useRef(""); // Usamos useRef para rastrear el valor actual de `title`
const indexAñoRef = useRef(indexaño);
const añosRef = useRef(añosActivos);

const [showButtons, setShowButtons] = useState(false);
const [exportFormat, setExportFormat] = useState('');
const [revision, setRevision] = useState(configurationRevision);
const [sharedUsage, setSharedUsage] = useState(usageCount);
const [saving, setSaving] = useState(false);

const currentYearConfig = añosActivos[indexaño];
const previousCalendarYearIndex = añosActivos.findIndex((year) =>
  Number(year.año) === Number(currentYearConfig?.año) - 1
  && Number(year.año) >= currentCalendarYear - 1
);
const nextCalendarYearIndex = añosActivos.findIndex((year) =>
  Number(year.año) === Number(currentYearConfig?.año) + 1
  && Number(year.año) <= currentCalendarYear + 1
);
const holidaysForYear = holidays?.find((holiday) => Number(holiday.año) === Number(currentYearConfig?.año))
  || { año: currentYearConfig?.año, holidays: [] };
const formDataIsValid = currentYearConfig
  && Number(currentYearConfig.año)
  && Array.isArray(currentYearConfig.capasStore)
  && currentYearConfig.capasStore.length > 0
  && Array.isArray(currentYearConfig.diasActivosStore)
  && Array.isArray(currentYearConfig.aditionalDaysToAdd)
  && Array.isArray(currentYearConfig.aditionalDaysToRemove)
  && Number.isInteger(capaActual)
  && capaActual >= 0
  && capaActual < currentYearConfig.capasStore.length
  && currentYearConfig.capasStore.every((capa) => capa?.data && Array.isArray(capa.dias) && Array.isArray(capa.esPadre));

const saveCalendar = async (editing) => {
  if (!validarFormulario() || saving) return;
  setSaving(true);
  const calendario = { cliente: calendarClient, titleStore: title.trim(), añosStore: añosActivos, configurationRevision: revision };
  try {
    if (editing) {
      const { data } = await calendarApi.put('/calendars', { _id, calendario });
      setRevision(data.calendar.configurationRevision);
      setSharedUsage(data.calendar.usageCount);
    } else {
      try {
        await calendarApi.post('/calendars', calendario);
      } catch (error) {
        const duplicate = error.response?.data?.duplicate;
        if (!duplicate) throw error;
        const { isConfirmed } = await Swal.fire({
          icon: 'question',
          title: 'Esta configuración ya existe',
          text: `¿Querés reutilizar «${duplicate.titleStore}» de ${duplicate.cliente} como «${calendario.titleStore}»?`,
          showCancelButton: true,
          confirmButtonText: 'Reutilizar calendario',
          cancelButtonText: 'Cancelar',
        });
        if (!isConfirmed) return;
        await calendarApi.post('/calendars/link', { sourceId: duplicate._id, cliente: calendarClient, titleStore: calendario.titleStore });
      }
    }
    Swal.fire({ icon: 'success', title: 'Calendario guardado', text: calendario.titleStore, confirmButtonText: 'Entendido' });
    getCalendars({ client: calendarClient });
  } catch (error) {
    Swal.fire('No se pudo guardar el calendario', error.response?.data?.msg || 'Intentalo nuevamente.', 'error');
  } finally {
    setSaving(false);
  }
};

const actions = [
  {
    key: 'Crear',
    icon: <EditCalendarIcon />,
    handler: () => saveCalendar(false),
  },
  {
    key: 'Guardar',
    icon: <SaveAsIcon />,
    handler: () => saveCalendar(true),
  },
  {
    key: 'Exportar',
    icon: <SaveAltIcon />,
    handler: () => {
      if (!title.trim()) {
        Swal.fire('Indica un nombre', 'El calendario necesita un nombre para exportarse.', 'error');
        return;
      }

      setIsDisabled(true);
      setShowButtons(true);
    }
  },
].filter(action => accionesActivas.includes(action.key));

useEffect(() => {
  // Función de limpieza que se ejecuta al desmontar
  return () => {
    actualizarStore();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

const actualizarStore = () => {
  titleRef.current ? changeTitle(titleRef.current) : null; 
  indexAñoRef.current >= 0 ? changeIndexAño(indexAñoRef.current) : null;
  añosRef.current ? changeAñosStore(añosRef.current) : null;
};

const handleYearChange = (direction) => {
    const targetYear = Number(añosActivos[indexaño]?.año) + direction;
    if (targetYear < currentCalendarYear - 1 || targetYear > currentCalendarYear + 1) return;
    const newIndexAño = añosActivos.findIndex((year) => Number(year.año) === targetYear);
    if (newIndexAño < 0 || newIndexAño === indexaño) return;

    indexAñoRef.current = newIndexAño;
    const newAño = añosActivos[newIndexAño];
    setCapas(newAño.capasStore);
    setCapaActual(newAño.capaActualStore);
    setDiasActivos(newAño.diasActivosStore);
    setIndexAño(newIndexAño);
};

const handleBlur = () => {
    titleRef.current = title;
};

const handleDiasAdicionales = (dia) => {
  const key = manualDayKey(dia);
  if (!key) return;
  setAñosActivos((prev) => {
    const currentYear = prev[indexaño];
    if (!currentYear) return prev;
    const alreadyAdded = (currentYear.aditionalDaysToAdd || []).some((date) => manualDayKey(date) === key);
    return prev.map((yearConfig) => {
      const year = Number(yearConfig.año);
      if (year < currentCalendarYear - 1 || year > currentCalendarYear + 1) return yearConfig;
      const added = (yearConfig.aditionalDaysToAdd || []).filter((date) => manualDayKey(date) !== key);
      const removed = (yearConfig.aditionalDaysToRemove || []).filter((date) => manualDayKey(date) !== key);
      return {
        ...yearConfig,
        aditionalDaysToAdd: alreadyAdded ? added : [...added, manualDayInYear(dia, year)].filter(Boolean),
        aditionalDaysToRemove: removed,
      };
    });
  });
};

const handleDiasExcluidos = (dia) => {
  const key = manualDayKey(dia);
  if (!key) return;
  setAñosActivos((prev) => {
    const currentYear = prev[indexaño];
    if (!currentYear) return prev;
    const alreadyRemoved = (currentYear.aditionalDaysToRemove || []).some((date) => manualDayKey(date) === key);
    return prev.map((yearConfig) => {
      const year = Number(yearConfig.año);
      if (year < currentCalendarYear - 1 || year > currentCalendarYear + 1) return yearConfig;
      const removed = (yearConfig.aditionalDaysToRemove || []).filter((date) => manualDayKey(date) !== key);
      const added = (yearConfig.aditionalDaysToAdd || []).filter((date) => manualDayKey(date) !== key);
      return {
        ...yearConfig,
        aditionalDaysToRemove: alreadyRemoved ? removed : [...removed, manualDayInYear(dia, year)].filter(Boolean),
        aditionalDaysToAdd: added,
      };
    });
  });
};

const validarFormulario = () => {
  if(!title) {
    Swal.fire({
      icon: 'error',
      title: 'No definió ningún nombre',
      text: 'No se puede crear un calendario sin nombre',
      confirmButtonText: 'Entendido',
      buttonsStyling: true, // Permite personalizar el estilo del botón
      confirmButtonColor: '#ff8a00'
    });
    return false;
  }

  if(diasActivos.length === 0 && (añosActivos[indexaño].aditionalDaysToAdd || []).length === 0) {
    Swal.fire({
      icon: 'error',
      title: 'No definió ningún día',
      text: 'No se puede crear un calendario sin días',
      confirmButtonText: 'Entendido',
      buttonsStyling: true, // Permite personalizar el estilo del botón
      confirmButtonColor: '#ff8a00'
    });
    return false;
  }
  return true;
}

const exportHandler = (years) => {
  actualizarStore();
  try {
    const file = createCalendarExport({ titleStore: title, añosStore: añosActivos, cliente: calendarClient }, exportFormat, calendarClient, years);
    downloadCalendarFile(file);
  } catch (error) {
    Swal.fire('No se pudo exportar', error.message || 'No se generó el archivo.', 'error');
  } finally {
    setExportFormat('');
    setIsDisabled(false);
    setShowButtons(false);
  }
}

useEffect(() => {
    setAñosActivos((prev) => {
        let newAños = [...prev]; // Copia superficial del array
        if (!newAños[indexaño]) return prev;
        newAños[indexaño] = { // Crea un nuevo objeto basado en el existente
            ...newAños[indexaño],
            capasStore: capas,
            capaActualStore: capaActual,
            diasActivosStore: diasActivos
        };
        return newAños; // Retorna el nuevo array con los cambios
    });
}, [capas, capaActual, diasActivos, indexaño])

useEffect(() => {
    añosRef.current = añosActivos;
}, [añosActivos])

if (!formDataIsValid) {
  return <Alert severity="warning" sx={{ m: 3 }}>
    No se pudo abrir este calendario porque su configuración está incompleta. Vuelve al monitor y prueba nuevamente.
  </Alert>;
}

  return (
    <Grid container direction="column" sx={{ width: '100%', minWidth: 0 }}>
      {sharedUsage > 1 && (
        <Alert severity="info" sx={{ mx: { xs: 1, md: 2 }, mt: 2 }}>
          Las reglas de este calendario se comparten con otros clientes. El nombre se guarda solo para {calendarClient}.
        </Alert>
      )}
      <Grid container item sx={{ flex: 1, width: '100%', minWidth: 0, p: { xs: 1, md: 2 } }}>
        <Grid item xs={12} md={6} xl={4} sx={{ minWidth: 0 }}>

        {/*Navegador de años*/}
        <Box 
            display="flex" 
            alignItems="center" 
            justifyContent="space-between" 
            mb={2} 
            sx={{ border: '1px solid', borderColor: 'secondary.extra', borderRadius: 5, p: 1 }}
        >
            <Box>
            { previousCalendarYearIndex >= 0
                ? ( 
                    <IconButton onClick={() => handleYearChange(-1)} disabled={isDisabled}>
                    <ArrowBackIosIcon/>
                    </IconButton>
                )
                : ( 
                    <IconButton style={{ visibility: "hidden" }}>
                    <ArrowBackIosIcon />
                    </IconButton>
                )
            }
            </Box>
            <Typography variant="h6" mx={2}>
            {holidaysForYear.año}
            </Typography>
            <Box>
            { nextCalendarYearIndex >= 0
                ? ( <IconButton onClick={() => handleYearChange(1)} disabled={isDisabled}>
                    <ArrowForwardIosIcon color={'primary.extra'}/>
                    </IconButton>
                )
                : ( <IconButton style={{ visibility: "hidden" }}>
                    <ArrowForwardIosIcon />
                    </IconButton>
                )
            }
            </Box>
        </Box>

        {/*Titulo del calendario*/}
        <Input disabled={isDisabled}
            placeholder="Ingrese nombre del calendario"
            value={title}
            type="text"
            inputProps={{ maxLength: 200 }}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleBlur} // Actualiza la referencia cuando el input pierde el foco
            sx={{
                maxWidth: '500px',
                width: '100%',
                height: '50px',
                fontSize: '1.5rem',
                padding: '10px',
                mb: 1,
            }}
        />

        {/*Formulario*/}
        <CapasForm 
            key={indexaño}
            isDisabled={isDisabled}
            año={currentYearConfig.año}
            holidays={holidaysForYear.holidays}
            capasInicial={currentYearConfig.capasStore}
            capaActualInicial={capaActual}
            actualizarConfig={(capasx, capaActualx, diasActivosx) => {
                setCapas(capasx);
                setCapaActual(capaActualx);
                setDiasActivos(diasActivosx);
            }}
        />

        {/*Botones de exportación*/}
        <Grid item xs={12} sx={{ display: 'flex', justifyContent: 'center', marginTop:'2rem'}}>
            { 
              showButtons
              ? 
              <div className="animate__animated animate__bounceIn"
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: 'fit-content', margin: '0 auto' }}
              >
                  {/* Formatos de exportación */}
                  <ButtonGroup sx={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                    {CALENDAR_EXPORT_FORMATS.map(({ extension, label }) => (
                      <Button
                        key={extension}
                        variant="contained"
                        onClick={() => setExportFormat(extension)}
                        sx={{
                          color: 'primary.contrastText',
                          backgroundColor: 'primary.main',
                          '&:hover': { backgroundColor: 'primary.dark' },
                        }}
                      >
                        {label}
                      </Button>
                    ))}
                  </ButtonGroup>
                  {/* Contenido del grupo de botones */}
                  <ActionButtons Buttons={[{
                      key:'Cancelar', 
                      icon: <CancelIcon />, 
                      handler: () => {
                        setIsDisabled(false);
                        setShowButtons(false)
                      }
                    }]}
                    bgColor="error.main"
                    hoverBgColor="primary.extra"
                    icon={<CancelIcon />}
                  />
              </div>
              :
              <ButtonGroup>
                <ActionButtons Buttons={actions} isDisabled={isDisabled || saving}/>
              </ButtonGroup>
            }
        </Grid>
        {exportFormat && (
          <CalendarExportYearsDialog years={getCalendarExportYears({ añosStore: añosActivos })} extension={exportFormat}
            onClose={() => setExportFormat('')} onExport={exportHandler} />
        )}

        </Grid>
      <Grid item xs={12} md={6} xl={8} sx={{ minWidth: 0 }}>
        <Calendar
            anio={holidaysForYear.año}
            isDisabled={isDisabled}
            diasActivos={diasActivos}
            aditionalDaysToAdd={currentYearConfig.aditionalDaysToAdd || []}
            aditionalDaysToRemove={currentYearConfig.aditionalDaysToRemove || []}
            changeAditionalDaysToAdd={(dia) => handleDiasAdicionales(dia)}
            changeAditionalDaysToRemove={(dia) => handleDiasExcluidos(dia)}
        />
      </Grid>
    </Grid>
  </Grid>
  );
};
