/* ==================================================================
   Stellar · Titelbild für Projekte und Aufgaben wählen
   Klicken = Foto auswählen, oder ein Foto auf die Fläche ziehen.
   Das Foto landet wie jeder Anhang im Speicherordner („Anhänge/“).
   ================================================================== */

import { useState, type DragEvent } from 'react';
import { filesApi, IMAGE_ACCEPT, isImageFile, pickFile } from '../../api/filesApi';
import { Icon } from '../../components/ui/Icon';

interface CoverFieldProps {
    fileId: number | null;
    onChange: (fileId: number | null) => void | Promise<void>;
}

export const coverUrl = (fileId: number) => filesApi.url(fileId);

export function CoverField({ fileId, onChange }: CoverFieldProps) {
    const [isUploading, setIsUploading] = useState(false);
    const [isDragOver, setIsDragOver] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const upload = async (file: File) => {
        if (!isImageFile(file)) {
            setErrorMessage('Bitte ein Foto wählen (JPG, PNG, HEIC, WebP …).');
            return;
        }
        setErrorMessage(null);
        setIsUploading(true);
        try {
            const stored = await filesApi.upload(file);
            await onChange(stored.id);
        } catch (error) {
            setErrorMessage((error as Error).message);
        } finally {
            setIsUploading(false);
        }
    };

    const choose = async () => {
        const file = await pickFile(IMAGE_ACCEPT);
        if (file) await upload(file);
    };

    const handleDrop = (event: DragEvent) => {
        event.preventDefault();
        setIsDragOver(false);
        const file = event.dataTransfer.files[0];
        if (file) void upload(file);
    };

    const dropProps = {
        onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setIsDragOver(true);
        },
        onDragLeave: () => setIsDragOver(false),
        onDrop: handleDrop,
    };

    return (
        <div className="cover-field">
            {fileId ? (
                <div className={`cover-field-preview ${isDragOver ? 'is-drag-over' : ''}`} {...dropProps}>
                    <img src={coverUrl(fileId)} alt="Titelbild" />
                    <div className="cover-field-actions">
                        <button type="button" className="button button-small" disabled={isUploading} onClick={() => void choose()}>
                            <Icon name="image" size={14} /> {isUploading ? 'Lädt hoch …' : 'Ändern'}
                        </button>
                        <button type="button" className="button button-small" disabled={isUploading} onClick={() => void onChange(null)}>
                            Entfernen
                        </button>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    className={`cover-field-empty ${isDragOver ? 'is-drag-over' : ''}`}
                    disabled={isUploading}
                    onClick={() => void choose()}
                    {...dropProps}
                >
                    <Icon name="image" size={16} />
                    {isUploading ? 'Lädt hoch …' : 'Titelbild hinzufügen – klicken oder Foto hierher ziehen'}
                </button>
            )}
            {errorMessage && <p className="form-error">{errorMessage}</p>}
        </div>
    );
}
