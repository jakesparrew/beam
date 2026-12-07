/**
 * Images through the Claude connector. The fetch from a web address can never be pointed at the
 * inside of a network; the upload link is short-lived, counts down, is stored hashed and ends with
 * its connection; both end in the one media library, and newsletters take what is in it.
 */
import { createServer, type AddressInfo } from "node:net";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { authVerificationTokens, files, mediaAssets } from "@beam/db/schema";
import type { Address, FetchDeps } from "./fetch-image";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("next/cache", () => ({ revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "192.0.2.51" })),
}));

const { eq, setAppDb, sql } = await import("@/lib/ctx");
const { hashVerificationToken } = await import("@/lib/auth");
const { MAX_FILE_BYTES } = await import("@/lib/files");
const { resetRuntime } = await import("@/lib/testing");
const { makeMedia, PNG_1X1 } = await import("@/modules/site/site-p3.fixtures");
const { isImageInEmails } = await import("@/modules/email/api");
const { uploadLinkPhoto } = await import("../actions");
const { revokeGrant } = await import("../oauth/server");
const { setConnectorFlag } = await import("../oauth/test-helpers");
const { fetchImage, isPublicAddress, openPinned } = await import("./fetch-image");
const { connectStaff, expectNoPerson, toolRunner } = await import("./test-helpers");
const { default: PhotoUploadPage } = await import("@/app/(admin-auth)/admin/photos/[code]/page");
const { countImage, createUploadLink, DAILY_IMAGES, readUploadLink, UPLOAD_LINK } = await import("./upload-link");

describe("an image from a web address", () => {
  const PUBLIC: Address[] = [{ address: "93.184.215.14", family: 4 }];
  type Reply = Awaited<ReturnType<FetchDeps["open"]>>;
  const reply = (statusCode: number, headers: Record<string, string> = {}, chunks: Uint8Array[] = []) => {
    const r = { statusCode, headers, destroy: vi.fn(), [Symbol.asyncIterator]: async function* () { yield* await Promise.resolve(chunks); } };
    return r as unknown as Reply & { destroy: ReturnType<typeof vi.fn> };
  };
  /** Names resolve from `dns` (default: public); requests answer from `web` by address. */
  const net = (web: Record<string, Reply>, dns: Record<string, Address[]> = {}) => {
    const deps = {
      resolve: vi.fn((host: string) => Promise.resolve(dns[host] ?? PUBLIC)),
      open: vi.fn((url: URL, _addresses: readonly Address[], _signal: AbortSignal) => Promise.resolve(web[url.href] ?? reply(404))),
    };
    return deps satisfies FetchDeps;
  };

  it("knows which addresses are public", () => {
    for (const a of ["93.184.215.14", "1.1.1.1", "172.15.0.1", "172.32.0.1", "2606:4700:4700::1111"]) expect(isPublicAddress(a), a).toBe(true);
    for (const a of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
      "::1", "::", "fe80::1", "fe80::1%eth0", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "not-an-address", "",
    ]) expect(isPublicAddress(a), a).toBe(false);
  });

  it("refuses, before any lookup, everything but https on a host name", async () => {
    const deps = net({});
    for (const url of [
      "http://example.com/a.png", "ftp://example.com/a.png", "file:///etc/passwd", "data:image/png;base64,AAAA", "//example.com/a.png", "nonsense",
      "https://example.com:8443/a.png", "https://user:pw@example.com/a.png",
      "https://127.0.0.1/a.png", "https://127.1/a.png", "https://2130706433/a.png", "https://0x7f.0.0.1/a.png", "https://[::1]/a.png", "https://[::ffff:10.0.0.1]/a.png", "https://93.184.215.14/a.png",
    ]) await expect(fetchImage(url, deps), url).rejects.toThrow("url_not_allowed");
    expect(deps.resolve).not.toHaveBeenCalled();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it("refuses a name that resolves to an address inside a network, also when only one of several does", async () => {
    const deps = net({}, {
      localhost: [{ address: "127.0.0.1", family: 4 }],
      "metadata.example": [{ address: "169.254.169.254", family: 4 }],
      "mixed.example": [...PUBLIC, { address: "fd00::1", family: 6 }],
      "nothing.example": [],
    });
    for (const host of ["localhost", "metadata.example", "mixed.example", "nothing.example"]) await expect(fetchImage(`https://${host}/a.png`, deps), host).rejects.toThrow("url_not_allowed");
    expect(deps.open).not.toHaveBeenCalled();
  });

  it("checks every redirect again, and follows three at most", async () => {
    const inside = net(
      { "https://a.example/": reply(302, { location: "https://inside.example/x.png" }), "https://b.example/": reply(302, { location: "http://b.example/x.png" }), "https://c.example/": reply(301, { location: "https://127.0.0.1/" }) },
      { "inside.example": [{ address: "10.0.0.5", family: 4 }] },
    );
    for (const host of ["a", "b", "c"]) await expect(fetchImage(`https://${host}.example/`, inside), host).rejects.toThrow("url_not_allowed");
    expect(inside.open).toHaveBeenCalledTimes(3);

    await expect(fetchImage("https://loop.example/", net({ "https://loop.example/": reply(307, { location: "/" }) }))).rejects.toThrow("image_unreachable");

    const fine = net({ "https://a.example/": reply(302, { location: "https://cdn.example/pool%20side.png" }), "https://cdn.example/pool%20side.png": reply(200, {}, [PNG_1X1]) });
    expect(await fetchImage("https://a.example/", fine)).toEqual({ bytes: Buffer.from(PNG_1X1), name: "pool side.png" });
    // The connection goes to the addresses that were checked.
    expect(fine.open.mock.calls.every(([, addresses]) => addresses === PUBLIC)).toBe(true);
  });

  it("stops at 10 MB, whatever the header says, and after the time limit", async () => {
    const declared = reply(200, { "content-length": String(MAX_FILE_BYTES + 1) });
    await expect(fetchImage("https://a.example/", net({ "https://a.example/": declared }))).rejects.toThrow("file_too_large");
    const half = new Uint8Array(MAX_FILE_BYTES / 2 + 1);
    const silent = reply(200, {}, [half, half, half]);
    await expect(fetchImage("https://a.example/", net({ "https://a.example/": silent }))).rejects.toThrow("file_too_large");
    expect([declared.destroy, silent.destroy].every((d) => d.mock.calls.length === 1)).toBe(true);

    const never = new Promise<never>(() => undefined);
    await expect(fetchImage("https://slow.example/", { ...net({}), resolve: () => never }, 30)).rejects.toThrow("image_unreachable");
    await expect(fetchImage("https://slow.example/", { ...net({}), open: () => never }, 30)).rejects.toThrow("image_unreachable");
    // A network error says nothing about the network.
    await expect(fetchImage("https://gone.example/", { ...net({}), open: () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1")) })).rejects.toThrow(/^image_unreachable$/);
  });

  it("connects to the given address without asking DNS again, and names the host in the TLS greeting", async () => {
    const seen = new Promise<string>((resolve) => {
      const server = createServer((socket) => {
        socket.on("error", () => undefined);
        socket.once("data", (hello) => {
          resolve(hello.toString("latin1"));
          socket.destroy();
          server.close();
        });
      });
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        // `.invalid` never resolves: the request can only arrive here through the pinned address.
        openPinned(new URL(`https://pinned.invalid:${port}/`), [{ address: "127.0.0.1", family: 4 }], AbortSignal.timeout(5000)).catch(() => undefined);
      });
    });
    expect(await seen).toContain("pinned.invalid");
  });
});

describe("with the library", () => {
  let h: DbHandle;
  let me: Awaited<ReturnType<typeof connectStaff>>;
  const t = toolRunner(
    () => h.db,
    () => me.identity,
  );
  const no = (name: string, data: unknown) => expectNoPerson(name, data, [me.user.id, me.user.email]);
  const codeOf = (url: string) => url.split("/").pop()!;
  const photo = (code: string, bytes: Uint8Array = PNG_1X1, name = "phone.png") => {
    const form = new FormData();
    form.set("code", code);
    form.set("file", new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "image/png" }));
    return uploadLinkPhoto(form);
  };
  const newLink = async () => codeOf(String((await t.run("create_upload_link")).url));

  beforeAll(async () => {
    h = await createTestDb();
    setAppDb(h.db);
    await setConnectorFlag(h.db, "on");
    me = await connectStaff(h.db, ["email.write", "site.edit"]);
  }, 120_000);
  afterAll(async () => {
    resetRuntime();
    await h.close();
  });

  it("lists and searches the library, and describes an image without losing a language", async () => {
    const pool = await makeMedia(h.db, { en: "The zzpool at night" });
    const found = await t.run("list_images", { q: "ZZPOOL" });
    expect(found).toMatchObject({ next: null, images: [{ mediaId: pool.id, fileId: pool.fileId, alt: { en: "The zzpool at night" }, url: `https://beam.test/api/public/files/${pool.fileId}` }] });
    expect((await t.run("list_images", { q: "100%_nothing" })).images).toEqual([]);
    no("list_images", found);
    expect(await t.run("set_image_alt", { mediaId: pool.id, alt: { "nl-BE": "Het zwembad" } })).toMatchObject({ alt: { en: "The zzpool at night", "nl-BE": "Het zwembad" } });
    // Alt texts are the website's: a newsletter editor reads the library but does not change them.
    const editor = await connectStaff(h.db, ["email.write"], "sales");
    expect(await t.raw("set_image_alt", { mediaId: pool.id, alt: { en: "x" } }, editor.identity)).toBeNull();
    expect(await t.run("list_images", { q: "zzpool" }, editor.identity)).toHaveProperty("images.length", 1);
  });

  it("an upload link takes photos without a sign-in, one per place, into the library of the staff member", async () => {
    const link = await t.run("create_upload_link");
    const code = codeOf(String(link.url));
    expect(link).toMatchObject({ photos: UPLOAD_LINK.photos });
    expect(String(link.url)).toMatch(/^https:\/\/beam\.test\/admin\/photos\/[A-Za-z0-9_-]{43}$/);
    const minutes = (Date.parse(String(link.expiresAt)) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(28);
    expect(minutes).toBeLessThanOrEqual(30);

    // Only a hash is stored, and not one that a sign-in, invite or reset link would have.
    const rows = await h.db.select().from(authVerificationTokens);
    expect(rows).toHaveLength(UPLOAD_LINK.photos);
    expect(JSON.stringify(rows)).not.toContain(code);
    expect(rows.some((r) => r.token === hashVerificationToken(code))).toBe(false);

    const page = async (c: string) => renderToStaticMarkup(await PhotoUploadPage({ params: Promise.resolve({ code: c }) }));
    const html = await page(code);
    expect(html).toContain('type="file"');
    expect(html).not.toContain(me.user.email);
    expect(await page("a".repeat(43))).toMatch(/role="alert"/);

    expect(await photo(code, PNG_1X1, "first.png")).toEqual({ ok: true, data: { left: 4 } });
    const newest = ((await t.run("list_images")).images as { fileId: string; mediaId: string; fileName: string }[])[0]!;
    expect(newest.fileName).toBe("first.png");
    const [stored] = await h.db.select().from(mediaAssets).where(eq(mediaAssets.id, newest.mediaId));
    expect(stored).toMatchObject({ uploadedByUserId: me.user.id, alt: {}, width: 1 });

    // What is refused does not use a place up.
    const text = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(await photo(code, text, "not.png")).toMatchObject({ ok: false, error: { message: "not_an_image" } });
    expect((await readUploadLink(h.db, code))?.left).toBe(4);
    for (const left of [3, 2, 1, 0]) expect(await photo(code)).toEqual({ ok: true, data: { left } });
    expect(await photo(code)).toMatchObject({ ok: false, error: { code: "not_found", message: "link_not_valid" } });
  });

  it("a link ends after half an hour, with a newer link, with the connection, the permission or the flag", async () => {
    const first = await newLink();
    expect(await readUploadLink(h.db, first, new Date(Date.now() + UPLOAD_LINK.ttlMs + 1000))).toBeNull();
    const second = await newLink();
    expect(await readUploadLink(h.db, first)).toBeNull();
    expect(await readUploadLink(h.db, second)).toMatchObject({ left: 5, identity: { user: { id: me.user.id } } });
    for (const wrong of ["", "short", "a".repeat(43), `${second}x`, "%".repeat(43)]) expect(await readUploadLink(h.db, wrong)).toBeNull();

    await setConnectorFlag(h.db, "off");
    expect(await photo(second)).toMatchObject({ ok: false, error: { message: "link_not_valid" } });
    await setConnectorFlag(h.db, "on");

    const other = await connectStaff(h.db, ["email.write"], "sales");
    const { url } = await createUploadLink(h.db, other.grantId, new Date());
    expect(await readUploadLink(h.db, codeOf(url))).not.toBeNull();
    // Another person's new link left this one alone.
    expect(await readUploadLink(h.db, second)).not.toBeNull();
    await revokeGrant(h.db, other.grantId);
    expect(await photo(codeOf(url))).toMatchObject({ ok: false, error: { message: "link_not_valid" } });
  });

  it("one person adds a limited number of images a day", async () => {
    const other = await connectStaff(h.db, ["email.write"], "reception");
    const now = new Date();
    for (let i = 0; i < DAILY_IMAGES; i += 1) await countImage(h.db, other.user.id, now);
    const before = await h.db.select({ n: sql<number>`count(*)::int` }).from(files);
    expect(await t.refused("add_image_from_url", { url: "https://example.com/a.png" }, other.identity)).toMatch(/most images a day/);
    const { url } = await createUploadLink(h.db, other.grantId, now);
    expect(await photo(codeOf(url))).toMatchObject({ ok: false, error: { message: "image_limit" } });
    expect(await h.db.select({ n: sql<number>`count(*)::int` }).from(files)).toEqual(before);
  });

  it("add_image_from_url tells the model what to do with an address that is refused", async () => {
    expect(await t.refused("add_image_from_url", { url: "https://127.0.0.1/a.png" })).toMatch(/public https address/);
    expect(await t.refused("add_image_from_url", { url: "http://example.com/a.png" })).toMatch(/public https address/);
  });

  it("a newsletter takes the fileId of a library image, and nothing else", async () => {
    const image = await makeMedia(h.db);
    const draft = (fileId: string) => ({ name: "With a photo", purpose: "newsletter", subject: { en: "Photo" }, document: { locales: { en: [{ type: "image", fileId, alt: "The pool" }] } } });
    const made = await t.run("create_newsletter_draft", draft(image.fileId));
    expect(made).toHaveProperty("id");
    expect(await isImageInEmails(h.db, image.fileId)).toBe(true);
    expect(await isImageInEmails(h.db, (await makeMedia(h.db)).fileId)).toBe(false);
    expect(await t.refused("create_newsletter_draft", draft(image.id))).toMatch(/not in BEAM's library; list_images/);
    const [secret] = await h.db.insert(files).values({ kind: "export", name: "clients.csv", mime: "text/csv", sizeBytes: 1, bytes: new Uint8Array(1), sha256: "0".repeat(64) }).returning({ id: files.id });
    expect(await t.refused("create_newsletter_draft", draft(secret!.id))).toMatch(/not in BEAM's library/);
  });
});
