"use client";
/**
 * The map's stage: the 3D relief when the browser can draw it and the player has not chosen the flat map, the SVG
 * otherwise. The SVG arrives rendered by the server, so it shows first, stands in while three.js loads (lazily:
 * only this screen pays for it) and is what browsers without WebGL keep. The choice is remembered per browser.
 */
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Map3DView, MapView } from "../../../../presentation/index";
import { webglAvailable } from "./colours";

const MapScene = lazy(() => import("./MapScene"));
const KEY = "veridia.mapMode";

export function MapStage({ map, relief, hrefs, selected, title, children }: {
  map: MapView;
  relief: Map3DView;
  /** Where selecting each state leads. */
  hrefs: Record<string, string>;
  selected: string | null;
  title: string;
  /** The flat map. */
  children: ReactNode;
}) {
  const [mode, setMode] = useState<"3d" | "flat" | null>(null);
  const [canDraw, setCanDraw] = useState(false);

  useEffect(() => {
    const can = webglAvailable();
    setCanDraw(can);
    setMode(can && localStorage.getItem(KEY) !== "flat" ? "3d" : "flat");
  }, []);

  const choose = (m: "3d" | "flat") => {
    setMode(m);
    localStorage.setItem(KEY, m);
  };

  return (
    <div className="map-stage">
      {canDraw && (
        <div className="map-mode" role="group" aria-label="Map style">
          <button type="button" aria-pressed={mode === "3d"} onClick={() => choose("3d")}>Relief</button>
          <button type="button" aria-pressed={mode === "flat"} onClick={() => choose("flat")}>Flat</button>
        </div>
      )}
      {mode === "3d" ? (
        <>
          <Suspense fallback={children}>
            <div className="map3d" role="img" aria-label={title}>
              <MapScene map={map} relief={relief} hrefs={hrefs} selected={selected} />
            </div>
          </Suspense>
          <nav className="visually-hidden" aria-label="States">
            <ul>{map.states.map((s) => <li key={s.id}><Link href={hrefs[s.id]!}>{s.name}: {s.caption}</Link></li>)}</ul>
          </nav>
        </>
      ) : children}
    </div>
  );
}
