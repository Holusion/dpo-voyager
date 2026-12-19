/**
 * 3D Foundation Project
 * Copyright 2025 Smithsonian Institution
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import Component, { types } from "@ff/graph/Component";
import CTransform from "@ff/scene/components/CTransform";

import { IDocument } from "client/schema/document";
import { ELanguageType } from "client/schema/common";

import CVInterface from "./CVInterface";
import CVViewer from "./CVViewer";
import CVReader from "./CVReader";
import CVOrbitNavigation from "./CVOrbitNavigation";
import CVBackground from "./CVBackground";
import CVFloor from "./CVFloor";
import CVGrid from "./CVGrid";
import CVTape from "./CVTape";
import CVSlicer from "./CVSlicer";
import CVTours from "./CVTours";
import CVSnapshots from "./CVSnapshots";
import CVEnvironment from "./CVEnvironment";
import CVLanguageManager from "./CVLanguageManager";
import CVAudioManager from "./CVAudioManager";
import CVDerivativesController from "./CVDerivativesController";
import CVActionManager from "./CVActionManager";
import RecordStore, { IChange } from "../store/RecordStore";
import { setupFields, setupRecordId, readFields, writeFields } from "../store/setupFields";

////////////////////////////////////////////////////////////////////////////////

/**
 * At the root of a Voyager scene, this component manages scene features,
 * including tours.
 */
export default class CVSetup extends Component
{
    static readonly typeName: string = "CVSetup";

    /** Setup data no feature reads, kept as loaded. */
    private _otherSetupData = {};
    private _unsubscribe: () => void = null;
    private _store: RecordStore = null;

    protected static readonly ins = {
        saveState: types.Event("Setup.SaveState"),
        restoreState: types.Event("Setup.RestoreState"),
    };

    ins = this.addInputs(CVSetup.ins);

    protected static readonly featureMap = {
        "interface": CVInterface,
        "reader": CVReader,
        "viewer": CVViewer,
        "navigation": CVOrbitNavigation,
        "derivatives": CVDerivativesController, 
        "background": CVBackground,
        "environment": CVEnvironment,
        "language": CVLanguageManager,
        "floor": CVFloor,
        "grid": CVGrid,
        "tape": CVTape,
        "slicer": CVSlicer,
        "tours": CVTours,
        "audio": CVAudioManager,
        "actions": CVActionManager
    };

    get featureMap() {
        return (this.constructor as typeof CVSetup).featureMap;
    }
    get transform() {
        return this.getComponent(CTransform);
    }
    /** The store of the document this setup belongs to, or its own outside a document. */
    get store(): RecordStore {
        return (this.graph.parent as any)?.store ?? (this._store ||= new RecordStore());
    }

    interface: CVInterface;
    reader: CVReader;
    viewer: CVViewer;
    navigation: CVOrbitNavigation;
    derivatives: CVDerivativesController;
    background: CVBackground;
    floor: CVFloor;
    grid: CVGrid;
    tape: CVTape;
    slicer: CVSlicer;
    tours: CVTours;
    snapshots: CVSnapshots;
    environment: CVEnvironment;
    language: CVLanguageManager;
    audio: CVAudioManager;
    actions: CVActionManager;

    create()
    {
        super.create();

        const node = this.node;
        const features = CVSetup.featureMap;

        for (const name in features) {
            this[name] = node.createComponent(features[name]);
        }

        this.snapshots = node.createComponent(CVSnapshots);
    }

    dispose()
    {
        this._unsubscribe?.();

        const features = CVSetup.featureMap;
        for (const name in features) {
            this[name] = null;
        }
        this.snapshots = null;

        super.dispose();
    }

    update()
    {
        const ins = this.ins;

        if (ins.saveState.changed) {
            // the viewer re-caches after load: part of loading, not an edit to undo
            this.cacheSetupState("import");
        }
        if (ins.restoreState.changed) {
            this.restoreSetupState();
        }
        
        return true;
    }

    /**
     * Loads each feature into its store record: tours into their own records, the others as their
     * document data, read through their field map or, for the few that have side effects, their fromData().
     */
    fromDocument(document: IDocument, sceneIndex: number, pathMap: Map<string, Component>)
    {
        const scene = document.scenes[sceneIndex];
        const setupData = document.setups?.[scene.setup] ?? {};
        const features = CVSetup.featureMap;
        const store = this.store;

        this._unsubscribe?.();
        this._unsubscribe = store.subscribe(this.onStoreChange.bind(this));
        this._otherSetupData = { ...setupData };

        for (const name in features) {
            pathMap.set(`scenes/${sceneIndex}/setup/${name}`, this[name]);
            delete this._otherSetupData[name];

            const featureData = setupData[name];
            if (name === "tours") {
                // tours live in the store: a document without any replaces those there
                this.tours.fromData(featureData || []);
                continue;
            }
            store.apply({ op: "create", id: setupRecordId(name), type: name, fields: featureData || {} }, "import");
            if (featureData) {
                this.readFeature(name, featureData);
            }
            else {
                this[name].ins.properties.forEach((prop) => prop.changed = !prop.schema.event);
            }
        }
        delete this._otherSetupData["snapshots"];
    }

    toDocument(document: IDocument, sceneIndex: number, pathMap: Map<Component, string>)
    {
        const features = CVSetup.featureMap;
        const data = { ...this._otherSetupData };

        for (const name in features) {
            pathMap.set(this[name], `scenes/${sceneIndex}/setup/${name}`);
            const fields = name === "tours" ? this.tours.toData() : this.store.record(setupRecordId(name));
            if (fields && Object.keys(fields).length) {
                data[name] = fields;
            }
        }
        const snapshotData = this.snapshots.toData(pathMap);
        if (snapshotData) {
            data["snapshots"] = snapshotData;
        }

        document.setups = document.setups || [];
        document.scenes[sceneIndex].setup = document.setups.length;
        document.setups.push(data);
    }

    /** Saves the features as they are now: one undo step. */
    cacheSetupState(origin = "local")
    {
        const store = this.store;

        store.group(() => {
            for (const name in CVSetup.featureMap) {
                if (name === "tours") {
                    continue;
                }
                const id = setupRecordId(name);
                const data = (setupFields[name] ? writeFields(this[name], setupFields[name]) : this[name].toData()) || {};
                const names = new Set([ ...Object.keys(data), ...Object.keys(store.record(id) || {}) ]);
                store.apply(Array.from(names)
                    .filter(field => JSON.stringify(data[field] ?? null) !== JSON.stringify(store.get(id, field)))
                    .map(field => ({ op: "set", id, field, value: data[field] ?? null })), origin);
            }
        });
        this.language.ins.primarySceneLanguage.setValue(ELanguageType[store.get(setupRecordId("language"), "language") as string]);
    }

    /** Shows the features as saved. */
    protected restoreSetupState()
    {
        this.snapshots.cancelTween();

        for (const name in CVSetup.featureMap) {
            const fields = name !== "tours" && this.store.record(setupRecordId(name));
            if (fields && Object.keys(fields).length) {
                this.readFeature(name, fields);
            }
        }

        this.slicer.ins.color.set();  
        this.reader.ins.enabled.set();
        this.reader.ins.position.set();
    }

    protected readFeature(name: string, data: any)
    {
        setupFields[name] ? readFields(this[name], setupFields[name], data) : this[name].fromData(data);
    }

    /** Shows what undo and other peers change in the saved setup. */
    protected onStoreChange(changes: IChange[], origin: string)
    {
        if (origin === "local" || origin === "import") {
            return;
        }
        const names = new Set(changes.map(change => change.id.replace(/^setup\//, "")));
        names.forEach(name => name in CVSetup.featureMap && name !== "tours" && this.store.has(setupRecordId(name))
            && this.readFeature(name, this.store.record(setupRecordId(name))));
    }

    resetViewer() {    
        this.audio.ins.reset.set();
        this.ins.restoreState.set();
        this.actions.ins.reset.set();
    }
}
