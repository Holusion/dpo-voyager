import { expect } from "chai";

import CVDirectionalLight from "client/components/lights/CVDirectionalLight";
import CVCamera from "client/components/CVCamera";
import CVNode from "client/components/CVNode";
import { EEasingCurve } from "client/components/CVSnapshots";
import DocumentRecord, { asRuntime } from "client/store/DocumentRecord";

import { createStory, createDocumentData, IStory } from "../helpers/story";

describe("Scene components in the document store", function() {

    let story: IStory;
    const store = () => story.document.store;
    const saved = () => JSON.parse(JSON.stringify(story.document.deflateDocument()));
    const light = () => story.document.innerComponents.getArray(CVDirectionalLight)[0];
    const camera = () => story.document.innerComponents.getArray(CVCamera)[0];
    const lightTransform = () => light().getComponent(CVNode);

    beforeEach(function() {
        story = createStory(createDocumentData([ { name: "Model" } ]));
    });

    it("loads lights, cameras and transforms as imported: nothing to undo", function() {
        expect(DocumentRecord.of(light())).to.exist;
        expect(DocumentRecord.of(camera())).to.exist;
        expect(store().record(lightTransform().id)).to.have.property("rotation");
        story.update();
        expect(store().canUndo).to.equal(false);
    });

    it("undoes a light edit, in the saved document and on screen", function() {
        light().ins.intensity.setValue(2);
        expect(saved().lights[0].intensity).to.equal(2);

        store().undo();
        expect(saved().lights[0].intensity).to.equal(0.01);
        expect(light().ins.intensity.value).to.equal(0.01);
        expect(saved().lights[0].type).to.equal("directional");
    });

    it("undoes moving a node", function() {
        const position = lightTransform().ins.position;
        position.setValue([ 1, 2, 3 ]);
        expect(saved().nodes.find(node => node.light === 0).translation).to.deep.equal([ 1, 2, 3 ]);

        store().undo();
        expect(position.value).to.deep.equal([ 0, 0, 2 ]);
    });

    it("undoes a camera edit", function() {
        camera().ins.fov.setValue(30);
        expect(saved().cameras[0].perspective.yfov).to.equal(30);
        store().undo();
        expect(camera().ins.fov.value).to.equal(52);
    });

    it("saves the document, not what a tour shows", function() {
        const machine = story.document.setup.snapshots;
        machine.addTargetProperty(light().ins.intensity);
        const values = machine.getCurrentValues();
        values[values.length - 1] = 5;
        machine.setState({ id: "step", values, curve: EEasingCurve.Linear, duration: 1, threshold: 0.5 });
        machine.ins.id.setValue("step");
        machine.ins.recall.set();
        story.update();

        expect(light().ins.intensity.value).to.equal(5);
        expect(saved().lights[0].intensity).to.equal(0.01);
        expect(store().canUndo).to.equal(false);

        story.document.root.scene.restoreSavedState();
        expect(light().ins.intensity.value).to.equal(0.01);
    });

    it("leaves out changes made as runtime", function() {
        asRuntime(() => light().ins.intensity.setValue(3));
        expect(saved().lights[0].intensity).to.equal(0.01);
    });

    it("shows a light edit made by another peer", function() {
        store().apply({ op: "set", id: light().id, field: "intensity", value: 4 }, "remote");
        expect(light().ins.intensity.value).to.equal(4);
    });
});
