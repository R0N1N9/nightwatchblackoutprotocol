# NightWatch: Blackout

A NightWatch game: asymmetric stealth for phones and desktop, one or two players.

- **NightWatch agents** (third person, over the shoulder, as in Yard Drill): VX-7 Lantern (suppressed), kneel and prone,
  white-phosphor NODs, EMP, active camo, silent takedowns. Breach 2 of 3 SENTINEL uplinks before the Batch Window closes.
- **Warden contractors** (first person, as in Sniper Cell: NightWatch's co-op): SC-4 Sentry carbine with a weapon light,
  frag, Sparrow spotting drone, motion tracker. Hold the uplinks.
- **Lights:** every lamp can be shot out (or killed by EMP) and flickers back on after 30 s. Breaker boxes on the walls
  switch every lamp back on, then need 45 s to recharge.
- **AI** follows the canon alert ladder (? suspicious, ! detected, (•) radioing; the call lands 1.5 s later unless the
  Warden is dropped or jammed). Difficulty: Recruit · Operative · Ghost.
- **Modes:** solo with AI teammates, co-op as agents or as Wardens, or versus. Online play uses the claude.ai room
  service when the page is opened as a Claude artifact, and PeerJS (WebRTC) when it is hosted anywhere else.

## Look

Built on the NightWatch IP bible (`R0N1N9/nightwatch`): the hero rig (`tools/render/hero-avatar.js`) for both factions
(Warden recoloured the canon way: grey digital, black hard kit, red visor slit), the master toon material, the VX-7 model,
the grade + depth-ink shader (`tools/render/grade.js`), the Batch Window night theme, the white-phosphor NV shader and
IR armbands that flare through the tubes, and the NightWatch UI (Rajdhani + JetBrains Mono, cut-corner glass panels).

## Build

`index.html` is one self-contained file built from `src/`:

```
npm install
NIGHTWATCH_DIR=/path/to/nightwatch SNIPERCELL_DIR=/path/to/snipercellnightwatch npm run build
```

Both directories default to sibling checkouts (`../nightwatch`, `../snipercellnightwatch`). Quality tiers follow Yard Drill (High / Med / Low); Low keeps the cel
shading and drops the post, ink and shadows. Resolution adapts on slow devices.
