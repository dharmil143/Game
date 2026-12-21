"use client";
/**
 * The home page's live parts: starting a game as an established party, and this browser's saved games. Both run
 * in the browser (src/browser/games.ts); the rest of the home page is static.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { PlayableParty } from "../browser/games";
import type { SaveMeta } from "../browser/store";
import { deleteGameAction, newGameAction } from "./client";
import { listGames } from "../browser/games";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function NewGameForm({ parties }: { parties: readonly PlayableParty[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [starting, start] = useTransition();
  return (
    <form
      className="form-row"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setError(null);
        start(async () => {
          try {
            const id = await newGameAction(String(form.get("seed") ?? ""), String(form.get("party") ?? ""));
            router.push(`/game/?id=${id}`);
          } catch (err) {
            setError(message(err));
          }
        });
      }}
    >
      <label>
        Party
        <select name="party" defaultValue="sdp" required>
          {parties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.shortName}), {p.scope}, {p.federalSeats} federal seats
            </option>
          ))}
        </select>
      </label>
      <label>
        Seed
        <input name="seed" defaultValue="veridia" maxLength={64} />
      </label>
      <button type="submit" className="brass" disabled={starting}>{starting ? "Starting…" : "Start"}</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export function SavedGames() {
  const [games, setGames] = useState<SaveMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listGames().then(
      (g) => live && setGames(g),
      (e: unknown) => live && setError(message(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  async function remove(id: string) {
    await deleteGameAction(id);
    setGames(await listGames());
  }

  return (
    <>
      <p className="note">Kept in this browser only. Clearing this site&apos;s data loses them, and another browser or device has its own.</p>
      {error && <p className="error">Saved games cannot be read in this browser: {error}</p>}
      {games === null ? (
        !error && <p className="muted">Looking for saved games…</p>
      ) : games.length === 0 ? (
        <p className="muted">No saved games yet.</p>
      ) : (
        <ul className="saves">
          {games.map((g) => (
            <li key={g.id}>
              <div>
                <Link className="save-name" href={`/game/?id=${g.id}`}>{g.partyName}</Link>
                <dl className="save-facts">
                  <div><dt>Date</dt><dd>{g.date}</dd></div>
                  <div><dt>Turn</dt><dd>{g.turn}</dd></div>
                  <div><dt>Seed</dt><dd>“{g.seed}”</dd></div>
                </dl>
              </div>
              <button type="button" className="danger small" onClick={() => void remove(g.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
