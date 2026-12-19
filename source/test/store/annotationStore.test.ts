import { expect } from "chai";

import RecordStore from "client/store/RecordStore";
import Annotation from "client/models/Annotation";
import CVAnnotationView from "client/components/CVAnnotationView";
import CVStoryApplication from "client/components/CVStoryApplication";

import { createStory, createDocumentData, IStory } from "../helpers/story";

const note = (id: string, title: string) => ({ id, titles: { EN: title }, position: [ 0, 0, 0 ], direction: [ 0, 1, 0 ] });

describe("Annotations in the document store", function() {

    let story: IStory;
    const views = () => story.document.innerComponents.getArray(CVAnnotationView).filter(view => view.getComponent("CVModel2", true));
    const store = () => story.document.store;
    /** The annotations saved for each model, by title. */
    const saved = () => JSON.parse(JSON.stringify(story.document.deflateDocument())).models
        .map(model => (model.annotations || []).map(annotation => annotation.titles.EN));
    const shown = () => views().map(view => view.getAnnotations().map(annotation => annotation.data.titles.EN));

    beforeEach(function() {
        story = createStory(createDocumentData([
            { name: "One", annotations: [ note("a1", "First"), note("a2", "Second") ] },
            { name: "Two" },
        ]));
    });

    it("loads annotations into the store, as imported, and saves them from it", function() {
        expect(store().ids("annotation")).to.have.members([ "a1", "a2" ]);
        expect(store().canUndo).to.equal(false);
        expect(saved()).to.deep.equal([ [ "First", "Second" ], [] ]);
    });

    it("undoes an edit, in the saved document and on screen", function() {
        const annotation = views()[0].getAnnotationById("a1");
        annotation.title = "Renamed";
        expect(saved()[0]).to.deep.equal([ "Renamed", "Second" ]);

        store().undo();
        expect(saved()[0]).to.deep.equal([ "First", "Second" ]);
        expect(annotation.data.titles.EN).to.equal("First");
    });

    it("redoes an edit of an annotation saved with a single-language title", function() {
        story = createStory(createDocumentData([
            { name: "One", annotations: [ { id: "a1", title: "Old", position: [ 0, 0, 0 ], direction: [ 0, 1, 0 ] } as any ] },
        ]));
        const annotation = views()[0].getAnnotationById("a1");
        annotation.title = "New";

        store().undo();
        // the editor reads the title, and the annotation reports an update: neither is an edit
        expect(annotation.title).to.equal("Old");
        annotation.update();
        expect(story.document.store.canRedo).to.equal(true);
        store().redo();
        expect(annotation.title).to.equal("New");
    });

    it("undoes typing as one step", function() {
        const annotation = views()[0].getAnnotationById("a1");
        [ "F", "Fi", "Fir" ].forEach(title => annotation.title = title);

        store().undo();
        expect(annotation.data.titles.EN).to.equal("First");
        expect(store().canUndo).to.equal(false);
    });

    it("undoes and redoes adding an annotation", function() {
        views()[1].addAnnotation(new Annotation(note("a3", "Third")));
        expect(saved()).to.deep.equal([ [ "First", "Second" ], [ "Third" ] ]);

        store().undo();
        expect(saved()[1]).to.deep.equal([]);
        expect(shown()[1]).to.deep.equal([]);

        store().redo();
        expect(saved()[1]).to.deep.equal([ "Third" ]);
        expect(shown()[1]).to.deep.equal([ "Third" ]);
    });

    it("undoes removing an annotation, with its fields", function() {
        const [ one ] = views();
        one.removeAnnotation(one.getAnnotationById("a2"));
        expect(saved()[0]).to.deep.equal([ "First" ]);

        store().undo();
        expect(saved()[0]).to.deep.equal([ "First", "Second" ]);
        expect(one.getAnnotationById("a2").data.position).to.deep.equal([ 0, 0, 0 ]);
    });

    it("undoes moving an annotation to another model as one step", function() {
        const [ one, two ] = views();
        const annotation = one.getAnnotationById("a1");
        store().group(() => {
            one.removeAnnotation(annotation);
            two.addAnnotation(annotation);
        });
        expect(saved()).to.deep.equal([ [ "Second" ], [ "First" ] ]);

        store().undo();
        expect(saved()).to.deep.equal([ [ "First", "Second" ], [] ]);
        expect(shown()).to.deep.equal([ [ "Second", "First" ], [] ]);
    });

    it("shows an annotation another peer adds", function() {
        const other = new RecordStore("other");
        other.merge(store().getState());
        const { parent } = other.record("a1");
        other.apply({ op: "create", id: "b1", type: "annotation", parent: parent as string, fields: note("b1", "From afar") });

        store().merge(other.getState());
        expect(shown()[0]).to.deep.equal([ "First", "Second", "From afar" ]);
        expect(saved()[0]).to.deep.equal([ "First", "Second", "From afar" ]);
    });

    it("undoes and redoes from Story's commands", function() {
        views()[0].getAnnotationById("a1").title = "Renamed";
        const app = story.system.getMainComponent(CVStoryApplication);

        app.ins.undo.set();
        story.update();
        expect(saved()[0][0]).to.equal("First");

        app.ins.redo.set();
        story.update();
        expect(saved()[0][0]).to.equal("Renamed");
    });
});
