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
import CHemisphereLight from "@ff/scene/components/CHemisphereLight";

import { TLightType } from "client/schema/document";

import { ICVLight } from "./CVLight";

////////////////////////////////////////////////////////////////////////////////

export default class CVHemisphereLight extends CHemisphereLight implements ICVLight
{
    static readonly typeName: string = "CVHemisphereLight";
    /** The document's fields, and the inputs they set. */
    static readonly fields: FieldMap = {
        enabled: [ "enabled" ],
        color: [ "color" ],
        intensity: [ "intensity" ],
        tags: [ "tags?" ],
        "hemisphere.ground": [ "ground" ],
    };
    static readonly type: TLightType = "hemisphere";

    static readonly text: string = "Hemisphere Light";
    static readonly icon: string = "half-sun";


    get settingProperties() {
        return [
            this.ins.name,
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.tags,
            this.ins.ground,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.ground,
        ];
    }

    dispose(): void {
        super.dispose()
    }
}