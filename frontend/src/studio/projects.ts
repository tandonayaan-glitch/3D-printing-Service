/** Paint projects, kept in this browser (IndexedDB). Nothing is sent to the server. */
export interface Project {
  id: string; name: string; updated: number; palette: string[]; paint: Uint8Array;
  /** The opened 3MF, byte for byte, or the bare mesh for STL and practice shapes. */
  file?: ArrayBuffer; triangles?: Float32Array;
}

const STORE = 'projects';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('a1studio-paint', 1);
    request.onupgradeneeded = () => void request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('This browser will not store projects'));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(new Error('Could not save: browser storage may be full or blocked'));
    });
  } finally { db.close(); }
}

export const listProjects = () => run<Project[]>('readonly', (s) => s.getAll()).then((all) => all.sort((a, b) => b.updated - a.updated));
export const saveProject = (project: Project) => run('readwrite', (s) => s.put(project));
export const deleteProject = (id: string) => run('readwrite', (s) => s.delete(id));
