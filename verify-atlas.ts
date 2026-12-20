import { connectionUri } from "./atlas.js";
import { MongoClient } from "mongodb";
const uri = process.env.MONGO_URI || "";
if (
  !URL.canParse(uri) ||
  !uri.startsWith("mongodb+srv://") ||
  !new URL(uri).hostname.endsWith(".mongodb.net") ||
  !["/caresync_demo", "/caresync_submission_demo"].includes(
    new URL(uri).pathname,
  )
) {
  console.error(
    "Configure an Atlas SRV URI targeting an isolated CareSync demo. No writes made.",
  );
  process.exit(1);
}
const id = crypto.randomUUID();
function open() {
  try {
    return new MongoClient(connectionUri(uri), {
      serverSelectionTimeoutMS: 10000,
    });
  } catch {
    console.error("Invalid Atlas connection settings");
    process.exit(1);
  }
}
const writer = open(),
  reader = open();
try {
  await writer.withSession((s) =>
    s.withTransaction(async () => {
      await writer
        .db()
        .collection("integrationChecks")
        .insertOne({ id, createdAt: new Date() }, { session: s });
    }),
  );
  if (!(await reader.db().collection("integrationChecks").findOne({ id })))
    throw Error();
  if (
    !(await reader.db().collection("integrationChecks").deleteOne({ id }))
      .deletedCount
  )
    throw Error();
  console.log("PASS Atlas transaction, independent read and probe cleanup");
} catch {
  console.error(
    "Atlas check failed. Check network access, URI encoding, database user permissions and integrationChecks for an incomplete probe.",
  );
  process.exitCode = 1;
} finally {
  await writer.close();
  await reader.close();
}
