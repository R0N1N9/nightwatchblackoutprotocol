# NightWatch: Blackout

A NightWatch game. The IP bible is `R0N1N9/nightwatch`: read its `CLAUDE.md` and `canon/pillars.md` before changing
gameplay, names or the look. New content goes into the bible as [PROPOSED].

- Source is in `src/` (plain script parts concatenated in the order listed in `build.mjs`, then bundled by esbuild).
  `index.html` is the built, self-contained game: rebuild it with `npm run build` after every source change and commit both.
- The build imports the hero rig, master toon material, VX-7 model and grade/ink shader from the nightwatch checkout,
  and a few Sniper Cell modules (`R0N1N9/snipercellnightwatch`) through the render studio's `/sc/` paths.
  Set `NIGHTWATCH_DIR` / `SNIPERCELL_DIR` if they aren't sibling checkouts.
- `window.__bp` is a test hook for headless checks; `window.__bpNoRender = true` runs the simulation without drawing.
