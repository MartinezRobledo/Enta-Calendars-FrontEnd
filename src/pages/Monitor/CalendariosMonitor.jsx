import { CircularProgress, Grid, TextField, Toolbar, Checkbox, ButtonGroup, Button, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { SimplePaper } from '../../components';
import { useAuthStore, useBD, useCalendarStore, useConfigEditStore } from '../../hooks';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2/dist/sweetalert2.js';
import 'sweetalert2/dist/sweetalert2.min.css';
import { CALENDAR_EXPORT_FORMATS, createCalendarExport, getCalendarExportYears } from '../../components/form/functions/calendarExports';
import { CalendarExportYearsDialog } from '../../components/form/CalendarExportYearsDialog';
import { calendarApi } from '../../api';
import { convertDatesToObjects } from '../../store/calendar/calendarSlice';
import { ALL_CALENDAR_CLIENTS, useCalendarClient } from '../../helpers/calendarClient';
import { ReuseCalendarDialog } from './ReuseCalendarDialog';

const downloadBlob = (blob, filename) => {
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const registerCalendarExport = (calendarIds, extension) =>
    calendarApi.post('/audit/export', { calendarIds, extension });

const CalendariosMonitor = () => {
    const { calendars, status, loadingMore, loadMoreError, error, total, hasMore, deleteCalendar } = useCalendarStore();
    const { getCalendars, deleteCalendarFetch } = useBD();
    const { user } = useAuthStore();
    const { changeOnInitializeCapaEdit } = useConfigEditStore();
    const [search, setSearch] = useState(""); // Estado para el input de búsqueda
    const selectedClient = useCalendarClient(user.name);
    const [selectedCalendars, setSelectedCalendars] = useState([]); // Calendarios seleccionados
    const [selectAll, setSelectAll] = useState(false);
    const [reuseClient, setReuseClient] = useState('');
    const [exportSelection, setExportSelection] = useState(null);
    const [exportBusy, setExportBusy] = useState(false);
    const [extension, setExtension] = useState(() => {
        const requestedFormat = new URLSearchParams(window.location.search).get('format');
        return CALENDAR_EXPORT_FORMATS.some(({ extension: format }) => format === requestedFormat)
            ? requestedFormat
            : '.bprelease';
    });
    // const [selectedIds, setSelectedIds] = useState([])
    const navigate = useNavigate();

    const loadCalendarDetails = async (calendarId, client = selectedClient) => {
        const { data } = await calendarApi.get(`/calendars/${encodeURIComponent(client)}/${encodeURIComponent(calendarId)}`);
        return convertDatesToObjects([data.calendar])[0];
    };

    const verCalendar = async (calendar) => {
        try {
            const fullCalendar = await loadCalendarDetails(calendar._id, calendar.cliente || selectedClient);
            changeOnInitializeCapaEdit(fullCalendar);
            navigate('/editar');
        } catch (error) {
            Swal.fire('No se pudo abrir el calendario', error.response?.data?.msg || 'Inténtelo nuevamente.', 'error');
        }
    }

    const handleSearchChange = (event) => {
        setSearch(event.target.value);
    };

    useEffect(() => {
        if (!selectedClient) return undefined;
        const timeoutId = window.setTimeout(() => {
            setSelectedCalendars([]);
            setSelectAll(false);
            getCalendars({ client: selectedClient, search: search.trim(), skip: 0 });
        }, search ? 300 : 0);

        return () => window.clearTimeout(timeoutId);
    }, [getCalendars, search, selectedClient]);

    const handleSelectAll = (event) => {
        if (event.target.checked) {
            setSelectedCalendars((selected) => [...new Set([...selected, ...calendars.map(calendar => calendar._id)])]);
            setSelectAll(true);
        } else {
            const loadedIds = new Set(calendars.map((calendar) => calendar._id));
            setSelectedCalendars((selected) => selected.filter((id) => !loadedIds.has(id)));
            setSelectAll(false);
        }
    };

    const handleExtensionChange = (ext) => {
        setExtension(ext);
    };

    const openExport = async (selected) => {
        if (!selected.length || exportBusy || exportSelection) return;
        setExportBusy(true);
        try {
            const details = await Promise.all(selected.map(({ _id, cliente }) => loadCalendarDetails(_id, cliente || selectedClient)));
            const years = [...new Set(details.flatMap(getCalendarExportYears))].sort((a, b) => a - b);
            setExportSelection({ details, years, extension });
        } catch (error) {
            Swal.fire('No se pudo preparar la exportación', error.response?.data?.msg || 'No se pudieron cargar los calendarios seleccionados.', 'error');
        } finally {
            setExportBusy(false);
        }
    };

    const downloadZip = async (files, extension) => {
        try {
            const JSZipModule = await import('jszip');
            const JSZip = JSZipModule.default || JSZipModule;
            const zip = new JSZip();
            const nameCounts = new Map();
            files.forEach(({ filename }) => {
                const key = filename.toLowerCase();
                nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
            });
            const paths = new Set();
            files.forEach(({ filename, blob, client }) => {
                const folder = nameCounts.get(filename.toLowerCase()) > 1 ? `${encodeURIComponent(client)}/` : '';
                let path = folder + filename;
                for (let suffix = 2; paths.has(path.toLowerCase()); suffix++) {
                    path = `${folder}${filename.slice(0, -extension.length)} (${suffix})${extension}`;
                }
                paths.add(path.toLowerCase());
                zip.file(path, blob);
            });

            const zipBlob = await zip.generateAsync({ type: 'blob' });
            try {
                await registerCalendarExport(files.map(file => file.calendarId), extension);
            } catch (error) {
                Swal.fire('No se pudo registrar la exportación', error.response?.data?.msg || 'No se descargaron los archivos.', 'error');
                return;
            }
            downloadBlob(zipBlob, 'calendars.zip');
        } catch (error) {
            console.error('JSZip not available or error during zipping', error);
            const downloadIndividually = confirm(
                'No se pudo generar el ZIP automáticamente. ¿Desea descargar los archivos individualmente en su lugar?'
            );

            if (downloadIndividually) {
                try {
                    await registerCalendarExport(files.map(file => file.calendarId), extension);
                } catch (auditError) {
                    Swal.fire('No se pudo registrar la exportación', auditError.response?.data?.msg || 'No se descargaron los archivos.', 'error');
                    return;
                }
                files.forEach(({ filename, blob }) => downloadBlob(blob, filename));
            }
        }
    };

    const exportCalendars = async (years) => {
        const { details, extension: format } = exportSelection;
        setExportSelection(null);
        setExportBusy(true);
        try {
            const files = details
                .filter((calendar) => getCalendarExportYears(calendar).some((year) => years.includes(year)))
                .map((calendar) => ({
                    ...createCalendarExport(calendar, format, calendar.cliente || user.name, years),
                    calendarId: calendar._id,
                    client: calendar.cliente,
                }));
            if (details.length > 1) {
                await downloadZip(files, format);
            } else {
                const [file] = files;
                await registerCalendarExport([file.calendarId], format);
                downloadBlob(file.blob, file.filename);
            }
        } catch (error) {
            Swal.fire('No se pudo exportar', error.response?.data?.msg || error.message || 'No se descargó el archivo.', 'error');
        } finally {
            setExportBusy(false);
        }
    };

    const eliminarCalendar = (calendar) => {
        // Mostrar SweetAlert con los botones y personalización
        Swal.fire({
          icon: 'warning', // Ícono de advertencia (puedes cambiarlo a 'error' si prefieres)
          title: '¿Seguro desea eliminar el calendario?',
          text: `¿Está seguro de que desea eliminar el calendario: ${calendar.titleStore}?`, // Personaliza el texto
          showCancelButton: true, // Muestra el botón de cancelar
          confirmButtonText: 'Eliminar', // Texto del botón de confirmación
          cancelButtonText: 'Cancelar', // Texto del botón de cancelación
          confirmButtonColor: '#ff8a00', // Color del botón de confirmación
          cancelButtonColor: '#d33', // Color del botón de cancelación
          buttonsStyling: true, // Permite personalizar el estilo de los botones
          reverseButtons: true,
        }).then(async (result) => {
          // Si el usuario confirma la acción (clic en "Eliminar")
          if (result.isConfirmed) {
            // Llamamos a la función para eliminar el calendario
            // deleteCalendar(calendar._id);
            const { error } = await deleteCalendarFetch(calendar._id);
      
            if (error) {
              console.error(error);
              Swal.fire(
                'No se pudo eliminar',
                error.response?.data?.msg || 'El calendario sigue disponible. Inténtelo nuevamente.',
                'error'
              );
              return;
            }

            Swal.fire(
              'Eliminado',
              'El calendario se eliminó y puede restaurarse desde Auditoría.',
              'success'
            );
            deleteCalendar(calendar._id);
          }
        });
      };

    const allLoadedSelected = calendars.length > 0 && calendars.every((calendar) => selectedCalendars.includes(calendar._id));

    if (status === 'loading') {
        return (
            <Grid container justifyContent="center" alignItems="center" sx={{ height: '100%' }}>
                <CircularProgress />
            </Grid>
        );
    }

    if (status === 'failed') {
        return <div>Error al cargar los calendarios: {error}</div>;
    }

    return (
        <Grid container sx={{display:'flex', justifyContent:'center'}}>
            <Grid item sx={{ width: '100%', mb: 0.25 }}>
                <TextField
                    label="Buscar calendario..."
                    variant="outlined"
                    fullWidth
                    value={search}
                    onChange={handleSearchChange}
                />
            </Grid>

            {/* Barra de herramientas */}
            <Grid item sx={{ width: '100%', backgroundColor: 'background.paper', color: 'text.primary' }}>
                <Toolbar sx={{ flexWrap: 'wrap', gap: 1 }}>
                    {/* Selección de los calendarios ya cargados */}
                    <Checkbox
                        checked={allLoadedSelected}
                        onChange={handleSelectAll}
                        inputProps={{ 'aria-label': 'Seleccionar los calendarios cargados' }}
                    />
                    Seleccionar cargados ({calendars.length} de {total})

                    {/* Grupo de botones para extensión */}
                    <ButtonGroup variant="contained" size="small" sx={{ ml: { xs: 0, sm: 2 } }}>
                        {CALENDAR_EXPORT_FORMATS.map(({ extension: format, label }) => (
                            <Button
                                key={format}
                                onClick={() => handleExtensionChange(format)}
                                sx={{
                                    color: extension === format ? 'primary.contrastText' : 'text.primary',
                                    backgroundColor: extension === format ? 'primary.main' : 'background.paper',
                                    '&:hover': {
                                        backgroundColor: extension === format ? 'primary.dark' : 'action.hover',
                                    },
                                }}
                            >
                                {label}
                            </Button>
                        ))}
                    </ButtonGroup>

                    {/* Botón para descargar seleccionados */}
                    <Button
                        variant="contained"
                        color="secondary"
                        sx={{ ml: 2 }}
                        onClick={() => openExport(calendars.filter(({ _id }) => selectedCalendars.includes(_id)))}
                        disabled={selectedCalendars.length === 0 || exportBusy}
                    >
                        Descargar seleccionados
                    </Button>
                    {selectedClient && selectedClient !== ALL_CALENDAR_CLIENTS && (
                        <Button variant="outlined" onClick={() => setReuseClient(selectedClient)}>Reutilizar calendario</Button>
                    )}
                </Toolbar>
            </Grid>
            <Grid item sx={{ width: '100%' }}>
                <SimplePaper
                    papers={calendars}
                    handleClick={(calendar) => verCalendar(calendar)}
                    handleDelete={(calendar) => eliminarCalendar(calendar)}
                    handleDownload={(calendar) => openExport([calendar])}
                    selectedIds={selectedCalendars}
                    setSelectedIds={setSelectedCalendars}
                    selectAll={selectAll}
                    setSelectAll={(check) => setSelectAll(check)}
                    showClient={selectedClient === ALL_CALENDAR_CLIENTS}
                />
                {calendars.length === 0 && status === 'succeeded' && (
                    <Grid container justifyContent="center" sx={{ py: 3 }}>
                        <Typography>No se encontraron calendarios.</Typography>
                    </Grid>
                )}
                {hasMore && (
                    <Grid container justifyContent="center" sx={{ py: 2 }}>
                        <Button disabled={loadingMore} onClick={() => getCalendars({ client: selectedClient, search: search.trim(), skip: calendars.length })}>
                            {loadingMore ? <CircularProgress size={20} /> : 'Cargar más calendarios'}
                        </Button>
                    </Grid>
                )}
                {loadMoreError && <Typography color="error" align="center">No se pudieron cargar más calendarios: {loadMoreError}</Typography>}
            </Grid>
            {exportSelection && (
                <CalendarExportYearsDialog years={exportSelection.years} extension={exportSelection.extension}
                    multiple={exportSelection.details.length > 1} onClose={() => setExportSelection(null)} onExport={exportCalendars} />
            )}
            {reuseClient === selectedClient && reuseClient && (
                <ReuseCalendarDialog client={reuseClient}
                    configurationIds={new Set(calendars.map((calendar) => calendar.configurationId))}
                    onClose={() => setReuseClient('')}
                    onLinked={() => {
                        setReuseClient('');
                        setSearch('');
                        if (!search) getCalendars({ client: selectedClient });
                    }} />
            )}
        </Grid>
    );
};

export default CalendariosMonitor;
