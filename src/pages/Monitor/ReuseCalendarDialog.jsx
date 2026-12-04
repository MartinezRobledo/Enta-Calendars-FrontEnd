import { useEffect, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { calendarApi } from '../../api';

export const ReuseCalendarDialog = ({ client, configurationIds, onClose, onLinked }) => {
  const [clients, setClients] = useState([]);
  const [sourceClient, setSourceClient] = useState('');
  const [options, setOptions] = useState([]);
  const [source, setSource] = useState(null);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let cancelled = false;
    calendarApi.get('/calendars/clients')
      .then(({ data }) => {
        if (!cancelled) setClients(data.clients.filter((name) => name !== client));
      })
      .catch(() => { if (!cancelled) setLoadError('No se pudieron cargar los clientes.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [client]);

  useEffect(() => {
    if (!sourceClient) return undefined;
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setLoadError('');
      try {
        const { data } = await calendarApi.get(`/calendars/${encodeURIComponent(sourceClient)}`, {
          params: { search, limit: 100 },
        });
        if (!cancelled) setOptions(data.calendars);
      } catch (requestError) {
        if (!cancelled) setLoadError(requestError.response?.data?.msg || 'No se pudieron cargar los calendarios.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [search, sourceClient]);

  const link = async (event) => {
    event.preventDefault();
    if (!source || !title.trim()) return;
    setSaveError('');
    setSaving(true);
    try {
      await calendarApi.post('/calendars/link', { sourceId: source._id, cliente: client, titleStore: title });
      onLinked();
    } catch (requestError) {
      setSaveError(requestError.response?.data?.msg || 'No se pudo reutilizar el calendario.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={link}>
        <DialogTitle>Reutilizar calendario para {client}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="info">Las reglas se comparten entre clientes. El nombre que elijas se usará en las exportaciones de este cliente.</Alert>
            {loadError && <Alert severity="error">{loadError}</Alert>}
            <TextField select label="Cliente de origen" value={sourceClient} disabled={saving || !clients.length} onChange={(event) => {
              setSourceClient(event.target.value);
              setSource(null);
              setOptions([]);
              setSearch('');
              setTitle('');
              setSaveError('');
            }}>
              {clients.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </TextField>
            <Autocomplete
              options={options}
              value={source}
              loading={loading}
              loadingText="Buscando…"
              noOptionsText="No se encontraron calendarios."
              disabled={saving || !sourceClient}
              filterOptions={(results) => results}
              getOptionLabel={(calendar) => calendar.titleStore}
              isOptionEqualToValue={(option, value) => option._id === value._id}
              getOptionDisabled={(calendar) => configurationIds.has(calendar.configurationId)}
              onInputChange={(_event, value, reason) => {
                if (reason === 'input' || reason === 'clear') setSearch(value);
              }}
              onChange={(_event, calendar) => {
                setSource(calendar);
                setTitle(calendar?.titleStore || '');
                setSaveError('');
              }}
              renderInput={(params) => <TextField {...params} label="Calendario de origen" placeholder="Buscá por nombre" />}
            />
            <TextField required label="Nombre para este cliente" value={title} inputProps={{ maxLength: 200 }}
              disabled={saving || !source} onChange={(event) => setTitle(event.target.value)} />
            {saveError && <Alert severity="error">{saveError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={saving || !source || !title.trim()}>Reutilizar calendario</Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
};
