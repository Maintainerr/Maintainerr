// Runs the `release` config of package.json on semantic-release's own engine.
// The `semantic-release` package itself always installs the whole npm CLI,
// which we would only use to write a version number.
import { parseArgs } from "node:util";
import release, {
  getLogger,
  resolveConfig,
  resolveEnvCi,
} from "@semantic-release/core";

// Any other argument is an error, and never a release.
const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });

const { env, stdout, stderr } = process;
const cwd = process.cwd();
const envCi = resolveEnvCi({ env, cwd });
const context = { cwd, env, stdout, stderr, envCi };
context.logger = getLogger(context);

if (envCi.isPr) {
  context.logger.log("A run for a pull request releases nothing.");
  process.exit();
}

const { options, plugins } = await resolveConfig(
  context,
  // Outside CI it only shows what it would do.
  values["dry-run"] || !envCi.isCi ? { dryRun: true } : {},
  { buildPlugins: true },
);
context.options = options;

try {
  await release({ context, plugins });
} catch {
  // The engine has logged the error, with the secrets masked.
  process.exitCode = 1;
}
