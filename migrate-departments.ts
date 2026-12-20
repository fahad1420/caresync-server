import { client, db, c, tx, submissionDb } from "./db.js";
import { isDeepStrictEqual } from "node:util";

const additions = [
  ["Orthopedics", "5fd0f3fe-312e-47ee-941c-e3a94580d545"],
  ["General Medicine", "fef27450-dd1b-4faa-973f-f2715e393a51"],
] as const;
try {
  if (!["caresync_demo", submissionDb].includes(db.databaseName))
    throw Error("Unexpected database");
  const departments = c("departments");
  const result = await tx(async (session) => {
    const read = () =>
      departments.find({}, { session }).sort({ _id: 1 }).toArray();
    const before = await read();
    if (!before.length) throw Error("Expected an existing directory");
    const inserted = [];
    for (const [name, id] of additions) {
      const matches = before.filter(
        (row) => row.name.trim().toLowerCase() === name.toLowerCase(),
      );
      if (matches.length > 1) throw Error("Ambiguous department");
      if (!matches.length) {
        // The existing unique id index prevents concurrent migration duplicates.
        await departments.insertOne(
          { id, name, createdAt: new Date() },
          { session },
        );
        inserted.push(name);
      }
    }
    const after = await read();
    if (
      after.length !== before.length + inserted.length ||
      !before.every((old) => after.some((row) => isDeepStrictEqual(old, row)))
    )
      throw Error("Preservation check failed");
    return {
      before: before.length,
      inserted,
      after: after.length,
      unchanged: before.length,
    };
  });
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(
    "Department migration failed",
    error instanceof Error ? error.name : "unknown",
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
