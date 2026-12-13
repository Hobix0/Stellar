/* ==================================================================
   Stellar · Speicherordner
   Hier legt Stellar die Seiten als Markdown-Dateien ab und speichert
   hochgeladene Fotos und PDFs (Unterordner „Anhänge“).
   Der Ordner ist in den Einstellungen wählbar; ohne Angabe gilt der
   Standardordner (im Docker-Image /data, lokal ./data).
   ================================================================== */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getSettings } from '../settings/settings.service';

/** Standardordner, wenn in den Einstellungen nichts angegeben ist */
export const DEFAULT_STORAGE_DIR = path.resolve(process.env.STELLAR_DEFAULT_STORAGE_DIR || path.join(process.cwd(), 'data'));

/** Unterordner für Fotos und PDFs */
export const ATTACHMENTS_FOLDER = 'Anhänge';
/** Unterordner für Tagesnotizen */
export const DAILY_FOLDER = 'Tagesnotizen';
/** Versteckter Ordner mit Stellars Verwaltungsdaten (welche Dateien Stellar geschrieben hat) */
export const META_FOLDER = '.stellar';

/** Wandelt eine Einstellung in einen absoluten Pfad um ('' = Standardordner) */
export function resolveStorageDir(setting: string): string {
    return setting.trim() ? path.resolve(setting.trim()) : DEFAULT_STORAGE_DIR;
}

/** Der Ordner, der gerade benutzt wird */
export function currentStorageDir(): string {
    return resolveStorageDir(getSettings().storageDir);
}

export function attachmentsDir(storageDir = currentStorageDir()): string {
    return path.join(storageDir, ATTACHMENTS_FOLDER);
}

/**
 * Legt den Ordner bei Bedarf an und prüft, ob Stellar dort schreiben darf.
 * Liefert null, wenn alles passt, sonst eine verständliche Fehlermeldung.
 */
export async function checkWritable(dir: string): Promise<string | null> {
    try {
        await fs.mkdir(dir, { recursive: true });
        const probe = path.join(dir, `.stellar-test-${randomBytes(4).toString('hex')}`);
        await fs.writeFile(probe, 'ok');
        await fs.unlink(probe);
        return null;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'EACCES' || code === 'EPERM') return `Keine Schreibrechte für ${dir}`;
        if (code === 'ENOTDIR' || code === 'EEXIST') return `${dir} ist kein Ordner`;
        if (code === 'EROFS') return `${dir} ist schreibgeschützt`;
        return `Ordner ${dir} nicht nutzbar: ${(error as Error).message}`;
    }
}

/** Gibt es die Datei bzw. den Ordner? */
export async function pathExists(target: string): Promise<boolean> {
    try {
        await fs.access(target);
        return true;
    } catch {
        return false;
    }
}
