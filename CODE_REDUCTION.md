# Code reduction study

Survey of where Voyager (client + `libs/ff-*`) could shed code or complexity. Nothing here is implemented yet. All figures are estimates. The rewrite figures (A–F) are rough orders of magnitude that need a closer look.

Baseline (TS + SCSS, excluding tests and server): **~68k lines**, of which `source/client` ~42.6k and `libs/ff-*` ~25.4k.

- **Incremental changes (1–9):** ~8–10k lines (12–15%), without touching the core design.
- **Rewrites (A–F):** perhaps another 5–8k lines. Their main benefit is fewer moving parts, not the line count.

## The changes at a glance

| ID | Change | Est. lines | Risk | Run |
|----|--------|-----------:|------|-----|
| 8 | Delete unreachable files | −240 | None | 0 |
| 9 | Remove unused CSS selectors | −210 | Low | 0 |
| 2 | Drop ff-core `Vector2/3/4`, slim `Color` | −2,000 (with tests) | Low | 0 |
| 6 | Remove unused generic parts of ff-graph | −770 | Low | 0 |
| 7 | Single-source document schema | ~−400 at most; dropped | Low | — |
| 1 | Declarative document serialization | −1,200 to −1,400 estimated; −143 done | Low, with round-trip tests | 1 |
| 4 | Collapse the light stack | −700 to −1,000 estimated; −441 done | Medium | 1 |
| C | Reactive UI binding, Lit 3 | −500 to −800 estimated; −250 done | Medium | 2 |
| 3 | Replace the dock system with a fixed layout | −1,100 to −1,300 estimated; with #5, −2,687 done | Medium | 2 |
| 5 | One property editor, drop the expert column | −600 to −900 estimated; done with #3 | Medium | 2 |
| E | Story tasks without the component layer | −400 to −700 on a closer look; deferred | High | after 3 |
| M | Merge `libs/ff-*` into the client | small; −134 done | Low (but see upstream) | 3 |
| A | One document instead of a graph of documents | −1,000 to −2,000 estimated; −669 done (the graph part) | High | 3 |
| B | One scene hierarchy instead of two | −800 to −1,200 estimated; −340 done | High | 3 |
| 6+ | Remove property links | −350 estimated; −495 done | High | 3 |
| G | Lean ff-graph core | −1,500 to −2,500 estimated; −485 done (unused API only) | High | 3 |
| D | One storage layer | −1,000 to −1,500 estimated; −232 done | Medium | 4 |
| F | One timeline for animation | dropped after reading (see F) | — | 5 |

## Constraints for every run

- **Documents must keep loading.** `.svx.json` files in the wild must load unchanged, and saved files must stay readable by upstream Voyager unless the format is deliberately forked. Add round-trip tests on real scene documents before Run 1 and before anything in Run 3 or later.
- **Properties stay addressable by path.** Snapshots, tours and actions store state as `"<component>/<property>"` paths, and the document records them through `pathMap`. The property editors and the audio/action triggers work on the same properties. A rewrite may change how properties are stored and wired, but every piece of state must remain a named, typed property reachable by a stable path.
- **Upstream first where possible.** Work meant for Smithsonian upstream is branched from `upstream/master`, not from our `master`; the UI work stays on our `master`. See [Upstream or fork](#upstream-or-fork) for the split.
- **One branch per future PR,** named `reduce/<run><letter>-<topic>` and created when its work starts. PR #14 tracks them.
- **Small test suite.** Tests total ~3k lines, so most regressions will be found by hand, in the story editor especially.

## Runs and their order

```
Run 0 (cleanup) ── done
Run 1 (tests → serialization → lights) ── done
Run 2 (C → 3 + 5) ── done; E deferred until after Run 3
Run 3 (M → A → B → links → G) ── done; A's permanent document and G's rewrite deferred
Run 4 (D) ── done, much smaller than estimated
Run 5 (F) ── dropped: no shared mechanism
Run 5 (F)                      ← after Run 3 if Run 3 happens
```

### Run 0: Cleanup (8, 9, 2, 6)

No dependencies, no behaviour changes. Done in three branches: `reduce/0a-cleanup` (#8, #9, #2), `reduce/0b-graph-unused` (#6) and `reduce/0c-fork-cleanup` (fork-only leftovers).

- **#6 first:** removing ff-graph's JSON serialization leaves `TypeRegistry` close to unused. Keep it until A shows whether string-keyed component creation is still needed.
- **#2's Color helper:** if Run 2 is planned, write the replacement as a plain module the new property editor (#5) can reuse.

### Run 1: Serialization and lights (tests → 1 → 4)

Done in three stacked branches on `upstream/master`:

| Branch | Content | Lines |
|--------|---------|------:|
| `reduce/1a-roundtrip-tests` | Round-trip tests: three documents (every feature, a minimal one, the default template) must validate, save as recorded, save valid and re-save unchanged | +117 code, +3,365 fixtures |
| `reduce/1b-serialization` | #1: `io/documentFields.ts` and field tables in 14 components and models | −143 |
| `reduce/1c-lights` | #4: one `CVLight` mixin; each light class declares its fields | −441 |

**#7 was dropped.** Deriving the interfaces from the JSON Schema saves about 400 lines at most, and needs either the published `*.schema.json` files turned into TS constants or a codegen step. The round-trip tests check the saved documents against the JSON Schema, which covers what #7 was for.

**#1 saved far less than estimated.** The tables still name every saved field, so the gain is the fallback and default-skipping boilerplate around each field, about one line in two. The irregular code (`CVSnapshots`, `CVImagePlane`, `CVMeta`, `NVNode`, `CVCamera`, `CVNode`) was left alone; converting the parts of it that fit might save another 100 to 200 lines.

**#4 collapsed only the client layer.** The ff-scene `C*Light` classes remain. Merging them in would save perhaps 200 to 300 more, but they are generic ff-scene code, so it belongs with M (Run 3).

**Behaviour changes**, listed in the commit messages:
- `||` fallbacks became `??`: for example, a viewer `arScale` of 0 is now kept, not read as 1.
- An annotation `zoneIndex` below −1 is now saved.
- The sun light now saves its tags.
- An unknown shadow resolution reads as Medium for every light.

**Upstream oddities the tests pin down** (recorded as they are, not fixed):
- Loading a slicer axis resets `inverted`.
- Material `normalSpace` is never read or written.
- Annotation `visible` is not saved, and `expanded` always loads false.
- A tape without `enabled` is saved as enabled.
- A sun light without a time zone loads in the machine's time zone.
- The default template's empty collection titles change on the first re-save.
- Image planes can't build their shader without WebGL, so the tests stub it.

**Merging into our `master`:** `CVModel2`, `CVViewer` and `CVOrbitNavigation` conflict, because our fork saves more fields (`castShadow`, `receiveShadow`, the `Default` shadow side, `introEnabled`, `pivot`). Each needs table entries added; the logic doesn't change.

### Run 2: Story editor UI (C → 3 + 5; E deferred)

1. **C first:** with automatic subscriptions in place, #3, #5 and E are written once in the new style instead of the old. The move to Lit 3 belongs in C.
   - **Overlap with A:** about 460 lines of C's target are active-document handlers that A would delete. If A is planned, leave them alone in C, or run the A spike first (see Run 3).
2. **#3 and #5 together:** both rework the story editor's panels and the expert column. Decide whether Hierarchy, Inspector and Console stay before starting:
   - Dropping them removes `HierarchyTreeView`, which B would otherwise have to rewrite.
   - Dropping them also removes the `DocumentList`, which A deletes anyway.
3. **E last:** it rewrites every task view; do it once the panel layout and the binding style are settled.

**C is done,** in three branches:

| Branch | Base | Content | Lines |
|--------|------|---------|------:|
| `reduce/2a-lit3` | upstream | Lit 3 in place of lit-element 2 / lit-html 1 | +40 / −29 |
| `reduce/2b-reactive` | 2a | `CustomElement.watch()`, a Lit reactive controller; views that are the same in both repositories converted | +154 / −300, +105 tests |
| `reduce/2c-reactive-fork` | our `master` + 2b | Our own views converted | +94 / −196 |

- **Lit 3 regressions found and fixed:**
  - Elements appended outside `render()` (popups) were cleared on re-render.
  - `performUpdate()` calls did nothing.
  - An event binding with stray text was rejected.
  - The tour navigator stopped updating, because `updated()` overwrote a div holding a binding.
- **How it was checked:** the rendered DOM (light and shadow) of the explorer and story editor was compared with the old build, in 21 UI states and after 20 property changes made from code. Both repositories are identical, except that an `aria-label` bound to `null` is now empty instead of the text "null".
- **Subscription bugs fixed along the way:**
  - Property editors never unsubscribed, and subscribed twice.
  - `NodeTree` subscribed again on disconnect.
  - `TourPanel`, `ChromeView` and `MainMenu` stayed on the document that was active when they connected.
- **Why the savings are smaller than estimated:** many handlers do more than subscribe. The story's `MainView` is left for #3, and `SceneView` keeps its own document handling.
- **Remaining dev-mode warning:** Lit 3 flags ff-scene's `PropertyField` for scheduling an update right after one. It's a performance note only, and #5 deletes `PropertyField`.

**#3 and #5 are done,** in one branch, with the expert column dropped:

| Branch | Base | Content | Lines |
|--------|------|---------|------:|
| `reduce/2d-layout` | 2c | Fixed columns and a `TabStack` element in place of the dock; Hierarchy, Inspector, Console and the document list removed, with ff-scene's property UI | +338 / −3,025, +55 tests |

- **What went:**
  - the five `Dock*` files and their CSS
  - `HierarchyTreeView`, `SelectionView`, and ff-scene's `PropertyView`, `PropertyField` and `PropertyTree`
  - `PopupOptions`, used only by `PropertyField`
  - the story's `InspectorPanel`, `ConsolePanel` and `DocumentList`
- **What stayed:**
  - the Expert task set (its tasks, not its column)
  - the `.ff-property-tree` and `.ff-property-field` rules the Settings panel and the import menu use
- **Savings:** larger than estimated, because the expert column took its tree, property editor and popup menu with it.
- **How it was checked:** the story was compared with our `master`'s build at 1600, 800 and 420 pixels wide, through tab switches and two tasks. The checks covered:
  - the position and size of every panel, which is the same
  - pixel diffs
  - dragging the column and stack splitters
  - the notes editor sliding in and out
  - the drawer and peek
  - widening the screen again

  The one difference: the side column's stacks split exactly 30/70, where the dock measured 30.094%, so the Settings tab sits one pixel higher.

**E is deferred.** A closer look shows less glue than assumed:

- **The boundary is small:** each task view touches its task 0 to 17 times, mostly through a few properties and events.
- **Most task code is real work:**
  - pointer tools and the per-frame `tick()` (Pose)
  - saving and restoring the viewport settings (`CVTask`)
  - property links to the model (Pose)
  - the provider's rule that only one task runs, or the Assets task while its tab shows
- **What merging task and view would save:** file headers and imports, the `ins`/`outs` declarations, the `update()` dispatch on changed inputs, and `createView()`. That comes to about 400–700 lines across ten tasks.
- **Why wait:** tasks lean on the graph for `tick()`, links and the provider's scoping, so G (Run 3) changes what E would be written against. Rewriting all ten tasks first would mean writing them twice.

### Run 3: Graph core (M → A → B → links → G)

1. **M:** merge the libs into the client, so ff-graph and ff-scene can be changed as app code without keeping them generic.
2. **A:** flatten the nested graphs. Start with a throwaway spike branch to see how much falls away; the spike can happen early, even before Run 2, because its result decides how much of C is worth converting.
3. **B:** use three.js's scene graph as the only hierarchy. It touches every component that walks the hierarchy, so it comes after A, which already reduces the graphs to one. Do #5 first if the expert Hierarchy panel is to go.
4. **Links (6+):** remove property links and replace the dozen call sites with direct value forwarding. Easier after A and B, which shrink the update-order questions links answer.
5. **G:** lean ff-graph core. Last, because its savings come from A, B and the links removal; on its own it would only restate the current design.

**Done,** in six branches on `upstream/master`, stacked:

| Branch | Base | Content | Lines |
|--------|------|---------|------:|
| `reduce/3-base` | upstream | Merge of the upstream-bound branches so far: 0a, 0b, 1c (with 1a, 1b) and 2b (with 2a) | — |
| `reduce/3a-libs` | 3-base | M: one `libs/tsconfig.json` with the client's settings (`npm run check-libs`) in place of six composite lib builds that no longer compiled (402 errors) | +12 / −146 |
| `reduce/3b-flat-graph` | 3a | A: documents create their nodes in the system graph, their scene under the master scene. `CGraph`, `CRenderGraph`, `acrossGraphs`, graph scopes and the selection's active graph removed | +87 / −756 |
| `reduce/3c-one-hierarchy` | 3b | B: `CHierarchy` folded into `CTransform`, keeping the API that has callers | +153 / −493 |
| `reduce/3d-follow` | 3c | 6+: `Property.follow()` in place of links; `PropertyLink`, `LinkableSorter` and `convert` removed | +149 / −644 |
| `reduce/3e-lean-graph` | 3d | G: unused ff-graph and ff-scene API removed (~90 methods) | +3 / −488 |

In all, −2,123 lines; ff-graph's sources went from 5,227 lines to 3,459.

- **How it was checked:** tsc errors equal the base (4), `npm run check-libs` is clean, `npm test` passes (119, with new follow tests), and the webpack build passes. In the browser:
  - The DOM of the explorer and story in 21 UI states matches the base build.
  - Reloading the explorer's `document` twice leaves one document, as it loaded.
  - Hierarchy queries, traversal, event propagation and hierarchy events return the same on every node before and after 3c.
  - Every followed value matches before and after 3d: bounding boxes, units, the environment light, AR settings, and lights following the camera.
- **Bugs fixed on the way (3b):**
  - Reloading the explorer piled up documents. `SceneView` unsubscribed a different callback from the one it subscribed, and `CVImagePlane.dispose` threw when its image never loaded.
  - With one graph, the old document must go before the new one is created, and a document disposes its scene's nodes before the setup they use.
- **Behaviour changes (3d):**
  - An object property no longer resets to null when it stops following.
  - `setValue(value, silent, noevent)` no longer reaches followers.
- **Update order still matters:** the round-trip tests fail if a followed component isn't updated before its followers, so `Graph.sort` keeps a short depth-first pass over the follow sources.
- **Deferred: A's permanent document.**
  - What it means: views would subscribe once, instead of on every active-document change.
  - What it would save: the handlers total 377 lines in 27 methods, half of them in tasks (E). Their subscribe and unsubscribe lines would move to `create()`/`dispose()`, so the saving is about 150–200 lines.
  - What it costs: rebuilding the explorer on every `document` or `root` attribute change, because `fromData` doesn't reset what a document leaves out.
- **Not done: B as "three.js only".**
  - The tree in `CTransform` is about 100 lines, and the three.js tree also holds the objects of non-transform components.
  - Mapping objects back to components would cost as much as it saves.
- **Not done: G's rewrite.** What remains is property groups, components, the update loop, registries, providers and `CTweenMachine` (473 lines, part of F). A lean core with the same property model would save perhaps 1,000–1,500 more, but it is a rewrite of what everything stands on.
- **E can go now:** links are gone, and providers scope only to a node or the system.
- **Merging into our `master`:** Run 3 adds no conflicts. The four files that conflict (`AnnotationSprite`, `CVModel2`, `CVOrbitNavigation`, `CVViewer`) are the ones `reduce/3-base` already conflicts in.

### Run 4: Storage layer (D)

Independent of the others. It is easier after M (ff-scene's `CAssetManager` and `WebDAVProvider` become app code) and touches the Media panel, so coordinate it with Run 2's panel work.

**Done,** in one branch on our fork, as the fork changed the media manager, the writer and save reporting:

| Branch | Base | Content | Lines |
|--------|------|---------|------:|
| `reduce/4a-storage` | `reduce/2d-layout` | `IStorage` with `WebDAVStorage` and `MemoryStorage`; `CAssetManager` merged into `CVMediaManager`; `CVStandaloneFileManager` and `WebDAVProvider` removed | +692 / −924 code, +82 tests |

- **What was duplicated:** only the file access itself.
  - `CVMediaManager` branched on the standalone file manager in seven methods.
  - `CVAssetWriter`, `CVOverlayTask`, `ArticleEditor` and `CVStoryApplication` each checked for it too, and the writer and the overlay task made their own PUT requests.
  - All of them now go through `mediaManager.storage`.
- **Why the estimate was wrong:** the 4,600 lines counted the readers (`io/*`, `CVAssetReader`), the `Derivative`/`Asset` models and `CVModel2`'s loading code. Read closely, those are thin wrappers around three.js loaders, revision tracking and document data, not a second copy of anything. What's left is small, for instance `AudioReader`'s hand-written XHR (~25 lines).
- **How it was checked:**
  - tsc, `check-libs`, `npm test` (240, with new `MemoryStorage` tests) and the webpack build pass.
  - Against `reduce/2d-layout`, both served by the repository's WebDAV dev server, a script drove the media manager and the writer: upload, create folder, rename, move, move selected, delete selected, conditional writes and a document save. In standalone mode it dropped a scene with files, read them back through blob URLs, wrote, renamed, deleted and downloaded the package. The trees, the files on disk and the zip match, apart from the rename fix.
  - The DOM in the 21 UI states matches.
- **Bugs fixed:**
  - Renaming a file in the scene's top folder moved it to the server's root, outside the scene. The bug is upstream too.
  - Dragging files between folders of the media tree, and creating folders, did nothing useful in standalone mode.
- **Behaviour changes:**
  - Media panel uploads now fail on an HTTP error instead of being taken as done.
  - An overlay map saved in standalone mode clears its unsaved flag.

### Run 5: Animation timeline (F)

Snapshots address state through the graph's property paths. If Run 3 happens, do F after it, so the timeline is written against the final property model. If Run 3 does not happen, F can go at any time after Run 1.

---

## Upstream or fork

Checked against `Smithsonian/dpo-voyager` `master` (875c886, rc-69, 2026-12-01).

- **History:** upstream is a strict ancestor of our `master`: we are 110 commits ahead and 0 behind. A branch cut from `upstream/master` merges into our `master` cleanly unless it touches the same lines as our own commits.
- **Size:** upstream is ~63.3k lines (client 38.7k), ours ~66.9k (client 42.3k).
- **Where we differ:**
  - **Libs:** only 12 files differ. ff-core and ff-graph are identical. Elsewhere: ff-scene's `PropertyField` and styles, ff-three's `CameraController` (Fly/Walk and the pivot), and ff-ui's dock tweaks plus `Popup`/`MessageBox` (deleted here).
  - **Client:** the differences sit in the story UI (fixed dock layout, task bar, Settings panel, Collection, Capture), the explorer popups (`sv-modal`) and help, saving and asset writes, and fonts.
- **Upstream is open to this kind of work:** it is active (~440 commits in 2026) and already merged lib refactors from us, e.g. "Replace CFullscreen with dedicated helpers" in rc-69.

### Where each change belongs

| ID | Base | Notes |
|----|------|-------|
| 2 | upstream | ff-core is identical; the same seven `Color` users exist upstream. |
| 6 | upstream | ff-graph is identical. |
| 8 | split | Upstream: the four ff-ui theme files (174 lines) are dead there too. Fork only: `ff-browser/localStorage.ts` is dead only here, because upstream still saves the dock layout with it. |
| 9 | split | Upstream: the ff-ui utility classes and a dozen story and explorer selectors (~200 lines) are dead there too. Fork only: `.sv-collection-panel`. Ignore the `tox-*` hits (TinyMCE uses them at runtime) and `sv-annotation-img`/`sv-pin-annotation` (possibly used in authored content). |
| 7 | upstream | Schema identical apart from our `setup.schema.json` additions; land those first or together. |
| 1 | upstream | Same serialization code. We changed `NVNode`, `CVModel2`, `CVSnapshots` and `CVTours` a little (node identity on round-trip), so expect small conflicts when merging back. |
| 4 | upstream | Light files identical. |
| C | split | Lit 3 and the reactive controller in `ff-ui/CustomElement` are upstream work. Converting the story views happens here, because most of them differ from upstream. Explorer views can go either way. |
| 3 | fork | Upstream's story layout is user-rearrangeable and saved to localStorage, with regular and expert layouts. Removing the dock there drops a feature; our `master` already uses a fixed layout, which makes the dock pure overhead here. |
| 5 | fork | The Settings panel and the expert-column question are our UI. ff-scene's property UI could go upstream later, if upstream also drops it. |
| E | fork | Task views and `CVTask`/`CVTaskProvider` were heavily reworked here. |
| M | upstream (small) | Upstream already holds the libs in-tree; what is left is aliases, tsconfigs and `tsc -b libs`. |
| A, B, 6+, G | upstream | The engine is the same code in both. These are large, and upstream may not want them; the A spike's numbers are the material to discuss with them. |
| D | upstream, with care | Same structure, but we changed `CVMediaManager`, `CVAssetWriter`, the readers and save reporting. Either send those changes upstream first, or do D here. |
| F | upstream | Mostly the same code; we changed `CVSnapshots` and `CVTours` slightly. |

### Effect on the runs

- **Run 0** became three branches: two on upstream (#8, #9 and #2; then #6) and a small fork one.
- **Run 1** is all upstream work; merging it into our `master` needs a few fork-only fields added to the tables.
- **Run 2** is fork work, except C's foundation (Lit 3 plus the controller), which goes upstream first. The order becomes: C foundation (upstream) → C conversion, #3 + #5 (fork). E waits for Run 3. The foundation branches also convert the views that are the same in both repositories, so they don't conflict with our `master`.
- **Run 3, Run 4 and Run 5** are upstream work if upstream agrees. If not, they become fork-only, and our `master` diverges for good in the engine, which is the same decision the old constraint asked for.

### Workflow

- **Upstream-bound work:** branch from `upstream/master` and push the branch to our repository only. Nothing is sent to Smithsonian until the work is fully done; the PRs there are opened by hand. Our `master` can merge the same branch meanwhile. Upstream merges branches rather than squashing, so pulling its release later is then mostly a no-op for that work.
- **Fork work:** branch from our `master` as usual.
- **Keep our `master` close to upstream** (merge each upstream release) so upstream branches keep merging cleanly.

---

## Incremental changes in detail

### 1. Declarative document serialization

About 2,200 lines of the client are hand-written `fromDocument` / `toDocument` / `fromData` / `toData` / `setFromSavedData`. The largest are in `CVImagePlane`, `CVSnapshots`, `models/Annotation`, `CVMeta`, `CVModel2`, `NVNode`, `CVTours` and the eight lights.

Most of it repeats one pattern:

- copy a property value, falling back to `ins.x.schema.preset`
- map enums to and from strings
- leave out values that are at their default

A single per-component mapping table (property name, document key, optional enum or transform) plus one generic reader/writer would replace most of it. The irregular cases (`CVSnapshots`, `CVImagePlane`) would keep custom code.

### 2. Delete ff-core `Vector2/3/4` and slim `Color`

- **Vectors:** `Vector2.ts`, `Vector3.ts` and `Vector4.ts` total 1,560 lines and have only three users:
  - `Color`
  - `ff-ui/ColorEdit`, which keeps one HSV triple in a `Vector3`
  - `ff-ui/VectorSlider`, which keeps one x/y pair in a `Vector2`

  three.js already provides vector math.
- **Color:** `Color.ts` (633 lines) is used in six places. They need only `fromArray`, `toString`, `setHSV`/`toHSV`, `toRGBArray`/`toRGBAArray`, `cloneValue` and `setString`. That fits in about 100 lines, or in `THREE.Color` plus an HSV helper.

### 3. Replace the ff-ui dock system with a fixed layout

`DockView`, `DockPanel`, `DockStrip`, `DockStack` and `DockPanelHeader` total 1,152 lines, plus about 75 lines of dock SCSS. Their only user is `ui/story/MainView.ts`, which hard-codes a single 3-column layout.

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
- **Graph serialization:** `toJSON`/`fromJSON` on `Graph`, `Node`, `Component`, `Property` and `PropertyGroup` (~180 lines). Voyager writes its own document format.
- **`convert.ts`:** 310 lines of type conversion between linked properties. It could drop to about 30, because Voyager's links connect properties of the same type.

**6+. Property links themselves (another ~350 lines, Run 3):** they're used in about 12 places (`CVGrid`, `CVTape`, `CVSlicer`, `CVScene`, `CVModel2`, `CVViewer`, `CVEnvironmentLight`, `CVOrbitNavigation`, `CVPoseTask`). Links also decide the order components update in (`LinkableSorter`), so removing them needs care.

### 7. Define the document schema once

The document schema is written twice:

- TS interfaces in `source/client/schema/*.ts` (~700 lines)
- JSON Schema in `schema/json/*.schema.json` (1,468 lines)

Deriving the TS types from the JSON (for example with `json-schema-to-ts`'s `FromSchema`) removes most of the hand-written interfaces. Keep the JSON as the source of truth because it defines the file format.

**Dropped in Run 1:** a closer count puts the saving at about 400 lines at most, and the round-trip tests already check saved documents against the JSON Schema.

### 8. Delete unreachable files

Tracing imports from the four webpack entry points finds no reference to:

- `libs/ff-ui/source/styles/_crt.scss`, `_bright.scss`, `_dark.scss` and `_midnight.scss` (174 lines)
- `libs/ff-browser/source/localStorage.ts`, on our `master` only

An earlier version of this list also named `_normalize.scss`, `ui/_fonts.scss` and `editor_css/overrides.scss`. That was wrong: the trace missed bare SCSS `@use "name"` and `?raw` imports, and all three are in use.

### 9. Remove unused CSS selectors

These are mostly ff-ui utility classes (`ff-position-*`, `ff-align-*`, `ff-caret-*`, `ff-frame`, `ff-menu`, …) and about 20 selectors in the story styles. The rest of the CSS is in use.

---

## Rewrites in detail

The figures below come from sizing the code involved, not from a design. Each needs a closer look before anyone commits to it.

### A. One document instead of a graph of documents

- **Today:** each `CVDocument` owns a nested `innerGraph`, held together by `CGraph` and `CRenderGraph`, with traversal flags like `acrossGraphs`. `CVDocumentProvider` announces "active document" changes.
- **In practice:** there is only ever one document. `StoryApplication`, `ExplorerApplication` and `MiniApplication` all go through `createDocument` / `amendDocument` on that single active document, and reloading replaces it.
- **Cost of the current design:**
  - 33 files react to active-document changes (~460 lines of `onActiveDocument`-style handlers that subscribe and unsubscribe as documents swap).
  - the nested-graph code in ff-graph and ff-scene
  - the expert-mode `DocumentList`
- **Proposal:** make the document the system's own graph, and rebuild on reload. Most of that wiring goes away.

### B. One scene hierarchy instead of two

- **Today:** `CHierarchy` (508 lines) keeps a parent/child tree of components, and `CTransform` mirrors it into three.js's `Object3D` tree. `CObject3D` and `CScene` then attach objects onto it.
- **Proposal:** use three.js's tree as the only one, with each node owning an `Object3D`. That removes `CHierarchy`, most of the sync code, and part of `HierarchyTreeView`.

### C. Reactive UI binding

- **Today:** UI elements subscribe and unsubscribe by hand:
  - about 980 lines of `connected` / `disconnected` / `onActive*` methods
  - 220 `.on` / `.off` lines
  - 78 manual `requestUpdate()` calls
- **Proposal:** a Lit reactive controller (or signals) that subscribes automatically to the properties and components a view reads.
- **Also needed:** the move from `lit-element` 2 / `lit-html` 1 to Lit 3; those versions are end-of-life anyway.
- **Benefit:** besides the lines, it removes a whole class of subscription-leak and stale-view bugs.

### D. One storage layer

- **Today:** about 4,600 lines cover file access, through three separate paths:
  - HTTP/WebDAV via ff-scene `CAssetManager` and `WebDAVProvider`, plus `CVAssetManager`
  - drag-and-drop blob URLs via `CVStandaloneFileManager`
  - the media tree via `CVMediaManager`

  The readers (`io/*`, `CVAssetReader`), `CVAssetWriter`, the `Derivative`/`Asset` models and `CVModel2`'s loading code sit on top of these.
- **Proposal:** one storage interface (read, list, write) with two implementations: HTTP/WebDAV, and in-memory or zip.
- **Caveat:** the least certain estimate here; the area was measured, not read closely.

### E. Story tasks without the component layer

- **Today:** each editor mode is a `CV*Task` component paired with a `*TaskView` element (5,500 lines), plus 2,000 lines of tools and the task/tool providers.
- **The glue:** activating and deactivating tasks, provider events, and copying state between task and view.
- **Proposal:** let each view own its state and talk to the scene directly.
- **Measured in Run 2:** the glue is thinner than this assumed. See Run 2 for the numbers and why E now waits for G.

### F. One timeline for animation

- **Today:** `CTweenMachine`, `CVSnapshots`, `CVTours`, `CVActionManager`, `CVAudioManager` and their tasks total about 3,500 lines. Tours are sequences of snapshots, actions trigger state changes, and audio runs on its own clock.
- **Proposal:** one timeline/state model that still reads and writes the current document format.

**Checked in Run 5 and dropped.** Read closely, the five components share no mechanism, so there is nothing to merge:
- `CTweenMachine` and `CVSnapshots` interpolate property values between saved states. `CVSnapshots` adds what Voyager needs on top: camera arcs that keep their winding, annotation-view timing, state changes on a subset of properties, and the document format.
- `CVTours` is navigation over those states: step requests, language-dependent texts, saving the scene before a tour and restoring it after.
- `CVActionManager` plays the models' glTF clips through three.js's `AnimationMixer`, and changes annotation visibility. Its coupling to tours (queueing clips until a step's transition ends) is a few event handlers.
- `CVAudioManager` drives an `HTMLAudioElement`, with captions, languages and a player view.

One timeline would put interpolation, clip playback and audio behind one clock and one data model. That's a redesign with new behaviour to define and test, not a reduction; its size would be close to what it replaces. The unused-method scan finds nothing in these files. What's left is small and local:
- unused outputs and inputs on `CTweenMachine` (`time`, `completed`, `start`, `switch`, `count`, `clear`): about 15 lines;
- the five language getter/setter pairs in `CVTours`, which a helper could shorten by about 45 lines.

The task halves (`CVToursTask`, `CVActionsTask`, `CVAudioTask` and their views, about 1,600 lines) belong to E.

### G. Lean ff-graph core

After A, B and the links removal, what is left of ff-graph's core is about 3–4k lines: property groups, components, the update loop, registries, events (`Publisher`), trackers and providers. A lean core with the same property model might be ~1.5k.

### M. Merge the libs into the client

This fork is the only consumer of `libs/ff-*`. Merging removes:

- six tsconfigs
- the webpack and tsconfig path aliases
- the `tsc -b libs` build

It also removes the "keep it generic" constraint that justifies 2, 5, 6 and everything in Run 3.

---

## Checked and not worth pursuing

- **`CameraController` / `UniversalCamera`:** custom and covered by tests; the Orbit, Fly and Walk modes are all used. Fly and Walk exist only in our fork; upstream's controller is orbit-only, at 459 lines.
- **`RenderQuadView` / `QuadSplitter`:** the Pose task uses the quad layout.
- **Light helpers and `Bracket`:** `CPickSelection` uses them for selection feedback.
- **Annotation sprites (Circle, Standard, Extended):** they really differ; at best ~150 lines of shared code.
- **`CVARManager`:** a self-contained WebXR feature.
- **Explorer UI:** already fairly lean.
- **Whole dead files:** few beyond #8.
- **A plain-class model with getters and setters** in place of the graph: ruled out by the property-path constraint above.

## Suggested start

1. **Run 0:** done, about 3,100 lines in three branches (see PR #14).
2. **Run 1:** done, about −580 lines of code plus round-trip tests, in three branches (see PR #14).
3. **Run 2:** done, about −2,900 lines on our `master`'s side (see PR #14).
4. **Run 3:** done, about −2,100 lines on upstream's side, in six branches (see PR #14).
5. **Run 4:** done, −232 lines on our fork (see PR #14).
6. **Run 5:** F dropped after reading the code (see F). Next: E on our `master` once Run 3 is merged there.
