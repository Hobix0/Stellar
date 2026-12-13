/* ==================================================================
   Stellar · Datenzugriff für abonnierte Kalender
   ================================================================== */

import type { CalendarSource, CalendarSourceInput, ColorName } from '../../../shared/types';
import { queryOne, queryRows } from '../db/pool';

interface SourceRow {
    id: number;
    name: string;
    url: string;
    color: string;
    visible: boolean;
    last_fetched_at: Date | null;
    last_error: string | null;
}

const toSource = (row: SourceRow): CalendarSource => ({
    id: row.id,
    name: row.name,
    url: row.url,
    color: row.color as ColorName,
    visible: row.visible,
    lastFetchedAt: row.last_fetched_at ? row.last_fetched_at.toISOString() : null,
    lastError: row.last_error,
});

export async function listSources(): Promise<CalendarSource[]> {
    const rows = await queryRows<SourceRow>('SELECT * FROM calendar_sources ORDER BY position, id');
    return rows.map(toSource);
}

export async function findSource(id: number): Promise<CalendarSource | null> {
    const row = await queryOne<SourceRow>('SELECT * FROM calendar_sources WHERE id = $1', [id]);
    return row ? toSource(row) : null;
}

export async function createSource(input: { name: string; url: string; color: ColorName }): Promise<CalendarSource> {
    const row = await queryOne<SourceRow>(
        `INSERT INTO calendar_sources (name, url, color, position)
         VALUES ($1, $2, $3, (SELECT coalesce(max(position), -1) + 1 FROM calendar_sources))
         RETURNING *`,
        [input.name, input.url, input.color],
    );
    return toSource(row!);
}

const COLUMNS: Record<keyof CalendarSourceInput, string> = { name: 'name', url: 'url', color: 'color', visible: 'visible' };

export async function updateSource(id: number, changes: CalendarSourceInput): Promise<CalendarSource | null> {
    const assignments: string[] = [];
    const params: unknown[] = [id];
    for (const [field, column] of Object.entries(COLUMNS) as [keyof CalendarSourceInput, string][]) {
        if (changes[field] === undefined) continue;
        params.push(changes[field]);
        assignments.push(`${column} = $${params.length}`);
    }
    // Neue Adresse → alter Abrufstatus gilt nicht mehr
    if (changes.url !== undefined) assignments.push('last_fetched_at = NULL', 'last_error = NULL');
    if (assignments.length > 0) await queryRows(`UPDATE calendar_sources SET ${assignments.join(', ')} WHERE id = $1`, params);
    return findSource(id);
}

export async function deleteSource(id: number): Promise<boolean> {
    const rows = await queryRows('DELETE FROM calendar_sources WHERE id = $1 RETURNING id', [id]);
    return rows.length > 0;
}

export async function recordFetch(id: number, error: string | null): Promise<void> {
    await queryRows(
        error === null
            ? 'UPDATE calendar_sources SET last_fetched_at = now(), last_error = NULL WHERE id = $1'
            : 'UPDATE calendar_sources SET last_error = $2 WHERE id = $1',
        error === null ? [id] : [id, error],
    );
}
