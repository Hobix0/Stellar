/* ==================================================================
   Stellar · Graph-Plugin: alle Seiten mit ihren Verweisen (/api/graph)
   Knoten = Seiten außerhalb des Papierkorbs,
   Kanten = Verweise im Text (page_links) und Eltern → Unterseite.
   ================================================================== */

import { Router } from 'express';
import type { GraphData, GraphLink, GraphNode } from '../../../shared/types';
import { queryRows } from '../db/pool';
import { asyncHandler } from '../http/errors';

interface NodeRow {
    id: number;
    title: string;
    icon: string | null;
    parent_id: number | null;
    daily_date: string | null;
}

export async function loadGraph(): Promise<GraphData> {
    const nodeRows = await queryRows<NodeRow>(
        `SELECT id, title, icon, parent_id, to_char(daily_date, 'YYYY-MM-DD') AS daily_date
         FROM pages
         WHERE deleted_at IS NULL`,
    );
    const linkRows = await queryRows<{ source_page_id: number; target_page_id: number }>(
        `SELECT l.source_page_id, l.target_page_id
         FROM page_links l
         JOIN pages s ON s.id = l.source_page_id AND s.deleted_at IS NULL
         JOIN pages t ON t.id = l.target_page_id AND t.deleted_at IS NULL
         WHERE l.source_page_id <> l.target_page_id`,
    );

    const ids = new Set(nodeRows.map(row => row.id));
    const nodes: GraphNode[] = nodeRows.map(row => ({
        id: row.id,
        title: row.title,
        icon: row.icon,
        parentId: row.parent_id !== null && ids.has(row.parent_id) ? row.parent_id : null,
        dailyDate: row.daily_date,
    }));

    // Ein Unterseiten-Block erzeugt auch einen page_link – dann nur eine Kante zeichnen
    const seen = new Set<string>();
    const links: GraphLink[] = [];
    for (const node of nodes) {
        if (node.parentId === null) continue;
        seen.add(`${node.parentId}-${node.id}`);
        links.push({ source: node.parentId, target: node.id, kind: 'child' });
    }
    for (const row of linkRows) {
        const key = `${row.source_page_id}-${row.target_page_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ source: row.source_page_id, target: row.target_page_id, kind: 'link' });
    }
    return { nodes, links };
}

export function createGraphRouter(): Router {
    const router = Router();
    router.get('/graph', asyncHandler(async (_req, res) => {
        res.json(await loadGraph());
    }));
    return router;
}
