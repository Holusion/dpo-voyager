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

////////////////////////////////////////////////////////////////////////////////

export interface IFileInfo
{
    url: string;
    /** Path relative to the storage's root; folders end with a slash. */
    path: string;
    name: string;
    text: string;
    created: string;
    modified: string;
    folder: boolean;
    size: number;
    type: string;
}

export interface IPutOptions
{
    signal?: AbortSignal;
    credentials?: RequestCredentials;
}

/**
 * Where the story editor keeps the scene's files: a WebDAV server ([[WebDAVStorage]]),
 * or the browser's memory in standalone mode ([[MemoryStorage]]).
 * Paths are relative to the root URL, the folder of the scene document.
 */
export default interface IStorage
{
    rootUrl: string;
    /** Called after the stored files changed by other means than this interface's methods. */
    onChange: () => void;

    /** Every file and folder, the root folder included. */
    list(): Promise<IFileInfo[]>;
    exists(path: string): Promise<boolean>;
    /** Writes a file. See [[WebDAVStorage.put]] for how a refused write rejects. */
    put(path: string, body: BlobPart, contentType: string, options?: IPutOptions): Promise<Response>;
    createFolder(path: string): Promise<void>;
    delete(path: string): Promise<void>;
    move(path: string, newPath: string): Promise<void>;
}
