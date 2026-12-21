import Link from "next/link";
import { MAP_LAYERS, isMapLayer, map3dView, mapView, terrainFacts } from "../../../presentation/index";
import { Badge, Ledger, ScreenHead } from "../ui";
import { MapLegend, VeridiaMap } from "../VeridiaMap";
import { MapStage } from "../three/MapStage";
import type { ScreenProps } from "./common";

/** The country at a glance: the eight states under one layer of data, and the chosen state's facts beside them. */
export function MapScreen({ game, gameId, layer, place }: ScreenProps & { layer?: string; place?: string }) {
  const active = isMapLayer(layer) ? layer : "government";
  const map = mapView(game, active);
  const chosen = map.states.find((s) => s.id === place) ?? null;
  const href = (l: string, p: string | null) => `/game/?id=${gameId}&view=map&layer=${l}${p ? `&place=${p}` : ""}`;
  /** Selecting the chosen state again clears the choice. */
  const select = (id: string) => href(active, id === chosen?.id ? null : id);
  const title = `Map of Veridia: ${MAP_LAYERS.find((l) => l.id === active)!.label.toLowerCase()}`;

  return (
    <div className="stack">
      <ScreenHead title="Map of Veridia">
        Eight states, each with its own government and elections. Choose what the map shows, then select a state.
      </ScreenHead>
      <nav className="picker" aria-label="What the map shows">
        {MAP_LAYERS.map((l) => <Link key={l.id} href={href(l.id, chosen?.id ?? null)} aria-current={l.id === active ? "page" : undefined}>{l.label}</Link>)}
      </nav>

      <div className="map-layout">
        <section className="panel map-panel" aria-label="Map">
          <MapStage map={map} relief={map3dView(map)} facts={terrainFacts(game)} hrefs={Object.fromEntries(map.states.map((s) => [s.id, select(s.id)]))} selected={chosen?.id ?? null} title={title}>
            <VeridiaMap map={map} title={title} selected={chosen?.id} hrefFor={select} />
          </MapStage>
          <MapLegend legend={map.legend} />
        </section>

        <aside className="panel map-side" aria-live="polite">
          {chosen ? (
            <>
              <div className="panel-head">
                <h2>{chosen.name}</h2>
                <div className="aside"><Link href={href(active, null)}>All states</Link></div>
              </div>
              <p className="lede">{chosen.caption}</p>
              {(chosen.crisis || chosen.electionSoon) && (
                <div className="moves">
                  {chosen.crisis && <Badge tone={chosen.crisis.severe ? "bad" : "warn"}>{chosen.crisis.title}</Badge>}
                  {chosen.electionSoon && <Badge tone="brass">{chosen.electionSoon}</Badge>}
                </div>
              )}
              <Ledger rows={chosen.facts.map((f) => ({ label: f.label, value: f.value }))} />
              <div className="moves map-links">
                <Link className="button secondary small" href={`/game/?id=${gameId}&view=states&place=${chosen.id}`}>Economy and services</Link>
                <Link className="button secondary small" href={`/game/?id=${gameId}&view=parliament&place=${chosen.id}`}>Legislature</Link>
              </div>
            </>
          ) : (
            <>
              <h2>The states</h2>
              <p className="lede">Select a state on the map or below.</p>
              <ul className="plain map-list">
                {map.states.map((s) => (
                  <li key={s.id}>
                    <Link href={href(active, s.id)}>{s.name}</Link>
                    <span className="muted small">{s.caption}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
