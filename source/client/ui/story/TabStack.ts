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

import CustomElement, { customElement, type PropertyValues } from "@ff/ui/CustomElement";

////////////////////////////////////////////////////////////////////////////////

/** A panel of a stack, shown while its tab is active. */
export class Tab
{
    readonly header = document.createElement("div");
    readonly panel = document.createElement("div");

    private _icon: HTMLElement = null;
    private _label = document.createElement("label");
    private _available = true;

    constructor(readonly stack: TabStack, readonly content: HTMLElement, text: string, icon = "")
    {
        this.header.classList.add("sv-tab");
        this._label.classList.add("ff-text");
        this.header.append(this._label);
        this.header.addEventListener("click", () => {
            this.activate();
            stack.dispatchEvent(new CustomEvent(TabStack.changeEvent, { bubbles: true }));
        });

        this.panel.classList.add("sv-tab-panel");
        content.classList.add("ff-fullsize");
        this.panel.appendChild(content);

        this.text = text;
        this.icon = icon;
    }

    get text() {
        return this._label.textContent;
    }
    set text(text: string) {
        this._label.textContent = text;
    }

    get icon() {
        return this._icon?.getAttribute("name") || "";
    }
    set icon(icon: string) {
        if (!icon) {
            this._icon?.remove();
            this._icon = null;
            return;
        }
        if (!this._icon) {
            this._icon = document.createElement("ff-icon");
            this._icon.classList.add("sv-tab-icon");
            this.header.prepend(this._icon);
        }
        this._icon.setAttribute("name", icon);
    }

    /** An unavailable tab hides; while active, the stack then shows its first available tab instead. */
    get available() {
        return this._available;
    }
    set available(available: boolean) {
        this._available = available;
        this.header.hidden = !available;
        this.stack.requestUpdate();
    }

    get active() {
        return this.stack.activeTab === this;
    }

    activate()
    {
        this.stack.activate(this);
    }
}

/** Tabs over a stack of panels, one of them shown. */
@customElement("sv-tab-stack")
export default class TabStack extends CustomElement
{
    static readonly changeEvent = "sv-tab-change";

    readonly tabs: Tab[] = [];
    readonly header = document.createElement("header");

    private _activeTab: Tab = null;

    get activeTab() {
        return this._activeTab;
    }

    constructor()
    {
        super();
        this.appendChild(this.header);
    }

    addTab(content: HTMLElement, text: string, icon = "")
    {
        const tab = new Tab(this, content, text, icon);
        this.tabs.push(tab);
        this.header.appendChild(tab.header);
        this.appendChild(tab.panel);
        if (!this._activeTab) {
            this.activate(tab);
        }
        else {
            tab.panel.hidden = true;
        }
        return tab;
    }

    protected update(changedProperties: PropertyValues)
    {
        super.update(changedProperties);
        if (this._activeTab && !this._activeTab.available) {
            const tab = this.tabs.find(tab => tab.available);
            if (tab) {
                this.activate(tab);
            }
        }
    }

    activate(tab: Tab)
    {
        if (this._activeTab) {
            this._activeTab.header.removeAttribute("active");
            this._activeTab.panel.hidden = true;
        }
        this._activeTab = tab;
        tab.header.setAttribute("active", "");
        tab.panel.hidden = false;
    }
}
