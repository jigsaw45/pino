# Wamdarius — World Redesign: "Neon Rain"

Status: **active — first build delivered 2026-12-22** (R0–R3 vertical slice
for Mirror + Electric Lane plus Lantern Row, The Cut, The Hollow, The Rail and
alleys). Supersedes `PLAN-WORLD-LOOK.md` as the active visual direction; the
look pass stays as baseline commit `4d7e0c4` (78 props, 178 draws, 280k tris)
and its licence cleanup stays in force. See §11 for owner decisions and the
implementation log, and §12 for the remaining phases.

**Why this plan exists.** The look pass made the existing district legal and
lit, but it kept the same 96 × 96 m flat cross grid, three repeated brick
buildings and a sparse scatter of props. This plan is a ground-up rebuild: a
new district shape and footprint, new engine capabilities (heights, stairs,
interiors, OBB colliders), a dense premium model kit plus bespoke hero assets,
rain/reflection/atmosphere systems, and a creature redesign that belongs in it.

**"No limits" means:** no artificial 60 fps-on-integrated-GPU cap on the main
visual target; paid asset packs, Blender, and dev tools are allowed; the
High tier targets this machine (**i7-10700K, GTX 1070 8 GB, 16 GB RAM**), with
Ultra for photo mode and a best-effort Low tier for the UHD 630. The only real
limits: licence-clean assets, the server still owns the simulation, no runtime
npm dependencies and no build step, and no other living beings in the world
(machines only — see §1.2).

---

## 1. The vision

### 1.1 One paragraph

**"Neon Rain — The Last Light District."** A dense, vertical, rain-soaked
cyberpunk quarter at the edge of midnight, where the city kept running after
everyone left. Wamdarius is the only living thing here. The lights are still
on: a giant holographic koi school circles a lantern spire above a flooded
mirror plaza, an automatic tram glides along an elevated rail with nobody
aboard, a noodle stall steams under hanging lanterns, a pachinko parlor blinks
at the end of a narrow alley, and rain runs down every sign into puddles that
hold the whole city upside down. Every surface, sign, cable, drain, rooftop and
storefront is a modelled thing. The mood is melancholy, warm, electric and
curious — the world is worth exploring slowly because every corner is dressed.

### 1.2 Design pillars

1. **Dense and vertical.** Every camera height has three layers of detail:
   ground-level street dressing, mid-height signage/awnings/balconies/fire
   escapes, and rooftop/skyline machinery. Walkable heights (street, canal
   quay, elevated tram deck, interiors) replace the flat plate.
2. **Rain is the star.** Wet PBR ground, real planar reflections in the plaza
   and canal, animated ripples, splashes, runoff, drips from awnings, steam,
   mist, light shafts, lightning, and rain-streaked neon. Weather drives the
   lighting grade and the sound bed.
3. **Every detail is a model.** No grey boxes, no naked primitives, no empty
   storefronts. Signs have brackets and cables; stalls have pots, bottles and
   steam; roofs have tanks, vents, dishes and laundry lines; walls have pipes,
   meters, stickers, grime and posters.
4. **Alive with machines, not people.** Holographic koi, delivery drones, a
   looping automatic tram, robotic sweepers, vending machines, animated
   billboards, servo doors, cooling fans. No NPCs, no crowds, no other
   animals — Wamdarius is alone, and the prompt/grounding text will say
   exactly that ("the city runs itself; there are no other people or animals").
5. **A stage built around Wamdarius.** Landmarks exist because his actions
   need them: a noodle bar he can eat at, a dry nook he sleeps in, a rain
   barrel and flooded plaza he drinks from, a berry garden he forages, an
   arcade and cafe he disappears into, a gallery for the things he keeps.

### 1.3 Mood, palette, weather, time

- **Time:** keep 1 real hour = 1 in-world day, but author five weather grades:
  deep night rain (signature, 20:00–04:00), pre-dawn drizzle with fog
  (04:00–06:30), overcast grey-blue day (06:30–17:00), amber smog sunset
  (17:00–19:30), neon dusk downpour (19:30–20:00). Midnight is the hero look.
- **Palette:** ink/indigo shadows `#070b18`–`#141d38`; wet slate `#101826`;
  neon cyan `#35d7ff`, magenta `#ff4fd8`, vermilion-orange `#ff7a3d`, warm
  lantern `#ffcf8a`, jade `#2fd6a5`, acid yellow `#f2e14c`. Never more than
  three neon hues in one frame.
- **Weather model:** `state.weather = { rain: 0..1, fog: 0..1, wind: 0..1, lightningAt }`
  in simulation state, rendered by the client and referenced by the brief.
  Rain intensity ramps with clock keys and a slow noise so it never loops
  visibly.

### 1.4 Now vs redesign

| | Now (look pass) | Redesign |
| --- | --- | --- |
| Footprint | 96 × 96 m flat cross grid, 4 identical square blocks | ~160 × 160 m asymmetric district, 6 named zones + 4 interiors + alleys |
| Walkable surfaces | one Y level | street + sloped canal quay (y 0.3) + elevated rail deck (y 6.0) + interior portals |
| Buildings | 3 repeated brick GLBs, scaled | 10+ hero buildings + modular facade kit, 40+ dressed storefronts, 12 rooftop kits |
| Props | 78 total, 9 models | 400–700 props, 150+ unique models + procedural/hero assets |
| Creature | generic Quaternius base humanoid | "The Rain Walker": hooded coat, scarf, satchel, glowing lantern, same 65-joint rig + 43-clip library |
| Ground | flat textured planes + circle puddles | wet normal-mapped asphalt, flooded mirror plaza, canal water, curbs, grates, decals, puddles with ripples |
| Atmosphere | fog + HDRI + glow points | rain streaks/splashes, planar reflections, volumetric cones, steam, mist sheets, lightning, holo signs |
| Lighting | ACES + env + 2 point lights | zone light recipes, 8–12 live local lights, 1–2 shadow maps, bloom/grade/SMAA, Ultra GTAO/DOF |
| Life | none | holo-koi school, drones, looping tram, sweepers, animated billboards, flickering signs |
| Skyline | 36 instanced boxes | authored mega-tower cluster, maglev ring, giant billboards, cloud deck |

---

## 2. The new district: "Neon Rain"

### 2.1 Footprint and topology

- **Footprint:** 160 × 160 m walkable envelope (x −80..80, z −80..80) inside a
  600 m skyline ring. Not a cross: the plaza sits off-centre, a narrow market
  lane bends west, the arcade strip runs north, a sunken canal cuts the south
  and east edges, and an elevated tram deck crosses the north-east.
- **Heights:** street y=0; plaza mirror pool y=−0.12; canal water y=−1.4 with
  quay y=+0.3 (ramps); elevated rail deck y=+6.0 (two stair houses); interiors
  at their own zones via portals.
- **Zones:** `mirror` (plaza), `lantern-row` (market), `electric-lane`
  (arcade/internet cafe), `cut` (canal + quay + post office), `rail` (tram
  deck), `hollow` (Wamdarius's garden nook), `alleys` (service alleys),
  `skyline` (unreachable backdrop).

```text
                           N
   ┌──────────────────────────────────────────────────┐
   │        SKYLINE · MEGA-TOWERS · MAGLEV RING       │
   │   ┌──────────────┐      ┌───────────────────┐    │
   │   │  THE RAIL    │══════╡  ELECTRIC LANE    │    │
   │   │  tram deck   │      │  arcade · karaoke │    │
   │   │  y +6.0      │      │  capsule hotel    │    │
   │   └──────┬───────┘      │  internet cafe    │    │
   │          │ stairs       └─────────┬─────────┘    │
   │   ┌──────┴───────┐      ┌─────────┴─────────┐    │
   │   │ LANTERN ROW  │──────│   THE MIRROR      │────┼──┐
   │   │ night market │      │ flooded plaza     │    │  │
   │   │ noodle bar   │      │ lantern spire     │    │C │
   │   │ stalls/lanterns      │ holo-koi          │    │A │
   │   └──────┬───────┘      └─────────┬─────────┘    │N │
   │          │ alley                  │ ramp         │A │
   │   ┌──────┴───────┐      ┌─────────┴─────────┐    │L │
   │   │ THE HOLLOW   │      │  THE CUT          │────┘  │
   │   │ nook/garden  │      │  quay · post office│      │
   │   └──────────────┘      │  bridges · skiff   │      │
   │                         └───────────────────┘      │
   └──────────────────────────────────────────────────┘
                           S
```

### 2.2 Zone-by-zone

**The Mirror — flooded plaza (spawn, 44 × 44 m).**
- A shallow rain-flooded plaza (mirror pool y −0.12, 2–6 cm deep) around a
  24 m **Lantern Spire**: stacked steel rings, rotating holo-glyph bands, a
  huge cracked circular LED halo behind it. Spawn at its south side.
- A **holographic koi school** (9–13 koi, translucent cyan/vermilion with
  scanline shimmer) slowly circles the spire 6–14 m up, casting faint colored
  glow; one giant koi passes overhead every few minutes.
- Colonnade around the plaza with storefronts, benches, paper-lantern strings,
  puddle reflections of everything. The **Gallery of Kept Things** — a curved
  plinth wall on the east side with spotlighted offering crystals and bronze
  plaques (the old `offering-markers` upgraded).
- Ground: dark wet stone tiles with inlaid glyph ring, drains, low steps,
  four corner rain-chain downspouts.

**Lantern Row — night-market lane (west, 48 × 12 m, 6–8 m wide canyon).**
- 18–24 stalls and shopfronts packed shoulder to shoulder under sagging
  strings of red/orange lanterns, tarps and plastic awnings; steam from pots,
  grills and tea urns; stools, crates, hanging menus with fictional glyphs.
- The **noodle bar** (`restaurant` anchor): open kitchen with bubbling pots,
  counter with six stools, noren curtains, warm interior; Wamdarius can order
  and eat at the counter.
- Rooftop clutter above the lane: AC units, water tanks, laundry lines,
  antennas; neon blade signs stacked three storeys high; cables crossing the
  lane; dangling lanterns; puddles and runoff gutters below.

**Electric Lane — arcade & neon strip (north, 16 × 50 m).**
- **Arcade hall** with glass front revealing lit cabinets, neon tubes,
  claw machines, a change machine; **pachinko parlor** with vertical bulb
  marquee and glowing interior; **karaoke tower** with stacked sign columns;
  **capsule hotel** with lit window grid; vending-machine wall (7 machines
  with different lights: coffee, noodles, drinks, toys, repair kits…).
- **Internet cafe** (`internet-cafe` anchor, north end): the CC-BY metro cafe
  either retextured/re-signed to fit the kit or replaced by a bespoke cyber
  cafe; interior visible, glowing screens, a desk Wamdarius reads at.
- Overhead: braided cable bundles, humming transformers, moving billboard
  with animated fictional ads (`NOODLE 24H`, `DREAM COLA`, `LUCKY CAT`),
  marquee bulbs chasing, occasional arcing sign.

**The Cut — canal & quay (south/east edges).**
- A 5 m wide sunken canal (water y −1.4, dark reflective water shader with
  slow flow, rain rings, floating bottles/paper lanterns, a glowing jellyfish
  hologram drifting beneath); quay at y +0.3 with stone bollards, mooring
  rings and three bridges (one arched footbridge, one steel road bridge, one
  plank bridge).
- Moored **skiff/houseboat** with lit cabin and bobbing motion; a **rain
  collector / hand pump** (`puddle`/drink anchor) and puddles on the quay;
  **post office** (anchor) with brass mailbox row, parcel lockers, warm
  interior, a dispatch drone nest on the roof.
- Canal walls: drainage pipes pouring runoff, ladders, moss, tide lines,
  graffiti, rope, lanterns reflecting in the water.

**The Rail — elevated tram deck (north-east, ~70 × 8 m at y +6.0).**
- Two stair houses (one from Electric Lane, one from the alley) lead to a
  steel deck with railings, overhead catenary, benches, a viewing telescope
  (inspect), planters and wind-blown litter.
- An **automated two-car tram** glides in every ~90 s, stops at the deck with
  lit windows, humming, then continues across the district on the elevated
  viaduct (visible from the plaza and market as a moving light in the sky).
  Boarding is decorative (doors stay closed / it waits 15 s) or a tiny
  round-trip portal loop if cheap (optional stretch).
- Viewing platform looks down on the plaza mirror and the koi — the signature
  photo spot.

**The Hollow — Wamdarius's nook (south-west, 14 × 12 m).**
- A sheltered courtyard between two buildings, open to the sky but dry under
  an awning: a tree growing through broken concrete, hanging string lights,
  berry planters (`berry-bush`), a rain barrel (`puddle`/drink), a dry
  sleeping alcove with folded blankets/cushions (`rest`/`sleep`), a small
  shrine of trinkets Wamdarius has collected, scattered pots, a broken neon
  sign flickering overhead, moss and grass in cracks.

**Back alleys — service corridors.**
- Three narrow alleys linking Lantern Row ↔ The Hollow ↔ The Cut ↔ Electric
  Lane: dumpsters, steam vents, kitchen back doors, pipes, meters, fuse
  boxes, stacked crates, fire escapes overhead, puddles, oil stains,
  graffiti, a lonely vending machine, a robotic floor scrubber that bumps
  into walls and turns around.

**Skyline — unreachable backdrop.**
- 10–14 authored mega-towers 60–160 m tall around the envelope, with window
  grids (randomised lit rooms), giant animated billboards, rooftop antennas,
  water tanks, aviation lights; a **maglev ring** with moving light streaks
  at ~90 m; low cloud deck tinted by city glow; searchlight beams.

### 2.3 Verticality, ramps, portals and interiors

- Walkable graph: ground zones connect via open streets; `cut` quay connects
  by ramps (slope 1:8); `rail` connects by two stair-ramp areas (long flights
  with landings); interiors connect through door portals.
- Door portals: `{ id, at: [x,z], to: [x,z,zone], facing }` on the manifest;
  the simulation moves the body between areas (with a short client fade);
  the creature can wander/drink/eat/read inside interiors.
- Four enterable interiors (8 × 8 to 14 × 10 m each): **cafe** (counter,
  screens, bean bags, windows onto the lane), **noodle bar** (kitchen,
  counter, stools, pots, steam), **arcade hall** (rows of cabinets, claw
  machines, neon wall, change machine), **post office** (counter, lockers,
  sorting wall, mailbox). Each has 15–30 props, its own small light rig, and
  its own sound bed.
- The Hollow is open (no portal). Camera collision remains free-fly; it can
  pass through walls as today.

### 2.4 Gameplay contract mapping

Every protected tag/place stays valid; they move to the new map:

| Tag / place | Where it lives now |
| --- | --- |
| `internet-cafe` | Electric Lane north (cafe building + interior) |
| `restaurant` / `market` | noodle bar in Lantern Row (order/eat at counter) |
| `post-office` / `mail` | The Cut quay, post office + lockers |
| `berry-bush` | The Hollow planters (+ one on the Rail deck) |
| `puddle` / `water` | Mirror pool edge, rain barrel in The Hollow, canal pump, puddles |
| `bench` / `rest` | plaza colonnade, Rail overlook, Lantern Row, The Hollow |
| `neon` / `shop` / `tower` / `street` | Electric Lane, plaza frontage, towers, quay |
| `inspect` | every prop (all affordances unchanged: `inspect`, `sit`, `look`, `reach`) |

- `places` becomes the zone/tag vocabulary the newsletters can use:
  `street, neon, mirror, lantern-row, electric-lane, cut, rail, hollow,
  internet-cafe, restaurant, post-office, market, shop, tower`.
- All 92 → new prop budget: 350–700 props, `MAX_PROPS` raised to 2000.
  `offeringSpot` picks anchors per zone with 8–20 m reachability and respects
  heights/portals; smoke test verifies reachable spots.
- Grounding/prompt updates: the observation text names the new landmarks and
  states exactly what is machine-made (tram, drones, koi hologram, koi no
  people/animals). `narrative.js` / `brain.js` wording for zone names updated.
- Weather: `state.weather` persisted (rain/fog/wind/lightningAt) and ticked
  with the clock; the brief mentions "rain", "fog", "wind", "heat lightning"
  so his moods and journal can react. (Small scoring hook, optional.)

### 2.5 Offerings upgrade

- Kept offerings become **faceted crystal clusters** (3–5 shards, refraction-
  like shader with inner glow, additive core, ground ring, faint vertical light
  shaft). Visitor-coloured.
- **The Gallery of Kept Things** in the plaza: a curved dark plinth wall with
  brass plaques — each kept offering shows a proxy crystal in a dedicated
  niche, its text engraved (escaped, truncated) and its visitor's standing
  tier as a small glyph. Cap the wall at 48 niches; older ones rotate to a
  tablet at the end. The physical crystal also stays where it was kept.
- Golden guidance arrow and rings restyled to match; offering spawn effects
  (rising motes, ring pulse when noticed).

---

## 3. Models and detail inventory ("every little detail")

### 3.1 Asset strategy

**Primary kit (paid, best density-per-effort):**

| Pack | Price (verified 2026-12-22) | What it gives us | Licence handling |
| --- | --- | --- | --- |
| **Synty POLYGON – Sci-Fi Cyber City** (Synty store / Unity) | **$199.99** (frequent sales) | 700+ unique assets, modular building set, vertical cyberpunk city pieces (blocks, floors, walls, doors, windows, railings, stairs, train rails, pipes), 19 characters/bots, props, neon; Unity package + FBX source files | One-time licence allows games; **do not redistribute source files**. Keep `assets-vendor/synty/` and derived files out of git; import script builds locally |
| **Synty POLYGON – Sci-Fi City** | **$49.99** | 509 assets, 24 alt texture colours, 9 vehicles (taxi, hover bike, van, truck…), props, signs | Same |
| **Quaternius Downtown City MegaKit – Source** | **$14.99** | All 315 modular city models (the free pack only had 3 buildings) with projects/source | CC0; may be committed |

**Free / CC0 layer (committed, already legal):**
- **Poly Haven** (CC0): PBR textures for wet asphalt, concrete, tiles, brick,
  metal, rust, grates; night/rain HDRI; selected small props (bench, utility
  box, barrel stove, tyre, trash bag already in).
- **ambientCG** (CC0): extra PBR surface sets.
- **Quaternius free packs** (CC0): Universal Base Characters + UAL (creature
  rig), any gaps.
- **Kenney** (CC0): tiny utility bits if needed.
- **Sketchfab / Poly Pizza**: only CC0 or CC-BY items, per-file verified, with
  credit lines (same rule as `PLAN-WORLD-LOOK.md` §1.4).

**Bespoke (we build it, CC0 by default):**
- Everything that gives the district its identity and that no kit sells: the
  Lantern Spire, holo-koi, animated billboards, tram, canal water, gallery,
  shop interiors tailored to gameplay, decal/graffiti/sign atlases, rain and
  steam FX, and Wamdarius's Rain Walker outfit.

**Not recommended:** KitBash3D Cyber District / Noir Futurism ($249+,
film-quality, very heavy, needs major decimation to run in WebGL) — optional
source for 2–3 hero props only if the Synty kit feels too stylised.

### 3.2 Target counts

| Category | Unique models | Placed instances | Notes |
| --- | ---: | ---: | --- |
| Hero buildings & landmarks | 12–16 | 16–20 | spire, noodle bar, arcade, pachinko, karaoke tower, capsule hotel, cafe, post office, tram station, 3 stair houses, bridges, skiff, gallery wall |
| Modular facades / blocks | 30–45 modules | 80–140 | Synty kit + Quaternius source; 4–7 storeys; ground-floor storefronts |
| Storefronts / signs | 35–50 signs | 70–110 | blade, wall, roof, vertical, neon, holo, canvas-animated; fictional glyphs |
| Rooftop kit | 25–35 | 60–90 | AC units, tanks, dishes, vents, antennas, skylights, laundry, billboards |
| Street props | 100–150 | 250–400 | stalls, carts, vending, benches, bins, cones, hydrants, bollards, barriers, lamps, traffic lights, phone booth, bus shelter, crates, tarps, bikes, scooters |
| Vehicles / machines | 10–14 | 20–30 | parked taxi/van/truck, delivery bikes, tram (2 cars), drones ×6, sweeper robot ×2, skiff |
| Vegetation | 12–18 | 40–70 | street trees, planters, weeds, moss patches, vines, berry bushes, hanging plants |
| Interior sets | 60–90 | 4 interiors | cafe, noodle bar, arcade, post office (+ The Hollow) |
| Decals | 30–40 atlas cells | 200–400 | graffiti, posters, stickers, road paint, oil, moss, drain marks, puddle masks |
| Skyline / backdrop | 12–18 | 1 ring | mega-towers, maglev, billboards, antennas, cloud deck |
| FX meshes/sprites | 15–20 | many | rain, splash, steam, mist, light cones, koi, motes |
| **Total** | **~300–450** | **~900–1500 placements** | plus 350–700 manifest props (decor may be batched into zone decor sets) |

### 3.3 Micro-detail checklist (every little thing)

Architecture: window ledges, sills, lintels, drainpipes, gutters, downspouts,
wall vents, junction boxes, meters, fuse boxes, cable trays, conduits, AC
units, balconies, railings, fire escapes, stairs, doors (with handles, hinges,
signs, keypads), shutters, awnings, tarps, roof parapets, water tanks, roof
hatches, skylights, antennas, satellite dishes, chimney stacks, laundry lines,
cloth banners, roof gravel, moss.

Street: curb edges, gutter grates, manhole covers, storm drains, puddles,
oil sheen, paint markings, crosswalk stripes with wear, traffic cones, road
barriers, bollards, hydrants, lamp posts (single/double/sign-mounted), traffic
lights (cycling), street signs, shop A-boards, chalkboards, crates, pallets,
cardboard boxes, plastic bags, cans, bottles, paper litter, tarps, cable
spools, buckets, mops, gas cylinders, bicycles, scooters, parked cars/taxi/
van, delivery cart, food stalls (pots, steamers, skewers, bowls, bottles,
menus, umbrellas, stools), vending machines (lit screens, buttons, delivery
flaps), payphone, bus stop, planters, tree grates, weeds in cracks, moss.

Signs & media: blade signs, projecting lightboxes, roof billboards, LED
tickers, animated ad panels (`NOODLE 24H`, `DREAM COLA`, `LUCKY CAT`, `RAIN
TAXI`, `OPEN LATE`), vertical fictional glyph columns, hanging lanterns,
marquee bulb rows, broken-flicker signs, holographic window ads, posters with
torn corners, stickers, graffiti tags, stencil numbers.

Interiors: counter stools, cooking pots with bubbling contents, ladles,
steamers, bowls stacks, bottles, hanging utensils, noren curtains, menu
boards, cash register, shelves, fridges with lit doors, arcade cabinets (lit
screens, joysticks), claw machines with plush toys, change machine, capsule
lockers, lockers, sorting shelves, parcel boxes, stamps, mailbox rows, cafe
tables, mugs, laptops/screens, neon wall art, bean bags, floor cables,
trash bins, ceiling fans, hanging lamps.

Machines/sky: koi holo, tram body/cab/interior lights/bogies/catenary arm,
rail viaduct piers, catenary poles and wires, drones (4 rotors, nav lights),
sweeper robot, canal skiff with cabin light, floating lanterns/bottles,
billboard scaffold, maglev light streaks, tower window-grid variety,
aviation beacons, cloud deck, searchlights, steam columns from distant vents.

### 3.4 Custom hero assets (code + Blender)

- **Lantern Spire:** procedural stacked-ring steel frame + 3 emissive ring
  bands with rotating holo-glyph shader + cracked LED halo + maintenance
  ladders/platforms; reflection-friendly.
- **Holo-koi:** 3 low-poly koi shapes with a translucent fresnel/scanline
  shader, additive glow, trailing fins; instanced with swim paths around the
  spire; one giant koi with slower path and occasional glitch.
- **Animated billboards:** canvas-drawn glyph/logo loops on emissive planes
  inside steel frames; 4–6 unique ads cycling; one flickering/broken.
- **Tram:** two-car articulated body with lit windows, interior shapes, head/
  tail lights, glowing route board; path move along the viaduct with easing,
  stop at the Rail deck, departure horn (audio optional).
- **Canal + mirror pool:** water shader (normal-map ripples, planar reflection
  texture, rain rings, edge foam/stone lips).
- **Gallery of Kept Things:** curved wall with niches, plinth, plaque canvas
  atlas built from kept offerings, small spotlight rig.
- **Storefront windows/interiors:** tailored shallow interiors for gameplay
  buildings and generic lit interiors for the syndicated storefronts.
- **Decal/sign atlases:** procedural canvas atlases (fictional glyph font
  drawn from strokes, arrows, bars, hiragana-like marks; never real brands).

### 3.5 Creature redesign — "The Rain Walker"

- **Rig:** keep the Quaternius 65-joint universal rig + 43-clip animation
  library (CC0) — it already binds by bone name and works. No re-rigging of
  gameplay code.
- **Look (authored in Blender, skinned to that rig):** hooded long coat in
  dark waxed canvas with subtle cyan reflective piping, wrapped scarf with
  trailing end, fingerless gloves, worn satchel/strap, patched trousers, heavy
  boots, and a small brass **lantern** hanging from the left hand/hip (own
  glow, small point light, sways with movement). Face mostly in hood shadow
  with two faint pale-cyan eye glows; a soft inner rim glow.
- **Animation map:** `Idle_Loop` + `Idle_Talking_Loop`/`Idle_Torch_Loop`
  (idle/look), `Walk_Loop`, `Jog_Fwd_Loop`/`Sprint_Loop` (walk/run),
  `Interact`/`PickUp_Table` (eat/forage/drink), `Sitting_Idle_Loop`/`Crouch_Idle_Loop`
  (rest/sleep), `Dance_Loop`, plus `look_up`, `call_out`, `stretch` mapped to
  the nearest clips. Add turn-in-place blend and footstep splash FX triggered
  by distance travelled.
- **Weather reactions:** lantern brightens in rain; coat hem/scarf vertex sway
  with wind; rain splashes at feet; puddle ripples from footsteps.
- **Fallback:** if custom skinned outfit blocks delivery, use a Synty/
  Quaternius clothed rigged character from the purchased packs with the same
  clip map; `?body=kiwi|humanoid|blob` stay procedural alternates.

---

## 4. Sourcing, licences and tooling

### 4.1 Paid packs and the licence boundary

- **Expected spend: ~$265 total** for Synty Sci-Fi Cyber City ($199.99) +
  Synty Sci-Fi City ($49.99) + Quaternius Downtown Source ($14.99). Prices
  checked 2026-12-22; Synty packs go on sale periodically. Nothing is bought
  without owner approval.
- **Synty files are not redistributable.** Keep the original downloads and
  derived/optimised assets outside git:
  - `assets-vendor/synty/...` (gitignored, local only)
  - `assets/world/...` GLBs derived from Synty are built locally by the
    import script and also gitignored (`assets/world/synty/`), with a
    committed `assets/world/SYNTY-NOTES.md` explaining how to rebuild them
    from a licensed copy.
  - Committed world data references the derived paths; if a derived asset is
    missing the prop falls back to its procedural fallback and the console
    warns once — same contract as today.
  - If the repo is private this is still the cleanest policy; if it ever goes
    public nothing needs scrubbing.
- **CC0/CC-BY files** (Poly Haven, ambientCG, Quaternius Source/free,
  bespoke) are committed with lines in `assets/world/CREDITS.md`.
- **Free-only fallback:** if purchases are declined, the plan still runs with
  Quaternius free + current brick kit + heavy bespoke procedural/Blender
  work at roughly 40–50% of the model density and a longer build.

### 4.2 Dev tooling (not runtime dependencies)

- **Blender (free, install dev-only, headless):** batch importer FBX/OBJ/
  glTF → material repair (convert Unity/Synty shaders to simple PBR, bake
  emission where needed) → texture downscale/JPEG → optional decimation/
  LOD generation → GLB export; also authors the Rain Walker outfit and
  bespoke props. Lives outside the runtime; no runtime dependency, no build
  step changes.
- **Existing Node helpers:** `scripts/pack-glb.mjs`, `scripts/inspect-glb.mjs`;
  add `scripts/assets/catalog.mjs` (scans `assets/world/**`, checks CREDITS
  lines, emits `assets/world/catalog.json` used by the editor asset picker),
  `scripts/assets/synty-import.mjs` (Blender batch wrapper), and test
  fixtures.
- **Image generation (built-in tool) for concept boards & textures only**
  (e.g. graffiti/decal atlas references, billboard ads, mood frames); 3D
  models stay real assets. Any generated texture is committed with a note.

### 4.3 Pipeline

```text
licensed download / CC0 source
  → assets-vendor/<pack>/ (gitignored for paid)
  → Blender headless batch (fbx→glb, material repair, 1k/2k textures, LODs)
  → assets/world/<category>/<name>.glb (+ LOD variants)
  → scripts/inspect-glb.mjs gate (tris, bounds, materials, textures)
  → CREDITS.md line (or SYNTY-NOTES.md pointer)
  → world/world.json prop (model, fallback, collider, tags, affordances, zone)
  → /api/world → buildFromManifest (LODs, instancing, fallbacks)
```

---

## 5. Engine and rendering plan

### 5.1 World manifest, physics and editor upgrades (v2)

Current limits: flat areas, circle colliders only, one Y level, no portals,
MAX_PROPS 400. The redesign needs:

- **Elevation & ramps:** each area gets a height plane (`height`, or
  `elevation: [[x,z,y],…]` for ramps/stairs). `state.body` gains `y`; movement
  resolves on the active area plane; `areaAt(world, x, z, y)` picks the area
  at the body's current level (rail deck above street); walking between
  linked areas at shared edges is continuous (ramps), with a slope limit.
- **Portals:** `portals: [{ id, at: [x,z], zone, to: [x,z,y], facing }]` for
  the four interiors (door trigger within 0.6 m). Server moves the body and
  emits a `motion` frame with `portal`; client fades for 250 ms. Editor can
  place/link portals.
- **Colliders:** add `box` (`{ kind:"box", w, d }`, rotY-aware OBB) and
  `poly` (convex) alongside `circle`/`none`; 3D-aware filtering (prop base
  elevation / height band) so the Rail deck does not collide with street
  props. Tests: 500-step random walks per level, portal transitions, no
  falling through floors, ramp continuity.
- **Navigation:** reachability graph over areas + portals/ramps for `explore`,
  `walk`, `offeringSpot`, `targetFor` (nearest tag on the same level or via
  allowed link, gap measured through the graph where simple or straight-line
  when same area). Perception respects levels (can't see the Hollow from the
  Rail through a roof; simple height band + sight radius).
- **Prop fields:** `zone`, `level` (auto from area), `lod` (distances per
  prop: default detailed inside 60 m, `lodModel` beyond), `anim` (`bob`,
  `sway`, `flicker`, `spin`, `tram`), `body` flag for props the creature
  shouldn't walk through, `hidden` for editor staging. Validation extended;
  v1 manifests still load (defaults).
- **Scale:** `MAX_PROPS` 2000; `world/world.json` grows to a few thousand
  lines — acceptable; `validateWorld` timing test (< 50 ms). Keep one file
  authoritative; ids namespaced by zone (`mirror-spire`, `lane-stall-03`,
  `rail-bench-01`).
- **Editor:** zone filter, level switcher, OBB/portal editing, asset catalog
  picker (GLBs too), duplicate-with-variation. Save path unchanged.

### 5.2 Renderer stack and quality tiers

Keep three.js r170 vendored under `vendor/three/`; vendor additional r170
addons: `Reflector.js` (planar reflection, customised for blur/roughness),
`SMAAPass.js`, `GTAOPass.js` (optional Ultra), maybe `Sky.js` (or custom
shader). No CDN, no runtime npm.

| Tier | Target | DPR | Reflection | Shadows | Rain/FX | Post | Budget (visible) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Low** | UHD 630 best effort, 1080p 30–60 fps | 1.0 | fake wet env only | blob/AO decals | 2k streaks, simple ripples | ACES + cheap bloom or none, no SMAA | ≤ 250 draws, ≤ 500k tris, 4 lights |
| **High (default on this PC)** | GTX 1070, 1080p 60 fps | 1.25–1.5 | half-res planar reflection (plaza/canal, blurred) | 1 directional 2048 PCF soft (hero area) | 8k streaks, ripples, splashes, steam, mist | ACES + bloom + grade/vignette/grain + SMAA | 700–1200 draws, 1.5–2.5M tris, ≤ 10 local lights (zone-weighted) |
| **Ultra / Photo** | GTX 1070 1440p 30–60 or faster | 2.0 | full-res reflection | +1 hero spot shadow 2048 | full particles, volumetric shafts | + GTAO, DOF (photo), CA, stronger bloom | up to 2000 draws, 3–5M tris |

- `?quality=low|high|ultra|auto` (auto detects GPU class and viewport), plus
  `?photo=1` (HUD off, free camera, DOF, slow orbit presets, FOV slider).
- Adaptive governor: if average frame > 18 ms for 2 s, step down DPR/particle
  counts then post passes; auto-bloom-disable logic from Phase 3 is kept.
- Important: with many props, **draw calls are the enemy** — merge/instance by
  material, use texture atlases (Synty materials mostly share atlases), batch
  decals into zone meshes, and LOD-group distant zones.

### 5.3 Shader and FX library

| Effect | Technique | Tier |
| --- | --- | --- |
| Wet ground | PBR asphalt/concrete + roughness map + wet mask + puddle mask texture (procedural/runtime canvas), darkening in low spots | all |
| Mirror pool / canal water | planar reflection render target (half-res, blurred by distance) + scrolling normal ripples + rain ring ripples + edge fade | High+ (Low: env-map fake) |
| Rain | GPU-instanced streak quads (vertex shader falls, wrap volume around camera), slant by wind; secondary splash particle rings on ground; puddle ripple shader layer | all (count scales) |
| Steam / mist | soft-sprite steam columns at vents/pots + low fog-sheet planes drifting through lanes | High+ |
| Light shafts | additive cone meshes / billboards under lamps and neon with noise texture | High+ |
| Holograms (koi, glyphs, ads) | fresnel/scanline/glitch shader on simple meshes + additive glow sprites; canvas textures for glyph/ad content | all |
| Neon flicker / marquee | time-based emissive modulation per material instance + occasional dropout on flagged signs; chasing bulb texture | all |
| Animated billboards | CanvasTexture updated at 4–8 fps per ad (or pre-rendered strip + UV scroll) | all |
| Sky & clouds | gradient dome + procedural fbm cloud layer + lightning flash + city-glow horizon | all |
| Window variety | per-instance UV offset/tint + emissive masks (canvas-generated lit-window atlas for far facades) | all |
| Decals | atlas planes merged per zone + deform-to-ground for road paint, moss, oil, posters | all |
| Wind sway | vertex shader sway on lanterns, cloth, scarves, plants (amplitude from weather.wind) | all |
| Wet footprints/splashes | short-lived ripple sprites triggered by creature movement | High+ |

### 5.4 Lighting design

- Base: HDRI (night rainy city) → PMREM environment, low hemisphere fill,
  directional blue-grey moon/key with the one allowed shadow map at High.
- **Zone light recipes:** each zone defines 2–4 coloured local lights (cyan
  spire glow, warm noodle-bar spill, magenta arcade, amber post office,
  cold canal). Only the nearest 8–10 lights are enabled each frame (distance
  to camera), others fall back to emissive/glow clouds.
- Emissive glow clouds (Points) upgraded: per-light-size halos, lit windows,
  billboard spill, koi trail.
- Bloom/grade chain (High+): HDR render → UnrealBloom (selective threshold) →
  OutputPass (ACES) → custom grade (lift/gamma/gain, split-tone toward
  indigo/cyan, vignette, subtle grain, chromatic aberration at edges) → SMAA.
- Shadows: 2048 directional shadow map over the hero zone (plaza + adjacent
  lanes) with tuned bias; contact blobs under creature/props remain.
  Ultra adds one spot shadow from the Lantern Spire.

### 5.5 Performance strategy

- **LODs:** every kit building/prop gets LOD1 (~50% tris) and LOD2 (~15%) or
  a billboard/impostor for skyline; zone-level visibility sets (hide/mark
  hidden beyond 90 m or outside the camera's view through simple portals).
- **Instancing/batching:** repeated props (lantern strings, bollards, cable
  segments, windows, decals, crates) instanced; static zone dressing merged by
  material at build time or load time.
- **Texture budget:** 1k default, 2k for hero surfaces only; shared 2k/4k
  atlases from Synty; compressed JPEG/PNG; total GPU textures ≤ ~1.5 GB High.
- **Streaming:** load zone models in priority order (plaza → adjacent zones →
  rest) from `catalog.json`; props start as fallback/low-detail and upgrade.
- **Measurements:** `?debug=1` extended with frame ms, GPU timer if available
  (EXT_disjoint_timer_query_webgl2), draws, tris, textures, active lights;
  log before/after per phase on this PC at High.

### 5.6 Audio (optional, WebAudio only)

Procedural sound bed (no files needed, toggle in Preferences, off until first
click): rain layer (filtered noise, intensity from weather.rain), distant
city hum, neon buzz near signs, tram rumble + soft horn when it passes,
noodle-bar kitchen sizzle near the stall, puddle footsteps for Wamdarius,
occasional thunder tied to lightning. Master gain + mute; persists in
preferences.

---

## 6. Phases (R0 → R7)

Each phase ends with `npm test` + `npm run smoke` green, docs/credits updated,
and a set of before/after screenshots; do not start the next phase on a red
gate.

### R0 — Concept lock & engine spikes (≈2 days)

- Concept board: 6–8 mood frames (use the image generator), palette script,
  top-down district map with zone dimensions and routes, heap of reference
  shots for rain/neon/reflection targets.
- Spikes on this PC: planar reflection of a wet plane at half-res; instanced
  rain with splashes; bloom+grade+SMAA chain; measure GTX 1070 cost at 1080p
  and 1440p; decide the High budget numbers for §5.5.
- **Gate:** spike numbers recorded; art-direction one-pager approved by owner;
  purchase/Blender decision answered (§10).

### R1 — Engine & asset pipeline foundations (≈4–6 days)

- Manifest v2: elevation/ramps, portals, OBB/poly colliders, zones, prop
  `anim`/`lod`, MAX_PROPS 2000; v1 compatibility; validator tests.
- Physics/movement/state: `body.y`, ramp sliding, level-aware area lookup,
  portal transitions, reachability graph, perception height bands; 500-step
  random walk per level; editor updates for OBB/portals/levels/catalog;
  save path and hot swap still work.
- Pipeline: install Blender (if approved) + `scripts/assets/` batch importer,
  LOD generator, catalog, licence checker; license-safe layout for paid
  packs; vendor `Reflector.js`, `SMAAPass.js`, `GTAOPass.js`.
- **Gate:** all tests green; a sample ramp + portal + interior test map works
  for the creature; asset import of one paid FBX produces a working GLB with
  fallback + catalog entry.

### R2 — Greybox the new district (≈2–3 days)

- New `world/world.json` skeleton: 160 × 160 m footprint, six outdoor zones + 4
  interiors, ramps, stairs, portal doors, water levels, skyline ring, tags and
  places mapped (§2.4). Greybox volumes only, colliders and anchors done.
- Creature walks every zone and interior via `explore`/`walk`/tag targets;
  offerings spawn in every zone; smoke green.
- **Gate:** reachability tests, offeringSpot 60/60, smoke green, map approved
  against concept.

### R3 — Architecture, hero landmarks & interiors (≈5–7 days)

- Import Synty Cyber City + Sci-Fi City + Quaternius Source (licensed copies
  outside git) through the pipeline: pick and repair a modular kit, facades,
  storefronts, stairs, rail pieces, props. Commit only CC0/bespoke assets;
  paid-derived GLBs stay local (gitignored) with `SYNTY-NOTES.md`.
- Build bespoke heroes: Lantern Spire, gallery wall, noodle bar + interior,
  arcade hall + interior, night-market complete with interiors, post office,
  cafe, tram station, bridges, skiff, skyline mega-towers + billboards,
  elevated rail/viaduct, back-alley shells.
- LODs for every building; zone draw-call audit.
- **Gate:** completed building pass in browser — no placeholder boxes in
  walkable zones; each zone has its landmark + interior; debug calls/tris
  within High budget; screenshots per zone.

### R4 — Street detail & set dressing (≈5–7 days)

- 100–150 street props, rooftops, stalls, vehicles, machines, interior sets,
  vegetation, clutter; 200–400 decal placements; lantern strings, cables,
  pipes and grates; koi, drones, sweeper, tram, billboards, animated signs.
- Zone review against the micro-detail checklist (§3.3) — every item ticked
  where it belongs; no bare wall/roof in a walkable view.
- **Gate:** density screenshots; no zone reads sparse from eye level; all
  interactive tags/affordances present; offerings smoke green.

### R5 — Atmosphere, weather & post (≈4–6 days)

- Rain streaks/splashes, wet-ground shader + puddle masks, mirror pool +
  canal water with planar reflection, steam/mist, light shafts, holo/neon
  shaders, sky + clouds + lightning, wind sway, weather state + clock grades.
- Lighting recipes per zone, live-light management, shadow map, bloom +
  grade + SMAA (+ Ultra: GTAO/DOF), quality tiers + `?quality` + `?photo=1`,
  adaptive governor.
- **Gate:** five weather/time grades screenshotted; High = 60 fps at 1080p on
  the GTX 1070 (measured, 3-run average), Ultra = 30+ fps at 1440p, Low loads
  and is playable; no console errors.

### R6 — Creature, interaction & offerings (≈3–5 days)

- Rain Walker outfit authored/skinned to the 65-joint rig + lantern + eye glow
  + coat/scarf sway + footstep splashes; clip map for every action verified.
- Gallery of Kept Things + upgraded crystals/rings/arrow; interior portal
  fade; interactive stall/cafe/post-office props; grounding/prompt/narrative
  text updated for machines-not-people, zone names, weather.
- Optional audio bed behind the Preferences toggle.
- **Gate:** all creature actions play correctly across zones/interiors; kept
  offering appears both in-world and in the Gallery; smoke green; tests green.

### R7 — Polish, QA, performance & hero shots (≈3–4 days)

- Pass over every zone for visual bugs (z-fighting, floating props, clipping,
  dark frames, exposure, reflection artefacts), camera path framing, labels,
  loading order, fallback paths (missing GLB/texture), editor save/hot-swap.
- Final numbers on this PC (High 1080p, Ultra 1440p) and Low-tier check;
  README/PLAN/TODO/credits/redesign log updated; hero gallery committed as
  `docs/world/` screenshots (or linked).
- **Gate:** the "amazing checklist" (§7) passes; `npm test`/`npm run smoke`
  green; no uncredited/unlicensed file in git.

---

## 7. Acceptance bar — "amazing checklist"

- [ ] From spawn, all six zones are visible or hinted (spire, lantern
      glow, arcade marquee, tram silhouette, canal reflection, koi).
- [ ] Every walkable zone has ≥ 3 detail layers (ground, mid, overhead) and
      at least one animated machine/light.
- [ ] No naked primitives or placeholder boxes in any walkable zone; every
      storefront has signage, window dressing and a lit interior.
- [ ] Rain is visible in every outdoor frame at night; ground reflections
      show neon; puddles ripple; steam rises somewhere in every zone.
- [ ] The skyline is never empty in any horizontal direction; the tram and
      koi move through the scene on their own schedule.
- [ ] High tier: 60 fps average at 1080p on GTX 1070 (3-run average, 1%
      lows reported); Ultra 1440p ≥ 30 fps; Low tier loads and runs.
- [ ] Creature: Rain Walker reads as one silhouette at 15 m; idle/walk/run/
      eat/drink/rest/sleep/dance/look/call_out animate cleanly; footsteps
      ripple.
- [ ] Offerings appear in-world and in the Gallery; standings/verdicts
      unchanged; 60/60 offering spots reachable.
- [ ] `npm test` and `npm run smoke` green; editor can place/transform on
      every level and save; missing-asset fallbacks still hold.
- [ ] No unverified/unlicensed asset in git; every committed asset has a
      CREDITS line or a paid-pack note.

---

## 8. Risks and mitigations

| Risk | Why it bites | Mitigation |
| --- | --- | --- |
| Scope explosion | 300+ models, 6 zones, new physics — easy to stall halfway | R2 greybox first, then vertical slices: finish Mirror + Electric Lane fully before touching the rest; each phase gated and demoable |
| Synty style vs semi-realistic textures | Stylised low-poly kit + realistic HDRI/ground can clash | Commit to one look: stylised PBR with strong lighting/atmosphere; ground textures from Poly Haven/ambientCG graded to match; no photoreal props mixed in; bespoke assets authored to the same texel density/palette |
| FBX → GLB pipeline pain | Materials, scale, pivots, texture paths break | Blender headless batch with a fixed import preset; every output goes through `inspect-glb.mjs`; fallback stays for any failure |
| Draw-call blow-up | 900–1500 placements | Atlas/merge/instance, LODs, zone culling, live-light cap, lane-canyon occluders; measure per zone at every phase |
| Planar reflection cost | Extra scene render each frame | Half-res, clip to water/plaza bounds, blur; drop to env-map fake on Low/mid or when frame time spikes |
| Synty licence breach | Committing paid source files to a public repo | Gitignored vendor folders + derived assets; committed notes explain local import; licence checker in CI/tests flags paths |
| Performance regression on the floor PC | UHD 630 cannot run High | Quality tiers, auto-detection, Low tier drops reflection/shadows/particles; High targets the actual GTX 1070 |
| New physics bugs (ramps/portals/heights) | Creature stuck, falls through, offering spots unreachable | Manifest v2 unit tests, 500-step walks per level, portal round-trips, smoke; keep v1 compatibility |
| Grounding/prompt drift | New machines/koi/tram contradict "no vehicles/animals" text | Rewrite grounding/README/narrative in R6; tests for grounding strings; exact "machines, no people or animals" wording |
| Blender dependency | Not installed; scripted skinning is fiddly | Ask owner to install Blender (free); fallback to a clothed rigged character from the paid packs for the creature |
| Time | Est. ~28–40 focused agent-days | Phases are ordered by visible payoff: R0–R3 deliver a transformed city before R4–R7 polish |

---

## 9. Owner decisions needed (all have a default)

| # | Decision | Default if no answer |
| --- | --- | --- |
| D1 | **Budget approval** for asset packs: Synty Sci-Fi Cyber City ($199.99) + Synty Sci-Fi City ($49.99) + Quaternius Downtown Source ($14.99) ≈ **$265** (no purchase without your explicit yes; sales can lower it). Or free-only fallback? | Wait for approval; R0/R1/R2 can start with free/bespoke work meanwhile |
| D2 | Install **Blender** (free) as a dev-only tool for FBX→GLB, LODs and the Rain Walker outfit (`winget install BlenderFoundation.Blender` or blender.org)? | Yes, recommended; ask before installing |
| D3 | Repo visibility / paid-asset policy: OK that Synty-derived files live only locally (gitignored) and a fresh clone needs a licensed import step? | Yes — keep paid files out of git; CC0/bespoke committed |
| D4 | Target priority: High tier = this PC (GTX 1070, 1080p 60 fps), Ultra = 1440p/photo, Low = best-effort UHD 630 (not a cap)? | Yes |
| D5 | Creature: bespoke Rain Walker outfit on the Quaternius rig (default) vs a clothed rigged character from the paid packs? | Rain Walker outfit |
| D6 | Interiors: 4 enterable interiors (cafe, noodle bar, arcade, post office) + open-air Hollow? | Yes, all four |
| D7 | Audio bed (procedural rain/neon/tram, toggle in Preferences, off until first click)? | Yes, off by default until clicked |
| D8 | Keep the CC-BY metro cafe as the internet cafe (re-sign/retexture) or replace it with a bespoke cyber cafe and archive the old one with credit? | Try keeping it re-signed; replace only if it clashes |

---

## 10. First concrete steps once approved

1. Answer D1–D8 (D1/D2 unblock the heavy pipeline).
2. Build the R0 concept board + spikes (no purchases needed): wet-plane
   reflection, rain/ripple, post chain on this PC; lock the art direction.
3. Start R1 manifest v2 + physics + pipeline while the packs download;
   install Blender if approved.
4. Greybox the new "Neon Rain" map (R2) and walk it with the creature before
   importing a single building.

---

## 11. Owner decisions and implementation log (2026-12-22)

### 11.1 Owner answers (all answered before work started)

| # | Decision | Answer |
| --- | --- | --- |
| D1 | Asset packs budget | **Free-only**: no purchases. Blender + dev tools approved. CC0 + credited CC-BY assets OK. Custom Blender kit + Pillow-generated textures used instead of Synty. |
| D2 | Blender dev tool | Approved. Portable Blender 4.5.9 LTS outside the repo, headless, drives `scripts/blender/build_neon_kit.py`. |
| D3 | Paid-asset policy | N/A (free-only). Every committed asset is CC0 or credited in `CREDITS.md`. |
| D4 | Tier priority | High = this PC (GTX 1070 8 GB, 1080p 60 fps); Low = best-effort UHD 630 via `?quality=low`. |
| D5 | Creature | Deprioritised: "the world is the focus". Quaternius rig/model kept as-is; Rain Walker outfit deferred. |
| D6 | Interiors / life | **No other living beings.** No holo-koi, NPCs or animals. Machines, architecture and weather only. The lantern spire keeps light rings only. Interiors not built yet (see §12). |
| D7 | Audio | Not built yet (optional backlog). |
| D8 | Internet cafe | Replaced the CC-BY metro cafe with a bespoke cyber-cafe GLB; `hero/metro-cafe.glb` archived with credit. |
| Scope | Layout | Use the recommended plan but make it as big as fits; baseline commit first, then per phase; first milestone = Mirror + Electric Lane vertical slice. |

### 11.2 What shipped in the first build

**Engine / manifest v2**
- `src/world-manifest.js`: `version: 2`, `MAX_PROPS` 2000, areas get `level`
  (default 0), props get `level` and `anim`, root `portals: [{ id, at, r,
  level, to: { x, z, level }, label }]`. v1 manifests still validate (defaults
  applied). `targetFor` filters props to the body's level; `offeringSpot` and
  `nearbyProps` stay on level 0.
- `src/physics.js`: `levelOf`, level-aware `areaAt`, `circleHitsProps`,
  `isWalkable`, `clampToWorld`, `resolveMove`.
- `src/movement.js`: `stepPortals` (trigger circle + 2.5 s cooldown; clears the
  goal on teleport), level-aware wander/path/step, `level` in motion frames/keys.
- `src/sim.js`, `src/state.js`, `src/perception.js`: body `level` persisted,
  hydrated, clamped, included in snapshots/motion frames; portal step in the
  world loop; perception ignores props on other levels.
- `src/world-build.js`: level ground heights (`propBaseY`) for props, blob
  shadows, glow points, labels and editor transforms; ground kinds
  `pavement`/`stone`/`plaza`/`deck`/`void`/`water`; procedural skyline floor
  moved below the canal bed; `void` areas no longer draw ground.

**District (`world/world.json`, 160 x 160 m, generated by
`scripts/world/build-neon-rain.mjs`)**
- 207 props, 15 places, 52 tags, 0 level-0 collider overlaps, 120/120
  `offeringSpot` samples walkable, every referenced model exists.
- Areas: main street, quay, 3 bridges, plaza floor, mirror pool, Lantern Row,
  Electric Lane, Hollow ground (level 0); rail deck at y 6.0 (level 1); canal
  water at y -1.3 (level 2); unseen backdrop (level 3).
- Zones: The Mirror (plaza + lantern spire, benches, trees, signs, puddles,
  lantern strings), Electric Lane (arcade hall, pachinko, karaoke tower,
  capsule hotel, internet cafe, vending wall, stalls), Lantern Row (noodle bar
  + 6 stalls + lantern strings + market walls), The Hollow (tree, berry bush
  `bush-1`, rain barrel, benches, wall facades), The Cut (quay, post office,
  skiff, benches, lamps, trees, canal bollards), The Rail (deck at y 6, tram,
  4 stair houses / 4 portals, benches, planters, lantern strings), alleys
  (dumpsters, puddles, totems), skyline ring (14 authored towers at level 3).
- All protected tags/places kept (`path, tree, rock, fence, window, bench,
  puddle, internet-cafe, restaurant, post-office, berry-bush`; places are prop
  tags).

**Assets (dev-only generators, no runtime deps)**
- `scripts/blender/build_neon_kit.py` (Blender 4.5.9 headless) builds 41 GLBs
  (6.29 MB) into `assets/world/neon/`: 13 hero buildings (facades on front,
  sides and back), 3 skylines, lantern-spire (9,068 tris), tram, lamp-post,
  noodle-front, 3 stalls, 2 vending machines, dumpster, planter, neon tree,
  rain barrel, skiff, lantern string (12 m, 11 lanterns), 10 totem signs.
  Textures are embedded JPEGs; emissive maps use `KHR_materials_emissive_strength`.
- `scripts/textures/make_textures.py` (Pillow): tileable PBR sets in
  `assets/world/textures/neon/` (brick, concrete, metal base+normal; plaza and
  deck diffuse+normal+arm) and work-directory facade base+emissive pairs
  (1.5x base resolution), billboards, vending fronts, tram windows and 13 neon
  signs.
- `vendor/three/addons/objects/Reflector.js` (r170, MIT) vendored for the
  mirror pool.

**Atmosphere / renderer (`src/world-neon.js`, `src/world.js`,
`src/world-build.js`)**
- Mirror pool: 512^2 planar `Reflector` at y 0.045 with `clipBias: 0` (stock
  0.003 left the nearby ground unclipped and blanked the mirror), dark tint
  sheet, low stone rim, procedural ripple rings.
- Canal: glossy water sheet (visible now that the backdrop/skyline floors sit
  below it), additive animated neon streaks, bank copings, cyan/warm bollards,
  solid bridge slabs, promenade railings.
- Viaduct: slab, portal-frame pier bents, cross beams, neon underside strips,
  deck rails with stair gaps, two exterior flights of stairs with handrails.
- Animated props: two-car tram shuttles along the deck on a 40 s loop; lantern
  strings sway (`anim: "sway"`); tram uses `anim: "tram"`.
- Rain: 2,600 additive streak LineSegments (1,100 on low) falling in a volume
  that follows the camera with wind slant; 320 instanced ripple rings (150 low)
  over the pool, plaza, lanes, hollow, quay, canal and deck.
- Lights: 10 zone PointLights (skipped on low): Mirror, Lantern Row, Electric
  Lane south/mid/north, canal bridge, post office, quay west, Hollow.
- Bloom on by default (`?bloom=0` off), strength 0.34 / radius 0.5 / threshold
  0.82; auto-disables below 52 fps; `?quality=low` drops reflection, point
  lights, bloom passes and particle counts.
- Clock grades rewritten for rain: deep night rain (signature), pre-dawn
  drizzle, overcast grey-blue day, amber smog dusk, neon dusk; fresh worlds
  start at 21:00 (`CONFIG.world.startMinutes = 1260`). Day/night still cycles
  once per real hour.
- Ground: plaza PBR (tiles, wet roughness/env) and deck PBR; pavement/stone
  use the CC0 concrete set with cooler tint and higher wetness; `path`
  fallback restyled as dark wet inlay; glow-point sprites dimmed/smaller.

**Prompt / grounding**
- `src/brain.js` observation now describes the six Neon Rain zones and says
  outright that machines (unmanned tram, vending machines, lights, signs) and
  rain are the only things that move; no other people, animals, birds or
  creatures exist.
- `src/grounding.js`: rain is no longer an unseen word (it is constant
  weather); "train"/"trains" are allowed when the tram has been seen.

### 11.3 Verification on this machine (GTX 1070, 1080p, Chromium)

| Check | Result |
| --- | --- |
| `node --test` | 129 pass, 0 fail (v2 levels/portals/anims tests + rain/tram grounding test) |
| `npm run smoke` | ok — 207 props, verdict and standing round-trip across restart (runs: kept/1 and let_go/0) |
| Console errors / warnings | none on load, night, day, `?quality=low&bloom=0` |
| High, Mirror pool view (bloom + reflector) | ~84-95 fps, ~848-860 draw calls, ~272-275k tris |
| High, lane/deck/hollow views | ~124-144 fps, ~170-345 calls, ~38-95k tris |
| High, Lantern Row | ~132-138 fps, ~200-220 calls, ~52-69k tris |
| Low (`?quality=low&bloom=0`) | ~132-144 fps, 412 calls, ~135k tris; flat dark pool (no reflector), no point lights |
| Time grades checked | 22:00 deep night, 05:40 pre-dawn, 12:30 overcast day |
| Reflector render target | 512x512 half-float; reflected scene content verified |

Budget vs §5.2 High target (700-1200 draws): the Mirror pool view at ~850
draws is inside it; prop density (207) is below the 350-700 plan target
because this first build is the slice, not the full R4 dressing pass.

### 11.4 Known gaps and deferred items

- Interiors (cafe, noodle bar, arcade, post office), the Gallery of Kept
  Things, offering crystal upgrade, Rain Walker outfit, weather state
  (`state.weather`), holo-koi (dropped by owner: no other living beings),
  OBB/poly colliders, quay ramps (currently flat bridges), LODs, audio bed,
  Ultra/photo tier, editor level/portal UI and catalog, extra
  street/rooftop/decal dressing, steam/mist/light-shaft FX, cloud deck and
  searchlights, real shadows. See §12.

---

## 12. Remaining backlog (next phases)

- [ ] **R4 dressing:** more street props, rooftop clutter (pipes/vents/cables
      are on the kit, but alleys and roofs are still sparse), awnings/tarps,
      crates, bollards, grates, decals/posters/graffiti atlas, drain runoff,
      steam at stalls and vents, mist sheets.
- [ ] **Interiors + portals:** build cafe, noodle bar, arcade and post office
      interiors as separate GLBs + level areas; add portal triggers at their
      doors; editor UI for portals and levels.
- [ ] **Offerings upgrade:** crystal cluster meshes and the Gallery of Kept
      Things plinth wall in the plaza.
- [ ] **Weather:** `state.weather = { rain, fog, wind, lightningAt }` persisted
      and ticked with the clock; drive rain intensity, fog near/far, wind
      sway and lightning flash from it.
- [ ] **Lighting polish:** shadow map for the hero plaza, light shafts under
      lamps, mist sheets, slightly brighter wet asphalt in unlit streets.
- [ ] **Creature:** Rain Walker outfit on the Quaternius rig, scarf/lantern
      sway, footstep splash ripples (optional/owner-deprioritised).
- [ ] **Performance & QA:** LODs / far-prop culling, light-distance culling,
      three-run High fps + 1% lows, Ultra/photo mode, `SMAAPass`/`GTAOPass`
      vendoring, hero screenshot gallery in `docs/world/`, editor level tests.
- [ ] **Audio:** procedural rain/neon/tram bed behind the Preferences toggle.
