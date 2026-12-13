/* ==================================================================
   Migration 4 · Hochgeladene Dateien (Fotos, PDFs)
   Die Dateien selbst liegen im Speicherordner unter „Anhänge/“,
   hier steht nur, welche es gibt und wie sie heißen.
   ================================================================== */

import type { Migration } from './index';

export const files: Migration = {
    id: 4,
    name: 'Hochgeladene Dateien',
    sql: `
        CREATE TABLE files (
            id            SERIAL PRIMARY KEY,
            -- Dateiname im Ordner „Anhänge/“ (eindeutig)
            stored_name   TEXT NOT NULL UNIQUE,
            -- Ursprünglicher Name beim Hochladen
            original_name TEXT NOT NULL,
            mime_type     TEXT NOT NULL,
            size_bytes    BIGINT NOT NULL,
            created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        );
    `,
};
