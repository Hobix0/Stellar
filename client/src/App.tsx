/* ==================================================================
   Stellar · Routen der App
   /                 Startseite
   /daily[/:date]    Tagesnotiz (heute bzw. Datum JJJJ-MM-TT)
   /inbox            Inbox
   /reminders        Erinnerungen
   /settings         Einstellungen (Jarvis, Home Assistant, Briefing)
   /wiki/:pageId     Wiki-Seite
   /trash            Papierkorb
   Plugins (nur wenn in den Einstellungen eingeschaltet, siehe plugins/registry.tsx):
   /projects[/:id]   Projekte
   /calendar         Kalender
   /graph            Graphansicht
   ================================================================== */

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { DailyRoute } from './features/daily/DailyRoute';
import { HomeView } from './features/home/HomeView';
import { InboxProvider } from './features/inbox/InboxContext';
import { InboxView } from './features/inbox/InboxView';
import { RemindersView } from './features/reminders/RemindersView';
import { SettingsView } from './features/settings/SettingsView';
import { PageRoute } from './features/wiki/PageView';
import { PagesProvider } from './features/wiki/PagesContext';
import { TrashView } from './features/wiki/TrashView';
import { PluginsProvider, usePlugins } from './plugins/PluginsContext';
import { CLIENT_PLUGINS } from './plugins/registry';

export function App() {
    return (
        <BrowserRouter>
            <PluginsProvider>
                <PagesProvider>
                    <InboxProvider>
                        <AppRoutes />
                    </InboxProvider>
                </PagesProvider>
            </PluginsProvider>
        </BrowserRouter>
    );
}

function AppRoutes() {
    const { isEnabled } = usePlugins();
    const pluginRoutes = CLIENT_PLUGINS.filter(plugin => isEnabled(plugin.id)).flatMap(plugin => plugin.routes);
    return (
        <Routes>
            <Route element={<AppLayout />}>
                <Route index element={<HomeView />} />
                <Route path="daily" element={<DailyRoute />} />
                <Route path="daily/:date" element={<DailyRoute />} />
                <Route path="inbox" element={<InboxView />} />
                <Route path="reminders" element={<RemindersView />} />
                <Route path="settings" element={<SettingsView />} />
                <Route path="wiki/:pageId" element={<PageRoute />} />
                <Route path="trash" element={<TrashView />} />
                {pluginRoutes.map(route => (
                    <Route key={route.path} path={route.path} element={route.element} />
                ))}
                <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
        </Routes>
    );
}
