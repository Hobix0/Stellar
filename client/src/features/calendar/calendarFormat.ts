/* ==================================================================
   Stellar · Helfer für Termine (Kalender-Plugin)
   Ganztägige Termine haben JJJJ-MM-TT als start/end (end einschließlich),
   alle anderen ISO-Zeitpunkte – angezeigt in der Zeitzone des Browsers.
   ================================================================== */

import type { CalendarEvent } from '../../../../shared/types';
import { toIsoDate } from '../../lib/dates';

/** Erster und letzter Tag (JJJJ-MM-TT, lokal), den ein Termin berührt */
export function eventDaySpan(event: CalendarEvent): { first: string; last: string } {
    if (event.allDay) return { first: event.start, last: event.end };
    const start = new Date(event.start);
    const end = new Date(event.end);
    // Endet ein Termin genau um Mitternacht, gehört der Folgetag nicht mehr dazu
    const lastMoment = end.getTime() > start.getTime() ? new Date(end.getTime() - 1) : start;
    return { first: toIsoDate(start), last: toIsoDate(lastMoment) };
}

export function eventTouchesDay(event: CalendarEvent, isoDate: string): boolean {
    const { first, last } = eventDaySpan(event);
    return first <= isoDate && isoDate <= last;
}

const formatClock = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** „ganztägig“, „09:00 – 10:30“ bzw. für mehrtägige Termine am Folgetag „bis 12:00“ */
export function eventTimeLabel(event: CalendarEvent, onDay?: string): string {
    if (event.allDay) return 'ganztägig';
    const { first, last } = eventDaySpan(event);
    if (onDay && first !== last) {
        if (onDay === first) return `ab ${formatClock(event.start)}`;
        if (onDay === last) return `bis ${formatClock(event.end)}`;
        return 'ganztägig';
    }
    return event.start === event.end ? formatClock(event.start) : `${formatClock(event.start)} – ${formatClock(event.end)}`;
}

/** Sortierung innerhalb eines Tages: ganztägige zuerst, dann nach Uhrzeit */
export function compareEvents(a: CalendarEvent, b: CalendarEvent): number {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.start.localeCompare(b.start);
}
