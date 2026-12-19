import { expect } from "chai";

import { createStory, createDocumentData } from "../helpers/story";

/** A document whose setup sets every field of the features the document store holds. */
function documentWithSetup()
{
    const data = createDocumentData([ { name: "Model" } ]);
    Object.assign(data.setups[0], {
        floor: { visible: true, position: [ 0, -10, 0 ], size: 30, color: [ 1, 0, 0 ], opacity: 0.25, receiveShadow: true, autoSize: false },
        grid: { visible: true, color: [ 0, 1, 0 ], opacity: 0.5 },
        background: { style: "LinearGradient", color0: [ 0, 0, 1 ], color1: [ 1, 1, 0 ] },
        tape: { enabled: true, markerStyle: "Ring", startPosition: [ 1, 2, 3 ], startDirection: [ 0, 1, 0 ], endPosition: [ 4, 5, 6 ], endDirection: [ 0, 0, 1 ] },
        slicer: { enabled: true, axis: "Y", position: 0.25, inverted: true, color: [ 0.5, 0.5, 0.5 ] },
        interface: { visible: false, logo: false, menu: true, tools: false },
        reader: { enabled: true, position: "Right" },
        viewer: { shader: "Clay", exposure: 1.5, toneMapping: true, gamma: 2.2, isWallMountAR: true, arScale: 2,
            annotationsVisible: true, introEnabled: false, activeTags: "a", sortedTags: "a, b", radioTags: true },
        navigation: { enabled: false, autoZoom: false, autoRotation: true, autoRotationSpeed: 5, lightsFollowCamera: false, type: "Orbit",
            orbit: { orbit: [ -10, 20, 0 ], offset: [ 0, 0, 50 ], pivot: [ 1, 2, 3 ],
                minOrbit: [ -45, null, null ], maxOrbit: [ 45, null, null ], minOffset: [ null, null, 1 ], maxOffset: [ null, null, 200 ] } },
        environment: { index: 1, visible: false, rotation: [ 0, 90, 0 ] },
        derivatives: { enabled: false },
        language: { language: "FR" },
    });
    return data;
}

const features = [ "floor", "grid", "background", "tape", "slicer",
    "interface", "reader", "viewer", "navigation", "environment", "derivatives", "language" ];
/** As CVStoryApplication writes it: numbers to 7 decimals. */
const copy = (data: any) => JSON.parse(JSON.stringify(data, (key, value) =>
    typeof value === "number" ? parseFloat(value.toFixed(7)) : value));
/** Loads a document and saves it, as a file. Loading changes the data it is given. */
const save = (data: any) => copy(createStory(copy(data)).document.deflateDocument());
const pick = (setup: any) => Object.fromEntries(features.map(name => [ name, setup[name] ]));

describe("Document round trip", function() {

    it("saves the setup features it loaded", function() {
        const data = documentWithSetup();
        const saved = save(data);

        expect(pick(saved.setups[0])).to.deep.equal(pick(data.setups[0]));
    });

    it("saves what it loads, again and again", function() {
        // The first save adds what loading derived: the camera's near and far planes (autoNearFar)
        // and empty meta titles. Every save after it must change nothing.
        const twice = save(save(documentWithSetup()));

        expect(save(twice)).to.deep.equal(twice);
    });
});
