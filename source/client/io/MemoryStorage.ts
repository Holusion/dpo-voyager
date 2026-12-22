/**
 * 3D Foundation Project
 * Copyright 2026 Smithsonian Institution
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

import { Dictionary } from "@ff/core/types";

import CVAssetManager from "../components/CVAssetManager";
import IStorage, { IFileInfo } from "./Storage";

////////////////////////////////////////////////////////////////////////////////

const _normalize = (path: string) => path.startsWith("/") ? path.substr(1) : path;

/**
 * The scene's files in the browser's memory, for standalone mode: files dropped on the editor or
 * written by it. Loaders reach them through blob URLs, which the asset manager's URL modifier hands out.
 */
export default class MemoryStorage implements IStorage
{
    rootUrl = "";
    onChange: () => void = null;

    /** Files by path; folders map to null. */
    private files: Dictionary<File> = {};
    /** The folder of each file name, which is how loader URLs are mapped to files. */
    private folders: Dictionary<string> = {};
    private blobUrls: Dictionary<string> = {};

    constructor(assetManager: CVAssetManager)
    {
        this.clear();

        assetManager.outs.completed.on("value", this.revokeUrls, this);
        assetManager.loadingManager.setURLModifier(url => {
            url = decodeURI(url);
            const filename = url.substr(url.lastIndexOf("/") + 1).replace(/^(\.?\/)/, "");
            const path = _normalize(this.folders[filename] + filename);

            if (this.blobUrls[path]) {
                return this.blobUrls[path];
            }
            if (this.files[path]) {
                return this.blobUrls[path] = URL.createObjectURL(this.files[path]);
            }
            return url;
        });
    }

    /** Empties the storage, as when a new scene is dropped. */
    clear()
    {
        this.revokeUrls();
        this.blobUrls = {};
        this.folders = {};
        // the root folder makes the asset tree, the articles folder is where articles go
        this.files = { "/": null, "articles/": null };
        this.onChange?.();
    }

    /** The stored files, by path. */
    getFiles(): [string, File][]
    {
        return Object.keys(this.files).filter(path => this.files[path]).map(path => [ path, this.files[path] ]);
    }

    /** The path of the file a blob URL was handed out for. */
    getPath(blobUrl: string): string
    {
        return Object.keys(this.blobUrls).find(path => this.blobUrls[path] === blobUrl);
    }

    list(): Promise<IFileInfo[]>
    {
        return Promise.resolve(Object.keys(this.files).map(path => this.createFileInfo(path, this.files[path])));
    }

    exists(path: string): Promise<boolean>
    {
        path = _normalize(path);
        return Promise.resolve(path in this.files || path + "/" in this.files);
    }

    put(path: string, body: BlobPart): Promise<Response>
    {
        this.add(path, new File([ body ], path.substr(path.lastIndexOf("/") + 1)));
        this.onChange?.();
        return Promise.resolve(new Response(null, { status: 204 }));
    }

    createFolder(path: string): Promise<void>
    {
        this.files[_normalize(path).replace(/\/?$/, "/")] = null;
        return Promise.resolve();
    }

    delete(path: string): Promise<void>
    {
        delete this.files[path];
        return Promise.resolve();
    }

    move(path: string, newPath: string): Promise<void>
    {
        const file = this.files[path];
        this.add(newPath, new File([ file ], newPath.substr(newPath.lastIndexOf("/") + 1)));
        delete this.files[path];
        return Promise.resolve();
    }

    protected add(path: string, file: File)
    {
        // add the folders on the way
        const parts = path.split("/").filter(part => !!part);
        let folderPath = "";
        for (let i = 0, n = parts.length - 1; i < n; i++) {
            folderPath = folderPath.concat(parts[i], "/");
            this.files[folderPath] = null;
        }

        const normalizedPath = _normalize(path);
        this.folders[file.name] = path.substr(0, path.length - file.name.length);
        this.files[normalizedPath] = file;
        delete this.blobUrls[normalizedPath];
    }

    protected revokeUrls()
    {
        Object.keys(this.blobUrls).forEach(path => URL.revokeObjectURL(this.blobUrls[path]));
    }

    protected createFileInfo(path: string, file: File): IFileInfo
    {
        const name = file ? file.name : path.split("/").filter(part => !!part).pop() || "";
        const extension = name.toLowerCase().split(".").pop();
        const types = { html: "text/html", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

        return {
            url: path,
            path,
            name,
            text: "",
            created: "",
            modified: "",
            folder: file === null,
            size: file ? file.size : 0,
            type: types[extension] || "",
        };
    }
}
