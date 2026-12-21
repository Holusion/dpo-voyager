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

import PropertyGroup from "@ff/graph/PropertyGroup";

////////////////////////////////////////////////////////////////////////////////

/**
 * How a value in a document maps to an input property.
 */
export interface IDocumentField
{
    /** Key of the property, if not the last part of the document path */
    key?: string;
    /** Enum the property holds an index of: the document holds the index's name */
    enum?: object;
    /** Value when the document has none, if not the property's preset */
    preset?: any;
    /** Leaves the value out of the document when equal to this */
    omit?: any;
    /** Converts a value read from the document */
    read?: (value: any) => any;
}

/**
 * Fields by their path in the document data: a key, or keys joined by dots for nested objects.
 */
export type DocumentFields = Record<string, IDocumentField>;

/**
 * Sets the properties of the given group from the document data.
 * Values the document leaves out are set to their preset.
 */
export function readFields(ins: PropertyGroup, data: object | undefined, fields: DocumentFields)
{
    for (const path in fields) {
        const field = fields[path];
        const property = ins[propertyKey(path, field)];

        let value = path.split(".").reduce((object, key) => object?.[key], data);
        if (value !== undefined && field.enum) {
            value = field.enum[value];
        }
        if (value !== undefined && field.read) {
            value = field.read(value);
        }

        property.copyValue(value ?? ("preset" in field ? field.preset : property.schema.preset));
    }
}

/**
 * Writes the values of the given group's properties into the document data, and returns it.
 */
export function writeFields<T = any>(ins: PropertyGroup, fields: DocumentFields, data: Partial<T> = {}): T
{
    for (const path in fields) {
        const field = fields[path];
        let value = ins[propertyKey(path, field)].cloneValue();
        if (field.enum) {
            value = field.enum[value];
        }
        if ("omit" in field && value === field.omit) {
            continue;
        }

        const keys = path.split(".");
        const last = keys.pop();
        let object = data;
        keys.forEach(key => object = object[key] = object[key] || {});
        object[last] = value;
    }

    return data as T;
}

function propertyKey(path: string, field: IDocumentField)
{
    return field.key || path.slice(path.lastIndexOf(".") + 1);
}

////////////////////////////////////////////////////////////////////////////////
// PLAIN DATA

/**
 * Copies the values of the given keys from the document data, or their default if it has none.
 */
export function readValues<T>(json: Partial<T>, data: T, defaults: Partial<T>)
{
    for (const key in defaults) {
        data[key] = copy(json[key] ?? defaults[key]);
    }
}

/**
 * Copies the values of the given keys into the document data, if they differ from their default.
 */
export function writeValues<T>(data: T, json: Partial<T>, defaults: Partial<T>)
{
    for (const key in defaults) {
        if (JSON.stringify(data[key]) !== JSON.stringify(defaults[key])) {
            json[key] = copy(data[key]);
        }
    }
}

/**
 * Writes a value existing as one value and in translations, such as `title` and `titles`:
 * the translations if there are any, or else the one value, if it isn't empty.
 */
export function writeTranslated<T>(data: T, json: Partial<T>, key: keyof T, translations: keyof T)
{
    if (Object.keys(data[translations] || {}).length > 0) {
        json[translations] = copy(data[translations]);
    }
    else if ((data[key] as any)?.length > 0) {
        json[key] = copy(data[key]);
    }
}

function copy<V>(value: V): V
{
    return value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
}
