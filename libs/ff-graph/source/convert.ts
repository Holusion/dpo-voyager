/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

export type ValueType = "number" | "boolean" | "string" | "object";

type Convert = (value: any) => any;

const _identity: Convert = value => value;
const _toBoolean: Convert = value => !!value;
const _toString: Convert = value => String(value);
const _parseFloat: Convert = value => parseFloat(value) || 0;
const _booleanToNumber: Convert = value => value ? 1 : 0;

// Converters by source type, then destination type; null if the types can't be converted.
const _converters: Record<ValueType, Record<ValueType, Convert | null>> = {
    "number": { "number": _identity, "boolean": _toBoolean, "string": _toString, "object": null },
    "boolean": { "number": _booleanToNumber, "boolean": _identity, "string": _toString, "object": null },
    "string": { "number": _parseFloat, "boolean": _toBoolean, "string": _identity, "object": null },
    "object": { "number": null, "boolean": _toBoolean, "string": _toString, "object": _identity },
};

function getConversionFunction(sourceType: ValueType, destinationType: ValueType, isArray: boolean)
{
    const convert = _converters[sourceType][destinationType];

    if (!convert) {
        return isArray ?
            (srcVal, dstVal) => { throw new Error(`illegal array conversion from ${typeof srcVal[0]} to ${typeof dstVal[0]}`); } :
            (srcVal, dstVal) => { throw new Error(`illegal value conversion from ${typeof srcVal} to ${typeof dstVal}`); };
    }
    if (!isArray) {
        return (srcVal, dstVal) => convert(srcVal);
    }

    return (srcVal, dstVal) => {
        for (let i = 0, n = dstVal.length; i < n; ++i) {
            dstVal[i] = convert(srcVal[i]);
        }
        return dstVal;
    };
}

function canConvert(sourceType: ValueType, destinationType: ValueType)
{
    return !!_converters[sourceType][destinationType];
}

/**
 * Returns a function copying a value, or one element of an array value (index >= 0),
 * to the destination value or one of its elements.
 */
function getElementCopyFunction(sourceIndex: number, destinationIndex: number, fnConvert)
{
    if (sourceIndex < 0 && destinationIndex < 0) {
        return fnConvert;
    }
    if (destinationIndex < 0) {
        return (srcVal, dstVal, fnConvert) => fnConvert(srcVal[sourceIndex]);
    }
    if (sourceIndex < 0) {
        return (srcVal, dstVal, fnConvert) => {
            dstVal[destinationIndex] = fnConvert(srcVal);
            return dstVal;
        };
    }

    return (srcVal, dstVal, fnConvert) => {
        dstVal[destinationIndex] = fnConvert(srcVal[sourceIndex]);
        return dstVal;
    };
}

function getMultiCopyFunction(sourceIsMulti: boolean, destinationIsMulti: boolean, fnCopy)
{
    if (sourceIsMulti === false) {
        if (destinationIsMulti === false) {
            // single > single
            return fnCopy;
        }
        else {
            // single > multi
            return function(srcVal, dstVal, fnConvert) {
                for (let i = 0, n = dstVal.length; i < n; ++i) {
                    dstVal[i] = fnCopy(srcVal, dstVal[i]);
                }
                return dstVal;
            }
        }
    }
    else {
        if (destinationIsMulti === false) {
            // multi > single
            return function(srcVal, dstVal, fnConvert) {
                if (srcVal.length > 0) {
                    dstVal = fnCopy(srcVal[0], dstVal);
                }
                return dstVal;
            }
        }
        else {
            // multi > multi
            return function(srcVal, dstVal, fnConvert) {
                for (let i = 0, m = srcVal.length, n = dstVal.length; i < n; ++i) {
                    dstVal[i] = fnCopy(srcVal[i % m], dstVal[i]);
                }
                return dstVal;
            }
        }
    }
}

export {
    getConversionFunction,
    canConvert,
    getElementCopyFunction,
    getMultiCopyFunction
};