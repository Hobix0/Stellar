/* ==================================================================
   Stellar · Graph-Plugin (wie die Graphansicht in Obsidian)
   Jede Seite ist ein Punkt, Verweise und Unterseiten sind Linien.
   Bedienung: Mausrad = zoomen, Hintergrund ziehen = verschieben,
   Punkt ziehen = umsortieren, Punkt anklicken = Seite öffnen.
   Gezeichnet wird auf einem Canvas, die Anordnung berechnet d3-force.
   ================================================================== */

import {
    forceCenter,
    forceCollide,
    forceLink,
    forceManyBody,
    forceSimulation,
    forceX,
    forceY,
    type Simulation,
    type SimulationLinkDatum,
    type SimulationNodeDatum,
} from 'd3-force';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GraphData, GraphNode } from '../../../../shared/types';
import { graphApi } from '../../api/pluginsApi';
import { Icon } from '../../components/ui/Icon';

interface SimNode extends SimulationNodeDatum {
    id: number;
    label: string;
    icon: string | null;
    isDaily: boolean;
    degree: number;
    radius: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
    kind: 'link' | 'child';
}

interface View {
    x: number;
    y: number;
    k: number;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const SETTINGS_KEY = 'stellar-graph-settings';

interface GraphSettings {
    showDaily: boolean;
    showOrphans: boolean;
    showChildLinks: boolean;
}

function loadSettings(): GraphSettings {
    const defaults: GraphSettings = { showDaily: true, showOrphans: true, showChildLinks: true };
    try {
        return { ...defaults, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<GraphSettings>) };
    } catch {
        return defaults;
    }
}

const nodeLabel = (node: GraphNode) =>
    node.title.trim() ||
    (node.dailyDate ? new Date(`${node.dailyDate}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Ohne Titel');

export function GraphView() {
    const navigate = useNavigate();
    const [data, setData] = useState<GraphData | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [settings, setSettings] = useState<GraphSettings>(loadSettings);
    const [query, setQuery] = useState('');

    const wrapRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const viewRef = useRef<View>({ x: 0, y: 0, k: 1 });
    const hoverRef = useRef<SimNode | null>(null);
    const drawRef = useRef<() => void>(() => undefined);
    const simulationRef = useRef<Simulation<SimNode, SimLink> | null>(null);
    const queryRef = useRef('');

    useEffect(() => {
        document.title = 'Graph · Stellar';
        graphApi
            .load()
            .then(setData)
            .catch(error => setLoadError((error as Error).message));
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch {
            // ignorieren
        }
    }, [settings]);

    /** Knoten und Kanten nach den Filtern */
    const graph = useMemo(() => {
        if (!data) return null;
        const visibleNodes = data.nodes.filter(node => settings.showDaily || !node.dailyDate);
        const ids = new Set(visibleNodes.map(node => node.id));
        const links = data.links.filter(
            link => ids.has(link.source) && ids.has(link.target) && (settings.showChildLinks || link.kind === 'link'),
        );
        const degree = new Map<number, number>();
        for (const link of links) {
            degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
            degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
        }
        const nodes: SimNode[] = visibleNodes
            .filter(node => settings.showOrphans || (degree.get(node.id) ?? 0) > 0)
            .map(node => {
                const nodeDegree = degree.get(node.id) ?? 0;
                return {
                    id: node.id,
                    label: nodeLabel(node),
                    icon: node.icon,
                    isDaily: Boolean(node.dailyDate),
                    degree: nodeDegree,
                    radius: 4 + Math.min(14, Math.sqrt(nodeDegree) * 2.4),
                };
            });
        const kept = new Set(nodes.map(node => node.id));
        const simLinks: SimLink[] = links
            .filter(link => kept.has(link.source) && kept.has(link.target))
            .map(link => ({ source: link.source, target: link.target, kind: link.kind }));
        return { nodes, links: simLinks };
    }, [data, settings]);

    /* ---------------- Simulation und Zeichnen ---------------- */

    useEffect(() => {
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!graph || !canvas || !wrap) return;
        const context = canvas.getContext('2d');
        if (!context) return;

        const { nodes, links } = graph;
        const neighbors = new Map<number, Set<number>>();
        const linkKey = (link: SimLink) => [link.source as SimNode, link.target as SimNode] as const;

        const simulation = forceSimulation<SimNode, SimLink>(nodes)
            .force(
                'link',
                forceLink<SimNode, SimLink>(links)
                    .id(node => node.id)
                    .distance(link => (link.kind === 'child' ? 46 : 70))
                    .strength(link => (link.kind === 'child' ? 0.6 : 0.35)),
            )
            .force('charge', forceManyBody<SimNode>().strength(-140).distanceMax(500))
            .force('center', forceCenter(0, 0))
            .force('x', forceX<SimNode>(0).strength(0.04))
            .force('y', forceY<SimNode>(0).strength(0.04))
            .force('collide', forceCollide<SimNode>(node => node.radius + 3));
        simulationRef.current = simulation;

        // Nachbarn erst nach forceLink: dann sind source/target Objekte
        for (const link of links) {
            const [source, target] = linkKey(link);
            if (!neighbors.has(source.id)) neighbors.set(source.id, new Set());
            if (!neighbors.has(target.id)) neighbors.set(target.id, new Set());
            neighbors.get(source.id)!.add(target.id);
            neighbors.get(target.id)!.add(source.id);
        }

        let width = 0;
        let height = 0;
        let frame = 0;

        const draw = () => {
            frame = 0;
            const styles = getComputedStyle(document.documentElement);
            const color = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
            const accent = color('--accent', '#2383e2');
            const textColor = color('--text', '#37352f');
            const muted = color('--text-muted', '#9b9a97');
            const surface = color('--surface', '#ffffff');

            const ratio = window.devicePixelRatio || 1;
            const view = viewRef.current;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.clearRect(0, 0, width, height);
            context.translate(width / 2 + view.x, height / 2 + view.y);
            context.scale(view.k, view.k);

            const hover = hoverRef.current;
            const hoverNeighbors = hover ? neighbors.get(hover.id) ?? new Set<number>() : null;
            const search = queryRef.current.trim().toLowerCase();
            const isFocused = (node: SimNode) => {
                if (hover) return node === hover || hoverNeighbors!.has(node.id);
                if (search) return node.label.toLowerCase().includes(search);
                return true;
            };

            // Linien
            context.lineWidth = 1 / Math.sqrt(view.k);
            for (const link of links) {
                const [source, target] = linkKey(link);
                const active = hover ? source === hover || target === hover : !search;
                context.strokeStyle = active && hover ? accent : muted;
                context.globalAlpha = active ? (hover ? 0.9 : 0.5) : 0.12;
                context.setLineDash(link.kind === 'child' ? [] : [4, 3]);
                context.beginPath();
                context.moveTo(source.x!, source.y!);
                context.lineTo(target.x!, target.y!);
                context.stroke();
            }
            context.setLineDash([]);

            // Punkte
            for (const node of nodes) {
                const focused = isFocused(node);
                context.globalAlpha = focused ? 1 : 0.2;
                context.beginPath();
                context.arc(node.x!, node.y!, node.radius, 0, Math.PI * 2);
                context.fillStyle = node === hover || (search && focused) ? accent : node.isDaily ? muted : textColor;
                context.fill();
                context.lineWidth = 1.5 / view.k;
                context.strokeStyle = surface;
                context.stroke();
            }

            // Beschriftungen: beim Hineinzoomen, für große Punkte, für Hover/Treffer
            const fontSize = 12 / Math.max(view.k, 0.6);
            context.font = `${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
            context.textAlign = 'center';
            context.textBaseline = 'top';
            for (const node of nodes) {
                const focused = isFocused(node);
                const emphasized = node === hover || (hover && focused) || (search && focused);
                if (!emphasized && view.k < 0.9 && node.degree < 4) continue;
                if (!focused && (hover || search)) continue;
                context.globalAlpha = emphasized ? 1 : Math.min(1, (view.k - 0.5) * 1.5 + (node.degree >= 4 ? 0.6 : 0));
                const text = `${node.icon ? `${node.icon} ` : ''}${node.label}`;
                const label = text.length > 40 ? `${text.slice(0, 38)}…` : text;
                context.lineWidth = 3 / view.k;
                context.strokeStyle = surface;
                context.strokeText(label, node.x!, node.y! + node.radius + 3);
                context.fillStyle = emphasized ? textColor : muted;
                context.fillText(label, node.x!, node.y! + node.radius + 3);
            }
            context.globalAlpha = 1;
        };

        const requestDraw = () => {
            if (!frame) frame = requestAnimationFrame(draw);
        };
        drawRef.current = requestDraw;
        simulation.on('tick', requestDraw);

        const resize = () => {
            const rect = wrap.getBoundingClientRect();
            width = rect.width;
            height = rect.height;
            const ratio = window.devicePixelRatio || 1;
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            requestDraw();
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(wrap);

        /* ---------------- Maus und Touch ---------------- */

        const toGraph = (clientX: number, clientY: number) => {
            const rect = canvas.getBoundingClientRect();
            const view = viewRef.current;
            return {
                x: (clientX - rect.left - width / 2 - view.x) / view.k,
                y: (clientY - rect.top - height / 2 - view.y) / view.k,
            };
        };

        const nodeAt = (clientX: number, clientY: number): SimNode | null => {
            const point = toGraph(clientX, clientY);
            const tolerance = 4 / viewRef.current.k;
            for (let index = nodes.length - 1; index >= 0; index--) {
                const node = nodes[index]!;
                const dx = node.x! - point.x;
                const dy = node.y! - point.y;
                if (dx * dx + dy * dy <= (node.radius + tolerance) ** 2) return node;
            }
            return null;
        };

        let drag: { node: SimNode | null; startX: number; startY: number; viewX: number; viewY: number; moved: boolean } | null = null;

        const onPointerDown = (event: PointerEvent) => {
            canvas.setPointerCapture(event.pointerId);
            const node = nodeAt(event.clientX, event.clientY);
            drag = { node, startX: event.clientX, startY: event.clientY, viewX: viewRef.current.x, viewY: viewRef.current.y, moved: false };
            canvas.classList.add('is-dragging');
            if (node) {
                node.fx = node.x;
                node.fy = node.y;
                simulation.alphaTarget(0.25).restart();
            }
        };

        const onPointerMove = (event: PointerEvent) => {
            if (!drag) {
                const node = nodeAt(event.clientX, event.clientY);
                if (node !== hoverRef.current) {
                    hoverRef.current = node;
                    canvas.classList.toggle('is-hovering', Boolean(node));
                    requestDraw();
                }
                return;
            }
            if (Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) > 3) drag.moved = true;
            if (drag.node) {
                const point = toGraph(event.clientX, event.clientY);
                drag.node.fx = point.x;
                drag.node.fy = point.y;
            } else {
                viewRef.current = { ...viewRef.current, x: drag.viewX + event.clientX - drag.startX, y: drag.viewY + event.clientY - drag.startY };
                requestDraw();
            }
        };

        const onPointerUp = (event: PointerEvent) => {
            if (!drag) return;
            const { node, moved } = drag;
            drag = null;
            canvas.classList.remove('is-dragging');
            if (node) {
                node.fx = null;
                node.fy = null;
                simulation.alphaTarget(0);
                if (!moved) navigate(`/wiki/${node.id}`);
            }
            canvas.releasePointerCapture(event.pointerId);
        };

        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const view = viewRef.current;
            const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
            const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor));
            // Punkt unter dem Mauszeiger bleibt stehen
            const rect = canvas.getBoundingClientRect();
            const cx = event.clientX - rect.left - width / 2;
            const cy = event.clientY - rect.top - height / 2;
            viewRef.current = { k, x: cx - ((cx - view.x) * k) / view.k, y: cy - ((cy - view.y) * k) / view.k };
            requestDraw();
        };

        const onLeave = () => {
            if (hoverRef.current && !drag) {
                hoverRef.current = null;
                requestDraw();
            }
        };

        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('pointerleave', onLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });

        // Farbwechsel (helles/dunkles Design) neu zeichnen
        const themeObserver = new MutationObserver(requestDraw);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

        return () => {
            simulation.stop();
            observer.disconnect();
            themeObserver.disconnect();
            if (frame) cancelAnimationFrame(frame);
            canvas.removeEventListener('pointerdown', onPointerDown);
            canvas.removeEventListener('pointermove', onPointerMove);
            canvas.removeEventListener('pointerup', onPointerUp);
            canvas.removeEventListener('pointercancel', onPointerUp);
            canvas.removeEventListener('pointerleave', onLeave);
            canvas.removeEventListener('wheel', onWheel);
            hoverRef.current = null;
        };
    }, [graph, navigate]);

    useEffect(() => {
        queryRef.current = query;
        drawRef.current();
    }, [query]);

    const zoom = (factor: number) => {
        const view = viewRef.current;
        const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor));
        viewRef.current = { k, x: (view.x * k) / view.k, y: (view.y * k) / view.k };
        drawRef.current();
    };

    const resetView = () => {
        viewRef.current = { x: 0, y: 0, k: 1 };
        simulationRef.current?.alpha(0.6).restart();
        drawRef.current();
    };

    const toggle = (key: keyof GraphSettings) => setSettings(current => ({ ...current, [key]: !current[key] }));

    return (
        <section className="content-wide graph-view">
            <header className="view-header">
                <div>
                    <h1 className="view-title">Graph</h1>
                    <p className="view-subtitle">Deine Seiten und wie sie zusammenhängen.</p>
                </div>
            </header>

            <div className="graph-toolbar">
                <input className="input input-small" type="search" placeholder="Seite hervorheben …" value={query} onChange={event => setQuery(event.target.value)} />
                <label>
                    <input type="checkbox" checked={settings.showDaily} onChange={() => toggle('showDaily')} /> Tagesnotizen
                </label>
                <label>
                    <input type="checkbox" checked={settings.showOrphans} onChange={() => toggle('showOrphans')} /> Seiten ohne Verbindung
                </label>
                <label>
                    <input type="checkbox" checked={settings.showChildLinks} onChange={() => toggle('showChildLinks')} /> Unterseiten verbinden
                </label>
                {graph && (
                    <span className="graph-stats">
                        {graph.nodes.length} Seiten · {graph.links.length} Verbindungen
                    </span>
                )}
            </div>

            <div className="graph-canvas-wrap" ref={wrapRef}>
                <canvas ref={canvasRef} aria-label="Graph der Seiten" />
                {loadError && <div className="graph-empty">{loadError}</div>}
                {!loadError && !data && <div className="graph-empty">Lädt …</div>}
                {graph && graph.nodes.length === 0 && (
                    <div className="graph-empty">Noch keine Seiten zum Anzeigen. Verlinke Seiten mit [[ ]], dann entstehen Verbindungen.</div>
                )}
                <span className="graph-hint">Durchgezogen = Unterseite · gestrichelt = Verweis · Klick öffnet die Seite</span>
                <div className="graph-zoom">
                    <button className="icon-button" title="Hineinzoomen" onClick={() => zoom(1.25)}>
                        <Icon name="plus" />
                    </button>
                    <button className="icon-button" title="Herauszoomen" onClick={() => zoom(0.8)}>
                        <Icon name="minus" />
                    </button>
                    <button className="icon-button" title="Ansicht zurücksetzen" onClick={resetView}>
                        <Icon name="restore" />
                    </button>
                </div>
            </div>
        </section>
    );
}
