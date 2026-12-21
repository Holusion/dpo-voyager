/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import { Object3D, Vector3, Matrix4, Quaternion, Euler, EulerOrder } from "three";

import math from "@ff/core/math";
import { IPropagatingEvent, ITypedEvent } from "@ff/core/Publisher";

import Component, { ComponentOrType, IComponentEvent, Node, types } from "@ff/graph/Component";

////////////////////////////////////////////////////////////////////////////////

const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();

export { types };

export enum ERotationOrder { XYZ, YZX, ZXY, XZY, YXZ, ZYX }

export interface ICObject3D extends Component
{
    object3D: Object3D;
}

/**
 * Emitted by transforms when a child is added or removed in their tree line, and by the system.
 * @event
 */
export interface IHierarchyEvent extends ITypedEvent<"hierarchy">
{
    add: boolean;
    remove: boolean;
    parent: CTransform;
    child: CTransform;
}

/**
 * Emitted by transforms when a component is added to or removed from a node below them.
 * @event
 */
export interface IChildEvent extends ITypedEvent<"child">
{
    add: boolean;
    remove: boolean;
    component: Component;
}

/**
 * The scene hierarchy: each transform has a parent and children, mirrored in its three.js object.
 * The transformation affects its children as well as the other components of the same node.
 */
export default class CTransform extends Component implements ICObject3D
{
    static readonly typeName: string = "CTransform";

    static readonly transformIns = {
        position: types.Vector3("Transform.Position"),
        rotation: types.Vector3("Transform.Rotation"),
        order: types.Enum("Transform.Order", ERotationOrder),
        scale: types.Scale3("Transform.Scale")
    };

    static readonly transformOuts = {
        matrix: types.Matrix4("Transform.Matrix")
    };

    ins = this.addInputs(CTransform.transformIns);
    outs = this.addOutputs(CTransform.transformOuts);

    private _object3D: Object3D;
    private _parent: CTransform = null;
    private _children: CTransform[] = [];

    constructor(node: Node, id: string)
    {
        super(node, id);

        this._object3D = this.createObject3D();
        this._object3D.matrixAutoUpdate = false;
    }

    get transform(): CTransform {
        return this;
    }

    /**
     * Returns the three.js renderable object wrapped in this component.
     */
    get object3D(): Object3D {
        return this._object3D;
    }

    get parent(): CTransform {
        return this._parent;
    }

    get children(): Readonly<CTransform[]> {
        return this._children;
    }

    /**
     * Returns a reference to the local transformation matrix.
     */
    get matrix(): Readonly<Matrix4> {
        return this._object3D.matrix;
    }

    update(context)
    {
        const object3D = this._object3D;
        const { position, rotation, order, scale } = this.ins;
        const { matrix } = this.outs;

        object3D.position.fromArray(position.value);
        _vec3a.fromArray(rotation.value).multiplyScalar(math.DEG2RAD);
        const orderName = order.getOptionText() as EulerOrder;
        object3D.rotation.setFromVector3(_vec3a, orderName);
        object3D.scale.fromArray(scale.value);
        object3D.updateMatrix();
        object3D.updateWorldMatrix( true, false );

        (object3D.matrix as any).toArray(matrix.value);
        matrix.set();

        return true;
    }

    create()
    {
        super.create();
        this.node.components.on(Component, this.onComponent, this);
    }

    dispose()
    {
        this.node.components.off(Component, this.onComponent, this);

        this._children.slice().forEach(child => child.node.dispose());
        if (this._parent) {
            this._parent.removeChild(this);
        }

        if (this._object3D) {
            // detach all children
            this._object3D.children.slice().forEach(child => this._object3D.remove(child));

            // detach from parent
            if (this._object3D.parent) {
                this._object3D.parent.remove(this._object3D);
            }
        }

        super.dispose();
    }

    setPropertiesFromMatrix(matrix?: Matrix4)
    {
        const silent = !matrix;
        matrix = matrix || this._object3D.matrix;

        const { position, rotation, order, scale } = this.ins;

        matrix.decompose(_vec3a, _quat, _vec3b);
        _vec3a.toArray(position.value);

        const orderName = order.getOptionText() as EulerOrder;
        _euler.setFromQuaternion(_quat, orderName);
        _vec3a.setFromEuler(_euler);
        _vec3a.multiplyScalar(math.RAD2DEG).toArray(rotation.value);

        _vec3b.toArray(scale.value);

        position.set(silent);
        rotation.set(silent);
        scale.set(silent);
    }

    /** Returns a component from the parent node, or with `recursive` from the nearest ancestor that has one. */
    getParentComponent<T extends Component>(componentOrType: ComponentOrType<T>, recursive: boolean): T | undefined
    {
        for (let parent = this._parent; parent; parent = parent._parent) {
            const component = parent.node.components.get(componentOrType, true);
            if (component || !recursive) {
                return component || undefined;
            }
        }
        return undefined;
    }

    /** Whether a child node, or with `recursive` any node below, has a component of the given type. */
    hasChildComponents(componentOrType: ComponentOrType, recursive: boolean): boolean
    {
        return this._children.some(child => child.node.components.has(componentOrType)
            || (recursive && child.hasChildComponents(componentOrType, true)));
    }

    /**
     * Calls the callback for this transform (or, with `includeSiblings`, every component of its node),
     * then for the subtree below, until the callback returns true.
     */
    traverseDown(includeThis: boolean, includeSiblings: boolean, callback: (component: Component) => boolean)
    {
        if (includeThis) {
            const components = includeSiblings ? this.node.components.getArray() : [ this ];
            if (components.some(callback)) {
                return;
            }
        }
        this._children.forEach(child => child.traverseDown(true, includeSiblings, callback));
    }

    /** Emits the event on this transform and its ancestors until one sets `stopPropagation`. */
    propagateUp(event: IPropagatingEvent<string>)
    {
        for (let transform: CTransform = this; transform && !event.stopPropagation; transform = transform._parent) {
            transform.emit(event);
        }
    }

    /** Adds the given transform as a child of this one. */
    addChild(component: CTransform)
    {
        if (component === this || component._parent || component.graph !== this.graph) {
            throw new Error("can't add child: self, already a child, or in another graph");
        }

        component._parent = this;
        this._children.push(component);
        this._object3D.add(component._object3D);
        this.emitHierarchy(true, component);
    }

    /** Removes the given transform from the children of this one. */
    removeChild(component: CTransform)
    {
        if (component._parent !== this) {
            throw new Error("component not a child of this");
        }

        this._object3D.remove(component._object3D);
        this.emitHierarchy(false, component);
        this._children.splice(this._children.indexOf(component), 1);
        component._parent = null;
    }

    toString()
    {
        return super.toString() + ` - children: ${this._children.length}`;
    }

    dump(indent: string = "")
    {
        super.dump(indent);

        if (this._children.length > 0) {
            console.log(indent + "%cChildren", "color: purple");
            this._children.forEach(child => child.node.dump(indent + "  "));
        }
    }

    /** Emits a hierarchy event on this transform, its ancestors, the subtree below it, and the system. */
    protected emitHierarchy(add: boolean, child: CTransform)
    {
        const event: IHierarchyEvent = { type: "hierarchy", add, remove: !add, parent: this, child };
        this.emitUp(event);
        this._children.forEach(c => c.traverseDown(true, false, component => { component.emit(event); return false; }));
        this.system.emit<IHierarchyEvent>(event);
    }

    protected emitUp(event: ITypedEvent<string>)
    {
        for (let transform: CTransform = this; transform; transform = transform._parent) {
            transform.emit(event);
        }
    }

    protected onComponent(event: IComponentEvent)
    {
        if (event.object !== this) {
            this.emitUp(<IChildEvent>{ type: "child", add: event.add, remove: event.remove, component: event.object });
        }
    }

    protected createObject3D()
    {
        let obj = new Object3D();
        obj.name = "Transform";
        return obj;
    }
}
