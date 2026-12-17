import { expect } from "chai";
import { BoxGeometry, Mesh } from "three";

import CVModel2 from "client/components/CVModel2";

import { createDocumentData, createStory } from "../helpers/story";

/** A story of one model: a cube of the given size, centered on the given point. */
function cubeStory(size: number, center: number[])
{
    const story = createStory(createDocumentData([ { name: "Cube" } ]));
    const model = story.document.innerComponents.getArray(CVModel2)[0];
    const cube = new Mesh(new BoxGeometry(size, size, size));
    cube.position.fromArray(center);
    model.object3D.add(cube);
    model.outs.updated.set();
    story.update();
    story.update();
    return { story, model, cube };
}

/** Replaces the cube's geometry or moves it, as loading or dragging a model does. */
function changeCube(fixture: ReturnType<typeof cubeStory>, change: (cube: Mesh) => void)
{
    change(fixture.cube);
    fixture.cube.updateMatrix();
    fixture.model.outs.updated.set();
    fixture.story.update();
    fixture.story.update();
}

describe("CVGrid", function() {

    describe("size", function() {

        it("is larger than a model at the center of the scene", function() {
            const { story } = cubeStory(1, [ 0, 0, 0 ]);
            expect(story.document.setup.grid.outs.size.value).to.equal(2);
        });

        it("reaches a model away from the center of the scene", function() {
            const { story } = cubeStory(1, [ 10, 0, -4 ]);

            const half = story.document.setup.grid.outs.size.value / 2;
            const box = story.document.root.scene.outs.boundingBox.value;
            expect(half, "on x").to.be.at.least(Math.max(-box.min.x, box.max.x));
            expect(half, "on z").to.be.at.least(Math.max(-box.min.z, box.max.z));
        });
    });

    describe("step", function() {

        it("stays as a model moves away, the grid growing by steps to reach it", function() {
            const fixture = cubeStory(1, [ 0, 0, 0 ]);
            const grid = fixture.story.document.setup.grid;
            expect(grid.outs.step.value).to.equal(1);

            changeCube(fixture, cube => cube.position.set(37.5, 0, 0));
            expect(grid.outs.step.value, "step").to.equal(1);
            expect(grid.outs.size.value / 2, "reach").to.be.at.least(38);
            expect(grid.outs.size.value % grid.outs.step.value, "whole steps").to.equal(0);
        });

        it("changes for a model of a much different size", function() {
            const fixture = cubeStory(1, [ 0, 0, 0 ]);
            const grid = fixture.story.document.setup.grid;

            changeCube(fixture, cube => cube.geometry = new BoxGeometry(100, 100, 100));
            expect(grid.outs.step.value).to.equal(100);
        });
    });
});
