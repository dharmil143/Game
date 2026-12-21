# Plan: terrain and natural features on the 3D map (done)

The 3D map becomes a landscape: mountains, a river, lakes, forests, farmland, cities and ports. Data layers move
off height: each layer tints the states (as the flat map does), and scale layers raise a pillar at each capital
whose height is the value.

## Where things come from

- **Fixed geography** (hand-placed in `presentation/terrain.ts`, like the map's borders): mountain ranges (the
  Highlands spine, Westland and Northland hills, Eastland's coastal hills), the river's course (from a Highlands
  reservoir through Veridia City in Centralia and Ostford in Riverland to the sea), the lakes, and each capital's
  site (Port Kessel and Bellhaven on the coast, Veridia City and Ostford on the river).
- **The live economy** (from the game state each quarter): city size from the state's population, farmland cover
  from agriculture's share of output, tower heights from technology's share, forest thinned by technology. As the
  economy shifts, the land follows; the same hashes decide where things go, so a higher share only adds fields.
- **Nothing random**: noise and scatter are hashes of their position, as the map's borders are.

## Shape of the code

- `presentation/mapShapes.ts`: the map's geometry with no engine imports (split out of `map.ts`, which re-exports
  it), so a client component can import it.
- `presentation/terrain.ts`: `buildTerrain(facts)` from a few numbers per state (`TerrainFacts`, made on the
  server by `terrainFacts(game)`); the heightfield, biomes, river, lakes, trees, fields, cities and piers, in
  scene units. Run in the browser: the server sends the facts, not the terrain.
- `three/MapScene.tsx`: the terrain mesh with vertex colours tinted per layer, water, river ribbon, lakes,
  instanced trees, fields and buildings, draped borders, pillars and the existing markers and labels at the cities.
- Terrain colours are tokens (`--terrain-*` in tokens.css).

## Tests

Heights deterministic, land above the sea and sea below; the Highlands highest on average; the river starts in
the Highlands, passes through Centralia and Riverland, runs downhill and reaches the sea; lakes on land and level;
each city in its own state, ports by the coast, river cities by the river; no trees or fields in water or cities;
more farmland in Southland than Centralia; the land grows with the economy (more fields with a larger
agriculture share, more buildings with a larger population).
