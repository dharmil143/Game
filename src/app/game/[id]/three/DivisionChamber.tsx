"use client";
/**
 * A division acted out in the 3D chamber, beside the bill's division bar: press play and the house divides, ayes to
 * the lobby on the Speaker's right, noes to the left, abstainers staying put. Shown only in 3D mode (the chamber's
 * setting, shared with the Parliament screen); the bar above says the same in flat mode. The scene loads lazily.
 */
import { Suspense, lazy, useState } from "react";
import type { DivisionStage } from "../../../../presentation/index";
import { StageToggle, useStageMode } from "./stage";

const ChamberScene = lazy(() => import("./ChamberScene"));

export function DivisionChamber({ stage, title, forecast = false }: { stage: DivisionStage; title: string; forecast?: boolean }) {
  const { mode, canDraw, choose } = useStageMode("veridia.chamberMode");
  const [run, setRun] = useState(0);
  const [done, setDone] = useState(false);
  if (!canDraw) return null;

  const play = () => { setDone(false); setRun((r) => r + 1); };
  const reset = () => { setDone(false); setRun(0); };
  const verb = forecast ? "As forecast: " : "";

  return (
    <div className="division-chamber">
      <div className="stage-bar">
        {mode === "3d" && (
          <div className="moves">
            <button type="button" className="button small" onClick={play}>{run > 0 ? "Divide again" : forecast ? "Watch the forecast division" : "Watch the division"}</button>
            {run > 0 && <button type="button" className="button secondary small" onClick={reset}>Back to the benches</button>}
          </div>
        )}
        <StageToggle mode={mode} choose={choose} label="Chamber style" names={{ "3d": "3D chamber", flat: "Seats only" }} />
      </div>
      {mode === "3d" && (
        <Suspense fallback={<div className="chamber3d" aria-hidden />}>
          <div className="chamber3d" role="img" aria-label={`${title}. ${verb}${stage.summary}`}>
            <ChamberScene
              chamber={stage.chamber}
              view={stage.view}
              division={stage}
              run={run}
              onDone={() => setDone(true)}
              idle={run === 0 ? "Press play to see the house divide." : done ? `${verb}${stage.summary}` : "The house is dividing…"}
            />
          </div>
        </Suspense>
      )}
    </div>
  );
}
