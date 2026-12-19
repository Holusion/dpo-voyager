import { expect } from "chai";

import RecordStore from "client/store/RecordStore";
import Article from "client/models/Article";

import { createStory, createDocumentData, IStory } from "../helpers/story";

const sceneMeta = () => ({
    collection: { titles: { EN: "Scene" } },
    articles: [ { id: "art1", uris: { EN: "one.html" }, titles: { EN: "One" }, leads: { EN: "" }, tags: [] } ],
    leadArticle: 0,
    audio: [ { id: "clip1", name: "Clip", uris: {}, captionUris: {} } ],
    actions: [ { id: "act1", name: "Play", type: "PlayAnimation", trigger: "OnClick", style: "Single", speed: 1, animation: "spin", enabled: true } ],
});

describe("Metas in the document store", function() {

    let story: IStory;
    const store = () => story.document.store;
    const meta = () => story.document.root.meta;
    const saved = () => JSON.parse(JSON.stringify(story.document.deflateDocument())).metas[0];

    beforeEach(function() {
        story = createStory(createDocumentData([ { name: "Model" } ], [ sceneMeta() ], 0));
        story.update();
    });

    it("loads metas as imported, and saves them from the store", function() {
        expect(store().canUndo).to.equal(false);
        const { articles: [ { tags, ...article } ], audio: [ clip ], ...rest } = sceneMeta();
        expect(saved()).to.deep.equal({ ...rest, articles: [ article ], audio: [ { ...clip, durations: {} } ] });
    });

    it("undoes adding an article, and its edits", function() {
        meta().articles.append(new Article({ id: "art2", titles: { EN: "Two" } } as any));
        meta().articles.getAt(1).data.uris.EN = "two.html";
        meta().articles.getAt(1).update();
        expect(saved().articles.map(article => article.uris.EN)).to.deep.equal([ "one.html", "two.html" ]);

        store().undo();
        expect(saved().articles).to.have.length(1);
        expect(meta().articles.length).to.equal(1);
        expect(meta().leadArticle.id).to.equal("art1");
    });

    it("undoes an action edited in place", function() {
        meta().actions.get("act1").name = "Spin";
        meta().commit();
        expect(saved().actions[0].name).to.equal("Spin");

        store().undo();
        expect(saved().actions[0].name).to.equal("Play");
        expect(meta().actions.get("act1").name).to.equal("Play");
    });

    it("undoes adding an audio clip, in the audio manager too", function() {
        const audio = story.document.setup.audio;
        audio.addAudioClip({ id: "clip2", name: "Other", uris: {}, captionUris: {}, durations: {} } as any);
        expect(saved().audio).to.have.length(2);

        store().undo();
        expect(saved().audio).to.have.length(1);
        expect(audio.getAudioList().map(clip => clip.id)).to.deep.equal([ "clip1" ]);
    });

    it("undoes editing the scene title", function() {
        story.document.ins.title.setValue("Renamed");
        story.update();
        expect(saved().collection.titles.EN).to.equal("Renamed");

        store().undo();
        story.update();
        expect(saved().collection.titles.EN).to.equal("Scene");
        expect(story.document.ins.title.value).to.equal("Scene");
    });

    it("shows an article added by another peer", function() {
        const other = new RecordStore("other");
        other.merge(store().getState());
        const articles = [ ...other.get(meta().id, "articles") as any[], new Article({ id: "art3", uris: { EN: "three.html" }, titles: { EN: "Three" } } as any).toJSON() ];
        store().merge(other.apply({ op: "set", id: meta().id, field: "articles", value: articles }));

        expect(meta().articles.items.map(article => article.id)).to.deep.equal([ "art1", "art3" ]);
        expect(store().canUndo).to.equal(false);
    });
});
