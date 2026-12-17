/**
 * FF Typescript Foundation Library
 * Copyright 2026 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import {
    Object3D,
    Camera,
    Color,
    Material,
    Matrix4,
    Quaternion,
    Vector2,
    Vector3,
    Vector4,
    Mesh,
    MeshBasicMaterial,
    CircleGeometry,
    ConeGeometry,
    SphereGeometry,
    DoubleSide,
    WebGLRenderer,
    BufferGeometry,
} from "three";

import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial";

////////////////////////////////////////////////////////////////////////////////

/** What a handle of the gizmo does to its target. */
export enum EGizmoAction {
    /** Moves along one axis: the axis lines. */
    Axis,
    /** Moves in the plane of a disk: the inside of the disks. */
    Plane,
    /** Turns around an axis: the border of the disk lying across it. */
    Rotate,
}

export interface IGizmoHandle
{
    action: EGizmoAction;
    /** 0, 1, 2 for x, y, z. For a disk, the axis it lies across. */
    axis: number;
}

/** The camera a gizmo is seen through, and the size of the viewport in CSS pixels. */
export interface IGizmoView
{
    camera: Camera;
    width: number;
    height: number;
}

/** Where the gizmo stands in world space, and how many world units one of its units is. */
interface IFrame
{
    origin: Vector3;
    rotation: Quaternion;
    scale: number;
}

const AXIS_LENGTH = 1;
const ARROW_LENGTH = 0.18;
const ARROW_RADIUS = 0.055;
const DISK_RADIUS = 0.6;
const RING_SEGMENTS = 64;
/** A disk seen closer to edge-on than this (cosine of the angle to the view ray) can't be dragged along. */
const MIN_DISK_FACING = 0.2;
/** A ring seen closer to edge-on than this is turned by dragging across it, not around it. */
const MIN_RING_FACING = 0.25;
/**
 * Seen edge-on, a disk looks like a line along another axis, in the wrong color: disks and
 * their rings fade out from the first facing to the second, and can't be grabbed past half way.
 */
const DISK_FADE_FACING = [ 0.1, 0.3 ];
const DISK_OPACITY = 0.12;
const DISK_HIGHLIGHT_OPACITY = 0.35;

const _axes = [ new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1) ];

const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _vec3c = new Vector3();
const _vec4 = new Vector4();
const _vec2a = new Vector2();
const _vec2b = new Vector2();
const _vec2c = new Vector2();
const _mat4 = new Matrix4();
const _quat = new Quaternion();
const _white = new Color(1, 1, 1);

/** A point on a ring, in gizmo units, for the given axis and angle. */
function ringPoint(axis: number, angle: number, result: Vector3)
{
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    result.set(0, 0, 0);
    result.setComponent(u, Math.cos(angle) * DISK_RADIUS);
    result.setComponent(v, Math.sin(angle) * DISK_RADIUS);
    return result;
}

/** Distance from point p to the segment a-b, in 2D. */
function segmentDistance(p: Vector2, a: Vector2, b: Vector2)
{
    const ab = _vec2c.subVectors(b, a);
    const lengthSq = ab.lengthSq();
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, (p.x - a.x) * ab.x / lengthSq + (p.y - a.y) * ab.y / lengthSq)) : 0;
    const dx = a.x + ab.x * t - p.x, dy = a.y + ab.y * t - p.y;
    return Math.sqrt(dx * dx + dy * dy);
}

/** Signed angle from a to b around axis n. */
function signedAngle(a: Vector3, b: Vector3, n: Vector3)
{
    return Math.atan2(_vec3c.crossVectors(a, b).dot(n), a.dot(b));
}

interface IDrag
{
    handle: IGizmoHandle;
    frame: IFrame;
    /** The target's world matrix when the drag started. */
    startMatrix: Matrix4;
    /** The handle's axis, in world space. */
    direction: Vector3;
    /** Axis: where along the axis the drag started. Plane: the point grabbed. */
    start: Vector3;
    /** Rotate: turn by following the pointer around the ring, or by dragging across it. */
    planar: boolean;
    /** Rotate, planar: the last point of the ring's plane under the pointer, from the origin. */
    lastVector: Vector3;
    /** Rotate, across: where the pointer started, the direction to drag in, and the pixels per radian. */
    startPointer: Vector2;
    screenTangent: Vector2;
    pixelsPerRadian: number;
    angle: number;
}

/**
 * Transform handles of the object it is added to: an arrow along each axis to move along it,
 * and across each axis a disk to move in its plane, with a border to turn around the axis.
 * It keeps the same size on screen whatever the distance and the scale of the object,
 * and is drawn on top of the scene. It does not move the object itself: [[dragTo]] gives
 * the world matrix the object should have, for the caller to apply.
 */
export default class TransformGizmo extends Object3D
{
    /** Length of the axes, in CSS pixels. */
    size = 110;
    /** The largest share of the viewport's shorter side the axes may take. */
    maxViewportShare = 0.3;

    private _axisLines: LineSegments2[] = [];
    private _arrows: Mesh[] = [];
    private _disks: Mesh[] = [];
    private _rings: LineSegments2[] = [];
    private _origin: Mesh;
    private _colors: Color[];
    private _highlighted: IGizmoHandle = null;
    private _drag: IDrag = null;

    constructor(colors: Color[] = [ new Color(0xa63b4a), new Color(0x6fa21c), new Color(0x2f83e1) ])
    {
        super();
        this._colors = colors;

        for (let axis = 0; axis < 3; ++axis) {
            const color = colors[axis];

            const lineGeometry = new LineSegmentsGeometry();
            lineGeometry.setPositions([ 0, 0, 0, ..._vec3a.copy(_axes[axis]).multiplyScalar(AXIS_LENGTH).toArray() ]);
            const line = new LineSegments2(lineGeometry, this.createLineMaterial(color));
            this.addPart(line, 4);
            this._axisLines.push(line);

            const arrow = new Mesh(new ConeGeometry(ARROW_RADIUS, ARROW_LENGTH, 16), this.createMeshMaterial(color, 1));
            // cones point along +y
            arrow.position.copy(_axes[axis]).multiplyScalar(AXIS_LENGTH + ARROW_LENGTH * 0.5);
            arrow.quaternion.setFromUnitVectors(_axes[1], _axes[axis]);
            this.addPart(arrow, 4);
            this._arrows.push(arrow);

            // circles lie in the xy plane
            const disk = new Mesh(new CircleGeometry(DISK_RADIUS, RING_SEGMENTS), this.createMeshMaterial(color, DISK_OPACITY));
            disk.quaternion.setFromUnitVectors(_axes[2], _axes[axis]);
            disk.userData.opacity = DISK_OPACITY;
            this.addPart(disk, 2, axis);
            this._disks.push(disk);

            const positions: number[] = [];
            for (let i = 0; i < RING_SEGMENTS; ++i) {
                ringPoint(axis, i / RING_SEGMENTS * Math.PI * 2, _vec3a).toArray(positions, positions.length);
                ringPoint(axis, (i + 1) / RING_SEGMENTS * Math.PI * 2, _vec3a).toArray(positions, positions.length);
            }
            const ringGeometry = new LineSegmentsGeometry();
            ringGeometry.setPositions(positions);
            const ring = new LineSegments2(ringGeometry, this.createLineMaterial(color));
            ring.userData.opacity = 1;
            this.addPart(ring, 3, axis);
            this._rings.push(ring);
        }

        this._origin = new Mesh(new SphereGeometry(0.045, 12, 8), this.createMeshMaterial(new Color(0xffd633), 1));
        this.addPart(this._origin, 5);
    }

    /** The handle under the pointer or being dragged, drawn brighter. */
    get highlighted() {
        return this._highlighted;
    }

    get isDragging() {
        return !!this._drag;
    }

    /** Draws the given handle brighter. Returns whether this changed anything. */
    setHighlighted(handle: IGizmoHandle | null): boolean
    {
        const previous = this._highlighted;
        if (previous === handle || (previous && handle && previous.action === handle.action && previous.axis === handle.axis)) {
            return false;
        }

        this._highlighted = handle;

        for (let axis = 0; axis < 3; ++axis) {
            const isAxis = !!handle && handle.axis === axis;
            const color = this._colors[axis];

            this.setLineState(this._axisLines[axis], color, isAxis && handle.action === EGizmoAction.Axis);
            this.setLineState(this._rings[axis], color, isAxis && handle.action === EGizmoAction.Rotate);
            const arrowMaterial = this._arrows[axis].material as MeshBasicMaterial;
            arrowMaterial.color.copy(color);
            if (isAxis && handle.action === EGizmoAction.Axis) {
                arrowMaterial.color.lerp(_white, 0.45);
            }
            this._disks[axis].userData.opacity = isAxis && handle.action === EGizmoAction.Plane ? DISK_HIGHLIGHT_OPACITY : DISK_OPACITY;
        }

        return true;
    }

    /**
     * Finds the handle at the given point of the view.
     * @param view The camera and the size of the viewport the gizmo is seen in.
     * @param ndcX, ndcY The point, in normalized device coordinates.
     * @param tolerance How far from the lines a point may be and still grab them, in CSS pixels.
     */
    hitTest(view: IGizmoView, ndcX: number, ndcY: number, tolerance: number): IGizmoHandle | null
    {
        if (!this.isShown(view.camera)) {
            return null;
        }

        const frame = this.computeFrame(view, {} as IFrame);
        if (!frame) {
            return null;
        }

        const pointer = _vec2a.set(ndcX * view.width * 0.5, ndcY * view.height * 0.5);
        let best: IGizmoHandle = null;
        let bestDistance = tolerance;

        for (let axis = 0; axis < 3; ++axis) {
            // the axis, with its arrow
            const a = this.toScreen(view, frame, _vec3a.set(0, 0, 0), _vec2b);
            const b = this.toScreen(view, frame, _vec3a.copy(_axes[axis]).multiplyScalar(AXIS_LENGTH + ARROW_LENGTH), new Vector2());
            // seen end-on, an axis can't be dragged along
            if (a && b && a.distanceTo(b) > tolerance * 2) {
                const distance = segmentDistance(pointer, a, b);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    best = { action: EGizmoAction.Axis, axis };
                }
            }

            // the border of the disk across it, unless it is faded out
            const distance = this.diskVisibility(view, frame, axis) < 0.5 ? Infinity : this.ringDistance(view, frame, axis, pointer);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = { action: EGizmoAction.Rotate, axis };
            }
        }

        if (best) {
            return best;
        }

        // the inside of the disks: the nearest one in front
        const rayOrigin = new Vector3(), rayDirection = new Vector3();
        this.getRay(view.camera, ndcX, ndcY, rayOrigin, rayDirection);
        let nearest = Infinity;

        for (let axis = 0; axis < 3; ++axis) {
            const normal = _vec3b.copy(_axes[axis]).applyQuaternion(frame.rotation);
            const point = this.intersectPlane(rayOrigin, rayDirection, frame.origin, normal, MIN_DISK_FACING, _vec3a);
            if (point) {
                const distance = point.distanceTo(rayOrigin);
                if (point.distanceTo(frame.origin) < DISK_RADIUS * frame.scale && distance < nearest) {
                    nearest = distance;
                    best = { action: EGizmoAction.Plane, axis };
                }
            }
        }

        return best;
    }

    /**
     * Starts dragging a handle from the given point of the view.
     * @param handle A handle found by [[hitTest]] at that point.
     */
    beginDrag(handle: IGizmoHandle, view: IGizmoView, ndcX: number, ndcY: number): boolean
    {
        this._drag = null;

        const frame = this.computeFrame(view, { origin: new Vector3(), rotation: new Quaternion(), scale: 0 });
        if (!frame || !this.parent) {
            return false;
        }

        this.parent.updateWorldMatrix(true, false);

        const drag: IDrag = {
            handle,
            frame,
            startMatrix: this.parent.matrixWorld.clone(),
            direction: _axes[handle.axis].clone().applyQuaternion(frame.rotation),
            start: new Vector3(),
            planar: true,
            lastVector: new Vector3(),
            startPointer: new Vector2(ndcX * view.width * 0.5, ndcY * view.height * 0.5),
            screenTangent: new Vector2(),
            pixelsPerRadian: 1,
            angle: 0,
        };

        const rayOrigin = new Vector3(), rayDirection = new Vector3();
        this.getRay(view.camera, ndcX, ndcY, rayOrigin, rayDirection);

        if (handle.action === EGizmoAction.Axis) {
            const t = this.closestOnLine(rayOrigin, rayDirection, frame.origin, drag.direction);
            if (t === null) {
                return false;
            }
            drag.start.set(t, 0, 0);
        }
        else if (handle.action === EGizmoAction.Plane) {
            if (!this.intersectPlane(rayOrigin, rayDirection, frame.origin, drag.direction, MIN_DISK_FACING, drag.start)) {
                return false;
            }
        }
        else {
            const point = this.intersectPlane(rayOrigin, rayDirection, frame.origin, drag.direction, MIN_RING_FACING, _vec3a);
            if (point) {
                drag.lastVector.subVectors(point, frame.origin);
            }
            else {
                // seen almost edge-on: turn by dragging across the axis, the way the grabbed point goes
                drag.planar = false;
                const center = this.toScreen(view, frame, _vec3a.set(0, 0, 0), new Vector2());
                const tip = this.toScreen(view, frame, _vec3a.copy(_axes[handle.axis]), new Vector2());
                if (!center || !tip || center.distanceTo(tip) === 0) {
                    return false;
                }
                const across = drag.screenTangent.subVectors(tip, center).normalize();
                across.set(-across.y, across.x);

                const grabbed = this.nearestRingPoint(view, frame, handle.axis, drag.startPointer, new Vector3());
                const a = this.toScreen(view, frame, grabbed, new Vector2());
                const tangent = _vec3b.crossVectors(_axes[handle.axis], grabbed).multiplyScalar(0.01);
                const b = this.toScreen(view, frame, grabbed.add(tangent), new Vector2());
                if (a && b && b.sub(a).dot(across) < 0) {
                    across.negate();
                }
                drag.pixelsPerRadian = DISK_RADIUS * this.getSizePixels(view);
            }
        }

        this._drag = drag;
        this.setHighlighted(handle);
        return true;
    }

    /**
     * The world matrix the gizmo's object should have for the pointer to be at the given point.
     * @param snap Turns by steps of 15 degrees.
     * @returns The matrix, or null when the point can't be reached, for example
     * in a plane seen edge-on.
     */
    dragTo(view: IGizmoView, ndcX: number, ndcY: number, snap: boolean, result: Matrix4): Matrix4 | null
    {
        const drag = this._drag;
        if (!drag) {
            return null;
        }

        const { frame, direction } = drag;
        const rayOrigin = _vec3a, rayDirection = _vec3b;
        this.getRay(view.camera, ndcX, ndcY, rayOrigin, rayDirection);

        if (drag.handle.action === EGizmoAction.Axis) {
            const t = this.closestOnLine(rayOrigin, rayDirection, frame.origin, direction);
            if (t === null) {
                return null;
            }
            const offset = new Vector3().copy(direction).multiplyScalar(t - drag.start.x);
            return result.makeTranslation(offset.x, offset.y, offset.z).multiply(drag.startMatrix);
        }

        if (drag.handle.action === EGizmoAction.Plane) {
            const point = this.intersectPlane(rayOrigin, rayDirection, frame.origin, direction, 0.01, new Vector3());
            if (!point) {
                return null;
            }
            point.sub(drag.start);
            return result.makeTranslation(point.x, point.y, point.z).multiply(drag.startMatrix);
        }

        if (drag.planar) {
            const point = this.intersectPlane(rayOrigin, rayDirection, frame.origin, direction, 0.01, new Vector3());
            if (!point) {
                return null;
            }
            point.sub(frame.origin);
            // add up the steps so turns past half a revolution keep going
            drag.angle += signedAngle(drag.lastVector, point, direction);
            drag.lastVector.copy(point);
        }
        else {
            const pointer = _vec2a.set(ndcX * view.width * 0.5, ndcY * view.height * 0.5).sub(drag.startPointer);
            drag.angle = pointer.dot(drag.screenTangent) / drag.pixelsPerRadian;
        }

        let angle = drag.angle;
        if (snap) {
            const step = Math.PI / 12;
            angle = Math.round(angle / step) * step;
        }

        // turn around the object's origin
        const origin = frame.origin;
        _quat.setFromAxisAngle(direction, angle);
        result.makeTranslation(origin.x, origin.y, origin.z);
        result.multiply(_mat4.makeRotationFromQuaternion(_quat));
        result.multiply(_mat4.makeTranslation(-origin.x, -origin.y, -origin.z));
        return result.multiply(drag.startMatrix);
    }

    endDrag()
    {
        this._drag = null;
    }

    update()
    {
    }

    dispose()
    {
        this.traverse(object => {
            const part = object as Mesh;
            if (part !== this as any && part.geometry) {
                (part.geometry as BufferGeometry).dispose();
                (part.material as Material).dispose();
            }
        });
    }

    protected createLineMaterial(color: Color)
    {
        return new LineMaterial({
            color: color.getHex(),
            linewidth: 2,
            worldUnits: false,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
            transparent: true,
        });
    }

    protected createMeshMaterial(color: Color, opacity: number)
    {
        return new MeshBasicMaterial({
            color,
            opacity,
            transparent: true,
            side: DoubleSide,
            forceSinglePass: true,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
        });
    }

    protected setLineState(line: LineSegments2, color: Color, highlighted: boolean)
    {
        const material = line.material as LineMaterial;
        material.color.copy(color);
        if (highlighted) {
            material.color.lerp(_white, 0.45);
        }
        material.linewidth = highlighted ? 3.5 : 2;
    }

    /**
     * Adds a part drawn in the gizmo's own frame (see [[computeFrame]]): its matrix places it
     * in that frame, and its world matrix is worked out again for each camera it is drawn with.
     * @param diskAxis For a disk or its ring, the axis across it: the part fades out
     * when the disk is seen edge-on, from its opacity in userData.
     */
    protected addPart(part: Mesh | LineSegments2, renderOrder: number, diskAxis?: number)
    {
        part.renderOrder = renderOrder;
        part.frustumCulled = false;
        part.layers.set(1);
        part.updateMatrix();
        part.matrixAutoUpdate = false;

        const ownBeforeRender = part.onBeforeRender;
        const frame: IFrame = { origin: new Vector3(), rotation: new Quaternion(), scale: 0 };
        const view: IGizmoView = { camera: null, width: 0, height: 0 };

        part.onBeforeRender = (renderer: WebGLRenderer, scene, camera, geometry, material, group) => {
            renderer.getViewport(_vec4);
            view.camera = camera;
            view.width = _vec4.z;
            view.height = _vec4.w;

            if (this.computeFrame(view, frame)) {
                if (diskAxis !== undefined) {
                    (material as Material).opacity = part.userData.opacity * this.diskVisibility(view, frame, diskAxis);
                }
                _vec3a.setScalar(frame.scale);
                part.matrixWorld.compose(frame.origin, frame.rotation, _vec3a).multiply(part.matrix);
            }

            ownBeforeRender.call(part, renderer, scene, camera, geometry, material, group);
        };

        this.add(part);
    }

    /**
     * How much of a disk shows, from 0 to 1, by how much it faces the view: none edge-on.
     * @param axis The axis across the disk.
     */
    protected diskVisibility(view: IGizmoView, frame: IFrame, axis: number)
    {
        const camera = view.camera;
        const normal = _vec3b.copy(_axes[axis]).applyQuaternion(frame.rotation);

        // the direction the view looks at the gizmo in: the same everywhere in an orthographic view
        const direction = camera.projectionMatrix.elements[15] === 1
            ? _vec3c.set(0, 0, -1).transformDirection(camera.matrixWorld)
            : _vec3c.setFromMatrixPosition(camera.matrixWorld).sub(frame.origin).normalize();

        const [ hidden, shown ] = DISK_FADE_FACING;
        const t = Math.min(Math.max((Math.abs(normal.dot(direction)) - hidden) / (shown - hidden), 0), 1);
        return t * t * (3 - 2 * t);
    }

    /** Whether the gizmo and all its parents are visible, and the camera shows its layer. */
    protected isShown(camera: Camera)
    {
        if (!this._origin.layers.test(camera.layers)) {
            return false;
        }
        for (let object: Object3D = this; object; object = object.parent) {
            if (!object.visible) {
                return false;
            }
        }
        return true;
    }

    protected getSizePixels(view: IGizmoView)
    {
        return Math.min(this.size, this.maxViewportShare * Math.min(view.width, view.height));
    }

    /**
     * The gizmo stands at its parent's origin, turned like the parent but not scaled with it:
     * its size is set for it to look the same size in every view.
     */
    protected computeFrame(view: IGizmoView, frame: IFrame): IFrame | null
    {
        const parent = this.parent;
        if (!parent || !view.camera || !(view.height > 0)) {
            return null;
        }

        frame.origin = frame.origin || new Vector3();
        frame.rotation = frame.rotation || new Quaternion();
        parent.matrixWorld.decompose(frame.origin, frame.rotation, _vec3c);

        // world units per pixel at the origin, from the vertical scale of the projection
        const camera = view.camera;
        _vec4.set(frame.origin.x, frame.origin.y, frame.origin.z, 1)
            .applyMatrix4(camera.matrixWorldInverse)
            .applyMatrix4(camera.projectionMatrix);
        const w = _vec4.w;
        const yScale = camera.projectionMatrix.elements[5];
        if (!(w > 0) || !yScale) {
            return null;
        }

        frame.scale = this.getSizePixels(view) * 2 * w / (yScale * view.height);
        return frame;
    }

    /** Projects a point given in gizmo units, to CSS pixels from the center of the viewport. */
    protected toScreen(view: IGizmoView, frame: IFrame, point: Vector3, result: Vector2): Vector2 | null
    {
        _vec4.set(point.x, point.y, point.z, 0).multiplyScalar(frame.scale);
        _vec3c.set(_vec4.x, _vec4.y, _vec4.z).applyQuaternion(frame.rotation).add(frame.origin);
        _vec4.set(_vec3c.x, _vec3c.y, _vec3c.z, 1)
            .applyMatrix4(view.camera.matrixWorldInverse)
            .applyMatrix4(view.camera.projectionMatrix);
        if (!(_vec4.w > 0)) {
            return null;
        }
        return result.set(_vec4.x / _vec4.w * view.width * 0.5, _vec4.y / _vec4.w * view.height * 0.5);
    }

    /** Distance in pixels from the pointer to the border of a disk. */
    protected ringDistance(view: IGizmoView, frame: IFrame, axis: number, pointer: Vector2)
    {
        let distance = Infinity;
        const a = new Vector2(), b = new Vector2();
        let hasPrevious = !!this.toScreen(view, frame, ringPoint(axis, 0, _vec3b), a);

        for (let i = 1; i <= RING_SEGMENTS; ++i) {
            const hasNext = !!this.toScreen(view, frame, ringPoint(axis, i / RING_SEGMENTS * Math.PI * 2, _vec3b), b);
            if (hasPrevious && hasNext) {
                distance = Math.min(distance, segmentDistance(pointer, a, b));
            }
            a.copy(b);
            hasPrevious = hasNext;
        }

        return distance;
    }

    /** The point of a disk's border nearest to the pointer on screen, in gizmo units. */
    protected nearestRingPoint(view: IGizmoView, frame: IFrame, axis: number, pointer: Vector2, result: Vector3)
    {
        let nearest = Infinity;
        const steps = RING_SEGMENTS * 4;

        for (let i = 0; i < steps; ++i) {
            const angle = i / steps * Math.PI * 2;
            const screen = this.toScreen(view, frame, ringPoint(axis, angle, _vec3b), _vec2b);
            const distance = screen ? screen.distanceTo(pointer) : Infinity;
            if (distance < nearest) {
                nearest = distance;
                ringPoint(axis, angle, result);
            }
        }

        return result;
    }

    /** The ray through the given point of the view, in world space. Works with both projections. */
    protected getRay(camera: Camera, ndcX: number, ndcY: number, origin: Vector3, direction: Vector3)
    {
        origin.set(ndcX, ndcY, -1).unproject(camera);
        direction.set(ndcX, ndcY, 1).unproject(camera).sub(origin).normalize();
    }

    /**
     * Where the ray meets the plane, or null when it meets it behind its origin, or
     * closer to edge-on than the given cosine.
     */
    protected intersectPlane(rayOrigin: Vector3, rayDirection: Vector3,
        planeOrigin: Vector3, planeNormal: Vector3, minFacing: number, result: Vector3): Vector3 | null
    {
        const facing = rayDirection.dot(planeNormal);
        if (Math.abs(facing) < minFacing) {
            return null;
        }
        const t = _vec3c.subVectors(planeOrigin, rayOrigin).dot(planeNormal) / facing;
        if (t < 0) {
            return null;
        }
        return result.copy(rayDirection).multiplyScalar(t).add(rayOrigin);
    }

    /**
     * How far along the line (origin + t * direction, direction of unit length)
     * its closest point to the ray is, or null when they are about parallel.
     */
    protected closestOnLine(rayOrigin: Vector3, rayDirection: Vector3, lineOrigin: Vector3, lineDirection: Vector3): number | null
    {
        const b = rayDirection.dot(lineDirection);
        const denominator = 1 - b * b;
        if (denominator < 1e-6) {
            return null;
        }
        const w = _vec3c.subVectors(lineOrigin, rayOrigin);
        const d = rayDirection.dot(w);
        const e = lineDirection.dot(w);
        return (b * d - e) / denominator;
    }
}
