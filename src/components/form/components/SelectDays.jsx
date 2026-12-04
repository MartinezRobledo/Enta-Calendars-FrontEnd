import { Checkbox, FormControlLabel, Grid, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { CALENDAR_WEEKDAYS } from '../../../helpers/calendarWeekdays';

export const SelectDays = ({byWeekday = {}, onChangeSelectDays, isDisabled, agrupar, setAgrupar }) => {
  const selectedDays = Object.keys(byWeekday);

  const handleSelectAllDays = (checked) => {
    onChangeSelectDays(checked ? Object.fromEntries(CALENDAR_WEEKDAYS) : {}, checked);
  };

  const handleSetWeek = (newDays) => {
    const selected = CALENDAR_WEEKDAYS.filter(([day]) => newDays.includes(day));
    onChangeSelectDays(Object.fromEntries(selected), selected.length === CALENDAR_WEEKDAYS.length);
  };

  return (
    <>
      {/* Título */}
      <Typography sx={{ mb: 1 }}>Seleccione los días:</Typography>

      {/* Toggle buttons para cada día de la semana */}
      <ToggleButtonGroup
        value={selectedDays}
        onChange={(event, newDays) => {
          handleSetWeek(newDays); // Actualizar los días seleccionados
        }}
        aria-label="Días de la semana"
        sx={{ display: 'flex', flexWrap: 'wrap' }}
      >
        {CALENDAR_WEEKDAYS.map(([day]) => (
          <ToggleButton
            disabled={isDisabled}
            key={day}
            value={day} // Usamos el nombre del día como valor
            aria-label={day}
            sx={{
              flex: '1',
              margin: '1px',
              color: 'text.primary',
              backgroundColor: 'background.paper',
              '&:hover': {
                backgroundColor: 'primary.main', // Fondo al hacer hover
                color: 'primary.contrastText',
              },
              '&.Mui-selected': {
                backgroundColor: 'primary.main', // Fondo cuando está seleccionado
                color: 'primary.contrastText', // Color del texto cuando está seleccionado
                '&:hover': {
                  backgroundColor: 'secondary.main', // Fondo al hacer hover cuando está seleccionado
                  color: 'primary.contrastText',
                }
              }
            }}
          >
            {day.substring(0, 3)} {/* Mostrar solo las primeras 3 letras */}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      {/* Checkbox para seleccionar todos los días */}
      <Grid container alignItems="center" spacing={2} justifyContent={'space-between'}>
        <Grid item>
          <FormControlLabel
            control={
              <Checkbox
                disabled={isDisabled}
                checked={selectedDays.length === CALENDAR_WEEKDAYS.length}
                onChange={(status) => handleSelectAllDays(status.target.checked)}
                color="primary"
              />
            }
            label="Todos los días"
          />
        </Grid>
        <Grid item>
          <FormControlLabel
            control={
              <Checkbox
                disabled={isDisabled}
                checked={agrupar}
                onChange={(status) => setAgrupar(status.target.checked)}
                color="primary"
              />
            }
            label={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Exigir semana completa
                <Tooltip title="Los días de la semana que seleccionaste se conservan juntos solo si están todos disponibles. Si falta alguno por un feriado, por estar fuera del rango o por otra regla, se descartan los demás días de ese bloque de 7 días.">
                  <IconButton
                    size="small"
                    aria-label="Ayuda sobre exigir semana completa"
                    onClick={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    sx={{ p: 0.25 }}
                  >
                    <InfoOutlinedIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
              </span>
            }
          />
        </Grid>
      </Grid>
    </>
  );
};
