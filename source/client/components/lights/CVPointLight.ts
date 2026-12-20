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

import CPointLight from "@ff/scene/components/CPointLight";

import { DocumentFields } from "client/io/documentFields";
import { CVLight, lightFields, shadowFields } from "./CVLight";

////////////////////////////////////////////////////////////////////////////////

const _fields: DocumentFields = {
    ...lightFields,
    ...shadowFields,
    "point.distance": { read: value => value || undefined }, // 0 reads as the default
    "point.decay": {},
};

export default class CVPointLight extends CVLight(CPointLight, "point", _fields)
{
    static readonly typeName: string = "CVPointLight";

    static readonly text: string = "Point Light";
    static readonly icon: string = "bulb";

    get settingProperties() {
        return [
            this.ins.name,
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.tags,
            this.ins.distance,
            this.ins.decay,
            this.ins.shadowEnabled,
            this.ins.shadowResolution,
            this.ins.shadowBlur,
            this.ins.shadowIntensity,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
        ];
    }
}
