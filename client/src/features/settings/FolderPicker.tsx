/* ==================================================================
   Stellar · Ordnerauswahl für den Speicherordner
   Zeigt die Ordner auf dem Server (bzw. im Container) an – der Browser
   selbst darf aus Sicherheitsgründen keine Serverpfade auswählen.
   ================================================================== */

import { useEffect, useState } from 'react';
import type { FolderListing } from '../../../../shared/types';
import { storageApi } from '../../api/filesApi';
import { Modal } from '../../components/ui/Modal';

interface FolderPickerProps {
    initialPath: string;
    onSelect: (path: string) => void;
    onClose: () => void;
}

export function FolderPicker({ initialPath, onSelect, onClose }: FolderPickerProps) {
    const [listing, setListing] = useState<FolderListing | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [newFolderName, setNewFolderName] = useState('');

    const open = (path?: string) => {
        setError(null);
        storageApi
            .folders(path)
            .then(setListing)
            .catch((loadError: Error) => setError(loadError.message));
    };

    useEffect(() => open(initialPath || undefined), [initialPath]);

    const join = (parent: string, name: string) => (parent.endsWith('/') || parent.endsWith('\\') ? parent + name : `${parent}/${name}`);

    const createFolder = async () => {
        if (!listing || !newFolderName.trim()) return;
        try {
            setListing(await storageApi.createFolder(listing.path, newFolderName.trim()));
            setNewFolderName('');
        } catch (createError) {
            setError((createError as Error).message);
        }
    };

    return (
        <Modal title="Speicherordner wählen" onClose={onClose}>
            {error && <div className="banner banner-warning">{error}</div>}
            {listing && (
                <div className="folder-picker">
                    <div className="folder-picker-path">
                        <code>{listing.path}</code>
                    </div>
                    <div className="folder-picker-list">
                        {listing.parent && (
                            <button type="button" className="folder-picker-item" onClick={() => open(listing.parent!)}>
                                ⬆️ <span>.. (eine Ebene höher)</span>
                            </button>
                        )}
                        {listing.folders.length === 0 && <p className="muted folder-picker-empty">Keine Unterordner</p>}
                        {listing.folders.map(folder => (
                            <button key={folder} type="button" className="folder-picker-item" onClick={() => open(join(listing.path, folder))}>
                                📁 <span>{folder}</span>
                            </button>
                        ))}
                    </div>
                    <form
                        className="folder-picker-new"
                        onSubmit={event => {
                            event.preventDefault();
                            void createFolder();
                        }}
                    >
                        <input
                            className="input"
                            placeholder="Neuer Ordner, z. B. Stellar"
                            value={newFolderName}
                            onChange={event => setNewFolderName(event.target.value)}
                        />
                        <button type="submit" className="button" disabled={!newFolderName.trim()}>
                            Anlegen
                        </button>
                    </form>
                    <div className="form-actions">
                        <button type="button" className="button" onClick={onClose}>
                            Abbrechen
                        </button>
                        <button type="button" className="button button-primary" onClick={() => onSelect(listing.path)}>
                            Diesen Ordner verwenden
                        </button>
                    </div>
                </div>
            )}
        </Modal>
    );
}
