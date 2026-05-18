import { runSelftest } from "./selftest";

console.log(JSON.stringify(await runSelftest(), null, 2));
