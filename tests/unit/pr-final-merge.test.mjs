import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  findSuccessfulQualityRunId,
  isSuccessfulQualityRunForPr,
  resolveCurrentMergeTree,
} from "../../scripts/pr-final-merge.mjs";

const repository = "Kay-pht/foodfolio";
const prNumber = 102;
const baseSha = "a".repeat(40);
const headSha = "b".repeat(40);
const treeSha = "c".repeat(40);
const mergeCommitSha = "d".repeat(40);

const pullRequest = {
  state: "open",
  draft: false,
  merge_commit_sha: mergeCommitSha,
  head: { sha: headSha },
  base: { sha: baseSha },
};
const mergeCommit = {
  sha: mergeCommitSha,
  parents: [{ sha: baseSha }, { sha: headSha }],
  tree: { sha: treeSha },
};
const successfulDispatchRun = {
  status: "completed",
  conclusion: "success",
  event: "workflow_dispatch",
  name: "Quality",
  path: ".github/workflows/quality.yml",
  repository: { full_name: repository },
  head_sha: headSha,
  pull_requests: [{ number: prNumber, head: { sha: headSha } }],
};

describe("PR final merge Quality gate", () => {
  it("resolves the exact current GitHub merge-preview tree", () => {
    expect(resolveCurrentMergeTree(pullRequest, mergeCommit, headSha)).toBe(
      treeSha,
    );
  });

  it("rejects a stale merge preview whose base or head no longer matches", () => {
    expect(() =>
      resolveCurrentMergeTree(
        pullRequest,
        {
          ...mergeCommit,
          parents: [{ sha: "e".repeat(40) }, { sha: headSha }],
        },
        headSha,
      ),
    ).toThrow(/merge preview is stale/);
    expect(() =>
      resolveCurrentMergeTree(
        { ...pullRequest, head: { sha: "f".repeat(40) } },
        mergeCommit,
        headSha,
      ),
    ).toThrow(/PR HEAD changed/);
  });

  it("accepts only successful Quality runs associated with the current PR head", () => {
    expect(
      isSuccessfulQualityRunForPr(successfulDispatchRun, {
        repository,
        prNumber,
        headSha,
      }),
    ).toBe(true);
    expect(
      isSuccessfulQualityRunForPr(
        { ...successfulDispatchRun, head_sha: "e".repeat(40) },
        { repository, prNumber, headSha },
      ),
    ).toBe(false);
    expect(
      isSuccessfulQualityRunForPr(
        { ...successfulDispatchRun, conclusion: "failure" },
        { repository, prNumber, headSha },
      ),
    ).toBe(false);
  });

  it("also accepts successful direct pull_request Quality for the current PR", () => {
    expect(
      isSuccessfulQualityRunForPr(
        {
          ...successfulDispatchRun,
          event: "pull_request",
          head_sha: mergeCommitSha,
        },
        { repository, prNumber, headSha },
      ),
    ).toBe(true);
  });

  it("binds the merge gate to the exact-tree proof artifact and its run", () => {
    const runId = 34916528435;
    const loadRun = vi.fn(() => successfulDispatchRun);
    const result = findSuccessfulQualityRunId({
      artifacts: [
        {
          id: 11,
          name: `quality-proof-${"e".repeat(40)}`,
          expired: false,
          workflow_run: { id: 1 },
        },
        {
          id: 12,
          name: `quality-proof-${treeSha}`,
          expired: false,
          workflow_run: { id: runId },
        },
      ],
      loadRun,
      repository,
      prNumber,
      headSha,
      treeSha,
    });

    expect(result).toBe(runId);
    expect(loadRun).toHaveBeenCalledOnce();
    expect(loadRun).toHaveBeenCalledWith(runId);
  });

  it("fails closed when only stale, expired, or unsuccessful proof artifacts exist", () => {
    const loadRun = vi.fn(() => ({
      ...successfulDispatchRun,
      conclusion: "failure",
    }));
    const result = findSuccessfulQualityRunId({
      artifacts: [
        {
          id: 12,
          name: `quality-proof-${treeSha}`,
          expired: true,
          workflow_run: { id: 2 },
        },
        {
          id: 13,
          name: `quality-proof-${treeSha}`,
          expired: false,
          workflow_run: { id: 3 },
        },
      ],
      loadRun,
      repository,
      prNumber,
      headSha,
      treeSha,
    });

    expect(result).toBeUndefined();
    expect(loadRun).toHaveBeenCalledOnce();
    expect(loadRun).toHaveBeenCalledWith(3);
  });
});

import {
  autoMerge,
  classifyMergePaths,
  assertMergeSnapshot,
  assertMergedCommit,
} from "../../scripts/review-auto-merge.mjs";

describe("conditional automatic merge", () => {
  it("allows normal changes and holds restricted or empty changes", () => {
    expect(
      classifyMergePaths([
        "src/infrastructure/db/prisma.ts",
        "ios/View.swift",
        "docs/README.md",
      ]).eligible,
    ).toBe(true);
    for (const path of [
      "infra/terraform/main.tf",
      ".github/workflows/quality.yml",
      "prisma/migrations/initial/migration.sql",
      "prisma/schema.prisma",
    ]) {
      expect(classifyMergePaths(["src/example.ts", path])).toEqual({
        eligible: false,
        restricted: [path],
      });
    }
    expect(classifyMergePaths([]).eligible).toBe(false);
  });
  it("rejects changed base, head, preview or merge outcome", () => {
    const pull = {
      state: "open",
      draft: false,
      base: { ref: "main", sha: "base" },
      head: { sha: "head" },
      merge_commit_sha: "preview",
    };
    expect(() =>
      assertMergeSnapshot(pull, "base", "head", "preview"),
    ).not.toThrow();
    expect(() =>
      assertMergeSnapshot(pull, "other", "head", "preview"),
    ).toThrow();
    expect(() =>
      assertMergeSnapshot(pull, "base", "other", "preview"),
    ).toThrow();
    expect(() => assertMergeSnapshot(pull, "base", "head", "other")).toThrow();
    const commit = {
      sha: "merged",
      parents: [{ sha: "base" }, { sha: "head" }],
      tree: { sha: "tree" },
    };
    expect(() =>
      assertMergedCommit(commit, "base", "head", "tree"),
    ).not.toThrow();
    expect(() => assertMergedCommit(commit, "other", "head", "tree")).toThrow(
      /merged/,
    );
    expect(() => assertMergedCommit(commit, "base", "head", "other")).toThrow(
      /merged/,
    );
  });
});

describe("automatic merge execution", () => {
  it.each([
    "eligible",
    "restricted",
    "rollout",
    "stale",
    "quality failure",
    "wrong reviewer",
  ])(
    "handles %s with a SHA-bound remote merge only when eligible",
    (scenario) => {
      const directory = mkdtempSync(join(tmpdir(), "auto-merge-unit-"));
      const proofPath = join(directory, "proof.json");
      try {
        const pr = { number: prNumber, headRefOid: headSha };
        const mergedSha = "f".repeat(40);
        const pull = {
          state: "open",
          draft: false,
          base: { ref: "main", sha: baseSha, repo: { full_name: repository } },
          head: { sha: headSha },
          merge_commit_sha: mergeCommitSha,
        };
        writeFileSync(
          proofPath,
          JSON.stringify({
            version: 1,
            verdict: "LGTM",
            pr: prNumber,
            reviewed_sha: headSha,
            automation: {
              version: 1,
              reviewedSha: headSha,
              reviewerSession: "reviewer",
              authorSessions: [
                scenario === "wrong reviewer" ? "reviewer" : "author",
              ],
            },
          }),
        );
        let fetched = baseSha;
        const execute = vi.fn((command, args) => {
          if (command === "git") {
            if (args[0] === "fetch") {
              fetched = args.at(-1) === "main" ? baseSha : mergeCommitSha;
              return "";
            }
            if (args[0] === "ls-tree")
              return scenario === "rollout"
                ? ""
                : "scripts/review-auto-merge.mjs";
            if (args[0] === "rev-parse")
              return args[1] === "FETCH_HEAD" ? fetched : treeSha;
          }
          if (args[0] === "repo") return repository;
          if (args[0] === "pr") return "";
          const path = args[1];
          if (path.endsWith(`/pulls/${prNumber}`)) return JSON.stringify(pull);
          if (path.endsWith("git/ref/heads/main"))
            return JSON.stringify({
              object: { sha: scenario === "stale" ? "other" : baseSha },
            });
          if (path.endsWith("/merge"))
            return JSON.stringify({ merged: true, sha: mergedSha });
          if (path.endsWith(`/git/commits/${mergedSha}`))
            return JSON.stringify({
              sha: mergedSha,
              parents: [{ sha: baseSha }, { sha: headSha }],
              tree: { sha: treeSha },
            });
          throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
        });
        const options = {
          execute,
          readPr: () => pr,
          diffPaths: () =>
            scenario === "restricted"
              ? ["prisma/migrations/deleted.sql"]
              : ["src/example.ts"],
          qualityProof: () => {
            if (scenario === "quality failure")
              throw new Error("Quality failed");
            return { pullRequest: pull, treeSha };
          },
        };
        const invoke = () => autoMerge(pr, { proofPath }, options);
        if (scenario === "eligible")
          expect(invoke()).toEqual({ status: "merged", sha: mergedSha });
        else if (["restricted", "rollout"].includes(scenario))
          expect(invoke().status).toBe("held");
        else expect(invoke).toThrow();
        const merges = execute.mock.calls.filter(([, args]) =>
          args[1]?.endsWith("/merge"),
        );
        expect(merges).toHaveLength(scenario === "eligible" ? 1 : 0);
        if (merges.length) expect(merges[0][1]).toContain(`sha=${headSha}`);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );
});
