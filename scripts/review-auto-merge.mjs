import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { requireSuccessfulQuality } from "./pr-final-merge.mjs";
import {
  currentPr,
  requireIndependentProof,
  reviewPaths,
  run,
  withReviewLock,
} from "./review-flow.mjs";

export function classifyMergePaths(paths) {
  const restricted = paths.filter(
    (path) =>
      path === "prisma/schema.prisma" ||
      ["infra", ".github/workflows", "prisma/migrations"].some(
        (directory) => path === directory || path.startsWith(`${directory}/`),
      ),
  );
  return { eligible: paths.length > 0 && restricted.length === 0, restricted };
}

function gitPaths(...revisions) {
  return execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", ...revisions, "--"],
    {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  )
    .split("\0")
    .filter(Boolean);
}

export function assertMergeSnapshot(pull, main, head, preview) {
  if (
    pull.state !== "open" ||
    pull.draft ||
    pull.base?.ref !== "main" ||
    pull.base.sha !== main ||
    pull.head?.sha !== head ||
    pull.merge_commit_sha !== preview
  )
    throw new Error(
      "PR or main changed. Re-evaluate the current merge preview.",
    );
}

export function assertMergedCommit(commit, main, head, tree) {
  if (
    commit.parents?.length !== 2 ||
    commit.parents[0].sha !== main ||
    commit.parents[1].sha !== head ||
    commit.tree?.sha !== tree
  ) {
    throw new Error(
      `Merged commit ${commit.sha} differs from the verified merge snapshot.`,
    );
  }
}

export function autoMerge(
  pr,
  paths,
  {
    execute = run,
    readPr = currentPr,
    diffPaths = gitPaths,
    qualityProof = requireSuccessfulQuality,
  } = {},
) {
  const api = (repository, path, args = []) =>
    JSON.parse(execute("gh", ["api", `repos/${repository}/${path}`, ...args]));
  const proof = JSON.parse(readFileSync(paths.proofPath, "utf8"));
  if (
    proof.version !== 1 ||
    proof.verdict !== "LGTM" ||
    proof.pr !== pr.number ||
    proof.reviewed_sha !== pr.headRefOid
  ) {
    throw new Error("Current SHA-bound LGTM proof is required.");
  }
  requireIndependentProof(proof, pr);
  if (readPr().headRefOid !== pr.headRefOid)
    throw new Error("PR HEAD changed.");
  const repository = execute("gh", [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "--jq",
    ".nameWithOwner",
  ]);
  execute("git", ["fetch", "--no-tags", "origin", "main"]);
  const main = execute("git", ["rev-parse", "FETCH_HEAD"]);
  const pull = api(repository, `pulls/${pr.number}`);
  if (pull.base?.repo?.full_name !== repository)
    throw new Error("Unexpected PR base repository.");
  assertMergeSnapshot(pull, main, pr.headRefOid, pull.merge_commit_sha);
  if (!pull.merge_commit_sha) throw new Error("Merge preview is unavailable.");
  execute("git", [
    "fetch",
    "--no-tags",
    "origin",
    `refs/pull/${pr.number}/merge`,
  ]);
  const preview = execute("git", ["rev-parse", "FETCH_HEAD"]);
  assertMergeSnapshot(pull, main, pr.headRefOid, preview);
  const changes = classifyMergePaths([
    ...new Set([
      ...diffPaths(`${main}...${pr.headRefOid}`),
      ...diffPaths(main, preview),
    ]),
  ]);
  if (!changes.eligible)
    return {
      status: "held",
      reason: changes.restricted.length
        ? "Manual merge required for restricted paths."
        : "Empty changes.",
      restricted: changes.restricted,
    };
  execute("gh", ["pr", "checks", String(pr.number), "--watch", "--fail-fast"]);
  const quality = qualityProof(repository, pr.number, pr.headRefOid);
  assertMergeSnapshot(quality.pullRequest, main, pr.headRefOid, preview);
  if (execute("git", ["rev-parse", `${preview}^{tree}`]) !== quality.treeSha)
    throw new Error("Quality tree differs from fetched preview.");
  const refreshed = api(repository, `pulls/${pr.number}`);
  assertMergeSnapshot(refreshed, main, pr.headRefOid, preview);
  if (api(repository, "git/ref/heads/main").object.sha !== main)
    throw new Error("main changed before merge.");
  const verifyMerged = (sha) => {
    assertMergedCommit(
      api(repository, `git/commits/${sha}`),
      main,
      pr.headRefOid,
      quality.treeSha,
    );
    return { status: "merged", sha };
  };
  let receiptSha;
  try {
    const result = api(repository, `pulls/${pr.number}/merge`, [
      "--method",
      "PUT",
      "--raw-field",
      `sha=${pr.headRefOid}`,
      "--raw-field",
      "merge_method=merge",
    ]);
    if (result.merged !== true || !/^[0-9a-f]{40}$/.test(result.sha ?? ""))
      throw new Error("Merge response is inconclusive.");
    receiptSha = result.sha;
    return verifyMerged(receiptSha);
  } catch (error) {
    // An unsuccessful response can follow a successful write. Read back the PR
    // before reporting a hold, and never repeat the mutation here.
    let remote;
    try {
      remote = api(repository, `pulls/${pr.number}`);
    } catch {
      return receiptSha
        ? {
            status: "merged_unverified",
            sha: receiptSha,
            reason: error.message,
          }
        : {
            status: "unknown",
            reason: "Merge request and remote PR readback are inconclusive.",
          };
    }
    if (remote.merged === true) {
      const sha = remote.merge_commit_sha;
      if (!/^[0-9a-f]{40}$/.test(sha ?? "")) {
        return {
          status: "merged_unverified",
          sha: receiptSha,
          reason: "Remote PR is merged but its commit SHA is unavailable.",
        };
      }
      try {
        return verifyMerged(sha);
      } catch (verificationError) {
        return {
          status: "merged_unverified",
          sha,
          reason: verificationError.message,
        };
      }
    }
    if (remote.merged === false && !receiptSha) {
      return {
        status: "held",
        reason: "Remote PR confirms it has not been merged.",
      };
    }
    return receiptSha
      ? {
          status: "merged_unverified",
          sha: receiptSha,
          reason: "Merge receipt and remote PR state disagree.",
        }
      : {
          status: "unknown",
          reason: "Remote PR did not confirm the merge outcome.",
        };
  }
}

export function reportAutoMerge(pr, paths) {
  let result;
  try {
    result = autoMerge(pr, paths);
  } catch (error) {
    result = { status: "held", reason: error.message };
  }
  console.log(`AUTO_MERGE_RESULT ${JSON.stringify(result)}`);
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const pr = currentPr();
  const paths = reviewPaths(pr);
  withReviewLock(paths, () => reportAutoMerge(pr, paths));
}
