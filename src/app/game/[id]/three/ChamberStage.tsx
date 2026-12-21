"use client";
/**
 * The chamber's stage on the Parliament screen: the 3D chamber above the seat strip when the browser can draw it
 * and the player has not chosen flat. The strip (server-rendered, the children) stays in both modes, since it
 * carries the majority line; the scene loads lazily, so only screens with a chamber pay for three.js.
 */
import { Suspense, lazy, type ReactNode } from "react";
import type { Chamber3DView, ChamberView } from "../../../../presentation/index";
import { STAGE_WORDS, chamberSceneLabel } from "../../../../presentation/stage3d";
import { StageToggle, useStageMode } from "./stage";

const ChamberScene = lazy(() => import("./ChamberScene"));

export function ChamberStage({ chamber, view, children }: { chamber: ChamberView; view: Chamber3DView; children: ReactNode }) {
  const { mode, canDraw, choose } = useStageMode("veridia.chamberMode");
  return (
    <div className="chamber-stage">
      {canDraw && (
        <div className="stage-bar">
          <StageToggle mode={mode} choose={choose} label={STAGE_WORDS.chamber.label} names={STAGE_WORDS.chamber} />
        </div>
      )}
      {mode === "3d" && (
        <Suspense fallback={<div className="chamber3d" aria-hidden />}>
          <div className="chamber3d" role="img" aria-label={chamberSceneLabel(chamber)}>
            <ChamberScene chamber={chamber} view={view} />
          </div>
        </Suspense>
      )}
      {children}
    </div>
  );
}
