import { expect } from "chai";

import TaskBar from "client/ui/story/TaskBar";
import CVAnnotationView from "client/components/CVAnnotationView";

import { createStory, createDocumentData, IStory } from "../helpers/story";

describe("TaskBar undo and redo", function() {

    let story: IStory, bar: TaskBar;

    const button = (title: string) => bar.querySelector(`ff-button[title="${title}"]`) as HTMLElement & { disabled: boolean };
    const annotation = () => story.document.innerComponents.getArray(CVAnnotationView)
        .find(view => view.getAnnotationById("a1")).getAnnotationById("a1");
    const key = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, ...init }));

    beforeEach(async function() {
        story = createStory(createDocumentData([ { name: "Model", annotations: [
            { id: "a1", titles: { EN: "First" }, position: [ 0, 0, 0 ], direction: [ 0, 1, 0 ] },
        ] } ]));
        bar = new TaskBar(story.system);
        document.body.append(bar);
        await bar.updateComplete;
    });

    afterEach(function() {
        bar.remove();
    });

    it("enables Undo and Redo as the store's history allows", async function() {
        expect(button("Undo").disabled).to.equal(true);
        expect(button("Redo").disabled).to.equal(true);

        annotation().title = "Renamed";
        await bar.updateComplete;
        expect(button("Undo").disabled).to.equal(false);

        button("Undo").click();
        await bar.updateComplete;
        expect(annotation().data.titles.EN).to.equal("First");
        expect(button("Undo").disabled).to.equal(true);
        expect(button("Redo").disabled).to.equal(false);

        button("Redo").click();
        expect(annotation().data.titles.EN).to.equal("Renamed");
    });

    it("undoes with Ctrl+Z and redoes with Ctrl+Shift+Z or Ctrl+Y, except in a text field", function() {
        annotation().title = "Renamed";

        key({ key: "z" });
        expect(annotation().data.titles.EN).to.equal("First");
        key({ key: "Z", shiftKey: true });
        expect(annotation().data.titles.EN).to.equal("Renamed");
        key({ key: "z" });
        key({ key: "y" });
        expect(annotation().data.titles.EN).to.equal("Renamed");

        const input = document.createElement("input");
        document.body.append(input);
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, composed: true }));
        input.remove();
        expect(annotation().data.titles.EN).to.equal("Renamed");
    });

    it("disables Undo when another document opens", async function() {
        annotation().title = "Renamed";
        story.document.openDocument(createDocumentData([ { name: "Other" } ]));
        await bar.updateComplete;
        expect(button("Undo").disabled).to.equal(true);
    });
});
