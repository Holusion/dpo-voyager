/**
* Funded by the Netherlands eScience Center in the context of the
* [Dynamic 3D]{@link https://research-software-directory.org/projects/dynamic3d} project
* and the "Paradata in 3D Scholarship" workshop {@link https://research-software-directory.org/projects/paradata-in-3d-scholarship}
*
* @author Carsten Schnober <c.schnober@esciencecenter.nl>
*/

import { FieldMap, readFields, writeFields } from "client/store/setupFields";
import { Fields } from "client/store/RecordStore";
import CSunLight from "@ff/scene/components/CSunLight";
import { createDayjsUtc } from "@ff/graph/propertyTypes";
import dayjs from "dayjs";
import { TLightType } from "../../schema/document";
import { ICVLight } from "./CVLight";
import NVNode from "client/nodes/NVNode";
import { Vector3 } from "three";
import CVScene from "../CVScene";

const _vec3 = new Vector3();

export default class CVSunLight extends CSunLight implements ICVLight {
    static readonly typeName: string = "CVSunLight";
    /** The document's fields, and the inputs they set. */
    static readonly fields: FieldMap = {
        enabled: [ "enabled" ],
        color: [ "color" ],
        intensity: [ "intensity" ],
        "sun.timezone": [ "timezone" ],
        "sun.latitude": [ "latitude" ],
        "sun.longitude": [ "longitude" ],
        "sun.intensityFactor": [ "intensityFactor" ],
        shadowSize: [ "shadowSize?" ],
        shadowEnabled: [ "shadowEnabled?" ],
        shadowResolution: [ "shadowResolution?" ],
        shadowBlur: [ "shadowBlur?" ],
        shadowIntensity: [ "shadowIntensity?" ],
    };

    /** The fields, and the date and time, read in the document's time zone. */
    fromRecord(data: Fields)
    {
        readFields(this, CVSunLight.fields, data);
        const sun = data.sun as any;
        const zone = (sun?.timezone ?? "").trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
        this.ins.datetime.setValue(sun?.datetime !== undefined
            ? createDayjsUtc(dayjs(sun.datetime).tz(zone).format("YYYY-MM-DDTHH:mm:ss"))
            : this.ins.datetime.schema.preset);
    }

    toRecord(): Fields
    {
        const data = writeFields(this, CVSunLight.fields);
        (data.sun as Fields).datetime = this.ins.datetime.value.tz(this.ins.timezone.value, true).format();
        return data;
    }
    static readonly type: TLightType = "sun";
    static readonly text: string = "Sun";
    static readonly icon: string = "sun";
    static readonly isGraphSingleton = true;


    get settingProperties() {
        return [
            this.ins.enabled,
            this.ins.color,
            this.ins.intensity,
            this.ins.tags,
            this.ins.datetime,
            this.ins.timezone,
            this.ins.latitude,
            this.ins.longitude,
            this.ins.intensityFactor,
            // shadow properties
            this.ins.shadowEnabled,
            this.ins.shadowSize,
            this.ins.shadowResolution,
            this.ins.shadowBlur,
            this.ins.shadowIntensity,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.color,
            this.ins.intensity,
            this.ins.datetime,
            this.ins.timezone,
            this.ins.latitude,
            this.ins.longitude,
            this.ins.intensityFactor,
        ];
    }

    create()
    {
        super.create();
        
        this.light.position.setScalar(0);
        (this.node as NVNode).transform.addTag("no_settings");
    }

    dispose(): void {
        if (this.ins.shadowEnabled.value && this.light.shadow.map) {
            this.light.shadow.map.dispose();
        }

        super.dispose()
    }

    update(context) {
        super.update(context);

        if(this.ins.intensity.changed) {
            const scene = this.getSystemComponent(CVScene);
            _vec3.fromArray(this.transform.ins.position.value);
            _vec3.normalize().multiplyScalar(scene.outs.boundingRadius.value*1.2);
            this.transform.ins.position.setValue(_vec3.toArray());
        }

        return true;
    }
}
