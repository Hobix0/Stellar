/* ==================================================================
   Stellar · Startpunkt des Servers
   1. auf die Datenbank warten  2. Migrationen ausführen
   3. HTTP-Server starten       4. täglich aufräumen (Papierkorb, leere Tagesnotizen)
   5. Planer für Erinnerungen und Morgen-Briefing starten
   6. Seiten als Markdown in den Speicherordner spiegeln
   ================================================================== */

import { createApp } from './app';
import { purgeEmptyPastDailyNotes } from './daily/daily.repository';
import { config } from './config';
import { startScheduler } from './integrations/scheduler';
import { loadPluginState } from './plugins/plugins.service';
import { getSettings, loadSettings } from './settings/settings.service';
import { runMigrations } from './db/migrate';
import { purgeUnusedFiles } from './storage/files.service';
import { startMarkdownMirror } from './storage/markdownMirror';
import { checkWritable, currentStorageDir } from './storage/storageDir';
import { pool, waitForDatabase } from './db/pool';
import { purgeOldTrash } from './wiki/pages.repository';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

async function cleanUpTrash(): Promise<void> {
    try {
        const removed = await purgeOldTrash(config.trashRetentionDays);
        if (removed > 0) console.log(`Papierkorb: ${removed} alte Seite(n) endgültig gelöscht`);
        const emptyDailyNotes = await purgeEmptyPastDailyNotes();
        if (emptyDailyNotes > 0) console.log(`${emptyDailyNotes} leere Tagesnotiz(en) entfernt`);
        const unusedFiles = await purgeUnusedFiles();
        if (unusedFiles > 0) console.log(`${unusedFiles} nicht mehr verwendete Datei(en) entfernt`);
    } catch (error) {
        console.error('Papierkorb aufräumen fehlgeschlagen:', error);
    }
}

async function main(): Promise<void> {
    await waitForDatabase();
    await runMigrations();
    await loadSettings();
    await loadPluginState();

    const server = createApp().listen(config.port, () => {
        console.log(`Stellar läuft auf http://localhost:${config.port}`);
    });

    await cleanUpTrash();
    const trashTimer = setInterval(cleanUpTrash, ONE_DAY_MS);
    const stopScheduler = startScheduler();
    const stopMirror = startMarkdownMirror();

    if (config.apiTokenTooShort) console.warn('STELLAR_API_TOKEN ist zu kurz (mind. 24 Zeichen) und wird ignoriert.');
    console.log(`Connect-API: ${getSettings().apiToken ? 'aktiv' : 'aus'} · Zeitzone: ${getSettings().timeZone}`);
    const storageError = await checkWritable(currentStorageDir());
    console.log(`Speicherordner: ${currentStorageDir()}${storageError ? ` – ${storageError}` : ''}`);

    // Sauber herunterfahren, wenn Docker/Umbrel den Container stoppt
    const shutdown = () => {
        console.log('Stellar wird beendet …');
        clearInterval(trashTimer);
        stopScheduler();
        stopMirror();
        server.close(() => void pool.end().then(() => process.exit(0)));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
}

main().catch(error => {
    console.error('Start fehlgeschlagen:', error);
    process.exit(1);
});
