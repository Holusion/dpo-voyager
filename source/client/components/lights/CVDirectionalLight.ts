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

import CDirectionalLight from "@ff/scene/components/CDirectionalLight";

import { DocumentFields } from "client/io/documentFields";
import { CVLight, lightFields, shadowFields } from "./CVLight";

////////////////////////////////////////////////////////////////////////////////

const _fields: DocumentFields = {
    ...lightFields,
    ...shadowFields,
    shadowSize: {},
};

export default class CVDirectionalLight extends CVLight(CDirectionalLight, "directional", _fields)
{
    static readonly typeName: string = "CVDirectionalLight";

    static readonly text: string = "Directional Light";
    static readonly icon: string = "sun";

    get settingProperties() {
        return [
            this.ins.name,
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.tags,
            this.ins.shadowEnabled,
            this.ins.shadowSize,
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
