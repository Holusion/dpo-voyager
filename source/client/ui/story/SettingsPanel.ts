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

import Node from "@ff/graph/Node";
import Property from "@ff/graph/Property";
import System from "@ff/graph/System";

import "@ff/scene/ui/PropertyView";
import "@ff/ui/Button";

import { customElement, html, property } from "@ff/ui/CustomElement";
import Tree from "@ff/ui/Tree";
import { classMap } from "lit-html/directives/class-map";

import CVPoseTask from "../../components/CVPoseTask";
import CVTaskProvider from "../../components/CVTaskProvider";
import NVNode from "../../nodes/NVNode";
import NodeView from "../explorer/NodeView";

////////////////////////////////////////////////////////////////////////////////

/** Properties of the selected node, available independently of the active task. */
@customElement("sv-settings-panel")
export default class SettingsPanel extends NodeView
{
    constructor(system: System)
    {
        super(system);
        this.classList.add("sv-task-view");
    }

    protected get tasks() {
        return this.system.getMainComponent(CVTaskProvider);
    }

    protected connected()
    {
        super.connected();
        this.tasks.on("active-component", this.onUpdate, this);
        this.tasks.on("scoped-components", this.onUpdate, this);
    }

    protected disconnected()
    {
        this.tasks.off("active-component", this.onUpdate, this);
        this.tasks.off("scoped-components", this.onUpdate, this);
        super.disconnected();
    }

    protected render()
    {
        if(!this.activeDocument) {
            return;
        }
        const languageManager = this.activeDocument.setup.language;
        const node = this.activeNode;
        if (!node) {
            return html`<div class="sv-panel-header sv-settings-title"><div class="ff-text">${languageManager.getUILocalizedString("Please select a node to display its properties.")}</div></div>`;
        }

        return html`
            <div class="ff-flex-item-stretch"><div class="ff-scroll-y">
                <div class="sv-panel-header sv-settings-title">
                    ${this.renderTypeIcon(node)}
                    <div class="ff-text ff-ellipsis">${node.displayName}</div>
                    ${node.model ? this.renderPoseButton() : null}
                </div>
                <sv-settings-tree .node=${node}></sv-settings-tree>
            </div></div>`;
    }

    /** The icon the node tree shows for the node's main component; plain nodes show a folder. */
    protected renderTypeIcon(node: NVNode)
    {
        const [icon, className] = node.scene ? [node.scene.icon, "sv-icon-scene"] :
            node.model ? [node.model.icon, "sv-icon-model"] :
            node.light ? [node.light.icon, "sv-icon-light"] :
            node.camera ? [node.camera.icon, "sv-icon-camera"] :
            node.meta ? [node.meta.icon, "sv-icon-meta"] : ["folder", ""];
        // The header keeps one icon element across nodes: a plain class binding would replace the
        // "ff-icon" class the element adds to itself, while classMap only toggles its own classes.
        return html`<ff-icon class=${classMap(className ? { [className]: true } : {})} name=${icon}></ff-icon>`;
    }

    /** The Pose task has no task bar button: it is started here, for the selected model. */
    protected renderPoseButton()
    {
        const tasks = this.tasks;
        const pose = tasks.scopedComponents.find(task => task instanceof CVPoseTask);
        if (!pose) {
            return null;
        }
        const active = tasks.activeComponent === pose;
        return html`<ff-button class="sv-pose-button" icon=${pose.icon}
            text=${this.activeDocument.setup.language.getUILocalizedString(pose.text)} ?selected=${active}
            @click=${() => tasks.activeComponent = active ? null : pose}></ff-button>`;
    }

    protected onActiveNode(previous: NVNode, next: NVNode)
    {
        this.requestUpdate();
    }
}

////////////////////////////////////////////////////////////////////////////////

interface ITreeNode
{
    id: string;
    children: ITreeNode[];
    text: string;
    classes: string;
    property?: Property;
}

@customElement("sv-settings-tree")
export class SettingsTree extends Tree<ITreeNode>
{
    @property({ attribute: false })
    node: NVNode = null;

    protected firstConnected()
    {
        super.firstConnected();
        this.classList.add("ff-property-tree", "sv-settings-tree");
    }

    protected getClasses(treeNode: ITreeNode)
    {
        return treeNode.classes;
    }

    protected update(changedProperties: Map<PropertyKey, unknown>)
    {
        if (changedProperties.has("node")) {
            this.root = this.createNodeTreeNode(this.node);
        }

        super.update(changedProperties);
    }

    protected renderNodeHeader(node: ITreeNode)
    {
        if (!node.property) {
            return html`<div class="ff-text ff-label ff-ellipsis">${node.text}</div>`;
        }

        const component = node.property.group?.linkable;
        const nonEditableProperties: string[] = component["nonEditableProperties"] || [];
        const disabled = nonEditableProperties.includes(node.property.path);

        return html`<sv-property-view .property=${node.property} ?disabled=${disabled}></sv-property-view>`;
    }

    protected createNodeTreeNode(node: Node): ITreeNode
    {
        const components = node.components.getArray().filter(component => component["settingProperties"] && !component.tags.has("no_settings"));

        return {
            id: node.id,
            text: node.displayName,
            classes: "ff-node",
            children: components.map(component => ({
                id: component.id,
                text: component.displayName,
                classes: "ff-component",
                property: null,
                children: this.createPropertyNodes(component["settingProperties"]),
            })),
        };
    }

    protected createPropertyNodes(properties: Property[]): ITreeNode[]
    {
        const root: Partial<ITreeNode> = {
            children: []
        };

        properties.forEach(property => {
            const fragments = property.path.split(".");
            let node = root;

            const count = fragments.length;
            const last = count - 1;

            for (let i = 0; i < count; ++i) {
                const fragment = fragments[i];
                let child = node.children.find(node => node.text === fragment);

                if (!child) {
                    const id = i === last ? property.key : fragment;

                    child = {
                        id,
                        text: fragment,
                        classes: "",
                        children: [],
                        property: i === last ? property : null
                    };
                    node.children.push(child);
                }
                node = child;
            }
        });

        return root.children;
    }
}
