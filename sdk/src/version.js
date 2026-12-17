"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VERSION = void 0;
/** Version from package.json, filled in by the build. */
exports.VERSION = typeof __SDK_VERSION__ === "string" ? __SDK_VERSION__ : "0.0.0";
