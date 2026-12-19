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

import RecordStore, { Fields, IChange } from "./RecordStore";
import { FieldMap, readFields, writeFields } from "./setupFields";

////////////////////////////////////////////////////////////////////////////////

/**
 * What a component with a document record implements: a static `fields` map of its inputs, or
 * fromRecord() and toRecord() for data a map can't express, or both, calling the map themselves.
 */
export interface IRecordComponent extends Component
{
    fromRecord?(data: Fields): void;
    toRecord?(): Fields;
}

let _runtime = 0;

/**
 * Runs changes that are not edits of the document, as tweens, actions and what the viewer derives:
 * records keep the document as it was, and restoring the scene shows it again.
 */
export function asRuntime<T>(changes: () => T): T
{
    _runtime++;
    try {
        return changes();
    }
    finally {
        _runtime--;
    }
}

const _records = new WeakMap<Component, DocumentRecord>();

/**
 * Keeps a component's document data in a store record, under its node. Loading creates the record,
 * edits of the component's inputs write to it, and undo and other peers' edits are read back into the
 * inputs. Saving reads the record: the document, whatever tours or actions show at the moment.
 */
export default class DocumentRecord
{
    /** The record of a component, if it has one. */
    static of(component: Component): DocumentRecord | undefined
    {
        return component && _records.get(component);
    }

    /** Loads a component's document data into its record, as imported. */
    static load(component: IRecordComponent, parent: string, data: Fields, constants: Fields = {}): DocumentRecord
    {
        const record = _records.get(component) || new DocumentRecord(component, constants);
        const store = record.store;
        store?.apply({ op: "create", id: component.id, type: component.typeName, parent, fields: data }, "import");
        record.read(data);
        return record;
    }

    /** A component's document data: its record, or what its inputs hold if it has none, as one added since loading. */
    static data(component: IRecordComponent, constants: Fields = {}): Fields
    {
        const record = _records.get(component);
        return record?.store?.record(component.id) ?? { ...constants, ...write(component) };
    }

    private _applying = false;
    private _updating = false;
    private _unsubscribe: () => void;

    protected constructor(readonly component: IRecordComponent, readonly constants: Fields)
    {
        _records.set(component, this);
        this._unsubscribe = this.store?.subscribe(this.onStoreChange.bind(this));

        const inputs = [ ...component.ins.properties, ...((component as any).addIns?.properties || []) ];
        // an input writes the fields it maps to, all of them for a component with its own format;
        // a linked input follows another property: what it shows is derived, not edited
        const fields: FieldMap = (component.constructor as any).fields || {};
        const listeners = inputs.map(property => {
            const names = component.toRecord ? null : Object.keys(fields)
                .filter(path => fields[path][0].replace("?", "") === property.key).map(path => path.split(".")[0]);
            return () => property.hasInLinks() || names?.length === 0 || this.onInput(names);
        });
        inputs.forEach((property, index) => property.on("value", listeners[index]));
        // what a component sets on its own inputs while updating derives from its other inputs
        const update = component.update;
        component.update = (...args) => {
            this._updating = true;
            try {
                return update.apply(component, args);
            }
            finally {
                this._updating = false;
            }
        };

        component.on("dispose", () => {
            inputs.forEach((property, index) => property.off("value", listeners[index]));
            this._unsubscribe?.();
            _records.delete(component);
        });
    }

    get store(): RecordStore | undefined {
        return (this.component.graph.parent as any)?.store;
    }

    /** Shows the document's data again, as restoring the scene does. */
    restore()
    {
        const data = this.store?.record(this.component.id);
        data && this.read(data);
    }

    protected read(data: Fields)
    {
        this._applying = true;
        try {
            const component = this.component;
            component.fromRecord ? component.fromRecord(data) : readFields(component, (component.constructor as any).fields, data);
        }
        finally {
            this._applying = false;
        }
    }

    /** Writes what an edit changed: the given fields, or every field. */
    protected onInput(fields: string[] | null)
    {
        const store = this.store, id = this.component.id;
        if (this._applying || this._updating || _runtime > 0 || !store?.has(id)) {
            return;
        }
        const data = { ...this.constants, ...write(this.component) };
        const saved = store.record(id);
        const names = new Set(fields || [ ...Object.keys(data), ...Object.keys(saved) ]);
        const ops = Array.from(names)
            .filter(field => JSON.stringify(data[field] ?? null) !== JSON.stringify(saved[field] ?? null))
            .map(field => ({ op: "set" as const, id, field, value: data[field] ?? null }));
        ops.length && store.apply(ops);
    }

    protected onStoreChange(changes: IChange[], origin: string)
    {
        const store = this.store, id = this.component.id;
        if (origin !== "local" && origin !== "import" && store.has(id) && changes.some(change => change.id === id)) {
            this.read(store.record(id));
        }
    }
}

function write(component: IRecordComponent): Fields
{
    return component.toRecord ? component.toRecord() : writeFields(component, (component.constructor as any).fields as FieldMap);
}
