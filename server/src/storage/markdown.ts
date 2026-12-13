/* ==================================================================
   Stellar · Blöcke einer Seite als Markdown
   Grundlage der Markdown-Dateien im Speicherordner. Verweise auf andere
   Seiten und auf Anhänge werden zu relativen Links, damit die Dateien
   auch in Obsidian, VS Code & Co. funktionieren.
   ================================================================== */

import type { Block } from '../../../shared/types';

export interface MarkdownLinks {
    /** Relativer Pfad zur Markdown-Datei einer Seite (null = Seite nicht gespiegelt) */
    pagePath(pageId: number): string | null;
    /** Titel einer Seite (für Unterseiten-Blöcke) */
    pageTitle(pageId: number): string | null;
    /** Relativer Pfad zu einem Anhang (null = Datei unbekannt) */
    filePath(fileId: number): string | null;
}

function decodeEntities(text: string): string {
    return text
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

/** Relativen Pfad als Link-Ziel schreiben (Leerzeichen, Umlaute, Klammern maskiert) */
export function markdownUrl(relativePath: string): string {
    return relativePath
        .split('/')
        .map(segment => encodeURIComponent(segment).replace(/[()]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`))
        .join('/');
}

/** Text für die eckigen Klammern eines Links */
const linkText = (text: string) => text.replace(/[[\]]/g, char => `\\${char}`);

/** Wandelt das (bereinigte) Inline-HTML eines Blocks in Markdown um */
export function inlineHtmlToMarkdown(html: string, links: MarkdownLinks): string {
    let result = html;

    // Interne Seitenlinks ([[…]]) → relativer Link auf die Markdown-Datei
    result = result.replace(/<a\b[^>]*data-page-id="(\d+)"[^>]*>([\s\S]*?)<\/a>/gi, (_match, id: string, inner: string) => {
        const target = links.pagePath(Number(id));
        return target ? `[${linkText(inner)}](${markdownUrl(target)})` : inner;
    });
    // Externe Links
    result = result.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_match, href: string, inner: string) =>
        `[${linkText(inner)}](${decodeEntities(href).replace(/[()\s]/g, encodeURIComponent)})`,
    );

    const wrap = (tags: string, marker: string) => {
        const pattern = new RegExp(`<(${tags})\\b[^>]*>([\\s\\S]*?)</\\1>`, 'gi');
        // Mehrfach anwenden, falls Formatierungen verschachtelt sind
        for (let pass = 0; pass < 3; pass++) {
            const next = result.replace(pattern, (_match, _tag, inner: string) => (inner.trim() ? `${marker}${inner}${marker}` : inner));
            if (next === result) break;
            result = next;
        }
    };
    wrap('b|strong', '**');
    wrap('i|em', '*');
    wrap('s|strike', '~~');
    wrap('mark', '==');
    wrap('code', '`');

    result = result.replace(/<br\s*\/?>/gi, '<br>');
    // Unterstrichen gibt es in Markdown nicht – als HTML stehen lassen
    result = result.replace(/<(\/?)u\b[^>]*>/gi, '\u0000$1u\u0001');
    result = result.replace(/<(?!br>)[^>]*>/gi, '');
    result = result.replace(/\u0000(\/?)u\u0001/g, '<$1u>');
    return decodeEntities(result).trim();
}

/** Inhalt eines Code-Blocks als reiner Text (Zeilenumbrüche bleiben) */
function codeToText(html: string): string {
    return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

/** Wandelt alle Blöcke einer Seite in Markdown um */
export function blocksToMarkdown(blocks: Block[], links: MarkdownLinks): string {
    const lines: string[] = [];
    let listNumber = 0;
    let previousType: Block['type'] | null = null;
    const listTypes = new Set<Block['type']>(['bulletList', 'numberedList', 'todo']);

    for (const block of blocks) {
        listNumber = block.type === 'numberedList' ? listNumber + 1 : 0;
        const text = block.type === 'code' ? '' : inlineHtmlToMarkdown(block.content, links);

        // Listenpunkte stehen ohne Leerzeile untereinander, alles andere bekommt eine Leerzeile davor
        const continuesList = previousType !== null && listTypes.has(block.type) && listTypes.has(previousType);
        if (lines.length > 0 && !continuesList) lines.push('');
        previousType = block.type;

        switch (block.type) {
            case 'heading1':
                lines.push(`# ${text}`);
                break;
            case 'heading2':
                lines.push(`## ${text}`);
                break;
            case 'heading3':
                lines.push(`### ${text}`);
                break;
            case 'bulletList':
                lines.push(`- ${text}`);
                break;
            case 'numberedList':
                lines.push(`${listNumber}. ${text}`);
                break;
            case 'todo':
                lines.push(`- [${block.checked ? 'x' : ' '}] ${text}`);
                break;
            case 'quote':
                lines.push(...(text || ' ').split('<br>').map(line => `> ${line}`.trimEnd()));
                break;
            case 'callout':
                lines.push(...`${block.emoji ?? '💡'} ${text}`.split('<br>').map(line => `> ${line}`.trimEnd()));
                break;
            case 'code':
                lines.push('```', codeToText(block.content).replace(/\n$/, ''), '```');
                break;
            case 'divider':
                lines.push('---');
                break;
            case 'subpage': {
                const target = block.pageId ? links.pagePath(block.pageId) : null;
                const title = (block.pageId && links.pageTitle(block.pageId)) || 'Ohne Titel';
                lines.push(target ? `📄 [${linkText(title)}](${markdownUrl(target)})` : `📄 ${title}`);
                break;
            }
            case 'image': {
                const target = block.fileId ? links.filePath(block.fileId) : null;
                const name = block.fileName ?? 'Bild';
                lines.push(target ? `![${linkText(name)}](${markdownUrl(target)})` : `*Bild fehlt: ${name}*`);
                if (text) lines.push(`*${text}*`);
                break;
            }
            case 'file': {
                const target = block.fileId ? links.filePath(block.fileId) : null;
                const name = block.fileName ?? 'Datei';
                lines.push(target ? `📎 [${linkText(name)}](${markdownUrl(target)})` : `*Datei fehlt: ${name}*`);
                break;
            }
            default:
                lines.push(text);
        }
    }

    // Leere Textblöcke am Ende nicht als Leerzeilen-Wüste schreiben
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Kopf der Markdown-Datei (YAML-Frontmatter) */
export function frontMatter(fields: Record<string, string | number | null>): string {
    const lines = Object.entries(fields)
        .filter(([, value]) => value !== null && value !== '')
        .map(([key, value]) => `${key}: ${typeof value === 'number' ? value : JSON.stringify(value)}`);
    return `---\n${lines.join('\n')}\n---\n`;
}
