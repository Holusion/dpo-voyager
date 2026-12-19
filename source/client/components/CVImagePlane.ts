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

import { Fields } from "client/store/RecordStore";
import { FieldMap, readFields, writeFields } from "client/store/setupFields";
import { PlaneGeometry, Mesh, MeshStandardMaterial, SRGBColorSpace, FrontSide, Vector3 } from "three";
import CVModel2 from "./CVModel2";
import { IModel } from "client/schema/model";
import { addCustomMaterialDefines, extendShaders } from "client/shaders/ShaderExtension";
import CRenderer from "@ff/scene/components/CRenderer";

//////////////////////////////////////////////////////////////////

const _vec3 = new Vector3();

export default class CVImagePlane extends CVModel2
{
    static readonly typeName: string = "CVImagePlane";

    static readonly text: string = "ImagePlane";

    private _material: MeshStandardMaterial = null;
    private _geometry: PlaneGeometry = null;
    private _backside: Mesh = null;

    get settingProperties() {
        return [
            this.ins.name,
            this.ins.tags,
            this.ins.visible,
            this.ins.color,
            this.ins.opacity,
            this.ins.doubleSided
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.visible,
            this.ins.opacity,
        ];
    }

    create()
    {
        super.create();
        
        this._geometry = new PlaneGeometry( 100, 100 );
        this._material = new MeshStandardMaterial( {color: 0xffff00, side: FrontSide} );
        addCustomMaterialDefines(this._material);
        extendShaders(this._material);
        const plane = new Mesh( this._geometry, this._material );
        plane.matrixAutoUpdate = false;
        this.addObject3D(plane);
    }

    dispose()
    {
        this._material.map.dispose();
        this._material.dispose();
        this._geometry.dispose();
        super.dispose();
    }

    setImage(uri: string)
    {
        // load image
        this.assetReader.getTexture(uri).then(map => {
            map.colorSpace = SRGBColorSpace;
            this._material.map = map;
            this._material.needsUpdate = true;
            this._geometry.scale(map.width/map.height, 1, 1);
        });
    }

    update(): boolean
    {
        const ins = this.ins;

        if(!this._material.userData?.shader) {
            this.getMainComponent(CRenderer).views.forEach(view => view.render()); // trigger shader compile
        }

        if (ins.color.changed) {
            this._material.color.fromArray(ins.color.value);
        }

        if (ins.opacity.changed) {
            this._material.opacity = ins.opacity.value;
            this._material.transparent = this._material.opacity < 1;
            this._material.needsUpdate = true;
        }

        if (ins.doubleSided.changed) {
            if(ins.doubleSided.value) {
                const backside = this._backside = this.object3D.children[0].clone() as Mesh;
                this.addObject3D(backside);
                backside.scale.z = -1;
                backside.updateMatrix();
            }
            else {
                if(this._backside) {
                    this.removeObject3D(this._backside);
                    this._backside.geometry.dispose();
                    const material = this._backside.material as MeshStandardMaterial;
                    material.map.dispose();
                    material.dispose();
                    this._backside = null;
                }
            }
        }

        super.update();

        return true;
    }

    /** An image plane's fields: a model's, without shadows. */
    static readonly fields: FieldMap = {
        units: [ "localUnits", "cm" ],
        visible: [ "visible?" ],
        tags: [ "tags?" ],
        renderOrder: [ "renderOrder?" ],
        overlayMap: [ "overlayMap?" ],
        translation: [ "position?" ],
    };
    static readonly materialFields: FieldMap = {
        color: [ "color" ],
        opacity: [ "opacity" ],
        doubleSided: [ "doubleSided" ],
    };

    loadAssets(data: IModel)
    {
        if (data.derivatives) {
            this.derivatives.fromJSON(data.derivatives);
            this.setImage(data.derivatives[0].assets[0].uri);
        }
    }

    get assetData(): Partial<IModel>
    {
        return { derivatives: this.derivatives.toJSON() };
    }

    /** An image plane has a material when it isn't plain white, opaque and one-sided. */
    protected readMaterial(material: Fields | undefined)
    {
        material && readFields(this, CVImagePlane.materialFields, material);
    }

    protected writeMaterial(): Fields | null
    {
        const ins = this.ins;
        const plain = ins.color.value.every(n => n === 1) && ins.opacity.value >= 1 && !ins.doubleSided.value;
        return plain ? null : writeFields(this, CVImagePlane.materialFields);
    }

    protected autoLoad(): Promise<void>
    {
        return Promise.resolve();
    }
}