/* ==================================================================
   Stellar · Speicherordner wechseln, Zustand anzeigen, Ordner auswählen
   ================================================================== */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { FolderListing, StorageStatus } from '../../../shared/types';
import { HttpError } from '../http/errors';
import { getSettings, updateSettings } from '../settings/settings.service';
import { countFiles, listStoredNames } from './files.service';
import { invalidateMirror, mirrorStatus, removeMirror, runExclusive, syncNow } from './markdownMirror';
import { attachmentsDir, checkWritable, currentStorageDir, pathExists, resolveStorageDir } from './storageDir';

export async function getStorageStatus(): Promise<StorageStatus> {
    const dir = currentStorageDir();
    const writeError = await checkWritable(dir);
    const mirror = mirrorStatus();
    return {
        dir,
        writable: writeError === null,
        error: writeError ?? mirror.error,
        markdownFiles: mirror.markdownFiles,
        attachments: await countFiles(),
        lastSyncAt: mirror.lastSyncAt,
    };
}

/**
 * Wechselt den Speicherordner:
 * 1. neuen Ordner prüfen  2. Anhänge dorthin kopieren  3. Einstellung speichern
 * 4. alte Markdown-Dateien und Anhänge entfernen  5. Seiten neu spiegeln
 * Schlägt das Kopieren fehl, bleibt alles beim Alten.
 */
export async function changeStorageDir(setting: string): Promise<void> {
    const trimmed = setting.trim();
    if (trimmed && !path.isAbsolute(trimmed)) throw new HttpError(400, 'Bitte einen absoluten Pfad angeben, z. B. /umbrel-home/Stellar');
    const oldDir = currentStorageDir();
    const newDir = resolveStorageDir(trimmed);

    if (oldDir === newDir) {
        if (getSettings().storageDir !== trimmed) await updateSettings({ storageDir: trimmed });
        return;
    }
    if (newDir.startsWith(oldDir + path.sep) || oldDir.startsWith(newDir + path.sep)) {
        throw new HttpError(400, 'Der neue Ordner darf nicht im alten liegen (und umgekehrt)');
    }
    const writeError = await checkWritable(newDir);
    if (writeError) throw new HttpError(400, writeError);

    await runExclusive(async () => {
        const storedNames = await listStoredNames();
        const copied: string[] = [];
        await fs.mkdir(attachmentsDir(newDir), { recursive: true });
        try {
            for (const name of storedNames) {
                const source = path.join(attachmentsDir(oldDir), name);
                const target = path.join(attachmentsDir(newDir), name);
                if (!(await pathExists(source))) continue;
                if (await pathExists(target)) {
                    throw new HttpError(409, `Im neuen Ordner gibt es schon „Anhänge/${name}“ – bitte einen anderen Ordner wählen`);
                }
                await fs.copyFile(source, target);
                copied.push(name);
            }
        } catch (error) {
            // Halb kopierte Anhänge wieder entfernen – der alte Ordner bleibt gültig
            for (const name of copied) await fs.rm(path.join(attachmentsDir(newDir), name), { force: true });
            throw error;
        }

        await updateSettings({ storageDir: trimmed });

        // Alten Ordner aufräumen – nur, was Stellar selbst angelegt hat
        try {
            await removeMirror(oldDir);
            for (const name of copied) await fs.rm(path.join(attachmentsDir(oldDir), name), { force: true });
            await fs.rmdir(attachmentsDir(oldDir)).catch(() => undefined);
        } catch (error) {
            console.warn('Alter Speicherordner konnte nicht ganz aufgeräumt werden:', (error as Error).message);
        }
    });

    invalidateMirror();
    await syncNow().catch(error => console.error('Markdown-Spiegel:', (error as Error).message));
}

/** Unterordner eines Ordners – für die Ordnerauswahl in den Einstellungen */
export async function listFolders(requested: string | undefined): Promise<FolderListing> {
    let dir = requested?.trim() ? path.resolve(requested.trim()) : currentStorageDir();
    // Gibt es den Ordner (noch) nicht, zum nächsten vorhandenen darüber gehen
    while (!(await pathExists(dir)) && path.dirname(dir) !== dir) dir = path.dirname(dir);

    let entries: string[] = [];
    try {
        const items = await fs.readdir(dir, { withFileTypes: true });
        entries = items
            .filter(item => item.isDirectory() && !item.name.startsWith('.'))
            .map(item => item.name)
            .sort((a, b) => a.localeCompare(b, 'de'));
    } catch {
        throw new HttpError(400, `Ordner ${dir} kann nicht gelesen werden`);
    }
    const parent = path.dirname(dir);
    return { path: dir, parent: parent === dir ? null : parent, folders: entries };
}

export async function createFolder(parent: string, name: string): Promise<FolderListing> {
    const folderName = name.trim();
    if (!folderName || /[/\\]/.test(folderName) || folderName === '.' || folderName === '..') {
        throw new HttpError(400, 'Ungültiger Ordnername');
    }
    const target = path.join(path.resolve(parent), folderName);
    try {
        await fs.mkdir(target, { recursive: true });
    } catch (error) {
        throw new HttpError(400, `Ordner konnte nicht angelegt werden: ${(error as Error).message}`);
    }
    return listFolders(target);
}
