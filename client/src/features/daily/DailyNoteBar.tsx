/* ==================================================================
   Stellar · Leiste über einer Tagesnotiz
   Vor/zurück, „Heute“, Kalender, die an diesem Tag fälligen Aufgaben
   (Projekte-Plugin) und Termine (Kalender-Plugin).
   ================================================================== */

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CalendarEvent, Task } from '../../../../shared/types';
import { calendarApi } from '../../api/pluginsApi';
import { projectsApi } from '../../api/projectsApi';
import { Icon } from '../../components/ui/Icon';
import { anchorBelow, Popover, type PopoverAnchor } from '../../components/ui/Popover';
import { addDays, todayIsoDate } from '../../lib/dates';
import { usePlugins } from '../../plugins/PluginsContext';
import { compareEvents, eventTimeLabel } from '../calendar/calendarFormat';
import { DueBadge, PriorityBadge } from '../projects/TaskMeta';
import { MiniCalendar } from './MiniCalendar';

export function DailyNoteBar({ date }: { date: string }) {
    const navigate = useNavigate();
    const [calendarAnchor, setCalendarAnchor] = useState<PopoverAnchor | null>(null);
    const [dueTasks, setDueTasks] = useState<Task[]>([]);
    const [events, setEvents] = useState<CalendarEvent[]>([]);
    const isToday = date === todayIsoDate();
    const { isEnabled } = usePlugins();
    const projectsOn = isEnabled('projects');
    const calendarOn = isEnabled('calendar');

    useEffect(() => {
        if (!projectsOn) return setDueTasks([]);
        projectsApi.listOpenTasksDueOn(date).then(setDueTasks).catch(console.error);
    }, [date, projectsOn]);

    useEffect(() => {
        if (!calendarOn) return setEvents([]);
        calendarApi
            .range(date, date)
            .then(range => setEvents([...range.events].sort(compareEvents)))
            .catch(console.error);
    }, [date, calendarOn]);

    const openDate = (isoDate: string) => {
        setCalendarAnchor(null);
        navigate(`/daily/${isoDate}`);
    };

    return (
        <div className="daily-bar">
            <div className="daily-bar-nav">
                <span className="daily-bar-label">Tagesnotiz</span>
                <button className="icon-button icon-button-small" title="Vorheriger Tag" onClick={() => openDate(addDays(date, -1))}>
                    <Icon name="chevronLeft" size={15} />
                </button>
                <button className="button button-small button-ghost" disabled={isToday} onClick={() => openDate(todayIsoDate())}>
                    Heute
                </button>
                <button className="icon-button icon-button-small" title="Nächster Tag" onClick={() => openDate(addDays(date, 1))}>
                    <Icon name="chevronRight" size={15} />
                </button>
                <button className="icon-button icon-button-small" title="Kalender" onClick={event => setCalendarAnchor(anchorBelow(event.currentTarget))}>
                    <Icon name="calendar" size={15} />
                </button>
            </div>

            {dueTasks.length > 0 && (
                <div className="daily-tasks">
                    <span className="daily-bar-label">{isToday ? 'Heute fällig' : 'An diesem Tag fällig'}</span>
                    {dueTasks.map(task => (
                        <Link key={task.id} to={`/projects/${task.projectId}?task=${task.id}`} className="daily-task">
                            <PriorityBadge priority={task.priority} />
                            <span>{task.title}</span>
                            <DueBadge task={task} />
                        </Link>
                    ))}
                </div>
            )}

            {events.length > 0 && (
                <div className="daily-tasks">
                    <span className="daily-bar-label">Termine</span>
                    {events.map(event => (
                        <Link key={event.id} to="/calendar" className="daily-task" title={event.location ?? undefined}>
                            <span className="muted">{eventTimeLabel(event, date)}</span>
                            <span>{event.title}</span>
                        </Link>
                    ))}
                </div>
            )}

            {calendarAnchor && (
                <Popover anchor={calendarAnchor} onClose={() => setCalendarAnchor(null)}>
                    <MiniCalendar selectedDate={date} onSelect={openDate} />
                </Popover>
            )}
        </div>
    );
}
