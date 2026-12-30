import assert from "node:assert/strict";
import {
  AssetExportJob as Job,
  AssetExportArtifact as Artifact,
  AssetExportChunk as Chunk,
  AssetExportEvent as Event,
} from "../../schemas/Assets/AssetExport.schema";
import { runAssetExportQueue } from "./assetExport.worker";

/** Exercise the real queue without connecting to MongoDB or touching private storage. */
async function testQueueRecovery() {
  const logs: unknown[][] = [];
  const restore: Array<() => void> = [];
  function replace(target: any, name: string, stub: Function) {
    const original = target[name];
    target[name] = stub;
    restore.push(() => { target[name] = original; });
  }

  const failure = Object.assign(new Error("private connection string and job contents"), {
    name: "MongoServerError",
    code: 85,
    details: "private object key",
  });
  const init = Promise.reject(failure);
  let missingIndex = true;
  let indexChecks = 0;
  let outage = false;
  let polls = 0;

  function query(filter: { active?: boolean }) {
    return {
      select() { return this; },
      sort() { return this; },
      limit() { return this; },
      async lean() {
        if (filter.active) {
          polls++;
          if (outage) throw Object.assign(new Error("private data"), { name: "MongoNetworkError" });
        }
        return [];
      },
    };
  }

  try {
    for (const level of ["error", "warn", "info"]) {
      replace(console, level, (...args: unknown[]) => logs.push(args));
    }
    for (const model of [Artifact, Chunk, Event]) replace(model, "init", async () => model);
    replace(Job, "init", () => init);
    replace(Job, "diffIndexes", async () => {
      indexChecks++;
      return { toCreate: missingIndex ? [{ company: 1 }] : [], toDrop: [] };
    });
    replace(Job, "find", query);
    replace(Artifact, "find", query);

    await assert.rejects(runAssetExportQueue(), { code: 85 });
    await assert.rejects(runAssetExportQueue(), { code: 85 });
    assert.equal(polls, 0, "Never process jobs without the required indexes");
    assert.equal(logs.length, 1, "Repeated failures still retry, without duplicate alerts");
    assert.deepEqual(logs[0][1], {
      stage: "initialize AssetExportJob",
      type: "MongoServerError",
      code: 85,
      reason: "Index options conflict",
    });

    // The same rejected init promise persists even after the real indexes are available.
    missingIndex = false;
    await runAssetExportQueue();
    await runAssetExportQueue();
    assert.equal(polls, 2);
    assert.equal(indexChecks, 3, "Do not re-read verified indexes on every idle tick");
    assert.equal(logs[2][0], "Asset export worker recovered");

    outage = true;
    await assert.rejects(runAssetExportQueue(), { name: "MongoNetworkError" });
    assert.deepEqual(logs[3][1], { stage: "poll queue", type: "MongoNetworkError" });
    outage = false;
    await runAssetExportQueue();
    assert.equal(logs[4][0], "Asset export worker recovered");
    assert.doesNotMatch(JSON.stringify(logs), /private/);
  } finally {
    restore.reverse().forEach(reset => reset());
  }
}

testQueueRecovery().then(() => {
  console.log("Asset export worker initialization, retry, recovery and safe logging passed");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
