import { expect } from "chai";

import CVDirectionalLight from "client/components/lights/CVDirectionalLight";
import CVCamera from "client/components/CVCamera";
import CVNode from "client/components/CVNode";
import CVModel2 from "client/components/CVModel2";
import { EEasingCurve } from "client/components/CVSnapshots";
import DocumentRecord, { asRuntime } from "client/store/DocumentRecord";

import { createStory, createDocumentData, forgetHistory, IStory } from "../helpers/story";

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
        forgetHistory(story);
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

    it("undoes a model edit, rotation and material included, as one step", function() {
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        store().group(() => {
            model.ins.rotation.setValue([ 0, 90, 0 ]);
            model.ins.override.setValue(true);
            model.ins.opacity.setValue(0.5);
        });
        const edited = saved().models[0];
        expect(edited.material.opacity).to.equal(0.5);
        expect(edited.rotation[1]).to.be.closeTo(Math.SQRT1_2, 1e-6);

        store().undo();
        expect(saved().models[0]).to.not.have.property("material");
        expect(saved().models[0]).to.not.have.property("rotation");
        expect(model.ins.override.value).to.equal(false);
        expect(model.ins.rotation.value).to.deep.equal([ 0, 0, 0 ]);
    });

    it("moves annotations with their model, and back on undo, in one step", function() {
        story = createStory(createDocumentData([ { name: "Model", annotations: [
            { id: "a1", position: [ 0, 1, 0 ], direction: [ 0, 1, 0 ] } as any,
        ] } ]));
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        story.update();
        model.ins.position.setValue([ 10, 0, 0 ]);
        story.update();
        expect(saved().models[0].annotations[0].position).to.deep.equal([ 10, 1, 0 ]);

        store().undo();
        story.update();
        expect(saved().models[0].translation).to.equal(undefined);
        expect(saved().models[0].annotations[0].position).to.deep.equal([ 0, 1, 0 ]);
        expect(store().canUndo).to.equal(false);

        store().redo();
        story.update();
        expect(saved().models[0].annotations[0].position).to.deep.equal([ 10, 1, 0 ]);
        expect(store().canRedo).to.equal(false);
    });

    it("shows a light edit made by another peer", function() {
        store().apply({ op: "set", id: light().id, field: "intensity", value: 4 }, "remote");
        expect(light().ins.intensity.value).to.equal(4);
    });
});
