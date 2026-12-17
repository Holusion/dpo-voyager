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

import { Vector3, Matrix4, Box3, Camera, Quaternion } from "three";

import { Node, types } from "@ff/graph/Component";

import RenderQuadView, { EQuadViewLayout } from "@ff/scene/RenderQuadView";
import CRenderer from "@ff/scene/components/CRenderer";
import { computeLocalBoundingBox } from "@ff/three/helpers";

import NVNode from "../nodes/NVNode";

import CVModel2 from "./CVModel2";
import CVTask from "./CVTask";

import PoseTaskView from "../ui/story/PoseTaskView";

////////////////////////////////////////////////////////////////////////////////

const _mat4a = new Matrix4();
const _mat4b = new Matrix4();
const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _quat = new Quaternion();
const _boundingBox = new Box3();
const _size = new Vector3();

/** Which parts of the node's transform to move into the model's pose. */
export enum EPoseApply { Position = 1, Rotation = 2 }

/**
 * Provides tools for editing the pose of a model or part.
 * Corresponding view: [[PoseTaskView]].
 *
 * The model is moved with its node's transform, the one shown in Settings, using the gizmo
 * on the selected node. The model's own pose, its placement in the node, stays hidden:
 * applying the node's position or rotation moves them into it, leaving the model in place.
 * The node's scale stays on the node: a model's pose has none.
 */
export default class CVPoseTask extends CVTask
{
    static readonly typeName: string = "CVPoseTask";

    static readonly text: string = "Pose";
    static readonly icon: string = "move";
    static readonly worksInView = true;
    static readonly usesGizmo = true;

    protected static readonly ins = {
        applyPosition: types.Event("Pose.ApplyPosition"),
        applyRotation: types.Event("Pose.ApplyRotation"),
        resetTransform: types.Event("Pose.ResetTransform"),
        centerModel: types.Event("Pose.CenterModel"),
        /** The node's scale as one number, when it is the same on all axes. */
        itemScale: types.Number("Item.Scale", { preset: 1, precision: 4 }),
        resetView: types.Event("View.Reset"),
        fitSelection: types.Event("View.FitSelection"),
        modelUpdated: types.Event("Model.Updated"),
        nodeScale: types.Scale3("Node.Scale"),
    };
    protected static readonly outs = {
        size: types.Vector3("Model.Size")
    };

    ins = this.addInputs<CVTask, typeof CVPoseTask.ins>(CVPoseTask.ins);
    outs = this.addOutputs<CVTask, typeof CVPoseTask.outs>(CVPoseTask.outs);

    private _layouts = new Map<RenderQuadView, EQuadViewLayout>();
    private _cameraLayers = new Map<Camera, number>();

    protected activeModel: CVModel2 = null;

    constructor(node: Node, id: string)
    {
        super(node, id);

        const configuration = this.configuration;
        configuration.gridVisible = true;
        configuration.annotationsVisible = false;
        configuration.interfaceVisible = false;
        configuration.bracketsVisible = true;
        configuration.axesVisible = true;
        configuration.readerEnabled = false;
        configuration.gridLabelEnabled = false;
        configuration.environmentVisible = false;
    }

    get subject() {
        return this.activeModel ? this.activeNode : null;
    }

    protected get renderer() {
        return this.getMainComponent(CRenderer);
    }

    createView()
    {
        return new PoseTaskView(this);
    }

    activateTask()
    {
        // switch to quad view layout
        this.renderer.views.forEach(view => {
            if (view instanceof RenderQuadView) {
                this._layouts.set(view, view.layout);
                view.layout = EQuadViewLayout.Quad;
                view.viewports.forEach(viewport => {
                    if(viewport.camera) {
                        if (!this._cameraLayers.has(viewport.camera)) {
                            this._cameraLayers.set(viewport.camera, viewport.camera.layers.mask);
                        }
                        viewport.camera.layers.enable(1);
                    }
                });
            }
        });

        super.activateTask();
        this.activeDocument?.setup.navigation.ins.zoomExtents.set();
    }

    deactivateTask()
    {
        super.deactivateTask();

        // switch back to single view layout
        this._layouts.forEach((layout, view) => view.layout = layout);
        this._layouts.clear();
        this._cameraLayers.forEach((mask, camera) => camera.layers.mask = mask);
        this._cameraLayers.clear();
    }

    update(context)
    {
        const ins = this.ins;
        if (ins.applyPosition.changed) {
            this.apply(EPoseApply.Position);
        }
        else if (ins.applyRotation.changed) {
            this.apply(EPoseApply.Rotation);
        }

        const transform = this.activeModel && this.activeNode.transform;
        if (ins.resetTransform.changed && transform) {
            // the node's transform and the model's pose: unlike applying them, this moves the model
            transform.ins.position.setValue([ 0, 0, 0 ]);
            transform.ins.rotation.setValue([ 0, 0, 0 ]);
            transform.ins.scale.setValue([ 1, 1, 1 ]);
            this.activeModel.ins.position.setValue([ 0, 0, 0 ]);
            this.activeModel.ins.rotation.setValue([ 0, 0, 0 ]);
        }
        if (ins.centerModel.changed && this.activeModel) {
            this.centerModel();
        }

        if (ins.itemScale.changed && transform && ins.itemScale.value > 0) {
            const scale = ins.itemScale.value;
            transform.ins.scale.setValue([ scale, scale, scale ]);
        }
        else if (ins.nodeScale.changed && this.hasUniformScale()) {
            ins.itemScale.setValue(ins.nodeScale.value[0], true);
        }

        if (ins.resetView.changed) {
            this.resetView();
        }
        if (ins.fitSelection.changed && this.activeModel) {
            _boundingBox.makeEmpty().expandByObject(this.activeModel.object3D);
            this.activeDocument?.setup.navigation.zoomToBox(_boundingBox);
        }

        if ((ins.modelUpdated.changed || ins.nodeScale.changed) && this.activeModel) {
            // the model's size along its node's axes, so that turning the node doesn't change it
            const transform = this.activeNode.transform;
            _boundingBox.makeEmpty();
            computeLocalBoundingBox(this.activeModel.object3D, _boundingBox, transform.object3D);
            _boundingBox.getSize(_size).multiply(_vec3a.fromArray(transform.ins.scale.value)).toArray(this.outs.size.value);
            this.outs.size.value.forEach((value, i, size) => size[i] = Math.abs(value));
            this.outs.size.set();

            if (ENV_DEVELOPMENT) {
                console.log("CVPoseTask.update - model updated");
            }
        }

        return true;
    }

    /** Whether the active node's scale is the same on all axes, and can be shown as one number. */
    hasUniformScale()
    {
        const transform = this.activeModel && this.activeNode.transform;
        if (!transform) {
            return false;
        }
        const [ x, y, z ] = transform.ins.scale.value;
        return Math.abs(x - y) <= 1e-6 * Math.abs(x) && Math.abs(x - z) <= 1e-6 * Math.abs(x);
    }

    /**
     * Turns the main view back to the document's saved orientation, and fits the content
     * in all views. The other views' orientations are fixed.
     */
    protected resetView()
    {
        const setup = this.activeDocument?.setup;
        if (!setup) {
            return;
        }
        const navigation = setup.navigation.ins;
        navigation.orbit.setValue((setup.savedNavigation?.orbit?.orbit ?? navigation.orbit.schema.preset).slice());
        navigation.zoomExtents.set();
    }

    /**
     * Moves the active node so that its model's bounds are centered on the scene's origin.
     * Like the gizmo, this changes the node's position, not the model's pose.
     */
    protected centerModel()
    {
        const object = this.activeNode.transform.object3D;
        _boundingBox.makeEmpty().expandByObject(this.activeModel.object3D);
        if (_boundingBox.isEmpty()) {
            return;
        }

        // the node moves the model along with it: its origin moves by the opposite of the center
        const center = _boundingBox.getCenter(_vec3a);
        const origin = _vec3b.setFromMatrixPosition(object.matrixWorld).sub(center);
        if (object.parent) {
            object.parent.worldToLocal(origin);
        }
        this.activeNode.transform.ins.position.setValue(origin.toArray());
    }

    /**
     * Whether the given parts of the active node's transform can be moved into its model's pose.
     * The node keeps its scale, which a model's pose doesn't have: with a different scale on each
     * axis, the node's rotation can't be moved, the model would come out skewed.
     */
    canApply(parts: EPoseApply)
    {
        return !!this.computeApplyOffset(parts, _mat4a);
    }

    /**
     * Resets the given parts of the active node's transform, moving them into the model's pose and
     * into the transforms of the node's children, so that nothing moves in the scene.
     */
    apply(parts: EPoseApply)
    {
        const offset = this.computeApplyOffset(parts, _mat4a);
        if (!offset) {
            return;
        }

        const model = this.activeModel;
        const transform = this.activeNode.transform;

        model.setFromMatrix(_mat4b.multiplyMatrices(offset, model.object3D.matrix));

        for (const child of transform.children) {
            child.setPropertiesFromMatrix(_mat4b.multiplyMatrices(offset, child.object3D.matrix));
        }

        if (parts & EPoseApply.Position) {
            transform.ins.position.setValue([ 0, 0, 0 ]);
        }
        if (parts & EPoseApply.Rotation) {
            transform.ins.rotation.setValue([ 0, 0, 0 ]);
        }
    }

    /**
     * What the node's transform does past what it keeps: N'⁻¹·N, where N' is the node's transform
     * once the given parts are reset. Null when there is no model, or when this would scale or skew
     * the model, which its pose can't do.
     */
    protected computeApplyOffset(parts: EPoseApply, result: Matrix4): Matrix4 | null
    {
        const transform = this.activeModel && this.activeNode.transform;
        if (!transform) {
            return null;
        }

        const object3D = transform.object3D;
        object3D.updateMatrix();

        const position = parts & EPoseApply.Position ? _vec3a.set(0, 0, 0) : object3D.position;
        const rotation = parts & EPoseApply.Rotation ? _quat.identity() : object3D.quaternion;
        result.compose(position, rotation, object3D.scale).invert().multiply(object3D.matrix);

        // only a rotation and a translation are left
        result.decompose(_vec3a, _quat, _vec3b);
        if (Math.abs(_vec3b.x - 1) > 1e-6 || Math.abs(_vec3b.y - 1) > 1e-6 || Math.abs(_vec3b.z - 1) > 1e-6) {
            return null;
        }
        const linear = _mat4b.makeRotationFromQuaternion(_quat).elements;
        for (const i of [ 0, 1, 2, 4, 5, 6, 8, 9, 10 ]) {
            if (Math.abs(linear[i] - result.elements[i]) > 1e-6) {
                return null;
            }
        }

        return result;
    }

    protected onActiveNode(previous: NVNode, next: NVNode)
    {
        if (this.activeModel) {
            this.ins.modelUpdated.unlinkFrom(this.activeModel.outs.updated);
        }

        this.ins.nodeScale.unlink();
        this.activeModel = next && next.model;

        if (this.activeModel) {
            this.ins.modelUpdated.linkFrom(this.activeModel.outs.updated);
            this.ins.nodeScale.linkFrom(next.transform.ins.scale);
            this.ins.modelUpdated.set();

            this.selection.selectComponent(this.activeModel);
        }
    }
}
