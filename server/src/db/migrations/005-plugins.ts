/* ==================================================================
   Migration 5 · Plugins: Titelbilder für Projekte und Aufgaben,
   abonnierte Kalender (Kalender-Plugin)
   ================================================================== */

import type { Migration } from './index';

export const plugins: Migration = {
    id: 5,
    name: 'Titelbilder und Kalender-Abos',
    sql: `
        ALTER TABLE projects ADD COLUMN cover_file_id INTEGER REFERENCES files(id) ON DELETE SET NULL;
        ALTER TABLE project_tasks ADD COLUMN cover_file_id INTEGER REFERENCES files(id) ON DELETE SET NULL;

        CREATE TABLE calendar_sources (
            id              SERIAL PRIMARY KEY,
            name            TEXT NOT NULL,
            -- iCal-/ICS-Adresse (webcal:// wird beim Speichern zu https://)
            url             TEXT NOT NULL,
            color           TEXT NOT NULL DEFAULT 'blue',
            visible         BOOLEAN NOT NULL DEFAULT true,
            position        DOUBLE PRECISION NOT NULL DEFAULT 0,
            last_fetched_at TIMESTAMPTZ,
            last_error      TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
        );
    `,
};
