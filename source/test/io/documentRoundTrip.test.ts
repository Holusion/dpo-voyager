import { expect } from "chai";
import { existsSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import CVImagePlane from "client/components/CVImagePlane";
import DocumentValidator from "client/io/DocumentValidator";
import { IDocument } from "client/schema/document";

import { createStory } from "../helpers/story";

/**
 * Loads documents into a story and saves them again, comparing the result with a saved copy.
 * Run with UPDATE_FIXTURES=1 to rewrite the saved copies after an intended change in what a document saves.
 */
describe("Document round trip", function() {
    const fixtures = path.resolve(__dirname, "../fixtures");
    const templates = path.resolve(__dirname, "../../client/templates");
    const validator = new DocumentValidator();

    const restore: [any, string, any][] = [];

    before(function() {
        // image planes set up their materials when rendered: there is no renderer here
        const plane = CVImagePlane.prototype as any;
        restore.push([plane, "updateShader", plane.updateShader], [plane, "updateOverlayMap", plane.updateOverlayMap]);
        plane.updateShader = plane.updateOverlayMap = function() {};
    });

    after(function() {
        restore.forEach(([target, key, value]) => target[key] = value);
    });

    /** Loads the document and saves it, as a plain JSON object */
    function loadAndSave(data: IDocument): IDocument
    {
        const story = createStory(JSON.parse(JSON.stringify(data)));
        // the application caches the setup's state once loaded, which is what gets saved
        story.document.setup.ins.saveState.set();
        story.update();
        return JSON.parse(JSON.stringify(story.document.deflateDocument()));
    }

    /** Rounds numbers to 6 significant digits: what is saved, not float noise, should matter */
    function normalize(value: any): any
    {
        if (typeof value === "number") {
            return Math.abs(value) < 1e-9 ? 0 : Number(value.toPrecision(6));
        }
        if (Array.isArray(value)) {
            return value.map(normalize);
        }
        if (value && typeof value === "object") {
            const result = {};
            Object.keys(value).forEach(key => result[key] = normalize(value[key]));
            return result;
        }
        return value;
    }

    function validate(data: IDocument)
    {
        const warn = console.warn;
        const warnings = [];
        console.warn = (...args) => warnings.push(args.join(" "));
        try {
            expect(validator.validate(data), warnings.join("\n")).to.be.true;
        }
        finally {
            console.warn = warn;
        }
    }

    const cases: { name: string, source: string, saved: string, resaved?: (data: IDocument) => void }[] = [{
        name: "a document using every feature",
        source: path.join(fixtures, "full.svx.json"),
        saved: path.join(fixtures, "full.saved.json"),
    }, {
        name: "a document leaving out every optional value",
        source: path.join(fixtures, "minimal.svx.json"),
        saved: path.join(fixtures, "minimal.saved.json"),
    }, {
        name: "the default document",
        source: path.join(templates, "default.svx.json"),
        saved: path.join(fixtures, "default.saved.json"),
        // known quirk: a collection without titles saves an empty one, which loads as an empty title
        resaved: data => data.metas[0].collection.titles = { EN: "" },
    }];

    cases.forEach(({ name, source, saved, resaved }) => describe(name, function() {
        const data: IDocument = JSON.parse(readFileSync(source, "utf8"));

        it("is valid", function() {
            validate(data);
        });

        it("saves as before", function() {
            const result = loadAndSave(data);
            if (process.env.UPDATE_FIXTURES || !existsSync(saved)) {
                writeFileSync(saved, JSON.stringify(result, null, 4) + "\n");
            }
            expect(normalize(result)).to.deep.equal(normalize(JSON.parse(readFileSync(saved, "utf8"))));
        });

        it("saves a valid document", function() {
            validate(JSON.parse(readFileSync(saved, "utf8")));
        });

        it("saves its saved copy unchanged", function() {
            const savedData = JSON.parse(readFileSync(saved, "utf8"));
            const result = loadAndSave(savedData);
            resaved?.(savedData);
            expect(normalize(result)).to.deep.equal(normalize(savedData));
        });
    }));
});
