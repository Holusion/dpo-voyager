/**
 * FF Typescript Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import { assert } from "chai";

import { canConvert, getConversionFunction, getElementCopyFunction, getMultiCopyFunction } from "@ff/graph/convert";

////////////////////////////////////////////////////////////////////////////////

export default function() {
    suite("convert", function() {
        test("canConvert", function() {
            assert.isTrue(canConvert("number", "string"));
            assert.isTrue(canConvert("object", "boolean"));
            assert.isFalse(canConvert("number", "object"));
            assert.isFalse(canConvert("object", "number"));
        });

        test("scalar conversions", function() {
            assert.strictEqual(getConversionFunction("number", "string", false)(12, ""), "12");
            assert.strictEqual(getConversionFunction("boolean", "number", false)(true, 0), 1);
            assert.strictEqual(getConversionFunction("string", "number", false)("1.5", 0), 1.5);
            assert.strictEqual(getConversionFunction("string", "number", false)("abc", 0), 0);
            assert.strictEqual(getConversionFunction("number", "boolean", false)(0, true), false);
            const obj = {};
            assert.strictEqual(getConversionFunction("object", "object", false)(obj, null), obj);
            assert.throws(() => getConversionFunction("number", "object", false)(1, null), /illegal value conversion/);
        });

        test("array conversions write into the destination", function() {
            const dst = [ 0, 0 ];
            assert.strictEqual(getConversionFunction("boolean", "number", true)([ true, false ], dst), dst);
            assert.deepStrictEqual(dst, [ 1, 0 ]);
            assert.throws(() => getConversionFunction("object", "number", true)([ {} ], [ 0 ]), /illegal array conversion/);
        });

        test("element copies", function() {
            const convert = getConversionFunction("number", "number", false);
            assert.strictEqual(getElementCopyFunction(-1, -1, convert), convert);
            assert.strictEqual(getElementCopyFunction(2, -1, convert)([ 1, 2, 3 ], 0, convert), 3);
            assert.deepStrictEqual(getElementCopyFunction(-1, 0, convert)(7, [ 1, 2 ], convert), [ 7, 2 ]);
            assert.deepStrictEqual(getElementCopyFunction(0, 1, convert)([ 5, 6 ], [ 1, 2 ], convert), [ 1, 5 ]);
        });

        test("multi copies", function() {
            const convert = getConversionFunction("number", "number", false);
            const single = getElementCopyFunction(-1, -1, convert);
            assert.deepStrictEqual(getMultiCopyFunction(false, true, single)(4, [ 0, 0 ], convert), [ 4, 4 ]);
            assert.strictEqual(getMultiCopyFunction(true, false, single)([ 8, 9 ], 0, convert), 8);
            assert.deepStrictEqual(getMultiCopyFunction(true, true, single)([ 1, 2 ], [ 0, 0, 0 ], convert), [ 1, 2, 1 ]);
        });
    });
};
