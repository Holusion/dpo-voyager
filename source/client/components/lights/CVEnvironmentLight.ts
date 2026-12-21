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

import CLight from "@ff/scene/components/CLight";

import { DocumentFields } from "client/io/documentFields";
import { CVLight, readLight } from "./CVLight";
import CVEnvironment from "../CVEnvironment";
import NVNode from "client/nodes/NVNode";
import { INodeChangeEvent } from "@ff/graph/Node";

////////////////////////////////////////////////////////////////////////////////

const _fields: DocumentFields = {
    enabled: {},
    intensity: {},
    tags: { preset: "", omit: "" },
};

export default class CVEnvironmentLight extends CVLight(CLight, "environment", _fields)
{
    static readonly typeName: string = "CVEnvironmentLight";

    static readonly text: string = "Environment Light";
    static readonly icon: string = "globe";

    canDelete: boolean = false;

    get settingProperties() {
        return [
            this.ins.enabled,
            this.ins.intensity,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.enabled,
            this.ins.intensity,
        ];
    }

    protected environment = null;

    create()
    {
        super.create();

        // the environment follows these inputs
        this.environment = this.getGraphComponent(CVEnvironment);
        const envIns = this.environment.ins;
        envIns.intensity.follow(this.ins.intensity);
        envIns.enabled.follow(this.ins.enabled);

        this.node.name = "Environment";
        this.ins.name.setValue("Environment");
        (this.node as NVNode).transform.addTag("no_settings");
    }

    update() {
        if(this.ins.enabled.changed) {
            this.node.emit<INodeChangeEvent>({ type: "change", what: "enabled", node: this.node });
        }

        return true;
    }

    setFromSavedData()
    {
        const data = this._savedDocumentData;
        if (data) {
            // the light keeps its own name
            readLight(this, { ...data, name: undefined }, "environment", _fields);
        }
        else {
            this.ins.copyValues({ enabled: false, intensity: this.ins.intensity.schema.preset });
        }
    }
}
