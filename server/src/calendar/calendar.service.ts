/* ==================================================================
   Stellar · Kalender-Plugin: Abos abrufen (mit Zwischenspeicher)
   und Termine für einen Zeitraum zusammenstellen.
   ================================================================== */

import type { CalendarEvent, CalendarRange, CalendarSource } from '../../../shared/types';
import { HttpError } from '../http/errors';
import { isPluginEnabled } from '../plugins/plugins.service';
import { listTasksDueBetween } from '../projects/tasks.repository';
import * as repository from './calendar.repository';
import { eventsInRange, looksLikeIcs, type DateRange } from './ics';

const CACHE_MINUTES = 10;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_ICS_BYTES = 15 * 1024 * 1024;

interface CacheEntry {
    url: string;
    fetchedAt: number;
    text: string;
}

const cache = new Map<number, CacheEntry>();

/** webcal:// ist nur ein anderes Schema für dieselbe https-Adresse */
export function normalizeCalendarUrl(raw: string): string {
    const trimmed = raw.trim().replace(/^webcals?:\/\//i, 'https://');
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new HttpError(400, 'Das ist keine gültige Adresse');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new HttpError(400, 'Kalender-Adresse muss mit https://, http:// oder webcal:// beginnen');
    }
    return url.toString();
}

async function download(url: string): Promise<string> {
    let response: Response;
    try {
        response = await fetch(url, {
            headers: { Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5', 'User-Agent': 'Stellar-Kalender' },
            redirect: 'follow',
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
    } catch (error) {
        const name = (error as Error).name;
        throw new Error(name === 'TimeoutError' ? 'Zeitüberschreitung beim Abruf' : 'Adresse nicht erreichbar');
    }
    if (!response.ok) {
        throw new Error(response.status === 401 || response.status === 403 ? 'Zugriff verweigert – ist die Adresse privat bzw. geheim?' : `Server antwortet mit Fehler ${response.status}`);
    }
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > MAX_ICS_BYTES) throw new Error('Kalenderdatei ist zu groß');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_ICS_BYTES) throw new Error('Kalenderdatei ist zu groß');
    const text = buffer.toString('utf8');
    if (!looksLikeIcs(text)) throw new Error('Unter der Adresse liegt keine iCal-Datei (.ics)');
    return text;
}

/** ICS-Text eines Kalenders – aus dem Zwischenspeicher oder frisch geladen */
async function icsFor(source: CalendarSource, force: boolean): Promise<string> {
    const cached = cache.get(source.id);
    if (!force && cached && cached.url === source.url && Date.now() - cached.fetchedAt < CACHE_MINUTES * 60_000) {
        return cached.text;
    }
    try {
        const text = await download(source.url);
        cache.set(source.id, { url: source.url, fetchedAt: Date.now(), text });
        await repository.recordFetch(source.id, null);
        return text;
    } catch (error) {
        const message = (error as Error).message;
        await repository.recordFetch(source.id, message);
        // Lieber alte Termine zeigen als gar keine
        if (cached && cached.url === source.url) return cached.text;
        throw new Error(message);
    }
}

/** Testet eine Adresse, bevor sie gespeichert wird */
export async function verifyCalendarUrl(url: string): Promise<void> {
    try {
        await download(url);
    } catch (error) {
        throw new HttpError(400, (error as Error).message);
    }
}

export function forgetCalendar(id: number): void {
    cache.delete(id);
}

export async function refreshCalendar(id: number): Promise<void> {
    const source = await repository.findSource(id);
    if (!source) return;
    try {
        await icsFor(source, true);
    } catch {
        // Fehler steht jetzt in last_error
    }
}

export async function loadRange(range: DateRange): Promise<CalendarRange> {
    const sources = (await repository.listSources()).filter(source => source.visible);
    const events: CalendarEvent[] = [];
    const errors: CalendarRange['errors'] = [];

    await Promise.all(
        sources.map(async source => {
            try {
                events.push(...eventsInRange(await icsFor(source, false), source.id, range));
            } catch (error) {
                errors.push({ calendarId: source.id, message: (error as Error).message });
            }
        }),
    );

    const tasks = isPluginEnabled('projects') ? await listTasksDueBetween(range.from, range.to) : [];
    events.sort((a, b) => a.start.localeCompare(b.start));
    return { events, tasks, errors };
}
