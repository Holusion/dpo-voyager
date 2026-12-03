import { expect } from "chai";

import Modal from "client/ui/Modal";
import CVStoryApplication, { ESaveState } from "client/components/CVStoryApplication";
import CVAssetManager from "client/components/CVAssetManager";
import { assetRevisions } from "client/io/AssetRevisions";

import { createStory, createDocumentData, IStory } from "../helpers/story";

const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0));

describe("CVStoryApplication", function() {

    describe("save()", function() {

        let story: IStory, app: CVStoryApplication, url: string;
        /** The requests made, and the answers given in turn */
        let requests: { url: string, ifMatch: string }[], answers: (() => Response)[];
        const realFetch = globalThis.fetch;

        /** The message box shown, if any */
        const messageBox = () => document.querySelector(".sv-message-box") as HTMLElement;
        const caption = () => messageBox()?.querySelector(".ff-caption").textContent;
        const answer = async (text: "Yes" | "No") => {
            (messageBox().querySelector(`ff-button[text="${text}"]`) as HTMLElement).click();
            await nextFrame();
        };

        beforeEach(function() {
            story = createStory(createDocumentData([ { name: "Model" } ]));
            story.update();
            app = story.system.getMainComponent(CVStoryApplication);
            url = story.system.getMainComponent(CVAssetManager).getAssetUrl(story.document.assetPath);

            requests = [];
            answers = [];
            globalThis.fetch = (async (input: RequestInfo, init: RequestInit) => {
                requests.push({ url: String(input), ifMatch: (init.headers as Record<string, string>)["If-Match"] });
                return answers.shift()();
            }) as typeof fetch;

            // The document was read at this revision
            assetRevisions.update(url, new Response(null, { headers: { "ETag": `"1"` } }));
        });

        afterEach(function() {
            globalThis.fetch = realFetch;
            assetRevisions.forget(url);
            document.querySelectorAll("sv-modal").forEach((modal: Modal) => modal.close());
        });

        it("saves the document over the revision that was read", async function() {
            answers.push(() => new Response(null, { status: 204, headers: { "ETag": `"2"` } }));

            expect(await app.save()).to.be.ok;
            expect(requests).to.deep.equal([ { url, ifMatch: `"1"` } ]);
            expect(app.outs.saveState.value).to.equal(ESaveState.Saved);
            expect(assetRevisions.get(url)).to.equal(`"2"`);
            expect(messageBox()).to.equal(null);
        });

        it("offers to overwrite a document somebody else changed, and saves it again if so", async function() {
            answers.push(() => new Response("changed", { status: 412 }));

            expect(await app.save()).to.equal(null);
            expect(app.outs.saveState.value, "nothing was saved").to.equal(ESaveState.Failed);
            await nextFrame();
            expect(caption()).to.equal("Save refused");

            answers.push(() => new Response(null, { status: 204, headers: { "ETag": `"3"` } }));
            await answer("Yes");
            await nextFrame();

            expect(requests[1], "without condition").to.deep.equal({ url, ifMatch: undefined });
            expect(app.outs.saveState.value).to.equal(ESaveState.Saved);
            expect(assetRevisions.get(url)).to.equal(`"3"`);
        });

        it("doesn't save a document somebody else changed if it's not to be overwritten", async function() {
            answers.push(() => new Response("changed", { status: 409 }));

            await app.save();
            await nextFrame();
            await answer("No");

            expect(requests).to.have.length(1);
            expect(assetRevisions.get(url), "still conditional").to.equal(`"1"`);
        });

        it("offers to load a document the server merged with somebody else's changes", async function() {
            answers.push(() => new Response(null, { status: 205, headers: { "ETag": `"4"` } }));

            expect(await app.save()).to.be.ok;
            expect(app.outs.saveState.value).to.equal(ESaveState.Saved);
            expect(assetRevisions.get(url), "not the content we have").to.equal(`"1"`);
            await nextFrame();
            expect(caption()).to.equal("Scene merged");
        });

        it("tells how many of somebody else's changes a merged save replaced", async function() {
            answers.push(() => new Response(null, { status: 205, headers: { "ETag": `"4"`, "Merge-Conflicts": "2" } }));

            await app.save();
            await nextFrame();
            expect(messageBox().textContent).to.contain("2 of your changes replaced theirs");
        });

        it("doesn't tell of replaced changes when there's none", async function() {
            answers.push(() => new Response(null, { status: 205, headers: { "ETag": `"4"`, "Merge-Conflicts": "0" } }));

            await app.save();
            await nextFrame();
            expect(caption()).to.equal("Scene merged");
            expect(messageBox().textContent).not.to.contain("replaced");
        });

        it("reports other refusals without asking", async function() {
            answers.push(() => new Response("not found", { status: 404 }));

            await app.save();
            await nextFrame();

            expect(app.outs.saveState.value).to.equal(ESaveState.Failed);
            expect(messageBox()).to.equal(null);
        });
    });
});
