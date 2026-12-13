/* ==================================================================
   Stellar · Pluginsystem
   Eingebaute Plugins (Projekte, Kalender, Graph) lassen sich in den
   Einstellungen an- und abschalten. Ausgeschaltet heißt:
   - ihre API-Pfade antworten mit 404 (siehe pluginGate),
   - Briefing, Inbox und Jarvis nutzen sie nicht mehr,
   - die Oberfläche blendet Menüpunkte und Ansichten aus.
   Die Daten bleiben erhalten; nach dem Einschalten ist alles wieder da.
   ================================================================== */

import type { RequestHandler } from 'express';
import { PLUGIN_IDS, type PluginId, type PluginInfo } from '../../../shared/types';
import { queryOne, queryRows } from '../db/pool';
import { HttpError } from '../http/errors';

interface PluginDefinition {
    id: PluginId;
    name: string;
    description: string;
    icon: string;
    /** API-Pfade (unter /api), die dem Plugin gehören */
    apiPaths: string[];
    /** Neue Plugins sind beim ersten Start eingeschaltet */
    enabledByDefault: boolean;
}

export const PLUGINS: readonly PluginDefinition[] = [
    {
        id: 'projects',
        name: 'Projekte',
        description: 'Projekte mit Board, Liste, Aufgaben, Checklisten, Labels und Titelbildern.',
        icon: '📋',
        apiPaths: ['/projects', '/tasks', '/checklist', '/labels'],
        enabledByDefault: true,
    },
    {
        id: 'calendar',
        name: 'Kalender',
        description: 'Zeigt deine Kalender (iCal-Abos von Google, iCloud, Outlook, Nextcloud …) zusammen mit fälligen Aufgaben.',
        icon: '📅',
        apiPaths: ['/calendar'],
        enabledByDefault: true,
    },
    {
        id: 'graph',
        name: 'Graphansicht',
        description: 'Alle Seiten als Netz: Verweise und Unterseiten als Linien, wie in Obsidian.',
        icon: '🕸️',
        apiPaths: ['/graph'],
        enabledByDefault: true,
    },
];

const STATE_KEY = 'plugins';
let state: Partial<Record<PluginId, boolean>> = {};

const definitionOf = (id: PluginId) => PLUGINS.find(plugin => plugin.id === id)!;

export const isPluginId = (value: string): value is PluginId => (PLUGIN_IDS as readonly string[]).includes(value);

export function isPluginEnabled(id: PluginId): boolean {
    return state[id] ?? definitionOf(id).enabledByDefault;
}

/** Wirft 404, wenn das Plugin ausgeschaltet ist (für Inbox, Jarvis, Connect-API) */
export function assertPluginEnabled(id: PluginId): void {
    if (!isPluginEnabled(id)) throw new HttpError(404, `Das Plugin „${definitionOf(id).name}“ ist ausgeschaltet`);
}

export function listPlugins(): PluginInfo[] {
    return PLUGINS.map(({ id, name, description, icon }) => ({ id, name, description, icon, enabled: isPluginEnabled(id) }));
}

export async function loadPluginState(): Promise<void> {
    const row = await queryOne<{ value: string }>('SELECT value FROM app_state WHERE key = $1', [STATE_KEY]);
    state = row ? (JSON.parse(row.value) as Partial<Record<PluginId, boolean>>) : {};
}

export async function setPluginEnabled(id: PluginId, enabled: boolean): Promise<void> {
    state = { ...state, [id]: enabled };
    await queryRows(
        `INSERT INTO app_state (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [STATE_KEY, JSON.stringify(state)],
    );
}

/** Middleware vor den API-Routen: Pfade ausgeschalteter Plugins enden mit 404 */
export const pluginGate: RequestHandler = (req, _res, next) => {
    for (const plugin of PLUGINS) {
        const owns = plugin.apiPaths.some(prefix => req.path === prefix || req.path.startsWith(`${prefix}/`));
        if (owns && !isPluginEnabled(plugin.id)) {
            next(new HttpError(404, `Das Plugin „${plugin.name}“ ist ausgeschaltet`));
            return;
        }
    }
    next();
};
