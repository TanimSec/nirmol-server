import { MongoMemoryReplSet } from "mongodb-memory-server-core";

/** A replica set, because transactions need one. Each test file uses its own database in it. */
export default async function setup() {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.TEST_MONGODB_URI = mongo.getUri();
  return () => mongo.stop();
}
