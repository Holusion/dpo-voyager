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

import CLight, { EShadowMapResolution } from "@ff/scene/components/CLight";

import { IDocument, INode, ILight, TLightType } from "client/schema/document";
import { DocumentFields, readFields, writeFields } from "client/io/documentFields";

////////////////////////////////////////////////////////////////////////////////

export { CLight };

export enum ELightType {
    directional,
    point,
    spot,
    ambient,
    hemisphere,
    rect,
    sun,
}

export interface ICVLight extends CLight
{
    fromDocument(document: IDocument, node: INode): number;
    toDocument(document: IDocument, node: INode): number;
    setFromSavedData() : void;
}

type TLightClass = abstract new (...args: any[]) => CLight;

/**
 * Adds document support to a light class: the light reads and writes the given fields
 * as a light of the given type.
 */
export function CVLight<T extends TLightClass>(Base: T, type: TLightType, fields: DocumentFields)
{
    abstract class CVDocumentLight extends Base implements ICVLight
    {
        // own type name, so the registry doesn't list lights twice under their base type
        static readonly typeName: string = "CVDocumentLight";
        static readonly type: TLightType = type;

        protected _savedDocumentData: TSavedLightData;

        dispose(): void
        {
            disposeShadowMap(this);
            super.dispose();
        }

        fromDocument(document: IDocument, node: INode): number
        {
            this._savedDocumentData = savedLightData(document, node);
            this.setFromSavedData();
            return node.light;
        }

        setFromSavedData()
        {
            readLight(this, this._savedDocumentData, type, fields);
        }

        toDocument(document: IDocument, node: INode): number
        {
            return writeLight(this, document, type, fields);
        }
    }

    return CVDocumentLight;
}

/** The document fields most lights save. */
export const lightFields: DocumentFields = {
    enabled: {},
    color: {},
    intensity: {},
    tags: { preset: "", omit: "" },
};

/** The shadow fields, saved only while shadows are enabled and when they aren't the default. */
export const shadowFields: DocumentFields = {
    shadowEnabled: { preset: false },
    shadowResolution: { enum: EShadowMapResolution },
    shadowBlur: {},
    shadowIntensity: {},
};

export type TSavedLightData = ILight & { name?: string };

/** Copies the light of a document node, to be applied with `readLight`. */
export function savedLightData(document: IDocument, node: INode): TSavedLightData
{
    if (!isFinite(node.light)) {
        throw new Error("light property missing in node");
    }
    return { ...JSON.parse(JSON.stringify(document.lights[node.light])), name: node.name };
}

/** Sets the light's properties from its document data and resets its position and target. */
export function readLight(light: CLight, data: TSavedLightData, type: TLightType, fields: DocumentFields)
{
    if (data.type !== type) {
        throw new Error(`light type mismatch: not a ${type} light (${data.type})`);
    }

    const ins = light.ins as any;
    if (data.name !== undefined) {
        ins.name.setValue(data.name);
    }
    readFields(ins, data, fields);

    for (const key of [ "position", "target" ]) {
        ins[key]?.copyValue(ins[key].schema.preset);
    }
}

/** Appends the light's data to the document and returns its index. */
export function writeLight(light: CLight, document: IDocument, type: TLightType, fields: DocumentFields): number
{
    const ins = light.ins as any;
    const data = writeFields<ILight>(ins, fields);
    data.type = type;

    for (const key in fields) {
        if (key.startsWith("shadow")
            && (!ins.shadowEnabled.value || (key !== "shadowEnabled" && ins[key].isDefault()))) {
            delete data[key];
        }
    }

    document.lights = document.lights || [];
    document.lights.push(data);
    return document.lights.length - 1;
}

/** Releases the light's shadow map, if it has one. */
export function disposeShadowMap(light: CLight)
{
    if (light.ins.shadowEnabled.value) {
        (light.light as any)?.shadow?.map?.dispose();
    }
}
