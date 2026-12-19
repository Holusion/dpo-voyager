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

/**
 * A document field, by its path in the feature's data: the input it sets, its value when the
 * document has none (default: the input's preset), and what a null in a saved vector stands for
 * (JSON writes infinities as null). An input name ending in "?" leaves the field out while it has that value.
 */
export type FieldMap = { [path: string]: [ string, Value?, number? ] };

/**
 * The setup features kept in the document store, with their fields.
 * These declarations replace the features' own fromData() and toData(); a feature that
 * needs to react once its fields are read implements onFieldsRead().
 */
export const setupFields: { [feature: string]: FieldMap } = {
    interface: {
        visible: [ "visible" ],
        logo: [ "logo" ],
        menu: [ "menu" ],
        tools: [ "tools" ],
    },
    reader: {
        enabled: [ "enabled" ],
        position: [ "position" ],
    },
    viewer: {
        shader: [ "shader" ],
        exposure: [ "exposure" ],
        toneMapping: [ "toneMapping" ],
        gamma: [ "gamma" ],
        isWallMountAR: [ "isWallMountAR" ],
        arScale: [ "arScale" ],
        annotationsVisible: [ "annotationsVisible?" ],
        introEnabled: [ "introEnabled?" ],
        activeTags: [ "activeTags?" ],
        sortedTags: [ "sortedTags?" ],
        radioTags: [ "radioTags?" ],
    },
    navigation: {
        enabled: [ "enabled" ],
        autoZoom: [ "autoZoom" ],
        autoRotation: [ "autoRotation" ],
        autoRotationSpeed: [ "autoRotationSpeed" ],
        lightsFollowCamera: [ "lightsFollowCamera" ],
        type: [ "mode" ],
        "orbit.orbit": [ "orbit" ],
        "orbit.offset": [ "offset" ],
        "orbit.pivot": [ "pivot" ],
        "orbit.minOrbit": [ "minOrbit", undefined, -Infinity ],
        "orbit.maxOrbit": [ "maxOrbit", undefined, Infinity ],
        "orbit.minOffset": [ "minOffset", undefined, -Infinity ],
        "orbit.maxOffset": [ "maxOffset", undefined, Infinity ],
    },
    derivatives: {
        enabled: [ "enabled" ],
    },
    actions: {},
    environment: {
        index: [ "imageIndex" ],
        visible: [ "visible" ],
        rotation: [ "rotation" ],
    },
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

/** Sets a component's inputs from its document fields. */
export function readFields(component: Component, fields: FieldMap, data: Fields)
{
    for (const path in fields) {
        const [ key, preset, nullAs ] = fields[path];
        const property = input(component, key.replace("?", ""));
        let value = path.split(".").reduce((object, name) => object?.[name], data as any) ?? preset ?? property.schema.preset;
        if (nullAs !== undefined && Array.isArray(value)) {
            value = value.map(element => element ?? nullAs);
        }
        // enums are stored by name
        property.setValue(property.schema.enum && typeof value === "string" ? property.schema.enum[value] ?? 0 : value);
    }
    (component as any).onFieldsRead?.();
}

/** A component's document fields, from its inputs. */
export function writeFields(component: Component, fields: FieldMap): Fields
{
    const data: Fields = {};
    for (const path in fields) {
        const [ key, preset ] = fields[path];
        const property = input(component, key.replace("?", ""));
        const { enum: names, preset: inputPreset } = property.schema;
        const value = names ? names[property.value] : property.cloneValue();
        if (key.endsWith("?") && JSON.stringify(value) === JSON.stringify(preset ?? (names ? names[inputPreset] : inputPreset))) {
            continue;
        }
        const parents = path.split(".");
        const last = parents.pop();
        parents.reduce((parent, name) => (parent[name] ||= {}) as Fields, data)[last] = value;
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
