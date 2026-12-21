"use client";
/**
 * What the 3D stages share: whether to draw in 3D (only where WebGL works and the player has not chosen flat,
 * remembered per browser under `key`) and the switch between the two. Until the browser has been checked, the mode
 * is null and the stage shows its server-rendered flat view, so the first paint matches the server's.
 */
import { useEffect, useState } from "react";
import { webglAvailable } from "./colours";

export type StageMode = "3d" | "flat";

export function useStageMode(key: string): { mode: StageMode | null; canDraw: boolean; choose: (m: StageMode) => void } {
  const [mode, setMode] = useState<StageMode | null>(null);
  const [canDraw, setCanDraw] = useState(false);
  useEffect(() => {
    const can = webglAvailable();
    setCanDraw(can);
    setMode(can && localStorage.getItem(key) !== "flat" ? "3d" : "flat");
  }, [key]);
  const choose = (m: StageMode) => {
    setMode(m);
    localStorage.setItem(key, m);
  };
  return { mode, canDraw, choose };
}

export function StageToggle({ mode, choose, label, names, className = "stage-toggle" }: {
  mode: StageMode | null;
  choose: (m: StageMode) => void;
  label: string;
  names: Readonly<Record<StageMode, string>>;
  className?: string;
}) {
  return (
    <div className={className} role="group" aria-label={label}>
      <button type="button" aria-pressed={mode === "3d"} onClick={() => choose("3d")}>{names["3d"]}</button>
      <button type="button" aria-pressed={mode === "flat"} onClick={() => choose("flat")}>{names.flat}</button>
    </div>
  );
}
