/* ==================================================================
   Stellar · HTTP-Routen des Kalender-Plugins
   GET    /calendar/sources               abonnierte Kalender
   POST   /calendar/sources               Kalender abonnieren (Adresse wird getestet)
   PATCH  /calendar/sources/:id           umbenennen, Farbe, ein-/ausblenden
   DELETE /calendar/sources/:id
   POST   /calendar/sources/:id/refresh   sofort neu abrufen
   GET    /calendar/events?from=…&to=…    Termine und fällige Aufgaben
   ================================================================== */

import { Router } from 'express';
import { z } from 'zod';
import { COLOR_NAMES } from '../../../shared/types';
import { asyncHandler, HttpError, notFound } from '../http/errors';
import { isoDateSchema, parseId } from '../http/validation';
import * as repository from './calendar.repository';
import { forgetCalendar, loadRange, normalizeCalendarUrl, refreshCalendar, verifyCalendarUrl } from './calendar.service';

const MAX_RANGE_DAYS = 400;

const sourceSchema = z.object({
    name: z.string().trim().min(1, 'Name fehlt').max(100).optional(),
    url: z.string().trim().min(1, 'Adresse fehlt').max(2000).optional(),
    color: z.enum(COLOR_NAMES).optional(),
    visible: z.boolean().optional(),
});

const rangeSchema = z.object({ from: isoDateSchema, to: isoDateSchema });

export function createCalendarRouter(): Router {
    const router = Router();

    router.get('/calendar/sources', asyncHandler(async (_req, res) => {
        res.json(await repository.listSources());
    }));

    router.post('/calendar/sources', asyncHandler(async (req, res) => {
        const input = sourceSchema.required({ url: true }).parse(req.body);
        const url = normalizeCalendarUrl(input.url);
        await verifyCalendarUrl(url);
        const source = await repository.createSource({
            name: input.name ?? new URL(url).hostname,
            url,
            color: input.color ?? 'blue',
        });
        await refreshCalendar(source.id);
        res.status(201).json(await repository.findSource(source.id));
    }));

    router.patch('/calendar/sources/:sourceId', asyncHandler(async (req, res) => {
        const id = parseId(req.params.sourceId, 'Kalender-ID');
        const input = sourceSchema.parse(req.body);
        if (input.url !== undefined) {
            input.url = normalizeCalendarUrl(input.url);
            await verifyCalendarUrl(input.url);
            forgetCalendar(id);
        }
        const source = await repository.updateSource(id, input);
        if (!source) throw notFound('Kalender');
        res.json(source);
    }));

    router.delete('/calendar/sources/:sourceId', asyncHandler(async (req, res) => {
        const id = parseId(req.params.sourceId, 'Kalender-ID');
        if (!(await repository.deleteSource(id))) throw notFound('Kalender');
        forgetCalendar(id);
        res.json({ ok: true });
    }));

    router.post('/calendar/sources/:sourceId/refresh', asyncHandler(async (req, res) => {
        const id = parseId(req.params.sourceId, 'Kalender-ID');
        if (!(await repository.findSource(id))) throw notFound('Kalender');
        await refreshCalendar(id);
        res.json(await repository.findSource(id));
    }));

    router.get('/calendar/events', asyncHandler(async (req, res) => {
        const range = rangeSchema.parse(req.query);
        const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
        if (days < 0) throw new HttpError(400, '„to“ liegt vor „from“');
        if (days > MAX_RANGE_DAYS) throw new HttpError(400, `Höchstens ${MAX_RANGE_DAYS} Tage auf einmal`);
        res.json(await loadRange(range));
    }));

    return router;
}
