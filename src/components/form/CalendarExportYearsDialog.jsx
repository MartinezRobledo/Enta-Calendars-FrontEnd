import { useState } from 'react';
import {
  Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, Typography,
} from '@mui/material';
import { CALENDAR_EXPORT_FORMATS } from './functions/calendarExports';

export const CalendarExportYearsDialog = ({ years, extension, multiple, onClose, onExport }) => {
  const [selectedYears, setSelectedYears] = useState(years);
  const format = CALENDAR_EXPORT_FORMATS.find((item) => item.extension === extension)?.label;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="calendar-export-years-title">
      <DialogTitle id="calendar-export-years-title">Elegir años para exportar</DialogTitle>
      <DialogContent dividers>
        <Typography color="text.secondary">{format}</Typography>
        {years.length > 0 ? (
          <FormGroup aria-labelledby="calendar-export-years-title">
            {years.map((year) => (
              <FormControlLabel key={year} label={String(year)} control={
                <Checkbox checked={selectedYears.includes(year)} onChange={(_, checked) => {
                  setSelectedYears((current) => checked ? [...current, year] : current.filter((item) => item !== year));
                }} />
              } />
            ))}
          </FormGroup>
        ) : <Typography>El calendario no tiene años disponibles para exportar.</Typography>}
        {multiple && <Typography variant="body2" color="text.secondary">Cada calendario se exporta con los años elegidos que tenga disponibles.</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={!selectedYears.length} onClick={() => onExport(selectedYears)}>Descargar</Button>
      </DialogActions>
    </Dialog>
  );
};
