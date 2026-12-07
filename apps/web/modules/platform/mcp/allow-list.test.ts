/**
 * The owner's limits on the Claude connector, as two lists: every tool with its access and the
 * permissions that open it, and every function of another module a tool file may call. A new tool
 * or a new import fails here. Add its line only after holding it against the rules in
 * `registry.ts`: no booking, customer, order, payment, credit, voucher, membership, price, VAT or
 * invoice; nothing sent, scheduled, published or switched on for customers; no user, role or
 * setting; nothing deleted for good; no person in a result.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { describeTool } = await import("./registry");
const { TOOLS } = await import("./tools");

/** name: access, then one of these permissions ("+": and also this one). */
const REVIEWED: Record<string, string> = {
  add_image_from_url: "write email.write site.edit",
  archive_segment: "write persons.read +email.write",
  check_campaign: "read email.write",
  create_automation_draft: "write automations.write",
  create_campaign_draft: "write email.write",
  create_event_draft: "write bookings.override",
  create_form_draft: "write forms.write",
  create_newsletter_draft: "write email.write",
  create_page_draft: "write site.edit",
  create_segment: "write persons.read +email.write",
  create_upload_link: "write email.write site.edit",
  describe_automation_steps: "read automations.write",
  describe_email_blocks: "read email.write",
  describe_form_fields: "read forms.write",
  describe_page_blocks: "read site.edit",
  describe_segment_rules: "read persons.read",
  estimate_audience: "read persons.read",
  get_automation: "read automations.write reports.read",
  get_booking_links: "read email.write site.edit",
  get_campaign: "read email.write reports.read",
  get_figures: "read reports.read",
  get_form: "read forms.write reports.read",
  get_page: "read site.edit",
  get_product: "read pricing.write commerce.sell",
  get_segment: "read persons.read",
  get_session: "read bookings.read",
  get_template: "read email.write",
  list_automations: "read automations.write reports.read",
  list_campaigns: "read email.write reports.read",
  list_forms: "read forms.write reports.read",
  list_images: "read email.write site.edit",
  list_pages: "read site.edit",
  list_products: "read pricing.write commerce.sell",
  list_segments: "read persons.read",
  list_sessions: "read bookings.read",
  list_templates: "read email.write",
  preview_newsletter: "read email.write",
  search_content: "read email.write",
  send_test_to_me: "write email.write",
  set_image_alt: "write site.edit",
  update_automation_draft: "write automations.write",
  update_campaign_draft: "write email.write",
  update_event_draft: "write bookings.override",
  update_form_draft: "write forms.write",
  update_newsletter_draft: "write email.write",
  update_page_draft: "write site.edit",
  update_product_description: "write pricing.write",
  update_segment: "write persons.read +email.write",
  whoami: "read",
};

/** What the tool files may call in other modules. Everything a tool can change goes through these. */
const REACHES: Record<string, string[]> = {
  automation: ["createAutomationDraft", "getAutomationOverview", "getAutomationVocabulary", "listAutomationSummaries", "updateAutomationDraft"],
  booking: ["createEventDraft", "getSessionContent", "listSessionOverviews", "updateEventDraft"],
  commerce: ["listCatalogueProducts", "setProductDescription"],
  crm: ["archiveSegment", "checkSegmentDefinition", "getSegmentDetail", "getSegmentRef", "getSegmentSummaries", "listTagKeys", "saveSegment", "segmentRuleAudienceSql"],
  email: [
    "createCampaignDraft",
    "createTemplateDraft",
    "getAudienceEstimate",
    "getCampaignCheck",
    "getCampaignOverview",
    "getCampaignStats",
    "getCampaignTotals",
    "getTemplateContent",
    "getTemplatePreview",
    "getTemplateRefs",
    "listCampaigns",
    "listEmailContent",
    "listTemplates",
    "sendTestToSelf",
    "updateCampaignDraft",
    "updateTemplateDraft",
  ],
  forms: ["createFormDraft", "getFormContent", "listFormSummaries", "updateFormDraft"],
  ops: ["getPeriodFigures"],
  site: ["addLibraryImage", "createPageDraft", "getSitePage", "listBookingLinks", "listLibraryImages", "listSitePages", "setLibraryImageAlt", "updatePageDraft"],
};

const dir = fileURLToPath(new URL(".", import.meta.url));
const sources = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && !f.includes("test"))
  .map((file) => ({ file, text: readFileSync(`${dir}/${file}`, "utf8") }));

describe("the limits of the Claude connector", () => {
  it("every tool is on the reviewed list, with its access and permissions", () => {
    const found = Object.fromEntries(TOOLS.map((t) => [t.name, [t.access, ...t.permissions, ...(t.requires ?? []).map((p) => `+${p}`)].join(" ")]));
    expect(found).toEqual(REVIEWED);
    expect(TOOLS).toHaveLength(Object.keys(REVIEWED).length);
    expect(TOOLS.filter((t) => t.destructive).map((t) => t.name)).toEqual(["archive_segment"]);
    expect(TOOLS.filter((t) => t.openWorld).map((t) => t.name).sort()).toEqual(["add_image_from_url", "send_test_to_me"]);
  });

  it("the tool files reach only the reviewed functions of other modules, through their api", () => {
    const reached: Record<string, Set<string>> = {};
    for (const { file, text } of sources) {
      // Every mention of another module is a static import of its api: no deep path, no `import()`, no `import *`.
      const imports = [...text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*"@\/modules\/([a-z]+)\/api"/g)];
      expect(text.match(/["'`]@\/modules\//g)?.length ?? 0, file).toBe(imports.length);
      for (const [, typeOnly, names, module] of imports) {
        const values = typeOnly ? [] : names!.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type "));
        for (const name of values) (reached[module!] ??= new Set()).add(name);
      }
    }
    expect(Object.fromEntries(Object.entries(reached).map(([module, names]) => [module, [...names].sort()]))).toEqual(Object.fromEntries(Object.entries(REACHES).map(([module, names]) => [module, [...names].sort()])));
  });

  it("no tool file writes to the database itself, except the upload link to its own rows", () => {
    for (const { file, text } of sources) {
      const tables = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@beam\/db\/schema"/g)].flatMap((m) => m[1]!.split(",").map((n) => n.trim()));
      expect(tables, file).toEqual(file === "upload-link.ts" ? ["authVerificationTokens"] : file === "tools.ts" ? ["users"] : []);
      if (file !== "upload-link.ts") expect(text, file).not.toMatch(/\.(insert|update|delete)\((?!["'`])\w|\.execute\(|\benqueue\(|\bemit\(/);
    }
  });

  it("no input sets a price, a credit, a sale, a person or a state", () => {
    const forbidden = /price|cents|amount|vat|stock|credit|voucher|discount|refund|payment|invoice|order|membership|isActive|isShopVisible|publishedAt|status|state|person|customer|role|permission|setting|flag/i;
    const keys = (schema: unknown, out: string[] = []): string[] => {
      if (Array.isArray(schema)) for (const s of schema) keys(s, out);
      else if (schema && typeof schema === "object") {
        const s = schema as Record<string, unknown>;
        if (s.properties) out.push(...Object.keys(s.properties));
        for (const v of Object.values(s)) keys(v, out);
      }
      return out;
    };
    // Documents, definitions and rules are open objects here: the owning module parses them with its own schema.
    for (const tool of TOOLS.filter((t) => t.access === "write")) expect(keys(describeTool(tool).inputSchema).filter((k) => forbidden.test(k)), tool.name).toEqual([]);
  });
});
