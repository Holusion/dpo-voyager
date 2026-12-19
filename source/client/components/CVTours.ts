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
import { ITweenState } from "@ff/graph/components/CTweenMachine";
import { IPulseContext } from "@ff/graph/components/CPulse";

import Document from "@ff/core/Document";
import { Dictionary } from "@ff/core/types";

import { ITour, ITours, ITourStep } from "client/schema/setup";
import { ELanguageType, DEFAULT_LANGUAGE } from "client/schema/common";
import RecordStore, { Fields, IChange, Value } from "client/store/RecordStore";

import CVSnapshots, { EEasingCurve } from "./CVSnapshots";
import CVAnalytics from "./CVAnalytics";
import CVLanguageManager from "./CVLanguageManager";
import CVSetup from "./CVSetup";

////////////////////////////////////////////////////////////////////////////////

export default class CVTours extends Component
{
    static readonly typeName: string = "CVTours";
    static readonly sceneSnapshotId = "scene-default";
    /** The parent of the tour records in the store. */
    static readonly recordId = "setup/tours";

    protected static readonly ins = {
        enabled: types.Boolean("Tours.Enabled"),
        tourIndex: types.Integer("Tours.Index", -1),
        closed: types.Event("Tours.Closed"),
        stepIndex: types.Integer("Step.Index"),
        next: types.Event("Step.Next"),
        previous: types.Event("Step.Previous"),
        first: types.Event("Step.First"),
        focus: types.Boolean("Reader.Focus"),
    };

    protected static readonly outs = {
        count: types.Integer("Tours.Count"),
        tourIndex: types.Integer("Tour.Index", -1),
        tourTitle: types.String("Tour.Title"),
        tourLead: types.String("Tour.Lead"),
        stepCount: types.Integer("Tour.Steps"),
        ending: types.Boolean("Tour.Ending"),
        stepIndex: types.Integer("Step.Index"),
        stepTitle: types.String("Step.Title"),
    };

    ins = this.addInputs(CVTours.ins);
    outs = this.addOutputs(CVTours.outs);

    /** Read from the store, which holds tours (under `setup/tours`) and their steps, in order. */
    private _tours: ITour[] = [];
    private _unsubscribe: () => void = null;
    private _stepRequest: { tourIndex: number; stepIndex: number; interpolate: boolean } = null;
    private _restoreSceneOnDisable = true;

    protected get analytics() {
        return this.getMainComponent(CVAnalytics);
    }
    protected get language() {
        return this.getGraphComponent(CVLanguageManager);
    }
    protected get setup() {
        return this.getGraphComponent(CVSetup);
    }

    get store(): RecordStore {
        return this.setup.store;
    }
    get snapshots() {
        return this.getComponent(CVSnapshots);
    }
    get tours() {
        return this._tours;
    }
    get activeSteps() {
        const tour = this.activeTour;
        return tour ? tour.steps : null;
    }
    get activeTour() {
        return this._tours[this.outs.tourIndex.value];
    }
    get activeStep() {
        const tour = this.activeTour;
        return tour ? tour.steps[this.outs.stepIndex.value] : null;
    }

    /**
     * Shows or hides tours for an authoring task, which saves and restores the viewport itself:
     * the reader and the selected tour are left as they are, and unless `restoreScene` is set,
     * the pre-tour camera and scene are neither stored nor recalled.
     */
    setTaskEnabled(enabled: boolean, restoreScene: boolean)
    {
        if (this.ins.enabled.value !== enabled) {
            this._restoreSceneOnDisable = restoreScene;
            this.ins.enabled.setValue(enabled);
        }
    }

    /**
     * Shows or hides tours: enabling closes the reader and shows the tour menu.
     * Does nothing if tours already are in the requested state.
     * @returns true if tours were toggled.
     */
    setEnabled(enabled: boolean): boolean
    {
        if (this.ins.enabled.value === enabled) {
            return false;
        }

        const readerIns = this.setup.reader.ins;
        if (enabled && readerIns.enabled.value) {
            readerIns.enabled.setValue(false);
        }

        this.ins.enabled.setValue(enabled);
        if (enabled) {
            this.ins.tourIndex.setValue(-1); // show tour menu
        }
        return true;
    }

    get title() {
        const tour = this.activeTour;
        // TODO: Temporary - remove when single string properties are phased out
        if(Object.keys(tour.titles).length === 0) {
            tour.titles[DEFAULT_LANGUAGE] = tour.title;
        }

        return tour.titles[ELanguageType[this.language.outs.activeLanguage.value]] || "Missing content";
    }
    set title(inTitle: string) {
        this.setLocalized(this.activeTour, "titles", inTitle);
    }
    get lead() {
        const tour = this.activeTour;
        // TODO: Temporary - remove when single string properties are phased out
        if(Object.keys(tour.leads).length === 0) {
            tour.leads[DEFAULT_LANGUAGE] = tour.lead;
        }

        return tour.leads[ELanguageType[this.language.outs.activeLanguage.value]] || "";
    }
    set lead(inLead: string) {
        this.setLocalized(this.activeTour, "leads", inLead);
    }
    get taglist() {
        const tour = this.activeTour;
        // TODO: Temporary - remove when single string properties are phased out
        if(Object.keys(tour.taglist).length === 0) {
            if(tour.tags.length > 0) {
                tour.taglist[DEFAULT_LANGUAGE] = tour.tags;
            }
        }

        return tour.taglist[ELanguageType[this.language.outs.activeLanguage.value]] || [];
    }
    set taglist(inTags: string[]) {
        this.setLocalized(this.activeTour, "taglist", inTags);
    }
    get stepTitle() {
        const step = this.activeStep;

        if(step) {
            // TODO: Temporary - remove when single string properties are phased out
            if(Object.keys(step.titles).length === 0) {
                step.titles[DEFAULT_LANGUAGE] = step.title;
            }

            return step.titles[ELanguageType[this.language.outs.activeLanguage.value]] || "Missing content";
        }
        else {
            return null;
        }
    }
    set stepTitle(inTitle: string) {
        this.setLocalized(this.activeStep, "titles", inTitle);
    }
    get stepAltText() {
        const step = this.activeStep;

        if(step) {
            return step.altTexts[ELanguageType[this.language.outs.activeLanguage.value]] || "Missing content";
        }
        else {
            return null;
        }
    }
    set stepAltText(inText: string) {
        this.setLocalized(this.activeStep, "altTexts", inText);
    }

    /** Insert and select a tour, maintaining the collection's published count. */
    insertTour(tour: ITour, index = this._tours.length)
    {
        if (!Number.isInteger(index) || index < 0 || index > this._tours.length) {
            throw new RangeError("Tour insertion index is outside the collection.");
        }

        const before = this._tours[index]?.id;
        this.store.group(() => {
            this.createTour(tour, "local");
            before && this.store.apply({ op: "reorder", id: tour.id, before });
        });
        this.goToStep(index, 0);
    }

    /** Remove a tour, preserving selection where possible. Its snapshots stay, for undo: saving leaves them out. */
    removeTour(index: number)
    {
        if (!Number.isInteger(index) || index < 0 || index >= this._tours.length) {
            throw new RangeError("Tour removal index is outside the collection.");
        }

        const selectedIndex = this.outs.tourIndex.value;
        this.store.apply({ op: "delete", id: this._tours[index].id });

        const nextIndex = selectedIndex < 0 ? -1 : Math.min(this._tours.length - 1,
            selectedIndex > index ? selectedIndex - 1 : selectedIndex);
        if (nextIndex >= 0) {
            this.goToStep(nextIndex, selectedIndex === index ? 0 : Math.max(0, this.outs.stepIndex.value));
        }
        else {
            this.ins.tourIndex.setValue(-1);
        }
    }

    /** Moves a tour (or, given a tour, one of its steps) to an index, as one undo step. */
    move(item: ITour | ITourStep, index: number)
    {
        const siblings: { id?: string }[] = "steps" in item ? this._tours : this._tours.find(tour => tour.steps.includes(item)).steps;
        const rest = siblings.filter(sibling => sibling !== item);
        this.store.apply({ op: "reorder", id: item.id, before: rest[index]?.id });
    }

    /** Adds a step to a tour, at an index: the step shows the snapshot of the same id. */
    insertStep(tour: ITour, step: ITourStep, index = tour.steps.length)
    {
        const before = tour.steps[index]?.id;
        this.store.group(() => {
            this.store.apply({ op: "create", id: step.id, type: "tourstep", parent: tour.id,
                fields: { titles: step.titles || {}, altTexts: step.altTexts || {} } });
            before && this.store.apply({ op: "reorder", id: step.id, before });
        });
    }

    /** Removes a step. Its snapshot stays, for undo: saving leaves it out. */
    removeStep(step: ITourStep)
    {
        this.store.apply({ op: "delete", id: step.id });
    }

    /** Request a step without publishing an intermediate navigation state. */
    goToStep(tourIndex: number, stepIndex: number, interpolate = false)
    {
        if (!Number.isInteger(tourIndex) || !Number.isInteger(stepIndex) || tourIndex < 0 || stepIndex < 0) {
            throw new RangeError("Tour and step indices must be nonnegative integers.");
        }

        this.ins.tourIndex.setValue(tourIndex);
        this.ins.stepIndex.setValue(stepIndex);
        this._stepRequest = { tourIndex, stepIndex, interpolate };
    }

    create()
    {
        super.create();
        this.language.outs.activeLanguage.on("value", this.update, this);
    }

    dispose()
    {
        this._unsubscribe?.();
        this.language.outs.activeLanguage.off("value", this.update, this);
        super.dispose();
    }

    update(context: IPulseContext)
    {
        const { ins, outs } = this;

        const stepRequest = this._stepRequest;
        this._stepRequest = null;

        const tours = this._tours;
        const machine = this.snapshots;
        const navigation = this.setup.navigation;
        const srElement = this.setup.viewer.rootElement.shadowRoot.querySelector("#sceneview-sr");

        // Completion remains observable until a subsequent navigation request.
        // Views read this state without consuming it on behalf of other listeners.
        if (outs.ending.value && (ins.enabled.changed || ins.tourIndex.changed || ins.stepIndex.changed
            || ins.first.changed || ins.next.changed || ins.previous.changed)) {
            outs.ending.setValue(false);
        }

        if (ins.enabled.changed) {

            if (ins.enabled.value) {
                this.setup.navigation.ins.isInUse.setValue(true); // count tour as interaction
                this.snapshots.endTween();

                // Explorer playback owns a scene snapshot; authoring tasks use CVTask's viewport state.
                if (this._restoreSceneOnDisable) {
                    // store pre-tour scene state
                    const state: ITweenState = {
                        id: CVTours.sceneSnapshotId,
                        curve: EEasingCurve.EaseOutQuad,
                        duration: 1,
                        threshold: 0,
                        values: machine.getCurrentValues(),
                    };
                    machine.setState(state);
                }
                ins.first.set();
                ins.focus.setValue(true);
            }
            else {
                outs.tourIndex.set();
                this.snapshots.endTween();

                if (this._restoreSceneOnDisable) {
                    // recall pre-tour scene state
                    machine.tweenToView(CVTours.sceneSnapshotId, context.secondsElapsed);
                }
                this._restoreSceneOnDisable = true;
                machine.deleteState(CVTours.sceneSnapshotId);

                srElement.textContent = "";

                return true;
            }
        }

        const tourIndex = Math.min(tours.length - 1, Math.max(-1, ins.tourIndex.value));
        const enteringTour = tourIndex !== outs.tourIndex.value || (ins.enabled.changed && ins.enabled.value);
        const tour = tours[tourIndex];
        const stepCount = tour ? tour.steps.length : 0;
        outs.stepCount.setValue(stepCount);

        let nextStepIndex = -1;

        if (ins.tourIndex.changed || ins.enabled.changed) {
            if (tourIndex !== outs.tourIndex.value) {
                nextStepIndex = 0;
            }

            outs.tourIndex.setValue(tourIndex);
            outs.tourTitle.setValue(tour ? this.title : "");
            outs.tourLead.setValue(tour ? this.lead : "");
        }

        if (stepCount === 0) {
            outs.stepIndex.setValue(-1);
            outs.stepTitle.setValue("");
            return true;
        }

        let tween = true;

        if (ins.enabled.changed) {
            nextStepIndex = outs.stepIndex.value;
        }
        if (ins.stepIndex.changed) {
            nextStepIndex = Math.min(tour.steps.length - 1, Math.max(0, ins.stepIndex.value));
            tween = !!stepRequest && stepRequest.tourIndex === ins.tourIndex.value
                && stepRequest.stepIndex === ins.stepIndex.value && stepRequest.interpolate;
        }
        if (ins.first.changed) {
            nextStepIndex = 0;
        }
        if (ins.next.changed) {
            nextStepIndex = outs.stepIndex.value + 1;
            // after last step, show tour menu
            if (nextStepIndex >= stepCount) {
                outs.ending.setValue(true);
                outs.tourIndex.setValue(-1);
                outs.tourTitle.setValue("");
                outs.tourLead.setValue("");
                outs.stepIndex.set();
                nextStepIndex = -1;
                srElement.textContent = "";
            }
        }
        if (ins.previous.changed) {
            // previous step, wrap around when reaching first step
            nextStepIndex = (outs.stepIndex.value + stepCount - 1) % stepCount;
        }

        if (nextStepIndex >= 0) {
            this.snapshots.endTween();
            navigation.setChanged(true); // disable autoZoom
            // tween to the next step
            const step = tour.steps[nextStepIndex];
            outs.stepIndex.setValue(nextStepIndex);
            outs.stepTitle.setValue(this.stepTitle || "Missing content");
            machine.ins.id.setValue(step.id);
            if (!tween) {
                machine.ins.recall.set();
            }
            else if (enteringTour) {
                machine.tweenToView(step.id, context.secondsElapsed);
            }
            else {
                // Within a tour, preserve authored rotations, including full turns.
                machine.ins.tween.set();
            }
            srElement.textContent = this.stepAltText != "Missing content" ? "Alt text: " + this.stepAltText : "";
        }

        return true;
    }

    /** Loads tours into the store, replacing those there. */
    fromData(data: ITours)
    {
        const store = this.store;
        this._unsubscribe?.();
        this._unsubscribe = store.subscribe(this.onStoreChange.bind(this));

        store.group(() => {
            this._tours.filter(tour => store.has(tour.id)).forEach(tour => store.apply({ op: "delete", id: tour.id }, "import"));
            data.forEach(tour => this.createTour({ ...tour, id: tour.id || Document.generateId() }, "import"));
        });
        this.refresh();

        // update langauges used in tours
        this._tours.forEach( tour => {
            Object.keys(tour.titles).forEach( key => {
                this.language.addLanguage(ELanguageType[key]);
            });
        });

        this.outs.ending.setValue(false);
        this.ins.tourIndex.setValue(-1);
    }

    toData(): ITours | null
    {
        if (this._tours.length === 0) {
            return null;
        }
        const store = this.store;
        const nonEmpty = (id: string, field: string) => {
            const value = store.get(id, field);
            return value && Object.keys(value).length ? { [field]: value } : {};
        };

        return this._tours.map(tour => ({
            id: tour.id,
            steps: tour.steps.map(step => ({ id: step.id, ...nonEmpty(step.id, "titles"), ...nonEmpty(step.id, "altTexts") })),
            ...nonEmpty(tour.id, "titles"),
            ...nonEmpty(tour.id, "leads"),
            ...nonEmpty(tour.id, "taglist"),
        }) as ITour);
    }

    /**
     * Creates a tour and its steps in the store. Single-language fields are moved into their
     * dictionaries now, as the getters would on first read: reading must never be an edit.
     */
    protected createTour(tour: ITour, origin: string)
    {
        const store = this.store;
        const localized = (dictionary: Dictionary<any>, single: any, fallback = !!single) =>
            dictionary && Object.keys(dictionary).length ? dictionary : (fallback ? { [DEFAULT_LANGUAGE]: single } : {});

        store.apply({ op: "create", id: tour.id, type: "tour", parent: CVTours.recordId, fields: {
            titles: localized(tour.titles, tour.title),
            leads: localized(tour.leads, tour.lead),
            taglist: localized(tour.taglist, tour.tags, !!tour.tags?.length),
        }}, origin);
        tour.steps.forEach(step => store.apply({ op: "create", id: step.id, type: "tourstep", parent: tour.id, fields: {
            titles: localized(step.titles, step.title || null, true),
            altTexts: step.altTexts || {},
        }}, origin));
    }

    /** Writes the active language's entry of a tour's or step's dictionary. */
    protected setLocalized(item: ITour | ITourStep, field: string, value: Value)
    {
        const dictionary = this.store.get(item?.id, field) as Fields;
        const language = ELanguageType[this.language.outs.activeLanguage.value];
        if (item && JSON.stringify(dictionary?.[language]) !== JSON.stringify(value)) {
            this.store.apply({ op: "set", id: item.id, field, value: { ...dictionary, [language]: value } });
        }
    }

    /** Reads the tours from the store: copies, so the getters' in-place fallbacks never reach it. */
    protected refresh()
    {
        const store = this.store;
        const copy = (id: string) => JSON.parse(JSON.stringify(store.record(id)));
        const ofType = (parent: string, type: string) => store.children(parent).filter(id => store.get(id, "type") === type);

        this._tours = ofType(CVTours.recordId, "tour").map(id => {
            const { titles, leads, taglist } = copy(id);
            const steps = ofType(id, "tourstep").map(stepId => {
                const { titles, altTexts } = copy(stepId);
                return { id: stepId, title: "", titles, altTexts };
            });
            return { id, title: "", titles, lead: "", leads, tags: [], taglist, steps };
        });
        this.outs.count.setValue(this._tours.length);
    }

    protected onStoreChange(changes: IChange[])
    {
        const store = this.store;
        const known = new Set(this._tours.flatMap(tour => [ tour.id, ...tour.steps.map(step => step.id) ]));
        const type = (id: string) => store.get(id, "type");
        if (changes.some(change => known.has(change.id) || type(change.id) === "tour" || type(change.id) === "tourstep")) {
            this.refresh();
            this.ins.tourIndex.set(); // shows the tour's fields again
        }
    }
}
