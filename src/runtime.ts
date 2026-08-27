import type { ConnectionProfile } from "rmcommunication-ts";

import {
  deviceProfile,
  readHostFingerprint,
  readSettings,
  withDevice,
  withWebInterface,
  type DeviceSettings,
} from "./connection.js";
import { withDeviceLock } from "./lock.js";
import type { OutputStreams } from "./output.js";
import type { Runtime } from "./run.js";

export function cliRuntime(env: NodeJS.ProcessEnv, streams: OutputStreams): Runtime {
  // Resolved on demand: the mirror and MCP commands read local files only and must run without any
  // RMCLI_HOST or RMCLI_FINGERPRINT in the environment.
  let settings: DeviceSettings | null = null;
  const resolved = () => settings ??= readSettings(env);
  // Built on demand too: `device fingerprint` is the one command that runs before a host key is pinned.
  // Built once per invocation as well: the profile's password provider takes RMCLI_PASSWORD out of the
  // environment, so a second profile would see a cleaned environment and report a missing password
  // whenever one command opens both a device and a Web Interface connection.
  let profile: ConnectionProfile | null = null;
  const pinned = () => profile ??= deviceProfile(resolved(), env);
  return {
    streams,
    withWeb: async (operation) => await withWebInterface(pinned(), resolved().requestTimeoutMs, operation),
    withDevice: async (operation) => await withDevice(pinned(), operation),
    discoverFingerprint: async () => await readHostFingerprint(resolved(), env),
    withLock: async (operation) => await withDeviceLock(resolved().host, operation),
  };
}
