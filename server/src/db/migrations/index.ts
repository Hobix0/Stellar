/* ==================================================================
   Stellar · Liste aller Migrationen (aufsteigend nach id)
   ================================================================== */

import { initialSchema } from './001-initial-schema';
import { dailyNotesAndInbox } from './002-daily-notes-and-inbox';
import { reminders } from './003-reminders';
import { files } from './004-files';
import { plugins } from './005-plugins';

export interface Migration {
    /** Fortlaufende Nummer – nie ändern, wenn sie einmal veröffentlicht ist */
    id: number;
    name: string;
    sql: string;
}

export const migrations: Migration[] = [initialSchema, dailyNotesAndInbox, reminders, files, plugins];
