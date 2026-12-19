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

import System from "@ff/graph/System";

import "@ff/ui/Button";

import SystemView, { customElement, html, property } from "@ff/scene/ui/SystemView";
import { classMap } from "lit-html/directives/class-map";

import CVStoryApplication, { ESaveState } from "../../components/CVStoryApplication";
import CVCaptureTask from "../../components/CVCaptureTask";
import CVTask from "../../components/CVTask";
import CVTaskProvider, { ETaskMode, IActiveTaskEvent, ITaskSetEvent } from "../../components/CVTaskProvider";
import CVAssetReader from "../../components/CVAssetReader";
import CVDocumentProvider, { IActiveDocumentEvent } from "../../components/CVDocumentProvider";
import CVLanguageManager from "client/components/CVLanguageManager";
import { getFocusableElements } from "client/utils/focusHelpers";


////////////////////////////////////////////////////////////////////////////////

@customElement("sv-task-bar")
export default class TaskBar extends SystemView
{
    /** Sent when the bar folds (detail true) or unfolds (detail false): the screen is narrow while it is folded. */
    static readonly foldEvent = "sv-task-bar-fold";

    protected story: CVStoryApplication = null;
    protected taskProvider: CVTaskProvider = null;
    protected documentProvider: CVDocumentProvider = null;
    private unsubscribeHistory: () => void = null;

    /** The tasks, Download and Exit fold into a menu when the bar has no room for them. */
    @property({ type: Boolean })
    protected folded = false;

    @property({ type: Boolean })
    protected menuOpen = false;

    /** The width the unfolded bar needs, measured when it last overflowed; 0 until then. */
    private unfoldedWidth = 0;
    /** Whether the bar last reported itself folded; it reports once measured. */
    private reportedFolded = false;
    private resizeObserver = new ResizeObserver(() => this.fitContent());

    constructor(system?: System)
    {
        super(system);

        this.story = system.getMainComponent(CVStoryApplication);
        this.taskProvider = system.getMainComponent(CVTaskProvider);
        this.documentProvider = system.getMainComponent(CVDocumentProvider);
    }

    /** The active document's store, which undo and redo act on. */
    protected get store() {
        return this.documentProvider.activeComponent?.store;
    }

    protected get assetReader() {
        return this.system.getMainComponent(CVAssetReader);
    }

    protected get language() {
        return this.system.getComponent(CVLanguageManager);
    }

    protected firstConnected()
    {
        this.classList.add("sv-task-bar");
        this.setAttribute("role", "toolbar");
        this.onkeydown = this.onKeyDown.bind(this);
        this.onShortcut = this.onShortcut.bind(this);
        this.onPointerOutside = this.onPointerOutside.bind(this);
    }

    protected connected()
    {
        this.taskProvider.on<ITaskSetEvent>("scoped-components", this.onContentChange, this);
        this.taskProvider.on<IActiveTaskEvent>("active-component", this.onUpdate, this);
        this.language.outs.uiLanguage.on("value", this.onContentChange, this);
        this.story.outs.saveState.on("value", this.onUpdate, this);
        this.documentProvider.on<IActiveDocumentEvent>("active-component", this.onActiveDocument, this);
        this.onActiveDocument();
        this.resizeObserver.observe(this);
        window.addEventListener("keydown", this.onShortcut);
    }

    protected disconnected()
    {
        this.story.outs.saveState.off("value", this.onUpdate, this);
        this.documentProvider.off<IActiveDocumentEvent>("active-component", this.onActiveDocument, this);
        this.unsubscribeHistory?.();
        this.unsubscribeHistory = null;
        this.taskProvider.off<ITaskSetEvent>("scoped-components", this.onContentChange, this);
        this.taskProvider.off<IActiveTaskEvent>("active-component", this.onUpdate, this);
        this.language.outs.uiLanguage.off("value", this.onContentChange, this);
        this.resizeObserver.disconnect();
        window.removeEventListener("keydown", this.onShortcut);
        this.closeMenu();
    }

    protected render()
    {
        const tasks = this.taskProvider.scopedComponents.filter(task => task.inTaskBar);
        const activeTask = this.taskProvider.activeComponent;
        const taskMode = this.taskProvider.ins.mode.value;
        const taskModeText = this.taskProvider.ins.mode.getOptionText();
        const downloadButtonVisible = taskMode !== ETaskMode.Standalone;
        const exitButtonVisible = taskMode !== ETaskMode.Standalone;
        const languageManager = this.language;
        const saveName = languageManager.getUILocalizedString(taskMode !== ETaskMode.Standalone ? "Save" : "Download");
        // The Save button shows the outcome of the last save for a moment, by its icon and color only:
        // its text stays, so the task bar keeps its layout.
        const saveState = this.story.outs.saveState.value;
        const standalone = taskMode === ETaskMode.Standalone;
        const [saveIcon, saveTitle] =
            saveState === ESaveState.Saved ? ["check", standalone ? "Downloaded" : "Saved"] :
            saveState === ESaveState.Failed ? ["error", standalone ? "Not downloaded" : "Not saved"] :
            saveState === ESaveState.Unconfirmed ? ["warning", "Save not confirmed"] : ["save", null];
        // classMap leaves the classes the button gives itself in place.
        const saveClasses = classMap({
            "sv-save-button": true,
            "sv-save-saved": saveState === ESaveState.Saved,
            "sv-save-failed": saveState === ESaveState.Failed,
            "sv-save-unconfirmed": saveState === ESaveState.Unconfirmed,
        });
        // Capture saves the scene, so it sits with the save commands.
        const capture = tasks.find(task => task instanceof CVCaptureTask);
        const renderTask = (task: CVTask) => html`<ff-button text=${languageManager.getUILocalizedString(task.text)} icon=${task.icon}
            ?selected=${task === activeTask} @click=${() => this.toggleTask(task)}></ff-button>`;
        const saveButton = html`<ff-button class=${saveClasses} text=${saveName} icon=${saveIcon}
            title=${saveTitle ? languageManager.getUILocalizedString(saveTitle) : saveName} @click=${this.onClickSave}></ff-button>`;
        const store = this.store;
        const undoButtons = html`<ff-button icon="undo" title=${languageManager.getUILocalizedString("Undo")} ?disabled=${!store?.canUndo} @click=${this.onClickUndo}></ff-button>
            <ff-button icon="redo" title=${languageManager.getUILocalizedString("Redo")} ?disabled=${!store?.canRedo} @click=${this.onClickRedo}></ff-button>`;
        const downloadButton = downloadButtonVisible ? html`<ff-button text="${languageManager.getUILocalizedString("Download")}" icon="download" @click=${this.onClickDownload}></ff-button>` : null;
        const exitButton = exitButtonVisible ? html`<ff-button text="${languageManager.getUILocalizedString("Exit")}" icon="exit" @click=${this.onClickExit}></ff-button>` : null;

        this.classList.toggle("sv-folded", this.folded);
        if (this.folded) {
            // Capture and Save stay at hand; the tasks and the other commands fold into the menu, which closes once used.
            const menuText = languageManager.getUILocalizedString("Menu");
            return html`
                <img class="sv-story-logo" src=${this.assetReader.getSystemAssetUrl("images/voyager-75grey.svg")} alt="Logo"/>
                <div class="sv-mode ff-text">${taskModeText}</div>
                <div class="sv-spacer"></div>
                <div class="sv-divider"></div>
                <div class="ff-flex-row ff-group">
                    ${undoButtons}
                    ${capture ? renderTask(capture) : null}
                    ${saveButton}
                    <ff-button class="sv-menu-button" icon="bars" title=${menuText} aria-haspopup="menu" aria-expanded=${this.menuOpen ? "true" : "false"}
                        ?selected=${this.menuOpen} @click=${this.onClickMenu}></ff-button>
                </div>
                ${this.menuOpen ? html`<div class="sv-task-menu" role="menu" @click=${this.onClickMenuItem}>
                    ${tasks.filter(task => task !== capture).map(renderTask)}
                    ${downloadButton || exitButton ? html`<div class="sv-menu-divider"></div>` : null}
                    ${downloadButton}
                    ${exitButton}
                </div>` : null}
            `;
        }

        return html`
            <img class="sv-story-logo" src=${this.assetReader.getSystemAssetUrl("images/voyager-75grey.svg")} alt="Logo"/>
            <div class="sv-mode ff-text">${taskModeText}</div>
            <div class="sv-spacer"></div>
            <div class="sv-divider"></div>
            <div class="ff-flex-row ff-group">
                ${tasks.filter(task => task !== capture).map(renderTask)}
            </div>
            <div class="sv-divider"></div>
            <div class="sv-spacer"></div>
            <div class="sv-divider"></div>
            <div class="ff-flex-row ff-group">
                ${undoButtons}
                ${capture ? renderTask(capture) : null}
                ${saveButton}
                ${downloadButton}
                ${exitButton}
            </div>
        `;
    }

    protected updated(changedProperties: Map<PropertyKey, unknown>)
    {
        super.updated(changedProperties);
        if (!this.folded) {
            this.closeMenu();
            // The buttons render their texts after the bar: measure once they have.
            const buttons = Array.from(this.getElementsByTagName("ff-button")) as SystemView[];
            Promise.all(buttons.map(button => button.updateComplete)).then(() => this.fitContent());
        }
    }

    /** Folds the bar when it overflows, and unfolds it when it has the room it needed. */
    protected fitContent()
    {
        if (!this.folded) {
            if (this.scrollWidth > this.clientWidth) {
                this.unfoldedWidth = this.scrollWidth;
                this.folded = true;
            }
        }
        else if (this.unfoldedWidth && this.clientWidth >= this.unfoldedWidth) {
            // Unfolded, the bar measures itself again before it reports.
            this.folded = false;
            return;
        }
        if (this.folded !== this.reportedFolded) {
            this.reportedFolded = this.folded;
            this.dispatchEvent(new CustomEvent(TaskBar.foldEvent, { detail: this.folded, bubbles: true }));
        }
    }

    /** The bar's content changed width: unfold it to measure it again. */
    protected onContentChange()
    {
        this.unfoldedWidth = 0;
        this.folded = false;
        this.requestUpdate();
    }

    protected onClickMenu()
    {
        if (this.menuOpen) {
            this.closeMenu();
        }
        else {
            this.menuOpen = true;
            document.addEventListener("pointerdown", this.onPointerOutside, { capture: true });
        }
    }

    /** A command picked from the menu closes it. */
    protected onClickMenuItem(event: MouseEvent)
    {
        if (event.target instanceof Element && event.target.closest("ff-button")) {
            this.closeMenu();
        }
    }

    protected onPointerOutside(event: PointerEvent)
    {
        const menu = this.querySelector(".sv-task-menu");
        const button = this.querySelector(".sv-menu-button");
        if (event.target instanceof Node && !menu?.contains(event.target) && !button?.contains(event.target)) {
            this.closeMenu();
        }
    }

    protected closeMenu()
    {
        document.removeEventListener("pointerdown", this.onPointerOutside, { capture: true });
        this.menuOpen = false;
    }

    protected toggleTask(task: CVTask)
    {
        this.taskProvider.activeComponent = this.taskProvider.activeComponent === task ? null : task;
    }

    protected onClickSave()
    {
        const task = this.taskProvider.activeComponent;
        if (task instanceof CVCaptureTask && task.savesSceneState) {
            task.ins.saveSceneState.set();
        }
        else {
            this.story.ins.save.set();
        }
    }

    protected onClickDownload()
    {
        this.story.ins.download.set();
    }

    protected onClickExit()
    {
        this.story.ins.exit.set();
    }

    /** Follows the active document's undo history, to enable Undo and Redo. */
    protected onActiveDocument()
    {
        this.unsubscribeHistory?.();
        this.unsubscribeHistory = this.store?.subscribeHistory(() => this.requestUpdate()) ?? null;
        this.requestUpdate();
    }

    protected onClickUndo()
    {
        this.store?.undo();
    }

    protected onClickRedo()
    {
        this.store?.redo();
    }

    /** Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes (Cmd on a Mac), except in a text field, which undoes its own typing. */
    protected onShortcut(e: KeyboardEvent)
    {
        const target = e.composedPath()[0] as HTMLElement;
        if (!(e.ctrlKey || e.metaKey) || e.altKey || target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName)) {
            return;
        }
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
            e.preventDefault();
            key === "y" || e.shiftKey ? this.store?.redo() : this.store?.undo();
        }
    }

    protected onKeyDown(e: KeyboardEvent, id: string)
    {
        if (e.key === "Escape" && this.menuOpen) {
            this.closeMenu();
            (this.querySelector(".sv-menu-button") as HTMLElement)?.focus();
        }
        else if(e.code === "Tab") {
            const buttons = getFocusableElements(this);
            buttons.shift();
            buttons.forEach((element) => element.setAttribute("tabIndex", "-2"))
        }
        else if(e.code === "ArrowLeft" || e.code === "ArrowRight") {
            const currentActive = e.target instanceof Element ? e.target as Element : null;
            if(currentActive) {
                const buttons = getFocusableElements(this);
                let activeIdx = buttons.findIndex((elem) => elem === currentActive);
                activeIdx = e.code === "ArrowRight" ? Math.min(activeIdx + 1, buttons.length - 1) : Math.max(activeIdx - 1, 0);

                const newActive = buttons[activeIdx];
                if(newActive) {
                    (newActive as HTMLElement).focus();
                }
            }
        }
    }
}