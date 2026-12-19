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

import OrderedCollection, { ICollectionUpdateEvent } from "@ff/core/OrderedCollection";
import UnorderedCollection from "@ff/core/UnorderedCollection";
import Component from "@ff/graph/Component";

import { IDocument, INode, IScene } from "client/schema/document";
import { IMeta, IImage, INote, IAudioClip, IAction } from "client/schema/meta";

import Article from "../models/Article";
import { ELanguageType } from "client/schema/common";
import CVLanguageManager from "./CVLanguageManager";
import RecordStore, { Fields, IChange } from "client/store/RecordStore";

////////////////////////////////////////////////////////////////////////////////

export type IArticlesUpdateEvent = ICollectionUpdateEvent<Article>;

export default class CVMeta extends Component
{
    static readonly typeName: string = "CVMeta";

    static readonly text: string = "Meta";
    static readonly icon: string = "document";

    collection = new UnorderedCollection<any>();
    process = new UnorderedCollection<any>();
    images = new UnorderedCollection<IImage>();
    articles = new OrderedCollection<Article>();
    leadArticle: Article = null;
    notes: INote[] = [];
    audio = new UnorderedCollection<IAudioClip>();
    actions = new UnorderedCollection<IAction>();

    private _reading = false;
    private _unsubscribe: () => void = null;

    protected get language() {
        return this.getGraphComponent(CVLanguageManager, true);
    }

    hasContent(): boolean
    {
        return this.collection.length > 0 || this.process.length > 0 || this.images.length > 0 || 
            this.articles.length > 0 || this.audio.length > 0 || this.actions.length > 0 || this.notes.length > 0;
    }

    protected get store(): RecordStore | undefined {
        return (this.graph.parent as any)?.store;
    }

    create()
    {
        super.create();
        [ this.collection, this.process, this.images, this.articles, this.audio, this.actions ]
            .forEach((collection: any) => collection.on("update", this.onUpdate, this));
        this._unsubscribe = this.store?.subscribe(this.onStoreChange.bind(this));
    }

    dispose()
    {
        this._unsubscribe?.();
        super.dispose();
    }

    fromDocument(document: IDocument, node: INode | IScene): number
    {
        if (!isFinite(node.meta)) {
            throw new Error("info property missing in node");
        }
        // the record holds what the meta saves, as loading normalizes it
        this.read(document.metas[node.meta]);
        this.commit("import");
        this.emit("load");
        return node.meta;
    }

    toDocument(document: IDocument, node: INode | IScene): number
    {
        const store = this.store;
        const data = store?.has(this.id) ? store.record(this.id) : this.data();
        Object.keys(data).forEach(key => data[key] === null && delete data[key]);

        if (Object.keys(data).length) {
            document.metas = document.metas || [];
            return document.metas.push(data as IMeta) - 1;
        }
    }

    /** Writes what changed to the store, as an edit, unless origin says otherwise. Edits that change items in place call it. */
    commit(origin?: string)
    {
        const store = this.store, id = this.id;
        if (!store || this._reading) {
            return;
        }
        const data = this.data();
        if (!store.has(id)) {
            Object.keys(data).length && store.apply({ op: "create", id, type: "meta", parent: this.node.id, fields: data }, origin);
            return;
        }
        const saved = store.record(id);
        const ops = fields
            .filter(field => JSON.stringify(data[field] ?? null) !== JSON.stringify(saved[field] ?? null))
            .map(field => ({ op: "set" as const, id, field, value: data[field] ?? null }));
        ops.length && store.apply(ops, origin);
    }

    /** What the meta saves, copied: the store never shares objects with the collections. */
    protected data(): Fields
    {
        const data: IMeta = {};
        this.collection.length && (data.collection = this.collection.dictionary);
        this.process.length && (data.process = this.process.dictionary);
        this.images.length && (data.images = this.images.items);
        if (this.articles.length) {
            const articles = this.articles.items;
            data.articles = articles.map(article => article.toJSON());
            const lead = articles.indexOf(this.leadArticle);
            lead >= 0 && (data.leadArticle = lead);
        }
        // durations are measured, not saved; empty action fields are left out
        this.audio.length && (data.audio = this.audio.items.map(clip => ({ ...clip, durations: {} })));
        this.actions.length && (data.actions = this.actions.items.map(action => {
            const saved = { ...action };
            [ "animation", "audioId", "annotationId", "actionAnnoId", "triggerDetail", "syncWith" ]
                .forEach(key => saved[key]?.length < 1 && delete saved[key]);
            return saved;
        }));
        return copy(data) as Fields;
    }

    /** Shows saved data: all of it, or the fields given. Callers emit "load" once the record matches. */
    protected read(data: IMeta, only?: Set<string>)
    {
        data = copy(data || {});
        const has = (field: string) => !only || only.has(field);
        const language = this.language;

        this._reading = true;
        try {
            if (has("collection")) {
                this.collection.dictionary = data.collection || {};
                Object.keys(this.collection.get("titles") || {}).forEach(key => language.addLanguage(ELanguageType[key]));
            }
            has("process") && (this.process.dictionary = data.process || {});
            if (has("images")) {
                const images = {};
                (data.images || []).forEach(image => {
                    image.usage ??= "Render";
                    images[image.usage === "Render" ? image.quality : image.uri] = image;
                });
                this.images.dictionary = images;
            }
            if (has("articles") || has("leadArticle")) {
                if (has("articles")) {
                    this.articles.items = (data.articles || []).map(article => Article.fromJSON(article));
                    this.articles.items.forEach(article => {
                        Object.keys(article.data.titles).forEach(key => language.addLanguage(ELanguageType[key]));
                        article.language = language.outs.activeLanguage.value;
                    });
                }
                this.leadArticle = data.leadArticle !== undefined ? this.articles.getAt(data.leadArticle) : null;
            }
            if (has("audio")) {
                const audio = {};
                (data.audio || []).forEach(clip => {
                    clip.captionUris = clip.captionUris || {};
                    clip.durations = {};
                    audio[clip.id] = clip;
                });
                this.audio.dictionary = audio;
            }
            if (has("actions")) {
                let count = 0;
                const actions = {};
                (data.actions || []).forEach(action => {
                    action.name ??= "Action" + count++;
                    action.animation ??= "";
                    action.audioId ??= "";
                    action.speed ??= 1;
                    action.enabled ??= true;
                    actions[action.id] = action;
                });
                this.actions.dictionary = actions;
            }
            this.articles.items.forEach(article => article.on("update", this.onUpdate, this));
        }
        finally {
            this._reading = false;
        }
    }

    protected onUpdate()
    {
        this.articles.items.forEach(article => {
            article.off("update", this.onUpdate, this);
            article.on("update", this.onUpdate, this);
        });
        this.commit();
    }

    /** Shows what undo and other peers change. */
    protected onStoreChange(changes: IChange[], origin: string)
    {
        const store = this.store;
        const changed = changes.filter(change => change.id === this.id).map(change => change.field);
        if (origin !== "local" && origin !== "import" && changed.length) {
            this.read(store.has(this.id) ? store.record(this.id) as IMeta : {}, store.has(this.id) ? new Set(changed) : null);
            this.emit("load");
        }
    }
}

const fields = [ "collection", "process", "images", "articles", "leadArticle", "audio", "actions" ];

function copy<T>(data: T): T
{
    return JSON.parse(JSON.stringify(data));
}
