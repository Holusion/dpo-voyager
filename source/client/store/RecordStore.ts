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

////////////////////////////////////////////////////////////////////////////////

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };
export type Fields = { [field: string]: Value };

/** One field of one record, as written by one peer at one Lamport clock. */
export interface IWrite
{
    id: string;
    field: string;
    value: Value;
    clock: number;
    peer: string;
}

export type Op =
    | { op: "set", id: string, field: string, value: Value }
    | { op: "create", id: string, type: string, fields?: Fields, parent?: string }
    | { op: "delete", id: string }
    /** Moves a record under a parent (null: the root), before the given sibling or last. */
    | { op: "reparent", id: string, parent: string | null, before?: string }
    | { op: "reorder", id: string, before?: string };

export interface IChange
{
    id: string;
    field: string;
    value: Value;
    previous: Value;
}

export type ChangeListener = (changes: IChange[], origin: string) => void;

/** Origins of edits that undo tracks. */
const trackedOrigin = "local";

interface IUndoStep { id: string, field: string, previous: IWrite | undefined, written: IWrite }

/**
 * The document as records of fields, each merged by last-writer-wins.
 *
 * Records are created with a type; deleting marks them deleted, keeping their fields so undoing a
 * delete clears the flag. Hierarchy and order are fields too: a parent (a record id) and an order
 * (a key that sorts siblings). Every peer that has received the same writes, in any order, reads the
 * same records: that is the whole conflict model, and the reason no list, tree or text type is needed.
 * The store's own fields are named "@type", "@deleted", "@parent" and "@order": a record's fields
 * may have any other name, such as a light's "type".
 */
export default class RecordStore
{
    readonly peer: string;
    /** Edits of the same fields within this many milliseconds undo as one step, as typing does. */
    mergeInterval = 1000;

    protected cells = new Map<string, Map<string, IWrite>>();
    protected clock = 0;
    protected listeners = new Set<ChangeListener>();
    protected historyListeners = new Set<() => void>();

    protected undoStack: IUndoStep[][] = [];
    protected redoStack: IUndoStep[][] = [];
    protected openGroup: IUndoStep[] | null = null;
    protected lastStep = { time: 0, fields: "" };

    constructor(peer?: string)
    {
        this.peer = peer || Math.random().toString(36).slice(2, 10);
    }

    get canUndo() { return this.undoStack.length > 0; }
    get canRedo() { return this.redoStack.length > 0; }

    /** A field's value; null when unset. */
    get(id: string, field: string): Value
    {
        return this.cells.get(id)?.get(field)?.value ?? null;
    }

    has(id: string): boolean
    {
        return this.type(id) !== null && this.get(id, "@deleted") !== true;
    }

    /** A record's type, or null. */
    type(id: string): string | null
    {
        return this.get(id, "@type") as string;
    }

    /** A record's own fields, without the store's (named "@..."); undefined if it doesn't exist. */
    record(id: string): Fields | undefined
    {
        if (!this.has(id)) {
            return undefined;
        }
        const fields: Fields = {};
        this.cells.get(id).forEach((write, field) => {
            if (write.value !== null && !field.startsWith("@")) {
                fields[field] = write.value;
            }
        });
        return fields;
    }

    /** Ids of the existing records, of the given type if any. */
    ids(type?: string): string[]
    {
        return Array.from(this.cells.keys()).filter(id => this.has(id) && (!type || this.type(id) === type));
    }

    /** A record's parent. A cycle made by concurrent moves is broken at its newest move, on every peer alike. */
    parent(id: string): string | null
    {
        const parent = this.get(id, "@parent") as string;
        const chain: string[] = [];
        for (let node = id; node !== null; node = this.get(node, "@parent") as string) {
            const start = chain.indexOf(node);
            if (start >= 0) {
                const newest = chain.slice(start).reduce((a, b) =>
                    isNewer(this.cell(b, "@parent"), this.cell(a, "@parent")) ? b : a);
                return newest === id ? null : parent;
            }
            chain.push(node);
        }
        return parent;
    }

    /** The existing records under a parent (null: the root), in order. */
    children(parent: string | null): string[]
    {
        return this.ids().filter(id => this.parent(id) === parent).sort((a, b) => {
            const orderA = this.get(a, "@order") as string || "", orderB = this.get(b, "@order") as string || "";
            return orderA < orderB ? -1 : (orderA > orderB ? 1 : (a < b ? -1 : 1));
        });
    }

    /** Applies edits as this peer. Edits applied together, or inside group(), undo as one step. */
    apply(ops: Op | Op[], origin = trackedOrigin): IWrite[]
    {
        const writes: [string, string, Value][] = [];
        const set = (id: string, field: string, value: Value) => writes.push([ id, field, value ]);

        for (const op of Array.isArray(ops) ? ops : [ ops ]) {
            switch (op.op) {
                case "set":
                    set(op.id, op.field, op.value);
                    break;
                case "create":
                    set(op.id, "@type", op.type);
                    set(op.id, "@deleted", false);
                    Object.keys(op.fields || {}).forEach(field => set(op.id, field, op.fields[field]));
                    if (op.parent !== undefined) {
                        set(op.id, "@parent", op.parent);
                        set(op.id, "@order", this.orderBefore(op.parent, undefined, op.id));
                    }
                    break;
                case "delete":
                    set(op.id, "@deleted", true);
                    break;
                case "reparent":
                case "reorder":
                    const parent = op.op === "reparent" ? op.parent : this.parent(op.id);
                    set(op.id, "@parent", parent);
                    set(op.id, "@order", this.orderBefore(parent, op.before, op.id));
                    break;
            }
        }

        return this.commit(writes.map(([ id, field, value ]) =>
            ({ id, field, value, clock: ++this.clock, peer: this.peer })), origin);
    }

    /** Merges writes from another peer, or from a saved state. */
    merge(writes: IWrite[], origin = "remote"): IWrite[]
    {
        return this.commit(writes, origin);
    }

    /** Runs edits as one undo step. */
    group(edits: () => void)
    {
        if (this.openGroup) {
            return edits();
        }
        this.openGroup = [];
        try {
            edits();
        }
        finally {
            const steps = this.openGroup;
            this.openGroup = null;
            if (steps.length) {
                this.pushStep(steps);
            }
        }
    }

    /** Runs edits that follow from the last one, as annotations moving with their model: they undo with it. */
    amend(edits: () => void)
    {
        const last = this.openGroup ? null : this.undoStack.pop();
        if (!last) {
            return this.group(edits);
        }
        this.openGroup = last;
        try {
            edits();
        }
        finally {
            this.openGroup = null;
            this.undoStack.push(last);
        }
    }

    /** Forgets every record and the undo history, as when another document opens. */
    reset()
    {
        this.cells.clear();
        this.undoStack.length = this.redoStack.length = 0;
        this.lastStep = { time: 0, fields: "" };
        this.historyChanged();
    }

    /** Reverts this peer's last edit, except fields someone else has changed since. */
    undo() { this.revert(this.undoStack, this.redoStack); }
    redo() { this.revert(this.redoStack, this.undoStack); }

    protected pushStep(steps: IUndoStep[])
    {
        const now = Date.now();
        const fields = Array.from(new Set(steps.map(step => step.id + "/" + step.field))).sort().join(" ");
        const last = this.undoStack[this.undoStack.length - 1];

        if (last && fields === this.lastStep.fields && now - this.lastStep.time < this.mergeInterval) {
            // the same fields again: the last step now writes their newest values
            steps.forEach(step => last.find(other => other.id === step.id && other.field === step.field).written = step.written);
        }
        else {
            this.undoStack.push(steps);
        }
        this.redoStack.length = 0;
        this.lastStep = { time: now, fields };
        this.historyChanged();
    }

    /** Every write, to save the state or to send it to a peer that has none. */
    getState(): IWrite[]
    {
        const writes: IWrite[] = [];
        this.cells.forEach(fields => fields.forEach(write => writes.push(write)));
        return writes;
    }

    subscribe(listener: ChangeListener): () => void
    {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Calls the listener when what undo and redo would do changes: after an edit, an undo or a redo. */
    subscribeHistory(listener: () => void): () => void
    {
        this.historyListeners.add(listener);
        return () => this.historyListeners.delete(listener);
    }

    protected historyChanged()
    {
        this.historyListeners.forEach(listener => listener());
    }

    protected cell(id: string, field: string): IWrite | undefined
    {
        return this.cells.get(id)?.get(field);
    }

    protected commit(writes: IWrite[], origin: string): IWrite[]
    {
        const changes: IChange[] = [];
        const steps: IUndoStep[] = [];

        writes.forEach(write => {
            this.clock = Math.max(this.clock, write.clock);
            const previous = this.cell(write.id, write.field);
            if (previous && !isNewer(write, previous)) {
                return;
            }
            let fields = this.cells.get(write.id);
            if (!fields) {
                this.cells.set(write.id, fields = new Map());
            }
            fields.set(write.field, write);
            steps.push({ id: write.id, field: write.field, previous, written: write });
            if (!equals(write.value, previous?.value ?? null)) {
                changes.push({ id: write.id, field: write.field, value: write.value, previous: previous?.value ?? null });
            }
        });

        if (origin === trackedOrigin && steps.length) {
            // a field written twice in one step reverts to its value before the step
            this.group(() => steps.forEach(step => {
                const same = this.openGroup.find(other => other.id === step.id && other.field === step.field);
                same ? same.written = step.written : this.openGroup.push(step);
            }));
        }
        if (changes.length) {
            this.listeners.forEach(listener => listener(changes, origin));
        }
        return writes;
    }

    protected revert(from: IUndoStep[][], to: IUndoStep[][])
    {
        const steps = from.pop();
        if (!steps) {
            return;
        }
        this.lastStep = { time: 0, fields: "" };
        const reverted = steps.reverse()
            // a field someone changed since keeps their value
            .filter(step => this.cell(step.id, step.field) === step.written)
            .map(step => ({ id: step.id, field: step.field, value: step.previous?.value ?? null, clock: ++this.clock, peer: this.peer }));

        const committed = new Map(steps.map(step => [ step.id + "/" + step.field, step.written ]));
        this.commit(reverted, "undo");
        to.push(reverted.map(write => ({ id: write.id, field: write.field, written: write,
            previous: committed.get(write.id + "/" + write.field) })));
        this.historyChanged();
    }

    /** An order key placing a record under a parent, before a sibling or last. */
    protected orderBefore(parent: string | null, before: string | undefined, self: string): string
    {
        const siblings = this.children(parent).filter(id => id !== self);
        const index = before ? siblings.indexOf(before) : siblings.length;
        const key = (i: number) => i >= 0 && i < siblings.length ? this.get(siblings[i], "@order") as string : "";
        return keyBetween(key(index - 1), index < 0 ? "" : key(index));
    }
}

////////////////////////////////////////////////////////////////////////////////

const digits = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * A key that sorts between a and b (an empty b: after a). Keys never end in "0", so one always fits.
 */
export function keyBetween(a: string, b: string): string
{
    if (b && a >= b) {
        b = "";
    }
    let key = "";
    for (let i = 0; ; i++) {
        const low = i < a.length ? digits.indexOf(a[i]) : 0;
        const high = b ? (i < b.length ? digits.indexOf(b[i]) : 0) : digits.length;
        if (high - low > 1) {
            return key + digits[(low + high) >> 1];
        }
        key += digits[low];
        if (low < high) {
            b = "";
        }
    }
}

function isNewer(a: IWrite | undefined, b: IWrite | undefined): boolean
{
    return !b || (!!a && (a.clock > b.clock || (a.clock === b.clock && a.peer > b.peer)));
}

function equals(a: Value, b: Value): boolean
{
    return a === b || JSON.stringify(a) === JSON.stringify(b);
}
