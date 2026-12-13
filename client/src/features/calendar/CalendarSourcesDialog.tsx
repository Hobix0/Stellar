/* ==================================================================
   Stellar · Kalender verwalten: abonnieren, umbenennen, Farbe,
   ein-/ausblenden, neu abrufen, entfernen.
   ================================================================== */

import { useState, type FormEvent } from 'react';
import type { CalendarSource, ColorName } from '../../../../shared/types';
import { calendarApi } from '../../api/pluginsApi';
import { ColorPicker } from '../../components/ui/ColorPicker';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { formatRelativeTime } from '../../lib/dates';

interface CalendarSourcesDialogProps {
    sources: CalendarSource[];
    onSourcesChange: (sources: CalendarSource[]) => void;
    onClose: () => void;
}

export function CalendarSourcesDialog({ sources, onSourcesChange, onClose }: CalendarSourcesDialogProps) {
    const [name, setName] = useState('');
    const [url, setUrl] = useState('');
    const [color, setColor] = useState<ColorName>('blue');
    const [isAdding, setIsAdding] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const replace = (updated: CalendarSource) => onSourcesChange(sources.map(source => (source.id === updated.id ? updated : source)));

    const add = async (event: FormEvent) => {
        event.preventDefault();
        if (!url.trim()) return;
        setIsAdding(true);
        setErrorMessage(null);
        try {
            const created = await calendarApi.addSource({ name: name.trim() || undefined, url: url.trim(), color });
            onSourcesChange([...sources, created]);
            setName('');
            setUrl('');
        } catch (error) {
            setErrorMessage((error as Error).message);
        } finally {
            setIsAdding(false);
        }
    };

    const update = async (source: CalendarSource, changes: Partial<CalendarSource>) => {
        replace({ ...source, ...changes });
        try {
            replace(await calendarApi.updateSource(source.id, changes));
        } catch (error) {
            replace(source);
            alert((error as Error).message);
        }
    };

    const refresh = async (source: CalendarSource) => {
        setBusyId(source.id);
        try {
            replace(await calendarApi.refreshSource(source.id));
        } finally {
            setBusyId(null);
        }
    };

    const remove = async (source: CalendarSource) => {
        if (!confirm(`Kalender „${source.name}“ entfernen? Die Termine im Originalkalender bleiben unberührt.`)) return;
        await calendarApi.deleteSource(source.id);
        onSourcesChange(sources.filter(entry => entry.id !== source.id));
    };

    return (
        <Modal title="Kalender verwalten" onClose={onClose} size="large">
            <div className="calendar-sources">
                {sources.length === 0 && <p className="muted">Noch kein Kalender abonniert.</p>}
                {sources.map(source => (
                    <div key={source.id} className={`calendar-source color-${source.color}`}>
                        <input
                            type="checkbox"
                            className="calendar-source-check"
                            title={source.visible ? 'Ausblenden' : 'Einblenden'}
                            checked={source.visible}
                            onChange={event => void update(source, { visible: event.target.checked })}
                        />
                        <div className="calendar-source-main">
                            <input
                                className="calendar-source-name"
                                defaultValue={source.name}
                                aria-label="Name"
                                onBlur={event => {
                                    const value = event.target.value.trim();
                                    if (value && value !== source.name) void update(source, { name: value });
                                }}
                                onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                            />
                            <span className="calendar-source-status">
                                {source.lastError ? (
                                    <span className="is-overdue">⚠ {source.lastError}</span>
                                ) : source.lastFetchedAt ? (
                                    `Aktualisiert ${formatRelativeTime(source.lastFetchedAt)}`
                                ) : (
                                    'Noch nicht abgerufen'
                                )}
                            </span>
                            <ColorPicker value={source.color} onChange={value => void update(source, { color: value })} />
                        </div>
                        <button className="icon-button" title="Jetzt neu abrufen" disabled={busyId === source.id} onClick={() => void refresh(source)}>
                            <Icon name="refresh" />
                        </button>
                        <button className="icon-button icon-button-danger" title="Entfernen" onClick={() => void remove(source)}>
                            <Icon name="trash" />
                        </button>
                    </div>
                ))}
            </div>

            <form className="form calendar-add" onSubmit={event => void add(event)}>
                <h3 className="card-title">Kalender abonnieren</h3>
                <div className="form-grid calendar-add-grid">
                    <label className="form-row">
                        <span className="form-label">Name</span>
                        <input className="input" placeholder="z. B. Privat" value={name} onChange={event => setName(event.target.value)} />
                    </label>
                    <label className="form-row">
                        <span className="form-label">iCal-Adresse (.ics oder webcal://)</span>
                        <input
                            className="input"
                            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
                            value={url}
                            onChange={event => setUrl(event.target.value)}
                            required
                        />
                    </label>
                </div>
                <div className="form-row">
                    <span className="form-label">Farbe</span>
                    <ColorPicker value={color} onChange={setColor} />
                </div>
                {errorMessage && <p className="form-error">{errorMessage}</p>}
                <div className="form-actions">
                    <button type="submit" className="button button-primary" disabled={isAdding || !url.trim()}>
                        {isAdding ? 'Prüfe Adresse …' : 'Abonnieren'}
                    </button>
                </div>
                <details className="calendar-help">
                    <summary>Wo finde ich die Adresse?</summary>
                    <ul>
                        <li>
                            <strong>Google Kalender:</strong> Einstellungen → Kalender auswählen → „Kalender integrieren“ → „Privatadresse im
                            iCal-Format“.
                        </li>
                        <li>
                            <strong>iCloud:</strong> Kalender-App → Kalender teilen → „Öffentlicher Kalender“ einschalten → Link kopieren (webcal://).
                        </li>
                        <li>
                            <strong>Outlook / Microsoft 365:</strong> Einstellungen → Kalender → Freigegebene Kalender → „Kalender veröffentlichen“ →
                            ICS-Link.
                        </li>
                        <li>
                            <strong>Nextcloud:</strong> Kalender → ⋯ beim Kalender → „Link teilen“ → „Abonnement-Link kopieren“.
                        </li>
                    </ul>
                    <p className="muted">
                        Die Termine werden nur gelesen und alle 10 Minuten neu abgerufen. Die Adresse ist wie ein Passwort – sie bleibt auf
                        deinem Server.
                    </p>
                </details>
            </form>
        </Modal>
    );
}
