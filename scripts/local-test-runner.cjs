const path = require("node:path");
const { spawnSync } = require("node:child_process");

const projectRoot = path.resolve(__dirname, "..");
const composeArgs = ["compose", "-f", "compose.test.yaml"];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: "inherit",
    ...options,
  });

  if (result.error) {
    console.error(`Could not run ${command}: ${result.error.message}`);
    return 1;
  }

  return result.status ?? 1;
}

function main() {
  const startStatus = run("docker", [...composeArgs, "up", "--detach", "--wait", "postgres"]);
  if (startStatus !== 0) {
    run("docker", [...composeArgs, "stop", "postgres"]);
    return startStatus;
  }

  let testStatus = 1;
  try {
    const npmCliPath = process.env.npm_execpath;
    if (!npmCliPath) {
      console.error("Run this script with `npm run test:local` so it can find the npm CLI.");
    } else {
      testStatus = run(process.execPath, [npmCliPath, "test"], {
        env: {
          ...process.env,
          TEST_DATABASE_URL: "postgresql://postgres:km_test_local@127.0.0.1:5433/que_km_api_test",
        },
      });
    }
  } finally {
    const stopStatus = run("docker", [...composeArgs, "stop", "postgres"]);
    if (testStatus === 0 && stopStatus !== 0) testStatus = stopStatus;
  }

  return testStatus;
}

process.exitCode = main();
