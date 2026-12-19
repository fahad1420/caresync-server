import { MongoMemoryReplSet } from "mongodb-memory-server-core";
export const cluster = await MongoMemoryReplSet.create({
  replSet: { count: 1 },
});
process.env.MONGO_URI = cluster.getUri("caresync_demo");
const { seed } = await import("./seed.js");
await seed();
export const { server } = await import("./index.js");
console.log("Demo listening", server.address());
