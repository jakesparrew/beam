/**
 * Reads an image from a public web address somebody gave the connector. The address is chosen by
 * the caller, so this is the one outbound request of BEAM that could be pointed at the inside of a
 * network (SSRF). Every hop, redirects included: https on port 443 of a host name, without
 * credentials; every address the name resolves to must be public, and the connection goes to
 * exactly those addresses (no second DNS answer). Ten seconds and `MAX_FILE_BYTES` for the whole.
 * Whether the bytes are an image is for the media library's intake (`addLibraryImage`).
 */
import "server-only";
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { ValidationError } from "@/lib/ctx";
import { MAX_FILE_BYTES } from "@/lib/files";

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

export type Address = { address: string; family: number };

/** IANA special-purpose IPv4 blocks: this network, private, carrier NAT, loopback, link-local (cloud metadata), documentation, benchmarking, 6to4 relay, multicast, reserved. */
const NOT_PUBLIC_V4 = new BlockList();
for (const block of ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4"]) {
  const [net, prefix] = block.split("/");
  NOT_PUBLIC_V4.addSubnet(net!, Number(prefix), "ipv4");
}
/** IPv6: only global unicast, without the blocks that tunnel or map to other addresses. Mapped IPv4, NAT64, loopback, unique local and link-local are outside `2000::/3`. */
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet("2000::", 3, "ipv6");
const NOT_PUBLIC_V6 = new BlockList();
for (const [net, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) NOT_PUBLIC_V6.addSubnet(net, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !NOT_PUBLIC_V4.check(address, "ipv4");
  return family === 6 && !address.includes("%") && GLOBAL_V6.check(address, "ipv6") && !NOT_PUBLIC_V6.check(address, "ipv6");
}

const refuse = (code: "url_not_allowed" | "image_unreachable" | "file_too_large", why: string): ValidationError => new ValidationError(code, { url: why });

/** The address of one hop, or a refusal. */
function checkedUrl(value: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw refuse("url_not_allowed", "not_an_address");
  }
  // `new URL` has already turned 127.1, 0x7f000001 and the like into a dotted address.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || url.port || url.username || url.password || !host || isIP(host)) throw refuse("url_not_allowed", "https_host_name_only");
  return url;
}

/** One GET to `url` on `addresses` only; resolves with the response headers, the body unread. */
export function openPinned(url: URL, addresses: readonly Address[], signal: AbortSignal): Promise<IncomingMessage> {
  const pinned: LookupFunction = (_host, options, done) => {
    if (options.all) done(null, [...addresses]);
    else done(null, addresses[0]!.address, addresses[0]!.family);
  };
  return new Promise((resolve, reject) => {
    request(url, {
      agent: false,
      lookup: pinned,
      signal,
      headers: { accept: "image/jpeg, image/png, image/webp, image/gif", "accept-encoding": "identity", "user-agent": "image-import/1.0" },
    })
      .on("response", resolve)
      .on("error", reject)
      .end();
  });
}

type Reply = Pick<IncomingMessage, "statusCode" | "headers" | "destroy"> & AsyncIterable<Uint8Array>;
export type FetchDeps = {
  resolve: (host: string) => Promise<Address[]>;
  open: (url: URL, addresses: readonly Address[], signal: AbortSignal) => Promise<Reply>;
};
const NETWORK: FetchDeps = { resolve: (host) => lookup(host, { all: true, verbatim: true }), open: openPinned };

async function read(value: string, deps: FetchDeps, signal: AbortSignal): Promise<{ bytes: Uint8Array; name: string }> {
  let url = checkedUrl(value);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const addresses = await deps.resolve(url.hostname);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw refuse("url_not_allowed", "not_a_public_address");
    const reply = await deps.open(url, addresses, signal);
    const status = reply.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status) && reply.headers.location) {
      reply.destroy();
      url = checkedUrl(reply.headers.location, url);
      continue;
    }
    if (status !== 200 || Number(reply.headers["content-length"] ?? 0) > MAX_FILE_BYTES) {
      reply.destroy();
      throw status === 200 ? refuse("file_too_large", "too_large") : refuse("image_unreachable", `status_${status}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of reply) {
      size += chunk.byteLength;
      if (size > MAX_FILE_BYTES) {
        reply.destroy();
        throw refuse("file_too_large", "too_large");
      }
      chunks.push(chunk);
    }
    return { bytes: Buffer.concat(chunks), name: lastSegment(url) };
  }
  throw refuse("image_unreachable", "too_many_redirects");
}

function lastSegment(url: URL): string {
  const raw = url.pathname.split("/").pop() ?? "";
  try {
    return decodeURIComponent(raw).slice(0, 120);
  } catch {
    return raw.slice(0, 120);
  }
}

/** The bytes at `url` and the file name it suggests. Throws `ValidationError`: `url_not_allowed`, `image_unreachable` or `file_too_large`. */
export async function fetchImage(url: string, deps: FetchDeps = NETWORK, timeoutMs = TIMEOUT_MS): Promise<{ bytes: Uint8Array; name: string }> {
  const signal = AbortSignal.timeout(timeoutMs);
  // `lookup` cannot be aborted, so the deadline also races the whole.
  const deadline = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(refuse("image_unreachable", "timeout")), { once: true }));
  deadline.catch(() => undefined);
  try {
    return await Promise.race([read(url, deps, signal), deadline]);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    // DNS, TLS and socket errors: which one says nothing the caller can act on.
    throw refuse("image_unreachable", "no_answer");
  }
}
