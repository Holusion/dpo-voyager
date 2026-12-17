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
 * on the node changes, with commands to apply the node's position and rotation to the model, reset them, and center
 * the model on the scene's origin.
 * Its toolbar resets, centers and fits the views.
 */
@customElement("sv-pose-task-view")
export default class PoseTaskView extends TaskView<CVPoseTask>
{
    /** The node's rotation and scale tell whether its transform can be applied. */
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
        }
        super.onActiveNode(previous, next);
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
        const { position, rotation } = node.transform.ins;
        const text = (key: string) => languageManager.getUILocalizedString(key);

        // a rotation can't be moved off a node scaled differently on each axis
        const canApplyRotation = this.task.canApply(EPoseApply.Rotation);

        return html`
            <div class="sv-commands">
                <ff-button icon="undo" text="${text("Reset View")}" title="${text("Turn the view back to the document's camera, and fit the content")}"
                    @click=${() => this.task.ins.resetView.set()}></ff-button>
                <ff-button icon="compress" text="${text("Fit Selection")}" title="${text("Zoom the views to fit the selected model")}"
                    @click=${() => this.task.ins.fitSelection.set()}></ff-button>
                <ff-button icon="expand" text="${text("Fit Content")}" title="${text("Zoom the views to fit the scene")}"
                    @click=${() => this.activeDocument.setup.navigation.ins.zoomExtents.set()}></ff-button>
            </div>
            <div class="ff-flex-item-stretch"><div class="ff-scroll-y ff-flex-column sv-detail-view">
                <sv-property-view .property=${globalUnits} label="${text("Global Units")}"></sv-property-view>
                <sv-property-view .property=${itemUnits} label="${text("Item Units")}"></sv-property-view>
                <sv-property-view .property=${this.task.ins.itemScale} label="${text("Item Scale")}"
                    ?disabled=${!this.task.hasUniformScale()}
                    title=${this.task.hasUniformScale() ? "" : text("The scale differs between axes: edit it in Settings")}></sv-property-view>
                <div class="sv-label-right">${dimensions}</div>
                <sv-property-view .property=${position}></sv-property-view>
                <sv-property-view .property=${rotation}></sv-property-view>
                <div class="sv-commands sv-pose-commands">
                    <ff-button icon="check" text="${text("Apply Translation")}" title="${text("Reset the position, keeping the model in place")}"
                        @click=${() => this.task.ins.applyPosition.set()}></ff-button>
                    <ff-button icon="check" text="${text("Apply Rotation")}" ?disabled=${!canApplyRotation} title="${canApplyRotation
                        ? text("Reset the rotation, keeping the model in place")
                        : text("A rotation can't be applied with a different scale on each axis")}"
                        @click=${() => this.task.ins.applyRotation.set()}></ff-button>
                    <ff-button icon="undo" text="${text("Reset Transform")}" title="${text("Set the position, rotation and scale back to their defaults, moving the model")}"
                        @click=${() => this.task.ins.resetTransform.set()}></ff-button>
                    <ff-button icon="cube" text="${text("Center Model")}" title="${text("Move the model so that its bounds are centered on the scene's origin")}"
                        @click=${() => this.task.ins.centerModel.set()}></ff-button>
                </div>
            </div></div>`;
    }
}
