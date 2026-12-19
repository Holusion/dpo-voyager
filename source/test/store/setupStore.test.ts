import { expect } from "chai";

import RecordStore from "client/store/RecordStore";

import { createStory, createDocumentData, IStory } from "../helpers/story";

describe("Setup in the document store", function() {

    let story: IStory;
    const floor = () => story.document.setup.floor;
    const savedFloor = () => JSON.parse(JSON.stringify(story.document.deflateDocument())).setups[0].floor;
    /** Saves the scene state, as Capture's "Save" does. */
    const commit = () => story.document.setup.cacheSetupState();

    beforeEach(function() {
        story = createStory(createDocumentData([ { name: "Model" } ]));
    });

    it("loads the setup into the store, as imported: nothing to undo", function() {
        expect(story.document.store.get("setup/floor", "color")).to.deep.equal([ 0.6, 0.75, 0.8 ]);
        expect(story.document.store.canUndo).to.equal(false);
    });

    it("saves an edit to the document once the scene state is saved", function() {
        floor().ins.color.setValue([ 1, 0, 0 ]);
        expect(savedFloor().color).to.deep.equal([ 0.6, 0.75, 0.8 ]);

        commit();
        expect(savedFloor().color).to.deep.equal([ 1, 0, 0 ]);
    });

    it("undoes a saved scene state as one step, in the document and on screen", function() {
        floor().ins.color.setValue([ 1, 0, 0 ]);
        floor().ins.opacity.setValue(0.1);
        story.document.setup.grid.ins.visible.setValue(true);
        commit();

        story.document.store.undo();
        expect(savedFloor().color).to.deep.equal([ 0.6, 0.75, 0.8 ]);
        expect(savedFloor().opacity).to.equal(0.5);
        expect(floor().ins.color.value).to.deep.equal([ 0.6, 0.75, 0.8 ]);
        expect(story.document.setup.grid.ins.visible.value).to.equal(false);
        expect(story.document.store.canUndo).to.equal(false);

        story.document.store.redo();
        expect(floor().ins.opacity.value).to.equal(0.1);
        expect(savedFloor().opacity).to.equal(0.1);
    });

    it("saves the viewer's state after load without making it undoable", function() {
        floor().ins.visible.setValue(true);
        story.document.setup.ins.saveState.set();
        story.update();
        expect(savedFloor().visible).to.equal(true);
        expect(story.document.store.canUndo).to.equal(false);
    });

    it("stores enums by name", function() {
        story.document.setup.background.ins.style.setValue(1);
        commit();
        expect(story.document.store.get("setup/background", "style")).to.equal("LinearGradient");
    });

    it("shows and saves an edit made by another peer", function() {
        const other = new RecordStore("other");
        other.merge(story.document.store.getState());
        other.apply({ op: "set", id: "setup/floor", field: "visible", value: true });

        story.document.store.merge(other.getState());
        expect(floor().ins.visible.value).to.equal(true);
        expect(savedFloor().visible).to.equal(true);
        expect(story.document.store.canUndo).to.equal(false);
    });

    it("restores the saved state over unsaved edits", function() {
        floor().ins.radius.setValue(10);
        story.document.setup.ins.restoreState.set();
        story.update();
        expect(floor().ins.radius.value).to.equal(50);
    });
});
