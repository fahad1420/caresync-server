import { seed } from "./seed.js";
import { client } from "./db.js";
await seed();
await client.close();
