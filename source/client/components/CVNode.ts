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

import { Vector3, Matrix4, Quaternion, Euler, MathUtils, EulerOrder, Box3 } from "three";

import CTransform, { ERotationOrder } from "@ff/scene/components/CTransform";

import { Fields } from "client/store/RecordStore";

////////////////////////////////////////////////////////////////////////////////

const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _mat4 = new Matrix4();
const _quat = new Quaternion();
const _euler = new Euler();
const defaultPosition = new Vector3(0,0,0);
const defaultRotation = new Quaternion(0,0,0,1);
const defaultScale = new Vector3(1,1,1);

export default class CVNode extends CTransform
{
    static readonly typeName: string = "CVNode";

    static readonly text: string = "Transform";
    static readonly icon: string = "";

    get settingProperties() {
        return [
            this.ins.position,
            this.ins.rotation,
            this.ins.scale,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.position,
            this.ins.rotation,
            this.ins.scale,
        ];
    }

    update(context)
    {
        // handle potential zero-scale matrix collapse
        // by converting to very small number
        if(this.ins.scale.changed) {
            const scale = this.ins.scale.value;
            for(let i=0; i<3; i++) {
                if(scale[i] === 0.0) {
                    scale[i] = 1e-10;
                }
            }
        }

        super.update(context);

        return true;
    }

    /** Sets position, rotation and scale from the node's translation, rotation (a quaternion) and scale, or its matrix. */
    fromRecord(data: Fields)
    {
        const { position, rotation, order, scale } = this.ins;

        const orderTag = ERotationOrder[order.getValidatedValue()] as EulerOrder;

        if (data.matrix) {
            _mat4.fromArray(data.matrix as number[]);
            _mat4.decompose(_vec3a, _quat, _vec3b);
            _vec3a.toArray(position.value);
            _euler.setFromQuaternion(_quat, orderTag); 
            _vec3a.setFromEuler(_euler).multiplyScalar(MathUtils.RAD2DEG).toArray(rotation.value);
            _vec3b.toArray(scale.value);

            position.set();
            rotation.set();
            scale.set();
        }
        else {
            position.setValue(data.translation ? (data.translation as number[]).slice() : defaultPosition.toArray());
            if (data.rotation) {
                _quat.fromArray(data.rotation as number[]);
                _euler.setFromQuaternion(_quat, orderTag);
                _vec3a.setFromEuler(_euler).multiplyScalar(MathUtils.RAD2DEG).toArray(rotation.value);
                rotation.set();
            } else {
                rotation.setValue(defaultRotation.toArray());
            }
            scale.setValue(data.scale ? (data.scale as number[]).slice() : defaultScale.toArray());
            // this updates the matrix from the PRS properties
            this.transform.changed = true;
        }
    }

    /** The node's translation, rotation and scale, from the inputs: the matrix follows them only at the next update. */
    toRecord(): Fields
    {
        const { position, rotation, order, scale } = this.ins;
        const [ x, y, z ] = rotation.value;
        _euler.set(x * MathUtils.DEG2RAD, y * MathUtils.DEG2RAD, z * MathUtils.DEG2RAD, ERotationOrder[order.getValidatedValue()] as EulerOrder);
        _quat.setFromEuler(_euler);

        const data: Fields = {};
        if (!_vec3a.fromArray(position.value).equals(defaultPosition)) {
            data.translation = position.cloneValue();
        }
        if (!_quat.equals(defaultRotation)) {
            data.rotation = _quat.toArray();
        }
        if (!_vec3b.fromArray(scale.value).equals(defaultScale)) {
            data.scale = scale.cloneValue();
        }
        return data;
    }
}
