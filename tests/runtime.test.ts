import type { ConnectionProfile, Device, WebInterfaceClient } from "rmcommunication-ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ passwords: [] as string[] }));

vi.mock("rmcommunication-ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("rmcommunication-ts")>();
  return {
    ...actual,
    connectDevice: async (profile: ConnectionProfile) => {
      state.passwords.push(await usedPassword(profile));
      return {
        identity: async () => ({ deviceId: "RM02" }),
        runtimeObservation: async () => ({ uptimeSeconds: 1, xochitlPid: 422, xochitlService: "active" }),
        close: async () => undefined,
      } as unknown as Device;
    },
    connectWebInterfaceOverSsh: async ({ ssh }: { ssh: ConnectionProfile }) => {
      state.passwords.push(await usedPassword(ssh));
      return {
        listDocuments: async () => [{ id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }],
        close: async () => undefined,
      } as unknown as WebInterfaceClient;
    },
  };
});

const { run } = await import("../src/run.js");
const { cliRuntime } = await import("../src/runtime.js");

beforeEach(() => {
  state.passwords.length = 0;
});

describe("cli runtime", () => {
  it("keeps RMCLI_PASSWORD for every connection one command opens", async () => {
    const out: string[] = [];
    const env = environment();
    await run(["device", "status", "--json"], cliRuntime(env, { out: (text) => out.push(text), err: () => undefined }));
    expect(state.passwords).toEqual(["tablet-secret", "tablet-secret"]);
    expect(JSON.parse(out.join(""))).toMatchObject({ documents: 1 });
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
