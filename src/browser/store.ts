/**
 * Where saved games live: in the visitor's own browser. A save is the engine's own JSON (`serializeGame`) plus a
 * little metadata for the list of games. `IdbStore` keeps them in IndexedDB (database "veridia": a "meta" store
 * for the list and a "games" store for the JSON, both keyed by the game id); `MemoryStore` keeps them in memory,
 * for tests and for a browser with no IndexedDB (private windows in some browsers), where games last until the tab
 * closes.
 *
 * Saving is compare-and-set on the turn: `save(meta, json, expectedTurn)` writes only if the stored game is still
 * at `expectedTurn` (null: only if there is none), and throws StaleSaveError otherwise. That is what makes "one
 * quarter per page" hold, even with the game open in two tabs: IdbStore reads and writes in one readwrite
 * transaction, and IndexedDB runs overlapping readwrite transactions one at a time.
 */

export interface SaveMeta {
  id: string;
  partyId: string;
  partyName: string;
  turn: number;
  date: string;
  seed: string;
  /** ISO time of the last save. */
  savedAt: string;
}

export interface SaveStore {
  /** Every save's metadata, newest first. */
  list(): Promise<SaveMeta[]>;
  /** The save's metadata alone (cheap), or null if there is none with that id. */
  head(id: string): Promise<SaveMeta | null>;
  /** The save's game JSON, or null if there is none with that id. */
  load(id: string): Promise<string | null>;
  /** Write the save if the stored one is at `expectedTurn` (null: if there is none); else throw StaleSaveError. */
  save(meta: SaveMeta, json: string, expectedTurn: number | null): Promise<void>;
  remove(id: string): Promise<void>;
}

export class StaleSaveError extends Error {
  constructor(readonly id: string, readonly storedTurn: number | null) {
    super(storedTurn === null ? "This game no longer exists." : `This game is already at turn ${storedTurn}.`);
    this.name = "StaleSaveError";
  }
}

/** Save ids are generated here (UUIDs); anything else, such as a hand-edited link, finds nothing. */
export const isSaveId = (id: string | null | undefined): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

const newestFirst = (a: SaveMeta, b: SaveMeta) => b.savedAt.localeCompare(a.savedAt);

function checkTurn(id: string, stored: SaveMeta | null | undefined, expectedTurn: number | null): void {
  const storedTurn = stored?.turn ?? null;
  if (storedTurn !== expectedTurn) throw new StaleSaveError(id, storedTurn);
}

export class MemoryStore implements SaveStore {
  private readonly saves = new Map<string, { meta: SaveMeta; json: string }>();

  async list(): Promise<SaveMeta[]> {
    return [...this.saves.values()].map((s) => s.meta).sort(newestFirst);
  }
  async head(id: string): Promise<SaveMeta | null> {
    return this.saves.get(id)?.meta ?? null;
  }
  async load(id: string): Promise<string | null> {
    return this.saves.get(id)?.json ?? null;
  }
  async save(meta: SaveMeta, json: string, expectedTurn: number | null): Promise<void> {
    checkTurn(meta.id, this.saves.get(meta.id)?.meta, expectedTurn);
    this.saves.set(meta.id, { meta, json });
  }
  async remove(id: string): Promise<void> {
    this.saves.delete(id);
  }
}

const DB = "veridia";
const META = "meta";
const GAMES = "games";

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("The save was not written."));
  });

export class IdbStore implements SaveStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(META, { keyPath: "id" });
        request.result.createObjectStore(GAMES);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  }

  private async read<T>(store: string, get: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return done(get((await this.open()).transaction(store, "readonly").objectStore(store)));
  }

  async list(): Promise<SaveMeta[]> {
    return (await this.read(META, (s) => s.getAll() as IDBRequest<SaveMeta[]>)).sort(newestFirst);
  }
  async head(id: string): Promise<SaveMeta | null> {
    return (await this.read(META, (s) => s.get(id) as IDBRequest<SaveMeta | undefined>)) ?? null;
  }
  async load(id: string): Promise<string | null> {
    return (await this.read(GAMES, (s) => s.get(id) as IDBRequest<string | undefined>)) ?? null;
  }
  async save(meta: SaveMeta, json: string, expectedTurn: number | null): Promise<void> {
    const tx = (await this.open()).transaction([META, GAMES], "readwrite");
    const written = finished(tx);
    const stored = await done(tx.objectStore(META).get(meta.id) as IDBRequest<SaveMeta | undefined>);
    try {
      checkTurn(meta.id, stored, expectedTurn);
    } catch (e) {
      tx.abort();
      await written.catch(() => undefined);
      throw e;
    }
    tx.objectStore(META).put(meta);
    tx.objectStore(GAMES).put(json, meta.id);
    await written;
  }
  async remove(id: string): Promise<void> {
    const tx = (await this.open()).transaction([META, GAMES], "readwrite");
    tx.objectStore(META).delete(id);
    tx.objectStore(GAMES).delete(id);
    await finished(tx);
  }
}
