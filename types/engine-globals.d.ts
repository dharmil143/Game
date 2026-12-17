/**
 * The only host globals the engine may use beyond ES2022, for tsconfig.engine.json (which has no DOM or Node
 * types). structuredClone exists in every runtime the engine targets: Node, browsers, workers.
 */
declare function structuredClone<T>(value: T): T;
