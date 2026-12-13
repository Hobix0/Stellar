/* ==================================================================
   Stellar · API-Aufrufe für Plugins, Kalender und Graph
   ================================================================== */

import type {
    CalendarRange,
    CalendarSource,
    CalendarSourceInput,
    GraphData,
    PluginId,
    PluginInfo,
} from '../../../shared/types';
import { http } from './http';

export const pluginsApi = {
    list: () => http.get<PluginInfo[]>('/api/plugins'),
    setEnabled: (pluginId: PluginId, enabled: boolean) => http.patch<PluginInfo[]>(`/api/plugins/${pluginId}`, { enabled }),
};

export const calendarApi = {
    sources: () => http.get<CalendarSource[]>('/api/calendar/sources'),
    addSource: (input: CalendarSourceInput & { url: string }) => http.post<CalendarSource>('/api/calendar/sources', input),
    updateSource: (sourceId: number, changes: CalendarSourceInput) =>
        http.patch<CalendarSource>(`/api/calendar/sources/${sourceId}`, changes),
    deleteSource: (sourceId: number) => http.delete(`/api/calendar/sources/${sourceId}`),
    refreshSource: (sourceId: number) => http.post<CalendarSource>(`/api/calendar/sources/${sourceId}/refresh`),
    /** Termine und fällige Aufgaben von `from` bis `to` (je JJJJ-MM-TT, einschließlich) */
    range: (from: string, to: string) => http.get<CalendarRange>(`/api/calendar/events?from=${from}&to=${to}`),
};

export const graphApi = {
    load: () => http.get<GraphData>('/api/graph'),
};
