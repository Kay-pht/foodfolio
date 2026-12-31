import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisError,
  type LocalMediaItem,
  type MediaCollection,
  type MediaRetriever,
  type TemporaryMediaStore,
} from "../../src/application/analysis/types.js";
import {
  downloadInstagramAsset,
  parseInstagramMediaMetadata,
  YtDlpInstagramMediaRetriever,
  type InstagramMediaAsset,
} from "../../src/infrastructure/instagram/yt-dlp-instagram-media-retriever.js";

const config = {
  binaryPath: "/usr/local/bin/yt-dlp",
  maxAttempts: 2,
  attemptTimeoutMs: 45_000,
  retryBaseSeconds: 1,
  maxRetrySeconds: 1,
};

const temporaryDirectories: string[] = [];

function createMediaStore(
  dispose: () => Promise<void> = async () => {},
): TemporaryMediaStore {
  return {
    publish: vi.fn(async (item: LocalMediaItem) => ({
      url: `https://storage.example/${item.index}`,
      kind: item.kind,
      contentType: item.contentType,
      dispose,
    })),
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("YtDlpInstagramMediaRetriever", () => {
  it("keeps the existing yt-dlp single-video download path for Reels and video posts", async () => {
    const disposeLocal = vi.fn(async () => {});
    const disposePublished = vi.fn(async () => {});
    const singleVideoCollection: MediaCollection = {
      items: [
        {
          index: 1,
          kind: "video",
          filePath: "/tmp/video.mp4",
          sizeBytes: 123,
          contentType: "video/mp4",
        },
      ],
      attempts: 1,
      dispose: disposeLocal,
    };
    const singleVideoRetriever: MediaRetriever = {
      retrieve: vi.fn(async () => singleVideoCollection),
    };
    const assetDownloader = vi.fn();
    const mediaStore = createMediaStore(disposePublished);
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      async () => ({
        formats: [
          {
            url: "https://cdn.example/video.mp4",
            width: 1080,
            height: 1920,
          },
        ],
      }),
      singleVideoRetriever,
      assetDownloader,
      async () => {},
    );

    const collection = await retriever.retrieve(
      new URL("https://www.instagram.com/reel/example/"),
    );
    expect(collection.items).toEqual([
      expect.objectContaining({
        index: 1,
        kind: "video",
        url: "https://storage.example/1",
      }),
    ]);
    expect(singleVideoRetriever.retrieve).toHaveBeenCalledOnce();
    expect(mediaStore.publish).toHaveBeenCalledWith(
      singleVideoCollection.items[0],
    );
    expect(disposeLocal).toHaveBeenCalledOnce();
    expect(assetDownloader).not.toHaveBeenCalled();
    await collection.dispose();
    expect(disposePublished).toHaveBeenCalledOnce();
  });

  if (process.platform !== "win32") {
    it("preserves default-runner timeout diagnostics across single-video retries", async () => {
      const directory = await mkdtemp(
        join(tmpdir(), "foodfolio-test-instagram-timeout-"),
      );
      temporaryDirectories.push(directory);
      const binaryPath = join(directory, "fake-yt-dlp");
      await writeFile(binaryPath, "#!/bin/sh\nexec sleep 5\n", {
        mode: 0o700,
      });
      const retriever = new YtDlpInstagramMediaRetriever(
        {
          ...config,
          binaryPath,
          maxAttempts: 2,
          attemptTimeoutMs: 100,
          retryBaseSeconds: 0,
          maxRetrySeconds: 0,
        },
        createMediaStore(),
        async () => ({
          formats: [
            {
              url: "https://cdn.example/video.mp4",
              width: 1080,
              height: 1920,
            },
          ],
        }),
      );

      await expect(
        retriever.retrieve(
          new URL("https://www.instagram.com/reel/process-timeout/"),
        ),
      ).rejects.toMatchObject({
        code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
        retryable: false,
        diagnostics: {
          mediaFailureStage: "single_video_download",
          mediaFailureClass: "timeout",
          mediaIndex: 1,
          mediaKind: "video",
          mediaAttempt: 2,
          mediaMaxAttempts: 2,
        },
      });
    });
  }

  it("preserves inner single-video local preparation diagnostics", async () => {
    const singleVideoRetriever: MediaRetriever = {
      retrieve: vi.fn(async () => {
        throw new AnalysisError(
          "INTERNAL_ANALYSIS_ERROR",
          true,
          "Instagram single-video local preparation failed",
          undefined,
          {
            mediaFailureStage: "local_prepare",
            mediaFailureClass: "filesystem",
            mediaIndex: 1,
            mediaKind: "video",
          },
        );
      }),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => ({
        formats: [
          {
            url: "https://cdn.example/video.mp4",
            width: 1080,
            height: 1920,
          },
        ],
      }),
      singleVideoRetriever,
      vi.fn(),
      async () => {},
    );

    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/reel/no-temp-dir/"),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INTERNAL_ANALYSIS_ERROR",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "local_prepare",
        mediaFailureClass: "filesystem",
        mediaIndex: 1,
        mediaKind: "video",
      },
    });
    expect(
      (failure as { diagnostics?: Record<string, unknown> }).diagnostics,
    ).not.toHaveProperty("mediaAttempt");
    expect(
      (failure as { diagnostics?: Record<string, unknown> }).diagnostics,
    ).not.toHaveProperty("mediaMaxAttempts");
  });

  it("preserves inner single-video retry cleanup diagnostics and attempt count", async () => {
    const singleVideoRetriever: MediaRetriever = {
      retrieve: vi.fn(async () => {
        throw new AnalysisError(
          "INTERNAL_ANALYSIS_ERROR",
          true,
          "Instagram single-video local cleanup failed",
          undefined,
          {
            mediaFailureStage: "local_cleanup",
            mediaFailureClass: "filesystem",
            mediaIndex: 1,
            mediaKind: "video",
            mediaAttempt: 2,
            mediaMaxAttempts: 2,
          },
        );
      }),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => ({
        formats: [
          {
            url: "https://cdn.example/video.mp4",
            width: 1080,
            height: 1920,
          },
        ],
      }),
      singleVideoRetriever,
      vi.fn(),
      async () => {},
    );

    await expect(
      retriever.retrieve(
        new URL("https://www.instagram.com/reel/retry-cleanup/"),
      ),
    ).rejects.toMatchObject({
      code: "INTERNAL_ANALYSIS_ERROR",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "local_cleanup",
        mediaFailureClass: "filesystem",
        mediaIndex: 1,
        mediaKind: "video",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
  });

  it("classifies single-video local cleanup independently from published cleanup", async () => {
    const disposeLocal = vi.fn(async () => {
      throw new Error("local cleanup failed");
    });
    const disposePublished = vi.fn(async () => {});
    const singleVideoCollection: MediaCollection = {
      items: [
        {
          index: 1,
          kind: "video",
          filePath: "/tmp/video.mp4",
          sizeBytes: 123,
          contentType: "video/mp4",
        },
      ],
      attempts: 1,
      dispose: disposeLocal,
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(disposePublished),
      async () => ({
        formats: [
          {
            url: "https://cdn.example/video.mp4",
            width: 1080,
            height: 1920,
          },
        ],
      }),
      { retrieve: vi.fn(async () => singleVideoCollection) },
      vi.fn(),
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://www.instagram.com/reel/cleanup/")),
    ).rejects.toMatchObject({
      code: "INSTAGRAM_MEDIA_CLEANUP_FAILED",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "local_cleanup",
        mediaFailureClass: "filesystem",
        mediaIndex: 1,
        mediaKind: "video",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(disposeLocal).toHaveBeenCalledTimes(2);
    expect(disposePublished).toHaveBeenCalledOnce();
  });

  it("downloads, publishes, and deletes each carousel item before starting the next", async () => {
    const metadata = {
      entries: [1, 2, 3].map((index) => ({
        formats: [],
        thumbnails: [{ url: `https://cdn.example/${index}.jpg` }],
      })),
    };
    const events: string[] = [];
    const downloadedPaths: string[] = [];
    const assetDownloader = vi.fn(
      async (asset: InstagramMediaAsset, workDirectory: string) => {
        if (downloadedPaths.length) {
          await expect(
            access(downloadedPaths[downloadedPaths.length - 1]!),
          ).rejects.toThrow();
        }
        events.push(`download:${asset.index}`);
        const filePath = join(workDirectory, `${asset.index}.jpg`);
        await writeFile(filePath, new Uint8Array([asset.index]));
        downloadedPaths.push(filePath);
        return { filePath, sizeBytes: 1, contentType: "image/jpeg" };
      },
    );
    const mediaStore: TemporaryMediaStore = {
      publish: vi.fn(async (item) => {
        await expect(readFile(item.filePath)).resolves.toHaveLength(1);
        events.push(`publish:${item.index}`);
        return {
          url: `https://storage.example/${item.index}`,
          kind: item.kind,
          contentType: item.contentType,
          dispose: async () => {},
        };
      }),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      async () => metadata,
      { retrieve: vi.fn() },
      assetDownloader,
      async () => {},
    );

    const collection = await retriever.retrieve(
      new URL("https://www.instagram.com/p/sequential/"),
    );

    expect(events).toEqual([
      "download:1",
      "publish:1",
      "download:2",
      "publish:2",
      "download:3",
      "publish:3",
    ]);
    await Promise.all(
      downloadedPaths.map((filePath) =>
        expect(access(filePath)).rejects.toThrow(),
      ),
    );
    await collection.dispose();
  });

  it("preserves item and attempt context when disposing a returned carousel", async () => {
    const metadata = {
      entries: [1, 2].map((index) => ({
        formats: [],
        thumbnails: [{ url: `https://cdn.example/${index}.jpg` }],
      })),
    };
    const mediaStore: TemporaryMediaStore = {
      publish: vi.fn(async (item) => ({
        url: `https://storage.example/${item.index}`,
        kind: item.kind,
        contentType: item.contentType,
        dispose: async () => {
          if (item.index === 2) throw new Error("private storage detail");
        },
      })),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      async () => metadata,
      { retrieve: vi.fn() },
      async (asset) => ({
        filePath: `/tmp/${asset.index}.jpg`,
        sizeBytes: 100,
        contentType: "image/jpeg",
      }),
      async () => {},
    );

    const collection = await retriever.retrieve(
      new URL("https://www.instagram.com/p/cleanup-context/"),
    );

    let failure: unknown;
    try {
      await collection.dispose();
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INTERNAL_ANALYSIS_ERROR",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "published_cleanup",
        mediaFailureClass: "storage",
        mediaIndex: 2,
        mediaKind: "image",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private storage detail");
  });

  it("keeps the cleanup error code used while rolling back a failed carousel attempt", async () => {
    const metadata = {
      entries: [1, 2].map((index) => ({
        formats: [],
        thumbnails: [{ url: `https://cdn.example/${index}.jpg` }],
      })),
    };
    const mediaStore: TemporaryMediaStore = {
      publish: vi.fn(async (item) => ({
        url: `https://storage.example/${item.index}`,
        kind: item.kind,
        contentType: item.contentType,
        dispose: async () => {
          throw new Error("private rollback storage detail");
        },
      })),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      async () => metadata,
      { retrieve: vi.fn() },
      async (asset) => {
        if (asset.index === 2) throw new Error("download failed");
        return {
          filePath: "/tmp/1.jpg",
          sizeBytes: 100,
          contentType: "image/jpeg",
        };
      },
      async () => {},
    );

    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/p/rollback-cleanup/"),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_CLEANUP_FAILED",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "published_cleanup",
        mediaFailureClass: "storage",
        mediaIndex: 1,
        mediaKind: "image",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(JSON.stringify(failure)).not.toContain(
      "private rollback storage detail",
    );
  });

  it("retrieves image, video, and mixed carousel entries in original order", async () => {
    const metadata = {
      entries: [
        {
          formats: [],
          thumbnails: [
            { url: "https://cdn.example/1-small.jpg", width: 100 },
            { url: "https://cdn.example/1.jpg", width: 1080 },
          ],
        },
        {
          formats: [
            {
              url: "https://cdn.example/2.mp4",
              width: 1080,
              vcodec: "h264",
              acodec: "aac",
            },
          ],
        },
        {
          formats: [],
          thumbnails: [{ url: "https://cdn.example/3.png", width: 1080 }],
        },
      ],
    };
    const downloadedIndexes: number[] = [];
    const assetDownloader = vi.fn(async (asset: InstagramMediaAsset) => {
      downloadedIndexes.push(asset.index);
      return {
        filePath: `/tmp/${asset.index}`,
        sizeBytes: asset.index * 100,
        contentType: asset.kind === "image" ? "image/jpeg" : "video/mp4",
      };
    });
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => metadata,
      { retrieve: vi.fn() },
      assetDownloader,
      async () => {},
    );

    const collection = await retriever.retrieve(
      new URL("https://www.instagram.com/p/mixed/"),
    );
    expect(
      collection.items.map(({ index, kind }) => ({ index, kind })),
    ).toEqual([
      { index: 1, kind: "image" },
      { index: 2, kind: "video" },
      { index: 3, kind: "image" },
    ]);
    expect(downloadedIndexes).toEqual([1, 2, 3]);
    await collection.dispose();
  });

  it("supports a pure video carousel without collapsing it to one video", async () => {
    const metadata = {
      entries: [1, 2].map((index) => ({
        formats: [
          {
            url: `https://cdn.example/${index}.mp4`,
            width: 1080,
            vcodec: "h264",
            acodec: "aac",
          },
        ],
      })),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => metadata,
      { retrieve: vi.fn() },
      async (asset: InstagramMediaAsset) => ({
        filePath: `/tmp/${asset.index}.mp4`,
        sizeBytes: 100,
        contentType: "video/mp4",
      }),
      async () => {},
    );

    const collection = await retriever.retrieve(
      new URL("https://www.instagram.com/p/videos/"),
    );
    expect(collection.items.map((item) => item.kind)).toEqual([
      "video",
      "video",
    ]);
    await collection.dispose();
  });

  it("rejects the whole post when any metadata entry is unavailable", async () => {
    const assetDownloader = vi.fn();
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => ({
        entries: [
          { formats: [], thumbnails: [{ url: "https://cdn.example/1.jpg" }] },
          null,
        ],
      }),
      { retrieve: vi.fn() },
      assetDownloader,
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://www.instagram.com/p/incomplete/")),
    ).rejects.toMatchObject({
      code: "INSTAGRAM_MEDIA_UNSUPPORTED_MEDIA",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "metadata_probe",
        mediaFailureClass: "invalid_response",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(assetDownloader).not.toHaveBeenCalled();
  });

  it("normalizes work-directory creation failures without changing retryability", async () => {
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => ({
        entries: [
          {
            formats: [],
            thumbnails: [{ url: "https://cdn.example/1.jpg" }],
          },
        ],
      }),
      { retrieve: vi.fn() },
      vi.fn(),
      async () => {},
      undefined,
      async () => {
        throw new Error("private filesystem detail");
      },
    );

    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/p/no-temp-dir/"),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INTERNAL_ANALYSIS_ERROR",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "local_prepare",
        mediaFailureClass: "filesystem",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private filesystem detail");
  });

  it("preserves retryability when clearing a reused work directory fails", async () => {
    let downloadAttempt = 0;
    const rootPrefix = join(tmpdir(), "foodfolio-instagram-media-");
    const removeLocal = vi.fn(async (path: string, recursive: boolean) => {
      const suffix = path.startsWith(rootPrefix)
        ? path.slice(rootPrefix.length)
        : "";
      const isChildOfWorkDirectory =
        recursive && path.startsWith(rootPrefix) && suffix.includes("/");
      if (isChildOfWorkDirectory) throw new Error("private cleanup detail");
      if (recursive) {
        await rm(path, { recursive: true, force: true });
        return;
      }
      await rm(path, { force: true });
    });
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      async () => ({
        entries: [
          {
            formats: [],
            thumbnails: [{ url: "https://cdn.example/1.jpg" }],
          },
        ],
      }),
      { retrieve: vi.fn() },
      async (_asset, workDirectory) => {
        downloadAttempt += 1;
        const filePath = join(workDirectory, "partial.jpg");
        await writeFile(filePath, new Uint8Array([1]));
        throw new Error("download failed");
      },
      async () => {},
      removeLocal,
    );

    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/p/retry-cleanup/"),
      );
    } catch (error) {
      failure = error;
    }

    expect(downloadAttempt).toBe(1);
    expect(failure).toMatchObject({
      code: "INTERNAL_ANALYSIS_ERROR",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "local_cleanup",
        mediaFailureClass: "filesystem",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private cleanup detail");
  });

  it.each([
    {
      failures: 2,
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
    },
    { failures: 3, code: "INTERNAL_ANALYSIS_ERROR", retryable: true },
  ])(
    "preserves cleanup compatibility after $failures root removal failures",
    async ({ failures, code, retryable }) => {
      const metadata = {
        entries: [
          { formats: [], thumbnails: [{ url: "https://cdn.example/1.jpg" }] },
        ],
      };
      let rootRemovalFailures = 0;
      const disposePublished = vi.fn(async () => {});
      const rootPrefix = join(tmpdir(), "foodfolio-instagram-media-");
      const removeLocal = vi.fn(async (path: string, recursive: boolean) => {
        const suffix = path.startsWith(rootPrefix)
          ? path.slice(rootPrefix.length)
          : "";
        const isWorkDirectoryRoot =
          recursive && path.startsWith(rootPrefix) && !suffix.includes("/");
        if (isWorkDirectoryRoot && rootRemovalFailures < failures) {
          if (rootRemovalFailures === 0) temporaryDirectories.push(path);
          rootRemovalFailures += 1;
          throw new Error("filesystem cleanup failed");
        }
        if (recursive) {
          await rm(path, { recursive: true, force: true });
          return;
        }
        await rm(path, { force: true });
      });
      const retriever = new YtDlpInstagramMediaRetriever(
        config,
        createMediaStore(disposePublished),
        async () => metadata,
        { retrieve: vi.fn() },
        async (asset, workDirectory) => {
          const filePath = join(workDirectory, `${asset.index}.jpg`);
          await writeFile(filePath, new Uint8Array([1]));
          return { filePath, sizeBytes: 1, contentType: "image/jpeg" };
        },
        async () => {},
        removeLocal,
      );

      await expect(
        retriever.retrieve(new URL("https://www.instagram.com/p/cleanup/")),
      ).rejects.toMatchObject({
        code,
        retryable,
        diagnostics: {
          mediaFailureStage: "local_cleanup",
          mediaFailureClass: "filesystem",
          mediaAttempt: 2,
          mediaMaxAttempts: 2,
        },
      });
      expect(rootRemovalFailures).toBe(failures);
      expect(disposePublished).toHaveBeenCalledTimes(2);
    },
  );

  it("retries the whole carousel and fails atomically when one entry download fails", async () => {
    const metadata = {
      entries: [
        { formats: [], thumbnails: [{ url: "https://cdn.example/1.jpg" }] },
        { formats: [], thumbnails: [{ url: "https://cdn.example/2.jpg" }] },
      ],
    };
    const assetDownloader = vi.fn(async (asset: InstagramMediaAsset) => {
      if (asset.index === 2) throw new Error("HTTP 503");
      return {
        filePath: "/tmp/1.jpg",
        sizeBytes: 100,
        contentType: "image/jpeg",
      };
    });
    const disposePublished = vi.fn(async () => {});
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(disposePublished),
      async () => metadata,
      { retrieve: vi.fn() },
      assetDownloader,
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://www.instagram.com/p/images/")),
    ).rejects.toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "asset_download",
        mediaFailureClass: "unknown",
        mediaIndex: 2,
        mediaKind: "image",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
    expect(assetDownloader).toHaveBeenCalledTimes(4);
    expect(disposePublished).toHaveBeenCalledTimes(2);
  });

  it("retries the whole carousel and cleans prior GCS objects when a publish fails", async () => {
    const metadata = {
      entries: [1, 2].map((index) => ({
        formats: [],
        thumbnails: [{ url: `https://cdn.example/${index}.jpg` }],
      })),
    };
    const disposePublished = vi.fn(async () => {});
    const mediaStore: TemporaryMediaStore = {
      publish: vi.fn(async (item) => {
        if (item.index === 2) throw new Error("GCS unavailable");
        return {
          url: `https://storage.example/${item.index}`,
          kind: item.kind,
          contentType: item.contentType,
          dispose: disposePublished,
        };
      }),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      async () => metadata,
      { retrieve: vi.fn() },
      async (asset) => ({
        filePath: `/tmp/${asset.index}.jpg`,
        sizeBytes: 100,
        contentType: "image/jpeg",
      }),
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://www.instagram.com/p/images/")),
    ).rejects.toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "publish",
        mediaFailureClass: "unknown",
        mediaIndex: 2,
        mediaKind: "image",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
    expect(mediaStore.publish).toHaveBeenCalledTimes(4);
    expect(disposePublished).toHaveBeenCalledTimes(2);
  });

  it("classifies execFile-style metadata timeouts as timeouts", async () => {
    const metadataProbe = vi.fn(async () => {
      throw Object.assign(new Error("private process detail"), {
        code: null,
        killed: true,
        signal: "SIGKILL",
      });
    });
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      metadataProbe,
      { retrieve: vi.fn() },
      vi.fn(),
      async () => {},
    );

    let failure: unknown;
    try {
      await retriever.retrieve(new URL("https://www.instagram.com/p/timeout/"));
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_METADATA_FAILED",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "metadata_probe",
        mediaFailureClass: "timeout",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private process detail");
  });

  // IAR-1 / IAR-2: explicit restrictions are terminal and never expose stderr.
  it.each([
    ["People under 19 can't see this content", "age_restricted"],
    ["This content is age-restricted", "age_restricted"],
    ["You need to log in to access this content", "login_required"],
    [
      "This content isn't available to everyone: It can't be seen by certain audiences.",
      "audience_restricted",
    ],
  ])("stops metadata retries for %s", async (message, failureClass) => {
    const metadataProbe = vi.fn(async () => {
      throw Object.assign(new Error("private command"), {
        stderr: `ERROR: [Instagram] fixture: ${message}. private-stderr https://cdn.example/private?token=secret`,
      });
    });
    const sleep = vi.fn(async () => {});
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      metadataProbe,
      { retrieve: vi.fn() },
      vi.fn(),
      sleep,
    );
    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/reel/restricted/"),
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_METADATA_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "metadata_probe",
        mediaFailureClass: failureClass,
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    expect(metadataProbe).toHaveBeenCalledOnce();
    expect(sleep).not.toHaveBeenCalled();
    expect(JSON.stringify(failure)).not.toMatch(
      /private-|token=secret|cdn\.example/,
    );
  });

  it.each([
    "Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in. Use --cookies-from-browser.",
    "Requested content is not available, rate-limit reached or login required",
    "WARNING: This content is age-restricted",
    "ERROR: [Instagram] fixture: https://example.com/This-content-is-age-restricted",
  ])(
    "does not turn ambiguous tool output into a permanent restriction: %s",
    async (stderr) => {
      const metadataProbe = vi.fn(async () => {
        throw Object.assign(new Error("private command"), { stderr });
      });
      const retriever = new YtDlpInstagramMediaRetriever(
        config,
        createMediaStore(),
        metadataProbe,
        { retrieve: vi.fn() },
        vi.fn(),
        async () => {},
      );
      await expect(
        retriever.retrieve(new URL("https://www.instagram.com/reel/unknown/")),
      ).rejects.toMatchObject({
        retryable: true,
        diagnostics: { mediaFailureClass: "tool_error", mediaAttempt: 2 },
      });
      expect(metadataProbe).toHaveBeenCalledTimes(2);
    },
  );

  it("retains timeout retries despite restriction-like partial stderr", async () => {
    const metadataProbe = vi.fn(async () => {
      throw Object.assign(new Error("private timeout"), {
        killed: true,
        signal: "SIGKILL",
        stderr: "ERROR: [Instagram] fixture: This content is age-restricted",
      });
    });
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      metadataProbe,
      { retrieve: vi.fn() },
      vi.fn(),
      async () => {},
    );
    await expect(
      retriever.retrieve(
        new URL("https://www.instagram.com/reel/timeout-restriction/"),
      ),
    ).rejects.toMatchObject({
      retryable: true,
      diagnostics: { mediaFailureClass: "timeout", mediaAttempt: 2 },
    });
    expect(metadataProbe).toHaveBeenCalledTimes(2);
  });

  it("captures a real single-video restriction, stops after one process and removes partial files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "foodfolio-test-access-"));
    temporaryDirectories.push(directory);
    const binaryPath = join(directory, "fake-yt-dlp.mjs");
    const calls = join(directory, "calls.jsonl");
    await writeFile(
      binaryPath,
      `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from "node:fs";
const output = process.argv[process.argv.indexOf("-o") + 1];
writeFileSync(output, "partial");
appendFileSync(${JSON.stringify(calls)}, JSON.stringify(output) + "\\n");
process.stderr.write("ERROR: [Instagram] fixture: This content is age-restricted. private-stderr https://cdn.example/?token=secret\\n");
process.exit(1);
`,
      { mode: 0o700 },
    );
    const store = createMediaStore();
    const retriever = new YtDlpInstagramMediaRetriever(
      { ...config, binaryPath, retryBaseSeconds: 0, maxRetrySeconds: 0 },
      store,
      async () => ({
        formats: [
          { url: "https://cdn.example/video.mp4", width: 1080, height: 1920 },
        ],
      }),
    );
    let failure: unknown;
    try {
      await retriever.retrieve(
        new URL("https://www.instagram.com/reel/age-restricted/"),
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "single_video_download",
        mediaFailureClass: "age_restricted",
        mediaAttempt: 1,
        mediaMaxAttempts: 2,
      },
    });
    const lines = (await readFile(calls, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(1);
    await expect(access(JSON.parse(lines[0]!) as string)).rejects.toMatchObject(
      { code: "ENOENT" },
    );
    expect(store.publish).not.toHaveBeenCalled();
    expect(JSON.stringify(failure)).not.toMatch(
      /private-stderr|token=secret|cdn\.example/,
    );
  });

  it("maps repeated metadata probe failures to a retryable analysis error", async () => {
    const metadataProbe = vi.fn(async () => {
      throw new Error("yt-dlp failed");
    });
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      metadataProbe,
      { retrieve: vi.fn() },
      vi.fn(),
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://www.instagram.com/p/example/")),
    ).rejects.toMatchObject({
      code: "INSTAGRAM_MEDIA_METADATA_FAILED",
      retryable: true,
      diagnostics: {
        mediaFailureStage: "metadata_probe",
        mediaFailureClass: "tool_error",
        mediaAttempt: 2,
        mediaMaxAttempts: 2,
      },
    });
    expect(metadataProbe).toHaveBeenCalledTimes(2);
  });

  it("rejects non-Instagram URLs before probing metadata", async () => {
    const metadataProbe = vi.fn();
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      createMediaStore(),
      metadataProbe,
      { retrieve: vi.fn() },
      vi.fn(),
      async () => {},
    );

    await expect(
      retriever.retrieve(new URL("https://example.com/p/123")),
    ).rejects.toMatchObject({ code: "INSTAGRAM_MEDIA_URL_INVALID" });
    expect(metadataProbe).not.toHaveBeenCalled();
  });
});

describe("Instagram media metadata and HTTP download", () => {
  it("chooses the largest image candidate and preserves its entry index", () => {
    expect(
      parseInstagramMediaMetadata({
        entries: [
          {
            thumbnails: [
              { url: "https://cdn.example/small.jpg", width: 320, height: 320 },
              {
                url: "https://cdn.example/large.jpg",
                width: 1080,
                height: 1080,
              },
            ],
          },
        ],
      }),
    ).toEqual({
      assets: [
        {
          index: 1,
          kind: "image",
          url: "https://cdn.example/large.jpg",
          httpHeaders: {},
        },
      ],
      unavailableEntryCount: 0,
    });
  });

  it.each([
    {
      thumbnails: [
        { url: "https://cdn.example/small.jpg" },
        { url: "https://cdn.example/large.jpg" },
      ],
      thumbnail: "https://cdn.example/large.jpg",
      expected: "https://cdn.example/large.jpg",
    },
    {
      thumbnails: [
        { url: "https://cdn.example/small.jpg", width: 150, height: 150 },
        { url: "https://cdn.example/large.jpg", width: 1080, height: 1080 },
      ],
      thumbnail: "https://cdn.example/small.jpg",
      expected: "https://cdn.example/large.jpg",
    },
    {
      thumbnails: [
        { url: "https://cdn.example/first.jpg" },
        { url: "https://cdn.example/second.jpg" },
      ],
      thumbnail: "https://cdn.example/unlisted.jpg",
      expected: "https://cdn.example/first.jpg",
    },
    {
      thumbnails: [
        { url: "https://cdn.example/first.jpg", width: 640, height: 640 },
        { url: "https://cdn.example/second.jpg", width: 640, height: 640 },
      ],
      thumbnail: "https://cdn.example/second.jpg",
      expected: "https://cdn.example/second.jpg",
    },
    {
      thumbnails: [
        { url: "https://cdn.example/first.jpg" },
        { url: "https://cdn.example/second.jpg" },
      ],
      thumbnail: undefined,
      expected: "https://cdn.example/first.jpg",
    },
  ])(
    "uses the preferred yt-dlp thumbnail for equal-area candidates while preserving known larger images",
    ({ thumbnails, thumbnail, expected }) => {
      const result = parseInstagramMediaMetadata({
        entries: [{ thumbnails, thumbnail }],
      });
      expect(result.assets).toEqual([
        { index: 1, kind: "image", url: expected, httpHeaders: {} },
      ]);
      expect(result.unavailableEntryCount).toBe(0);
    },
  );

  it("streams a supported image to disk without buffering the collection", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "foodfolio-test-instagram-"),
    );
    temporaryDirectories.push(directory);
    const result = await downloadInstagramAsset(
      {
        index: 1,
        kind: "image",
        url: "https://cdn.example/photo.jpg",
        httpHeaders: {},
      },
      directory,
      1_000,
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/jpeg", "content-length": "3" },
        }),
    );

    expect(result.sizeBytes).toBe(3);
    expect(result.contentType).toBe("image/jpeg");
    expect([...(await readFile(result.filePath))]).toEqual([1, 2, 3]);
  });

  it("classifies temporary file open failures as asset-download filesystem failures", async () => {
    const parentDirectory = await mkdtemp(
      join(tmpdir(), "foodfolio-test-instagram-missing-"),
    );
    temporaryDirectories.push(parentDirectory);
    const missingDirectory = join(parentDirectory, "missing");

    let failure: unknown;
    try {
      await downloadInstagramAsset(
        {
          index: 1,
          kind: "image",
          url: "https://cdn.example/photo.jpg",
          httpHeaders: {},
        },
        missingDirectory,
        1_000,
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { "content-type": "image/jpeg", "content-length": "3" },
          }),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "asset_download",
        mediaFailureClass: "filesystem",
        mediaHttpStatus: 200,
        mediaIndex: 1,
        mediaKind: "image",
      },
    });
  });

  it("classifies an Undici connection timeout stored in fetch cause as timeout", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "foodfolio-test-instagram-"),
    );
    temporaryDirectories.push(directory);
    const asset = {
      index: 1,
      kind: "image" as const,
      url: "https://cdn.example/photo.jpg",
      httpHeaders: {},
    };
    const cause = Object.assign(new Error("private connection detail"), {
      code: "UND_ERR_CONNECT_TIMEOUT",
    });
    const fetchFailure = Object.assign(new TypeError("fetch failed"), {
      cause,
    });

    let failure: unknown;
    try {
      await downloadInstagramAsset(asset, directory, 1_000, async () => {
        throw fetchFailure;
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "asset_download",
        mediaFailureClass: "timeout",
        mediaIndex: 1,
        mediaKind: "image",
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private connection detail");
  });

  it("records HTTP status and asset position without logging the media URL", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "foodfolio-test-instagram-"),
    );
    temporaryDirectories.push(directory);
    const asset = {
      index: 2,
      kind: "image" as const,
      url: "https://cdn.example/private-photo.jpg?token=secret",
      httpHeaders: { Authorization: "Bearer secret" },
    };

    let failure: unknown;
    try {
      await downloadInstagramAsset(
        asset,
        directory,
        1_000,
        async () => new Response(null, { status: 503 }),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      code: "INSTAGRAM_MEDIA_DOWNLOAD_FAILED",
      retryable: false,
      diagnostics: {
        mediaFailureStage: "asset_download",
        mediaFailureClass: "http_error",
        mediaHttpStatus: 503,
        mediaIndex: 2,
        mediaKind: "image",
      },
    });
    expect(JSON.stringify(failure)).not.toContain("private-photo");
    expect(JSON.stringify(failure)).not.toContain("Bearer secret");
  });

  it("rejects image formats the AI provider does not accept", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "foodfolio-test-instagram-"),
    );
    temporaryDirectories.push(directory);

    await expect(
      downloadInstagramAsset(
        {
          index: 1,
          kind: "image",
          url: "https://cdn.example/photo.webp",
          httpHeaders: {},
        },
        directory,
        1_000,
        async () =>
          new Response(new Uint8Array([1]), {
            status: 200,
            headers: { "content-type": "image/webp" },
          }),
      ),
    ).rejects.toThrow("unsupported by the AI provider");
  });
});

describe("Instagram carousel video streaming", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cleans earlier items and reloads the collection after a temporary video publish failure", async () => {
    const events: string[] = [];
    const fetchAsset = vi.fn(
      async () =>
        new Response("video", {
          headers: { "content-type": "video/mp4" },
        }),
    );
    vi.stubGlobal("fetch", fetchAsset);
    const probe = vi.fn(async () => ({
      entries: [
        { thumbnails: [{ url: "https://cdn.example/image.jpg" }] },
        { formats: [{ url: "https://cdn.example/video.mp4" }] },
      ],
    }));
    const downloadImage = vi.fn(
      async (asset: InstagramMediaAsset, directory: string) => {
        if (asset.kind !== "image")
          throw new Error("videos may not use the file downloader");
        const filePath = join(directory, "photo.jpg");
        await writeFile(filePath, "photo");
        return { filePath, sizeBytes: 5, contentType: "image/jpeg" };
      },
    );
    const { Writable } = await import("node:stream");
    const mediaStore = {
      publish: vi.fn(async () => ({
        kind: "image" as const,
        contentType: "image/jpeg",
        url: "https://storage.example/image",
        dispose: async () => {
          events.push("clean-image");
        },
      })),
      publishStream: vi.fn(
        async (
          media: Parameters<
            import("../../src/infrastructure/media/video-stream.js").VideoStreamPublisher
          >[0],
          write: Parameters<
            import("../../src/infrastructure/media/video-stream.js").VideoStreamPublisher
          >[1],
        ) => {
          events.push("video");
          const chunks: Buffer[] = [];
          await write(
            new Writable({
              write(chunk: Buffer, _encoding, callback) {
                chunks.push(chunk);
                callback();
              },
            }),
          );
          expect(Buffer.concat(chunks).toString()).toBe("video");
          if (events.length === 1)
            throw new AnalysisError(
              "INSTAGRAM_MEDIA_PUBLISH_FAILED",
              true,
              "temporary",
            );
          return {
            ...media,
            url: "https://storage.example/video",
            dispose: async () => {},
          };
        },
      ),
    };
    const retriever = new YtDlpInstagramMediaRetriever(
      config,
      mediaStore,
      probe,
      undefined,
      downloadImage,
      async () => {},
    );
    const result = await retriever.retrieve(
      new URL("https://www.instagram.com/p/mixed/"),
    );
    expect(result.attempts).toBe(2);
    expect(result.items.map((item) => [item.index, item.kind])).toEqual([
      [1, "image"],
      [2, "video"],
    ]);
    expect(events).toEqual(["video", "clean-image", "video"]);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(downloadImage).toHaveBeenCalledTimes(2);
    expect(fetchAsset).toHaveBeenCalledTimes(2);
    await result.dispose();
  });
});
