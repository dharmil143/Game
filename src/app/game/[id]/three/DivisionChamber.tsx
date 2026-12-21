"use client";
/**
 * A division acted out in the 3D chamber, beside the bill's division bar: press play and the house divides, ayes to
 * the lobby on the Speaker's right, noes to the left, abstainers staying put. Shown only in 3D mode (the chamber's
 * setting, shared with the Parliament screen); the bar above says the same in flat mode. The scene loads lazily.
 */
import { Suspense, lazy, useState } from "react";
import type { DivisionStage } from "../../../../presentation/index";
import { STAGE_WORDS } from "../../../../presentation/stage3d";
import { StageToggle, useStageMode } from "./stage";

const ChamberScene = lazy(() => import("./ChamberScene"));

/** `words` from divisionSceneWords: the scene's name, the result sentence and the play button. */
export function DivisionChamber({ stage, words }: { stage: DivisionStage; words: { title: string; result: string; watch: string } }) {
  const { mode, canDraw, choose } = useStageMode("veridia.chamberMode");
  const [run, setRun] = useState(0);
  const [done, setDone] = useState(false);
  if (!canDraw) return null;

  const play = () => { setDone(false); setRun((r) => r + 1); };
  const reset = () => { setDone(false); setRun(0); };

  return (
    <div className="division-chamber">
      <div className="stage-bar">
        {mode === "3d" && (
          <div className="moves">
            <button type="button" className="button small" onClick={play}>{run > 0 ? STAGE_WORDS.division.again : words.watch}</button>
            {run > 0 && <button type="button" className="button secondary small" onClick={reset}>{STAGE_WORDS.division.reset}</button>}
          </div>
        )}
        <StageToggle mode={mode} choose={choose} label={STAGE_WORDS.chamber.label} names={STAGE_WORDS.chamber} />
      </div>
      {mode === "3d" && (
        <Suspense fallback={<div className="chamber3d" aria-hidden />}>
          <div className="chamber3d" role="img" aria-label={`${words.title}. ${words.result}`}>
            <ChamberScene
              chamber={stage.chamber}
              view={stage.view}
              division={stage}
              run={run}
              onDone={() => setDone(true)}
              idle={run === 0 ? STAGE_WORDS.division.ready : done ? words.result : STAGE_WORDS.division.dividing}
            />
          </div>
        </Suspense>
      )}
    </div>
  );
}
