/* ==================================================================
   Stellar · Hochgeladene Dateien (Fotos und PDFs)
   Die Dateien liegen unter <Speicherordner>/Anhänge/ mit ihrem
   ursprünglichen Namen (bei Gleichstand mit „(2)“, „(3)“ …).
   Erlaubt sind nur Bilder und PDFs; der Inhalt wird anhand der ersten
   Bytes geprüft, nicht nur an der Endung.
   HEIC/HEIF-Fotos (iPhone) werden beim Hochladen in JPG umgewandelt,
   weil nur Safari sie anzeigen kann.
   ================================================================== */

import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import convertHeic from 'heic-convert';
import type { StoredFile } from '../../../shared/types';
import { queryOne, queryRows } from '../db/pool';
import { HttpError } from '../http/errors';
import { safeFileName } from './markdownMirror';
import { attachmentsDir, pathExists } from './storageDir';

/** Größte erlaubte Datei */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

/** Erlaubte Endungen und ihr Inhaltstyp */
const MIME_BY_EXTENSION: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
    pdf: 'application/pdf',
};

export const ACCEPTED_EXTENSIONS = Object.keys(MIME_BY_EXTENSION);

interface FileRow {
    id: number;
    stored_name: string;
    original_name: string;
    mime_type: string;
    size_bytes: string | number;
}

export function toStoredFile(row: FileRow): StoredFile {
    return {
        id: row.id,
        name: row.original_name,
        mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes),
        url: `/api/files/${row.id}/${encodeURIComponent(row.original_name)}`,
    };
}

/** Prüft anhand der ersten Bytes, ob der Inhalt zum Typ passt */
function matchesSignature(mimeType: string, head: Buffer): boolean {
    const ascii = (start: number, end: number) => head.subarray(start, end).toString('latin1');
    switch (mimeType) {
        case 'image/jpeg':
            return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
        case 'image/png':
            return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        case 'image/gif':
            return ascii(0, 4) === 'GIF8';
        case 'image/webp':
            return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
        case 'image/avif':
        case 'image/heic':
        case 'image/heif':
            return ascii(4, 8) === 'ftyp';
        case 'application/pdf':
            return ascii(0, 5) === '%PDF-';
        default:
            return false;
    }
}

const HEIC_TYPES = new Set(['image/heic', 'image/heif']);
const JPEG_QUALITY = 0.9;

/** Wandelt ein HEIC/HEIF-Foto an Ort und Stelle in JPG um; liefert die neue Größe */
async function convertHeicToJpeg(filePath: string): Promise<number> {
    try {
        const jpeg = await convertHeic({ buffer: await fs.readFile(filePath), format: 'JPEG', quality: JPEG_QUALITY });
        await fs.writeFile(filePath, jpeg);
        return jpeg.byteLength;
    } catch (error) {
        throw new HttpError(415, `HEIC-Foto konnte nicht in JPG umgewandelt werden: ${(error as Error).message}`);
    }
}

/** Freier Dateiname im Anhänge-Ordner: „Foto.jpg“, sonst „Foto (2).jpg“ … */
async function findFreeName(dir: string, baseName: string, extension: string): Promise<string> {
    for (let counter = 1; counter < 10_000; counter++) {
        const candidate = counter === 1 ? `${baseName}.${extension}` : `${baseName} (${counter}).${extension}`;
        const taken = await queryOne('SELECT 1 FROM files WHERE lower(stored_name) = lower($1)', [candidate]);
        if (!taken && !(await pathExists(path.join(dir, candidate)))) return candidate;
    }
    return `${baseName}-${randomBytes(4).toString('hex')}.${extension}`;
}

/** Schreibt den Datenstrom in eine Datei und bricht ab, wenn er zu groß wird */
function streamToFile(source: Readable, target: string): Promise<number> {
    return new Promise((resolve, reject) => {
        let size = 0;
        let failed = false;
        const output = createWriteStream(target, { flags: 'wx' });
        const fail = (error: Error) => {
            if (failed) return;
            failed = true;
            source.unpipe(output);
            output.destroy();
            source.resume(); // Rest der Anfrage verwerfen
            reject(error);
        };
        source.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_UPLOAD_BYTES) fail(new HttpError(413, `Datei ist größer als ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`));
        });
        source.on('error', fail);
        source.on('aborted', () => fail(new HttpError(400, 'Hochladen abgebrochen')));
        output.on('error', fail);
        output.on('finish', () => !failed && resolve(size));
        source.pipe(output);
    });
}

/** Speichert eine hochgeladene Datei im Anhänge-Ordner und trägt sie in die Datenbank ein */
export async function saveUpload(source: Readable, originalName: string): Promise<StoredFile> {
    const extension = path.extname(originalName).slice(1).toLowerCase();
    const mimeType = MIME_BY_EXTENSION[extension];
    if (!mimeType) throw new HttpError(415, 'Nur Fotos (JPG, PNG, GIF, WebP, HEIC, AVIF) und PDF-Dokumente sind erlaubt');

    const dir = attachmentsDir();
    try {
        await fs.mkdir(dir, { recursive: true });
    } catch {
        throw new HttpError(500, `Speicherordner ${dir} ist nicht beschreibbar – bitte in den Einstellungen prüfen`);
    }

    const temporary = path.join(dir, `.upload-${randomBytes(8).toString('hex')}`);
    try {
        const size = await streamToFile(source, temporary);
        if (size === 0) throw new HttpError(400, 'Die Datei ist leer');

        const handle = await fs.open(temporary, 'r');
        const head = Buffer.alloc(16);
        await handle.read(head, 0, 16, 0);
        await handle.close();
        if (!matchesSignature(mimeType, head)) throw new HttpError(415, 'Der Inhalt passt nicht zur Dateiendung');

        const originalBase = path.basename(originalName, path.extname(originalName));
        let finalSize = size;
        let finalMime = mimeType;
        let finalExtension = extension === 'jpeg' ? 'jpg' : extension;
        let finalOriginalName = originalName;
        if (HEIC_TYPES.has(mimeType)) {
            finalSize = await convertHeicToJpeg(temporary);
            finalMime = 'image/jpeg';
            finalExtension = 'jpg';
            finalOriginalName = `${originalBase}.jpg`;
        }

        const baseName = safeFileName(originalBase, 'Datei');
        const storedName = await findFreeName(dir, baseName, finalExtension);
        await fs.rename(temporary, path.join(dir, storedName));

        const row = await queryOne<FileRow>(
            `INSERT INTO files (stored_name, original_name, mime_type, size_bytes)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [storedName, finalOriginalName.slice(0, 255), finalMime, finalSize],
        );
        return toStoredFile(row!);
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

export async function findFile(fileId: number): Promise<(StoredFile & { storedName: string }) | null> {
    const row = await queryOne<FileRow>('SELECT * FROM files WHERE id = $1', [fileId]);
    return row ? { ...toStoredFile(row), storedName: row.stored_name } : null;
}

/** Datenstrom einer gespeicherten Datei (oder null, wenn sie im Ordner fehlt) */
export async function openFile(storedName: string): Promise<{ stream: Readable; size: number } | null> {
    const filePath = path.join(attachmentsDir(), storedName);
    try {
        const stat = await fs.stat(filePath);
        return { stream: createReadStream(filePath), size: stat.size };
    } catch {
        return null;
    }
}

export async function countFiles(): Promise<number> {
    const row = await queryOne<{ count: string }>('SELECT count(*) AS count FROM files');
    return Number(row?.count ?? 0);
}

export async function listStoredNames(): Promise<string[]> {
    const rows = await queryRows<{ stored_name: string }>('SELECT stored_name FROM files');
    return rows.map(row => row.stored_name);
}

/**
 * Löscht Dateien, die auf keiner Seite (auch nicht im Papierkorb) mehr vorkommen
 * und auch nicht Titelbild eines Projekts oder einer Aufgabe sind.
 * Frisch hochgeladene bleiben einen Tag verschont – die Seite speichert verzögert.
 */
export async function purgeUnusedFiles(): Promise<number> {
    const rows = await queryRows<{ id: number; stored_name: string }>(
        `DELETE FROM files f
         WHERE f.created_at < now() - interval '1 day'
           AND NOT EXISTS (
               SELECT 1 FROM pages p, jsonb_array_elements(p.blocks) AS block
               WHERE block->>'fileId' = f.id::text
           )
           AND NOT EXISTS (SELECT 1 FROM projects WHERE cover_file_id = f.id)
           AND NOT EXISTS (SELECT 1 FROM project_tasks WHERE cover_file_id = f.id)
         RETURNING id, stored_name`,
    );
    const dir = attachmentsDir();
    for (const row of rows) await fs.rm(path.join(dir, row.stored_name), { force: true });
    return rows.length;
}
