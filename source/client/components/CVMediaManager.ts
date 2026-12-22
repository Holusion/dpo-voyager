/**
 * 3D Foundation Project
 * Copyright 2025 Smithsonian Institution
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import Component from "@ff/graph/Component";
import { Dictionary } from "@ff/core/types";
import Notification from "@ff/ui/Notification";
import CVAssetManager from "./CVAssetManager";
import resolvePathname from "resolve-pathname";
import { ITypedEvent } from "@ff/graph/Component";
import ExplorerApplication from "client/applications/ExplorerApplication";
import MainView from "client/ui/explorer/MainView";
import CVDocumentProvider from "./CVDocumentProvider";
import { showImportMenu } from "client/ui/story/ImportMenu";
import CVModel2, { IModelLoadEvent } from "./CVModel2";
import { EAssetType, EDerivativeQuality, EDerivativeUsage, EMapType, TDerivativeQuality } from "client/schema/model";
import CSelection from "@ff/graph/components/CSelection";
import CVMeta from "./CVMeta";
import Article from "client/models/Article";
import CVEnvironment from "./CVEnvironment";
import { showImageImportMenu } from "client/ui/story/ImageImportMenu";
import CVAssetReader from "./CVAssetReader";
import NVNode from "client/nodes/NVNode";
import CVImagePlane from "./CVImagePlane";
import { dispatchImportFiles, IFileImportResult } from "client/io/ImportFilesEvent";
import IStorage, { IFileInfo } from "client/io/Storage";
import WebDAVStorage from "client/io/WebDAVStorage";
import MemoryStorage from "client/io/MemoryStorage";

////////////////////////////////////////////////////////////////////////////////

export { IFileInfo };

export interface IAssetEntry
{
    info: IFileInfo;
    expanded: boolean;
    children: IAssetEntry[];
}

export interface IAssetTreeChangeEvent extends ITypedEvent<"tree-change">
{
    root: IAssetEntry;
}

export interface IAssetOpenEvent extends ITypedEvent<"asset-open">
{
    asset: IAssetEntry;
    path?: string;
}

export interface IAssetRenameEvent extends ITypedEvent<"asset-rename">
{
    oldPath: string;
    newPath: string;
}

/**
 * The scene's files, as the story editor's media panel shows them, and the operations on them.
 * They are kept in a [[WebDAVStorage]], or a [[MemoryStorage]] in standalone mode.
 */
export default class CVMediaManager extends Component
{
    static readonly typeName: string = "CVMediaManager";
    static readonly isGraphSingleton = true;

    static readonly articleFolder: string = "articles";

    private _storage: IStorage = new WebDAVStorage();
    private _assetsByPath: Dictionary<IAssetEntry> = {};
    private _rootAsset: IAssetEntry = null;
    private _selection = new Set<IAssetEntry>();

    get storage() {
        return this._storage;
    }
    set storage(storage: IStorage) {
        storage.rootUrl = this._storage.rootUrl;
        storage.onChange = () => this.refresh();
        this._storage = storage;
        this.refresh();
    }

    get root() {
        return this._rootAsset;
    }
    get rootUrl() {
        return this._storage.rootUrl;
    }
    set rootUrl(url: string) {
        this._storage.rootUrl = url;
        this.refresh().then(() => this.rootUrlChanged());
    }
    get selectedAssets() {
        return Array.from(this._selection.values());
    }

    protected get assetManager() {
        return this.system.getMainComponent(CVAssetManager);
    }
    protected get assetReader() {
        return this.getMainComponent(CVAssetReader);
    }
    protected get environment() {
      return this.system.getComponent(CVEnvironment);
    }
    protected get metas() {
        return this.system.getComponents(CVMeta);
    }

    /**
     * Import files into the scene, as the Navigator's "Import" button does:
     * by the host if it takes the import over (see {@link ImportFilesEvent}), with the model import menu otherwise.
     */
    openImport()
    {
        if (!this.handleHostImport([])) {
            this.handleModelImport();
        }
    }

    create()
    {
        super.create();
        this.assetManager.ins.baseUrlValid.on("value", this.refreshRoot, this);
    }

    dispose()
    {
        this.assetManager.ins.baseUrlValid.off("value", this.refreshRoot, this);
        super.dispose();
    }

    protected rootUrlChanged(): Promise<any>
    {
        if(this.assetManager.ins.baseUrlValid.value) {
            return this.createArticleFolder();
        }
        return Promise.resolve();
    }

    protected createArticleFolder(): Promise<any>
    {
        const folderName = CVMediaManager.articleFolder;
        return this.exists(folderName).then(result => {
            if (!result) {
                const root = this.root;
                const infoText = `folder '${folderName}' in '${root.info.path}.'`;
                return this.createFolder(root, folderName)
                .then(() => Notification.show(`Created ${infoText}'`))
                .catch(error => Notification.show(`Failed to create ${infoText}`));
            }
        });
    }

    getAssetURL(uri: string)
    {
        return this.assetManager.getAssetUrl(resolvePathname(uri, this.rootUrl));
    }

    uploadFile(name: string, blob: Blob, folder?: IAssetEntry): Promise<any>
    {
        const filename = decodeURI(name);
        const filepath = folder?.info?.path?.length > 1 ? folder.info.path + filename : filename;

        return this._storage.put(filepath, blob, blob.type, { credentials: "include" }).then(() => this.refresh());
    }

    ingestFiles(files: Map<string, File>)
    {
        // If a scene file has been dropped, push to end
        const fileArray = Array.from(files);
        const docIndex = fileArray.findIndex( (element) => { return element[0].toLowerCase().indexOf(".svx.json") > -1 });
        const documentProvided : boolean = docIndex > -1;
        if(documentProvided) {
            fileArray.push(fileArray.splice(docIndex,1)[0]);

            // we have a new scene, so clear out the files of the old one
            if (this._storage instanceof MemoryStorage) {
                this._storage.clear();
            }
        }

        const documentRoot = documentProvided ? fileArray[fileArray.length-1][0].replace(fileArray[fileArray.length-1][1].name, '') : "";

        // The host may take over every drop that's not a scene's
        if (!documentProvided && this.handleHostImport(fileArray.map(([path, file]) => [path.replace(/^\/+/, ""), file]))) {
            return;
        }

        fileArray.forEach(([path, file]) => {
            const cleanfileName = decodeURI(file.name);
            const filenameLower = cleanfileName.toLowerCase();
            
            if (filenameLower.match(/\.(gltf|glb|bin|svx.json|html|jpg|jpeg|png|usdz|mp3|vtt|hdr)$/)) {

                if(!documentProvided && filenameLower.match(/\.(jpg|jpeg|png|hdr)$/) && !fileArray.some(entry => entry[0].endsWith("gltf"))) {
                    path = CVMediaManager.articleFolder + "/" + cleanfileName;
                    path = CVMediaManager.articleFolder + "/" + this.getUniqueName(path);
                }

                // normalize path relative to document root
                let normalizedPath = documentProvided ? path.replace(documentRoot, '') : path;
                normalizedPath = normalizedPath.startsWith("/") ? normalizedPath.substr(1) : normalizedPath;

                if (filenameLower.match(/\.(svx.json)$/)) {
                    const mainView : MainView = document.getElementsByTagName('voyager-explorer')[0] as MainView;
                    const explorer : ExplorerApplication = mainView.application;
            
                    this.uploadFile(normalizedPath, file, this.root).then(() => {
                        explorer.loadDocument(normalizedPath).then(() =>
                            this.getMainComponent(CVDocumentProvider).refreshDocument()
                        );
                    }); 
                }
                else if (!documentProvided && filenameLower.match(/\.(gltf|glb)$/)) {
                    this.uploadFile(normalizedPath, file, this.root).then(() => this.handleModelImport(normalizedPath));
                }
                else if (!documentProvided && !fileArray.some(entry => entry[0].endsWith("gltf")) && filenameLower.match(/\.(hdr|jpg|jpeg|png)$/)) {
                    this.uploadFile(normalizedPath, file, this.root).then(() => this.handleImageImport(normalizedPath));
                }
                else {
                    this.uploadFile(normalizedPath, file, this.root);
                }
            }
            else {
                new Notification(`Unhandled file: '${cleanfileName}'`, "warning", 4000);
            }
        });
    }

    /** Records the size of an uploaded model file in its derivative, as the file manager reports it */
    protected registerByteSize(model: CVModel2, quality: EDerivativeQuality, filepath: string) {
        // Parsed from the WebDAV response's text: a string in practice
        const byteSize = Number(this.getAssetByPath(filepath)?.info.size);
        const asset = model.derivatives.get(EDerivativeUsage.Web3D, quality)?.findAsset(EAssetType.Model);
        if (asset && byteSize > 0) {
            asset.data.byteSize = byteSize;
        }
    }

    /**
     * Ask what an uploaded model file is for, and add it to the scene.
     * @param filepath the uploaded file, or none for the menu to pick one, uploaded once confirmed
     */
    protected handleModelImport(filepath?: string) {
        const mainView : MainView = document.getElementsByTagName('voyager-story')[0] as MainView;
        const activeDoc = this.getMainComponent(CVDocumentProvider).activeComponent;
        const filename = filepath?.substr(filepath.lastIndexOf("/") + 1);

        showImportMenu(mainView, activeDoc.setup.language, filename).then(result => {
            if (!result) {
                // cancelled: discard the uploaded file
                if (filepath) {
                    this.delete(this.getAssetByPath(filepath));
                }
                return;
            }
            const [quality, parentName, file] = result;
            const uploaded = file ? this.uploadFile(file.name, file, this.root).then(() => file.name) : Promise.resolve(filepath);
            return uploaded.then(uri => {
                const model = this.getSystemComponents(CVModel2).find(element => element.node.name === parentName);
                this.applyImport({
                    kind: "model",
                    target: model ? model.id : null,
                    name: parentName,
                    derivatives: [{ quality: EDerivativeQuality[quality] as TDerivativeQuality, uri }],
                });
            });
        }).catch(e => {
            if (filepath) {
                const asset = this.getAssetByPath(filepath);
                this.delete(asset);
            }
            else if (e) {
                console.error("Import failed:", e);
            }
        });
    }

    protected handleImageImport(filepath: string) {
        const mainView : MainView = document.getElementsByTagName('voyager-story')[0] as MainView;
        const activeDoc = this.getMainComponent(CVDocumentProvider).activeComponent;
        const filename = filepath.substr(filepath.lastIndexOf("/") + 1);
        const asset = this.getAssetByPath(filepath);
        const rootPath = filename;

        showImageImportMenu(mainView, activeDoc.setup.language, filename).then((returnVals) => {
            if (!returnVals) {
                // cancelled: discard the uploaded file
                this.delete(asset);
                return;
            }
            const type = returnVals[0];
            switch(type) {
                case "environment":
                    this.applyImport({ kind: "environment", uri: filepath });
                    break;
                case "overlay":
                    // move overlay out of assets folder - lifecycle handled by parent object
                    this.move(asset, this.root).then(() => {  
                        const parentName = returnVals[1];
                        const model = this.getSystemComponents(CVModel2).find(element => element.node.name === parentName);
                        this.applyImport({ kind: "overlay", target: model.id, uri: rootPath });
                    });        
                    break;
                case "plane":
                    // move plane geometry out of assets folder - lifecycle handled by parent object
                    this.move(asset, this.root).then(() => this.applyImport({ kind: "plane", uri: rootPath }));
                    break;
            }
        }).catch(e => {
            this.delete(asset);
        });
    }

    /**
     * Add imported files to the scene, as an import menu says: Voyager's, or the host's (see {@link ImportFilesEvent}).
     * The files are in the scene already.
     */
    protected applyImport(result: IFileImportResult)
    {
        if (!result) {
            return; // Files for the scene to use later
        }
        const activeDoc = this.getMainComponent(CVDocumentProvider).activeComponent;
        const findModel = (id: string) => {
            const model = this.getSystemComponents(CVModel2).find(element => element.id === id);
            if (!model) {
                throw new Error(`No model with id ${id} to import to`);
            }
            return model;
        };

        switch (result.kind) {
            case "model": {
                const selection = this.getMainComponent(CSelection);
                const derivatives = result.derivatives.map(({ quality, uri }) => ({ quality: EDerivativeQuality[quality], uri }));
                const quality = derivatives[derivatives.length - 1].quality; // The highest, that shows
                const model = result.target === null ? undefined : findModel(result.target);
                this.assetManager.ins.initialLoad.setValue(true);
                if(model === undefined) {
                    const [ first, ...others ] = derivatives;
                    const newModel = activeDoc.appendModel(first.uri, first.quality);
                    others.forEach(({ quality, uri }) => newModel.derivatives.createModelAsset(uri, quality));
                    derivatives.forEach(({ quality, uri }) => this.registerByteSize(newModel, quality, uri));
                    const name = result.name;
                    newModel.node.name = name;
                    newModel.ins.name.setValue(name);
                    newModel.ins.quality.setValue(quality);
                    newModel.once<IModelLoadEvent>("model-load", () => {selection.selectNode(newModel.node); 
                        this.assetManager.completeInitialLoad()}, this);
                }
                else {
                    derivatives.forEach(({ quality, uri }) => {
                        model.replaceModelAsset(uri, quality);
                        this.registerByteSize(model, quality, uri);
                    });
                    // The highest quality is the one to show
                    model.ins.quality.setValue(quality);
                    model.once<IModelLoadEvent>("model-load", () => {selection.selectNode(model.node); 
                        this.assetManager.completeInitialLoad()}, this);
                }
                break;
            }
            case "environment":
                this.environment.addImage(result.uri);
                break;
            case "overlay": {
                const model = findModel(result.target);
                const newAsset = model.activeDerivative.createAsset(EAssetType.Image, result.uri);
                newAsset.data.mapType = EMapType.Zone;
                const overlay = model.getOverlay(result.uri);
                overlay.asset = newAsset;
                overlay.fromFile = true;
                model.ins.overlayMap.setValue(model.getOverlays().length);
                break;
            }
            case "plane": {
                const nvNode = activeDoc.root.graph.createCustomNode(NVNode);
                const plane = nvNode.transform.createComponent(CVImagePlane);
                plane.setImage(result.uri);
                const derivative = plane.derivatives.getOrCreate(EDerivativeUsage.Image2D, EDerivativeQuality.High);
                derivative.createAsset(EAssetType.Image, result.uri);
                activeDoc.root.scene.transform.addChild(plane.transform);
                nvNode.name = "ImagePlane";
                plane.ins.name.setValue(nvNode.name);
                break;
            }
            default:
                throw new Error(`Unknown import: ${JSON.stringify(result)}`);
        }
    }

    /**
     * Offer the host to import files, with an "import-files" event on `<voyager-story>` (see {@link ImportFilesEvent}).
     * If it takes the import over, do what it says once the files are in the scene.
     * @param files the files by their path among them, or none for the host to ask for them
     * @returns whether the host took the import over
     */
    protected handleHostImport(files: Iterable<[string, File]>): boolean {
        const mainView = document.getElementsByTagName("voyager-story")[0];
        const activeDoc = this.getMainComponent(CVDocumentProvider).activeComponent;
        if (!mainView || !activeDoc) {
            return false;
        }
        const models = activeDoc.setup.language.getGraphComponents(CVModel2).filter(model => !model.is(CVImagePlane));

        const imported = dispatchImportFiles(mainView, new Map(files), models.map(model => ({
            id: model.id,
            name: model.node.name,
            qualities: model.derivatives.getByUsage(EDerivativeUsage.Web3D).map(derivative => EDerivativeQuality[derivative.data.quality] as TDerivativeQuality),
        })));
        if (!imported) {
            return false;
        }

        imported
        .then(result => this.refresh().then(() => this.applyImport(result)))
        .catch(e => {
            // Cancelled: nothing to tell
            if (e && e.name !== "AbortError") {
                console.error("Import failed:", e);
            }
        });
        return true;
    }

    uploadFiles(files: FileList, folder: IAssetEntry): Promise<any>
    {
        Array.from(files).forEach(file => {
            const uniqName = this.getUniqueName(folder.info.path + file.name);
            const file_uri = folder.info.path + uniqName;
            this.uploadFile(uniqName, file, folder).then(() => {
                if (file.name.toLowerCase().match(/\.(hdr|jpg|jpeg|png)$/)) {
                    this.handleImageImport(file_uri);
                }
            });
        });
        return Promise.resolve(); // TODO - improve error handling
    }

    createFolder(parentFolder: IAssetEntry, folderName: string)
    {
        return this._storage.createFolder(parentFolder.info.path + folderName).then(() => this.refresh());
    }

    exists(asset: IAssetEntry | string): Promise<boolean>
    {
        return this._storage.exists(typeof asset === "object" ? asset.info.path : asset);
    }

    /** Known document assets can be opened before the optional media index is loaded. */
    open(asset: IAssetEntry | string)
    {
        if (typeof asset === "string") {
            this.emit<IAssetOpenEvent>({ type: "asset-open", asset: null, path: asset });
        }
        else {
            this.emit<IAssetOpenEvent>({ type: "asset-open", asset });
        }
    }

    select(asset: IAssetEntry, toggle: boolean)
    {
        const selection = this._selection;

        if (toggle && selection.has(asset)) {
            selection.delete(asset);
        }
        else {
            if (!toggle) {
                selection.clear();
            }
            if (asset) {
                selection.add(asset);
            }
        }

        this.emit<IAssetTreeChangeEvent>({ type: "tree-change", root: this._rootAsset });
    }

    isSelected(asset: IAssetEntry)
    {
        return this._selection.has(asset);
    }

    getAssetByPath(path: string)
    {
        return this._assetsByPath[path];
    }

    refresh(): Promise<void>
    {
        // a server's files are listed once its URL is known to hold the scene
        if (this._storage instanceof WebDAVStorage && !this.assetManager.ins.baseUrlValid.value) {
            return Promise.resolve();
        }

        return this._storage.list().then(infos => {
            this._rootAsset = this.createAssetTree(infos);
            this.emit<IAssetTreeChangeEvent>({ type: "tree-change", root: this._rootAsset });
        });
    }

    rename(asset: IAssetEntry, name: string): Promise<void>
    {
        if(name.split('.').length <= 1) {
            Notification.show(`New name must include file extension`, "error");
            return Promise.reject();
        }

        // same folder, new name (a file at the root has no folder part)
        const newPath = asset.info.path.replace(/[^/]*$/, name);

        return this._storage.move(asset.info.path, newPath)
            .then(() => this.refresh())
            .then(() => this.postRenameHandler(asset.info.path, newPath));
    }

    protected postRenameHandler(oldPath: string, newPath: string)
    {
        // If this asset is an article, change the uri for the data object as well
        this.metas.forEach(meta => {
            const article: Article = meta.articles.items.find(e => e.uri === oldPath);
            if(article !== undefined) {
                article.uri = newPath;
            }
        });

        this.emit<IAssetRenameEvent>({ type: "asset-rename", oldPath: oldPath, newPath: newPath })
    }

    delete(asset: IAssetEntry)
    {
        return this._storage.delete(asset.info.path).then(() => this.refresh());
    }

    deleteSelected()
    {
        const selected = this.selectedAssets;

        return Promise.all(selected.map(asset => this._storage.delete(asset.info.path))).then(() => {
            selected
                .filter(asset => asset.info.name.toLowerCase().endsWith(".hdr"))
                .forEach(asset => this.environment.deleteImage(asset.info.path));
            return this.refresh();
        });
    }

    /** Moves an asset to a folder; if the folder has a file of that name already, the asset is deleted. */
    move(asset: IAssetEntry, destinationFolder: IAssetEntry)
    {
        const destinationPath = destinationFolder.info.path + asset.info.name;

        return this.exists(destinationPath)
            .then(exists => exists ? this._storage.delete(asset.info.path) : this._storage.move(asset.info.path, destinationPath))
            .then(() => this.refresh());
    }

    moveSelected(destinationFolder: IAssetEntry)
    {
        return Promise.all(this.selectedAssets.map(asset =>
            this._storage.move(asset.info.path, destinationFolder.info.path + asset.info.name))).then(() => this.refresh());
    }

    refreshRoot()
    {
        if(this.assetManager.ins.baseUrlValid.value) {
            this.refresh().then(() => this.rootUrlChanged());
        }
    }

    getUniqueName(path: string) : string
    {
        let filename = path.split("/").pop();
        if(this.getAssetByPath(path)) {
            filename = Date.now() + "_" + filename;
        }

        return filename;
    }

    protected createAssetTree(infos: IFileInfo[]): IAssetEntry
    {
        infos.sort((a, b) => a.url < b.url ? -1 : (a.url > b.url ? 1 : 0));

        const root: IAssetEntry = {
            info: infos[0],
            expanded: true,
            children: []
        };

        for (let i = 1, ni = infos.length; i < ni; ++i) {
            const info = infos[i];
            const parts = info.path.split("/").filter(part => !!part);
            let entry = root;

            for (let j = 0, nj = parts.length; j < nj; ++j) {
                const part = parts[j];

                if (j < nj - 1) {
                    entry = entry.children.find(child => child.info.name === part);
                    if (!entry) {
                        break;
                    }
                }
                else {
                    const asset: IAssetEntry = {
                        info,
                        expanded: true,
                        children: []
                    };

                    this._assetsByPath[decodeURI(info.path)] = asset;
                    entry.children.push(asset);
                }
            }
        }

        return root;
    }
}