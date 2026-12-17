/**
 * FF Typescript Foundation Library
 * Copyright 2020 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import {
    LineSegments,
    LineBasicMaterial,
    BufferGeometry,
    Float32BufferAttribute,
    Color,
} from "three";

////////////////////////////////////////////////////////////////////////////////

export interface IGridProps
{
    size: number;
    mainDivisions: number;
    subDivisions: number;
    mainColor: Color | string | number;
    subColor: Color | string | number;
    /** Draws the axes in the colors given by [[Grid.setAxes]], see [[Grid.axes]] for the defaults. */
    axesEnabled: boolean;
}

/** The colors of the axes drawn on a grid: on its center lines, and across it. */
export interface IGridAxes
{
    /** Color of the center line along the grid's x. */
    x: Color;
    /** Color of the center line along the grid's z. */
    z: Color;
    /** Color of the axis across the grid, along its y, or null to draw none. */
    y: Color | null;
}

/**
 * A grid in the xz plane, centered on the origin, with main lines and finer lines between them.
 */
export default class Grid extends LineSegments
{
    /** The world's axes, for a grid lying flat in the world. */
    static readonly axes: Readonly<IGridAxes> = {
        x: new Color(0xa63b4a),
        z: new Color(0x2f83e1),
        y: new Color(0x6fa21c),
    };

    private _props: IGridProps;
    private _axes: IGridAxes = Grid.axes;
    /** A geometry for each set of axes colors shown, so that views can switch between them. */
    private _geometries = new Map<string, BufferGeometry>();

    constructor(props: IGridProps)
    {
        const material = new LineBasicMaterial({
            color: 0xffffffff,
            vertexColors: true,
        });

        super(undefined, material);
        this.update(props);
    }

    set opacity(value: number) {
        this.material["opacity"] = value;
        this.material["transparent"] = value < 1;
        this.material["needsUpdate"] = true;
    }

    update(props: IGridProps)
    {
        this._props = { ...props };
        this.disposeGeometries();
        this.updateGeometry();
    }

    /** Sets the colors of the axes, when they are enabled. */
    setAxes(axes: IGridAxes)
    {
        this._axes = axes;
        this.updateGeometry();
    }

    dispose()
    {
        this.disposeGeometries();
        (this.material as LineBasicMaterial).dispose();
    }

    protected updateGeometry()
    {
        const axes = this._props.axesEnabled ? this._axes : null;
        const key = axes ? `${axes.x.getHex()}/${axes.z.getHex()}/${axes.y ? axes.y.getHex() : "-"}` : "";

        let geometry = this._geometries.get(key);
        if (!geometry) {
            geometry = Grid.generate(this._props, axes);
            this._geometries.set(key, geometry);
        }
        this.geometry = geometry;
    }

    protected disposeGeometries()
    {
        this._geometries.forEach(geometry => geometry.dispose());
        this._geometries.clear();
    }

    protected static generate(props: IGridProps, axes: IGridAxes | null): BufferGeometry
    {
        const mainColor = new Color(props.mainColor as any);
        const subColor = new Color(props.subColor as any);

        const divisions = props.mainDivisions * props.subDivisions;
        const step = props.size / divisions;
        const halfSize = props.size * 0.5;

        const vertices = [];
        const colors = [];

        for (let i = 0, j = 0; i <= divisions; ++i) {
            const k = -halfSize + i * step;
            // along x, then along z
            vertices.push(-halfSize, 0, k, halfSize, 0, k);
            vertices.push(k, 0, -halfSize, k, 0, halfSize);

            const color = i % props.subDivisions === 0 ? mainColor : subColor;
            const isCenter = axes && i * 2 === divisions;
            const xColor = isCenter ? axes.x : color;
            const zColor = isCenter ? axes.z : color;

            xColor.toArray(colors, j); j += 3;
            xColor.toArray(colors, j); j += 3;
            zColor.toArray(colors, j); j += 3;
            zColor.toArray(colors, j); j += 3;
        }

        if (axes && axes.y) {
            vertices.push(0, -halfSize, 0, 0, halfSize, 0);
            colors.push(...axes.y.toArray(), ...axes.y.toArray());
        }

        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
        geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));

        return geometry;
    }
}
