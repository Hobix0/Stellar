/* ==================================================================
   Stellar · HTTP-Routen für Plugins (/api/plugins)
   ================================================================== */

import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, notFound } from '../http/errors';
import { isPluginId, listPlugins, setPluginEnabled } from './plugins.service';

export function createPluginsRouter(): Router {
    const router = Router();

    router.get('/plugins', (_req, res) => {
        res.json(listPlugins());
    });

    router.patch('/plugins/:pluginId', asyncHandler(async (req, res) => {
        const pluginId = String(req.params.pluginId);
        if (!isPluginId(pluginId)) throw notFound('Plugin');
        const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
        await setPluginEnabled(pluginId, enabled);
        res.json(listPlugins());
    }));

    return router;
}
