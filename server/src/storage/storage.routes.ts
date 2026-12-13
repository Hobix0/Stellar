/* ==================================================================
   Stellar · HTTP-Routen für Dateien und Speicherordner
   POST /api/files                 Datei hochladen (Rohdaten, Name im Header X-File-Name)
   GET  /api/files/:id/:name?      Datei anzeigen
   GET  /api/storage               Zustand des Speicherordners
   POST /api/storage/sync          Markdown-Dateien sofort neu schreiben
   GET  /api/storage/folders       Unterordner auflisten (Ordnerauswahl)
   POST /api/storage/folders       Neuen Ordner anlegen
   ================================================================== */

import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, HttpError, notFound } from '../http/errors';
import { parseId } from '../http/validation';
import { findFile, openFile, saveUpload } from './files.service';
import { syncNow } from './markdownMirror';
import { createFolder, getStorageStatus, listFolders } from './storage.service';

const createFolderSchema = z.object({ parent: z.string().min(1).max(1000), name: z.string().min(1).max(200) });

/** Dateiname für Content-Disposition (Umlaute nach RFC 5987) */
function contentDisposition(name: string): string {
    const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export function createStorageRouter(): Router {
    const router = Router();

    router.post('/files', asyncHandler(async (req, res) => {
        const header = req.header('x-file-name');
        if (!header) throw new HttpError(400, 'Dateiname fehlt (Header X-File-Name)');
        let name: string;
        try {
            name = decodeURIComponent(header);
        } catch {
            throw new HttpError(400, 'Ungültiger Dateiname');
        }
        const stored = await saveUpload(req, name);
        res.status(201).json(stored);
    }));

    router.get(['/files/:fileId', '/files/:fileId/:name'], asyncHandler(async (req, res) => {
        const file = await findFile(parseId(req.params.fileId, 'Datei-ID'));
        if (!file) throw notFound('Datei');
        const opened = await openFile(file.storedName);
        if (!opened) throw new HttpError(404, 'Datei fehlt im Speicherordner');
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Content-Length', String(opened.size));
        res.setHeader('Content-Disposition', contentDisposition(file.name));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        opened.stream.on('error', () => res.destroy());
        opened.stream.pipe(res);
    }));

    router.get('/storage', asyncHandler(async (_req, res) => {
        res.json(await getStorageStatus());
    }));

    router.post('/storage/sync', asyncHandler(async (_req, res) => {
        try {
            await syncNow();
        } catch (error) {
            throw new HttpError(500, (error as Error).message);
        }
        res.json(await getStorageStatus());
    }));

    router.get('/storage/folders', asyncHandler(async (req, res) => {
        const requested = typeof req.query.path === 'string' ? req.query.path.slice(0, 1000) : undefined;
        res.json(await listFolders(requested));
    }));

    router.post('/storage/folders', asyncHandler(async (req, res) => {
        const input = createFolderSchema.parse(req.body);
        res.status(201).json(await createFolder(input.parent, input.name));
    }));

    return router;
}
