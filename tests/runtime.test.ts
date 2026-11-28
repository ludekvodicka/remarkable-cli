import type { ConnectionProfile, Device, RemarkableSession, WebInterfaceClient } from "rmcommunication-ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ passwords: [] as string[], closes: 0 }));

vi.mock("rmcommunication-ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("rmcommunication-ts")>();
  return {
    ...actual,
    connectSession: async (profile: ConnectionProfile): Promise<RemarkableSession> => {
      state.passwords.push(await usedPassword(profile));
      return {
        host: profile.host,
        fingerprint: `SHA256:${"A".repeat(43)}`,
        device: {
          identity: () => Promise.resolve({ deviceId: "RM02" }),
          runtimeObservation: () => Promise.resolve({ uptimeSeconds: 1, xochitlPid: 422, xochitlService: "active" }),
          close: () => Promise.resolve(undefined),
        } as unknown as Device,
        web: {
          listDocuments: () => Promise.resolve([{ id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }]),
          close: () => Promise.resolve(undefined),
        } as unknown as WebInterfaceClient,
        close: () => {
          state.closes++;
          return Promise.resolve();
        },
      };
    },
  };
});

const { run } = await import("../src/run.js");
const { cliRuntime } = await import("../src/runtime.js");

beforeEach(() => {
  state.passwords.length = 0;
  state.closes = 0;
});

describe("cli runtime", () => {
  it("opens one connection for a command that reads the device and the Web Interface", async () => {
    const out: string[] = [];
    const env = environment();
    await run(["device", "status", "--json"], cliRuntime(env, { out: (text) => out.push(text), err: () => undefined }));
    expect(state.passwords).toEqual(["tablet-secret"]);
    expect(JSON.parse(out.join(""))).toMatchObject({ documents: 1 });
  });

  it("closes that connection when the command releases the lock", async () => {
    const env = environment();
    await run(["device", "status", "--json"], cliRuntime(env, { out: () => undefined, err: () => undefined }));
    expect(state.closes).toBe(1);
  });

  // A watch loop takes the lock per iteration. The connection has to go with it: this tablet leaves
  // WiFi seconds after it sleeps, so a link held across iterations is a dead link.
  it("releases the connection with the lock, so a watch loop reconnects per iteration", async () => {
    const runtime = cliRuntime(environment(), { out: () => undefined, err: () => undefined });

    await runtime.withLock(async () => { await runtime.withDevice(() => Promise.resolve(undefined)); });
    await runtime.withLock(async () => { await runtime.withDevice(() => Promise.resolve(undefined)); });

    expect(state.passwords).toHaveLength(2);
    expect(state.closes).toBe(2);
  });

  it("opens nothing for a command that never touches the tablet", async () => {
    const env = environment();
    await run(["--help"], cliRuntime(env, { out: () => undefined, err: () => undefined }));
    expect(state.passwords).toEqual([]);
    expect(state.closes).toBe(0);
  });

  it("takes RMCLI_PASSWORD out of the environment so child processes never see it", async () => {
    const env = environment();
    await run(["device", "identity", "--json"], cliRuntime(env, { out: () => undefined, err: () => undefined }));
    expect(env.RMCLI_PASSWORD).toBeUndefined();
  });
});

async function usedPassword(profile: ConnectionProfile): Promise<string> {
  if (profile.authentication.kind !== "password") throw new Error(`Unexpected authentication ${profile.authentication.kind}`);
  return await profile.authentication.password();
}

// TEST-NET-1: no real tablet answers there, and the per-host lock file cannot collide with a live run.
function environment(): NodeJS.ProcessEnv {
  return {
    RMCLI_HOST: "192.0.2.7",
    RMCLI_FINGERPRINT: `SHA256:${"A".repeat(43)}`,
    RMCLI_PASSWORD: "tablet-secret",
  };
}
