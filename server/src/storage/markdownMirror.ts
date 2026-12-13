/* ==================================================================
   Stellar · Seiten als Markdown-Dateien im Speicherordner
   Die Datenbank bleibt die Quelle der Wahrheit; der Ordner ist ein
   Spiegel, der sich nach jeder Änderung von selbst aktualisiert:

     <Ordner>/Projekt Alpha.md            Seite
     <Ordner>/Projekt Alpha/Notizen.md    Unterseite
     <Ordner>/Tagesnotizen/2026-12-13.md  Tagesnotiz
     <Ordner>/Anhänge/Foto.jpg            Fotos und PDFs

   Stellar merkt sich in .stellar/manifest.json, welche Dateien es selbst
   geschrieben hat. Nur diese werden geändert oder gelöscht – eigene
   Dateien im Ordner bleiben unangetastet.
   Änderungen in den Markdown-Dateien fließen nicht zurück in Stellar.
   ================================================================== */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Block } from '../../../shared/types';
import { queryOne, queryRows } from '../db/pool';
import { ATTACHMENTS_FOLDER, checkWritable, currentStorageDir, DAILY_FOLDER, META_FOLDER } from './storageDir';
import { blocksToMarkdown, frontMatter, type MarkdownLinks } from './markdown';

const POLL_INTERVAL_MS = 5_000;
const MAX_NAME_LENGTH = 100;

interface Manifest {
    /** Relativer Pfad → Prüfsumme des Inhalts */
    files: Record<string, string>;
}

interface MirrorPageRow {
    id: number;
    parent_id: number | null;
    title: string;
    icon: string | null;
    blocks: Block[];
    daily_date: string | null;
    content_text: string;
    created_at: Date;
    updated_at: Date;
}

/* ---------------- Zustand ---------------- */

let loadedDir: string | null = null;
let manifest: Manifest = { files: {} };
let lastFingerprint = '';
let lastSyncAt: Date | null = null;
let lastError: string | null = null;
let lastLoggedError: string | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Führt Arbeiten am Speicherordner nacheinander aus (nie zwei gleichzeitig) */
export function runExclusive<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
}

const manifestPath = (dir: string) => path.join(dir, META_FOLDER, 'manifest.json');
const hash = (content: string) => createHash('sha1').update(content).digest('hex');

async function loadManifest(dir: string): Promise<Manifest> {
    try {
        const parsed = JSON.parse(await fs.readFile(manifestPath(dir), 'utf8')) as Manifest;
        return parsed && typeof parsed.files === 'object' ? parsed : { files: {} };
    } catch {
        return { files: {} };
    }
}

async function saveManifest(dir: string): Promise<void> {
    await fs.mkdir(path.join(dir, META_FOLDER), { recursive: true });
    await writeAtomically(manifestPath(dir), JSON.stringify(manifest, null, 2));
}

async function writeAtomically(target: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.stellar-tmp`;
    await fs.writeFile(temporary, content, 'utf8');
    await fs.rename(temporary, target);
}

/** Leere Ordner nach dem Löschen einer Datei nach oben hin entfernen (nie den Speicherordner selbst) */
async function removeEmptyParents(dir: string, filePath: string): Promise<void> {
    let current = path.dirname(filePath);
    while (current.startsWith(dir) && current !== dir) {
        try {
            await fs.rmdir(current); // schlägt fehl, wenn der Ordner nicht leer ist
        } catch {
            return;
        }
        current = path.dirname(current);
    }
}

/* ---------------- Dateinamen ---------------- */

/** Macht aus einem Seitentitel einen gültigen Datei- bzw. Ordnernamen (Windows, macOS, Linux) */
export function safeFileName(title: string, fallback = 'Ohne Titel'): string {
    const cleaned = title
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '')
        .replace(/[. ]+$/, '')
        .slice(0, MAX_NAME_LENGTH)
        .trim();
    if (!cleaned || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) return fallback;
    return cleaned;
}

/* ---------------- Inhalt aufbauen ---------------- */

/** Berechnet alle Markdown-Dateien: relativer Pfad → Inhalt */
async function buildFiles(): Promise<Map<string, string>> {
    const pages = await queryRows<MirrorPageRow>(
        `SELECT id, parent_id, title, icon, blocks, daily_date, content_text, created_at, updated_at
         FROM pages WHERE deleted_at IS NULL ORDER BY position, id`,
    );
    const fileRows = await queryRows<{ id: number; stored_name: string }>('SELECT id, stored_name FROM files');
    const storedNameById = new Map(fileRows.map(row => [row.id, row.stored_name]));

    // Seiten, deren Elternseite im Papierkorb liegt, landen auf der obersten Ebene
    const pageIds = new Set(pages.map(page => page.id));
    const childrenOf = new Map<number | null, MirrorPageRow[]>();
    for (const page of pages) {
        const parentId = page.parent_id !== null && pageIds.has(page.parent_id) ? page.parent_id : null;
        const siblings = childrenOf.get(parentId) ?? [];
        siblings.push(page);
        childrenOf.set(parentId, siblings);
    }

    // Leere Tagesnotizen (nur angeklickt) nicht als Datei schreiben
    const isEmptyDaily = (page: MirrorPageRow) =>
        page.daily_date !== null && page.content_text.trim() === '' && !(childrenOf.get(page.id)?.length) &&
        !page.blocks.some(block => block.type === 'image' || block.type === 'file');

    // Pfade festlegen: Ebene für Ebene, doppelte Namen bekommen die Seiten-ID angehängt
    const pathById = new Map<number, string>();
    const assign = (parentFolder: string, siblings: MirrorPageRow[], reserved: string[] = []) => {
        const used = new Set(reserved.map(name => name.toLowerCase()));
        for (const page of siblings) {
            if (isEmptyDaily(page)) continue;
            let name = page.daily_date && page.parent_id === null ? page.daily_date : safeFileName(page.title);
            if (used.has(name.toLowerCase())) name = `${name} (${page.id})`;
            used.add(name.toLowerCase());
            const filePath = parentFolder ? `${parentFolder}/${name}` : name;
            pathById.set(page.id, `${filePath}.md`);
            const children = childrenOf.get(page.id);
            if (children?.length) assign(filePath, children);
        }
    };
    const roots = childrenOf.get(null) ?? [];
    assign('', roots.filter(page => !page.daily_date), [DAILY_FOLDER, ATTACHMENTS_FOLDER, META_FOLDER]);
    assign(DAILY_FOLDER, roots.filter(page => page.daily_date));

    const titleById = new Map(pages.map(page => [page.id, page.title.trim() || 'Ohne Titel']));
    const files = new Map<string, string>();
    for (const page of pages) {
        const ownPath = pathById.get(page.id);
        if (!ownPath) continue;
        const ownFolder = path.posix.dirname(ownPath);
        const relative = (target: string) => path.posix.relative(ownFolder === '.' ? '' : ownFolder, target);
        const links: MarkdownLinks = {
            pagePath: id => {
                const target = pathById.get(id);
                return target ? relative(target) : null;
            },
            pageTitle: id => titleById.get(id) ?? null,
            filePath: id => {
                const storedName = storedNameById.get(id);
                return storedName ? relative(`${ATTACHMENTS_FOLDER}/${storedName}`) : null;
            },
        };
        const header = frontMatter({
            stellar_id: page.id,
            title: page.title || 'Ohne Titel',
            icon: page.icon,
            date: page.daily_date,
            created: page.created_at.toISOString(),
            updated: page.updated_at.toISOString(),
        });
        files.set(ownPath, `${header}\n${blocksToMarkdown(page.blocks, links)}\n`);
    }
    return files;
}

/* ---------------- Synchronisieren ---------------- */

async function syncInto(dir: string): Promise<void> {
    if (loadedDir !== dir) {
        manifest = await loadManifest(dir);
        loadedDir = dir;
    }
    const writeError = await checkWritable(dir);
    if (writeError) throw new Error(writeError);

    const files = await buildFiles();
    const nextManifest: Manifest = { files: {} };

    for (const [relativePath, content] of files) {
        const checksum = hash(content);
        nextManifest.files[relativePath] = checksum;
        const target = path.join(dir, relativePath);
        // Unverändert und noch vorhanden → nichts tun
        if (manifest.files[relativePath] === checksum) {
            try {
                await fs.access(target);
                continue;
            } catch {
                /* Datei wurde von Hand gelöscht – neu schreiben */
            }
        }
        await writeAtomically(target, content);
    }

    // Dateien, die Stellar früher geschrieben hat und die es nicht mehr gibt, entfernen
    for (const relativePath of Object.keys(manifest.files)) {
        if (files.has(relativePath)) continue;
        const target = path.join(dir, relativePath);
        await fs.rm(target, { force: true });
        await removeEmptyParents(dir, target);
    }

    manifest = nextManifest;
    await saveManifest(dir);
}

/** Spiegelt alle Seiten jetzt in den aktuellen Speicherordner */
export function syncNow(): Promise<void> {
    return runExclusive(async () => {
        try {
            await syncInto(currentStorageDir());
            lastSyncAt = new Date();
            lastError = null;
        } catch (error) {
            lastError = (error as Error).message;
            throw error;
        }
    });
}

/**
 * Entfernt alle Markdown-Dateien, die Stellar in einem (alten) Ordner geschrieben hat.
 * Nur innerhalb von runExclusive aufrufen.
 */
export async function removeMirror(dir: string): Promise<void> {
    const oldManifest = loadedDir === dir ? manifest : await loadManifest(dir);
    for (const relativePath of Object.keys(oldManifest.files)) {
        const target = path.join(dir, relativePath);
        await fs.rm(target, { force: true });
        await removeEmptyParents(dir, target);
    }
    await fs.rm(path.join(dir, META_FOLDER), { recursive: true, force: true });
    if (loadedDir === dir) {
        loadedDir = null;
        manifest = { files: {} };
    }
}

/** Kurzer „Fingerabdruck“ der Seiten – ändert er sich, wird neu gespiegelt */
async function readFingerprint(): Promise<string> {
    const row = await queryOne<{ fingerprint: string }>(
        `SELECT concat_ws('|',
             count(*), count(*) FILTER (WHERE deleted_at IS NULL), max(updated_at),
             (SELECT count(*) FROM files), (SELECT max(id) FROM files)
         ) AS fingerprint FROM pages`,
    );
    return `${currentStorageDir()}|${row?.fingerprint ?? ''}`;
}

/** Startet die automatische Spiegelung; liefert eine Funktion zum Anhalten */
export function startMarkdownMirror(): () => void {
    let stopped = false;
    let running = false;
    const tick = async () => {
        if (stopped || running) return;
        running = true;
        try {
            const fingerprint = await readFingerprint();
            if (fingerprint !== lastFingerprint) {
                await syncNow();
                lastFingerprint = fingerprint;
                lastLoggedError = null;
            }
        } catch (error) {
            // Nicht bei jedem Durchlauf erneut melden
            const message = (error as Error).message;
            if (lastLoggedError !== message) console.error('Markdown-Spiegel:', message);
            lastLoggedError = message;
        } finally {
            running = false;
        }
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_INTERVAL_MS);
    return () => {
        stopped = true;
        clearInterval(timer);
    };
}

/** Erzwingt beim nächsten Durchlauf eine Spiegelung (z. B. nach Ordnerwechsel) */
export function invalidateMirror(): void {
    lastFingerprint = '';
}

export function mirrorStatus(): { markdownFiles: number; lastSyncAt: string | null; error: string | null } {
    return {
        markdownFiles: loadedDir === currentStorageDir() ? Object.keys(manifest.files).length : 0,
        lastSyncAt: lastSyncAt ? lastSyncAt.toISOString() : null,
        error: lastError,
    };
}
