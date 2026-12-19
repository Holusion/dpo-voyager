import { expect } from "chai";

import CVSnapshots, { EEasingCurve } from "client/components/CVSnapshots";
import CVToursTask from "client/components/CVToursTask";
import RecordStore from "client/store/RecordStore";

import { activateTask, createStory, createDocumentData, IStory } from "../helpers/story";

describe("Snapshots in the document store", function() {

    let story: IStory;
    let machine: CVSnapshots;
    let loaded: any;
    const store = () => story.document.store;
    const saved = () => JSON.parse(JSON.stringify(story.document.deflateDocument())).setups[0].snapshots;
    const orbit = () => story.document.setup.navigation.ins.orbit;
    /** The orbit a state shows, as saved and as the machine has it. */
    const orbits = (id: string) => {
        const index = saved().targets.findIndex(target => target.endsWith("/orbit"));
        const live = machine.getTargetProperties().indexOf(orbit());
        return [ saved().states.find(state => state.id === id).values[index][1], machine.getState(id).values[live][1] ];
    };

    beforeEach(function() {
        // a document that saved a tour step's view, loaded again
        const data = createDocumentData([ { name: "Model" } ]);
        data.setups[0].tours = [ { id: "t1", titles: { EN: "One" }, steps: [ { id: "s1", titles: { EN: "1a" } } ] } ] as any;
        story = createStory(data);
        orbit().setValue([ 0, 30, 0 ]);
        story.update();
        machine = story.document.setup.snapshots;
        machine.setState({ id: "s1", values: machine.getCurrentValues(), curve: EEasingCurve.Linear, duration: 1, threshold: 0.5 });
        loaded = JSON.parse(JSON.stringify(story.document.deflateDocument()));

        story = createStory(loaded);
        machine = story.document.setup.snapshots;
        story.update();
    });

    it("loads snapshots as imported, and saves them again", function() {
        expect(store().canUndo).to.equal(false);
        expect(saved()).to.deep.equal(loaded.setups[0].snapshots);
        expect(orbits("s1")).to.deep.equal([ 30, 30 ]);
    });

    it("undoes updating a step's view", function() {
        orbit().setValue([ 0, 60, 0 ]);
        machine.ins.id.setValue("s1");
        machine.ins.store.set();
        story.update();
        expect(orbits("s1")).to.deep.equal([ 60, 60 ]);

        store().undo();
        expect(orbits("s1")).to.deep.equal([ 30, 30 ]);
        expect(store().canUndo).to.equal(false);
    });

    it("undoes a change of features: targets and the values that follow them", function() {
        const targets = machine.getTargetProperties().length;
        machine.targetFeatures["lights"] = true;
        machine.updateTargets();
        machine.commitTargets();
        expect(saved().features).to.include("lights");
        expect(saved().targets.length).to.be.greaterThan(targets);

        store().undo();
        expect(saved()).to.deep.equal(loaded.setups[0].snapshots);
        expect(machine.targetFeatures["lights"]).to.equal(false);
        expect(machine.getTargetProperties()).to.have.length(targets);
        expect(machine.getState("s1").values).to.have.length(targets);
        expect(orbits("s1")).to.deep.equal([ 30, 30 ]);
    });

    it("undoes creating a tour step and its view as one step", function() {
        const task = activateTask(story, CVToursTask);
        const tours = story.document.setup.tours;
        tours.ins.tourIndex.setValue(0);
        story.update();
        task.ins.createStep.set();
        story.update();
        const id = tours.tours[0].steps[1].id;
        expect(machine.getState(id)).to.exist;

        store().undo();
        expect(tours.tours[0].steps).to.have.length(1);
        expect(machine.getState(id)).to.equal(undefined);
        expect(store().canUndo).to.equal(false);
    });

    it("shows a view another peer changed", function() {
        const other = new RecordStore("other");
        other.merge(store().getState());
        const values = other.get("snapshot/s1", "values") as any;
        const key = Object.keys(values).find(key => key.endsWith("/orbit"));
        store().merge(other.apply({ op: "set", id: "snapshot/s1", field: "values", value: { ...values, [key]: [ 0, 90, 0 ] } }));

        expect(orbits("s1")).to.deep.equal([ 90, 90 ]);
        expect(store().canUndo).to.equal(false);
    });
});
