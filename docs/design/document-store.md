# Voyager: document as single source of truth

Design doc · 19 December 2026 · exported from the shared design doc, which stays the working copy

## Summary

Voyager should keep its scene document as the single source of truth, held as conflict-free records and changed only through a small set of operations, and treat the 3D scene as a view of it. Today the truth lives in ff-graph component properties (`ins` / `outs`), and the document is rebuilt from them on save through hand-written `fromData` / `toData` hooks.

The change gives authors undo and redo for every edit, structural ones included, and reliable unsaved-changes tracking. It gives integrators a documented API (`get` / `apply` / `subscribe` on document paths) that also works headless.

The migration runs in phases, with ff-graph kept as a temporary adapter. Phase 1 alone (store, patches, undo) delivers most of what authors will notice; later phases retire ff-graph component by component. Changing the `IDocument` file format is not a goal, but it is allowed where it makes the implementation significantly simpler.

## Current state

The persisted state of a scene lives in ff-graph properties; the JSON document exists only while loading or saving.

- **Load:** `CVDocument.openDocument()` hands the JSON to `NVScene.fromDocument` and `NVNode.fromDocument`, which call each component’s `fromData()` to set its `ins`.
- **Save:** `CVDocument.deflateDocument()` walks the node tree through `toDocument` / `toData()` and rebuilds the JSON. `CVAssetWriter` and the Story save call it with a component filter (`INodeComponents`).
- **Runtime:** components react to `ins.x.changed` in `update()`; the ff-ui editors, tasks, tours and snapshots write properties directly.

Measured on the current `source/client` (61 components), the system leans on the graph only lightly:

| Mechanism | Uses | What it actually does |
| --- | --- | --- |
| `ins.x.changed` checks in `update()` | \~210 | Dirty flags, batched per frame |
| `.on("value", …)` listeners | \~110 | Subscriptions |
| `linkTo` / `linkFrom` | 15 | Derived values: scene bounding box to grid, tape and slicer; scene units to models; environment light intensity |
| Property paths in tours and snapshots | — | Addressing a value |
| ff-ui property editors | — | Editors driven by property schema (preset, min/max, enum, labels) |

### Problems this causes

- **No undo.** Edits go straight into properties, with no single write path to record.
- **Load and save drift.** Each component maps its data twice by hand. `CVFloor` turns `size` into `radius` and fills defaults on load, then reverses it on save; a field forgotten on one side breaks the round trip silently.
- **Saved state can include transient values.** A save reads live properties, which tours, snapshots, URL parameters and the language switch also write.
- **Non-1:1 state is special-cased.** Titles and intros are stored per language but `ins.title` shows one; snapshot targets are `node/3`-style paths built only at save time (`pathMap`).
- **No public data API.** Embedders reach into component `ins` through component lookups.

## Goals and non-goals

### Goals

- The document store is the only source of persisted state; every edit is a CRDT operation applied through one write path, so local, remote and undone edits are handled alike.
- Undo and redo cover every authoring edit, including adding or removing nodes, annotations, articles, tours and tour steps.
- Saving reads the store only, so transient values (tour playback, snapshots, URL parameters, AR, UI) can never be saved.
- Unsaved-changes tracking, “discard changes” and document diffs come from comparing documents.
- One public API, `get` / `apply` / `subscribe` on document paths, used by the Story UI, embedders and scripts alike.
- Documents can be loaded, validated, changed and saved headless (Node or a worker, no WebGL).
- One schema describes the data: validation, defaults, editor metadata and TypeScript types.
- ff-graph is retired once nothing depends on it, and the rewrite ends with no more code than today (see Code budget).

### Non-goals

- Changing the `IDocument` file format or its JSON schema for its own sake. Changes are not excluded when they significantly simplify the implementation, and the CRDT layer is such a case: a v2 format is proposed in IDocument changes (v2) below. Any change needs a version bump, a migration from older documents on load, and a decision on whether older Voyager releases must still read new files.
- Rendering performance. The frame loop and three.js do the same work.
- A real-time collaboration product (presence, cursors, sync server, permissions). All edits already go through the CRDT layer, so collaboration later needs a transport and UI, not a new data model.
- A big-bang rewrite. Every phase ships and leaves Voyager working.

## Target architecture

All persisted state lives in one document store, changed only by patches; everything the user sees is computed from it.

```
                      Writers (Story UI, tasks, API, scripts)
                                    | apply(op)
                                    v
 IDocument file  <------->  Document store  <------->  Undo manager
 (v1 migrated on load)      (records, last write wins)  (local, selective)
                                    | subscribe
                                    v
 Runtime store             Document view              Overrides
 (UI, AR, tour, language)  (values + derived)         (tour and snapshot tweens)
         \                          |                          /
          +-----------------> Effective state <---------------+
                       (override, else document value)
                                    | changed paths, once per frame
                                    v
                         Scene sync -> three.js -> render
```

Writers never touch the scene: they apply operations to the CRDT-backed store, whose undo manager tracks this user’s edits. Remote edits arrive through the same store. The scene sync reads the effective state, where runtime state and overrides sit beside document values but are never saved or undone.

## Core concepts

### Document store

A typed facade over the in-house record store holding the v2 document (see CRDT layer and change format). Nodes, annotations, articles, tours and other items are id-keyed records of last-writer-wins fields; hierarchy and order are fields too. Reads go through a plain-object view kept current by store events, so components never see timestamps.

```ts
interface DocumentStore {
  get<T>(path: Path): T;
  apply(op: Op | Op[], origin?: string): void; // set, create, delete, reparent, reorder, editText
  group(fn: () => void): void;                  // one undo step
  subscribe(path: Path, cb: (value, prev) => void): Unsubscribe;
  undo(): void;
  redo(): void;
}
```

### Operations and undo

Edits use the five operations described in CRDT layer and change format, with ids in every path. `apply()` checks an operation against the schema and writes its fields; undo writes previous values back as new operations.

- **Groups** turn several operations into one undo step (“add model” creates a node, its model and its transform).
- **Gestures** (orbiting the camera, dragging a gizmo) write runtime state every frame and commit one operation when they end.
- **History** is local and selective: undo reverts only this user’s edits, even after remote changes. Saved with the editing-session state, it survives reloads.

### Load and save

Load builds the CRDT document from a JSON file: v1 files are migrated to v2 first, resolving index references and `node/3`-style snapshot paths to ids, then imported with the origin `"import"`. Save exports the CRDT document as v2 JSON, with an optional component filter for `CVAssetWriter`. Merging a document into an open scene is an import into the existing CRDT document.

### Runtime store

State that is never saved and never undone: active tour and step, AR session, UI mode, active language, selection, interaction state, loading progress. Same `get` / `subscribe` API, no history.

### Overrides

Tours, snapshots and URL parameters write temporary values on top of document values. The effective value of a field is its override if one is set, otherwise its document value. Save and undo never see overrides; ending a tour clears them.

### Derived values

Memoised functions of the stores, recomputed when their inputs change: scene bounding box, unit scale, effective title for the active language, and so on. They replace the 15 property links.

### Scene sync

A layer that keeps three.js objects in step with the effective state. Once per frame it takes the batched set of changed paths and updates only the affected objects, replacing the `ins.x.changed` checks. Asset loading is asynchronous: the store says which asset is wanted, a loader reports progress into runtime state.

### Schema

The JSON schema in `source/client/schema` is extended with editor metadata (labels, ranges, enum labels, units, per-field defaults). It drives validation in `apply()`, default values, the editor forms and generated TypeScript types, replacing the three copies that exist today (schema, `fromData` / `toData`, property definitions).

## Migration plan

The migration replaces the old system piece by piece: ff-graph keeps running as an adapter fed by the store until the last component no longer needs it. Each phase ends in a shippable Voyager.

```
 Phase 0            Phase 1           Phase 2          Phase 3          Phase 4
 Safety net    -->  Store and undo -> Components  -->  Editors, API --> Retire graph
 round-trip tests   operations        subscriptions    schema editors   registry, loop
 declared fields    overrides         links removed    public API       headless build
          gate: corpus      gate: save        gate: no ins     gate: API
          round-trips       reads store       reads            versioned
```

Each gate leads to the next phase; the exit criteria below spell them out. Stopping after Phase 1 still leaves a better Voyager.

### Phase 0: Round-trip safety net

- Collect a corpus of real documents (the repository’s sample scenes plus a few large production ones).
- Add tests that load each document and save it again, comparing the JSON (`open → deflate`).
- Declare each component’s persisted fields once (document path, property, default, conversion), for example `{ radius: { path: "size", default: 50 } }`, and generate `fromData` / `toData` from it.

**Exit:** every document in the corpus round-trips unchanged; the code and bundle-size baseline is recorded in CI; no hand-written `fromData` / `toData` remain for migrated components.

### Phase 1: Store as source of truth, undo

- Introduce the record store, the operation vocabulary, undo, the v2 format and the v1 → v2 migration.
- Feed properties from the store in one direction, using the Phase 0 declarations. Writing a persisted property from anywhere else becomes a development-time error.
- Route every authoring write through `apply()`: ff-ui property editors (through an adapter that turns an edit into a patch), tasks, and the annotation, article, tour and snapshot editors.
- Add the runtime store and overrides; move tours, snapshots and URL parameters onto overrides.
- Ship undo / redo and unsaved-changes tracking in Story.

**Exit:** save reads only the store; undo works for value and structural edits; no persisted property is written outside the store.

### Phase 2: Migrate components off ff-graph

- Move each component from `ins.x.changed` to store subscriptions and from `linkTo` / `linkFrom` to derived values.
- Order: simple leaves first (floor, grid, background, environment), then the link-dependent chain (scene units and bounding box → grid, tape, slicer, models), then cameras, lights, navigation, and finally models and derivatives.
- Delete a property once nothing reads it.

**Exit:** no component reads persisted state from `ins`; the 15 links are gone.

### Phase 3: Schema-driven editors

- Extend the schema with editor metadata and generate TypeScript types from it.
- Replace the ff-ui property views in Story with editors generated from the schema, panel by panel as components migrate.
- Publish the public API (`get` / `apply` / `subscribe`) for `voyager-explorer` and embedders, and deprecate direct component access.

**Exit:** Story edits no ff-graph property; the public API is documented and versioned.

### Phase 4: Retire ff-graph

- Replace the remaining graph services with a plain component registry and frame loop.
- Remove ff-graph and reduce ff-ui to widgets.
- Add the headless build: store, schema, transforms and validation, with no three.js.

**Exit:** ff-graph is out of the bundle; documents can be processed in Node.

## CRDT layer and change format

The document is a set of id-keyed records whose fields merge by last-writer-wins, and that is the only CRDT Voyager needs. Hierarchy, ordering and sets are expressed as plain fields, so no list, tree or text CRDT is required, and the merge logic fits in a few hundred lines of in-house code.

### Options under the size limit

No option may add more than ff-graph, which the rewrite removes, weighs today.

| Option | Size, minified + gzip | Verdict |
| --- | --- | --- |
| In-house last-writer-wins record store | 2–4 kB (estimate: 300–500 lines) | Recommended |
| [Yjs](https://www.npmjs.com/package/yjs) 13.6.33, maps and undo only | 25.4 kB (measured) | Fallback; mature sync providers, but hierarchy and ordering still need Voyager code |
| ff-graph today, for comparison | 15.9 kB (measured, with the ff-core parts it uses) | Removed in Phase 4 |
| [Loro](https://www.npmjs.com/package/loro-crdt) 1.21.1 | \~1.0 MB (WASM) | Excluded |
| [Automerge](https://www.npmjs.com/package/@automerge/automerge) 3.6.0 | \~1.4 MB (WASM) | Excluded; also no move and no undo |

The data model uses nothing Yjs maps cannot hold, so switching to Yjs later stays a contained change if its providers become worth 25 kB.

### Data model

Every record (node, annotation, article, tour, tour step, action, audio clip, snapshot state, setup) is a map of fields keyed by its id. Each field stores its value and a timestamp: a Lamport clock plus the peer id.

- **Merge:** for each field the newer timestamp wins; equal clocks are ordered by peer id. Merging is order-independent, so peers converge whatever order operations arrive in.
- **Hierarchy:** each node has a `parent` field. If concurrent reparenting forms a cycle, the node in the cycle with the newest `parent` write is attached to the scene root, the same way on every peer.
- **Order:** an `order` field holds a fractional index string; siblings sort by `order`, then id. Moving an item is one field write.
- **Sets:** tags are fields of a map, `{ [tag]: true | false }`, so concurrent additions both survive.
- **Delete:** a `deleted` field marks the record. Its other fields stay, so undoing a delete only clears the flag.
- **Values:** vectors, colours and quaternions are single values, never merged element by element.

### Change vocabulary

| Operation | Fields written |
| --- | --- |
| `set(id, field, value)` | that field |
| `create(type, id, fields)` | every field, `deleted: false` |
| `delete(id)` | `deleted: true` |
| `reparent(id, parentId, before?)` | `parent`, `order` |
| `reorder(id, before?)` | `order` |

There is no text operation. All text merges at string level: titles, leads and captions are one string per language, and an article body is one string per language (or its separate HTML file), each merged by last-writer-wins. Character-level merging is not needed. JSON Patch (RFC 6902) is not used: its array-index paths shift under concurrent edits.

### Undo

Undo is local and selective. Each user action records the fields it wrote with their previous values. Undo writes the previous values back as new operations, skipping any field someone else has changed since. Redo does the reverse.

- One user action = one undo step: `group()` collects several operations.
- Gestures commit one operation when they end.
- Undoing a create or a delete flips `deleted`, so nothing has to be rebuilt.

### Sync and persistence

- **Published file:** v2 JSON, exported without timestamps or deleted records. The viewer loads it into the same store with every timestamp at zero, so viewer and Story share one code path.
- **Editing session:** the store’s state with timestamps and deleted records, saved as compact JSON beside the published file.
- **Sync:** operations are small JSON messages that any relay can forward; offline edits merge on reconnect. A sync server is out of scope for this plan.

### Code budget

The rewrite ends with no more code than today, measured as lines of TypeScript and as the gzip size of the built explorer and Story bundles. Baseline today: `source/client` 38,600 lines; ff libraries 23,700 lines (ff-graph 6,200, ff-scene 4,600, ff-core 4,500, ff-ui 4,200, ff-three 3,700, ff-browser 500).

- **Removed:** ff-graph; `fromData` / `toData` / `fromDocument` / `toDocument` and the `pathMap` plumbing; property declarations that duplicate the schema; ff-ui property views.
- **Added:** the record store with merge and undo (estimate: 500 lines); the v1 → v2 migration, which replaces the load code; scene sync, which replaces the `update()` bodies about one for one; schema-driven editors.
- **Rule:** every phase gate includes “lines and bundle size at or below the baseline”, checked in CI. A phase that cannot meet it is redesigned before it merges.

## IDocument changes (v2)

The CRDT layer justifies a `2.0` document version: today’s format relies on array positions and parallel arrays, which cannot be merged safely and would otherwise need a large translation layer. With the changes below, the v2 JSON is a direct export of the CRDT document, and `fromFile` / `toFile` reduce to a v1 → v2 migration plus a plain export.

| Area | v1 today | v2 proposal | Why it matters for the CRDT |
| --- | --- | --- | --- |
| References between objects | Array indices: `scene.nodes`, `node.children`, `node.model` / `camera` / `light` / `meta`, `scene.setup`, `meta.leadArticle` | Ids everywhere; each node holds its model, camera, light and meta inline | Indices shift on concurrent insert or delete; ids are stable |
| Node hierarchy | `children` index arrays | Each node has `parent` (id) and `order` (fractional index) | Concurrent reparenting merges without cycles or lost nodes |
| Collections | Arrays: annotations, articles, tours, tour steps, actions, audio clips, snapshot states | Maps keyed by the existing `id`, plus an `order` key where order is shown to users | Concurrent creates and deletes never collide |
| Snapshots | `targets[]` paths like `node/3/<property>` plus `states[].values[]` aligned by position | Each state holds a map from an id-based target (`<nodeId>/<field>`) to its value | Parallel arrays misalign when two people add targets at once |
| Translated text | Duplicated fields: `title` + `titles`, `lead` + `leads`, `tags` + `taglist` | One map per field, `{ [language]: value }` | Translators edit different languages concurrently without overwriting each other |
| Tag lists | Comma-separated strings: `model.tags`, `light.tags`, `viewer.activeTags`, `viewer.sortedTags` | Sets (`{ [tag]: true }`); an ordered list only where order is shown | Concurrent tag additions both survive |
| Transforms | `matrix` or `translation` / `rotation` / `scale` | `translation` / `rotation` / `scale` only | One representation avoids conflicting edits in two forms |
| Scenes and setups | `scenes[]` + `scene` index, `setups[]` referenced by index | One scene object with its setup inline | Removes index references with only one value in use |
| Derived data | `model.boundingBox` stored and edited | Written only by import or derivative processing, never by editing | Avoids concurrent writes of a computed value |

The following stay as they are: vectors and colours as number arrays (each one a single value in the CRDT), `meta.collection` and `meta.process` as free dictionaries, and article bodies as separate HTML files until collaborative article editing is scoped.

### Compatibility

- Voyager loads v1 files by migrating them to v2 on load; the migration uses today’s `pathMap` logic once, then it is no longer needed at runtime.
- Story saves v2 only. Whether an export back to v1 is needed for older viewers and third-party tools is an open question.
- The JSON schema in `source/client/schema/json` gets a v2 version, which also generates the TypeScript types.

## Risks and open questions

### Risks

| Risk | Mitigation |
| --- | --- |
| Hidden writes to persisted properties (ff-ui views, tasks, embed code) bypass the store and break undo | Development-time guard that throws on any persisted-property write outside the store sync; audit by grep before Phase 1 exit |
| Round-trip changes silently alter saved documents | Phase 0 corpus tests run in CI for every phase |
| Per-frame gestures flood history or slow the frame loop | Gestures write runtime state; one merged patch on gesture end |
| Non-1:1 state (per-language titles and annotations, derivatives and quality levels, snapshot target paths) resists a clean mapping | Model it explicitly in the store schema; keep conversions inside `fromFile` / `toFile` |
| ff-ui, ff-scene and ff-three are built around `Property`, so the rewrite is large | Adapter phase keeps everything working; migrate component by component; stop after Phase 1 if needed |
| Embedders relying on component `ins` break | Keep the adapter through Phase 3; publish the new API and a deprecation period before Phase 4 |
| Long migration stalls halfway | Every phase is independently useful and shippable; Phase 1 carries most of the user-facing value |

### Open questions

- In-house store or Yjs maps: the in-house store is recommended. Revisit if a Yjs provider (sync server, offline storage, presence) would save more code than its 25 kB costs.
- Sync and storage: which provider or server stores editing-session state and relays updates, and where the editing-session snapshot lives next to the published JSON?
- Older readers: is an export to v1 JSON needed for older Voyager releases and third-party tools, and for how long?
- Is the viewer’s default camera pose document state (undoable, merged) or runtime state committed explicitly by “save view”?
- Which embedders and third-party integrations depend on `ins` today, and on what timeline can they move?

## Next steps

The first step is a prototype of Phases 0 to 2 on one dependency chain, to judge the store API, change batching and undo on real code before committing.

- [ ] Build the round-trip corpus and CI test (Phase 0).
- [ ] Prototype the record store, the operation vocabulary, undo and the v1 → v2 migration for the slice: scene units and bounding box, grid, tape, floor, background. Measure its lines and gzip size against the budget.
- [ ] Migrate those components to store subscriptions and derived values, removing their links.
- [ ] Add undo / redo for one value edit (floor colour) and one structural edit (adding and removing an annotation).
- [ ] Review the prototype and the open questions, then decide whether to start Phase 1 for the whole codebase.

### Prototype results

The first slice works: floor, grid, background, tape and slicer now live in the record store, on branch `claude/happy-mccarthy-91rsqv` (commit 4f84f30). All 244 tests pass, 22 of them new.

| Measure | Result |
| --- | --- |
| Store size in the explorer bundle | +1.7 kB gzip (390.3 → 392.0 kB); estimate was 2–4 kB |
| Store code | 236 lines of `RecordStore`, 69 lines of field declarations |
| Code removed | `fromData` / `toData` of 5 components, 137 lines |
| Net lines in `source/client` today | about +350: the store is a fixed cost, repaid as more components move and ff-graph goes |

Findings for the design:

- **Setup features already split runtime from document.** Edits change the live inputs; Capture’s “Save” copies them into the document. That commit is now one store group, so it undoes as one step, and undo or a remote edit updates the live inputs.
- **Loading has side effects to exclude from undo.** Explorer re-caches the setup after applying URL parameters; it now writes with the origin `"import"`.
- **Saving is not idempotent today, before any change.** The first save adds the camera’s near and far planes (derived from the scene) and empty meta titles. These belong in Derived data, and the round-trip test allows only that first-save drift.
- **Version numbers collide.** The default template already says `"2.0"` while `CVDocument` writes `"1.0"`, so the new format needs a distinct number, for example `"3.0"`.
- **Not yet covered:** structural edits in the scene (annotations, tours), the v1 → new-format migration, and Story’s undo buttons and shortcuts. Store-level tests already cover create, delete, reparent, reorder and their undo.

## Sources

Library capabilities were checked against the published npm packages on 19 December 2026; sizes were measured with esbuild 0.24 (minified) and gzip -9: [loro-crdt 1.21.1](https://www.npmjs.com/package/loro-crdt), [yjs 13.6.33 and 14.0.0 release candidates](https://www.npmjs.com/package/yjs), [@automerge/automerge 3.6.0](https://www.npmjs.com/package/@automerge/automerge). Further reading:

- [Loro: undo](https://www.loro.dev/docs/advanced/undo) and [Loro: movable tree CRDTs](https://loro.dev/blog/movable-tree)
- [Yjs: UndoManager](https://docs.yjs.dev/api/undo-manager)
- [Automerge 3.0 announcement](https://automerge.org/blog/automerge-3/)
- [Da and Kleppmann, Extending JSON CRDTs with move operations](https://arxiv.org/abs/2311.14007)
- [Stewen and Kleppmann, Undo and redo support for replicated registers](https://arxiv.org/html/2404.11308v1)
