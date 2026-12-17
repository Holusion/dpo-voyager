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

import { Vector3, Matrix4, Box3, Color } from "three";

import Viewport from "@ff/three/Viewport";
import ThreeGrid, { IGridAxes, IGridProps } from "@ff/three/Grid";

import { types } from "@ff/graph/Component";
import CObject3D, { IRenderContext } from "@ff/scene/components/CObject3D";

import { IGrid } from "client/schema/setup";
import { EUnitType } from "client/schema/common";

import CVScene from "./CVScene";
import CVTape from "./CVTape";

////////////////////////////////////////////////////////////////////////////////

const _vec3a = new Vector3();
const _vec3b = new Vector3();

const _box = new Box3();

const _matRotationOffset = new Matrix4().makeRotationX(Math.PI * 0.5);
const _matIdentity = new Matrix4();

/** The world's axes in their colors, by index. */
const _worldAxes = [ ThreeGrid.axes.x, ThreeGrid.axes.y, ThreeGrid.axes.z ];

/** The color of the world axis closest to the given direction. */
function worldAxisColor(direction: Vector3)
{
    const x = Math.abs(direction.x), y = Math.abs(direction.y), z = Math.abs(direction.z);
    return _worldAxes[x >= y && x >= z ? 0 : (y >= z ? 1 : 2)];
}

/** The main step for a model of the given size: a power of ten, at least 1, with the size at most 5 steps. */
function naturalStep(size: number)
{
    let step = 1;
    while (size / step > 5) {
        step *= 10;
    }
    return step;
}


export default class CVGrid extends CObject3D
{
    static readonly typeName: string = "CVGrid";

    static readonly text: string = "Grid";
    static readonly icon: string = "";

    protected tape: CVTape = null;

    protected static readonly gridIns = {
        color: types.ColorRGB("Grid.Color", [ 0.5, 0.7, 0.8 ]),
        opacity: types.Percent("Grid.Opacity", 1.0),
        boundingBox: types.Object("Scene.BoundingBox", Box3),
        labelEnabled: types.Boolean("Grid.LabelEnabled", true),
        axesEnabled: types.Boolean("Grid.AxesEnabled", false)
    };

    protected static readonly gridOuts = {
        size: types.Number("Size"),
        /** Distance between main lines. */
        step: types.Number("Step"),
        units: types.Enum("Units", EUnitType),
    };

    ins = this.addInputs<CObject3D, typeof CVGrid.gridIns>(CVGrid.gridIns);
    outs = this.addOutputs<CObject3D, typeof CVGrid.gridOuts>(CVGrid.gridOuts);

    get settingProperties() {
        return [
            this.ins.visible,
            this.ins.color,
            this.ins.opacity,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.opacity,
        ];
    }

    get grid() {
        return this.object3D as ThreeGrid;
    }

    private _lastViewport: Viewport = null;
    /** Axes shown in views with their own camera, looking along a world axis. */
    private _viewAxes: IGridAxes = { x: ThreeGrid.axes.x, z: ThreeGrid.axes.z, y: null };
    private _propsKey = "";
    private _gridProps: IGridProps = {
        size: 20,
        mainDivisions: 2,
        subDivisions: 10,
        mainColor: new Color(0.5, 0.7, 0.8),
        subColor: new Color(0.25, 0.35, 0.4),
        axesEnabled: false,
    };

    create()
    {
        this.ins.pickable.setValue(false);
        this.ins.visible.setValue(false);

        // Create tape measurement
        this.tape = this.node.createComponent(CVTape);
        this.tape.ins.startPosition.setValue([0,0,0]);
        this.tape.ins.endPosition.setValue([0,0,0]);
        this.tape.ins.visible.setValue(false);
        this.tape.addTag("no_settings");    // hack to exclude from scene settings

        super.create();
    }

    activate()
    {
        const scene = this.getGraphComponent(CVScene);
        scene.outs.boundingBox.linkTo(this.ins.boundingBox);
    }

    deactivate(): void
    {
        const scene = this.getGraphComponent(CVScene);
        scene.outs.boundingBox.unlinkTo(this.ins.boundingBox);
    }

    update(): boolean
    {
        const ins = this.ins;

        if (ins.color.changed || ins.boundingBox.changed || ins.axesEnabled.changed) {
            const props = this._gridProps;

            if (ins.color.changed) {
                const mainColor = props.mainColor as Color;
                const subColor = props.subColor as Color;
                mainColor.fromArray(ins.color.value);
                subColor.r = mainColor.r * 0.5;
                subColor.g = mainColor.g * 0.5;
                subColor.b = mainColor.b * 0.5;
            }

            if (ins.boundingBox.changed) {
                const scene = this.getGraphComponent(CVScene);
                const box = scene.outs.boundingBox.value;
                const units = scene.ins.units.value;

                // the step keeps to the size of the models, which moving them doesn't change
                const step = this.computeStep(scene, units);

                // the grid is centered on the scene's origin: it grows by main steps to reach models away from it
                box.getSize(_vec3a as unknown as Vector3);
                const extent = Math.max(_vec3a.x, _vec3a.y, _vec3a.z,
                    2 * Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z));
                const size = Math.max(Math.ceil(extent / step), 1) * step * 2;

                if (ENV_DEVELOPMENT) {
                    console.log("CVGrid.update - grid size = %s %s, step %s", size, EUnitType[units], step);
                }

                props.size = size;
                this.outs.size.setValue(size);
                this.outs.step.setValue(step);
                this.outs.units.setValue(units);

                props.mainDivisions = size / step;
                props.subDivisions = 10;

                _vec3b.set(0, box.min.y, 0);

                // update tape measurement to first major gridlines
                this.tape.ins.startPosition.setValue([-size/2, box.min.y+(size/100), -size/2-(size/100)]);
                this.tape.ins.endPosition.setValue([(-size/2)+step, box.min.y+(size/100), -size/2-(size/100)]);
            }

            props.axesEnabled = ins.axesEnabled.value;

            // while a model is dragged, the grid only changes when it grows by a step
            const propsKey = [ props.size, props.mainDivisions, props.subDivisions, props.axesEnabled,
                (props.mainColor as Color).getHex(), (props.subColor as Color).getHex() ].join("/");

            if (!this.object3D) {
                this.object3D = new ThreeGrid(props);
            }
            else if (propsKey !== this._propsKey) {
                this.grid.update(props);
            }
            this._propsKey = propsKey;

            if (ins.boundingBox.changed) {
                this.grid.position.copy(_vec3b);
                this.grid.updateMatrix();
            }
        }

        if (ins.visible.changed) {
            this.grid.visible = ins.visible.value;

            // update tape label
            this.tape.ins.visible.setValue(this.grid.visible && ins.labelEnabled.value);
        }
        if (ins.opacity.changed) {
            this.grid.opacity = ins.opacity.value;
        }
        if(ins.labelEnabled.changed) {
            this.tape.ins.visible.setValue(this.grid.visible && ins.labelEnabled.value);
        }

        return true;
    }

    /**
     * The distance between main lines, from the size of the largest model. It stays as it is while
     * that size keeps within a factor 4 of the range it is chosen for, so that turning a model
     * doesn't change it, and in a new scene unit.
     */
    protected computeStep(scene: CVScene, units: EUnitType): number
    {
        let size = 0;
        for (const model of scene.models) {
            _box.makeEmpty().expandByObject(model.object3D);
            if (!_box.isEmpty()) {
                _box.getSize(_vec3a);
                size = Math.max(size, _vec3a.x, _vec3a.y, _vec3a.z);
            }
        }
        if (size === 0) {
            scene.outs.boundingBox.value.getSize(_vec3a);
            size = Math.max(_vec3a.x, _vec3a.y, _vec3a.z);
        }

        const step = this.outs.step.value;
        const keep = step > 0 && units === this.outs.units.value
            && size / step <= 20 && (step === 1 || size / step > 0.125);

        return keep ? step : naturalStep(size);
    }

    preRender(context: IRenderContext)
    {
        const viewport = context.viewport;
        const gridObject = this.object3D;

        if (viewport !== this._lastViewport) {
            this._lastViewport = viewport;

            const vpCamera = context.viewport.camera;

            if (vpCamera) {
                // facing the view: its center lines are the world axes it looks across
                gridObject.matrix.extractRotation(vpCamera.matrixWorld).multiply(_matRotationOffset);

                const axes = this._viewAxes;
                axes.x = worldAxisColor(_vec3a.set(1, 0, 0).transformDirection(gridObject.matrix));
                axes.z = worldAxisColor(_vec3a.set(0, 0, 1).transformDirection(gridObject.matrix));
                this.grid.setAxes(axes);
            }
            else {
                gridObject.matrix.extractRotation(_matIdentity);
                this.grid.setAxes(ThreeGrid.axes);
            }

            gridObject.updateMatrixWorld(true);
        }
    }

    postRender(context: IRenderContext)
    {
        //this.object3D.matrix.extractRotation(_matIdentity);
        this.object3D.updateMatrix();
    }

    fromData(data: IGrid)
    {
        data = data || {} as IGrid;

        this.ins.copyValues({
            visible: !!data.visible,
            color: data.color || [ 0.5, 0.7, 0.8 ],
            opacity: data.opacity ?? this.ins.opacity.schema.preset,
        });
    }

    toData(): IGrid
    {
        const ins = this.ins;

        return {
            visible: ins.visible.cloneValue(),
            color: ins.color.cloneValue(),
            opacity: ins.opacity.cloneValue(),
        };
    }
}