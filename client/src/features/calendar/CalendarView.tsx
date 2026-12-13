/* ==================================================================
   Stellar · Kalender-Plugin
   Monatsansicht mit Terminen aus abonnierten Kalendern (iCal) und
   fälligen Aufgaben (wenn das Projekte-Plugin an ist). Rechts die
   Details des gewählten Tags.
   ================================================================== */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { CalendarEvent, CalendarRange, CalendarSource, Project, Task } from '../../../../shared/types';
import { calendarApi } from '../../api/pluginsApi';
import { projectsApi } from '../../api/projectsApi';
import { Icon } from '../../components/ui/Icon';
import { addDays, parseIsoDate, toIsoDate, todayIsoDate } from '../../lib/dates';
import { usePlugins } from '../../plugins/PluginsContext';
import { PriorityBadge } from '../projects/TaskMeta';
import { CalendarSourcesDialog } from './CalendarSourcesDialog';
import { compareEvents, eventTimeLabel, eventTouchesDay } from './calendarFormat';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MAX_ITEMS_PER_CELL = 3;

/** Erster Tag des Monats als JJJJ-MM-01 */
const monthOf = (isoDate: string) => `${isoDate.slice(0, 7)}-01`;

function shiftMonth(monthStart: string, months: number): string {
    const date = parseIsoDate(monthStart);
    date.setMonth(date.getMonth() + months, 1);
    return toIsoDate(date);
}

/** 42 Tage (6 Wochen, Montag zuerst), die das Monatsraster zeigt */
function gridDays(monthStart: string): string[] {
    const first = parseIsoDate(monthStart);
    const offset = (first.getDay() + 6) % 7; // Montag = 0
    const start = addDays(monthStart, -offset);
    return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function CalendarView() {
    const today = todayIsoDate();
    const [month, setMonth] = useState(() => monthOf(today));
    const [selectedDay, setSelectedDay] = useState(today);
    const [sources, setSources] = useState<CalendarSource[] | null>(null);
    const [range, setRange] = useState<CalendarRange | null>(null);
    const [projects, setProjects] = useState<Map<number, Project>>(new Map());
    const [isManaging, setIsManaging] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    const projectsOn = usePlugins().isEnabled('projects');

    const days = useMemo(() => gridDays(month), [month]);

    useEffect(() => {
        document.title = 'Kalender · Stellar';
        calendarApi.sources().then(setSources).catch(console.error);
    }, []);

    useEffect(() => {
        if (!projectsOn) return;
        projectsApi
            .listProjects()
            .then(list => setProjects(new Map(list.map(project => [project.id, project]))))
            .catch(console.error);
    }, [projectsOn]);

    useEffect(() => {
        let cancelled = false;
        calendarApi
            .range(days[0]!, days[days.length - 1]!)
            .then(result => !cancelled && setRange(result))
            .catch(console.error);
        return () => {
            cancelled = true;
        };
    }, [days, reloadKey]);

    const sourceById = useMemo(() => new Map((sources ?? []).map(source => [source.id, source])), [sources]);

    const itemsOfDay = useCallback(
        (isoDate: string) => ({
            events: (range?.events ?? []).filter(event => eventTouchesDay(event, isoDate)).sort(compareEvents),
            tasks: (range?.tasks ?? []).filter(task => task.dueDate === isoDate),
        }),
        [range],
    );

    const changeSources = (next: CalendarSource[]) => {
        setSources(next);
        setReloadKey(key => key + 1);
    };

    const goTo = (isoDate: string) => {
        setSelectedDay(isoDate);
        setMonth(monthOf(isoDate));
    };

    const monthLabel = parseIsoDate(month).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const selected = itemsOfDay(selectedDay);
    const failing = (range?.errors ?? []).map(error => `${sourceById.get(error.calendarId)?.name ?? 'Kalender'}: ${error.message}`);

    return (
        <section className="content-wide calendar-view">
            <header className="view-header calendar-header">
                <div>
                    <h1 className="view-title">Kalender</h1>
                    <p className="view-subtitle">{monthLabel}</p>
                </div>
                <div className="calendar-toolbar">
                    <button className="icon-button" title="Vorheriger Monat" onClick={() => setMonth(current => shiftMonth(current, -1))}>
                        <Icon name="chevronLeft" />
                    </button>
                    <button className="button button-small" onClick={() => goTo(today)}>
                        Heute
                    </button>
                    <button className="icon-button" title="Nächster Monat" onClick={() => setMonth(current => shiftMonth(current, 1))}>
                        <Icon name="chevronRight" />
                    </button>
                    <button className="button" onClick={() => setIsManaging(true)}>
                        <Icon name="settings" size={16} /> Kalender verwalten
                    </button>
                </div>
            </header>

            {sources && sources.length > 0 && (
                <div className="calendar-legend">
                    {sources.map(source => (
                        <span key={source.id} className={`calendar-legend-item color-${source.color} ${source.visible ? '' : 'is-hidden'}`}>
                            <span className="calendar-legend-dot" /> {source.name}
                        </span>
                    ))}
                    {projectsOn && (
                        <span className="calendar-legend-item">
                            <span className="calendar-legend-task">☐</span> Fällige Aufgaben
                        </span>
                    )}
                </div>
            )}

            {failing.length > 0 && (
                <div className="banner banner-warning">
                    <span>Nicht abrufbar – {failing.join(' · ')}</span>
                </div>
            )}

            {sources && sources.length === 0 && (
                <div className="banner calendar-empty">
                    <span>
                        Noch kein Kalender verbunden. Abonniere deinen Google-, iCloud-, Outlook- oder Nextcloud-Kalender über seine iCal-Adresse
                        {projectsOn ? ' – fällige Aufgaben siehst du schon jetzt.' : '.'}
                    </span>
                    <button className="button button-small button-primary" onClick={() => setIsManaging(true)}>
                        Kalender hinzufügen
                    </button>
                </div>
            )}

            <div className="calendar-layout">
                <div className="calendar-month" role="grid" aria-label={monthLabel}>
                    {WEEKDAYS.map(day => (
                        <div key={day} className="calendar-weekday" role="columnheader">
                            {day}
                        </div>
                    ))}
                    {days.map(isoDate => {
                        const { events, tasks } = itemsOfDay(isoDate);
                        const items = [
                            ...events.map(event => ({ key: event.id, node: <EventChip event={event} source={sourceById.get(event.calendarId)} day={isoDate} /> })),
                            ...tasks.map(task => ({ key: `task-${task.id}`, node: <TaskChip task={task} project={projects.get(task.projectId)} /> })),
                        ];
                        const hidden = items.length - MAX_ITEMS_PER_CELL;
                        const classes = [
                            'calendar-day',
                            isoDate.slice(0, 7) !== month.slice(0, 7) ? 'is-other-month' : '',
                            isoDate === today ? 'is-today' : '',
                            isoDate === selectedDay ? 'is-selected' : '',
                            items.length > 0 ? 'has-items' : '',
                        ];
                        return (
                            <button key={isoDate} role="gridcell" className={classes.join(' ')} onClick={() => setSelectedDay(isoDate)}>
                                <span className="calendar-day-number">{parseIsoDate(isoDate).getDate()}</span>
                                <span className="calendar-day-items">
                                    {items.slice(0, hidden > 0 ? MAX_ITEMS_PER_CELL - 1 : MAX_ITEMS_PER_CELL).map(item => (
                                        <span key={item.key}>{item.node}</span>
                                    ))}
                                    {hidden > 0 && <span className="calendar-more">+{hidden + 1} weitere</span>}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <aside className="card calendar-day-panel">
                    <h2 className="card-title">
                        {parseIsoDate(selectedDay).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </h2>
                    {selected.events.length === 0 && selected.tasks.length === 0 && <p className="muted">Keine Termine.</p>}
                    {selected.events.map(event => {
                        const source = sourceById.get(event.calendarId);
                        return (
                            <div key={event.id} className={`calendar-event color-${source?.color ?? 'gray'}`}>
                                <div className="calendar-event-time">{eventTimeLabel(event, selectedDay)}</div>
                                <div className="calendar-event-title">{event.title}</div>
                                {event.location && <div className="calendar-event-meta">📍 {event.location}</div>}
                                {event.description && <div className="calendar-event-description">{event.description}</div>}
                                {source && <div className="calendar-event-meta">{source.name}</div>}
                            </div>
                        );
                    })}
                    {selected.tasks.length > 0 && <h3 className="calendar-panel-subtitle">Fällige Aufgaben</h3>}
                    {selected.tasks.map(task => {
                        const project = projects.get(task.projectId);
                        return (
                            <Link
                                key={task.id}
                                to={`/projects/${task.projectId}?task=${task.id}`}
                                className={`calendar-task ${task.status === 'done' ? 'is-done' : ''}`}
                            >
                                <span>{task.status === 'done' ? '☑' : '☐'}</span>
                                <PriorityBadge priority={task.priority} />
                                <span className="calendar-task-title">{task.title}</span>
                                {project && (
                                    <span className="muted">
                                        {project.icon ?? '📁'} {project.name}
                                    </span>
                                )}
                            </Link>
                        );
                    })}
                </aside>
            </div>

            {isManaging && sources && (
                <CalendarSourcesDialog sources={sources} onSourcesChange={changeSources} onClose={() => setIsManaging(false)} />
            )}
        </section>
    );
}

function EventChip({ event, source, day }: { event: CalendarEvent; source?: CalendarSource; day: string }) {
    const time = event.allDay ? '' : eventTimeLabel(event, day).replace(/ – .*/, '');
    return (
        <span className={`calendar-chip color-${source?.color ?? 'gray'} ${event.allDay ? 'is-all-day' : ''}`} title={event.title}>
            {time && time !== 'ganztägig' && <span className="calendar-chip-time">{time.replace(/^(ab|bis) /, '')}</span>}
            {event.title}
        </span>
    );
}

function TaskChip({ task, project }: { task: Task; project?: Project }) {
    return (
        <span className={`calendar-chip is-task color-${project?.color ?? 'gray'} ${task.status === 'done' ? 'is-done' : ''}`} title={task.title}>
            {task.status === 'done' ? '☑' : '☐'} {task.title}
        </span>
    );
}
