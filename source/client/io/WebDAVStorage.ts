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

import * as xmlTools from "xml-js";
import resolvePathname from "resolve-pathname";

import { Dictionary } from "@ff/core/types";

import { HTTPError } from "../utils/errors";
import { assetRevisions } from "./AssetRevisions";
import IStorage, { IFileInfo, IPutOptions } from "./Storage";

////////////////////////////////////////////////////////////////////////////////

interface IXMLElement extends xmlTools.Element
{
    dict?: Dictionary<IXMLElement>;
    texts?: string[];
}

// recursively puts elements in a dictionary for access by name
const _transform = function(element: IXMLElement) {
    if (element.elements) {
        const dict = {};
        const texts = [];
        element.elements.forEach(element => {
            _transform(element);
            if (element.type === "element" && element.name) {
                dict[element.name] = element;
            }
            else if (element.type === "text") {
                texts.push(element.text);
            }
        });
        element.dict = dict;
        element.texts = texts;
    }
    return element;
};

const _stripNs = function(val: string): string { return val.replace(/^[^:]+:/, "")}

/**
 * Thrown when a server refuses a conditional write because the asset changed since we read it —
 * `409 Conflict` or `412 Precondition Failed`. Nothing was written.
 */
export class WriteConflictError extends HTTPError
{
    constructor(readonly response: Response, message: string, url: string = response.url)
    {
        super(url, response.status, message);
        this.name = "WriteConflictError";
    }
}

/** The scene's files on a WebDAV server. */
export default class WebDAVStorage implements IStorage
{
    onChange: () => void = null;

    private _rootUrl: string;
    private _rootPath: string;

    constructor(rootUrl?: string)
    {
        this.rootUrl = rootUrl || window.location.href;
    }

    set rootUrl(url: string) {
        this._rootUrl = url;
        this._rootPath = decodeURI(new URL(url).pathname);
        if(!this._rootPath.endsWith("/")) this._rootPath = this._rootPath.split("/").slice(0, -1).join("/")+"/";

        if (ENV_DEVELOPMENT) {
            console.log("WebDAVStorage - rootUrl: %s, rootPath: %s", this.rootUrl, this._rootPath)
        }
    }
    get rootUrl() {
        return this._rootUrl;
    }

    list(): Promise<IFileInfo[]>
    {
        return this.propfind(".", true);
    }

    exists(path: string): Promise<boolean>
    {
        return this.propfind(path, false)
            .then(() => true)
            .catch(() => false);
    }

    /**
     * Writes a file and returns the response. A file we read before is written only if it is
     * still the revision we read (see [[assetRevisions]]).
     * Rejects with a [[WriteConflictError]] if the server refused a conditional write, or with an [[HTTPError]] if it
     * refused it otherwise: the file was not written. Rejects with a "NetworkError" if no answer arrives: the server
     * was unreachable or the connection was lost, maybe after the file was received. Rejects with an "AbortError" if
     * the signal aborts first.
     */
    async put(path: string, body: BlobPart, contentType: string, { signal, credentials }: IPutOptions = {}): Promise<Response>
    {
        const url = new URL(path, this._rootUrl).href;
        const headers :Record<string, string> = {
            "Accept": "text/plain",
            "Content-Type": contentType,
        };
        const etag = assetRevisions.get(url);
        if (etag) {
            headers["If-Match"] = etag;
        }

        let res: Response;
        try {
            res = await fetch(url, { method: "PUT", headers, body, signal, credentials });
        }
        catch (e) {
            if (e?.name === "AbortError") {
                throw e;
            }
            throw new DOMException(`Failed to reach ${url}: ${e?.message ?? e}`, "NetworkError");
        }

        // WebDAV answers 409 to an unconditional PUT with a missing parent collection, which is
        // a different problem: only a conditional write can be refused for being out of date.
        if (etag && (res.status === 409 || res.status === 412)) {
            throw new WriteConflictError(res,
                `'${path}' was modified since it was read, and nothing was written`, url);
        }
        if(!res.ok) {
            // The status is the answer; the explanation is a bonus that may fail to arrive.
            const txt = await res.text().catch(() => "");
            throw new HTTPError(url, res.status, txt || res.statusText);
        }
        // On 205 the entity-tag names content we do not have, so it must not be adopted here:
        // the caller either reloads, picking up the new tag with it, or keeps the one we hold.
        if (res.status !== 205) {
            assetRevisions.update(url, res);
        }
        return res;
    }

    createFolder(path: string): Promise<void>
    {
        return this.request(resolvePathname(path, this._rootUrl), "MKCOL", "create folder");
    }

    delete(path: string): Promise<void>
    {
        return this.request(resolvePathname(path, this._rootUrl), "DELETE", "delete");
    }

    move(path: string, newPath: string): Promise<void>
    {
        return this.request(encodeURI(resolvePathname(path, this._rootUrl)), "MOVE", "move/rename", {
            "Destination": encodeURI(resolvePathname(newPath, this._rootUrl)),
            "Overwrite": "F",
        });
    }

    /**
     * Parses the response to a PROPFIND request.
     * File paths are relative to the root URL.
     */
    parseListing(xml: string): IFileInfo[]
    {
        const document = xmlTools.xml2js(xml, { elementNameFn: _stripNs }) as IXMLElement;
        return this.parseMultistatus(_transform(document.elements[0]));
    }

    protected propfind(folderPath: string, recursive: boolean): Promise<IFileInfo[]>
    {
        const url = resolvePathname(folderPath, this._rootUrl);
        const headers = { "Content-Type": "text/xml" };
        if (!recursive) {
            headers["Depth"] = "1";
        }

        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), 8000);

        return fetch(url, { headers, method: "PROPFIND", signal: controller.signal }).then(response => {
                if (!response.ok) {
                    throw new Error(`failed to get content: ${response.status} ${response.statusText}`);
                }
                clearTimeout(id);
                return response.text();
            })
            .then(xml => this.parseListing(xml));
    }

    protected request(url: string, method: string, what: string, headers: Record<string, string> = {}): Promise<void>
    {
        if (ENV_DEVELOPMENT) {
            console.log("WebDAVStorage %s - url: %s", method, url, headers);
        }

        return fetch(url, { method, headers: { "Content-Type": "text/xml", ...headers } }).then(response => {
            if (!response.ok) {
                throw new Error(`failed to ${what}: ${response.status} ${response.statusText}`);
            }
        });
    }

    protected parseMultistatus(element: IXMLElement): IFileInfo[]
    {
        if (element.name !== "multistatus") {
            return null;
        }

        return element.elements.filter(element => element.name === "response")
            .map(element => this.parseResponse(element));
    }

    protected parseResponse(element: IXMLElement): IFileInfo
    {
        const propStat = element.dict["propstat"];
        const prop = propStat.dict["prop"];
        const resourceType = prop.dict["resourcetype"];
        const isCollection = resourceType && resourceType.elements ? !!resourceType.dict["collection"] : false;
        const contentLength = prop.dict["getcontentlength"];
        const contentType = prop.dict["getcontenttype"];

        const info: Partial<IFileInfo> = {
            url: decodeURI(element.dict["href"].elements[0].text as string),
            name: decodeURI(prop.dict["displayname"].elements ? prop.dict["displayname"].elements[0].text as string : ""),
            created: prop.dict["creationdate"].elements[0].text as string,
            modified: prop.dict["getlastmodified"].elements[0].text as string,
            folder: isCollection,
            size: contentLength ? contentLength.elements[0].text as number : 0,
            type: contentType ? contentType.elements[0].text as string : "",
        };

        let path = new URL(info.url, this._rootUrl).pathname;
        path = decodeURI(path);
        const index = path.indexOf(this._rootPath);
        if (index >= 0) {
            path = path.substr(index + this._rootPath.length);
        }

        info.path = path;
        return info as IFileInfo;
    }
}
