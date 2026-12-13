/* ==================================================================
   Stellar · Eingebaute Plugins im Browser
   Jedes Plugin bringt Menüpunkte und Routen mit. Ist es in den
   Einstellungen ausgeschaltet, verschwinden beide (der Server
   sperrt zusätzlich seine API-Pfade).
   Neues Plugin: hier eintragen und in server/src/plugins/plugins.service.ts.
   ================================================================== */

import type { ReactElement } from 'react';
import type { PluginId } from '../../../shared/types';
import type { IconName } from '../components/ui/Icon';
import { CalendarView } from '../features/calendar/CalendarView';
import { GraphView } from '../features/graph/GraphView';
import { ProjectsOverview } from '../features/projects/ProjectsOverview';
import { ProjectRoute } from '../features/projects/ProjectView';

export interface ClientPlugin {
    id: PluginId;
    nav: { to: string; label: string; icon: IconName }[];
    routes: { path: string; element: ReactElement }[];
}

export const CLIENT_PLUGINS: readonly ClientPlugin[] = [
    {
        id: 'projects',
        nav: [{ to: '/projects', label: 'Projekte', icon: 'projects' }],
        routes: [
            { path: 'projects', element: <ProjectsOverview /> },
            { path: 'projects/:projectId', element: <ProjectRoute /> },
        ],
    },
    {
        id: 'calendar',
        nav: [{ to: '/calendar', label: 'Kalender', icon: 'calendar' }],
        routes: [{ path: 'calendar', element: <CalendarView /> }],
    },
    {
        id: 'graph',
        nav: [{ to: '/graph', label: 'Graph', icon: 'graph' }],
        routes: [{ path: 'graph', element: <GraphView /> }],
    },
];
