import { expect } from "chai";

import { createDocumentData, createStory } from "../helpers/story";

describe("CVViewer", function() {

    describe("introEnabled", function() {

        /** A story of a scene with an introduction, its viewer setup changed by `viewer`. */
        function story(viewer: any = {})
        {
            const data = createDocumentData([ { name: "Model" } ], [ { collection: { intros: { EN: "Hello" } } } ], 0);
            Object.assign(data.setups[0].viewer, viewer);
            return createStory(data);
        }

        /** The viewer's setup, as saved. */
        const saved = (s: ReturnType<typeof story>) => s.document.deflateDocument().setups[0].viewer;

        /** Captures the settings, as Story's settings task does: what's saved then. */
        function capture(s: ReturnType<typeof story>)
        {
            s.document.setup.ins.saveState.set();
            s.update();
        }

        it("shows the introduction at load by default", function() {
            const s = story();
            s.update();

            expect(s.document.setup.viewer.ins.introEnabled.value).to.equal(true);
            expect(saved(s)).to.not.have.property("introEnabled");
        });

        it("is loaded from the viewer's setup", function() {
            const s = story({ introEnabled: false });
            s.update();

            expect(s.document.setup.viewer.ins.introEnabled.value).to.equal(false);
            expect(s.document.outs.intro.value, "the introduction is still there").to.equal("Hello");
        });

        it("is saved in the viewer's setup, once captured, when false only", function() {
            const s = story();
            s.update();

            s.document.setup.viewer.ins.introEnabled.setValue(false);
            s.update();
            expect(saved(s), "not before it's captured").to.not.have.property("introEnabled");
            capture(s);
            expect(saved(s).introEnabled).to.equal(false);

            s.document.setup.viewer.ins.introEnabled.setValue(true);
            capture(s);
            expect(saved(s)).to.not.have.property("introEnabled");
        });

        it("is one of the scene's settings, under Introduction", function() {
            const s = story();
            const settings = s.document.setup.viewer.settingProperties;
            expect(settings).to.include(s.document.setup.viewer.ins.introEnabled);
            expect(s.document.setup.viewer.ins.introEnabled.path).to.equal("Introduction.Enabled");
        });

        it("survives saving and loading", function() {
            const s = story();
            s.update();
            s.document.setup.viewer.ins.introEnabled.setValue(false);
            capture(s);

            const reloaded = story(saved(s));
            reloaded.update();
            expect(reloaded.document.setup.viewer.ins.introEnabled.value).to.equal(false);
        });
    });
});
