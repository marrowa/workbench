let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('dev-workbench-books', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('books', {keyPath: 'id'});
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('请关闭其他工作台标签页后再打开书库。'));
    }).catch(error => { database = null; throw error; });
  }
  return database;
}

async function read(store, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = operation(db.transaction(store).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(stores, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('书库写入已取消。'));
    try { operation(transaction); }
    catch (error) { transaction.abort(); reject(error); }
  });
}

export const listBooks = () => read('books', store => store.getAll());
export const getBookFile = (id, converted = false) => read('files', store => store.get(converted ? `${id}:reading` : id));

export function addBook(book, file) {
  return write(['books', 'files'], transaction => {
    transaction.objectStore('books').add(book);
    transaction.objectStore('files').add(file, book.id);
  });
}

export function updateBook(id, values, readingFile) {
  return write(readingFile ? ['books', 'files'] : ['books'], transaction => {
    const books = transaction.objectStore('books');
    const request = books.get(id);
    request.onsuccess = () => {
      if (!request.result) { transaction.abort(); return; }
      books.put({...request.result, ...values});
      if (readingFile) transaction.objectStore('files').put(readingFile, `${id}:reading`);
    };
  });
}

export function deleteBook(id) {
  return write(['books', 'files'], transaction => {
    transaction.objectStore('books').delete(id);
    const files = transaction.objectStore('files');
    files.delete(id);
    files.delete(`${id}:reading`);
  });
}
