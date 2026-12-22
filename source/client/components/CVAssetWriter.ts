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

import { INodeComponents } from "../nodes/NVNode";
import CVDocument from "./CVDocument";
import CVAssetManager from "./CVAssetManager";
import CVMediaManager from "./CVMediaManager";
import { assetRevisions } from "../io/AssetRevisions";
import { WriteConflictError } from "../io/WebDAVStorage";

////////////////////////////////////////////////////////////////////////////////

export { WriteConflictError };

/** Writes the scene's files to the media manager's storage. */
export default class CVAssetWriter extends Component
{
    static readonly typeName: string = "CVAssetWriter";

    static readonly text: string = "AssetWriter";
    static readonly icon: string = "";

    static readonly isSystemSingleton = true;

    protected get assetManager() {
        return this.getMainComponent(CVAssetManager);
    }
    protected get mediaManager() {
        return this.getMainComponent(CVMediaManager);
    }

    /** Writes an asset and returns the response. See [[WebDAVStorage.put]] for how a refused write rejects. */
    put(body: string|BlobPart, contentType :string, assetPath: string, {signal}:{signal?:AbortSignal}={}): Promise<Response>
    {
        return this.mediaManager.storage.put(assetPath, body, contentType, {signal});
    }

    async putJSON(json: any, assetPath: string, {signal}:{signal?:AbortSignal}={}): Promise<Response>
    {
        if (typeof json !== "string") {
            json = JSON.stringify(json);
        }
        return await this.put(json, "application/json", assetPath, {signal});
    }

    async putText(text: string, assetPath: string, {signal}:{signal?:AbortSignal}={}): Promise<Response>
    {
        return await this.put(text, "text/plain", assetPath, {signal});
    }

    putDocument(document: CVDocument, components?: INodeComponents, assetPath?: string): Promise<Response>
    {
        const documentData = document.deflateDocument(components);

        return this.putJSON(documentData, assetPath || document.outs.assetPath.value);
    }

    /** Forgets which revision of an asset we hold, so that the next write to it is unconditional. */
    forgetRevision(assetPath: string)
    {
        assetRevisions.forget(this.assetManager.getAssetUrl(assetPath));
    }

}