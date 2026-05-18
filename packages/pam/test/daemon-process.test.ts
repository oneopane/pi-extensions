import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { discoverPamDaemonEndpoint, PamDaemonLease, readPamDaemonMetadata } from "../src/core/executor/daemonProcess";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-daemon-process-test-")); return new MeshStore(join(root, "store"), root); }

describe("PAM daemon process metadata and lease", () => {
  test("writes discoverable process metadata with heartbeat", async () => {
    const store = await tempStore();
    const lease = new PamDaemonLease(store, { daemonId: "daemon-a", endpoint: "http://127.0.0.1:17777" });

    const metadata = await lease.assertSingleOwner();
    const discovered = await discoverPamDaemonEndpoint(store);

    expect(metadata.daemonId).toBe("daemon-a");
    expect(metadata.endpoint).toBe("http://127.0.0.1:17777");
    expect(metadata.pid).toBe(process.pid);
    expect(discovered).toBe("http://127.0.0.1:17777");
    expect((await readPamDaemonMetadata(store))?.schemaVersion).toBe("1.0.0");
  });

  test("rejects a second live daemon owner", async () => {
    const store = await tempStore();
    await new PamDaemonLease(store, { daemonId: "daemon-a", endpoint: "http://127.0.0.1:17777" }).assertSingleOwner();
    const contender = new PamDaemonLease(store, { daemonId: "daemon-b", endpoint: "http://127.0.0.1:17778", checkPid: () => true });

    await expect(contender.assertSingleOwner()).rejects.toThrow("refusing second daemon");
  });

  test("takes over stale or dead-pid daemon metadata", async () => {
    const store = await tempStore();
    await new PamDaemonLease(store, { daemonId: "daemon-a", endpoint: "http://127.0.0.1:17777" }).assertSingleOwner();
    const takeover = new PamDaemonLease(store, { daemonId: "daemon-b", endpoint: "http://127.0.0.1:17778", staleMs: 30_000, checkPid: () => false });

    const metadata = await takeover.assertSingleOwner();

    expect(metadata.daemonId).toBe("daemon-b");
    expect(await discoverPamDaemonEndpoint(store, { checkPid: () => true })).toBe("http://127.0.0.1:17778");
    const events = await store.readEvents({ eventType: "pam.daemon.lease_taken" });
    expect(events.at(-1)?.outputs?.[0]).toMatchObject({ previousDaemonId: "daemon-a", daemonId: "daemon-b", reason: "dead-pid" });
  });
});
