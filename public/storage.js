export function browserStorage(key) {
  let database;

  function open() {
    if (!('indexedDB' in globalThis)) return Promise.resolve(null);
    if (!database) database = new Promise(resolve => {
      try {
        const request = indexedDB.open(key, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('journal');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return database;
  }

  async function useStore(access, action) {
    const db = await open();
    if (!db) return action(null);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('journal', access);
      const request = action(transaction.objectStore('journal'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error('The browser could not save the journal.'));
      transaction.onerror = () => reject(transaction.error || new Error('The browser could not access the journal.'));
    });
  }

  return {
    read() {
      return useStore('readonly', store => store ? store.get('state') : localStorage.getItem(key));
    },
    write(state) {
      const raw = JSON.stringify(state);
      return useStore('readwrite', store => store ? store.put(raw, 'state') : localStorage.setItem(key, raw));
    },
    clear() {
      return useStore('readwrite', store => store ? store.delete('state') : localStorage.removeItem(key));
    },
  };
}
