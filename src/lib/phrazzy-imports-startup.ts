import { ensurePhrazzyImportsFolderLinked } from '@/lib/phrazzy-imports-folder';
import { useFlashcardsStore } from '@/store/flashcards-store';

export type PhrazzyImportsStartupResult = 'skip' | 'ok' | 'need_permission';

/**
 * Silent check after init: resolve PhrazzyImports folder or signal that the system folder picker is needed.
 */
export async function runPhrazzyImportsStartupEnsure(): Promise<PhrazzyImportsStartupResult> {
  const { zipAutoImportDirectoryUri, setZipAutoImportDirectoryUri, syncZipAutoImportNow } =
    useFlashcardsStore.getState();
  const result = await ensurePhrazzyImportsFolderLinked(zipAutoImportDirectoryUri);
  if (result.status === 'skip') {
    return 'skip';
  }
  if (result.status === 'need_permission') {
    return 'need_permission';
  }
  if (result.status === 'ok' && result.folderUri !== zipAutoImportDirectoryUri) {
    await setZipAutoImportDirectoryUri(result.folderUri);
    await syncZipAutoImportNow();
  }
  return 'ok';
}
