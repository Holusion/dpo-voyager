import { expect } from "chai";

import RecordStore, { IWrite, keyBetween } from "client/store/RecordStore";

/** Sends every write of one store to the others, in the given order. */
function sync(...stores: RecordStore[])
{
    const states = stores.map(store => store.getState());
    stores.forEach(store => states.forEach(state => store.merge(state)));
}

describe("RecordStore", function() {

    describe("fields", function() {

        it("creates, reads and deletes records", function() {
            const store = new RecordStore("a");
            store.apply({ op: "create", id: "floor", type: "floor", fields: { color: [ 1, 0, 0 ], size: 50 } });

            expect(store.record("floor")).to.deep.equal({ color: [ 1, 0, 0 ], size: 50 });
            expect(store.ids("floor")).to.deep.equal([ "floor" ]);

            store.apply({ op: "delete", id: "floor" });
            expect(store.record("floor")).to.equal(undefined);
            expect(store.ids()).to.deep.equal([]);
        });

        it("reports changed fields with their previous value", function() {
            const store = new RecordStore("a");
            store.apply({ op: "create", id: "floor", type: "floor", fields: { size: 50 } });

            const seen = [];
            store.subscribe((changes, origin) => seen.push({ changes, origin }));
            store.apply({ op: "set", id: "floor", field: "size", value: 60 });
            store.apply({ op: "set", id: "floor", field: "size", value: 60 });

            expect(seen).to.deep.equal([
                { changes: [ { id: "floor", field: "size", value: 60, previous: 50 } ], origin: "local" },
            ]);
        });
    });

    describe("merging", function() {

        it("converges whatever order writes arrive in", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "floor", type: "floor", fields: { size: 50, opacity: 1 } });
            sync(a, b);

            a.apply({ op: "set", id: "floor", field: "size", value: 10 });
            b.apply({ op: "set", id: "floor", field: "size", value: 20 });
            b.apply({ op: "set", id: "floor", field: "opacity", value: 0.5 });

            const c = new RecordStore("c");
            c.merge(b.getState());
            c.merge(a.getState());
            sync(a, b);

            expect(a.record("floor")).to.deep.equal(b.record("floor"));
            expect(c.record("floor")).to.deep.equal(a.record("floor"));
            // both edits of opacity and size survive: one per field
            expect(a.get("floor", "opacity")).to.equal(0.5);
        });

        it("keeps a record deleted while another peer edits it, and its edit once restored", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "note", type: "annotation", fields: { title: "Old" } });
            sync(a, b);

            a.apply({ op: "delete", id: "note" });
            b.apply({ op: "set", id: "note", field: "title", value: "New" });
            sync(a, b);
            expect(a.has("note")).to.equal(false);

            a.undo();
            expect(a.record("note")).to.deep.equal({ title: "New" });
        });
    });

    describe("hierarchy and order", function() {

        it("orders children and moves them", function() {
            const store = new RecordStore("a");
            [ "one", "two", "three" ].forEach(id => store.apply({ op: "create", id, type: "step", parent: "tour" }));
            expect(store.children("tour")).to.deep.equal([ "one", "two", "three" ]);

            store.apply({ op: "reorder", id: "three", before: "one" });
            expect(store.children("tour")).to.deep.equal([ "three", "one", "two" ]);

            store.apply({ op: "reorder", id: "three", before: "two" });
            expect(store.children("tour")).to.deep.equal([ "one", "three", "two" ]);
        });

        it("keeps both of two concurrent inserts at the same place", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "first", type: "step", parent: "tour" });
            sync(a, b);

            a.apply({ op: "create", id: "fromA", type: "step", parent: "tour" });
            b.apply({ op: "create", id: "fromB", type: "step", parent: "tour" });
            sync(a, b);

            expect(a.children("tour")).to.deep.equal([ "first", "fromA", "fromB" ]);
            expect(b.children("tour")).to.deep.equal(a.children("tour"));
        });

        it("breaks a cycle made by concurrent moves the same way on every peer", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "x", type: "node", parent: null });
            a.apply({ op: "create", id: "y", type: "node", parent: null });
            sync(a, b);

            a.apply({ op: "reparent", id: "x", parent: "y" });
            b.apply({ op: "reparent", id: "y", parent: "x" });
            sync(a, b);

            for (const store of [ a, b ]) {
                expect(store.children(null)).to.have.length(1);
                const root = store.children(null)[0];
                expect(store.children(root)).to.deep.equal([ root === "x" ? "y" : "x" ]);
            }
            expect(a.children(null)).to.deep.equal(b.children(null));
        });

        it("makes keys that sort between their neighbours", function() {
            let low = "", high = "";
            for (let i = 0; i < 50; i++) {
                const key = keyBetween(low, high);
                expect(!low || key > low, `${key} > ${low}`).to.equal(true);
                expect(!high || key < high, `${key} < ${high}`).to.equal(true);
                i % 2 ? low = key : high = key;
            }
        });
    });

    describe("undo", function() {

        it("undoes and redoes a group as one step", function() {
            const store = new RecordStore("a");
            store.group(() => {
                store.apply({ op: "create", id: "model", type: "node", parent: null });
                store.apply({ op: "create", id: "note", type: "annotation", parent: "model", fields: { title: "A" } });
            });
            store.apply({ op: "set", id: "note", field: "title", value: "B" });

            store.undo();
            expect(store.get("note", "title")).to.equal("A");
            store.undo();
            expect(store.ids()).to.deep.equal([]);
            expect(store.canUndo).to.equal(false);

            store.redo();
            expect(store.children("model")).to.deep.equal([ "note" ]);
            store.redo();
            expect(store.get("note", "title")).to.equal("B");
        });

        it("undoes only this peer's edits, and keeps fields someone else changed since", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "floor", type: "floor", fields: { size: 50, opacity: 1 } }, "import");
            sync(a, b);

            a.apply([ { op: "set", id: "floor", field: "size", value: 10 }, { op: "set", id: "floor", field: "opacity", value: 0.2 } ]);
            sync(a, b);
            b.apply({ op: "set", id: "floor", field: "size", value: 99 });
            sync(a, b);

            a.undo();
            sync(a, b);
            expect(a.record("floor")).to.deep.equal({ size: 99, opacity: 1 });
            expect(b.record("floor")).to.deep.equal(a.record("floor"));
        });

        it("reverts a field written twice in one step to its value before the step", function() {
            const store = new RecordStore("a");
            store.apply({ op: "create", id: "note", type: "annotation", parent: "one" }, "import");
            store.group(() => {
                store.apply({ op: "delete", id: "note" });
                store.apply({ op: "create", id: "note", type: "annotation", parent: "two" });
            });

            store.undo();
            expect(store.has("note")).to.equal(true);
            expect(store.parent("note")).to.equal("one");
        });

        it("merges quick edits of the same fields into one step", function() {
            const store = new RecordStore("a");
            store.apply({ op: "create", id: "note", type: "annotation", fields: { title: "" } }, "import");
            [ "T", "Ti", "Tit" ].forEach(value => store.apply({ op: "set", id: "note", field: "title", value }));
            store.apply({ op: "set", id: "note", field: "lead", value: "L" });

            store.undo();
            expect(store.get("note", "title")).to.equal("Tit");
            store.undo();
            expect(store.get("note", "title")).to.equal("");
            expect(store.canUndo).to.equal(false);

            store.mergeInterval = 0;
            [ "A", "B" ].forEach(value => store.apply({ op: "set", id: "note", field: "title", value }));
            store.undo();
            expect(store.get("note", "title")).to.equal("A");
        });

        it("amends the last step with edits that follow from it", function() {
            const store = new RecordStore("a");
            store.apply({ op: "create", id: "model", type: "model", fields: { x: 0 } }, "import");
            store.apply({ op: "create", id: "note", type: "annotation", fields: { x: 1 } }, "import");
            store.apply({ op: "set", id: "model", field: "x", value: 5 });
            store.amend(() => store.apply({ op: "set", id: "note", field: "x", value: 6 }));

            store.undo();
            expect(store.get("model", "x")).to.equal(0);
            expect(store.get("note", "x")).to.equal(1);
            expect(store.canUndo).to.equal(false);
        });

        it("doesn't track imported or remote writes", function() {
            const a = new RecordStore("a"), b = new RecordStore("b");
            a.apply({ op: "create", id: "floor", type: "floor" }, "import");
            b.merge(a.getState() as IWrite[]);
            expect(a.canUndo).to.equal(false);
            expect(b.canUndo).to.equal(false);
        });
    });

    describe("history", function() {

        it("tells when undo and redo change, once a grouped edit ends", function() {
            const store = new RecordStore("a");
            const seen: boolean[][] = [];
            store.subscribeHistory(() => seen.push([ store.canUndo, store.canRedo ]));

            store.group(() => {
                store.apply({ op: "create", id: "floor", type: "floor" });
                store.apply({ op: "set", id: "floor", field: "size", value: 2 });
                expect(seen).to.deep.equal([]);
            });
            store.undo();
            store.redo();
            store.apply({ op: "set", id: "floor", field: "size", value: 3 }, "remote");
            expect(seen).to.deep.equal([ [ true, false ], [ false, true ], [ true, false ] ]);
        });

        it("forgets records and history on reset, keeping listeners", function() {
            const store = new RecordStore("a");
            let changes = 0, histories = 0;
            store.subscribe(() => changes++);
            store.subscribeHistory(() => histories++);
            store.apply({ op: "create", id: "floor", type: "floor" });
            store.reset();

            expect(store.ids()).to.deep.equal([]);
            expect(store.canUndo).to.equal(false);
            store.apply({ op: "create", id: "grid", type: "grid" });
            expect([ changes, histories ]).to.deep.equal([ 2, 3 ]);
        });
    });
});
