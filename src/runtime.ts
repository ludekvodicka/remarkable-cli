import type { ConnectionProfile, RemarkableSession } from "rmcommunication-ts";

import {
  deviceProfile,
  openSession,
  readHostFingerprint,
  readSettings,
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
  // environment, so a second profile would see a cleaned environment and report a missing password.
  let profile: Promise<ConnectionProfile> | null = null;
  const pinned = async () => await (profile ??= deviceProfile(resolved(), env));
  // One connection per stretch of locked work, opened by whichever client asks first. It is released
  // with the lock, so a watch loop reconnects per iteration instead of holding a link across the hours
  // the tablet spends asleep.
  let session: Promise<RemarkableSession> | null = null;
  const opened = async (): Promise<RemarkableSession> => {
    session ??= connect().catch((error: unknown) => {
      session = null;
      throw error;
    });
    return await session;
  };
  const connect = async (): Promise<RemarkableSession> => await openSession(await pinned(), resolved().requestTimeoutMs);
  const release = async (): Promise<void> => {
    const pending = session;
    session = null;
    // A connection that never opened has nothing to close, and its failure was already reported to the
    // caller that asked for it.
    if (pending !== null) await pending.then(async (active) => await active.close(), () => undefined);
  };
  return {
    streams,
    withWeb: async (operation) => await operation((await opened()).web),
    withDevice: async (operation) => await operation((await opened()).device),
    discoverFingerprint: async () => await readHostFingerprint(resolved(), env),
    withLock: async (operation) => await withDeviceLock(resolved().host, async () => {
      try {
        return await operation();
      } finally {
        await release();
      }
    }),
    close: release,
  };
}
