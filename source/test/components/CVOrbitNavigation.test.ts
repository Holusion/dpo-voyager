import { expect } from "chai";

// loaded first: Capture can't be imported on its own (circular imports)
import { activateTask, createDocumentData, createStory, IStory } from "../helpers/story";

import CVCaptureTask from "client/components/CVCaptureTask";
import CVStoryApplication from "client/components/CVStoryApplication";
import { IDocument } from "client/schema/document";

/** A model 20 units wide, 40 units along x */
function sceneData(): IDocument
{
    // a thumbnail, which Capture would otherwise take
    const metas = [ { images: [ { uri: "thumb.jpg", quality: "Thumb", usage: "Render" } ] } ];
    const data = createDocumentData([ { name: "Model", translation: [40, 0, 0] } ], metas, 0);
    data.models[0].boundingBox = { min: [-10, -10, -10], max: [10, 10, 10] };
    return data;
}

function load(data: IDocument): IStory
{
    const story = createStory(data);
    story.update();
    story.update();
    return story;
}

describe("CVOrbitNavigation", function() {

    describe("a scene without a saved camera", function() {
        let story: IStory;
        const navigation = () => story.document.setup.navigation;
        const savedNavigation = () => story.document.deflateDocument().setups[0].navigation;

        beforeEach(function() {
            story = load(sceneData());
        });

        it("is zoomed to its extents", function() {
            expect(navigation().autoZoom).to.be.true;
            expect(navigation().ins.pivot.value).to.deep.equal([40, 0, 0]);
        });

        it("keeps its orbit, but saves no camera position", function() {
            story.document.setup.cacheSetupState();

            const orbit = savedNavigation().orbit;
            expect(orbit.orbit).to.deep.equal([-24, -26, 0]);
            expect(orbit).to.not.have.property("offset");
            expect(orbit).to.not.have.property("pivot");
            expect(savedNavigation()).to.not.have.property("autoZoom");
        });

        it("is zoomed to its extents again when reset", function() {
            story.document.setup.cacheSetupState();
            navigation().ins.pivot.setValue([1, 2, 3]);
            story.update();

            story.document.setup.resetViewer();
            story.update();
            story.update();

            expect(navigation().ins.pivot.value).to.deep.equal([40, 0, 0]);
        });

        it("saves its camera once Capture saved the scene state", async function() {
            let saved: IDocument = null;
            story.system.getMainComponent(CVStoryApplication).saveDocument = async () => {
                saved = story.document.deflateDocument();
            };
            const task = activateTask(story, CVCaptureTask);
            navigation().ins.offset.setValue([1, 2, 300]);
            story.update();

            task.ins.saveSceneState.set();
            story.update();
            await new Promise(resolve => setTimeout(resolve, 0));

            expect(navigation().autoZoom).to.be.false;
            expect(saved.setups[0].navigation.orbit.offset).to.deep.equal([1, 2, 300]);
            expect(saved.setups[0].navigation.orbit.pivot).to.deep.equal([40, 0, 0]);
        });

        it("saves its camera once it is set", function() {
            navigation().ins.offset.setValue([1, 2, 300]);
            story.update();

            navigation().autoZoom = false;
            story.document.setup.cacheSetupState();

            expect(savedNavigation().orbit.offset).to.deep.equal([1, 2, 300]);
            expect(savedNavigation().orbit.pivot).to.deep.equal([40, 0, 0]);
        });
    });

    describe("a scene with a saved camera", function() {
        let story: IStory;
        const navigation = () => story.document.setup.navigation;

        beforeEach(function() {
            const data = sceneData();
            Object.assign(data.setups[0].navigation.orbit, { orbit: [10, 20, 0], offset: [1, 2, 300], pivot: [5, 6, 7] });
            // as every scene used to save it
            data.setups[0].navigation["autoZoom"] = true;
            story = load(data);
        });

        it("is shown from its camera", function() {
            expect(navigation().autoZoom).to.be.false;
            expect(navigation().ins.orbit.value).to.deep.equal([10, 20, 0]);
            expect(navigation().ins.offset.value).to.deep.equal([1, 2, 300]);
            expect(navigation().ins.pivot.value).to.deep.equal([5, 6, 7]);
        });

        it("saves its camera", function() {
            story.document.setup.cacheSetupState();
            const orbit = story.document.deflateDocument().setups[0].navigation.orbit;
            expect(orbit.offset).to.deep.equal([1, 2, 300]);
            expect(orbit.pivot).to.deep.equal([5, 6, 7]);
        });
    });
});
