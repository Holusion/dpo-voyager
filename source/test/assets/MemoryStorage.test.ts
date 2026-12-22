import { expect } from "chai";
import { LoadingManager } from "three";

import MemoryStorage from "client/io/MemoryStorage";
import CVAssetManager from "client/components/CVAssetManager";


/** Just what MemoryStorage uses of the asset manager */
function assetManager()
{
    const loadingManager = new LoadingManager();
    let onCompleted: () => void = null;
    const manager = {
        loadingManager,
        outs: { completed: { on: (type: string, callback: () => void, target: any) => onCompleted = callback.bind(target) } },
    };
    return { manager: manager as unknown as CVAssetManager, loadingManager, completed: () => onCompleted() };
}

const text = (file: File) => file.text();

describe("MemoryStorage", function(){
  it("starts with the root and articles folders", async function(){
    const storage = new MemoryStorage(assetManager().manager);
    const infos = await storage.list();
    expect(infos.map(info => [ info.path, info.folder ])).to.deep.equal([ [ "/", true ], [ "articles/", true ] ]);
  });

  it("stores files with the folders on their path", async function(){
    const storage = new MemoryStorage(assetManager().manager);
    await storage.put("models/high/model.glb", "glb", "model/gltf-binary");

    const infos = await storage.list();
    expect(infos.map(info => info.path)).to.have.members([ "/", "articles/", "models/", "models/high/", "models/high/model.glb" ]);
    expect(infos.find(info => info.path === "models/high/model.glb")).to.include({ name: "model.glb", folder: false, size: 3 });
    expect(await storage.exists("models/high")).to.be.true;
    expect(await storage.exists("/models/high/model.glb")).to.be.true;
    expect(await storage.exists("models/low/model.glb")).to.be.false;
  });

  it("tells after a write, and only then", async function(){
    const storage = new MemoryStorage(assetManager().manager);
    let changes = 0;
    storage.onChange = () => ++changes;
    await storage.put("a.html", "<p>", "text/html");
    await storage.move("a.html", "b.html");
    await storage.delete("b.html");
    expect(changes).to.equal(1);
  });

  it("moves, deletes and clears files", async function(){
    const storage = new MemoryStorage(assetManager().manager);
    await storage.put("articles/a.html", "<p>a</p>", "text/html");
    await storage.move("articles/a.html", "articles/b.html");
    expect(storage.getFiles().map(([ path ]) => path)).to.deep.equal([ "articles/b.html" ]);
    expect(await text(storage.getFiles()[0][1])).to.equal("<p>a</p>");

    await storage.delete("articles/b.html");
    expect(storage.getFiles()).to.be.empty;

    await storage.put("x.txt", "x", "text/plain");
    storage.clear();
    expect(storage.getFiles()).to.be.empty;
  });

  it("gives loaders blob URLs for the files, found by name", async function(){
    const { manager, loadingManager } = assetManager();
    const storage = new MemoryStorage(manager);
    await storage.put("models/model.glb", "glb", "model/gltf-binary");

    // loaders ask for URLs resolved against the scene's URL
    const url = loadingManager.resolveURL("http://localhost/scene/models/model.glb");
    expect(url).to.match(/^blob:/);
    expect(loadingManager.resolveURL("http://localhost/scene/models/model.glb")).to.equal(url, "one URL per file");
    expect(storage.getPath(url)).to.equal("models/model.glb");
    expect(loadingManager.resolveURL("http://localhost/scene/other.glb")).to.equal("http://localhost/scene/other.glb");

    // a new version of the file gets a new URL
    await storage.put("models/model.glb", "glb2", "model/gltf-binary");
    expect(loadingManager.resolveURL("http://localhost/scene/models/model.glb")).not.to.equal(url);
  });
});
