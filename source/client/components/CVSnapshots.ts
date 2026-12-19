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

import { asRuntime } from "client/store/DocumentRecord";
import RecordStore, { Fields, IChange, Op } from "client/store/RecordStore";
import { Dictionary } from "@ff/core/types";
import Component from "@ff/graph/Component";
import CTweenMachine, { EEasingCurve, IDeltaState, ITargetEntry, ITweenState } from "@ff/graph/components/CTweenMachine";
import CLight from "@ff/scene/components/CLight";

import { IObjectEvent } from "@ff/core/ObjectRegistry";

import { ISnapshots } from "client/schema/setup";

import CVSetup from "./CVSetup";
import CVModel2 from "./CVModel2";
import Property, { types } from "@ff/graph/Property";
import CVTours from "./CVTours";
import CVAnnotationView from "./CVAnnotationView";
import CVScene from "./CVScene";
import { nearestCameraOrbit } from "client/utils/CameraTransition";

////////////////////////////////////////////////////////////////////////////////

export { EEasingCurve };

export default class CVSnapshots extends CTweenMachine
{
    static readonly typeName: string = "CVSnapshots";

    targetFeatures: Dictionary<boolean> = {};
    deltaStates: IDeltaState[] = [];
    private _deltaTargetCache: ITargetEntry[] = null;
    private _reading = false;
    private _unsubscribe: () => void = null;

    protected static readonly snapshotAddIns = {
        deltaID: types.String("Snapshot.deltaID"),
        activateDelta: types.Event("Snapshot.activateDelta"),
    };

    addIns = this.addInputs(CVSnapshots.snapshotAddIns);

    create()
    {
        super.create();

        const setup = this.getGraphComponent(CVSetup);

        Object.keys(setup.featureMap).forEach(name => {
            this.targetFeatures[name] = false;
        });

        this.targetFeatures["models"] = false;
        this.targetFeatures["lights"] = false;

        this.initializeTargetFeatures();

        this.graph.components.on(CLight, this.onLightComponentEvent, this);
        this._unsubscribe = this.store?.subscribe(this.onStoreChange.bind(this));
    }

    dispose()
    {
        this._unsubscribe?.();
        super.dispose();
    }

    protected get store(): RecordStore | undefined {
        return (this.graph.parent as any)?.store;
    }

    setState(state: ITweenState)
    {
        const id = super.setState(state);
        this.write([ id ]);
        return id;
    }

    deleteState(id: string)
    {
        super.deleteState(id);
        this.write([ id ]);
    }

    /** Writes the features and targets, and every state as its values follow them: once features change, or as loaded. */
    commitTargets(origin?: string)
    {
        this.write(null, origin);
    }

    update(context): boolean
    {
        const addIns = this.addIns;

        if (addIns.activateDelta.changed) {
            this.activateStateChange();
        }

        // a state edited through the inputs, or deleted
        const ins = this.ins, id = ins.id.value;
        const edited = ins.curve.changed || ins.duration.changed || ins.threshold.changed || ins.store.changed || ins.delete.changed;
        super.update(context);
        edited && this.write([ id ]);
        return true;
    }

    /** Shows a view: what it sets is the tour's, not an edit of the document. */
    protected setValues(valuesA: any[], valuesB?: any[], factor?: number, doSwitch?: boolean)
    {
        asRuntime(() => super.setValues(valuesA, valuesB, factor, doSwitch));
    }

    /** Enter or leave authored views using a short arc, ending on the saved turn. */
    tweenToView(stateId: string, secondsElapsed: number)
    {
        const state = this.getState(stateId);
        return state ? this.startViewTween(state, secondsElapsed) : false;
    }

    /** Annotation playback in both Explorer and the editor uses the same timing. */
    tweenToAnnotationView(viewId: string, secondsElapsed: number, annotationId: string)
    {
        const state = this.getState(viewId);
        if (!state) {
            return false;
        }
        const navigation = this.getGraphComponent(CVSetup).navigation;
        navigation.ins.autoRotation.setValue(false);
        navigation.ins.isInUse.setValue(true);
        navigation.setChanged(true);
        const values = state.values.slice();
        const activeId = this.getGraphComponent(CVSetup).viewer.ins.activeAnnotation;
        const index = this.targets.findIndex(target => target.property === activeId);
        if (index >= 0) {
            values[index] = annotationId;
        }
        return this.startViewTween({ ...state, values }, secondsElapsed, true);
    }

    private startViewTween(state: ITweenState, secondsElapsed: number, annotationView = false)
    {
        const navigation = this.getGraphComponent(CVSetup).navigation;
        const { orbit, minOrbit, maxOrbit } = navigation.ins;
        const current = this.getCurrentValues();
        const values = state.values.slice();
        const orbitIdx = this.targets.findIndex(target => target.property === orbit);
        let angleDistance = 0;
        if (orbitIdx >= 0 && values[orbitIdx] != null) {
            // Rebase only the captured start. The endpoint must retain its authored
            // winding, otherwise the following tour step can lose complete turns.
            current[orbitIdx] = nearestCameraOrbit(values[orbitIdx], current[orbitIdx], minOrbit.value, maxOrbit.value);
            angleDistance = values[orbitIdx].reduce((sum, angle, axis) => sum + Math.abs(angle - current[orbitIdx][axis]), 0);
        }

        let duration = state.duration;
        if (annotationView) {
            // Include all positional camera channels, including future ones (e.g. pivot).
            const distance = this.targets.reduce((sum, target, index) => {
                if (target.property === orbit || !target.isNumber || !target.isArray
                    || !navigation.snapshotProperties.includes(target.property)
                    || values[index] == null) {
                    return sum;
                }
                return sum + Math.hypot(...values[index].map((value, axis) => value - current[index][axis]));
            }, 0);
            const bounds = this.getGraphComponent(CVScene).outs.boundingRadius.value;
            const relativeDistance = distance === 0 ? 0 : bounds > 0 ? distance / bounds : Infinity;
            duration = Math.min(Math.max(angleDistance / 180, relativeDistance, 0.3), 1.5);
        }

        // Preserve saved states, including delta paths needed by endTween().
        return this.startTween({ ...state, values, duration }, secondsElapsed, current);
    }

    cancelTween()
    {
        super.cancelTween();
        this.addIns.activateDelta.changed = false;
        this.restoreDeltaTargets();
    }

    private restoreDeltaTargets()
    {
        if (this._deltaTargetCache) {
            this.targets = this._deltaTargetCache;
            this._deltaTargetCache = null;
        }
    }

    initializeTargetFeatures()
    {
        const features = this.targetFeatures;
        Object.keys(features).forEach(key => features[key] = false);
        features["navigation"] = true;
        features["reader"] = true;
        features["viewer"] = true;

        this.updateTargets();
    }

    updateTargets()
    {
        const features = this.targetFeatures;
        const setup = this.getGraphComponent(CVSetup);

        Object.keys(features).forEach(name => {
            const component = setup[name];
            const shouldInclude = features[name];

            if (component) {
                this.updateComponentTarget(component, shouldInclude);
            }
        });

        const models = this.getGraphComponents(CVModel2);
        models.forEach(model => {
            this.updateComponentTarget(model.transform, !!features["models"]);
            this.updateComponentTarget(model, !!features["models"]);

            // Handle properties getting added to annotation views after initial setup
            model.getComponent(CVAnnotationView).getAnnotations().forEach(anno => {
                if(anno.data.viewId) {
                    const values = this.states[anno.data.viewId]?.values;
                    if(values) {
                        this.keepCameraValues(values);
                    }
                    else {
                        console.warn("Unknown view state for anno: " + anno.title);
                    }
                }
            });
        });

        const lights = this.getGraphComponents(CLight);
        lights.forEach(light => {
            this.updateComponentTarget(light.transform, !!features["lights"]);
            this.updateComponentTarget(light, !!features["lights"])
        });

        /*
        this.targets.forEach((target, index) => {
            const component = target.property.group.linkable as Component;
            console.log("CVSnapshot.updateTargets - target #%s, component: %s, property: %s",
                index, component.displayName, target.property.path);
        });
         */
    }

    /**
     * Sets all non-camera values to null so they are skipped when tweening.
     * Used for annotation views, which should only affect the camera.
     * @param values Values for the current targets.
     */
    keepCameraValues(values: any[]): any[]
    {
        const cameraProperties = this.getGraphComponent(CVSetup).navigation.snapshotProperties;
        this.targets.forEach((target, idx) => {
            if (!cameraProperties.includes(target.property)) {
                values[idx] = null;
            }
        });
        return values;
    }

    /**
     * Makes sure a state change that moves the camera also sets the pivot point,
     * otherwise orbit and offset would be applied relative to the current pivot.
     * @param delta State change to complete.
     * @param pivot Pivot value to use if the state change doesn't have one. Defaults to the current pivot.
     */
    addDeltaPivot(delta: IDeltaState, pivot?: number[])
    {
        const { orbit, offset, pivot: pivotProperty } = this.getGraphComponent(CVSetup).navigation.ins;
        const path = (property: Property) => property.group.linkable.id + "/" + property.key;

        if (delta.paths.includes(path(pivotProperty))) {
            return;
        }
        if (delta.paths.includes(path(orbit)) || delta.paths.includes(path(offset))) {
            delta.paths.push(path(pivotProperty));
            delta.values.push((pivot || pivotProperty.value).slice());
        }
    }

    protected activateStateChange()
    {
        // don't process an active delta state change if one is already in progress
        if(this.outs.tweening.value) {
            return;
        }
        
        const id = this.addIns.deltaID.value;
        const state = this.getState(id) as IDeltaState;
        this._deltaTargetCache = this.targets;
        this.targets = [];
        state.paths.forEach(path => {
            const pathTokens = path.split('/');
            const property = this.getProperty(pathTokens[0], pathTokens[1]);
            
            const isNumber = property.type === "number" && !property.schema.options;
            const isArray = property.isArray();
            this.targets.push({ property, isNumber, isArray });
        });
        
        this.ins.id.setValue(id);
        this.ins.tween.set();

        this.outs.end.once("value", this.restoreDeltaTargets, this);
    }

    protected onLightComponentEvent = (event: IObjectEvent<CLight>) => {
        const light = event.object;

        if (event.add) {
            const include = !!this.targetFeatures["lights"]
            this.updateComponentTarget(light.transform, include);
            this.updateComponentTarget(light, include);
        }
        else if (event.remove) {
            this.updateComponentTarget(light.transform, false);
            this.updateComponentTarget(light, false);
        }
        this.commitTargets();
    }

    protected updateComponentTarget(component: Component, include: boolean)
    {
        const snapshotProperties = component?.["snapshotProperties"] as Property[];
        if (!snapshotProperties) {
            return;
        }

        snapshotProperties.forEach(property => {
            const isSerializable = (property.type !== "object" && !property.schema.event) || property.schema.semantic === "datetime";
            if (isSerializable) {
                const isIncluded = this.hasTargetProperty(property);
                if (include && !isIncluded) {
                    this.addTargetProperty(property);
                }
                else if (!include && isIncluded) {
                    this.removeTargetProperty(property);
                }
            }
        });
    }

    fromData(data: ISnapshots, pathMap: Map<string, Component>)
    {
        this.clear();

        const features = this.targetFeatures;
        const keys = Object.keys(features);

        if (data.features) {
            keys.forEach(key => features[key] = data.features.indexOf(key) >= 0);
        }
        else {
            this.initializeTargetFeatures();
        }

        const missingTargets = new Set<number>();

        data.targets.forEach((target, index) => {
            const slashIndex = target.lastIndexOf("/");
            const componentPath = target.substr(0, slashIndex);
            const propertyKey = target.substr(slashIndex + 1);

            const component = pathMap.get(componentPath);
            const property = component ? component.ins[propertyKey] : null;

            if (!property) {
                console.warn(`missing snapshot target property for '${target}'`);
                missingTargets.add(index);
            }
            else {
                this.addTargetProperty(property);
            }
        });

        data.states.forEach(state => {
            if(state.id !== CVTours.sceneSnapshotId) {
                this.setState({
                    id: state.id,
                    curve: state.curve !== undefined ? EEasingCurve[state.curve] : EEasingCurve.EaseQuad,
                    duration: state.duration !== undefined ? state.duration : 2,
                    threshold: state.threshold !== undefined ? state.threshold : 0.5,
                    values: state.values.filter((value, index) => !missingTargets.has(index)),
                });

                if("paths" in state) {
                    const delta = this.getState(state.id) as IDeltaState;
                    delta.title = state.title;
                    delta.paths = state.paths.map(path => {
                        const idx = path.lastIndexOf("/");
                        const parts = [path.slice(0, idx), path.slice(idx+1)];
                        const component = pathMap.get(parts[0]);
                        if(!component) {
                            throw new Error(`registered state change component not found for path: '${parts[0]}'`);
                        }
                        return component.id + "/" + parts[1];
                    });
                    // state changes saved before the orbit pivot existed are relative to the origin
                    this.addDeltaPivot(delta, [ 0, 0, 0 ]);
                    this.deltaStates.push(delta);
                }
            }
        });

        // Camera states saved before the orbit pivot existed are relative to the origin
        const { orbit, pivot } = this.getGraphComponent(CVSetup).navigation.ins;
        if (this.hasTargetProperty(orbit) && !this.hasTargetProperty(pivot)) {
            this.addTargetProperty(pivot);
            const pivotIdx = this.targets.length - 1;
            Object.keys(this.states).forEach(key => {
                const state = this.states[key];
                if ("paths" in state) {
                    // state change values follow their paths, not the targets
                    state.values.pop();
                }
                else {
                    state.values[pivotIdx] = [ 0, 0, 0 ];
                }
            });
        }
    }

    /** Ids of the states tour steps and annotation views use. */
    protected getUsedStateIds(): Set<string>
    {
        const ids = new Set<string>();
        this.getComponent(CVTours).tours.forEach(tour => tour.steps.forEach(step => ids.add(step.id)));
        this.getGraphComponents(CVAnnotationView).forEach(view => view.getAnnotations().forEach(annotation => {
            if (annotation.data.viewId) {
                ids.add(annotation.data.viewId);
            }
        }));
        // the scene's state changes, which actions may play
        this.deltaStates.forEach(state => ids.add(state.id));
        return ids;
    }

    /** The saved snapshots, from the store: what tours show and state changes play leave them as they are. */
    toData(pathMap: Map<Component, string>): ISnapshots | null
    {
        const store = this.store;
        if (!store?.has(recordId)) {
            return null;
        }
        const { features, targets } = store.record(recordId) as { features: string[], targets: string[] };
        const path = (target: string) => {
            const index = target.lastIndexOf("/");
            const component = this.getComponentById(target.slice(0, index));
            const componentPath = pathMap.get(component);
            if (!componentPath) {
                throw new Error(`snapshot path not registered for component '${component?.displayName || target}'`);
            }
            return componentPath + "/" + target.slice(index + 1);
        };
        // only the states tour steps, annotation views and state changes use: not those left behind
        const usedIds = this.getUsedStateIds();
        const states = store.children(recordId).map(stateId).filter(id => usedIds.has(id)).map(id => {
            const fields = store.record(stateRecordId(id)) as any;
            const keys: string[] = fields.paths || targets;
            const data: any = { id, values: keys.map(key => fields.values[key] ?? null) };
            fields.curve !== EEasingCurve[EEasingCurve.EaseQuad] && (data.curve = fields.curve);
            fields.duration !== 2 && (data.duration = fields.duration);
            fields.threshold !== 0.5 && (data.threshold = fields.threshold);
            if (fields.paths?.length) {
                data.paths = fields.paths.map(path);
                data.title = fields.title;
            }
            return data;
        });

        return targets.length && states.length ? { features, targets: targets.map(path), states } : null;
    }

    /** Writes what changed: the given states, or the targets and every state. Not while a state change plays. */
    protected write(ids: string[] | null, origin?: string)
    {
        const store = this.store;
        // nothing is written before loading imports the record
        if (!store || this._reading || this._deltaTargetCache || (!store.has(recordId) && origin !== "import")) {
            return;
        }
        const ops: Op[] = [];
        if (!ids) {
            const features = this.targetFeatures;
            diff(store, ops, recordId, undefined, {
                features: Object.keys(features).filter(key => features[key]),
                targets: this.targets.map(targetKey),
            });
            ids = [ ...Object.keys(this.states), ...store.children(recordId).map(stateId) ];
        }
        // the scene's state, kept during a tour, is the tour's
        new Set(ids).forEach(id => id !== CVTours.sceneSnapshotId &&
            diff(store, ops, stateRecordId(id), recordId, this.states[id] ? this.stateFields(this.states[id]) : null));
        ops.length && store.apply(ops, origin);
    }

    /** A state's fields, its values by target: what it saves doesn't depend on the order of the targets. */
    protected stateFields(state: ITweenState): Fields
    {
        const paths = (state as IDeltaState).paths;
        const values = {};
        (paths || this.targets.map(targetKey)).forEach((key, index) => values[key] = state.values[index] ?? null);
        const fields = { curve: EEasingCurve[state.curve], duration: state.duration, threshold: state.threshold, values };
        return JSON.parse(JSON.stringify(paths ? { ...fields, paths, title: (state as IDeltaState).title } : fields));
    }

    /** Shows what undo and other peers change: targets, then the states that follow them. */
    protected onStoreChange(changes: IChange[], origin: string)
    {
        const store = this.store;
        const ids = new Set(changes.map(change => change.id).filter(id => id === recordId || id.startsWith(statePrefix)));
        if (origin === "local" || origin === "import" || !ids.size) {
            return;
        }
        this._reading = true;
        try {
            if (ids.has(recordId)) {
                const { features, targets } = store.record(recordId) as { features: string[], targets: string[] };
                Object.keys(this.targetFeatures).forEach(key => this.targetFeatures[key] = features.includes(key));
                this.targets.slice().forEach(target => this.removeTargetProperty(target.property));
                targets.forEach(target => {
                    const index = target.lastIndexOf("/");
                    const property = this.getProperty(target.slice(0, index), target.slice(index + 1));
                    property && this.addTargetProperty(property);
                });
                store.children(recordId).forEach(id => ids.add(id));
            }
            ids.forEach(record => {
                if (record.startsWith(statePrefix)) {
                    const id = stateId(record);
                    store.has(record) ? super.setState(this.stateFrom(id, store.record(record))) : super.deleteState(id);
                }
            });
            this.deltaStates = store.children(recordId).map(id => this.states[stateId(id)]).filter(state => state && "paths" in state) as IDeltaState[];
        }
        finally {
            this._reading = false;
        }
        this.outs.update.set();
    }

    protected stateFrom(id: string, fields: any): ITweenState
    {
        const paths: string[] = fields.paths;
        const keys = paths || this.targets.map(targetKey);
        const state: any = {
            id,
            curve: EEasingCurve[fields.curve as string],
            duration: fields.duration,
            threshold: fields.threshold,
            values: keys.map((key, index) => key in fields.values ? JSON.parse(JSON.stringify(fields.values[key])) : this.targets[index].property.cloneValue()),
        };
        return paths ? { ...state, paths: paths.slice(), title: fields.title } : state;
    }
}

const recordId = "setup/snapshots";
const statePrefix = "snapshot/";
const stateRecordId = (id: string) => statePrefix + id;
const stateId = (recordId: string) => recordId.slice(statePrefix.length);
const targetKey = (target: ITargetEntry) => target.property.group.linkable.id + "/" + target.property.key;

/** Adds the ops that make a record hold the given fields, or delete it. */
function diff(store: RecordStore, ops: Op[], id: string, parent: string, fields: Fields | null)
{
    if (!fields) {
        store.has(id) && ops.push({ op: "delete", id });
    }
    else if (!store.has(id)) {
        ops.push({ op: "create", id, type: parent ? "snapshot" : "snapshots", parent, fields });
    }
    else {
        const saved = store.record(id);
        new Set([ ...Object.keys(fields), ...Object.keys(saved) ]).forEach(field => {
            JSON.stringify(fields[field] ?? null) !== JSON.stringify(saved[field] ?? null) && ops.push({ op: "set", id, field, value: fields[field] ?? null });
        });
    }
}
