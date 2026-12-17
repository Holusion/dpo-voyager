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

import { customElement, html } from "@ff/ui/CustomElement";

import "@ff/ui/Splitter";
import "@ff/ui/Button";
import Subscriber from "@ff/core/Subscriber";

import "./PropertyView";

import CVPoseTask, { EPoseApply } from "../../components/CVPoseTask";
import { TaskView } from "../../components/CVTask";
import NVNode from "../../nodes/NVNode";
import { EUnitType } from "client/schema/model";

////////////////////////////////////////////////////////////////////////////////

/**
 * View component for [[CVPoseTask]].
 *
 * Shows the units and the scale of the model, and the transform of its node, which the gizmo
 * on the node changes, and the model's pose in it, its delta, rounded in a selector of commands to apply the node's
 * position and rotation to the model, reset them, and center the model on the scene's origin.
 * Its toolbar resets, centers and fits the views.
 */
@customElement("sv-pose-task-view")
export default class PoseTaskView extends TaskView<CVPoseTask>
{
    /**
     * The node's rotation and scale tell whether its transform can be applied, and the model's
     * pose is shown.
     */
    private transformSubscriber = new Subscriber("value", this.onUpdate, this);

    protected connected()
    {
        super.connected();
        this.task.on("update", this.onUpdate, this);
        this.task.outs.size.on("value", this.onUpdate, this);
    }

    protected onActiveNode(previous: NVNode, next: NVNode)
    {
        this.transformSubscriber.off();
        if (next && next.transform) {
            this.transformSubscriber.on(next.transform.ins.rotation, next.transform.ins.scale);
            if (next.model) {
                const model = next.model;
                this.transformSubscriber.on(model.ins.position, model.ins.rotation, model.outs.unitScale);
            }
        }
        super.onActiveNode(previous, next);
    }

    /** Runs the action picked in the delta's selector, which then goes back to its empty choice. */
    protected onDeltaAction(event: Event)
    {
        const select = event.target as HTMLSelectElement;
        const ins = this.task.ins;
        const actions = {
            applyPosition: ins.applyPosition,
            applyRotation: ins.applyRotation,
            resetTransform: ins.resetTransform,
            centerModel: ins.centerModel,
        };
        actions[select.value]?.set();
        select.value = "";
    }

    protected disconnected()
    {
        this.task.outs.size.off("value", this.onUpdate, this);
        this.task.off("update", this.onUpdate, this);
        super.disconnected();
    }

    protected render()
    {
        if(!this.activeDocument) {
            return;
        }
        const node = this.activeNode;
        const model = node && node.model;
        const languageManager = this.activeDocument.setup.language;

        if (!model) {
            return html`<div class="sv-placeholder">${languageManager.getUILocalizedString("Please select a model to edit its pose")}</div>`;
        }

        const size = this.task.outs.size.value;
        const dimensions = `${size[0].toFixed(2)} x ${size[1].toFixed(2)} x ${size[2].toFixed(2)} ${EUnitType[model.ins.globalUnits.value]}`;

        const globalUnits = this.activeDocument.root.scene.ins.units;
        const itemUnits = model.ins.localUnits;
        const { position, rotation: nodeRotation } = node.transform.ins;
        const text = (key: string) => languageManager.getUILocalizedString(key);

        // the model's pose, the translation in the scene's units: rounded in the selector, precise in its tooltip
        const unitScale = model.outs.unitScale.value;
        const translation = model.ins.position.value.map(value => value * unitScale);
        const rotation = model.ins.rotation.value;
        const rounded = (values: number[], suffix: string) => `(${values.map(value => (Math.round(value) || 0) + suffix).join(",")})`;
        const precise = (values: number[]) => `(${values.map(value => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2)).join(", ")})`;

        // a rotation can't be moved off a node scaled differently on each axis
        const canApplyRotation = this.task.canApply(EPoseApply.Rotation);

        return html`
            <div class="sv-pose-view">
                <div class="sv-label">${text("Scene View")}</div>
                <div class="sv-pose-view-buttons">
                <ff-button icon="undo" text="${text("Reset View")}" title="${text("Turn the view back to the document's camera, and fit the content")}"
                    @click=${() => this.task.ins.resetView.set()}></ff-button>
                <ff-button icon="compress" text="${text("Fit Selection")}" title="${text("Zoom the views to fit the selected model")}"
                    @click=${() => this.task.ins.fitSelection.set()}></ff-button>
                <ff-button icon="expand" text="${text("Fit Content")}" title="${text("Zoom the views to fit the scene")}"
                    @click=${() => this.activeDocument.setup.navigation.ins.zoomExtents.set()}></ff-button>
                </div>
            </div>
            <div class="ff-flex-item-stretch"><div class="ff-scroll-y ff-flex-column sv-detail-view">
                <sv-property-view .property=${globalUnits} label="${text("Global Units")}"></sv-property-view>
                <sv-property-view .property=${itemUnits} label="${text("Item Units")}"></sv-property-view>
                <sv-property-view .property=${this.task.ins.itemScale} label="${text("Item Scale")}"
                    ?disabled=${!this.task.hasUniformScale()}
                    title=${this.task.hasUniformScale() ? "" : text("The scale differs between axes: edit it in Settings")}></sv-property-view>
                <div class="sv-label-right">${dimensions}</div>
                <sv-property-view .property=${position}></sv-property-view>
                <sv-property-view .property=${nodeRotation}></sv-property-view>
                <div class="sv-property-view">
                    <div class="sv-property sv-property-options">
                        <label class="ff-label ff-off sv-pose-delta-label">${text("Transform Delta")}</label>
                        <select class="sv-property-field sv-pose-delta" @change=${this.onDeltaAction}
                            title="${text("The model's placement in its node")}: ${precise(translation)} ${precise(rotation)}">
                            <option value="" selected>${rounded(translation, "")} ${rounded(rotation, "°")}</option>
                            <option value="applyPosition" title="${text("Reset the position, keeping the model in place")}">${text("Update Translation Delta")}</option>
                            <option value="applyRotation" ?disabled=${!canApplyRotation} title="${canApplyRotation
                                ? text("Reset the rotation, keeping the model in place")
                                : text("The rotation delta can't be updated with a different scale on each axis")}">${text("Update Rotation Delta")}</option>
                            <option value="resetTransform" title="${text("Set the node's transform and the delta back to their defaults, moving the model")}">${text("Reset Transform Delta")}</option>
                            <option value="centerModel" title="${text("Move the model so that its bounds are centered on the scene's origin")}">${text("Center Model")}</option>
                        </select>
                    </div>
                </div>
            </div></div>`;
    }
}
