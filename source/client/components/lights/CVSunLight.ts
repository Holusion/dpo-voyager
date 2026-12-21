import CSunLight from "@ff/scene/components/CSunLight";
import { createDayjsUtc } from "@ff/graph/propertyTypes";
import dayjs from "dayjs";
import { Vector3 } from "three";

import { IDocument, INode } from "client/schema/document";
import { DocumentFields } from "client/io/documentFields";
import NVNode from "client/nodes/NVNode";
import CVScene from "../CVScene";
import { CVLight, lightFields, shadowFields } from "./CVLight";

////////////////////////////////////////////////////////////////////////////////

const _vec3 = new Vector3();

const _fields: DocumentFields = {
    ...lightFields,
    ...shadowFields,
    shadowSize: {},
    "sun.timezone": {},
    "sun.latitude": {},
    "sun.longitude": {},
    "sun.intensityFactor": {},
};

export default class CVSunLight extends CVLight(CSunLight, "sun", _fields)
{
    static readonly typeName: string = "CVSunLight";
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

    setFromSavedData()
    {
        super.setFromSavedData();

        // the date and time are saved in the light's time zone
        const ins = this.ins;
        const sun = this._savedDocumentData.sun;
        const zone = (sun?.timezone ?? "").trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
        ins.datetime.copyValue(sun?.datetime !== undefined
            ? createDayjsUtc(dayjs(sun.datetime).tz(zone).format("YYYY-MM-DDTHH:mm:ss"))
            : ins.datetime.schema.preset);
    }

    toDocument(document: IDocument, node: INode): number
    {
        const index = super.toDocument(document, node);
        const ins = this.ins;
        document.lights[index].sun.datetime = ins.datetime.value.tz(ins.timezone.value, true).format();
        return index;
    }
}
