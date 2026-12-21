/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import { TypeOf, Dictionary } from "@ff/core/types";
import Publisher from "@ff/core/Publisher";
import { LitElement, type PropertyValues, type ReactiveController, type ReactiveControllerHost } from "lit";

////////////////////////////////////////////////////////////////////////////////

export { property } from "lit/decorators.js";
export { html, svg, render, type PropertyValues, type TemplateResult } from "lit";
export { repeat } from "lit/directives/repeat.js";

@customElement("ff-custom-element")
export default class CustomElement extends LitElement
{
    static readonly tagName: string = "ff-custom-element";
    static readonly shady: boolean = false;

    private _isFirstConnected = false;
    private _watches: Watch[] = [];

    static setStyle(element: HTMLElement, style: Partial<CSSStyleDeclaration>)
    {
        Object.assign(element.style, style);
    }

    static setAttribs(element: HTMLElement, attribs: Dictionary<string>)
    {
        for (let name in attribs) {
            element.setAttribute(name, attribs[name]);
        }
    }

    get shady()
    {
        return (this.constructor as typeof CustomElement).shady;
    }

    appendTo(parent: Element): this
    {
        parent.appendChild(this);
        return this;
    }

    removeChildren()
    {
        while(this.firstChild) {
            this.removeChild(this.firstChild);
        }
    }

    getChildrenArray()
    {
        return Array.from(this.children);
    }

    appendElement<T extends HTMLElement>(
        type: TypeOf<T> | T, style?: Partial<CSSStyleDeclaration>): T;

    appendElement<K extends keyof HTMLElementTagNameMap>(
        tagName: K, style?: Partial<CSSStyleDeclaration>): HTMLElementTagNameMap[K];

    appendElement(tagOrType, style)
    {
        return this.createElement(tagOrType, style, this);
    }

    createElement<T extends HTMLElement>(
        type: TypeOf<T> | T, style?: Partial<CSSStyleDeclaration>, parent?: Element): T;

    createElement<K extends keyof HTMLElementTagNameMap>(
        tagName: K, style?: Partial<CSSStyleDeclaration>, parent?: Element): HTMLElementTagNameMap[K];

    createElement(tagOrType, style, parent)
    {
        let element;

        if (typeof tagOrType === "string") {
            element = document.createElement(tagOrType);
        }
        else if (tagOrType instanceof HTMLElement) {
            element = tagOrType;
        }
        else {
            element = new tagOrType();
        }

        if (style) {
            Object.assign(element.style, style);
        }
        if (parent) {
            parent.appendChild(element);
        }

        return element;
    }

    setStyle(style: Partial<CSSStyleDeclaration>): this
    {
        CustomElement.setStyle(this, style);
        return this;
    }

    setAttribute(name: string, value: string)
    {
        super.setAttribute(name, value);
        return this;
    }

    setAttributes(attribs: Dictionary<string>): this
    {
        CustomElement.setAttribs(this, attribs);
        return this;
    }

    addClass(...classes: string[]): this
    {
        classes.forEach(klass => this.classList.add(klass));
        return this;
    }

    removeClass(...classes: string[]): this
    {
        classes.forEach(klass => this.classList.remove(klass));
        return this;
    }

    setClass(name: string, state: boolean): this
    {
        if (state) {
            this.classList.add(name);
        }
        else {
            this.classList.remove(name);
        }

        return this;
    }

    hasFocus()
    {
        return document.activeElement === this;
    }

    on<T extends Event>(type: string, listener: (event: T) => any, options?: boolean | AddEventListenerOptions)
    {
        this.addEventListener(type, listener, options);
        return this;
    }

    off<T extends Event>(type: string, listener: (event: T) => any, options?: boolean | AddEventListenerOptions)
    {
        this.removeEventListener(type, listener, options);
        return this;
    }

    connectedCallback()
    {
        if (!this._isFirstConnected) {
            this._isFirstConnected = true;
            this.firstConnected();
        }

        this.connected();

        super.connectedCallback();
    }

    disconnectedCallback()
    {
        super.disconnectedCallback();
        this.disconnected();
    }

    protected createRenderRoot()
    {
        return this.shady ? super.createRenderRoot() : this;
    }

    protected update(changedProperties: PropertyValues)
    {
        // As lit-html 1 did, clear the element before its first render and render before an end
        // marker: elements appended outside of render() (popups, for example) then survive re-renders.
        if (!this.hasUpdated && this.renderRoot === this && this.render !== LitElement.prototype["render"]) {
            const end = document.createComment("");
            this.replaceChildren(end);
            this.renderOptions.renderBefore = end;
        }

        super.update(changedProperties);
    }

    /**
     * Subscribes the element to the listed targets while it is connected; by default, each
     * update requests a render. A target is a publisher, whose "value" events are watched
     * (a property, for example), or a publisher and the events to watch. Empty targets are skipped.
     * The list is read again on connection and by `refreshWatches`.
     */
    protected watch(targets: () => WatchTarget[], callback: (event?: any) => void = this.onUpdate): Watch
    {
        const watch = new Watch(this, targets, callback);
        this._watches.push(watch);
        return watch;
    }

    /** Reads the lists of watched targets again, after what they depend on changed, and requests a render. */
    protected refreshWatches()
    {
        this._watches.forEach(watch => watch.refresh());
    }

    protected firstConnected()
    {
    }

    protected connected()
    {
    }

    protected disconnected()
    {
    }

    protected onUpdate()
    {
        this.requestUpdate();
    }
}

export type WatchTarget = Publisher | [ Publisher, string | string[] ] | null | undefined | false;

/**
 * Keeps an element subscribed to a list of publishers while it is connected.
 * Created by `CustomElement.watch`.
 */
export class Watch implements ReactiveController
{
    protected subscriptions: [ Publisher, string | string[] ][] = [];
    protected isConnected = false;

    constructor(
        protected host: ReactiveControllerHost & object,
        protected targets: () => WatchTarget[],
        protected callback: (event?: any) => void)
    {
        host.addController(this);
    }

    hostConnected()
    {
        this.isConnected = true;
        this.subscribe();
        // events may have been missed while disconnected
        this.host.requestUpdate();
    }

    hostDisconnected()
    {
        this.unsubscribe();
        this.isConnected = false;
    }

    refresh()
    {
        if (this.isConnected) {
            this.unsubscribe();
            this.subscribe();
            this.host.requestUpdate();
        }
    }

    protected subscribe()
    {
        for (const target of this.targets()) {
            const subscription: [ Publisher, string | string[] ] = Array.isArray(target) ? target : target ? [ target, "value" ] : null;
            if (subscription?.[0]) {
                subscription[0].on(subscription[1], this.callback, this.host);
                this.subscriptions.push(subscription);
            }
        }
    }

    protected unsubscribe()
    {
        this.subscriptions.forEach(([ publisher, types ]) => publisher.off(types, this.callback, this.host));
        this.subscriptions = [];
    }
}

export function customElement<T extends CustomElement>(tagName?: string)
{
    return <T extends CustomElement>(constructor: TypeOf<T>) => {
        (constructor as any).tagName = tagName;
        customElements.define((constructor as any).tagName, constructor);
        return constructor as any;
    }
}