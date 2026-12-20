# Code reduction study

Survey of where Voyager (client + `libs/ff-*`) could shed code or complexity. Nothing here is implemented yet.

Baseline (TS + SCSS, excluding tests and server): **~68k lines**, of which `source/client` ~42.6k and `libs/ff-*` ~25.4k.

Estimated realistic reduction: **~8–10k lines (12–15%)**, spread over a handful of independent changes. None of them requires rewriting the ff-graph core.

| # | Change | Est. lines | Risk |
|---|--------|-----------:|------|
| 1 | Declarative document serialization | −1,200 to −1,400 | Low, with round-trip tests |
| 2 | Drop ff-core `Vector2/3/4`, slim `Color` | −1,900 (+ ~450 test lines) | Low |
| 3 | Replace the ff-ui dock system with a fixed layout | −1,100 to −1,300 | Medium (story UI) |
| 4 | Collapse the light stack | −700 to −1,000 (overlaps #1) | Medium |
| 5 | One property editor instead of two | −600 to −900 | Medium |
| 6 | Remove unused generic parts of ff-graph | −600 to −700 (−350 more with links) | Low / high for links |
| 7 | Single-source document schema | −600 | Low |
| 8 | Delete unreachable files | −660 | None |
| 9 | Remove unused CSS selectors | −150 to −250 | Low |

## Changes worth 1,000+ lines

### 1. Declarative document serialization

About 2,200 lines of the client are hand-written `fromDocument` / `toDocument` / `fromData` / `toData` / `setFromSavedData`. The largest are in `CVImagePlane`, `CVSnapshots`, `models/Annotation`, `CVMeta`, `CVModel2`, `NVNode`, `CVTours` and the eight lights.

Most of it repeats one pattern:

- copy a property value, falling back to `ins.x.schema.preset`
- map enums to and from strings
- leave out values that are at their default

A single per-component mapping table (property name, document key, optional enum or transform) plus one generic reader/writer would replace most of it. The irregular cases (`CVSnapshots`, `CVImagePlane`) would keep custom code.

Add round-trip tests on real scene documents first.

### 2. Delete ff-core `Vector2/3/4` and slim `Color`

- **Vectors:** `Vector2.ts`, `Vector3.ts` and `Vector4.ts` total 1,560 lines and have only three users:
  - `Color`
  - `ff-ui/ColorEdit`, which keeps one HSV triple in a `Vector3`
  - `ff-ui/VectorSlider`, which keeps one x/y pair in a `Vector2`

  three.js already provides vector math.
- **Color:** `Color.ts` (633 lines) is used in six places. They need only `fromArray`, `toString`, `setHSV`/`toHSV`, `toRGBArray`/`toRGBAArray`, `cloneValue` and `setString`. That fits in about 100 lines, or in `THREE.Color` plus an HSV helper.

This is the easiest big win with the lowest risk.

### 3. Replace the ff-ui dock system with a fixed layout

`DockView`, `DockPanel`, `DockStrip`, `DockStack` and `DockPanelHeader` total 1,152 lines, plus about 75 lines of dock SCSS in ff-ui and the story styles. Their only user is `ui/story/MainView.ts`, which hard-codes a single 3-column layout.

- **Workarounds:** `MainView` works against the dock in about 30 places:
  - `getColumn()` reaches into `parentStack.parentElement`
  - it forces `flexGrow` on columns
  - it adds `sv-dock-untabbed` and `sv-dock-hidden` hacks
  - it re-measures strip sizes after the first layout
- **What would be lost:** dragging panels to rearrange them. The layout is not saved, and the narrow-screen and expert-mode code already assumes the fixed columns.

A CSS-grid layout plus a ~100-line tab element would replace all of it, and simplify the narrow-screen drawer and peek logic.

### 4. Collapse the light stack

Each light type spans three layers:

- the three.js `Light`
- an ff-scene `C*Light` (~700 lines in total)
- a client `CV*Light` (1,135 lines in total)

The `CV*Light` files are nearly identical, each with ~75 lines of copy-pasted serialization. Merging the layers into one `CVLight` with a small per-type descriptor (extra properties, document key, three.js class) removes most of the duplication.

Keep the light helpers in ff-three: `CPickSelection` uses them.

## Changes worth ~500–900 lines

### 5. One property editor instead of two

The story editor ships two property-editing UIs:

- **ff-scene's generic editor:** `ui/PropertyView`, `PropertyField` and `PropertyTree` (~770 lines), used by the Inspector and Settings panels.
- **The client's own controls:** `ui/properties/*` and `ui/story/PropertyView` (`sv-property-*`, ~1,300 lines), used by task views and tools.

It also has two trees of the scene: `HierarchyTreeView` (262) and `NodeTree` (297).

Two options:

- Move the Settings panel onto `sv-property-view` and delete ff-scene's property UI.
- Decide whether the expert column (Hierarchy, Inspector, Console) is still worth keeping at all.

### 6. Remove unused generic parts of ff-graph

- **Undo framework:** `Commander`, `Command` and `CController` (~260 lines). `createActions` is never called.
- **Graph serialization:** `toJSON`/`fromJSON` on `Graph`, `Node`, `Component`, `Property` and `PropertyGroup` (~180 lines). Voyager writes its own document format. Without it, the string-keyed `TypeRegistry` loses most of its purpose.
- **`convert.ts`:** 310 lines of type conversion between linked properties. It could drop to about 30, because Voyager's links connect properties of the same type.
- **Property links themselves (another ~350 lines, higher risk):** they're used in about 12 places (`CVGrid`, `CVTape`, `CVSlicer`, `CVScene`, `CVModel2`, `CVViewer`, `CVEnvironmentLight`, `CVOrbitNavigation`, `CVPoseTask`). Links also decide the order components update in (`LinkableSorter`), so removing them needs care.

### 7. Define the document schema once

The document schema is written twice:

- TS interfaces in `source/client/schema/*.ts` (~700 lines)
- JSON Schema in `schema/json/*.schema.json` (1,468 lines)

Deriving the TS types from the JSON (for example with `json-schema-to-ts`'s `FromSchema`) removes most of the hand-written interfaces. Keep the JSON as the source of truth because it defines the file format.

## Quick cleanups

### 8. Delete unreachable files

Tracing imports from the four webpack entry points finds no reference to:

- `libs/ff-ui/source/styles/_normalize.scss`, `_crt.scss`, `_bright.scss`, `_dark.scss` and `_midnight.scss` (515 lines)
- `libs/ff-browser/source/localStorage.ts`
- `source/client/ui/_fonts.scss`
- `source/client/ui/story/editor_css/overrides.scss`

### 9. Remove unused CSS selectors

These are mostly ff-ui utility classes (`ff-position-*`, `ff-align-*`, `ff-caret-*`, `ff-frame`, `ff-menu`, …) and about 20 selectors in the story styles. The rest of the CSS is in use.

## Lower complexity, few lines saved

**Merge the six `libs/ff-*` into the client.** This fork is their only consumer. Merging removes:

- six tsconfigs
- the webpack and tsconfig path aliases
- the `tsc -b libs` build

It also removes the "keep it generic" constraint that justifies #2, #5 and #6.

**Caveat:** if changes are still pulled from Smithsonian upstream, every change listed here makes those merges harder.

## Checked and not worth pursuing

- **`CameraController` / `UniversalCamera`:** custom and covered by tests; the Orbit, Fly and Walk modes are all used.
- **`RenderQuadView` / `QuadSplitter`:** the Pose task uses the quad layout.
- **Light helpers and `Bracket`:** `CPickSelection` uses them for selection feedback.
- **Annotation sprites (Circle, Standard, Extended):** they really differ; at best ~150 lines of shared code.
- **`CVARManager`:** a self-contained WebXR feature.
- **Explorer UI:** already fairly lean.
- **Whole dead files:** few beyond #8.

## Suggested order

1. Do #8 and #2: mechanical and safe, worth about 2,500 lines together.
2. Do #1, after adding round-trip document tests. It gives the most lasting simplification and makes #4 cheaper.
3. Do #3 and #5 together, since both rework the story editor's panels.
