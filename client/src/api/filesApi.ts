/* ==================================================================
   Stellar · Dateien hochladen und Speicherordner verwalten
   ================================================================== */

import type { FolderListing, StorageStatus, StoredFile } from '../../../shared/types';
import { ApiError, http } from './http';

/** Endungen, die der Server annimmt (für den Dateiauswahl-Dialog) */
export const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.avif,.heic,.heif,image/*';
export const FILE_ACCEPT = `.pdf,application/pdf,${IMAGE_ACCEPT}`;

export const filesApi = {
    /** Lädt eine Datei hoch; der Inhalt geht roh, der Name im Header */
    async upload(file: File): Promise<StoredFile> {
        const response = await fetch('/api/files', {
            method: 'POST',
            headers: {
                'Content-Type': file.type || 'application/octet-stream',
                'X-File-Name': encodeURIComponent(file.name || 'Datei'),
            },
            body: file,
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
            throw new ApiError(response.status, (data as { error?: string } | null)?.error ?? `Fehler ${response.status}`);
        }
        return data as StoredFile;
    },
    url: (fileId: number, fileName?: string) => `/api/files/${fileId}${fileName ? `/${encodeURIComponent(fileName)}` : ''}`,
};

export const storageApi = {
    status: () => http.get<StorageStatus>('/api/storage'),
    sync: () => http.post<StorageStatus>('/api/storage/sync'),
    folders: (path?: string) => http.get<FolderListing>(`/api/storage/folders${path ? `?path=${encodeURIComponent(path)}` : ''}`),
    createFolder: (parent: string, name: string) => http.post<FolderListing>('/api/storage/folders', { parent, name }),
};

/** Öffnet den Dateiauswahl-Dialog des Browsers; null = abgebrochen */
export function pickFile(accept: string): Promise<File | null> {
    return new Promise(resolve => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener('cancel', () => resolve(null), { once: true });
        input.click();
    });
}

/** Ist das eine Bilddatei? (sonst als Datei-Block einfügen) */
export const isImageFile = (file: File) => file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|avif|heic|heif)$/i.test(file.name);
