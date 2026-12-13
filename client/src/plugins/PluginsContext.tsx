/* ==================================================================
   Stellar · Welche Plugins sind eingeschaltet?
   Die App wartet beim Start auf diese Liste, damit Routen ausgeschalteter
   Plugins nicht kurz aufblitzen bzw. eingeschaltete nicht umleiten.
   ================================================================== */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PluginId, PluginInfo } from '../../../shared/types';
import { pluginsApi } from '../api/pluginsApi';

interface PluginsContextValue {
    plugins: PluginInfo[];
    isEnabled: (pluginId: PluginId) => boolean;
    setEnabled: (pluginId: PluginId, enabled: boolean) => Promise<void>;
}

const PluginsContext = createContext<PluginsContextValue | null>(null);

export function PluginsProvider({ children }: { children: ReactNode }) {
    const [plugins, setPlugins] = useState<PluginInfo[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    useEffect(() => {
        pluginsApi
            .list()
            .then(setPlugins)
            .catch(error => setLoadError((error as Error).message));
    }, []);

    const setEnabled = useCallback(async (pluginId: PluginId, enabled: boolean) => {
        setPlugins(await pluginsApi.setEnabled(pluginId, enabled));
    }, []);

    const value = useMemo<PluginsContextValue | null>(() => {
        if (!plugins) return null;
        return {
            plugins,
            isEnabled: pluginId => plugins.some(plugin => plugin.id === pluginId && plugin.enabled),
            setEnabled,
        };
    }, [plugins, setEnabled]);

    if (loadError) {
        return (
            <p className="empty-state">
                Stellar ist nicht erreichbar: {loadError}{' '}
                <button className="button button-small" onClick={() => window.location.reload()}>
                    Neu laden
                </button>
            </p>
        );
    }
    if (!value) return null;
    return <PluginsContext.Provider value={value}>{children}</PluginsContext.Provider>;
}

export function usePlugins(): PluginsContextValue {
    const context = useContext(PluginsContext);
    if (!context) throw new Error('usePlugins nur innerhalb von <PluginsProvider> verwenden');
    return context;
}
