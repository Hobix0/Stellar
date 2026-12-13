/* ==================================================================
   Stellar · iCal-Dateien (ICS) lesen und Termine eines Zeitraums
   berechnen – inklusive Serienterminen (RRULE) und Ausnahmen.
   ================================================================== */

import ICAL from 'ical.js';
import type { CalendarEvent } from '../../../shared/types';

const MAX_OCCURRENCES_PER_SERIES = 20_000;
const MAX_DESCRIPTION_LENGTH = 2_000;

export interface DateRange {
    /** Erster Tag (JJJJ-MM-TT, einschließlich) */
    from: string;
    /** Letzter Tag (JJJJ-MM-TT, einschließlich) */
    to: string;
}

const pad = (value: number) => String(value).padStart(2, '0');
const timeToIsoDate = (time: ICAL.Time) => `${time.year}-${pad(time.month)}-${pad(time.day)}`;

/** Lokaler Tagesbeginn in der Zeitzone des Servers (TZ = Einstellung „Zeitzone“) */
const startOfLocalDay = (isoDate: string) => new Date(`${isoDate}T00:00:00`).getTime();

function addDaysIso(isoDate: string, days: number): string {
    const date = new Date(`${isoDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** Prüft grob, ob der Text eine iCal-Datei ist */
export const looksLikeIcs = (text: string) => /BEGIN:VCALENDAR/i.test(text.slice(0, 2_000));

/**
 * Liefert alle Termine, die den Zeitraum berühren.
 * Wirft bei kaputten Dateien einen Fehler mit verständlicher Meldung.
 */
export function eventsInRange(icsText: string, calendarId: number, range: DateRange): CalendarEvent[] {
    let root: ICAL.Component;
    try {
        root = new ICAL.Component(ICAL.parse(icsText));
    } catch {
        throw new Error('Die Kalenderdatei ließ sich nicht lesen');
    }

    // Zeitzonen aus der Datei bekannt machen, sonst werden Uhrzeiten falsch umgerechnet
    for (const zone of root.getAllSubcomponents('vtimezone')) {
        try {
            ICAL.TimezoneService.register(new ICAL.Timezone(zone));
        } catch {
            // Fehlerhafte Zeitzone überspringen – dann gilt die Server-Zeitzone
        }
    }

    const rangeStart = startOfLocalDay(range.from);
    const rangeEnd = startOfLocalDay(addDaysIso(range.to, 1));
    const rangeEndTime = ICAL.Time.fromJSDate(new Date(rangeEnd), false);

    const components = root.getAllSubcomponents('vevent');
    const exceptions = new Map<string, ICAL.Component[]>();
    const masters: ICAL.Component[] = [];
    for (const component of components) {
        if (component.hasProperty('recurrence-id')) {
            const uid = String(component.getFirstPropertyValue('uid') ?? '');
            exceptions.set(uid, [...(exceptions.get(uid) ?? []), component]);
        } else {
            masters.push(component);
        }
    }

    const result: CalendarEvent[] = [];

    const push = (event: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null, occurrenceKey: string) => {
        if (String(event.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
        const allDay = start.isDate;
        let startValue: string;
        let endValue: string;
        let startMs: number;
        let endMs: number;
        if (allDay) {
            startValue = timeToIsoDate(start);
            // DTEND ist bei ganztägigen Terminen der Tag danach (exklusiv)
            endValue = end && end.compare(start) > 0 ? addDaysIso(timeToIsoDate(end), -1) : startValue;
            startMs = startOfLocalDay(startValue);
            endMs = startOfLocalDay(addDaysIso(endValue, 1));
        } else {
            const startDate = start.toJSDate();
            const endDate = end ? end.toJSDate() : startDate;
            startValue = startDate.toISOString();
            endValue = endDate.toISOString();
            startMs = startDate.getTime();
            // Termine ohne Dauer trotzdem im Zeitraum finden
            endMs = Math.max(endDate.getTime(), startMs + 1);
        }
        if (startMs >= rangeEnd || endMs <= rangeStart) return;

        const description = event.description ? String(event.description).slice(0, MAX_DESCRIPTION_LENGTH) : null;
        result.push({
            id: `${calendarId}:${event.uid || 'termin'}:${occurrenceKey}`,
            calendarId,
            title: event.summary ? String(event.summary) : '(Ohne Titel)',
            start: startValue,
            end: endValue,
            allDay,
            location: event.location ? String(event.location) : null,
            description,
        });
    };

    for (const component of masters) {
        let event: ICAL.Event;
        try {
            event = new ICAL.Event(component);
            if (!event.startDate) continue;
            for (const exception of exceptions.get(event.uid) ?? []) event.relateException(exception);
        } catch {
            continue;
        }

        if (!event.isRecurring()) {
            push(event, event.startDate, event.endDate ?? null, event.startDate.toString());
            continue;
        }

        try {
            const iterator = event.iterator();
            for (let count = 0; count < MAX_OCCURRENCES_PER_SERIES; count++) {
                const next = iterator.next();
                if (!next || next.compare(rangeEndTime) >= 0) break;
                const details = event.getOccurrenceDetails(next);
                push(details.item, details.startDate, details.endDate, next.toString());
            }
        } catch {
            // Unverständliche Serienregel: wenigstens den ersten Termin zeigen
            push(event, event.startDate, event.endDate ?? null, event.startDate.toString());
        }
    }

    // Ausnahmen ohne passende Serie (z. B. verschobene Einzeltermine) einzeln aufnehmen
    const masterUids = new Set(masters.map(component => String(component.getFirstPropertyValue('uid') ?? '')));
    for (const [uid, list] of exceptions) {
        if (masterUids.has(uid)) continue;
        for (const component of list) {
            const event = new ICAL.Event(component);
            if (event.startDate) push(event, event.startDate, event.endDate ?? null, event.startDate.toString());
        }
    }

    return result.sort((a, b) => a.start.localeCompare(b.start));
}
