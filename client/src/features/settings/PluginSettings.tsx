/* ==================================================================
   Stellar · Plugins an- und abschalten (Einstellungen)
   Ausschalten blendet das Plugin aus – die Daten bleiben erhalten.
   ================================================================== */

import { useState } from 'react';
import type { PluginId } from '../../../../shared/types';
import { usePlugins } from '../../plugins/PluginsContext';

export function PluginSettings() {
    const { plugins, setEnabled } = usePlugins();
    const [pendingId, setPendingId] = useState<PluginId | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const toggle = async (pluginId: PluginId, enabled: boolean) => {
        setPendingId(pluginId);
        setErrorMessage(null);
        try {
            await setEnabled(pluginId, enabled);
        } catch (error) {
            setErrorMessage((error as Error).message);
        } finally {
            setPendingId(null);
        }
    };

    return (
        <article className="card settings-card">
            <h2 className="card-title">Plugins</h2>
            <p className="muted">Schalte Bereiche ein oder aus. Ausgeschaltete Plugins verschwinden aus dem Menü – deine Daten bleiben erhalten.</p>
            <div className="plugin-list">
                {plugins.map(plugin => (
                    <label key={plugin.id} className={`plugin-row ${plugin.enabled ? 'is-enabled' : ''}`}>
                        <span className="plugin-row-icon" aria-hidden="true">
                            {plugin.icon}
                        </span>
                        <span className="plugin-row-text">
                            <span className="plugin-row-name">{plugin.name}</span>
                            <span className="plugin-row-description">{plugin.description}</span>
                        </span>
                        <input
                            type="checkbox"
                            role="switch"
                            className="switch"
                            checked={plugin.enabled}
                            disabled={pendingId === plugin.id}
                            aria-label={`${plugin.name} ${plugin.enabled ? 'ausschalten' : 'einschalten'}`}
                            onChange={event => void toggle(plugin.id, event.target.checked)}
                        />
                    </label>
                ))}
            </div>
            {errorMessage && <p className="form-error">{errorMessage}</p>}
        </article>
    );
}
