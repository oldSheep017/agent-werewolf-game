import { parseExperiment, runExperiment } from "../server/experiment";

const [scenario = "6", camp = "good", pairs = "10", seed = "123"] =
  process.argv.slice(2);
const options = parseExperiment(
  new URLSearchParams({ scenario, camp, pairs, seed })
);
console.log(JSON.stringify(await runExperiment(options), null, 2));
