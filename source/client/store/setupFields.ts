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

import Component from "@ff/graph/Component";
import Property from "@ff/graph/Property";

import { Fields, Value } from "./RecordStore";

////////////////////////////////////////////////////////////////////////////////

/** A document field: the input it sets, and its value when the document has none (default: the input's preset). */
type FieldMap = { [field: string]: [ string, Value? ] };

/**
 * The setup features kept in the document store, with their fields.
 * These declarations replace the features' own fromData() and toData().
 */
export const setupFields: { [feature: string]: FieldMap } = {
    floor: {
        visible: [ "visible", false ],
        position: [ "position", [ 0, -25, 0 ] ],
        size: [ "radius", 50 ],
        color: [ "color", [ 0.6, 0.75, 0.8 ] ],
        opacity: [ "opacity", 0.5 ],
        receiveShadow: [ "receiveShadow", false ],
        autoSize: [ "autoSize", true ],
    },
    grid: {
        visible: [ "visible", false ],
        color: [ "color", [ 0.5, 0.7, 0.8 ] ],
        opacity: [ "opacity" ],
    },
    background: {
        style: [ "style", "Solid" ],
        color0: [ "color0", [ 0.2, 0.25, 0.3 ] ],
        color1: [ "color1", [ 0.01, 0.03, 0.05 ] ],
    },
    tape: {
        enabled: [ "visible", false ],
        markerStyle: [ "markerStyle" ],
        startPosition: [ "startPosition" ],
        startDirection: [ "startDirection" ],
        endPosition: [ "endPosition" ],
        endDirection: [ "endDirection" ],
    },
    slicer: {
        enabled: [ "enabled" ],
        axis: [ "axis" ],
        position: [ "position" ],
        inverted: [ "inverted" ],
        color: [ "color" ],
    },
};

/** The id of a feature's record. */
export const setupRecordId = (feature: string) => "setup/" + feature;

/** Sets a feature's inputs from its document fields. */
export function readFields(component: Component, feature: string, data: Fields)
{
    const fields = setupFields[feature];
    for (const field in fields) {
        const [ key, preset ] = fields[field];
        const property = input(component, key);
        const value = data[field] ?? preset ?? property.schema.preset;
        // enums are stored by name
        property.setValue(property.schema.enum && typeof value === "string" ? property.schema.enum[value] ?? 0 : value);
    }
}

/** A feature's document fields, from its inputs. */
export function writeFields(component: Component, feature: string): Fields
{
    const fields = setupFields[feature];
    const data: Fields = {};
    for (const field in fields) {
        const property = input(component, fields[field][0]);
        data[field] = property.schema.enum ? property.schema.enum[property.value] : property.cloneValue();
    }
    return data;
}

function input(component: Component, key: string): Property
{
    const property = component.ins[key] || (component as any).addIns?.[key];
    if (!property) {
        throw new Error(`no input '${key}' on ${component.typeName}`);
    }
    return property;
}
