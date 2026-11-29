// 推薦清單的篩選條件 ⇄ 網址參數（F-REC-2：篩選條件反映在網址上，方便分享）

export type SortKey = "recommended" | "name" | "updated" | "review";
/** 國別分頁：台灣、國外、全部（all 不送給後端） */
export type Region = "tw" | "foreign" | "all";
const REGIONS: Region[] = ["tw", "foreign", "all"];

export interface ListFilters {
  stars: number[];
  status: string[];
  industryId: number | null;
  owner: string | null; // "me" | "none" | 使用者 id
  hasWebsite: boolean | null;
  competitor: boolean | null;
  q: string;
  // M3-06c：CSV v1 欄位
  country: string | null;
  source: string | null; // "none" = 未標示來源
  urlStatus: UrlStatus | null;
  productType: string;
  tag: string | null;
  minStars: number | null;
  region: Region | null;
  priority: string[]; // 開發優先級 A–D
  hasContact: boolean | null;
  sort: SortKey;
  page: number;
  pageSize: number;
}

export type UrlStatus = "valid" | "invalid" | "unchecked";
const URL_STATUSES: UrlStatus[] = ["valid", "invalid", "unchecked"];

export const DEFAULT_FILTERS: ListFilters = {
  stars: [],
  status: [],
  industryId: null,
  owner: null,
  hasWebsite: null,
  competitor: null,
  q: "",
  country: null,
  source: null,
  urlStatus: null,
  productType: "",
  tag: null,
  minStars: null,
  region: null,
  priority: [],
  hasContact: null,
  sort: "recommended",
  page: 1,
  pageSize: 25,
};

const SORTS: SortKey[] = ["recommended", "name", "updated", "review"];

function toBool(v: string | null): boolean | null {
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
}

function toPositiveInt(v: string | null, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function parseFilters(params: URLSearchParams): ListFilters {
  const sort = params.get("sort") as SortKey | null;
  const industry = Number(params.get("industry"));
  const urlStatus = params.get("url") as UrlStatus | null;
  const minStarsRaw = params.get("min_stars");
  const minStars = minStarsRaw === null ? NaN : Number(minStarsRaw);
  const country = params.get("country")?.toUpperCase() ?? "";
  return {
    stars: params
      .getAll("stars")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 5),
    status: params.getAll("status"),
    industryId: Number.isInteger(industry) && industry > 0 ? industry : null,
    owner: params.get("owner"),
    hasWebsite: toBool(params.get("website")),
    competitor: toBool(params.get("competitor")),
    q: params.get("q") ?? "",
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    source: params.get("source") || null,
    urlStatus: urlStatus && URL_STATUSES.includes(urlStatus) ? urlStatus : null,
    productType: params.get("product") ?? "",
    tag: params.get("tag") || null,
    minStars: Number.isFinite(minStars) && minStars >= 0 && minStars <= 5 ? minStars : null,
    region: REGIONS.includes(params.get("region") as Region) ? (params.get("region") as Region) : null,
    priority: params.getAll("priority").map((p) => p.toUpperCase()).filter((p) => /^[A-D]$/.test(p)),
    hasContact: toBool(params.get("contact")),
    sort: sort && SORTS.includes(sort) ? sort : "recommended",
    page: toPositiveInt(params.get("page"), 1),
    pageSize: Math.min(toPositiveInt(params.get("size"), DEFAULT_FILTERS.pageSize), 200),
  };
}

export function toSearchParams(f: ListFilters): URLSearchParams {
  const p = new URLSearchParams();
  f.stars.forEach((s) => p.append("stars", String(s)));
  f.status.forEach((s) => p.append("status", s));
  if (f.industryId !== null) p.set("industry", String(f.industryId));
  if (f.owner) p.set("owner", f.owner);
  if (f.hasWebsite !== null) p.set("website", String(f.hasWebsite));
  if (f.competitor !== null) p.set("competitor", String(f.competitor));
  if (f.q) p.set("q", f.q);
  if (f.country) p.set("country", f.country);
  if (f.source) p.set("source", f.source);
  if (f.urlStatus) p.set("url", f.urlStatus);
  if (f.productType) p.set("product", f.productType);
  if (f.tag) p.set("tag", f.tag);
  if (f.minStars !== null) p.set("min_stars", String(f.minStars));
  if (f.region) p.set("region", f.region);
  f.priority.forEach((x) => p.append("priority", x));
  if (f.hasContact !== null) p.set("contact", String(f.hasContact));
  if (f.sort !== "recommended") p.set("sort", f.sort);
  if (f.page !== 1) p.set("page", String(f.page));
  if (f.pageSize !== DEFAULT_FILTERS.pageSize) p.set("size", String(f.pageSize));
  return p;
}

/** 改篩選條件時回到第 1 頁 */
export function updateFilters(f: ListFilters, patch: Partial<ListFilters>): ListFilters {
  const pageOnly = Object.keys(patch).every((k) => k === "page");
  return { ...f, ...patch, page: pageOnly ? (patch.page ?? f.page) : 1 };
}
