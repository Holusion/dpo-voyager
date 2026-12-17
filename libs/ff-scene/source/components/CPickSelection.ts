/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import Component, { IUpdateContext, types } from "@ff/graph/Component";
import ComponentTracker from "@ff/graph/ComponentTracker";
import Node from "@ff/graph/Node";
import CSelection from "@ff/graph/components/CSelection";

import Bracket from "@ff/three/Bracket";
import Axes from "@ff/three/Axes";
import TransformGizmo, { EGizmoAction, IGizmoHandle, IGizmoView } from "@ff/three/TransformGizmo";

import { IPointerEvent, IPointerOverlay } from "../RenderView";

import SpotLightHelper from "@ff/three/lights/SpotLightHelper";
import DirectionalLightHelper from "@ff/three/lights/DirectionalLightHelper";
import PointLightHelper from "@ff/three/lights/PointLightHelper";
import AmbientLightHelper from "@ff/three/lights/AmbientLightHelper";
import RectLightHelper from "@ff/three/lights/RectLightHelper";
import SunLightHelper from "@ff/three/lights/SunLightHelper";

import CObject3D from "./CObject3D";
import CTransform from "./CTransform";
import CRenderer from "./CRenderer";
import { Camera, Euler, EulerOrder, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
////////////////////////////////////////////////////////////////////////////////

const helpers = [
    [DirectionalLightHelper, "DirectionalLight"],
    [PointLightHelper, "PointLight"],
    [SpotLightHelper, "SpotLight"],
    [AmbientLightHelper, "HemisphereLight"],
    [AmbientLightHelper, "AmbientLight"],
    [RectLightHelper, "RectAreaLight"],
    [SunLightHelper, "SunLight"],
] as const;

const _inputs = {
    viewportPicking: types.Boolean("Viewport.Picking", true),
    viewportBrackets: types.Boolean("Viewport.Brackets", true),
    /**
     * Gives selected transforms a gizmo to move and turn them, shown even without brackets,
     * in place of the axes drawn with the brackets.
     */
    viewportGizmo: types.Boolean("Viewport.Gizmo", false),
};

type HelperClass = Object3D & {dispose: ()=>void, update: ()=>void};

const _mat4a = new Matrix4();
const _mat4b = new Matrix4();
const _mat4c = new Matrix4();
const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();

interface IGizmoDrag
{
    transform: CTransform;
    gizmo: TransformGizmo;
    handle: IGizmoHandle;
}

/**
 * Selects the components picked in the viewport and marks the selection there:
 * brackets around objects, and on transforms their axes, or with Viewport.Gizmo
 * a [[TransformGizmo]] to move and turn them.
 */
export default class CPickSelection extends CSelection implements IPointerOverlay
{
    static readonly typeName: string = "CPickSelection";

    ins = this.addInputs<CSelection, typeof _inputs>(_inputs);

    private _brackets_map = new Map<Component, HelperClass>();
    /** Axes or gizmo of each selected transform. */
    private _axes_map = new Map<CTransform, Axes | TransformGizmo>();
    /** The gizmo handle found by the last pointer-down hit test, then the one being dragged. */
    private _gizmoDrag: IGizmoDrag = null;

    protected get renderer() {
        return this.system.getComponent(CRenderer, true);
    }

    create()
    {
        super.create();

        this.system.on<IPointerEvent>("pointer-up", this.onPointerUp, this);
        this.system.on<IPointerEvent>("pointer-hover", this.onGizmoHover, this);
        // pointer events picked on a gizmo come to this component, see hitOverlay()
        this.on<IPointerEvent>(["pointer-down", "pointer-move", "pointer-up"], this.onGizmoPointer, this);
    }

    dispose()
    {
        this.renderer?.pointerOverlays.delete(this);

        this.off<IPointerEvent>(["pointer-down", "pointer-move", "pointer-up"], this.onGizmoPointer, this);
        this.system.off<IPointerEvent>("pointer-hover", this.onGizmoHover, this);
        this.system.off<IPointerEvent>("pointer-up", this.onPointerUp, this);

        super.dispose();
    }

    update()
    {
        const { viewportBrackets, viewportGizmo } = this.ins;

        if (viewportGizmo.changed) {
            // swap the axes and the gizmos
            for (const [ transform, helper ] of [ ...this._axes_map ]) {
                if ((helper instanceof TransformGizmo) !== viewportGizmo.value) {
                    if (this._gizmoDrag?.gizmo === helper) {
                        this.endGizmoDrag();
                    }
                    this.removeTransformHelper(transform);
                    this.addTransformHelper(transform);
                }
            }
        }
        if(viewportBrackets.changed){
            for(let bracket of this._brackets_map.values()){
                bracket.visible = viewportBrackets.value;
            }
            for(let helper of this._axes_map.values()){
                helper.visible = this.isTransformHelperVisible();
            }
        }
        return true;
    }

    protected onSelectNode(node: Node, selected: boolean)
    {
        super.onSelectNode(node, selected);

        const transform = node.typeName === "NVScene" ? node.getComponent(CTransform, true) : node.getComponent(CObject3D, true);
        if (transform) {
            this.updateBracket(transform, selected);
        }
    }

    protected onSelectComponent(component: Component, selected: boolean)
    {
        super.onSelectComponent(component, selected);

        if (component instanceof CObject3D || component instanceof CTransform) {
            this.updateBracket(component, selected);    
        }
    }

    protected onPointerUp(event: IPointerEvent)
    {
        if (!this.ins.viewportPicking.value || !event.isPrimary || event.isDragging) {
            return;
        }

        if (event.component) {
            this.selectComponent(event.component, event.ctrlKey);
        }
        else if (!event.ctrlKey) {
            this.clearSelection();
        }
    }
    tick(ctx:IUpdateContext) :boolean{
        for(let b of this._brackets_map.values()){
            b.update();
        }
        return false;
    }

    protected updateBracket(component: CTransform | CObject3D, selected: boolean)
    {
        if (!component) {
            return;
        }
        //if(!this.ins.viewportBrackets.value) return; //Don't create brackets to be hidden
        const object3D = component.object3D;
        const transform = component.transform;
        if (selected) {
            if (object3D) {
                let bracket :HelperClass;
                if((object3D as any).isLight){
                    
                    let HelperCl = helpers.find(([h,type])=>type === object3D.type)?.[0];
                    if (component.typeName === "CVSunLight" && object3D.type === "DirectionalLight") {
                        HelperCl = SunLightHelper;  // special case because Sunlight also uses a DirectionalLight
                    }

                    if(HelperCl){
                        object3D.updateMatrix();
                        bracket = new HelperCl(object3D as any);
                        /** @bug PointLightHelper doesn't call it internally in  its update() method. */ 
                        bracket.updateWorldMatrix( true, false );
                    }
                }

                if(!bracket){
                    bracket = new Bracket(object3D);
                    bracket.layers.set(1);
                }
                object3D.add(bracket);
                this._brackets_map.set(component, bracket);

                bracket.visible = this.ins.viewportBrackets.value;
            }
            
            if(transform && transform.object3D != object3D && !this._axes_map.has(transform)){
                this.addTransformHelper(transform);
            }
        }
        else {
            if(object3D){
                const bracket = this._brackets_map.get(component);
                if (bracket) {
                    this._brackets_map.delete(component);
                    bracket.removeFromParent();
                    bracket.dispose();
                }
            }
            if(transform){
                this.removeTransformHelper(transform);
            }
        }

        this.changed = true;
    }

    /** The gizmo shows without brackets, the axes only with them. */
    protected isTransformHelperVisible()
    {
        return this.ins.viewportGizmo.value || this.ins.viewportBrackets.value;
    }

    protected addTransformHelper(transform: CTransform)
    {
        let helper: Axes | TransformGizmo;
        if (this.ins.viewportGizmo.value) {
            helper = new TransformGizmo();
            this.renderer?.pointerOverlays.add(this);
        }
        else {
            helper = new Axes(transform.object3D);
        }

        helper.layers.set(1);
        helper.visible = this.isTransformHelperVisible();
        transform.object3D.add(helper);
        this._axes_map.set(transform, helper);
    }

    protected removeTransformHelper(transform: CTransform)
    {
        const helper = this._axes_map.get(transform);
        if (helper) {
            if (this._gizmoDrag?.gizmo === helper) {
                this._gizmoDrag = null;
            }
            this._axes_map.delete(transform);
            helper.removeFromParent();
            helper.dispose();
        }
    }

    /** The gizmos of the selected transforms. */
    protected *gizmos(): Generator<[ CTransform, TransformGizmo ]>
    {
        for (const [ transform, helper ] of this._axes_map) {
            if (helper instanceof TransformGizmo) {
                yield [ transform, helper ];
            }
        }
    }

    hitOverlay(event: IPointerEvent, camera: Camera): Object3D | null
    {
        this._gizmoDrag = null;

        // the other buttons keep panning and zooming the camera
        if (event.source === "mouse" && event.originalEvent.button !== 0) {
            return null;
        }

        const hit = this.findGizmoHandle(event, camera);
        this._gizmoDrag = hit;
        return hit ? hit.gizmo : null;
    }

    /** The gizmo handle under the pointer, if any. */
    protected findGizmoHandle(event: IPointerEvent, camera: Camera): IGizmoDrag | null
    {
        const view = this.getGizmoView(event, camera);
        // fingers cover more than a mouse pointer
        const tolerance = event.source === "touch" ? 16 : 7;

        for (const [transform, gizmo] of this.gizmos()) {
            const handle = gizmo.hitTest(view, event.deviceX, event.deviceY, tolerance);
            if (handle) {
                return { transform, gizmo, handle };
            }
        }

        return null;
    }

    protected getGizmoView(event: IPointerEvent, camera: Camera): IGizmoView
    {
        return { camera, width: event.viewport.width, height: event.viewport.height };
    }

    protected onGizmoHover(event: IPointerEvent)
    {
        if (!this.ins.viewportGizmo.value || this._gizmoDrag?.gizmo.isDragging) {
            return;
        }

        const camera = event.viewport.updateCamera(this.renderer.activeCamera);
        const hit = camera ? this.findGizmoHandle(event, camera) : null;

        let changed = false;
        for (const [ , gizmo ] of this.gizmos()) {
            changed = gizmo.setHighlighted(hit && hit.gizmo === gizmo ? hit.handle : null) || changed;
        }
        if (changed) {
            this.renderer.forceRender();
        }
    }

    protected onGizmoPointer(event: IPointerEvent)
    {
        const drag = this._gizmoDrag;
        if (!drag) {
            return;
        }

        const camera = event.viewport.updateCamera(this.renderer.activeCamera);
        const view = this.getGizmoView(event, camera);

        if (event.type === "pointer-down") {
            if (!event.isPrimary || event.pointerCount > 1) {
                // a second finger: leave the gesture to the camera
                this.endGizmoDrag();
                return;
            }
            if (event.object3D === drag.gizmo && drag.gizmo.beginDrag(drag.handle, view, event.deviceX, event.deviceY)) {
                this.renderer.forceRender();
            }
            event.stopPropagation = true;
        }
        else if (event.type === "pointer-move") {
            if (drag.gizmo.isDragging && event.isPrimary) {
                const matrix = drag.gizmo.dragTo(view, event.deviceX, event.deviceY, event.ctrlKey, _mat4a);
                if (matrix) {
                    this.setTransformFromWorldMatrix(drag.transform, matrix, drag.handle.action !== EGizmoAction.Rotate);
                }
            }
            event.stopPropagation = true;
        }
        else if (event.type === "pointer-up") {
            if (event.pointerCount <= 1) {
                this.endGizmoDrag();
            }
            event.stopPropagation = true;
        }
    }

    protected endGizmoDrag()
    {
        const drag = this._gizmoDrag;
        this._gizmoDrag = null;
        if (drag) {
            drag.gizmo.endDrag();
            drag.gizmo.setHighlighted(null);
            this.renderer.forceRender();
        }
    }

    /**
     * Sets the position or the rotation of a transform for its object to have the given world matrix.
     * Leaves the other properties as they are, so that they don't pick up rounding errors.
     */
    protected setTransformFromWorldMatrix(transform: CTransform, matrix: Matrix4, isMove: boolean)
    {
        const parent = transform.object3D.parent;
        _mat4b.copy(matrix);
        if (parent) {
            parent.updateWorldMatrix(true, false);
            _mat4b.premultiply(_mat4c.copy(parent.matrixWorld).invert());
        }
        _mat4b.decompose(_vec3a, _quat, _vec3b);

        const { position, rotation, order } = transform.ins;

        if (isMove) {
            _vec3a.toArray(position.value);
            position.set();
        }
        else {
            _euler.setFromQuaternion(_quat, order.getOptionText() as EulerOrder);
            _vec3a.setFromEuler(_euler).multiplyScalar(MathUtils.RAD2DEG).toArray(rotation.value);
            rotation.set();
        }
    }
}
