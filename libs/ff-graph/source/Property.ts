/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import Publisher, { ITypedEvent } from "@ff/core/Publisher";

import PropertyGroup from "./PropertyGroup";
import { schemas, types, IPropertySchema, IPropertyTemplate } from "./propertyTypes";

/////////////////////////////////////////////////////////////////////////////////

export { schemas, types, IPropertySchema, IPropertyTemplate };

export type PropertyFromTemplate<T> = T extends IPropertyTemplate<infer U> ? Property<U> : never;
export type PropertiesFromTemplates<T> = { [P in keyof T]: PropertyFromTemplate<T[P]> };

export interface IPropertyChangeEvent extends ITypedEvent<"change">
{
    what: "path" | "options";
    property: Property;
}

export interface IPropertyDisposeEvent extends ITypedEvent<"dispose">
{
    property: Property;
}

export type ValueType = "number" | "boolean" | "string" | "object";

/** A source this property copies its value, or one element of it, from. See [[Property.follow]]. */
interface IFollow
{
    source: Property;
    sourceIndex: number | undefined;
    destinationIndex: number | undefined;
    copy: () => void;
}

/**
 * A component's input or output value.
 */
export default class Property<T = any> extends Publisher
{
    value: T;
    changed: boolean;

    readonly type: ValueType;
    readonly schema: IPropertySchema<T>;
    readonly custom: boolean;
    readonly elementCount: number;

    private _group: PropertyGroup;
    private _key: string;
    private _path: string;
    private _follows: IFollow[];

    /**
     * Creates a new property.
     * @param path Name and group(s) the property is displayed under.
     * @param schema Property schema definition.
     * @param custom Marks the property as user-defined if set to true.
     */
    constructor(path: string, schema: IPropertySchema<T>, custom?: boolean)
    {
        super();
        this.addEvents("value", "change", "dispose");

        if (!schema || schema.preset === undefined) {
            throw new Error("missing schema/preset");
        }

        const preset = schema.preset;
        const isArray = Array.isArray(preset);

        this.type = typeof (isArray ? preset[0] : preset) as ValueType;
        this.schema = schema;
        this.custom = custom || false;
        this.elementCount = isArray ? (preset as any).length : 1;

        this._follows = [];

        this._group = null;
        this._key = "";
        this._path = path;

        this.value = null;
        this.reset();
        this.changed = !schema.event;
    }

    get group() {
        return this._group;
    }
    get key() {
        return this._key;
    }

    get path() {
        return this._path;
    }
    set path(path: string) {
        this._path = path;
        this.emit<IPropertyChangeEvent>({ type: "change", what: "path", property: this });
    }

    get name() {
        return this._path.split(".").pop();
    }

    // /**
    //  * Adds the property to the given group.
    //  * @param group The property group this property should be added to.
    //  * @param key An optional key under which the property is accessible in the property group.
    //  * @param index An optional index position where the property should be inserted in the group.
    //  */
    // attach(group: PropertyGroup, key?: string, index?: number)
    // {
    //     group._addProperty(this, key, index);
    // }
    //
    // /**
    //  * Removes the property from the group it was previously added to.
    //  * Does nothing if the property is not member of a group.
    //  */
    // detach()
    // {
    //     if (this._group) {
    //         this._group._removeProperty(this);
    //     }
    // }

    /**
     * Removes the property from its group and stops following other properties.
     * Emits a [[IPropertyDisposeEvent]] event.
     */
    dispose()
    {
        this.unfollowAll();

        if (this._group) {
            this._group.removeProperty(this);
        }

        this.emit<IPropertyDisposeEvent>({ type: "dispose", property: this });
    }

    setValue(value: T, silent?: boolean, noevent?: boolean)
    {
        this.value = value;

        if (!silent) {
            this.changed = true;

            if (this.isInput()) {
                this._group.linkable.changed = true;
            }
        }

        // TODO: Demo hack
        if (!noevent) {
            this.emit("value", value);
        }
    }

    setOption(option: string, silent?: boolean, noevent?: boolean)
    {
        if (!this.schema.options) {
            throw new Error("not an 'option' type");
        }

        const value = this.schema.options.indexOf(option);
        if (value >= 0) {
            this.setValue(value as any, silent, noevent);
        }

    }

    copyValue(value: T, silent?: boolean)
    {
        if (Array.isArray(value)) {
            value = value.slice() as any;
        }

        this.setValue(value, silent);
    }

    set(silent?: boolean)
    {
        if (!silent) {
            this.changed = true;

            if (this.isInput()) {
                this._group.linkable.changed = true;
            }
        }

        this.emit("value", this.value);
    }

    cloneValue(): T
    {
        const value = this.value;

        if (this.schema.semantic === "datetime") {
            if (value != null && (typeof value === "object" || typeof value === "function")
            && "format" in value && typeof value.format === "function") {
                return value.format("YYYY-MM-DDTHH:mm:ss");
            }
        }

        return Array.isArray(value) ? value.slice() as any : value;
    }

    /**
     * Returns the property value, validated against the property schema.
     * @param result Optional array to write the validated values into.
     */
    getValidatedValue(result?: T)
    {
        const value = this.value as any;

        if (this.isArray()) {
            result = result || [] as any as T;
            for (let i = 0, n = value.length; i < n; ++i) {
                result[i] = this.validateValue(value[i]);
            }
            return result;
        }

        return this.validateValue(value);
    }

    reset()
    {
        let value;

        if (this.isMulti()) {
            let multiArray: T[] = this.value as any;

            if (!multiArray) {
                value = multiArray = [] as any;
            }
            else {
                multiArray.length = 1;
            }

            multiArray[0] = this.clonePreset();
        }
        else {
            value = this.clonePreset();
        }

        // set changed flag and notify
        this.setValue(value);
    }

    setMultiChannelCount(count: number)
    {
        if (!this.isMulti()) {
            throw new Error("can't set multi channel count on non-multi property");
        }

        const multiArray: T[] = this.value as any;
        const currentCount = multiArray.length;
        multiArray.length = count;

        for (let i = currentCount; i < count; ++i) {
            multiArray[i] = this.clonePreset();
        }

        this.changed = true;
    }

    setOptions(options: string[])
    {
        if (!this.schema.options) {
            throw new Error(`property type mismatch, can't set options on '${this.path}'`);
        }

        this.schema.options = options.slice();
        this.emit<IPropertyChangeEvent>({ type: "change", what: "options", property: this });
    }

    getOptionText()
    {
        const options = this.schema.options;
        if (this.type === "number" && options) {
            const i = Math.trunc(this.value as any);
            return options[i < 0 ? 0 : (i >= options.length ? 0 : i)] || "";
        }
    }

    isInput(): boolean
    {
        return this._group && this._group === this._group.linkable.ins;
    }

    isOutput(): boolean
    {
        return this._group && this._group === this._group.linkable.outs;
    }

    isArray(): boolean
    {
        return Array.isArray(this.schema.preset);
    }

    isMulti(): boolean
    {
        return !!this.schema.multi;
    }

    isDefault()
    {
        const value = this.schema.multi ? this.value[0] : this.value;
        const preset = this.schema.preset;
        const valueLength = Array.isArray(value) ? value.length : -1;
        const presetLength = Array.isArray(preset) ? preset.length : -1;

        if (valueLength !== presetLength) {
            return false;
        }

        if (valueLength >= 0) {
            for (let i = 0; i < valueLength; ++i) {
                if (value[i] !== preset[i]) {
                    return false;
                }
            }
            return true;
        }

        return value === preset;
    }

    /**
     * Copies the source's value to this property now and each time the source is set, until
     * [[unfollow]] or until this property is disposed. With an index, copies from or to that
     * element of an array value; whole arrays are copied element by element.
     */
    follow(source: Property, sourceIndex?: number, destinationIndex?: number)
    {
        const copy = () => {
            const value = sourceIndex >= 0 ? source.value[sourceIndex] : source.value;
            if (destinationIndex >= 0) {
                this.value[destinationIndex] = value;
                this.set();
            }
            else if (this.isArray()) {
                for (let i = 0, n = this.elementCount; i < n; ++i) {
                    this.value[i] = value[i];
                }
                this.set();
            }
            else {
                this.setValue(value);
            }
        };

        this._follows.push({ source, sourceIndex, destinationIndex, copy });
        source.on("value", copy);
        this._group?.linkable.requestSort();
        copy();
    }

    unfollow(source: Property, sourceIndex?: number, destinationIndex?: number)
    {
        const index = this._follows.findIndex(f => f.source === source
            && f.sourceIndex === sourceIndex && f.destinationIndex === destinationIndex);

        if (index >= 0) {
            source.off("value", this._follows[index].copy);
            this._follows.splice(index, 1);
            this._group?.linkable.requestSort();
        }
    }

    /** The properties this one follows. */
    get sources(): Property[] {
        return this._follows.map(f => f.source);
    }

    unfollowAll()
    {
        if (this._follows.length > 0) {
            this._follows.forEach(f => f.source.off("value", f.copy));
            this._follows.length = 0;
            this._group?.linkable.requestSort();
        }
    }

    /** Whether the whole value, or with an index that element, follows another property. */
    isFollowing(index?: number)
    {
        return this._follows.some(f => f.destinationIndex === (index >= 0 ? index : undefined));
    }

    /**
     * Returns a text representation.
     */
    toString()
    {
        const schema = this.schema;
        const typeName = schema.event ? "event" : (schema.options ? "enum" : this.type);
        return `${this.path} [${typeName}]`
    }

    dump(indent: string = "")
    {
        console.log(indent + `Property '${this.path}', key: ${this.key}, value: ${this.value}`);
    }

    /**
     * Validates the given value against the property schema.
     * @param value
     */
    protected validateValue(value: any)
    {
        const schema = this.schema;

        if (schema.enum) {
            const i = Math.trunc(value);
            return schema.enum[i] ? i : 0;
        }
        if (schema.options) {
            const i = Math.trunc(value);
            return i < 0 ? 0 : (i >= schema.options.length ? 0 : i);
        }
        if (this.type === "number") {
            value = schema.min ? Math.max(schema.min, value) : value;
            value = schema.max ? Math.min(schema.max, value) : value;
            return value;
        }

        return value;
    }

    protected clonePreset(): T
    {
        const preset = this.schema.preset;
        return Array.isArray(preset) ? preset.slice() as any : preset;
    }
}
