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

import CCamera, { EProjection } from "@ff/scene/components/CCamera";
import { Node, types } from "@ff/scene/components/CObject3D";

import { ICamera } from "client/schema/document";
import { Fields } from "client/store/RecordStore";

////////////////////////////////////////////////////////////////////////////////

export default class CVCamera extends CCamera
{
    static readonly typeName: string = "CVCamera";

    static readonly text: string = "Camera";
    static readonly icon: string = "video";


    protected static readonly cameraAddIns = {
        autoNearFar: types.Boolean("Frustum.AutoNearFar", true),
    };

    addIns = this.addInputs(CVCamera.cameraAddIns);

    get settingProperties() {
        return [
            this.ins.projection,
            this.ins.fov,
            this.ins.size,
            this.ins.near,
            this.ins.far,
            this.addIns.autoNearFar
        ]
    }

    constructor(node: Node, id: string)
    {
        super(node, id);
        this.object3D.layers.enable(1);  // enable rendering of non-pickable layer
    }

    fromRecord(data: Fields)
    {
        const { perspective, orthographic } = data as any;

        if (data.autoNearFar != undefined) {
            this.addIns.autoNearFar.setValue(data.autoNearFar as boolean);
        }

        if (data.type === "perspective") {
            this.ins.copyValues({
                projection: EProjection.Perspective,
                fov: perspective.yfov,
                near: perspective.znear,
                far: perspective.zfar
            });
        }
        else {
            this.ins.copyValues({
                projection: EProjection.Orthographic,
                size: orthographic.ymag,
                near: orthographic.znear,
                far: orthographic.zfar
            });
        }
    }

    toRecord(): Fields
    {
        const ins = this.ins;

        const data = {} as ICamera;

        if (ins.projection.getValidatedValue() === EProjection.Perspective) {
            data.type = "perspective";
            data.perspective = {
                yfov: ins.fov.value,
                znear: ins.near.value,
                zfar: ins.far.value
            };
        }
        else {
            data.type = "orthographic";
            data.orthographic = {
                ymag: ins.size.value,
                znear: ins.near.value,
                zfar: ins.far.value
            }
        }

        data.autoNearFar = this.addIns.autoNearFar.value;
        return data as any;
    }
}