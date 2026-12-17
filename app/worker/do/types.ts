import type { AppInfo, DeviceType, HeatPart, LogEvent, ProjectSettings, Props, SessionRecord, VisitorDevice, VisitorGeo } from "../../shared/model";

/** An event after validation and enrichment by the Worker. */
export interface CleanEvent {
  uuid: string;
  name: string;
  ts: number;
  vid: string;
  sid: string;
  pvid: string | null;
  uid: string | null;
  url: string;
  path: string;
  vh: number;
  dh: number;
  dw: number;
  nv: boolean;
  /** Session start (epoch ms) decoded from the time-prefixed session id, clock-corrected; null if not decodable. */
  ss: number | null;
  props: Props | null;
  /** Traffic source, only on $pageview events. */
  src?: { ch: string; rf: string; us: string; um: string; uc: string };
}

export interface ProjectConfig {
  projectId: string;
  settings: ProjectSettings;
  quota: number;
}

export interface IngestBatch {
  cfg: ProjectConfig;
  events: CleanEvent[];
  ua: { browser: string; os: string; device: DeviceType };
  country: string;
  /**
   * IP location and network, device details and (from an app SDK) the app, for the sessions in this upload.
   * Optional: while a deploy rolls out, an older Worker may still send uploads without them.
   */
  geo?: VisitorGeo;
  device?: VisitorDevice | null;
  app?: AppInfo | null;
  /** Visitor first-seen time reported by the tracker. */
  firstSeen: number | null;
  /** Replay frames for one session, still framed as [u32 index][u32 length][gzip bytes]... */
  replay: { sid: string; ss: number | null; data: Uint8Array; frames: number } | null;
}

export interface IngestResult {
  accepted: number;
  quotaExceeded: boolean;
  settings: ProjectSettings;
}

/** What ProjectDO hands to a StoreDO in one flush. */
export interface StoreApply {
  projectId: string;
  day: string;
  retentionDays: number;
  sessions: { id: string; vid: string; uid: string | null; json: string }[];
  logs: { id: string; json: string }[];
  /** Replay frames, already encoded as [u32 index][u32 length][bytes]... */
  replay: { id: string; seq: number; data: Uint8Array }[];
  heat: HeatPart[];
}

export interface OpenSessionState {
  rec: SessionRecord;
  /** Server time of the last event, for idle closing. */
  last: number;
  log: LogEvent[];
  /** pageview id → index in rec.pv */
  pvIds: Record<string, number>;
  /** Recent event uuids for de-duplication. */
  seen: string[];
  /** Replay bytes stored or buffered for this session (capped). */
  rpBytes: number;
  /** Set when the open state changed since the last snapshot. */
  dirty?: boolean;
  /** Open forms on the current page: form id → index in rec.fm */
  forms: Record<string, number>;
}
