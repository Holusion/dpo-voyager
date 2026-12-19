import { expect } from "chai";

import CVTours from "client/components/CVTours";
import CVToursTask from "client/components/CVToursTask";
import { EEasingCurve } from "client/components/CVSnapshots";

import { activateTask, createStory, createDocumentData, forgetHistory, IStory } from "../helpers/story";

describe("Tours in the document store", function() {

    let story: IStory;
    let tours: CVTours;
    let task: CVToursTask;
    const store = () => story.document.store;
    /** The saved tours, as titles of tours and their steps. */
    const saved = () => (JSON.parse(JSON.stringify(story.document.deflateDocument())).setups[0].tours || [])
        .map(tour => [ tour.titles.EN, ...tour.steps.map(step => step.titles.EN) ]);
    const shown = () => tours.tours.map(tour => [ tour.titles.EN, ...tour.steps.map(step => step.titles.EN) ]);
    const select = (tourIndex: number, stepIndex = 0) => {
        tours.ins.tourIndex.setValue(tourIndex);
        tours.ins.stepIndex.setValue(stepIndex);
        story.update();
    };

    beforeEach(function() {
        const data = createDocumentData([ { name: "Model" } ]);
        data.setups[0].tours = [
            { id: "t1", titles: { EN: "One" }, steps: [ { id: "s1", titles: { EN: "1a" } }, { id: "s2", titles: { EN: "1b" } } ] },
            { id: "t2", titles: { EN: "Two" }, steps: [] },
        ] as any;
        story = createStory(data);
        tours = story.document.setup.tours;
        task = activateTask(story, CVToursTask);
        const machine = story.document.setup.snapshots;
        [ "s1", "s2" ].forEach(id => machine.setState({ id, values: machine.getCurrentValues(), curve: EEasingCurve.Linear, duration: 1, threshold: 0.5 }));
        forgetHistory(story);
    });

    it("loads tours into the store, as imported, and saves them from it", function() {
        expect(store().children(CVTours.recordId)).to.deep.equal([ "t1", "t2" ]);
        expect(store().children("t1")).to.deep.equal([ "s1", "s2" ]);
        expect(store().canUndo).to.equal(false);
        expect(saved()).to.deep.equal([ [ "One", "1a", "1b" ], [ "Two" ] ]);
    });

    it("undoes and redoes creating a tour", function() {
        select(0);
        task.ins.createTour.set();
        story.update();
        expect(shown().map(tour => tour[0])).to.have.ordered.members([ "One", shown()[1][0], "Two" ]);
        expect(shown()[1][0]).to.match(/^New Tour #/);
        expect(tours.outs.tourIndex.value).to.equal(1);

        store().undo();
        expect(saved()).to.deep.equal([ [ "One", "1a", "1b" ], [ "Two" ] ]);
        store().redo();
        expect(saved()).to.have.length(3);
        expect(saved()[2]).to.deep.equal([ "Two" ]);
    });

    it("undoes editing a tour's title, typed as one step", function() {
        select(1);
        [ "T", "Tw", "Twa" ].forEach(title => {
            task.ins.tourTitle.setValue(title);
            story.update();
        });
        expect(saved()[1]).to.deep.equal([ "Twa" ]);
        expect(tours.outs.tourTitle.value).to.equal("Twa");

        store().undo();
        story.update();
        expect(saved()[1]).to.deep.equal([ "Two" ]);
        expect(tours.outs.tourTitle.value).to.equal("Two");
        expect(store().canUndo).to.equal(false);
    });

    it("undoes deleting a step, which keeps its snapshot", function() {
        select(0, 0);
        task.ins.deleteStep.set();
        story.update();
        expect(saved()[0]).to.deep.equal([ "One", "1b" ]);

        store().undo();
        expect(saved()[0]).to.deep.equal([ "One", "1a", "1b" ]);
        expect(story.document.setup.snapshots.getState("s1")).to.exist;
    });

    it("undoes moving a step and a tour", function() {
        select(0, 0);
        task.ins.moveStepDown.set();
        story.update();
        expect(saved()[0]).to.deep.equal([ "One", "1b", "1a" ]);
        expect(tours.outs.stepIndex.value).to.equal(1);

        task.ins.moveTourDown.set();
        story.update();
        expect(saved().map(tour => tour[0])).to.deep.equal([ "Two", "One" ]);

        store().undo();
        expect(saved().map(tour => tour[0])).to.deep.equal([ "One", "Two" ]);
        store().undo();
        expect(saved()[0]).to.deep.equal([ "One", "1a", "1b" ]);
    });

    it("shows tours another peer adds", function() {
        store().apply([
            { op: "create", id: "t3", type: "tour", parent: CVTours.recordId, fields: { titles: { EN: "Three" } } },
            { op: "create", id: "s3", type: "tourstep", parent: "t3", fields: { titles: { EN: "3a" } } },
        ], "remote");
        expect(shown()[2]).to.deep.equal([ "Three", "3a" ]);
        expect(tours.outs.count.value).to.equal(3);
    });

    it("moves single-language titles into their dictionaries on load, so reading them is no edit", function() {
        const data = createDocumentData([ { name: "Model" } ]);
        data.setups[0].tours = [ { title: "Old", steps: [ { id: "s1", title: "Step" } ] } ] as any;
        story = createStory(data);
        tours = story.document.setup.tours;
        expect(saved()).to.deep.equal([ [ "Old", "Step" ] ]);

        tours.ins.tourIndex.setValue(0);
        story.update();
        expect(tours.title).to.equal("Old");
        expect(tours.stepTitle).to.equal("Step");
        expect(store().canUndo).to.equal(false);
    });

    it("clears tours when a document without any opens", function() {
        story.document.openDocument(createDocumentData([ { name: "Other" } ]));
        expect(tours.tours).to.deep.equal([]);
        expect(tours.outs.count.value).to.equal(0);
    });
});
