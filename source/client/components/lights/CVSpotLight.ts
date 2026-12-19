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

import { FieldMap } from "client/store/setupFields";
import CSpotLight from "@ff/scene/components/CSpotLight";

import { TLightType } from "client/schema/document";

import { ICVLight } from "./CVLight";

////////////////////////////////////////////////////////////////////////////////

export default class CVSpotLight extends CSpotLight implements ICVLight
{
    static readonly typeName: string = "CVSpotLight";
    /** The document's fields, and the inputs they set. */
    static readonly fields: FieldMap = {
        enabled: [ "enabled" ],
        color: [ "color" ],
        intensity: [ "intensity" ],
        tags: [ "tags?" ],
        "spot.distance": [ "distance" ],
        "spot.decay": [ "decay" ],
        "spot.angle": [ "angle" ],
        "spot.penumbra": [ "penumbra" ],
        shadowEnabled: [ "shadowEnabled?" ],
        shadowResolution: [ "shadowResolution?" ],
        shadowBlur: [ "shadowBlur?" ],
        shadowIntensity: [ "shadowIntensity?" ],
    };
    static readonly type: TLightType = "spot";

    static readonly text: string = "Spot Light";
    static readonly icon: string = "spot";


    get settingProperties() {
        return [
            this.ins.name,
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.tags,
            this.ins.distance,
            this.ins.decay,
            this.ins.angle,
            this.ins.penumbra,
            this.ins.shadowEnabled,
            this.ins.shadowResolution,
            this.ins.shadowBlur,
            this.ins.shadowIntensity
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity
        ];
    }

    dispose(): void {
        if(this.ins.shadowEnabled.value && this.light.shadow.map) {
            this.light.shadow.map.dispose();
        }

        super.dispose()
    }
}