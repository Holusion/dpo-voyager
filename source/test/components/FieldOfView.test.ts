import { expect } from "chai";
import { Box3, Vector3 } from "three";

import CameraController from "@ff/three/CameraController";
import UniversalCamera, { EProjection } from "@ff/three/UniversalCamera";

/**
 * The field of view (perspective) and the size (orthographic) span the viewport's shorter side:
 * whatever the viewport's shape, the square Capture outlines and renders thumbnails of is in view.
 * These measure what the camera shows, on screen, rather than restating the formulas.
 */

const projections = [ EProjection.Perspective, EProjection.Orthographic ];
/** wider than high, square, higher than wide, very narrow */
const viewports = [ [ 1000, 500 ], [ 600, 600 ], [ 390, 844 ], [ 300, 1000 ] ];

const fov = 52;
const size = 20;
const distance = 50;

/** A camera at (0, 0, distance), looking down -Z, in a viewport of the given size */
function createCamera(projection: EProjection, width: number, height: number)
{
    const camera = new UniversalCamera(projection);
    camera.fov = fov;
    camera.size = size;
    camera.aspect = width / height;
    camera.far = 10000;
    camera.position.set(0, 0, distance);
    camera.updateMatrixWorld(true);
    // from now on, the controller sets the matrix
    camera.matrixAutoUpdate = false;
    camera.updateProjectionMatrix();
    return camera;
}

/** Half the view's extent across the shorter side, at the pivot's distance */
function halfExtent(projection: EProjection)
{
    return projection === EProjection.Orthographic ? size / 2 : distance * Math.tan(fov * Math.PI / 360);
}

/** Pixel position of a world point in a viewport of the given size, origin at the bottom left */
function toPixels(camera: UniversalCamera, point: Vector3, width: number, height: number)
{
    const ndc = point.clone().project(camera);
    return { x: (ndc.x + 1) / 2 * width, y: (ndc.y + 1) / 2 * height };
}

describe("Field of view", function() {

    projections.forEach(projection => viewports.forEach(([ width, height ]) => {
        const label = `${EProjection[projection]}, ${width}×${height}`;

        it(`spans the viewport's shorter side (${label})`, function() {
            const camera = createCamera(projection, width, height);
            const e = halfExtent(projection);
            const shortSide = Math.min(width, height);

            // the square's corners, at the pivot's distance, are at the shorter side's ends
            const corner = toPixels(camera, new Vector3(e, e, 0), width, height);
            expect(corner.x - width / 2).to.be.closeTo(shortSide / 2, 1e-6);
            expect(corner.y - height / 2).to.be.closeTo(shortSide / 2, 1e-6);
        });

        it(`fits a box it zooms to (${label})`, function() {
            const camera = createCamera(projection, width, height);
            const controller = new CameraController(camera);
            controller.maxOffset.set(Infinity, Infinity, 100000);
            const box = new Box3(new Vector3(-30, -10, -5), new Vector3(30, 10, 5));

            controller.zoomExtents(box);
            controller.updateCamera(null, true);
            camera.updateMatrixWorld(true);

            // Zooming fits the box's middle slice: its near corners may stick out in perspective.
            const corners = [ [-30, -10], [30, -10], [-30, 10], [30, 10] ].map(([ x, y ]) => new Vector3(x, y, 0));
            const pixels = corners.map(corner => toPixels(camera, corner, width, height));
            pixels.forEach(({ x, y }) => {
                expect(x).to.be.within(0, width);
                expect(y).to.be.within(0, height);
            });
            // the box is wider than high: it spans most of the width, whatever the viewport
            const spread = Math.max(...pixels.map(p => p.x)) - Math.min(...pixels.map(p => p.x));
            expect(spread / width).to.be.above(0.75);
        });

        it(`pans with the pointer (${label})`, function() {
            const camera = createCamera(projection, width, height);
            const controller = new CameraController(camera);
            controller.offset.set(0, 0, distance);
            controller.maxOffset.set(Infinity, Infinity, 100000);
            controller.setViewportSize(width, height);
            controller.updateCamera(null, true);
            camera.updateMatrixWorld(true);

            const point = controller.pivot.clone();
            const before = toPixels(camera, point, width, height);
            controller["pan"](30, -20);
            controller.updateCamera(null, true);
            camera.updateMatrixWorld(true);
            const after = toPixels(camera, point, width, height);

            // the point under the pointer moves with it: 30 pixels right, 20 up
            expect(after.x - before.x).to.be.closeTo(30, 1e-6);
            expect(after.y - before.y).to.be.closeTo(20, 1e-6);
        });
    }));

    projections.forEach(projection => {
        it(`changes smoothly as the viewport turns from wide to high (${EProjection[projection]})`, function() {
            // At a square viewport, the shorter side is either: the view is the same on both sides of it.
            const wide = createCamera(projection, 1001, 1000).projectionMatrix.elements;
            const high = createCamera(projection, 1000, 1001).projectionMatrix.elements;
            const square = createCamera(projection, 1000, 1000).projectionMatrix.elements;
            square.forEach((value, i) => {
                expect(wide[i]).to.be.closeTo(value, 2e-3 * Math.max(1, Math.abs(value)));
                expect(high[i]).to.be.closeTo(value, 2e-3 * Math.max(1, Math.abs(value)));
            });
        });

        it(`renders the same square view whatever the viewport (${EProjection[projection]})`, function() {
            // A thumbnail renders at 1:1: it shows what the square shows in any viewport.
            const e = halfExtent(projection);
            const point = new Vector3(e * 0.5, -e * 0.25, 0);
            const inSquare = (width: number, height: number) => {
                const camera = createCamera(projection, width, height);
                const { x, y } = toPixels(camera, point, width, height);
                const shortSide = Math.min(width, height);
                return [ (x - width / 2) / shortSide, (y - height / 2) / shortSide ];
            };
            const thumbnail = inSquare(640, 640);
            viewports.forEach(([ width, height ]) => {
                inSquare(width, height).forEach((value, i) => expect(value).to.be.closeTo(thumbnail[i], 1e-9));
            });
        });
    });
});
