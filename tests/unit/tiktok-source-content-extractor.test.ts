import { describe, expect, it, vi } from "vitest";
import type { SafeHttpClient } from "../../src/infrastructure/url/safe-http-client.js";
import { ProductionSourceContentExtractor } from "../../src/infrastructure/url/source-content-extractor.js";

describe("ProductionSourceContentExtractor TikTok metadata", () => {
  it.each([
    "https://lite.tiktok.com/t/ZSbrNjCU1/",
    "https://vt.tiktok.com/example/",
    "https://vm.tiktok.com/example/",
  ])("resolves %s before calling video oEmbed", async (shortUrl) => {
    const canonicalUrl =
      "https://www.tiktok.com/@3papa_recipe/video/7689369774719094024";
    const get = vi.fn<SafeHttpClient["get"]>(async (input) => {
      const requestedUrl = input.toString();
      if (requestedUrl === shortUrl) {
        return {
          finalUrl: canonicalUrl,
          statusCode: 200,
          contentType: "text/html",
          body: "<html></html>",
        };
      }

      const endpoint = new URL(requestedUrl);
      expect(endpoint.origin).toBe("https://www.tiktok.com");
      expect(endpoint.pathname).toBe("/oembed");
      expect(endpoint.searchParams.get("url")).toBe(canonicalUrl);
      return {
        finalUrl: requestedUrl,
        statusCode: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: "10分で作れる簡単レシピ",
          thumbnail_url: "https://images.example/tiktok.jpg",
        }),
      };
    });
    const extractor = new ProductionSourceContentExtractor(
      { get } as SafeHttpClient,
      "unused",
    );

    await expect(extractor.extract(new URL(shortUrl))).resolves.toEqual({
      sourceType: "tiktok",
      resolvedUrl: canonicalUrl,
      imageUrl: "https://images.example/tiktok.jpg",
      textForAi: "TITLE\n10分で作れる簡単レシピ",
      tiktokMediaKind: "video",
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0]?.[1]).toBe("tiktok_short_url");
    expect(get.mock.calls[1]?.[1]).toBe("tiktok_oembed");
  });

  it.each(["vt.tiktok.com", "vm.tiktok.com"])(
    "resolves a %s photo share before selecting photo metadata",
    async (host) => {
      const shortUrl = `https://${host}/example/`;
      const canonicalUrl =
        "https://www.tiktok.com/@chef/photo/7418201017369513223";
      const get = vi.fn<SafeHttpClient["get"]>(async (url, operation) => {
        if (operation === "tiktok_short_url") {
          expect(url.toString()).toBe(shortUrl);
          return {
            finalUrl: canonicalUrl + "?_r=1&_t=share",
            statusCode: 200,
            contentType: "text/html",
            body: "<html></html>",
          };
        }
        expect(operation).toBe("tiktok_photo_metadata");
        expect(url.pathname).toBe("/player/api/v1/items");
        expect(url.searchParams.get("item_ids")).toBe("7418201017369513223");
        return {
          finalUrl: url.toString(),
          statusCode: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: [
              {
                id_str: "7418201017369513223",
                desc: "料理",
                image_post_info: {
                  images: [
                    {
                      display_image: {
                        url_list: ["https://images.example/photo.jpg"],
                      },
                    },
                  ],
                },
              },
            ],
          }),
        };
      });
      const extractor = new ProductionSourceContentExtractor(
        { get } as SafeHttpClient,
        "unused",
        fetch,
        true,
      );
      await expect(extractor.extract(new URL(shortUrl))).resolves.toMatchObject(
        {
          resolvedUrl: canonicalUrl,
          tiktokMediaKind: "photo",
          tiktokPhotoImageUrls: ["https://images.example/photo.jpg"],
        },
      );
      expect(get).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps canonical TikTok video URLs on the direct oEmbed path", async () => {
    const canonicalUrl =
      "https://www.tiktok.com/@chef/video/7689369774719094024";
    const get = vi.fn<SafeHttpClient["get"]>(async (input) => {
      const endpoint = new URL(input.toString());
      expect(endpoint.origin).toBe("https://www.tiktok.com");
      expect(endpoint.pathname).toBe("/oembed");
      expect(endpoint.searchParams.get("url")).toBe(canonicalUrl);
      return {
        finalUrl: endpoint.toString(),
        statusCode: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: "料理動画",
          thumbnail_url: "https://images.example/tiktok.jpg",
        }),
      };
    });
    const extractor = new ProductionSourceContentExtractor(
      { get } as SafeHttpClient,
      "unused",
    );

    await expect(
      extractor.extract(new URL(canonicalUrl)),
    ).resolves.toMatchObject({
      sourceType: "tiktok",
      resolvedUrl: canonicalUrl,
      textForAi: "TITLE\n料理動画",
      tiktokMediaKind: "video",
    });
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0]?.[1]).toBe("tiktok_oembed");
  });

  it.each([
    "https://lite.tiktok.com/t/not-a-post/",
    "https://vt.tiktok.com/not-a-post/",
    "https://vm.tiktok.com/not-a-post/",
  ])(
    "rejects %s when it does not resolve to a TikTok post",
    async (shortUrl) => {
      const get = vi.fn<SafeHttpClient["get"]>(async () => ({
        finalUrl: "https://example.com/not-a-tiktok-post",
        statusCode: 200,
        contentType: "text/html",
        body: "<html></html>",
      }));
      const extractor = new ProductionSourceContentExtractor(
        { get } as SafeHttpClient,
        "unused",
      );

      await expect(extractor.extract(new URL(shortUrl))).rejects.toMatchObject({
        code: "SOURCE_CONTENT_UNAVAILABLE",
        retryable: false,
      });
      expect(get).toHaveBeenCalledOnce();
      expect(get.mock.calls[0]?.[1]).toBe("tiktok_short_url");
    },
  );
});

it.each([
  ["video", "tiktok_oembed", "tiktok_video"],
  ["photo", "tiktok_photo_metadata", "tiktok_photo_media"],
] as const)(
  "identifies the metadata stage and path for invalid TikTok %s JSON",
  async (kind, operation, route) => {
    const get = vi.fn<SafeHttpClient["get"]>(async (url) => ({
      finalUrl: url.toString(),
      statusCode: 200,
      contentType: "application/json",
      body: "{broken",
    }));
    const extractor = new ProductionSourceContentExtractor(
      { get } as SafeHttpClient,
      "unused",
      fetch,
      true,
    );

    await expect(
      extractor.extract(
        new URL(`https://www.tiktok.com/@chef/${kind}/7689369774719094024`),
      ),
    ).rejects.toMatchObject({
      code: "SOURCE_CONTENT_UNAVAILABLE",
      retryable: false,
      diagnostics: {
        sourceContentReason: "invalid_metadata",
        sourceOperation: operation,
        sourceFailureStage: "metadata_parse",
        sourceExtractionRoute: route,
      },
    });
  },
);

it("records the known zero length for an empty Web source", async () => {
  const get = vi.fn<SafeHttpClient["get"]>(async (url) => ({
    finalUrl: url.toString(),
    statusCode: 200,
    contentType: "text/html",
    body: "<html><body></body></html>",
  }));
  const extractor = new ProductionSourceContentExtractor(
    { get } as SafeHttpClient,
    "unused",
  );

  await expect(
    extractor.extract(new URL("https://example.com/recipe")),
  ).rejects.toMatchObject({
    code: "SOURCE_CONTENT_UNAVAILABLE",
    retryable: false,
    diagnostics: { sourceContentReason: "missing_text", sourceTextChars: 0 },
  });
});
