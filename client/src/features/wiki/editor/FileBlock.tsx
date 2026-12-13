/* ==================================================================
   Stellar · Blöcke „Bild“ und „Datei / PDF“
   Die Datei liegt im Speicherordner (Anhänge/) und wird über
   /api/files/:id geladen.
   ================================================================== */

import { useState } from 'react';
import type { Block } from '../../../../../shared/types';
import { filesApi } from '../../../api/filesApi';

export function FileBlock({ block }: { block: Block }) {
    const [showPreview, setShowPreview] = useState(false);
    const [imageFailed, setImageFailed] = useState(false);

    if (!block.fileId) {
        return <div className="block-file is-missing">{block.type === 'image' ? '🖼 Bild fehlt' : '📎 Datei fehlt'}</div>;
    }
    const url = filesApi.url(block.fileId, block.fileName);
    const name = block.fileName ?? 'Datei';

    if (block.type === 'image') {
        if (imageFailed) return <div className="block-file is-missing">🖼 {name} – nicht im Speicherordner gefunden</div>;
        return (
            <figure className="block-image" contentEditable={false}>
                <a href={url} target="_blank" rel="noopener" title="In voller Größe öffnen">
                    <img src={url} alt={name} loading="lazy" onError={() => setImageFailed(true)} />
                </a>
            </figure>
        );
    }

    const isPdf = /\.pdf$/i.test(name);
    return (
        <div className="block-file-wrapper" contentEditable={false}>
            <div className="block-file">
                <span className="block-file-icon">{isPdf ? '📄' : '📎'}</span>
                <a className="block-file-name" href={url} target="_blank" rel="noopener">
                    {name}
                </a>
                {isPdf && (
                    <button type="button" className="button button-small button-ghost" onClick={() => setShowPreview(!showPreview)}>
                        {showPreview ? 'Vorschau schließen' : 'Vorschau'}
                    </button>
                )}
            </div>
            {isPdf && showPreview && <iframe className="block-file-preview" src={url} title={name} />}
        </div>
    );
}
