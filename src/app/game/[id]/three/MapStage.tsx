"use client";
/**
 * The map's stage: the 3D relief when the browser can draw it and the player has not chosen the flat map, the SVG
 * otherwise. The SVG arrives rendered by the server, so it shows first, stands in while three.js loads (lazily:
 * only this screen pays for it) and is what browsers without WebGL keep. The choice is remembered per browser.
 */
import { Suspense, lazy, type ReactNode } from "react";
import Link from "next/link";
import type { Map3DView, MapView, TerrainFacts } from "../../../../presentation/index";
import { STAGE_WORDS } from "../../../../presentation/stage3d";
import { StageToggle, useStageMode } from "./stage";

const MapScene = lazy(() => import("./MapScene"));

export function MapStage({ map, relief, facts, hrefs, selected, title, children }: {
  map: MapView;
  relief: Map3DView;
  /** What the land is built from (terrainFacts): built here in the browser, not sent whole. */
  facts: TerrainFacts;
  /** Where selecting each state leads. */
  hrefs: Record<string, string>;
  selected: string | null;
  title: string;
  /** The flat map. */
  children: ReactNode;
}) {
  const { mode, canDraw, choose } = useStageMode("veridia.mapMode");

  return (
    <div className="map-stage">
      {canDraw && <StageToggle mode={mode} choose={choose} label={STAGE_WORDS.map.label} names={STAGE_WORDS.map} className="stage-toggle map-mode" />}
      {mode === "3d" ? (
        <>
          <Suspense fallback={children}>
            <div className="map3d" role="img" aria-label={title}>
              <MapScene map={map} relief={relief} facts={facts} hrefs={hrefs} selected={selected} />
            </div>
          </Suspense>
          <nav className="map3d-keys" aria-label={STAGE_WORDS.map.states}>
            <ul>{map.states.map((s) => <li key={s.id}><Link href={hrefs[s.id]!}>{s.name}: {s.caption}</Link></li>)}</ul>
          </nav>
        </>
      ) : children}
    </div>
  );
}
