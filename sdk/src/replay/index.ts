export * from "./types";
export { record, type RecordOptions, type Recorder } from "./record";
export { Player, isPlayable, UnsupportedRecordingError, type PlayerOptions } from "./player";
export { encodeFrame, encodeFrameSync, decodeFrames, decodeReplay, canCompress, type DecodedFrame } from "./frames";
