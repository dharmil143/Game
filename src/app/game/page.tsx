import { Suspense } from "react";
import { GameMessage, GameScreen } from "./GameScreen";

/** A static page for every game: the game is read from the address and loaded in the browser (GameScreen). */
export default function GamePage() {
  return (
    <Suspense fallback={<GameMessage title="Opening your game…" />}>
      <GameScreen />
    </Suspense>
  );
}
